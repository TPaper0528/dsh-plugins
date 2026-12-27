/**
 * 回收站（session-recycle-bin）Host 半。
 *
 * - 读 workspaceRegistry 的归档集合（archivedSessionIds），用会话日志文件的
 *   最后修改时间决定展示顺序与到期时刻；归档时已超期的会话从归档时刻重新起算。
 * - 删除会话：把会话本体 + 子智能体会话 + 仅被它们引用的 DSH 附件 + 仍存在的
 *   工作树打进一个以“会话标题_日期”命名的临时目录，再把整个目录移入 Windows
 *   回收站；同时从工作区记录与归档集合中移除引用。
 * - 到期自动执行，DSH 启动后补做；保留期 7 / 14 / 30 天，默认 30 天。
 * - 通过 webServer 暴露 /session-recycle-bin/* 接口供插件窗口调用。
 *
 * 仅使用 Node 内置模块，可直接作为 profile 中的本地 bundle 运行。
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync, renameSync, statSync, rmSync } from 'node:fs'
import { promises as fsp } from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { spawn } from 'node:child_process'

export const name = 'session-recycle-bin'
export const inject = ['workspaceRegistry', 'sessionPersistence', 'sessionQuery', 'webServer', 'connection']

const ROUTE_PREFIX = '/session-recycle-bin'
const DAY_MS = 86400000
const ALLOWED_RETENTION_DAYS = [7, 14, 30]
const DEFAULT_RETENTION_DAYS = 30
const MAX_BODY_BYTES = 64 * 1024
const SWEEP_INTERVAL_MS = 10 * 60 * 1000
const STARTUP_SWEEP_DELAY_MS = 4000

function dshHome() {
  const fromEnv = process.env.DSH_HOME
  return fromEnv && fromEnv.trim() !== '' ? path.resolve(fromEnv) : path.join(os.homedir(), '.dsh')
}

class HttpError extends Error {
  constructor(status, code, message) {
    super(message)
    this.status = status
    this.code = code
  }
}

const pad2 = n => String(n).padStart(2, '0')
/** Local-time `YYYY/M/D_HHmmss` used in the staging folder name. */
export function stampForFolder(ms) {
  const d = new Date(ms)
  return `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}-${pad2(d.getHours())}${pad2(d.getMinutes())}${pad2(d.getSeconds())}`
}

/** Whether a retention value is one of the offered options. */
export function isAllowedRetention(value) {
  return Number.isInteger(value) && ALLOWED_RETENTION_DAYS.includes(value)
}

/**
 * 到期时刻：最后修改时间 + 保留期；若归档时已过该时刻，则从归档时刻重新起算一个保留期。
 * @param {number} mtimeMs 会话日志文件最后修改时间
 * @param {number} archivedAtMs 观察到归档的时刻
 * @param {number} retentionDays 保留天数
 */
export function expiryOf(mtimeMs, archivedAtMs, retentionDays) {
  const span = retentionDays * DAY_MS
  const fromMtime = mtimeMs + span
  return fromMtime <= archivedAtMs ? archivedAtMs + span : fromMtime
}

/** 把标题清洗为 Windows 可用的文件夹名片段。 */
export function safeFolderTitle(title, fallback = 'session') {
  let text = String(title ?? '').normalize('NFC')
  text = text.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/\s+/g, ' ').trim()
  text = text.replace(/[. ]+$/g, '')
  if (text === '' || text === '.' || text === '..') text = fallback
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(text)) text = `_${text}`
  return text.slice(0, 60)
}

/** 递归遍历事件数据，收集所有 attachmentId。 */
export function collectAttachmentIdsFromEvents(events) {
  const found = new Set()
  const visit = (value, depth) => {
    if (value === null || typeof value !== 'object' || depth > 14) return
    if (Array.isArray(value)) {
      for (const item of value) visit(item, depth + 1)
      return
    }
    for (const [key, child] of Object.entries(value)) {
      if (key === 'attachmentId' && typeof child === 'string') found.add(child)
      else visit(child, depth + 1)
    }
  }
  visit(events, 0)
  return found
}

