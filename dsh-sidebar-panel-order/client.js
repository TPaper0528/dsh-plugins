/**
 * 侧栏排序（dsh-sidebar-panel-order）Client 半。
 *
 * 做法：
 * - 订阅 sidebar.panellist 槽位，按当前生效的条目（含“插件”“插件市场”等）排序；
 * - 以同 id、更低优先级重注册每个条目，组件 = 原图标组件 + 一个“三条杠”拖动手柄；
 *   这样顺序由 order 决定，而原插件的图标/角标（例如插件市场的装饰）保持不变；
 * - 悬停条目时手柄出现在原生“固定”图钉左侧；按住手柄上下拖动，松手后应用新顺序；
 * - 动效（未开启“减少动态效果”时）：整行幽灵副本跟随指针，原行收起，其他行用 FLIP
 *   位移平滑让位；松手时幽灵吸附到落点后提交顺序，Esc / 失焦 / pointercancel 时飞回原位；
 * - 开启“减少动态效果”时退回静态模式：原行半透明 + 落点指示线，不做幽灵跟随与平滑让位；
 * - 顺序保存在本机 localStorage；新出现且未排序的条目排在列表末尾（“更多”之前）。
 * - 拖动界面依赖当前 DSH 侧栏行的布局（绝对定位到行容器）；DSH 大版本升级后如行结构变化可能需要适配。
 */
