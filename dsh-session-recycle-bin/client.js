window.__ModuleLoader__.load({
  id: 'dsh-session-recycle-bin',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useRef, useMemo, useCallback } = React

    const NS = 'session-recycle-bin'
    const PANEL_ID = 'session-recycle-bin'
    const API_BASE = 'session-recycle-bin/'
    const DAY_MS = 86400000
    const RETENTION_OPTIONS = [7, 14, 30]

    const zh = {
      nav: '回收站',
      title: '回收站',
      subtitle: '已归档的会话会暂存在这里；保留期满后自动移入 Windows 回收站。',
      retention: '保留期',
      days: '{n} 天',
      count: '{n} 个已归档会话',
      refresh: '刷新',
      unarchive: '取消归档',
      remove: '删除会话',
      lastModified: '最后修改时间：{time}',
      expires: '到期：{time}',
      expired: '已到期，等待清理',
      rowMeta: '工作区：{name}',
      emptyTitle: '回收站是空的',
      emptyDesc: '归档一个会话后，它会出现在这里，并按最后修改时间从新到旧排列。',
      loading: '正在读取…',
      errorTitle: '读取失败',
      retry: '重试',
      dialogTitle: '删除会话？',
      dialogBody: '“{title}”的全部会话数据将被移入 Windows 回收站：',
      dialogSessions: '会话本体与 {n} 个子智能体会话',
      dialogSessionsNone: '仅会话本体（没有子智能体会话）',
      dialogAttachments: '仅被这些会话引用的附件 {n} 个（{size}）',
      dialogWorktrees: '仍存在的工作树 {n} 个',
      dialogWorktreesHeader: '工作树路径：',
      dialogNote: '移入系统回收站后可在 Windows 回收站中还原；还原时需把内容放回 manifest.json 记录的原位置并重启 DSH。不会动会话里提到过的其他本机文件，也不会动未归档的会话。',
      cancel: '取消',
      confirmDelete: '移入回收站',
      deleting: '正在移入回收站…',
      planLoading: '正在统计将一并处理的数据…',
      retentionDialogTitle: '调整为 {n} 天保留期？',
      retentionDialogBody: '修改后，将有 {n} 条已归档会话立即到期并移入 Windows 回收站。',
      retentionDialogOk: '继续',
      toastUnarchived: '已取消归档，会话已返回工作区：{title}',
      toastDeleted: '已移入 Windows 回收站：{title}',
      toastSettings: '保留期已设为 {n} 天',
      toastError: '操作失败：{msg}',
      childBadge: '{n} 个子会话',
      ariaTrash: '回收站',
      ariaRetention: '选择保留期',
    }
    const en = {
      nav: 'Recycle bin',
      title: 'Recycle bin',
      subtitle: 'Archived sessions wait here, then move to the Windows Recycle Bin when retention ends.',
      retention: 'Keep for',
      days: '{n} days',
      count: '{n} archived sessions',
      refresh: 'Refresh',
      unarchive: 'Unarchive',
      remove: 'Delete session',
      lastModified: 'Last modified: {time}',
      expires: 'Expires: {time}',
      expired: 'Expired — waiting for cleanup',
      rowMeta: 'Workspace: {name}',
      emptyTitle: 'Recycle bin is empty',
      emptyDesc: 'Archive a session and it appears here, newest first by last-modified time.',
      loading: 'Loading…',
      errorTitle: 'Could not load',
      retry: 'Retry',
      dialogTitle: 'Delete session?',
      dialogBody: 'All data of “{title}” will be moved to the Windows Recycle Bin:',
      dialogSessions: 'The session and {n} subagent sessions',
      dialogSessionsNone: 'The session only (no subagent sessions)',
      dialogAttachments: '{n} attachments referenced only by these sessions ({size})',
      dialogWorktrees: '{n} worktrees still on disk',
      dialogWorktreesHeader: 'Worktree paths:',
      dialogNote: 'Moved items can be restored from the Windows Recycle Bin; put them back at the paths recorded in manifest.json and restart DSH. Local files mentioned in the chat and non-archived sessions are untouched.',
      cancel: 'Cancel',
      confirmDelete: 'Move to Recycle Bin',
      deleting: 'Moving to Recycle Bin…',
      planLoading: 'Collecting what will be moved…',
      retentionDialogTitle: 'Use a {n}-day retention?',
      retentionDialogBody: '{n} archived sessions will expire immediately and move to the Windows Recycle Bin.',
      retentionDialogOk: 'Continue',
      toastUnarchived: 'Unarchived — back in the workspace: {title}',
      toastDeleted: 'Moved to the Windows Recycle Bin: {title}',
      toastSettings: 'Retention set to {n} days',
      toastError: 'Action failed: {msg}',
      childBadge: '{n} subagent sessions',
      ariaTrash: 'Recycle bin',
      ariaRetention: 'Retention period',
    }

    // ---------- helpers ----------
    const pad2 = n => String(n).padStart(2, '0')
    function pad2Date(n) { return String(n).padStart(2, '0') }
    function formatDateTime(ms) {
      const d = new Date(ms)
      return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()} ${pad2Date(d.getHours())}:${pad2Date(d.getMinutes())}`
    }
    function formatSize(bytes) {
      const n = Number(bytes) || 0
      if (n < 1024) return `${n} B`
      if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
      if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`
      return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`
    }
    /** 与 Host 的 expiryOf 保持一致，用于设置保留期前的到期数量预估。 */
    function expiryOf(mtimeMs, archivedAtMs, retentionDays) {
      const span = retentionDays * DAY_MS
      const fromMtime = mtimeMs + span
      return fromMtime <= archivedAtMs ? archivedAtMs + span : fromMtime
    }
    function fill(template, params) {
      let text = String(template)
      if (params) {
        for (const [key, value] of Object.entries(params)) text = text.split(`{${key}}`).join(String(value))
      }
      return text
    }
    function apiUrl(relative) {
      if (typeof document === 'undefined') return `/${relative}`
      return new URL(relative, document.baseURI).pathname
    }
    async function readJson(res) {
      let body = null
      try { body = await res.json() } catch { body = null }
      if (!res.ok) {
        const message = body && body.message ? body.message : `HTTP ${res.status}`
        const error = new Error(message)
        error.code = body && body.code
        throw error
      }
      return body
    }
    async function apiGet(name) {
      return readJson(await fetch(apiUrl(API_BASE + name), { cache: 'no-store', credentials: 'same-origin' }))
    }
    async function apiPost(name, payload) {
      return readJson(await fetch(apiUrl(API_BASE + name), {
        method: 'POST',
        cache: 'no-store',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload || {}),
      }))
    }
    function sleep(ms) { return new Promise(resolve => setTimeout(resolve, ms)) }
    function prefersReducedMotion() {
      try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches } catch { return false }
    }

    // ---------- icons (self-drawn SVG) ----------
    function Svg({ size = 20, viewBox = '0 0 24 24', children, className }) {
      return h('svg', {
        className, width: size, height: size, viewBox, fill: 'none',
        'aria-hidden': true, focusable: 'false',
      }, children)
    }
    function TrashIcon({ size = 20, className }) {
      return h(Svg, { size, className }, h('path', {
        d: 'M7 21q-.825 0-1.412-.587Q5 19.825 5 19V6H4V4h5V3h6v1h5v2h-1v13q0 .825-.587 1.413Q17.825 21 17 21Zm10-15H7v13h10V6ZM9 17h2V8H9Zm4 0h2V8h-2Z',
        fill: 'currentColor',
      }))
    }
    function RestoreIcon({ size = 18, className }) {
      return h(Svg, { size, className }, h('path', {
        d: 'M12 20q-3.35 0-5.675-2.325T4 12q0-3.35 2.325-5.675T12 4q1.725 0 3.3.712T18.15 6.7V4h2v7h-7V9h3.8q-.85-1.5-2.275-2.25T12 6Q9.5 6 7.75 7.75T6 12q0 2.5 1.75 4.25T12 18q1.95 0 3.45-1.075T17.5 14h2.05q-.6 2.65-2.675 4.325T12 20Z',
        fill: 'currentColor',
      }))
    }
    function RefreshIcon({ size = 18, className }) {
      return h(Svg, { size, className }, h('path', {
        d: 'M12 20q-3.35 0-5.675-2.325T4 12q0-3.35 2.325-5.675T12 4q1.725 0 3.3.712T18.15 6.7V4h2v7h-7V9h3.8q-.85-1.5-2.275-2.25T12 6Q9.5 6 7.75 7.75T6 12q0 2.5 1.75 4.25T12 18q1.95 0 3.45-1.075T17.5 14h2.05q-.6 2.65-2.675 4.325T12 20Z',
        fill: 'currentColor',
      }))
    }
    function EmptyIllustration() {
      return h(Svg, { size: 132, viewBox: '0 0 132 132', className: 'srb-empty-art' },
        h('circle', { cx: 66, cy: 66, r: 62, fill: 'var(--srb-tonal-container)' }),
        h('circle', { cx: 100, cy: 34, r: 12, fill: 'var(--srb-tonal-accent)', opacity: 0.55 }),
        h('circle', { cx: 28, cy: 96, r: 8, fill: 'var(--srb-tonal-accent)', opacity: 0.45 }),
        h('g', { transform: 'translate(34 30)' },
          h('path', { d: 'M9 12h46v40a12 12 0 0 1-12 12H21a12 12 0 0 1-12-12V12Z', fill: 'var(--srb-tonal-accent)', opacity: 0.35 }),
          h('rect', { x: 2, y: 6, width: 60, height: 10, rx: 5, fill: 'var(--srb-tonal-accent)' }),
          h('rect', { x: 21, y: 0, width: 22, height: 8, rx: 4, fill: 'var(--srb-tonal-accent)' }),
          h('rect', { x: 21, y: 29, width: 6, height: 22, rx: 3, fill: 'var(--srb-tonal-accent)', opacity: 0.8 }),
          h('rect', { x: 37, y: 29, width: 6, height: 22, rx: 3, fill: 'var(--srb-tonal-accent)', opacity: 0.8 }),
        ),
      )
    }

    // ---------- dialog with focus trap / Escape ----------
    function Modal({ title, titleId, children, onClose, initialFocusRef, busy, labelledBy }) {
      const dialogRef = useRef(null)
      const openedAtRef = useRef(Date.now())
      const [mounted, setMounted] = useState(false)
      useEffect(() => {
        const raf = requestAnimationFrame(() => setMounted(true))
        return () => cancelAnimationFrame(raf)
      }, [])
      useEffect(() => {
        const previous = document.activeElement
        const timer = setTimeout(() => {
          const target = initialFocusRef && initialFocusRef.current
            ? initialFocusRef.current
            : dialogRef.current
          if (target && typeof target.focus === 'function') target.focus()
        }, 0)
        const onKeyDown = event => {
          if (event.key === 'Escape') {
            event.preventDefault()
            if (!busy) onClose()
            return
          }
          if (event.key !== 'Tab') return
          const root = dialogRef.current
          if (!root) return
          const nodes = Array.from(root.querySelectorAll(
            'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
          )).filter(node => node.offsetParent !== null)
          if (nodes.length === 0) { event.preventDefault(); return }
          const first = nodes[0]
          const last = nodes[nodes.length - 1]
          if (event.shiftKey && (document.activeElement === first || !root.contains(document.activeElement))) {
            event.preventDefault()
            last.focus()
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault()
            first.focus()
          }
        }
        document.addEventListener('keydown', onKeyDown, true)
        return () => {
          clearTimeout(timer)
          document.removeEventListener('keydown', onKeyDown, true)
          if (previous && typeof previous.focus === 'function') previous.focus()
        }
      }, [onClose, busy, initialFocusRef])
      return h('div', {
        className: `srb-scrim ${mounted ? 'is-in' : ''}`,
        onClick: event => {
          if (event.target !== event.currentTarget || busy) return
          // 刚打开的一小段时间内忽略背景点击，避免“打开弹窗的那次点击”误触关闭。
          if (Date.now() - openedAtRef.current < 400) return
          onClose()
        },
      },
        h('div', {
          ref: dialogRef,
          className: `srb-dialog ${mounted ? 'is-in' : ''}`,
          role: 'alertdialog',
          'aria-modal': 'true',
          'aria-labelledby': labelledBy || titleId,
          tabIndex: -1,
        }, children),
      )
    }

    // ---------- main panel ----------
    function RecycleBinPanel(props) {
      const t = props.t || ((key, params) => fill((zh[key] || key), params))
      const useWorkspaces = props.useWorkspaces
      const archivedIds = useWorkspaces ? useWorkspaces(state => state.archivedSessionIds) : undefined
      const archivedKey = Array.isArray(archivedIds) ? archivedIds.join('|') : ''

      const [data, setData] = useState(null)
      const [loading, setLoading] = useState(true)
      const [error, setError] = useState(null)
      const [busyId, setBusyId] = useState(null)
      const [leaving, setLeaving] = useState({}) // id -> 'unarchive' | 'delete'
      const [deleteDialog, setDeleteDialog] = useState(null) // { item, plan, loading, error }
      const [settingsDialog, setSettingsDialog] = useState(null) // { days, count }
      const [settingsBusy, setSettingsBusy] = useState(false)
      const [deleting, setDeleting] = useState(false)
      const [toast, setToast] = useState(null)
      const rootRef = useRef(null)
      const headerTrashRef = useRef(null)
      const cancelBtnRef = useRef(null)
      const settingsCancelRef = useRef(null)
      const toastTimer = useRef(null)

      const showToast = useCallback(message => {
        setToast(message)
        if (toastTimer.current) clearTimeout(toastTimer.current)
        toastTimer.current = setTimeout(() => setToast(null), 3200)
      }, [])
      useEffect(() => () => { if (toastTimer.current) clearTimeout(toastTimer.current) }, [])

      const load = useCallback(async () => {
        try {
          const next = await apiGet('state')
          setData(next)
          setError(null)
        } catch (err) {
          setError(err && err.message ? err.message : String(err))
        } finally {
          setLoading(false)
        }
      }, [])

      useEffect(() => { load() }, [load, archivedKey])
      useEffect(() => {
        const onFocus = () => { load() }
        window.addEventListener('focus', onFocus)
        return () => window.removeEventListener('focus', onFocus)
      }, [load])

      const items = data && Array.isArray(data.items) ? data.items : []
      const retentionDays = data && data.settings ? data.settings.retentionDays : 30
      const segIndex = Math.max(0, RETENTION_OPTIONS.indexOf(retentionDays))

      function flyChip(startEl, iconEl) {
        const root = rootRef.current
        if (!root || !startEl || !iconEl || prefersReducedMotion()) return
        const rootRect = root.getBoundingClientRect()
        const a = startEl.getBoundingClientRect()
        const b = iconEl.getBoundingClientRect()
        const chip = document.createElement('div')
        chip.className = 'srb-fly-chip'
        chip.innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M7 21q-.825 0-1.412-.587Q5 19.825 5 19V6H4V4h5V3h6v1h5v2h-1v13q0 .825-.587 1.413Q17.825 21 17 21Zm10-15H7v13h10V6ZM9 17h2V8H9Zm4 0h2V8h-2Z"/></svg>'
        chip.style.left = `${a.left - rootRect.left + root.scrollLeft + a.width / 2 - 26}px`
        chip.style.top = `${a.top - rootRect.top + root.scrollTop + a.height / 2 - 26}px`
        root.appendChild(chip)
        const dx = (b.left + b.width / 2) - (a.left + a.width / 2)
        const dy = (b.top + b.height / 2) - (a.top + a.height / 2)
        const animation = chip.animate([
          { transform: 'translate(0, 0) scale(1)', opacity: 0.95, offset: 0 },
          { transform: `translate(${dx * 0.55}px, ${dy * 0.4 - 36}px) scale(.82) rotate(-10deg)`, opacity: 0.9, offset: 0.55 },
          { transform: `translate(${dx}px, ${dy}px) scale(.18) rotate(0deg)`, opacity: 0, offset: 1 },
        ], { duration: 560, easing: 'cubic-bezier(.2,0,0,1)', fill: 'forwards' })
        const remove = () => { if (chip.parentNode) chip.parentNode.removeChild(chip) }
        animation.onfinish = remove
        setTimeout(remove, 900)
        if (iconEl.animate) {
          iconEl.animate([
            { transform: 'scale(1)' },
            { transform: 'scale(1.22) rotate(-8deg)', offset: 0.55 },
            { transform: 'scale(1)' },
          ], { duration: 560, delay: 380, easing: 'cubic-bezier(.34,1.56,.64,1)' })
        }
      }

      async function doUnarchive(item, event) {
        if (busyId) return
        setBusyId(item.id)
        setLeaving(prev => ({ ...prev, [item.id]: 'unarchive' }))
        await sleep(prefersReducedMotion() ? 0 : 170)
        try {
          const next = await apiPost('unarchive', { sessionId: item.id })
          setData(next)
          showToast(fill(t('toastUnarchived'), { title: item.title }))
        } catch (err) {
          showToast(fill(t('toastError'), { msg: err && err.message ? err.message : String(err) }))
          load()
        } finally {
          setBusyId(null)
          setLeaving(prev => { const copy = { ...prev }; delete copy[item.id]; return copy })
        }
      }

      async function openDeleteDialog(item) {
        if (busyId) return
        setDeleteDialog({ item, plan: null, loading: true, error: null })
        try {
          const response = await apiPost('plan', { sessionId: item.id })
          setDeleteDialog({ item, plan: response.plan, loading: false, error: null })
        } catch (err) {
          setDeleteDialog({ item, plan: null, loading: false, error: err && err.message ? err.message : String(err) })
        }
      }

      async function confirmDelete(event) {
        if (!deleteDialog || !deleteDialog.plan || deleting) return
        const item = deleteDialog.item
        setDeleting(true)
        flyChip(event && event.currentTarget ? event.currentTarget : null, headerTrashRef.current)
        setLeaving(prev => ({ ...prev, [item.id]: 'delete' }))
        try {
          const next = await apiPost('delete', { sessionId: item.id })
          setDeleteDialog(null)
          setData(next)
          showToast(fill(t('toastDeleted'), { title: item.title }))
        } catch (err) {
          setDeleteDialog(null)
          showToast(fill(t('toastError'), { msg: err && err.message ? err.message : String(err) }))
          load()
        } finally {
          setDeleting(false)
          setLeaving(prev => { const copy = { ...prev }; delete copy[item.id]; return copy })
        }
      }

      async function applyRetention(days) {
        setSettingsBusy(true)
        try {
          const next = await apiPost('settings', { retentionDays: days })
          setData(next)
          setSettingsDialog(null)
          showToast(fill(t('toastSettings'), { n: days }))
        } catch (err) {
          setSettingsDialog(null)
          showToast(fill(t('toastError'), { msg: err && err.message ? err.message : String(err) }))
        } finally {
          setSettingsBusy(false)
        }
      }

      function pickRetention(days) {
        if (!data || settingsBusy || days === retentionDays) return
        const now = Date.now()
        const affected = items.filter(item => expiryOf(item.mtime, item.archivedAt, days) <= now).length
        if (affected > 0) setSettingsDialog({ days, count: affected })
        else applyRetention(days)
      }

      // ---------- render pieces ----------
      const header = h('header', { className: 'srb-hero' },
        h('div', { className: 'srb-hero-glow', 'aria-hidden': true }),
        h('div', { className: 'srb-hero-main' },
          h('div', { className: 'srb-title-row' },
            h('span', { className: 'srb-title-icon', ref: headerTrashRef }, h(TrashIcon, { size: 28 })),
            h('h1', { className: 'srb-title' }, t('title')),
          ),
          h('p', { className: 'srb-subtitle' }, t('subtitle')),
        ),
        h('div', { className: 'srb-retention' },
          h('span', { className: 'srb-retention-label', id: 'srb-retention-label' }, t('retention')),
          h('div', {
            className: 'srb-seg', role: 'group', 'aria-labelledby': 'srb-retention-label',
            style: { '--srb-seg-index': segIndex },
            'aria-label': t('ariaRetention'),
          },
            h('span', { className: 'srb-seg-thumb', 'aria-hidden': true }),
            RETENTION_OPTIONS.map(days => h('button', {
              key: days,
              type: 'button',
              className: `srb-seg-item ${days === retentionDays ? 'is-active' : ''}`,
              'aria-pressed': days === retentionDays,
              disabled: settingsBusy,
              onClick: () => pickRetention(days),
            }, fill(t('days'), { n: days }))),
          ),
        ),
      )

      let body
      if (loading && !data) {
        body = h('div', { className: 'srb-loading' },
          h('span', { className: 'srb-spinner', 'aria-hidden': true }),
          h('span', null, t('loading')),
        )
      } else if (error && !data) {
        body = h('div', { className: 'srb-error', role: 'alert' },
          h('div', { className: 'srb-error-title' }, t('errorTitle')),
          h('div', { className: 'srb-error-text' }, error),
          h('button', { type: 'button', className: 'srb-btn srb-btn-tonal', onClick: () => { setLoading(true); load() } }, t('retry')),
        )
      } else {
        const countLine = h('div', { className: 'srb-toolbar' },
          h('div', { className: 'srb-count-chip' },
            h(TrashIcon, { size: 16 }),
            h('span', null, fill(t('count'), { n: items.length })),
          ),
          h('button', {
            type: 'button', className: 'srb-icon-btn', title: t('refresh'), 'aria-label': t('refresh'),
            onClick: () => { load() },
          }, h(RefreshIcon, { size: 18 })),
        )

        if (items.length === 0) {
          body = h(React.Fragment, null, countLine,
            h('div', { className: 'srb-empty' },
              h(EmptyIllustration),
              h('div', { className: 'srb-empty-title' }, t('emptyTitle')),
              h('div', { className: 'srb-empty-desc' }, t('emptyDesc')),
            ),
          )
        } else {
          body = h(React.Fragment, null, countLine,
            h('ul', { className: 'srb-list' },
              items.map((item, index) => {
                const state = leaving[item.id]
                const leavingClass = state === 'unarchive' ? ' is-leaving-unarchive'
                  : state === 'delete' ? ' is-leaving-delete' : ''
                const childBadge = item.childCount > 0
                  ? h('span', { className: 'srb-badge' }, fill(t('childBadge'), { n: item.childCount }))
                  : null
                return h('li', {
                  key: item.id,
                  className: `srb-item${leavingClass}`,
                  style: { '--srb-i': Math.min(index, 12) },
                },
                  h('div', { className: 'srb-item-clip' },
                    h('div', { className: 'srb-row', tabIndex: 0, 'aria-label': item.title },
                      h('div', { className: 'srb-row-main' },
                        h('div', { className: 'srb-row-title-line' },
                          h('span', { className: 'srb-row-title', title: item.title }, item.title),
                          childBadge,
                        ),
                        h('div', { className: 'srb-row-sub' },
                          item.workspace ? h('span', { className: 'srb-row-workspace' }, fill(t('rowMeta'), { name: item.workspace })) : null,
                          h('span', { className: `srb-row-expiry ${item.expired ? 'is-expired' : ''}` },
                            item.expired ? t('expired') : fill(t('expires'), { time: formatDateTime(item.expiresAt) }),
                          ),
                        ),
                      ),
                      h('div', { className: 'srb-row-date' }, fill(t('lastModified'), { time: formatDateTime(item.mtime) })),
                      h('div', { className: 'srb-row-actions' },
                        h('button', {
                          type: 'button',
                          className: 'srb-btn srb-btn-tonal',
                          disabled: busyId === item.id,
                          onClick: event => doUnarchive(item, event),
                        }, h(RestoreIcon, { size: 16 }), h('span', null, t('unarchive'))),
                        h('button', {
                          type: 'button',
                          className: 'srb-btn srb-btn-danger',
                          disabled: busyId === item.id,
                          onClick: () => openDeleteDialog(item),
                        }, h(TrashIcon, { size: 16 }), h('span', null, t('remove'))),
                      ),
                    ),
                  ),
                )
              }),
            ),
          )
        }
      }

      // Delete confirmation dialog
      const deleteDialogEl = deleteDialog ? h(Modal, {
        titleId: 'srb-delete-dialog-title',
        onClose: () => { if (!deleting) setDeleteDialog(null) },
        initialFocusRef: cancelBtnRef,
        busy: deleting,
      },
        h('div', { className: 'srb-dialog-icon', 'aria-hidden': true }, h(TrashIcon, { size: 26 })),
        h('h2', { className: 'srb-dialog-title', id: 'srb-delete-dialog-title' }, t('dialogTitle')),
        h('p', { className: 'srb-dialog-body' }, fill(t('dialogBody'), { title: deleteDialog.item.title })),
        deleteDialog.loading
          ? h('div', { className: 'srb-dialog-loading' },
              h('span', { className: 'srb-spinner', 'aria-hidden': true }), h('span', null, t('planLoading')))
          : deleteDialog.error
            ? h('div', { className: 'srb-dialog-error', role: 'alert' }, deleteDialog.error)
            : h(React.Fragment, null,
                h('ul', { className: 'srb-dialog-list' },
                  h('li', null, deleteDialog.plan.descendants.length > 0
                    ? fill(t('dialogSessions'), { n: deleteDialog.plan.descendants.length })
                    : t('dialogSessionsNone')),
                  deleteDialog.plan.attachments.exclusiveCount > 0
                    ? h('li', null, fill(t('dialogAttachments'), {
                        n: deleteDialog.plan.attachments.exclusiveCount,
                        size: formatSize(deleteDialog.plan.attachments.exclusiveBytes),
                      }))
                    : null,
                  deleteDialog.plan.worktrees.filter(w => w.exists).length > 0
                    ? h('li', null, fill(t('dialogWorktrees'), { n: deleteDialog.plan.worktrees.filter(w => w.exists).length }))
                    : null,
                ),
                deleteDialog.plan.worktrees.filter(w => w.exists).length > 0
                  ? h('div', { className: 'srb-dialog-wt' },
                      h('div', { className: 'srb-dialog-wt-head' }, t('dialogWorktreesHeader')),
                      deleteDialog.plan.worktrees.filter(w => w.exists).map(w =>
                        h('div', { key: w.path, className: 'srb-dialog-wt-path' }, w.path)),
                    )
                  : null,
                h('p', { className: 'srb-dialog-note' }, t('dialogNote')),
              ),
        h('div', { className: 'srb-dialog-actions' },
          h('button', {
            ref: cancelBtnRef, type: 'button', className: 'srb-btn srb-btn-text',
            disabled: deleting, onClick: () => setDeleteDialog(null),
          }, t('cancel')),
          h('button', {
            type: 'button', className: 'srb-btn srb-btn-filled-danger',
            disabled: deleting || deleteDialog.loading || !!deleteDialog.error,
            onClick: confirmDelete,
          }, deleting ? t('deleting') : t('confirmDelete')),
        ),
      ) : null

      // Retention shortening dialog
      const settingsDialogEl = settingsDialog ? h(Modal, {
        titleId: 'srb-settings-dialog-title',
        onClose: () => { if (!settingsBusy) setSettingsDialog(null) },
        initialFocusRef: settingsCancelRef,
        busy: settingsBusy,
      },
        h('div', { className: 'srb-dialog-icon is-warn', 'aria-hidden': true }, h(RefreshIcon, { size: 26 })),
        h('h2', { className: 'srb-dialog-title', id: 'srb-settings-dialog-title' }, fill(t('retentionDialogTitle'), { n: settingsDialog.days })),
        h('p', { className: 'srb-dialog-body' }, fill(t('retentionDialogBody'), { n: settingsDialog.count })),
        h('div', { className: 'srb-dialog-actions' },
          h('button', {
            ref: settingsCancelRef, type: 'button', className: 'srb-btn srb-btn-text',
            disabled: settingsBusy, onClick: () => setSettingsDialog(null),
          }, t('cancel')),
          h('button', {
            type: 'button', className: 'srb-btn srb-btn-filled',
            disabled: settingsBusy, onClick: () => applyRetention(settingsDialog.days),
          }, t('retentionDialogOk')),
        ),
      ) : null

      return h('div', { className: 'srb-root', ref: rootRef },
        h('style', null, CSS),
        h('div', { className: 'srb-page' },
          header,
          body,
        ),
        toast ? h('div', { className: 'srb-snackbar', role: 'status', 'aria-live': 'polite' }, toast) : null,
        deleteDialogEl,
        settingsDialogEl,
      )
    }

    function SidebarIcon(props) {
      const size = props && props.size ? props.size : 16
      const active = !!(props && props.active)
      return h('span', {
        className: `srb-nav-icon ${active ? 'is-active' : ''}`,
        style: { width: size, height: size },
      }, h(TrashIcon, { size }))
    }

    // ---------- styles ----------
    const CSS = `
.srb-root{
  --srb-ease: cubic-bezier(.2,0,0,1);
  --srb-spring: cubic-bezier(.34,1.56,.64,1);
  /* Material 3 基线配色（紫色种子），浅色；深色在 body[data-ds-dark-theme] 下覆盖 */
  --srb-m3-primary: #6750A4;
  --srb-m3-on-primary: #FFFFFF;
  --srb-m3-primary-container: #EADDFF;
  --srb-m3-on-primary-container: #21005D;
  --srb-m3-surface: #FEF7FF;
  --srb-m3-surface-container: #F3EDF7;
  --srb-m3-surface-high: #ECE6F0;
  --srb-m3-on-surface: #1D1B20;
  --srb-m3-on-surface-variant: #49454F;
  --srb-m3-outline: #79747E;
  --srb-m3-outline-variant: #CAC4D0;
  --srb-m3-error: #B3261E;
  --srb-m3-on-error: #FFFFFF;
  --srb-m3-error-container: #F9DEDC;
  --srb-m3-on-error-container: #410E0B;
  --srb-m3-inverse-surface: #322F35;
  --srb-m3-inverse-on-surface: #F5EFF7;
  --srb-brand: var(--srb-m3-primary);
  --srb-on-brand: var(--srb-m3-on-primary);
  --srb-primary: var(--srb-m3-on-surface);
  --srb-secondary: var(--srb-m3-on-surface-variant);
  --srb-surface: var(--srb-m3-surface);
  --srb-surface-1: var(--srb-m3-surface-container);
  --srb-surface-2: var(--srb-m3-surface-high);
  --srb-outline: var(--srb-m3-outline-variant);
  --srb-outline-strong: var(--srb-m3-outline);
  --srb-error: var(--srb-m3-error);
  --srb-tonal-container: var(--srb-m3-primary-container);
  --srb-tonal-accent: var(--srb-m3-primary);
  --srb-tonal-hover: color-mix(in srgb, var(--srb-m3-primary) 18%, var(--srb-m3-primary-container));
  --srb-error-container: var(--srb-m3-error-container);
  position: relative;
  box-sizing: border-box;
  height: 100%;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  color: var(--srb-primary);
  font-family: "Segoe UI Variable", "Segoe UI Variable Display", "Microsoft YaHei UI", "Microsoft YaHei", system-ui, -apple-system, "Segoe UI", sans-serif;
  background:
    radial-gradient(1200px 480px at 88% -12%, color-mix(in srgb, var(--srb-brand) 22%, transparent), transparent 70%),
    radial-gradient(900px 420px at -8% 8%, color-mix(in srgb, var(--srb-brand) 12%, transparent), transparent 70%),
    var(--srb-surface);
  scroll-behavior: smooth;
}
body[data-ds-dark-theme] .srb-root{
  --srb-m3-primary: #D0BCFF;
  --srb-m3-on-primary: #381E72;
  --srb-m3-primary-container: #4F378B;
  --srb-m3-on-primary-container: #EADDFF;
  --srb-m3-surface: #141218;
  --srb-m3-surface-container: #211F26;
  --srb-m3-surface-high: #2B2930;
  --srb-m3-on-surface: #E6E0E9;
  --srb-m3-on-surface-variant: #CAC4D0;
  --srb-m3-outline: #938F99;
  --srb-m3-outline-variant: #49454F;
  --srb-m3-error: #F2B8B5;
  --srb-m3-on-error: #601410;
  --srb-m3-error-container: #8C1D18;
  --srb-m3-on-error-container: #F9DEDC;
  --srb-m3-inverse-surface: #E6E0E9;
  --srb-m3-inverse-on-surface: #322F35;
}
.srb-root *{box-sizing:border-box}
.srb-page{
  max-width: 1060px;
  margin: 0 auto;
  padding: 28px 32px 96px;
  display: flex;
  flex-direction: column;
  gap: 18px;
  animation: srb-page-in .34s var(--srb-ease) both;
}
@keyframes srb-page-in{
  from{opacity:0; transform: translateY(14px) scale(.985)}
  to{opacity:1; transform:none}
}
.srb-hero{
  position:relative;
  overflow:hidden;
  display:flex;
  align-items:center;
  justify-content:space-between;
  gap: 24px;
  flex-wrap: wrap;
  padding: 26px 28px;
  border-radius: 32px;
  background: color-mix(in srgb, var(--srb-surface-1) 82%, var(--srb-brand) 18%);
  border: 1px solid var(--srb-outline);
  box-shadow: 0 1px 2px rgba(0,0,0,.12), 0 8px 28px -18px color-mix(in srgb, var(--srb-brand) 55%, transparent);
}
.srb-hero-glow{
  position:absolute; inset:-40% -10% auto auto; width: 340px; height: 340px; border-radius: 50%;
  background: radial-gradient(circle at center, color-mix(in srgb, var(--srb-brand) 40%, transparent), transparent 68%);
  filter: blur(8px); pointer-events:none;
}
.srb-hero-main{position:relative; min-width:0; flex:1 1 320px}
.srb-title-row{display:flex; align-items:center; gap:12px}
.srb-title-icon{
  display:inline-flex; align-items:center; justify-content:center;
  width: 52px; height: 52px; border-radius: 18px;
  color: color-mix(in srgb, var(--srb-primary) 92%, var(--srb-brand));
  background: var(--srb-tonal-container);
  transition: transform .3s var(--srb-spring);
}
.srb-title{margin:0; font-size: 34px; line-height: 40px; font-weight: 640; letter-spacing: -.6px}
.srb-subtitle{margin: 10px 0 0 64px; color: var(--srb-secondary); font-size: 14px; line-height: 22px; max-width: 620px}
.srb-retention{position:relative; display:flex; flex-direction:column; gap:8px; align-items:flex-start}
.srb-retention-label{font-size: 12px; color: var(--srb-secondary); letter-spacing: .2px; padding-left: 6px}
.srb-seg{
  position:relative; display:grid; grid-template-columns: repeat(3, 1fr); align-items:center;
  padding: 4px; border-radius: 999px; min-width: 246px;
  background: color-mix(in srgb, var(--srb-surface-2) 72%, transparent);
  border: 1px solid var(--srb-outline);
}
.srb-seg-thumb{
  position:absolute; top:4px; bottom:4px; left:4px; width: calc((100% - 8px) / 3);
  border-radius: 999px; background: var(--srb-brand);
  transform: translateX(calc(var(--srb-seg-index, 0) * 100%));
  transition: transform .38s var(--srb-spring);
  box-shadow: 0 2px 10px -2px color-mix(in srgb, var(--srb-brand) 70%, transparent);
  pointer-events:none;
}
.srb-seg-item{
  position:relative; z-index:1; appearance:none; border:0; background:transparent; cursor:pointer;
  height: 34px; padding: 0 14px; border-radius: 999px;
  font: inherit; font-size: 13px; font-weight: 560; color: var(--srb-secondary);
  transition: color .2s ease, transform .2s var(--srb-spring);
}
.srb-seg-item:hover{color: var(--srb-primary)}
.srb-seg-item:active{transform: scale(.96)}
.srb-seg-item.is-active{color: var(--srb-on-brand)}
.srb-seg-item:focus-visible{outline: 2px solid var(--srb-primary); outline-offset: 2px}
.srb-seg-item:disabled{cursor: default; opacity:.7}

.srb-toolbar{display:flex; align-items:center; justify-content:space-between; gap:12px; padding: 0 4px}
.srb-count-chip{
  display:inline-flex; align-items:center; gap:8px; height: 34px; padding: 0 14px;
  border-radius: 999px; background: var(--srb-tonal-container); color: var(--srb-primary);
  font-size: 13px; font-weight: 560;
}
.srb-icon-btn{
  display:inline-flex; align-items:center; justify-content:center; width: 38px; height: 38px;
  border-radius: 999px; border: 1px solid var(--srb-outline); background: transparent; color: var(--srb-secondary);
  cursor:pointer; transition: background .2s ease, color .2s ease, transform .25s var(--srb-spring), border-color .2s ease;
}
.srb-icon-btn:hover{background: var(--srb-tonal-container); color: var(--srb-primary); border-color: var(--srb-outline-strong)}
.srb-icon-btn:active{transform: scale(.9) rotate(-18deg)}
.srb-icon-btn:focus-visible{outline: 2px solid var(--srb-brand); outline-offset: 2px}

.srb-list{list-style:none; margin:0; padding:0; display:flex; flex-direction:column}
.srb-item{
  display:grid; grid-template-rows: 1fr; opacity:1;
  animation: srb-row-in .42s var(--srb-ease) both;
  animation-delay: calc(var(--srb-i, 0) * 26ms);
  transition: grid-template-rows .36s var(--srb-ease), opacity .26s ease, transform .36s var(--srb-ease);
}
@keyframes srb-row-in{
  from{opacity:0; transform: translateY(12px) scale(.985)}
  to{opacity:1; transform:none}
}
.srb-item-clip{overflow:hidden; min-height:0; padding-bottom: 12px; transition: padding-bottom .36s var(--srb-ease)}
.srb-item.is-leaving-unarchive{grid-template-rows:0fr; opacity:0; transform: translateX(-44px) scale(.94)}
.srb-item.is-leaving-delete{grid-template-rows:0fr; opacity:0; transform: scale(.9) translateY(-6px)}
.srb-item.is-leaving-unarchive .srb-item-clip,
.srb-item.is-leaving-delete .srb-item-clip{padding-bottom:0}

.srb-row{
  display:grid; grid-template-columns: minmax(0,1fr) auto auto; align-items:center; gap: 18px;
  padding: 16px 20px; border-radius: 28px; outline:none;
  background: color-mix(in srgb, var(--srb-surface-1) 86%, var(--srb-brand) 6%);
  border: 1px solid var(--srb-outline);
  transition: background .24s ease, border-color .24s ease, box-shadow .3s var(--srb-ease), transform .3s var(--srb-spring);
}
.srb-row:hover, .srb-row:focus-within{
  background: color-mix(in srgb, var(--srb-surface-2) 78%, var(--srb-brand) 14%);
  border-color: color-mix(in srgb, var(--srb-brand) 42%, var(--srb-outline));
  box-shadow: 0 10px 30px -18px color-mix(in srgb, var(--srb-brand) 60%, transparent);
  transform: translateY(-1px);
}
.srb-row-main{min-width:0; display:flex; flex-direction:column; gap:6px}
.srb-row-title-line{display:flex; align-items:center; gap:10px; min-width:0}
.srb-row-title{font-size: 15px; font-weight: 620; letter-spacing: -.1px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap}
.srb-badge{
  flex:none; font-size: 11px; line-height: 20px; padding: 0 9px; border-radius: 999px;
  background: var(--srb-tonal-container); color: var(--srb-primary); font-weight: 560;
}
.srb-row-sub{display:flex; align-items:center; gap: 10px; flex-wrap:wrap; font-size: 12px; line-height: 18px; color: var(--srb-secondary)}
.srb-row-workspace{max-width: 260px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap}
.srb-row-expiry{color: color-mix(in srgb, var(--srb-secondary) 86%, transparent)}
.srb-row-expiry.is-expired{color: var(--srb-error); font-weight:560}
.srb-row-date{
  font-size: 12.5px; color: var(--srb-secondary); white-space:nowrap; font-variant-numeric: tabular-nums;
  padding-right: 4px;
}
.srb-row-actions{display:flex; align-items:center; gap:8px; justify-content:flex-end; opacity:0; transform: translateX(10px) scale(.98); transition: opacity .22s ease, transform .34s var(--srb-spring)}
.srb-row:hover .srb-row-actions, .srb-row:focus-within .srb-row-actions{opacity:1; transform:none}
@media (hover:none){ .srb-row-actions{opacity:1; transform:none} }

.srb-btn{
  display:inline-flex; align-items:center; justify-content:center; gap:6px; height: 36px; padding: 0 16px;
  border-radius: 999px; border: 0; font: inherit; font-size: 13px; font-weight: 580; cursor:pointer;
  white-space:nowrap; transition: background .2s ease, transform .22s var(--srb-spring), box-shadow .2s ease, color .2s ease;
}
.srb-btn:active{transform: scale(.95)}
.srb-btn:focus-visible{outline: 2px solid var(--srb-brand); outline-offset: 2px}
.srb-btn:disabled{opacity:.55; cursor:default; transform:none}
.srb-btn-tonal{background: var(--srb-tonal-container); color: var(--srb-primary)}
.srb-btn-tonal:hover:not(:disabled){background: var(--srb-tonal-hover)}
.srb-btn-danger{background: var(--srb-error-container); color: var(--srb-error)}
.srb-btn-danger:hover:not(:disabled){background: color-mix(in srgb, var(--srb-error) 28%, transparent)}
.srb-btn-text{background: transparent; color: var(--srb-brand); padding: 0 14px}
.srb-btn-text:hover:not(:disabled){background: var(--srb-tonal-container)}
.srb-btn-filled{background: var(--srb-brand); color: var(--srb-on-brand)}
.srb-btn-filled:hover:not(:disabled){background: color-mix(in srgb, var(--srb-brand) 86%, var(--srb-primary))}
.srb-btn-filled-danger{background: var(--srb-m3-error); color: var(--srb-m3-on-error)}
.srb-btn-filled-danger:hover:not(:disabled){background: color-mix(in srgb, var(--srb-m3-error) 86%, var(--srb-primary))}

.srb-empty{
  display:flex; flex-direction:column; align-items:center; text-align:center; gap: 12px;
  padding: 56px 16px 72px; color: var(--srb-secondary);
}
.srb-empty-art{animation: srb-float 5.5s ease-in-out infinite}
@keyframes srb-float{0%,100%{transform: translateY(0)}50%{transform: translateY(-8px)}}
.srb-empty-title{font-size: 20px; font-weight: 620; color: var(--srb-primary)}
.srb-empty-desc{font-size: 13px; line-height: 22px; max-width: 420px}

.srb-loading{display:flex; align-items:center; justify-content:center; gap: 12px; padding: 72px 0; color: var(--srb-secondary); font-size: 14px}
.srb-spinner{
  width: 18px; height: 18px; border-radius: 50%; flex:none;
  border: 2px solid color-mix(in srgb, var(--srb-brand) 25%, transparent);
  border-top-color: var(--srb-brand); animation: srb-spin .8s linear infinite;
}
@keyframes srb-spin{to{transform: rotate(360deg)}}
.srb-error{display:flex; flex-direction:column; align-items:flex-start; gap:10px; padding: 22px 24px; border-radius: 24px; background: var(--srb-error-container); border: 1px solid color-mix(in srgb, var(--srb-error) 35%, transparent)}
.srb-error-title{font-weight: 620; color: var(--srb-error)}
.srb-error-text{font-size: 13px; color: var(--srb-secondary); word-break: break-word}
.srb-error .srb-btn-tonal{background: color-mix(in srgb, var(--srb-error) 20%, transparent)}

.srb-snackbar{
  position: absolute; left: 50%; bottom: 28px; transform: translateX(-50%);
  max-width: min(640px, calc(100% - 48px)); padding: 13px 20px; border-radius: 18px;
  background: var(--srb-m3-inverse-surface);
  color: var(--srb-m3-inverse-on-surface); font-size: 13px; line-height: 20px;
  border: 1px solid color-mix(in srgb, var(--srb-m3-inverse-on-surface) 18%, transparent);
  box-shadow: 0 16px 40px -16px rgba(0,0,0,.55);
  animation: srb-snack-in .34s var(--srb-spring) both;
  z-index: 40; pointer-events:none;
}
@keyframes srb-snack-in{from{opacity:0; transform: translate(-50%, 16px) scale(.94)} to{opacity:1; transform: translate(-50%, 0) scale(1)}}

.srb-scrim{
  position: fixed; inset: 0; z-index: 1200; display:flex; align-items:center; justify-content:center;
  padding: 24px; background: rgba(0,0,0,0); backdrop-filter: blur(0px);
  transition: background .24s ease, backdrop-filter .24s ease;
}
.srb-scrim.is-in{background: rgba(0,0,0,.46); backdrop-filter: blur(6px)}
.srb-dialog{
  width: min(520px, 100%); max-height: calc(100vh - 64px); overflow-y: auto; outline: none;
  border-radius: 32px; padding: 28px 28px 22px;
  background: color-mix(in srgb, var(--srb-surface-1) 92%, var(--srb-brand) 8%);
  border: 1px solid var(--srb-outline-strong);
  box-shadow: 0 30px 80px -24px rgba(0,0,0,.7);
  color: var(--srb-primary);
  transform: translateY(18px) scale(.94); opacity:0;
  transition: transform .34s var(--srb-spring), opacity .22s ease;
}
.srb-dialog.is-in{transform:none; opacity:1}
.srb-dialog-icon{
  width: 56px; height: 56px; border-radius: 20px; display:inline-flex; align-items:center; justify-content:center;
  background: var(--srb-error-container); color: var(--srb-error); margin-bottom: 14px;
}
.srb-dialog-icon.is-warn{background: var(--srb-tonal-container); color: var(--srb-primary)}
.srb-dialog-title{margin: 0 0 10px; font-size: 22px; line-height: 28px; font-weight: 640; letter-spacing: -.2px}
.srb-dialog-body{margin: 0 0 14px; font-size: 14px; line-height: 22px; color: var(--srb-secondary); word-break: break-word}
.srb-dialog-loading{display:flex; align-items:center; gap:10px; font-size:13px; color: var(--srb-secondary); padding: 8px 0 14px}
.srb-dialog-error{margin: 0 0 12px; padding: 10px 14px; border-radius: 16px; background: var(--srb-error-container); color: var(--srb-error); font-size: 13px; line-height: 20px}
.srb-dialog-list{margin: 0 0 12px; padding: 12px 16px 12px 30px; border-radius: 20px; background: color-mix(in srgb, var(--srb-surface-2) 60%, transparent); border: 1px solid var(--srb-outline); font-size: 13px; line-height: 24px; color: var(--srb-primary)}
.srb-dialog-wt{margin: 0 0 12px; padding: 10px 14px; border-radius: 16px; background: color-mix(in srgb, var(--srb-surface-2) 60%, transparent); border: 1px solid var(--srb-outline)}
.srb-dialog-wt-head{font-size: 12px; color: var(--srb-secondary); margin-bottom: 4px}
.srb-dialog-wt-path{font-size: 12px; line-height: 18px; color: var(--srb-primary); word-break: break-all; font-family: ui-monospace, "Cascadia Mono", Consolas, monospace}
.srb-dialog-note{margin: 0 0 16px; font-size: 12px; line-height: 19px; color: var(--srb-secondary)}
.srb-dialog-actions{display:flex; justify-content:flex-end; gap: 8px; flex-wrap: wrap; padding-top: 4px}

.srb-fly-chip{
  position:absolute; width: 52px; height: 52px; border-radius: 18px; display:flex; align-items:center; justify-content:center;
  background: var(--srb-error-container); color: var(--srb-error); pointer-events:none; z-index: 60;
  box-shadow: 0 10px 24px -10px rgba(0,0,0,.5); will-change: transform, opacity;
}

.srb-nav-icon{display:inline-flex; align-items:center; justify-content:center}

@media (max-width: 760px){
  .srb-page{padding: 20px 16px 88px}
  .srb-hero{padding: 20px; border-radius: 28px}
  .srb-title{font-size: 28px; line-height: 34px}
  .srb-subtitle{margin-left: 0; margin-top: 12px}
  .srb-row{grid-template-columns: minmax(0,1fr); gap: 10px; padding: 16px}
  .srb-row-date{padding-right: 0}
  .srb-row-actions{opacity:1; transform:none; justify-content:flex-start; flex-wrap: wrap}
}
@media (prefers-reduced-motion: reduce){
  .srb-root *, .srb-root *::before, .srb-root *::after{
    animation-duration: .001ms !important; animation-iteration-count: 1 !important;
    transition-duration: .001ms !important; scroll-behavior: auto !important;
  }
}
`

    return {
      name: 'session-recycle-bin',
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'session-recycle-bin: locale')
        const t = ctx.locale.bind(NS)

        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: PANEL_ID,
          order: 40,
          label: () => t('nav'),
          locale: NS,
        }, SidebarIcon))

        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: PANEL_ID,
          locale: NS,
        }, RecycleBinPanel))
      },
    }
  },
})