/** 从事件里收集插件记录下的工作树创建记录（plugin:worktree/created）。 */
export function collectWorktreesFromEvents(events) {
  const found = []
  for (const event of events ?? []) {
    if (event === null || typeof event !== 'object') continue
    if (event.type !== 'plugin:worktree/created') continue
    const data = event.data
    if (data && typeof data === 'object' && typeof data.path === 'string'
      && typeof data.repositoryRoot === 'string' && typeof data.branch === 'string') {
      found.push({ path: data.path, branch: data.branch, repositoryRoot: data.repositoryRoot })
    }
  }
  return found
}

function attachmentHex(attachmentId) {
  const hex = String(attachmentId).replace(/^sha256:/i, '').toLowerCase()
  return /^[a-f0-9]{64}$/.test(hex) ? hex : null
}

function attachmentCandidatePaths(attachRoot, attachmentId) {
  const hex = attachmentHex(attachmentId)
  if (hex === null) return []
  const shard = hex.slice(0, 2)
  return [
    path.join(attachRoot, 'objects', shard, hex),
    path.join(attachRoot, 'file-objects', shard, hex),
    path.join(attachRoot, 'files', shard, hex),
  ]
}

function dirSize(target) {
  let total = 0
  const stack = [target]
  while (stack.length > 0) {
    const current = stack.pop()
    let info
    try { info = statSync(current) } catch { continue }
    if (info.isDirectory()) {
      let entries = []
      try { entries = readdirSync(current) } catch { entries = [] }
      for (const entry of entries) stack.push(path.join(current, entry))
    } else {
      total += info.size
    }
  }
  return total
}

async function movePath(src, dst) {
  await fsp.mkdir(path.dirname(dst), { recursive: true })
  try {
    await fsp.rename(src, dst)
  } catch (error) {
    if (error && error.code === 'EXDEV') {
      await fsp.cp(src, dst, { recursive: true, preserveTimestamps: true, verbatimSymlinks: true, force: false, errorOnExist: true })
      await fsp.rm(src, { recursive: true, force: true })
      return
    }
    throw error
  }
}

async function pathExists(target) {
  try { await fsp.access(target); return true } catch { return false }
}

/** 把目录移入 Windows 回收站（同一磁盘内是重命名级别的移动）。 */
export async function sendToRecycleBin(target) {
  if (process.platform !== 'win32') {
    throw new HttpError(501, 'unsupported-platform', '当前仅支持 Windows 系统回收站。')
  }
  const script = [
    "$ErrorActionPreference='Stop'",
    'Add-Type -AssemblyName Microsoft.VisualBasic',
    '$p=$env:DSH_SRB_TARGET',
    "if (-not (Test-Path -LiteralPath $p)) { exit 2 }",
    "[Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory($p,[Microsoft.VisualBasic.FileIO.UIOption]::OnlyErrorDialogs,[Microsoft.VisualBasic.FileIO.RecycleOption]::SendToRecycleBin)",
    "if (Test-Path -LiteralPath $p) { exit 3 }",
    'exit 0',
  ].join('; ')
  await new Promise((resolve, reject) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], {
      env: { ...process.env, DSH_SRB_TARGET: target },
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let stderr = ''
    child.stderr.on('data', chunk => { stderr += String(chunk) })
    child.on('error', error => reject(new HttpError(500, 'recycle-failed', `无法启动 PowerShell：${error.message}`)))
    child.on('close', code => {
      if (code === 0) resolve()
      else reject(new HttpError(500, 'recycle-failed', `移入系统回收站失败（退出码 ${code}）：${stderr.trim().slice(0, 500)}`))
    })
  })
}