window.__ModuleLoader__.load({
  id: 'dsh-sidebar-panel-order',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useRef } = React

    const SLOT = 'sidebar.panellist'
    const STORAGE_KEY = 'dsh-sidebar-panel-order.v1'
    const NS = 'dsh-sidebar-panel-order'
    const HANDLE_CLASS = 'dsh-spo-handle'
    const DROP_ABOVE = 'dsh-spo-drop-above'
    const DROP_BELOW = 'dsh-spo-drop-below'
    const GHOST_CLASS = 'dsh-spo-ghost'
    const DRAG_EASE = 'cubic-bezier(0.2, 0, 0, 1)'

    const zh = { drag: '拖动排序', dragHint: '按住上下拖动调整位置' }
    const en = { drag: 'Drag to reorder', dragHint: 'Drag up or down to reorder' }

    const CSS = `
.${HANDLE_CLASS}{
  position:absolute; right:28px; top:2px; width:24px; height:28px;
  display:inline-flex; align-items:center; justify-content:center;
  border-radius:6px; color:var(--dsw-alias-label-caption, var(--dsw-alias-label-secondary));
  cursor:grab; opacity:0; pointer-events:none; z-index:2;
  touch-action:none; user-select:none; -webkit-user-select:none;
  transition: opacity .15s ease, background-color .15s ease, color .15s ease;
}
.${HANDLE_CLASS}[data-wide="0"]{ display:none; }
.${HANDLE_CLASS}[data-dragging="1"]{
  cursor:grabbing; opacity:1; pointer-events:auto;
  color:var(--dsw-alias-label-primary);
  background-color:var(--dsw-alias-interactive-bg-hover);
}
button:hover .${HANDLE_CLASS}[data-wide="1"],
button:focus-visible .${HANDLE_CLASS}[data-wide="1"]{ opacity:1; pointer-events:auto; }
button:hover .${HANDLE_CLASS}[data-wide="1"]:hover{
  color:var(--dsw-alias-label-primary);
  background-color:var(--dsw-alias-interactive-bg-hover);
}
button:hover:has(.${HANDLE_CLASS}[data-wide="1"]){ padding-right:60px !important; }
.${DROP_ABOVE}{ box-shadow: inset 0 3px 0 0 var(--dsw-alias-brand-primary, #4f8cff) !important; }
.${DROP_BELOW}{ box-shadow: inset 0 -3px 0 0 var(--dsw-alias-brand-primary, #4f8cff) !important; }
button.dsh-spo-source{ opacity:.55; }
html.dsh-spo-dragging, html.dsh-spo-dragging *{ cursor:grabbing !important; }
.${GHOST_CLASS}{
  position:fixed !important; z-index:2147483000 !important; margin:0 !important;
  pointer-events:none !important; box-sizing:border-box !important; transform-origin:center center;
  background:var(--dsw-alias-bg-layer-3, #2b2930) !important;
  color:var(--dsw-alias-label-primary, #e6e0e9) !important;
  box-shadow:0 8px 20px rgba(0,0,0,.32), 0 2px 6px rgba(0,0,0,.24) !important;
  will-change:transform; opacity:.98;
}
.${GHOST_CLASS} .${HANDLE_CLASS}{ display:none !important; }
@media (hover:none){
  .${HANDLE_CLASS}[data-wide="1"]{ opacity:1; pointer-events:auto; }
}
`

    function readSaved() {
      try {
        const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null')
        if (!Array.isArray(raw)) return []
        const out = []
        for (const id of raw) {
          if (typeof id === 'string' && id !== '' && !out.includes(id)) out.push(id)
        }
        return out
      } catch { return [] }
    }
    function writeSaved(list) {
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(list)) } catch { /* 保存失败仅影响持久化 */ }
    }

    // ---------- pure order helpers ----------
    // stored: full persisted id list (may contain ids that are temporarily absent);
    // presentOrder: ids registered in the slot right now, in declared order ascending.
    // Absent ids keep their stored slots; only never-seen ids are appended to the tail.
    function computeOrder(stored, presentOrder) {
      const present = new Set(presentOrder)
      const known = new Set(stored)
      const fresh = presentOrder.filter(id => !known.has(id))
      const result = []
      const seen = new Set()
      for (const id of stored) {
        if (present.has(id) && !seen.has(id)) { result.push(id); seen.add(id) }
      }
      for (const id of fresh) {
        if (!seen.has(id)) { result.push(id); seen.add(id) }
      }
      return { result, nextSaved: fresh.length > 0 ? [...stored, ...fresh] : stored }
    }

    // Merge a visible-order change into the stored list; stored ids that are absent right now
    // (plugin still loading / temporarily disabled) keep their slots untouched.
    function applyVisibleOrder(stored, currentVisible, visibleOld, visibleNew) {
      if (!Array.isArray(visibleOld) || !Array.isArray(visibleNew)) return null
      if (visibleOld.length !== visibleNew.length) return null
      if (!Array.isArray(currentVisible) || currentVisible.length !== visibleOld.length) return null
      for (let i = 0; i < currentVisible.length; i += 1) {
        if (currentVisible[i] !== visibleOld[i]) return null
      }
      const visibleSet = new Set(visibleOld)
      if (stored.filter(id => visibleSet.has(id)).length !== visibleOld.length) return null
      const next = []
      let cursor = 0
      for (const id of stored) {
        if (visibleSet.has(id)) next.push(visibleNew[cursor++])
        else next.push(id)
      }
      for (const id of visibleNew) if (!next.includes(id)) next.push(id)
      return next
    }

    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'sidebar-panel-order: locale')
      const t = ctx.locale.bind(NS)

      // Global CSS owned by this plugin; removed when the plugin unloads.
      ctx.effect(() => {
        const style = document.createElement('style')
        style.setAttribute('data-plugin', NS)
        style.textContent = CSS
        document.head.appendChild(style)
        return () => { style.remove() }
      }, 'sidebar-panel-order: styles')

      // ---------- controller state ----------
      const ourComponents = new WeakSet()
      const ours = new Map() // id -> { dispose, base, order, priority }
      const handleEls = new Map() // id -> handle span element
      const dragSetters = new Map() // id -> setDragging
      let saved = readSaved()
      let currentOrder = []
      let stopped = false
      let scheduled = false
      let drag = null

      function baseEntries() {
        // raw entries are sorted by (priority asc, order asc); first non-ours entry per id is the effective owner entry.
        const raw = ctx.slots.entries(SLOT)
        const map = new Map()
        for (const entry of raw) {
          if (!entry || typeof entry.component !== 'function') continue
          if (ourComponents.has(entry.component)) continue
          const id = entry.options && entry.options.id
          if (typeof id !== 'string' || id === '') continue
          if (!map.has(id)) map.set(id, entry)
        }
        return map
      }

      function schedule() {
        if (scheduled || stopped) return
        scheduled = true
        queueMicrotask(() => { scheduled = false; if (!stopped) reconcile() })
      }

      function reconcile() {
        if (stopped) return
        const bases = baseEntries()
        const present = new Set(bases.keys())
        // Declared order ascending for never-seen entries. Base entries arrive asynchronously at
        // boot (e.g. dsh-market registers its row only after its sidebar gate opens), so a stored
        // id that is merely absent right now must keep its stored slot.
        const presentOrder = [...present]
          .sort((a, b) => (bases.get(a).options.order ?? 0) - (bases.get(b).options.order ?? 0))
        const computed = computeOrder(saved, presentOrder)
        const result = computed.result
        if (computed.nextSaved !== saved) {
          saved = computed.nextSaved
          writeSaved(saved)
        }
        currentOrder = result

        // Drop overrides whose owner entry disappeared (plugin disabled/uninstalled).
        for (const [id, rec] of [...ours]) {
          if (!bases.has(id)) {
            try { rec.dispose?.() } catch { /* ignore */ }
            ours.delete(id)
          }
        }

        result.forEach((id, index) => {
          const base = bases.get(id)
          const desired = (index + 1) * 10
          const existing = ours.get(id)
          if (existing && existing.base === base && existing.order === desired) return
          if (existing) {
            try { existing.dispose?.() } catch { /* ignore */ }
            ours.delete(id)
          }
          const Wrapped = makeWrapper(base, id)
          const priority = (base.options.priority ?? 0) - 1
          const options = { name: SLOT, id, order: desired, priority }
          if (base.options.label !== undefined) options.label = base.options.label
          if (base.locale !== undefined) options.locale = base.locale
          if (base.inject !== undefined) options.inject = base.inject
          let dispose
          try {
            dispose = ctx.slots.register(options, Wrapped)
          } catch (error) {
            console.warn(`[${NS}] 无法接管面板条目 ${id}:`, error)
            return
          }
          ours.set(id, { dispose, base, order: desired, priority })
        })
      }

      function makeWrapper(base, id) {
        const Base = base.component
        function Wrapped(props) {
          return h(React.Fragment, null, h(Base, props), h(DragHandle, { id }))
        }
        Wrapped.displayName = `SidebarPanelOrder(${id})`
        ourComponents.add(Wrapped)
        return Wrapped
      }

      // ---------- drag state helpers ----------
      function findRowButton(el) {
        return el && typeof el.closest === 'function' ? el.closest('button') : null
      }

      function prefersReducedMotion() {
        try {
          return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)
        } catch { return false }
      }

      // The flex-column child that represents one sidebar row (native .panelEntry, name is hashed).
      function findRowContainer(btn) {
        let el = btn
        for (let depth = 0; depth < 6 && el && el.parentElement; depth += 1) {
          const parent = el.parentElement
          const cs = getComputedStyle(parent)
          if (cs.display === 'flex' && cs.flexDirection === 'column') return el
          el = parent
        }
        return (btn && btn.parentElement) || btn
      }

      function readRowGap(entry) {
        const parent = entry && entry.parentElement
        if (!parent) return 2
        try {
          const cs = getComputedStyle(parent)
          const gap = parseFloat(cs.rowGap || cs.gap || '')
          return Number.isFinite(gap) ? gap : 2
        } catch { return 2 }
      }

      function buildRows() {
        const rows = []
        for (const [hid, hel] of handleEls) {
          const button = findRowButton(hel)
          if (!button) continue
          if (hel.getAttribute('data-wide') !== '1') continue
          const rect = button.getBoundingClientRect()
          if (rect.height <= 0 || rect.width < 96) continue
          const entry = findRowContainer(button) || button
          rows.push({
            id: hid, btn: button, entry,
            top: rect.top, bottom: rect.bottom, left: rect.left,
            width: rect.width, height: rect.height, origIndex: 0,
          })
        }
        rows.sort((left, right) => left.top - right.top)
        rows.forEach((row, index) => { row.origIndex = index })
        return rows
      }

      function clearIndicator() {
        if (!drag) return
        if (drag.marked) {
          drag.marked.classList.remove(DROP_ABOVE, DROP_BELOW)
          drag.marked = null
        }
      }

      // Static fallback (used when the user prefers reduced motion).
      function computeDropLegacy(y) {
        const others = drag.rows.filter(row => row.id !== drag.id)
        let insertAt = others.length
        for (let i = 0; i < others.length; i += 1) {
          const mid = others[i].top + (others[i].bottom - others[i].top) / 2
          if (y < mid) { insertAt = i; break }
        }
        drag.insertAt = insertAt
        clearIndicator()
        if (others.length > 0) {
          let button
          let position
          if (insertAt < others.length) {
            button = others[insertAt].btn
            position = DROP_ABOVE
          } else {
            button = others[others.length - 1].btn
            position = DROP_BELOW
          }
          if (button) {
            button.classList.add(position)
            drag.marked = button
          }
        }
        const nextVisible = others.map(row => row.id)
        nextVisible.splice(insertAt, 0, drag.id)
        drag.nextVisible = nextVisible
      }

      // ---------- animated drag (ghost follows pointer, source hides, rows FLIP aside) ----------
      // All list children except the source placeholder, in their current sibling order.
      function siblingItems(d) {
        return d.list ? Array.from(d.list.children).filter(el => el !== d.sourceRow.entry) : []
      }

      // FLIP: old visual tops were captured before a DOM move; new layout is now in place.
      function animateRowsFromOldTops(items, oldTops, duration) {
        const newTops = items.map(el => el.getBoundingClientRect().top)
        for (let i = 0; i < items.length; i += 1) {
          const delta = oldTops[i] - newTops[i]
          if (delta !== 0) items[i].style.transform = `translateY(${delta}px)`
        }
        if (items.length > 0) void items[0].offsetHeight
        for (let i = 0; i < items.length; i += 1) {
          const el = items[i]
          const delta = oldTops[i] - newTops[i]
          if (delta !== 0) {
            el.style.transition = `transform ${duration} ${DRAG_EASE}`
            el.style.transform = 'translateY(0px)'
          } else {
            el.style.transition = ''
            el.style.transform = ''
          }
        }
        return newTops
      }

      // The sibling before which the source placeholder must sit for insertion index k.
      function insertionTarget(d, k) {
        const items = siblingItems(d)
        const others = d.others
        if (others.length === 0) return null
        if (k < others.length) {
          const idx = items.indexOf(others[k].entry)
          return idx >= 0 ? items[idx] : null
        }
        const last = items.indexOf(others[others.length - 1].entry)
        return last >= 0 ? (items[last + 1] || null) : null
      }

      function setupAnimatedDrag(d, selfIndex) {
        const src = d.rows[selfIndex]
        d.animated = true
        d.sourceRow = src
        d.height = src.height
        d.width = src.width
        d.startLeft = src.left
        d.startTop = src.top
        d.others = d.rows.filter((_, index) => index !== selfIndex)
        d.list = src.entry.parentElement
        d.origParent = src.entry.parentElement
        d.origNextSibling = src.entry.nextElementSibling

        const ghost = src.btn.cloneNode(true)
        ghost.classList.remove('dsh-spo-source')
        ghost.classList.add(GHOST_CLASS)
        ghost.setAttribute('aria-hidden', 'true')
        ghost.setAttribute('tabindex', '-1')
        ghost.removeAttribute('aria-label')
        ghost.removeAttribute('aria-current')
        for (const el of ghost.querySelectorAll(`.${HANDLE_CLASS}, [role="button"]`)) el.remove()
        ghost.style.left = `${src.left}px`
        ghost.style.top = `${src.top}px`
        ghost.style.width = `${src.width}px`
        ghost.style.height = `${src.height}px`
        ghost.style.transform = 'translate3d(0px, 0px, 0)'
        ghost.style.scale = '1.03'
        ghost.style.transition = `scale .18s ${DRAG_EASE}, box-shadow .18s ease`
        document.body.appendChild(ghost)
        d.ghost = ghost

        // Hide the source row in place while keeping its height in the flex flow, so the
        // panel list (and everything below it, e.g. 工作区) does not jump when the drag starts.
        src.entry.style.visibility = 'hidden'
        src.entry.style.pointerEvents = 'none'
        d.collapsedEl = src.entry

        const siblings = siblingItems(d)
        for (const el of siblings) {
          el.style.transition = 'none'
          el.style.transform = ''
        }
        d.layout = new Map()
        for (const row of d.others) {
          const rect = row.entry.getBoundingClientRect()
          d.layout.set(row, { top: rect.top, bottom: rect.bottom })
        }
        d.insertAt = selfIndex
        d.nextVisible = d.rows.map(row => row.id)
      }

      // Move the invisible source placeholder (height preserved) to insertion index k and FLIP the rest.
      function movePlaceholder(d, k) {
        if (!d.list) return
        const target = insertionTarget(d, k)
        const items = siblingItems(d)
        const oldTops = items.map(el => el.getBoundingClientRect().top)
        for (const el of items) {
          el.style.transition = 'none'
          el.style.transform = ''
        }
        d.list.insertBefore(d.sourceRow.entry, target)
        const newTops = animateRowsFromOldTops(items, oldTops, '.24s')
        // Layout positions for hit testing (unaffected by in-flight transforms).
        d.others.forEach(row => {
          const i = items.indexOf(row.entry)
          if (i >= 0) d.layout.set(row, { top: newTops[i], bottom: newTops[i] + row.height })
        })
        d.insertAt = k
      }

      function computeDropAnimated(d) {
        const centerY = d.startTop + (d.lastY - d.startY) + d.height / 2
        const others = d.others
        let k = 0
        for (let i = 0; i < others.length; i += 1) {
          const box = d.layout.get(others[i])
          if (!box) continue
          const mid = (box.top + box.bottom) / 2
          if (centerY > mid) k = i + 1
          else break
        }
        if (k !== d.insertAt) movePlaceholder(d, k)
        const nextVisible = others.map(row => row.id)
        nextVisible.splice(d.insertAt, 0, d.id)
        d.nextVisible = nextVisible
      }

      function restorePlaceholderAnimated(d) {
        if (!d.origParent || !d.sourceRow) return
        const items = siblingItems(d)
        const oldTops = items.map(el => el.getBoundingClientRect().top)
        for (const el of items) {
          el.style.transition = 'none'
          el.style.transform = ''
        }
        try { d.origParent.insertBefore(d.sourceRow.entry, d.origNextSibling) } catch { /* ignore */ }
        animateRowsFromOldTops(items, oldTops, '.28s')
      }

      function updateGhostPosition(d) {
        if (!d.ghost) return
        d.ghost.style.transform = `translate3d(${d.lastX - d.startX}px, ${d.lastY - d.startY}px, 0)`
      }

      function cleanupAnimatedDrag(d) {
        if (d.ghost) { try { d.ghost.remove() } catch { /* ignore */ } d.ghost = null }
        if (d.collapsedEl) {
          d.collapsedEl.style.visibility = ''
          d.collapsedEl.style.pointerEvents = ''
          d.collapsedEl = null
        }
        if (d.list) {
          for (const el of Array.from(d.list.children)) {
            el.style.transition = ''
            el.style.transform = ''
          }
        }
        if (d.sourceRow && d.sourceRow.btn) d.sourceRow.btn.classList.remove('dsh-spo-source')
        document.documentElement.classList.remove('dsh-spo-dragging')
      }

      function collectDragListeners() {
        window.removeEventListener('pointermove', onDragMove, true)
        window.removeEventListener('pointerup', onDragEnd, true)
        window.removeEventListener('pointercancel', onDragCancel, true)
        window.removeEventListener('keydown', onDragKey, true)
        window.removeEventListener('blur', onDragCancel, true)
      }

      function onDragMove(event) {
        if (!drag || event.pointerId !== drag.pointerId) return
        event.preventDefault()
        drag.lastX = event.clientX
        drag.lastY = event.clientY
        if (drag.animated) {
          if (drag.settling) return
          updateGhostPosition(drag)
          computeDropAnimated(drag)
        } else {
          computeDropLegacy(event.clientY)
        }
      }

      function onDragEnd(event) {
        if (!drag || event.pointerId !== drag.pointerId) return
        finishDrag(false)
      }

      function onDragCancel() { finishDrag(true) }

      function onDragKey(event) {
        if (drag && event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          finishDrag(true)
        }
      }

      function finishDrag(cancelled) {
        if (!drag) return
        const finished = drag

        if (finished.animated) {
          if (finished.settling) return
          finished.settling = true
          clearIndicator()
          collectDragListeners()
          try { finished.el.releasePointerCapture?.(finished.pointerId) } catch { /* ignore */ }
          document.documentElement.classList.remove('dsh-spo-dragging')
          const setter = dragSetters.get(finished.id)
          if (setter) setter(false)
          if (cancelled) restorePlaceholderAnimated(finished)
          if (finished.ghost) {
            const targetTop = cancelled ? finished.startTop : finished.sourceRow.entry.getBoundingClientRect().top
            const targetDy = targetTop - finished.startTop
            finished.ghost.style.transition = `transform .28s ${DRAG_EASE}, scale .2s ${DRAG_EASE}, opacity .2s ease`
            finished.ghost.style.transform = `translate3d(0px, ${targetDy}px, 0)`
            finished.ghost.style.scale = '1'
          }
          finished.timer = setTimeout(() => {
            if (finished.finished) return
            finished.finished = true
            if (finished.timer) clearTimeout(finished.timer)
            cleanupAnimatedDrag(finished)
            if (drag === finished) drag = null
            if (!cancelled && Array.isArray(finished.nextVisible)) {
              commitVisibleOrder(finished.visibleOld, finished.nextVisible)
            }
          }, 290)
          return
        }

        // Static fallback path (prefers-reduced-motion): no ghost, no smooth reflow.
        clearIndicator()
        collectDragListeners()
        try { finished.el.releasePointerCapture?.(finished.pointerId) } catch { /* ignore */ }
        if (finished.sourceBtn) finished.sourceBtn.classList.remove('dsh-spo-source')
        document.documentElement.classList.remove('dsh-spo-dragging')
        drag = null
        const setter = dragSetters.get(finished.id)
        if (setter) setter(false)
        if (!cancelled && Array.isArray(finished.nextVisible)) {
          commitVisibleOrder(finished.visibleOld, finished.nextVisible)
        }
      }

      // Immediate teardown when the plugin unloads mid-drag.
      function abortDragImmediately() {
        if (!drag) return
        const d = drag
        clearIndicator()
        collectDragListeners()
        if (d.timer) clearTimeout(d.timer)
        if (d.animated) {
          try { if (d.origParent && d.sourceRow) d.origParent.insertBefore(d.sourceRow.entry, d.origNextSibling) } catch { /* ignore */ }
          cleanupAnimatedDrag(d)
        } else {
          if (d.sourceBtn) d.sourceBtn.classList.remove('dsh-spo-source')
          document.documentElement.classList.remove('dsh-spo-dragging')
        }
        const setter = dragSetters.get(d.id)
        if (setter) setter(false)
        drag = null
      }

      function commitVisibleOrder(visibleOld, visibleNew) {
        const next = applyVisibleOrder(saved, currentOrder, visibleOld, visibleNew)
        if (!next) return
        if (next.length === saved.length && next.every((id, index) => id === saved[index])) return
        saved = next
        writeSaved(saved)
        reconcile()
      }

      function startDrag(id, el, event) {
        if (drag) return false
        const rows = buildRows()
        const selfIndex = rows.findIndex(row => row.id === id)
        if (selfIndex < 0) return false
        const selfRow = rows[selfIndex]
        drag = {
          id,
          el,
          pointerId: event.pointerId,
          rows,
          visibleOld: rows.map(row => row.id),
          insertAt: selfIndex,
          nextVisible: null,
          marked: null,
          sourceBtn: selfRow.btn,
          animated: false,
          startX: event.clientX,
          startY: event.clientY,
          lastX: event.clientX,
          lastY: event.clientY,
        }
        try { el.setPointerCapture(event.pointerId) } catch { /* ignore */ }
        document.documentElement.classList.add('dsh-spo-dragging')
        window.addEventListener('pointermove', onDragMove, true)
        window.addEventListener('pointerup', onDragEnd, true)
        window.addEventListener('pointercancel', onDragCancel, true)
        window.addEventListener('keydown', onDragKey, true)
        window.addEventListener('blur', onDragCancel, true)
        if (prefersReducedMotion()) {
          if (selfRow.btn) selfRow.btn.classList.add('dsh-spo-source')
          computeDropLegacy(event.clientY)
        } else {
          setupAnimatedDrag(drag, selfIndex)
        }
        return true
      }

      // ---------- the drag handle rendered inside each small icon slot ----------
      function DragHandle({ id }) {
        const ref = useRef(null)
        const [wide, setWide] = useState(true)
        const [dragging, setDragging] = useState(false)

        useEffect(() => {
          const el = ref.current
          if (!el) return undefined
          handleEls.set(id, el)
          dragSetters.set(id, setDragging)
          const button = findRowButton(el)
          let observer
          if (button && typeof ResizeObserver !== 'undefined') {
            const update = () => {
              const rect = button.getBoundingClientRect()
              setWide(rect.width >= 96)
            }
            update()
            observer = new ResizeObserver(update)
            observer.observe(button)
          }
          return () => {
            if (handleEls.get(id) === el) handleEls.delete(id)
            if (dragSetters.get(id) === setDragging) dragSetters.delete(id)
            if (observer) observer.disconnect()
          }
        }, [id])

        return h('span', {
          ref,
          className: HANDLE_CLASS,
          'data-wide': wide ? '1' : '0',
          'data-dragging': dragging ? '1' : '0',
          role: 'button',
          title: t('dragHint'),
          'aria-label': t('drag'),
          onPointerDown: event => {
            if (event.pointerType === 'mouse' && event.button !== 0) return
            event.preventDefault()
            event.stopPropagation()
            const el = ref.current
            if (!el || !wide || drag) return
            setDragging(true)
            const started = startDrag(id, el, event)
            if (!started) setDragging(false)
          },
          onClick: event => { event.preventDefault(); event.stopPropagation() },
          onMouseDown: event => { event.stopPropagation() },
          onDragStart: event => { event.preventDefault() },
        },
          h('svg', { width: 14, height: 14, viewBox: '0 0 24 24', 'aria-hidden': true, focusable: 'false' },
            h('path', {
              fill: 'currentColor',
              d: 'M4 7h16v2H4V7Zm0 4h16v2H4v-2Zm0 4h16v2H4v-2Z',
            }),
          ),
        )
      }

      // ---------- lifecycle ----------
      ctx.effect(() => {
        const unsubscribe = ctx.slots.subscribe(SLOT, schedule)
        reconcile()
        return () => {
          stopped = true
          try { unsubscribe?.() } catch { /* ignore */ }
          abortDragImmediately()
          for (const rec of ours.values()) {
            try { rec.dispose?.() } catch { /* ignore */ }
          }
          ours.clear()
          handleEls.clear()
          dragSetters.clear()
        }
      }, 'sidebar-panel-order: panellist controller')
    }

    return {
      name: 'sidebar-panel-order',
      inject: ['slots', 'locale'],
      apply,
      __test: { computeOrder, applyVisibleOrder },
    }
  },
})