function sendJson(res, status, payload) {
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.end(JSON.stringify(payload))
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', chunk => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        reject(new HttpError(413, 'body-too-large', '请求体过大'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (chunks.length === 0) return resolve({})
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'))
        resolve(parsed && typeof parsed === 'object' ? parsed : {})
      } catch {
        reject(new HttpError(400, 'invalid-json', '请求体不是合法 JSON'))
      }
    })
    req.on('error', error => reject(new HttpError(400, 'body-error', String(error))))
  })
}

export function apply(ctx) {
  const home = dshHome()
  const pluginDir = path.join(home, 'session-recycle-bin')
  const statePath = path.join(pluginDir, 'state.json')
  const stagingRoot = path.join(pluginDir, 'staging')
  const attachRoot = path.join(home, 'attachments', 'v1')
  const projCacheDir = path.join(home, 'storages', 'session_projcache', 'sessions')

  const registry = ctx.workspaceRegistry
  const persistence = ctx.sessionPersistence
  const sessionQuery = ctx.sessionQuery

  // ---------- 持久状态（归档时刻与保留期） ----------
  function loadState() {
    try {
      const raw = JSON.parse(readFileSync(statePath, 'utf8'))
      const retention = isAllowedRetention(raw?.retentionDays) ? raw.retentionDays : DEFAULT_RETENTION_DAYS
      const archivedAt = {}
      if (raw?.archivedAt && typeof raw.archivedAt === 'object') {
        for (const [id, value] of Object.entries(raw.archivedAt)) {
          if (typeof value === 'number' && Number.isFinite(value)) archivedAt[id] = value
        }
      }
      return { version: 1, retentionDays: retention, archivedAt }
    } catch {
      return { version: 1, retentionDays: DEFAULT_RETENTION_DAYS, archivedAt: {} }
    }
  }

  let state = loadState()

  function saveState() {
    try {
      mkdirSync(pluginDir, { recursive: true })
      const tmp = `${statePath}.${process.pid}.tmp`
      writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8')
      renameSync(tmp, statePath)
    } catch (error) {
      console.warn('[session-recycle-bin] 保存状态失败：', error)
    }
  }

  let chain = Promise.resolve()
  /** 串行化所有会改动归档集合或磁盘的操作。 */
  function enqueue(task) {
    const run = chain.then(task, task)
    chain = run.then(() => undefined, () => undefined)
    return run
  }

  /** 让记录中的归档时刻与当前归档集合一致：新出现但无记录的给当前时刻，已离开的删除。 */
  function reconcileArchiveTimes(archivedIds) {
    const now = Date.now()
    const archivedSet = new Set(archivedIds)
    let changed = false
    for (const id of archivedIds) {
      if (typeof state.archivedAt[id] !== 'number') { state.archivedAt[id] = now; changed = true }
    }
    for (const id of Object.keys(state.archivedAt)) {
      if (!archivedSet.has(id)) { delete state.archivedAt[id]; changed = true }
    }
    if (changed) saveState()
  }

  // 原生归档 / 取消归档时即时记录（与 reconcile 互为兜底）。
  ctx.on('workspace/session-archived', ({ sessionId }) => {
    state.archivedAt[sessionId] = Date.now()
    saveState()
  })
  ctx.on('workspace/session-unarchiving', ({ sessionId }) => {
    if (sessionId in state.archivedAt) {
      delete state.archivedAt[sessionId]
      saveState()
    }
  })

  // ---------- 读取辅助 ----------
  const titleCache = new Map()

  async function snapshotMap() {
    const snapshots = await persistence.list()
    return new Map(snapshots.map(snapshot => [snapshot.header.id, snapshot]))
  }

  async function titleOf(snapshot) {
    const id = snapshot.header.id
    const cached = titleCache.get(id)
    if (cached !== undefined) return cached
    let title
    try {
      const snapshotTitle = await sessionQuery.readTitle(id)
      if (snapshotTitle && typeof snapshotTitle.title === 'string' && snapshotTitle.title.trim() !== '') {
        title = snapshotTitle.title
      }
    } catch { /* 标题读取失败时退回路径/会话 id */ }
    if (title === undefined) {
      const cwd = snapshot.header.cwd
      title = cwd ? path.basename(cwd) : id
    }
    titleCache.set(id, title)
    return title
  }

  function subagentChildrenMap(snapshots) {
    const map = new Map()
    for (const snapshot of snapshots.values()) {
      const header = snapshot.header
      if (header.origin !== 'subagent' || typeof header.parentSession !== 'string') continue
      const list = map.get(header.parentSession)
      if (list === undefined) map.set(header.parentSession, [header.id])
      else list.push(header.id)
    }
    return map
  }

  /** 根会话 + 所有子智能体会话（沿 parentSession 且 origin==='subagent' 递归）。 */
  function collectLineage(snapshots, rootId) {
    const children = subagentChildrenMap(snapshots)
    const seen = new Set([rootId])
    const ordered = [rootId]
    const queue = [rootId]
    while (queue.length > 0) {
      const current = queue.shift()
      for (const child of children.get(current) ?? []) {
        if (seen.has(child)) continue
        seen.add(child)
        ordered.push(child)
        queue.push(child)
      }
    }
    return ordered
  }

  async function readEventsOf(sessionId) {
    try {
      const log = await sessionQuery.readSession(sessionId)
      return log?.events ?? []
    } catch {
      return []
    }
  }

  function workspaceTitleByPath() {
    const map = new Map()
    for (const entity of registry.list()) {
      let dir
      try {
        if (typeof entity.path === 'string') dir = entity.path
        else if (registry.environments && typeof registry.environments.mainDirectory === 'function' && entity.defaultEnvironmentId) {
          dir = registry.environments.mainDirectory(entity.defaultEnvironmentId)
        }
      } catch { /* 读取目录失败时退回 cwd basename */ }
      if (typeof dir === 'string' && dir !== '') map.set(path.resolve(dir).toLowerCase(), entity.title)
    }
    return map
  }

  async function buildState() {
    const archivedIds = [...registry.archivedSessionIds]
    reconcileArchiveTimes(archivedIds)
    const snapshots = await snapshotMap()
    const wsTitles = workspaceTitleByPath()
    const now = Date.now()
    const items = []
    const missing = []
    for (const id of archivedIds) {
      const snapshot = snapshots.get(id)
      const logPath = snapshot?.location?.path
      if (!snapshot || !logPath) { missing.push(id); continue }
      let info
      try { info = await fsp.stat(logPath) } catch { missing.push(id); continue }
      const mtime = info.mtimeMs
      const archivedAt = typeof state.archivedAt[id] === 'number' ? state.archivedAt[id] : mtime
      const expiresAt = expiryOf(mtime, archivedAt, state.retentionDays)
      const title = await titleOf(snapshot)
      const cwd = snapshot.header.cwd ?? ''
      const workspace = wsTitles.get(path.resolve(cwd).toLowerCase()) ?? (cwd ? path.basename(cwd) : '')
      items.push({
        id,
        title,
        titleFallback: path.basename(cwd) || id,
        workspace,
        cwd,
        mtime,
        archivedAt,
        expiresAt,
        expired: expiresAt <= now,
        sizeBytes: typeof snapshot.sizeBytes === 'number' ? snapshot.sizeBytes : info.size,
        childCount: collectLineage(snapshots, id).length - 1,
      })
    }
    items.sort((left, right) => right.mtime - left.mtime || right.archivedAt - left.archivedAt || left.id.localeCompare(right.id))
    return {
      now,
      settings: { retentionDays: state.retentionDays, options: ALLOWED_RETENTION_DAYS },
      items,
      missing,
    }
  }

  function isLive(sessionId) {
    // 只把“正在运行回合”的 Agent 当作活跃；内存里保留的空闲 Agent 不阻止删除。
    try {
      const agent = ctx.get('agents')?.get(sessionId)
      return agent !== undefined && agent.status === 'running'
    } catch { /* 可选服务不可用时视为不是活跃会话 */ }
    return false
  }

  /** 计算某条已归档会话的删除计划（不产生任何副作用）。 */
  async function computePlan(sessionId) {
    if (typeof sessionId !== 'string' || sessionId === '') throw new HttpError(400, 'invalid-session', '缺少会话 id')
    const archivedIds = [...registry.archivedSessionIds]
    if (!archivedIds.includes(sessionId)) throw new HttpError(409, 'not-archived', '会话不在已归档集合中')
    const snapshots = await snapshotMap()
    const root = snapshots.get(sessionId)
    if (!root || !root.location?.path) throw new HttpError(404, 'missing', '找不到该会话的日志文件')
    const deleteIds = collectLineage(snapshots, sessionId)
    const live = deleteIds.filter(isLive)
    if (live.length > 0) throw new HttpError(409, 'session-live', '会话或它的子智能体会话正在运行，暂时不能删除。')
    const rootStat = await fsp.stat(root.location.path)
    const archivedAt = typeof state.archivedAt[sessionId] === 'number' ? state.archivedAt[sessionId] : rootStat.mtimeMs
    const expiresAt = expiryOf(rootStat.mtimeMs, archivedAt, state.retentionDays)

    // 删除集合的附件/工作树引用
    const ownAttachmentIds = new Set()
    const worktrees = []
    const seenWorktrees = new Set()
    for (const id of deleteIds) {
      const events = await readEventsOf(id)
      for (const attachmentId of collectAttachmentIdsFromEvents(events)) ownAttachmentIds.add(attachmentId)
      for (const worktree of collectWorktreesFromEvents(events)) {
        const key = path.resolve(worktree.path).toLowerCase()
        if (seenWorktrees.has(key)) continue
        seenWorktrees.add(key)
        worktrees.push(worktree)
      }
    }

    // 其它会话仍引用的附件要保留
    const otherAttachmentIds = new Set()
    if (ownAttachmentIds.size > 0) {
      const deleteSet = new Set(deleteIds)
      for (const snapshot of snapshots.values()) {
        if (deleteSet.has(snapshot.header.id)) continue
        if (!snapshot.location?.path) continue
        const events = await readEventsOf(snapshot.header.id)
        for (const attachmentId of collectAttachmentIdsFromEvents(events)) otherAttachmentIds.add(attachmentId)
      }
    }

    const exclusiveAttachmentIds = [...ownAttachmentIds].filter(id => !otherAttachmentIds.has(id))
    const attachmentFiles = []
    for (const attachmentId of exclusiveAttachmentIds) {
      for (const candidate of attachmentCandidatePaths(attachRoot, attachmentId)) {
        if (!existsSync(candidate)) continue
        let size = 0
        try {
          const info = statSync(candidate)
          size = info.isDirectory() ? dirSize(candidate) : info.size
        } catch { /* 忽略无法读取的大小 */ }
        attachmentFiles.push({ attachmentId, path: candidate, sizeBytes: size })
      }
    }

    const existingWorktrees = []
    for (const worktree of worktrees) {
      if (!existingWorktrees.some(entry => entry.path.toLowerCase() === worktree.path.toLowerCase())) {
        existingWorktrees.push(worktree)
      }
    }

    const rootTitle = await titleOf(root)
    const descendants = []
    for (const id of deleteIds.slice(1)) {
      const snapshot = snapshots.get(id)
      descendants.push({ id, title: snapshot ? await titleOf(snapshot) : id })
    }

    return {
      sessionId,
      title: rootTitle,
      mtime: rootStat.mtimeMs,
      archivedAt,
      expiresAt,
      retentionDays: state.retentionDays,
      sizeBytes: typeof root.sizeBytes === 'number' ? root.sizeBytes : rootStat.size,
      deleteIds,
      descendants,
      attachments: {
        totalReferenced: ownAttachmentIds.size,
        exclusiveCount: attachmentFiles.length,
        exclusiveBytes: attachmentFiles.reduce((sum, entry) => sum + entry.sizeBytes, 0),
        files: attachmentFiles,
      },
      worktrees: existingWorktrees.map(worktree => ({
        ...worktree,
        exists: existsSync(worktree.path),
      })),
    }
  }

  function workspaceEntityOf(sessionId) {
    for (const entity of registry.list()) {
      if (entity.sessionIds.includes(sessionId)) return entity
    }
    return undefined
  }

  function formatManifest(plan, bundleName, trigger) {
    return {
      app: 'dsh-session-recycle-bin',
      manifestVersion: 1,
      bundle: bundleName,
      deletedAt: new Date().toISOString(),
      trigger,
      session: {
        id: plan.sessionId,
        title: plan.title,
        lastModified: new Date(plan.mtime).toISOString(),
        expiresAt: new Date(plan.expiresAt).toISOString(),
      },
      sessions: plan.deleteIds.map(id => ({ id })),
      attachments: plan.attachments.files.map(file => ({ attachmentId: file.attachmentId, path: file.path })),
      worktrees: plan.worktrees.map(worktree => ({ path: worktree.path, branch: worktree.branch, repositoryRoot: worktree.repositoryRoot })),
    }
  }

  /** 真正执行删除：从注册表移除 → 打包到临时目录 → 移入系统回收站。 */
  async function trashSessionLocked(sessionId, trigger) {
    const plan = await computePlan(sessionId)
    const snapshots = await snapshotMap()

    // 1) 先从工作区与归档集合摘除，避免侧边栏保留失效条目
    const detached = []
    const unarchived = []
    for (const id of plan.deleteIds) {
      const entity = workspaceEntityOf(id)
      if (entity !== undefined) {
        try {
          await entity.detachSession(id)
          detached.push({ id, workspaceId: entity.id, cwd: snapshots.get(id)?.header.cwd })
        } catch (error) {
          // 找不到的会话成员关系不影响后续清理
          console.warn(`[session-recycle-bin] detach ${id} failed:`, error)
        }
      }
      if (registry.archivedSessionIds.includes(id)) {
        await registry.unarchiveSession(id)
        unarchived.push(id)
      }
    }

    // 2) 移到临时打包目录
    const bundleName = `${safeFolderTitle(plan.title)}_${stampForFolder(Date.now())}`
    let bundleDir = path.join(stagingRoot, bundleName)
    for (let attempt = 2; existsSync(bundleDir); attempt += 1) {
      bundleDir = path.join(stagingRoot, `${bundleName}_${attempt}`)
    }
    const moves = []
    try {
      await fsp.mkdir(bundleDir, { recursive: true })
      for (const id of plan.deleteIds) {
        const snapshot = snapshots.get(id)
        if (!snapshot?.location?.path) continue
        const sourceDir = path.dirname(snapshot.location.path)
        if (!existsSync(sourceDir)) continue
        const target = path.join(bundleDir, 'sessions', id)
        await movePath(sourceDir, target)
        moves.push({ from: sourceDir, to: target })
      }
      for (const file of plan.attachments.files) {
        const relative = path.relative(attachRoot, file.path)
        if (relative.startsWith('..') || path.isAbsolute(relative)) continue
        if (!existsSync(file.path)) continue
        const target = path.join(bundleDir, 'attachments', relative)
        await movePath(file.path, target)
        moves.push({ from: file.path, to: target })
      }
      let worktreeIndex = 0
      for (const worktree of plan.worktrees) {
        if (!worktree.exists) continue
        if (!existsSync(worktree.path)) continue
        worktreeIndex += 1
        const target = path.join(bundleDir, 'worktrees', `${worktreeIndex}_${safeFolderTitle(path.basename(worktree.path), 'worktree')}`)
        await movePath(worktree.path, target)
        moves.push({ from: worktree.path, to: target })
      }
      const manifest = formatManifest(plan, path.basename(bundleDir), trigger)
      writeFileSync(path.join(bundleDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8')
      writeFileSync(path.join(bundleDir, '还原说明.txt'), [
        '本目录由 DSH 插件“回收站”（dsh-session-recycle-bin）移入 Windows 回收站。',
        '目录内 manifest.json 记录了每个被移走项目的原始路径：',
        '  sessions/<会话 id>            ← 原会话日志目录（~/.dsh/sessions/.../<会话 id>）',
        '  attachments/...               ← 原 DSH 附件对象（~/.dsh/attachments/v1/...）',
        '  worktrees/...                 ← 原工作树目录（若存在）',
        '手动还原：把各项放回 manifest.json 里的原始路径，然后重启 DSH。',
        '工作树放回后可在源仓库执行 git worktree repair 修复关联。',
      ].join('\r\n'), 'utf8')

      // 3) 整个目录移入 Windows 回收站
      await sendToRecycleBin(bundleDir)
    } catch (error) {
      // 回滚：文件放回原处，恢复归档与工作区归属
      for (const move of moves.reverse()) {
        try {
          if (existsSync(move.to) && !existsSync(move.from)) await movePath(move.to, move.from)
        } catch (rollbackError) {
          console.warn('[session-recycle-bin] 回滚移动失败：', rollbackError)
        }
      }
      try {
        if (existsSync(bundleDir)) rmSync(bundleDir, { recursive: true, force: true })
      } catch { /* 忽略清理失败 */ }
      for (const entry of detached) {
        try {
          if (entry.cwd) {
            const entity = await registry.resolveByPath(entry.cwd)
            if (entity !== undefined && !entity.sessionIds.includes(entry.id)) await entity.attachSession(entry.id)
          }
        } catch (rollbackError) {
          console.warn('[session-recycle-bin] 回滚工作区归属失败：', rollbackError)
        }
      }
      for (const id of unarchived) {
        try {
          if (!registry.archivedSessionIds.includes(id)) await registry.archiveSession(id)
        } catch (rollbackError) {
          console.warn('[session-recycle-bin] 回滚归档状态失败：', rollbackError)
        }
      }
      if (error instanceof HttpError) throw error
      throw new HttpError(500, 'delete-failed', `删除会话失败：${error?.message ?? String(error)}`)
    }

    // 4) 清理派生缓存与归档时刻记录
    for (const id of plan.deleteIds) {
      try { rmSync(path.join(projCacheDir, `${id}.json`), { force: true }) } catch { /* 缓存可重建 */ }
      delete state.archivedAt[id]
    }
    saveState()
    return { ok: true, sessionId, title: plan.title, bundle: path.basename(bundleDir), deletedAt: Date.now() }
  }

  async function sweepLocked() {
    const archivedIds = [...registry.archivedSessionIds]
    reconcileArchiveTimes(archivedIds)
    const snapshots = await snapshotMap()
    const now = Date.now()
    const due = []
    for (const id of archivedIds) {
      const snapshot = snapshots.get(id)
      const logPath = snapshot?.location?.path
      if (!snapshot || !logPath) continue
      let info
      try { info = await fsp.stat(logPath) } catch { continue }
      const archivedAt = typeof state.archivedAt[id] === 'number' ? state.archivedAt[id] : info.mtimeMs
      if (expiryOf(info.mtimeMs, archivedAt, state.retentionDays) <= now) due.push(id)
    }
    const results = []
    for (const id of due) {
      try {
        results.push(await trashSessionLocked(id, 'auto'))
      } catch (error) {
        // 到期的会话如果正在运行，留到下次扫描
        console.warn(`[session-recycle-bin] 自动清理 ${id} 失败：`, error?.message ?? error)
      }
    }
    return results
  }

  // ---------- HTTP 接口 ----------
  function rejected(req, res) {
    try {
      const connection = ctx.get('connection')
      const gate = connection?.requestRejection
      if (typeof gate === 'function') {
        const rejection = gate.call(connection, req)
        if (rejection !== undefined) {
          res.statusCode = rejection
          res.end()
          return true
        }
      }
    } catch (error) {
      console.warn('[session-recycle-bin] 请求校验失败：', error)
      res.statusCode = 403
      res.end()
      return true
    }
    return false
  }

  async function handle(req, res, method, run) {
    try {
      if (rejected(req, res)) return
      if (req.method !== method) {
        sendJson(res, 405, { ok: false, code: 'method-not-allowed', message: `只支持 ${method}` })
        return
      }
      const payload = method === 'POST' ? await readJsonBody(req) : {}
      const result = await run(payload, req)
      sendJson(res, 200, result)
    } catch (error) {
      if (error instanceof HttpError) {
        sendJson(res, error.status, { ok: false, code: error.code, message: error.message })
      } else {
        console.error('[session-recycle-bin] 请求处理失败：', error)
        sendJson(res, 500, { ok: false, code: 'internal', message: `${error?.message ?? String(error)}` })
      }
    }
  }

  const routes = [
    {
      path: `${ROUTE_PREFIX}/state`,
      method: 'GET',
      label: 'state',
      run: async () => ({ ok: true, ...(await buildState()) }),
    },
    {
      path: `${ROUTE_PREFIX}/plan`,
      method: 'POST',
      label: 'plan',
      run: async payload => ({ ok: true, plan: await computePlan(payload?.sessionId) }),
    },
    {
      path: `${ROUTE_PREFIX}/delete`,
      method: 'POST',
      label: 'delete',
      run: payload => enqueue(async () => {
        const result = await trashSessionLocked(payload?.sessionId, 'manual')
        return { ...result, ...(await buildState()) }
      }),
    },
    {
      path: `${ROUTE_PREFIX}/unarchive`,
      method: 'POST',
      label: 'unarchive',
      run: payload => enqueue(async () => {
        const sessionId = payload?.sessionId
        if (typeof sessionId !== 'string' || sessionId === '') throw new HttpError(400, 'invalid-session', '缺少会话 id')
        if (registry.archivedSessionIds.includes(sessionId)) await registry.unarchiveSession(sessionId)
        delete state.archivedAt[sessionId]
        saveState()
        return { ok: true, ...(await buildState()) }
      }),
    },
    {
      path: `${ROUTE_PREFIX}/settings`,
      method: 'POST',
      label: 'settings',
      run: payload => enqueue(async () => {
        const days = payload?.retentionDays
        if (!isAllowedRetention(days)) throw new HttpError(400, 'invalid-retention', '保留期只支持 7、14 或 30 天')
        state.retentionDays = days
        saveState()
        // 立即按新保留期补一次到期清理
        void enqueue(() => sweepLocked()).catch(error => console.warn('[session-recycle-bin] 设置后清理失败：', error))
        return { ok: true, ...(await buildState()) }
      }),
    },
  ]

  for (const route of routes) {
    ctx.effect(() => ctx.webServer.register({
      kind: 'exact',
      path: route.path,
      handler: (req, res) => handle(req, res, route.method, route.run),
    }), `session-recycle-bin: ${route.method} ${route.path}`)
  }

  // ---------- 启动补做 + 定时扫描 ----------
  ctx.effect(() => {
    let stopped = false
    const runSweep = () => {
      if (stopped) return
      enqueue(() => sweepLocked()).catch(error => console.warn('[session-recycle-bin] 定时清理失败：', error))
    }
    const startup = setTimeout(runSweep, STARTUP_SWEEP_DELAY_MS)
    const interval = setInterval(runSweep, SWEEP_INTERVAL_MS)
    return () => {
      stopped = true
      clearTimeout(startup)
      clearInterval(interval)
    }
  }, 'session-recycle-bin: sweep timer')

  // 暴露少量内部函数，便于离线测试在独立 DSH_HOME 下验证。
  return {
    buildState,
    computePlan,
    trashSession: sessionId => enqueue(() => trashSessionLocked(sessionId, 'manual')),
    sweep: () => enqueue(() => sweepLocked()),
    refreshArchiveTimes: () => reconcileArchiveTimes([...registry.archivedSessionIds]),
  }
}
