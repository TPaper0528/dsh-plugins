/**
 * Material 3 深色主题（dsh-material3-theme）Client 半。
 *
 * 做法：
 * - 用 ctx.theme.overrideTokens('dsh-material3-theme', ...) 在“当前主题为深色”时叠加一层
 *   完整的 --dsw-alias-* / --dsw-specific-* / 圆角 / 阴影 / 过渡令牌；主题是浅色或插件停用
 *   时移除该层，界面立刻回到 DSH 自带配色。不改 DSH 的持久化主题偏好；
 * - 种子色经 OKLCH 色调映射生成 M3 深色配色（主色 tone 80、容器 tone 30、表面 tone 6/10/12/17/22…）；
 * - 左侧栏“Material 3”面板提供六个深色系预设、十六进制/系统选色器、纯黑模式、启用开关、恢复默认；
 * - 面板与配色状态保存在本机 localStorage，不写 profile 配置。
 */
window.__ModuleLoader__.load({
  id: 'dsh-material3-theme',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect } = React

    const NS = 'dsh-material3-theme'
    const PANEL_ID = 'dsh-material3-theme'
    const LAYER_SOURCE = 'dsh-material3-theme'
    const STORAGE_KEY = 'dsh-material3-theme.v1'
    const DEFAULT_SEED = '#6750A4'

    // 六个“深色系”种子（顺序即面板顺序）：深紫为 M3 基线紫，其余按用户偏好加重深蓝/深绿/深灰。
    const PRESETS = [
      { id: 'purple', hex: '#6750A4' },
      { id: 'blue', hex: '#1F4E8A' },
      { id: 'green', hex: '#1F5C3A' },
      { id: 'gray', hex: '#44474E' },
      { id: 'cyan', hex: '#145C63' },
      { id: 'orange', hex: '#8A4B12' },
    ]

    // ---------- 颜色工具（sRGB <-> OKLab/OKLCH，无第三方依赖） ----------
    const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))

    function parseHex(input) {
      if (typeof input !== 'string') return null
      const m = /^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.exec(input.trim())
      if (!m) return null
      let s = m[1]
      if (s.length === 3) s = s.split('').map(c => c + c).join('')
      return [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)]
    }

    function normalizeHex(input) {
      const rgb = parseHex(input)
      if (!rgb) return null
      return '#' + rgb.map(v => v.toString(16).padStart(2, '0')).join('').toUpperCase()
    }

    function toHex(rgb) {
      return '#' + rgb.map(v => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('').toUpperCase()
    }

    function srgbToLinear(c) {
      const v = c / 255
      return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
    }

    function linearToSrgb(v) {
      const c = v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055
      return clamp(c * 255, 0, 255)
    }

    function rgbToOklch(rgb) {
      const r = srgbToLinear(rgb[0])
      const g = srgbToLinear(rgb[1])
      const b = srgbToLinear(rgb[2])
      const l = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b
      const m = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b
      const s = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b
      const l_ = Math.cbrt(l)
      const m_ = Math.cbrt(m)
      const s_ = Math.cbrt(s)
      const L = 0.2104542553 * l_ + 0.7936177850 * m_ - 0.0040720468 * s_
      const a = 1.9779984951 * l_ - 2.4285922050 * m_ + 0.4505937099 * s_
      const bb = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.8086757660 * s_
      const C = Math.sqrt(a * a + bb * bb)
      return { L, C, h: C < 1e-5 ? 0 : Math.atan2(bb, a) }
    }

    function oklchToLinearRgb(L, C, h) {
      const a = C * Math.cos(h)
      const b = C * Math.sin(h)
      const l_ = L + 0.3963377774 * a + 0.2158037573 * b
      const m_ = L - 0.1055613458 * a - 0.0638541728 * b
      const s_ = L - 0.0894841775 * a - 1.2914855480 * b
      const l = l_ * l_ * l_
      const m = m_ * m_ * m_
      const s = s_ * s_ * s_
      return [
        4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
        -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
        -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s,
      ]
    }

    function inGamut(rgb) {
      return rgb.every(v => v >= -1e-4 && v <= 1.0001)
    }

    function oklchToHex(L, C, h) {
      let c = Math.max(0, C)
      if (!inGamut(oklchToLinearRgb(L, c, h))) {
        let lo = 0
        let hi = c
        for (let i = 0; i < 18; i += 1) {
          const mid = (lo + hi) / 2
          if (inGamut(oklchToLinearRgb(L, mid, h))) lo = mid
          else hi = mid
        }
        c = lo
      }
      const lin = oklchToLinearRgb(L, c, h)
      return toHex([linearToSrgb(lin[0]), linearToSrgb(lin[1]), linearToSrgb(lin[2])])
    }

    // M3 tone（CIE L*）-> OKLab 的 L（中性色下 L = cbrt(Y)）。
    function toneToL(tone) {
      const t = clamp(tone, 0, 100)
      const y = t <= 8 ? t / 903.2963 : Math.pow((t + 16) / 116, 3)
      return Math.cbrt(clamp(y, 0, 1))
    }

    function mix(a, b, t) {
      const A = parseHex(a)
      const B = parseHex(b)
      if (!A || !B) return a
      return toHex(A.map((v, i) => v * (1 - t) + B[i] * t))
    }

    function rgba(hex, alpha) {
      const rgb = parseHex(hex)
      if (!rgb) return hex
      return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})`
    }

    function buildPalettes(seedHex) {
      const seedRgb = parseHex(seedHex) || parseHex(DEFAULT_SEED)
      const seed = rgbToOklch(seedRgb)
      const h = seed.h
      // Low-chroma seeds (the 深灰 preset) stay nearly monochrome instead of being pushed to a hue.
      const pc = seed.C < 0.035 ? clamp(seed.C, 0.004, 0.03) : clamp(seed.C, 0.055, 0.155)
      const fixed = (hex) => {
        const o = rgbToOklch(parseHex(hex))
        return { h: o.h, c: clamp(o.C, 0.06, 0.16) }
      }
      const green = fixed('#1F6B3A')
      const amber = fixed('#8A5A00')
      const error = fixed('#B3261E')
      const col = (hue, chroma, tone) => oklchToHex(toneToL(tone), chroma, hue)
      return {
        seed: { h, c: pc },
        p: tone => col(h, pc, tone),
        s: tone => col(h, pc * 0.36, tone),
        t: tone => col(h + 1.15, pc < 0.045 ? pc * 0.8 : clamp(pc * 0.8, 0.05, 0.13), tone),
        n: tone => col(h, Math.min(pc * 0.06, 0.012), tone),
        nv: tone => col(h, Math.min(pc * 0.14, 0.03), tone),
        e: tone => col(error.h, error.c, tone),
        g: tone => col(green.h, green.c, tone),
        w: tone => col(amber.h, amber.c, tone),
      }
    }

    function buildTokens(seedHex, pureBlack, scheme) {
      const light = scheme === 'light'
      const P = buildPalettes(seedHex)
      const p = P.p
      const s = P.s
      const t = P.t
      const n = P.n
      const nv = P.nv
      const e = P.e
      const g = P.g
      const w = P.w
      // 浅色/深色各用一套 Material 3 tone；深色为原配色。
      const pick = (darkTone, lightTone) => (light ? lightTone : darkTone)

      const primary = p(pick(80, 40))
      const onPrimary = p(pick(20, 100))
      const primaryContainer = p(pick(30, 90))
      const secondary = s(pick(80, 40))
      const tertiary = t(pick(80, 40))
      const error = e(pick(80, 40))
      const onSurface = n(pick(90, 10))
      const onSurfaceVariant = nv(pick(80, 30))
      const outline = nv(pick(60, 50))
      const surface = light ? n(98) : (pureBlack ? '#000000' : n(6))
      const layer1 = light ? n(96) : (pureBlack ? mix('#000000', n(10), 0.55) : n(10))
      const layer2 = light ? n(94) : (pureBlack ? mix('#000000', n(12), 0.72) : n(12))
      const layer3 = light ? n(92) : (pureBlack ? mix('#000000', n(17), 0.82) : n(17))
      const layer4 = light ? n(90) : (pureBlack ? mix('#000000', n(22), 0.88) : n(22))
      const codeBlock = light ? n(95) : (pureBlack ? mix('#000000', n(10), 0.4) : n(10))
      const sidebar = light ? n(96) : (pureBlack ? '#000000' : layer1)
      const T = {}
      const put = (name, value) => { T[name] = value }

      // --- 背景与表面 ---
      put('--dsw-alias-bg-base', surface)
      put('--dsw-alias-bg-document-preview', surface)
      put('--dsw-alias-bg-document-selection', rgba(primary, 0.3))
      put('--dsw-alias-label-document-preview', onSurfaceVariant)
      put('--dsw-alias-bg-layer-1', layer1)
      put('--dsw-alias-bg-layer-2', layer2)
      put('--dsw-alias-bg-layer-3', layer3)
      put('--dsw-alias-bg-layer-4', layer4)
      put('--dsw-alias-bg-l1', layer1)
      put('--dsw-alias-bg-l2', layer2)
      put('--dsw-alias-bg-mask-1', light ? 'rgba(0, 0, 0, 0.32)' : 'rgba(0, 0, 0, 0.5)')
      put('--dsw-alias-bg-mask-2', 'rgba(0, 0, 0, 0.2)')
      put('--dsw-alias-bg-mask-3', light ? 'rgba(0, 0, 0, 0.32)' : 'rgba(0, 0, 0, 0.48)')
      put('--dsw-alias-bg-mask-photo', 'rgba(0, 0, 0, 0.88)')
      put('--dsw-alias-bg-mask-drop', 'rgba(0, 0, 0, 0.72)')
      put('--dsw-alias-bg-module-platform', layer3)
      put('--dsw-alias-bg-multi-select', layer3)
      put('--dsw-alias-bg-overlay', layer3)
      put('--dsw-alias-bg-skeleton', rgba(onSurface, 0.08))

      // --- 边框 ---
      put('--dsw-alias-border-inverted', 'rgba(0, 0, 0, 0.06)')
      put('--dsw-alias-border-inverted2', 'rgba(0, 0, 0, 0.08)')
      put('--dsw-alias-border-l1', rgba(outline, 0.14))
      put('--dsw-alias-border-l2-darkmode-thin', rgba(outline, 0.14))
      put('--dsw-alias-border-l2', rgba(outline, 0.26))
      put('--dsw-alias-border-l3', rgba(outline, 0.38))
      put('--dsw-alias-border-l4', rgba(outline, 0.5))
      put('--dsw-alias-border-selected', primary)
      put('--dsw-alias-separator-primary', rgba(outline, 0.26))

      // --- 品牌与按钮 ---
      put('--dsw-alias-brand-primary', primary)
      put('--dsw-alias-brand-primary-invert', n(pick(20, 98)))
      put('--dsw-alias-brand-primary-new-colorprimary-new-color', primary)
      put('--dsw-alias-brand-text', primary)
      put('--dsw-alias-button-contrast-fill', primary)
      put('--dsw-alias-button-elevated-fill', layer3)
      put('--dsw-alias-button-floating-fill', layer3)
      put('--dsw-alias-button-floating-hover', layer4)
      put('--dsw-alias-button-ghost-active-border', outline)
      put('--dsw-alias-button-ghost-active-fill', primaryContainer)
      put('--dsw-alias-button-ghost-active-hover', p(pick(35, 85)))
      put('--dsw-alias-button-info-fill', primary)
      put('--dsw-alias-button-info-hover', p(pick(90, 30)))
      put('--dsw-alias-button-primary-dimmed', primaryContainer)
      put('--dsw-alias-button-primary-fill', primary)
      put('--dsw-alias-button-primary-hover', p(pick(90, 30)))
      put('--dsw-alias-button-tool-bar-fill-invisible', light ? rgba(n(40), 0.10) : rgba(n(20), 0.36))
      put('--dsw-alias-button-tool-bar-fill', light ? rgba(n(40), 0.16) : rgba(n(20), 0.55))
      put('--dsw-alias-button-tool-bar-hover', light ? rgba(n(40), 0.24) : rgba(n(20), 0.66))

      // --- 卡片 / 设置卡 ---
      put('--dsw-alias-card-fill', layer3)
      put('--dsw-alias-card-fill-hover', layer4)
      put('--dsw-alias-card-tile-fill', rgba(onSurface, 0.06))
      put('--dsw-alias-settings-card-fill', layer2)
      put('--dsw-alias-settings-card-stroke', rgba(outline, 0.5))

      // --- 图表 / 浮卡 ---
      put('--dsw-alias-chart-messages', primary)
      put('--dsw-alias-chart-system', nv(pick(70, 40)))
      put('--dsw-alias-chart-tools', tertiary)
      put('--dsw-alias-hovercard-bg', layer3)
      put('--dsw-alias-hovercard-label-primary', n(pick(100, 10)))
      put('--dsw-alias-hovercard-label-secondary', nv(pick(80, 30)))
      put('--dsw-alias-hovercard-label-tertiary', nv(pick(60, 45)))
      put('--dsw-alias-hovercard-state-done', tertiary)
      put('--dsw-alias-hovercard-state-error', error)

      // --- 插画 ---
      put('--dsw-alias-illustration-background', layer2)
      put('--dsw-alias-illustration-backing', layer3)
      put('--dsw-alias-illustration-detail', nv(pick(60, 45)))
      put('--dsw-alias-illustration-inset', layer3)
      put('--dsw-alias-illustration-shadow', layer3)
      put('--dsw-alias-illustration-surface', layer4)

      // --- 交互态 ---
      put('--dsw-alias-interactive-bg-active', rgba(onSurface, 0.14))
      put('--dsw-alias-interactive-bg-hover-accent', rgba(primary, 0.22))
      put('--dsw-alias-interactive-bg-hover-danger', rgba(error, 0.16))
      put('--dsw-alias-interactive-bg-hover-solid', layer3)
      put('--dsw-alias-interactive-bg-hover', rgba(onSurface, 0.08))
      put('--dsw-alias-fill-l1', rgba(onSurface, 0.06))
      put('--dsw-alias-fill-l2', rgba(onSurface, 0.12))
      put('--dsw-alias-fill-tsp-secondary', rgba(onSurface, 0.6))

      // --- JSON 树 ---
      put('--dsw-alias-json-tree-hover', rgba(onSurface, 0.05))
      put('--dsw-alias-json-tree-icon', nv(pick(60, 45)))
      put('--dsw-alias-json-tree-keyword', tertiary)
      put('--dsw-alias-json-tree-number', primary)
      put('--dsw-alias-json-tree-property', secondary)
      put('--dsw-alias-json-tree-punctuation', nv(pick(80, 40)))
      put('--dsw-alias-json-tree-string', w(pick(78, 35)))

      // --- 文字 ---
      put('--dsw-alias-label-primary', onSurface)
      put('--dsw-alias-label-primary-dimmed', n(pick(85, 25)))
      put('--dsw-alias-label-primary-bluish', p(pick(90, 30)))
      put('--dsw-alias-label-primary-foreground', onPrimary)
      put('--dsw-alias-label-primary-inverted', onPrimary)
      put('--dsw-alias-label-secondary', onSurfaceVariant)
      put('--dsw-alias-label-tertiary', nv(pick(70, 40)))
      put('--dsw-alias-label-caption', nv(pick(60, 45)))
      put('--dsw-alias-label-dimmed', rgba(onSurface, 0.38))
      put('--dsw-alias-label-shimmer', rgba(onSurface, 0.45))
      put('--dsw-alias-label-on-color', '#FFFFFF')
      put('--dsw-alias-label-quaternary', nv(pick(55, 45)))
      put('--dsw-alias-label-deep-diving', primary)
      put('--dsw-alias-label-deep-diving-shimmer', p(pick(90, 30)))
      put('--dsw-alias-link', primary)
      put('--dsw-alias-menu-icon', onSurfaceVariant)

      // --- Markdown / 代码 ---
      put('--dsw-alias-markdown-citation', layer3)
      put('--dsw-alias-markdown-code-block-banner', layer2)
      put('--dsw-alias-markdown-code-block', codeBlock)
      put('--dsw-alias-markdown-code-segment-selected', layer3)
      put('--dsw-alias-markdown-code-segment-unselected', codeBlock)
      put('--dsw-alias-markdown-inline-code', layer3)
      put('--dsw-alias-markdown-placeholder', layer2)
      put('--dsw-alias-markdown-tag', layer3)

      // --- 滚动条 ---
      put('--dsw-alias-scrollbar-bg-l1', nv(pick(40, 80)))
      put('--dsw-alias-scrollbar-bg-l2', nv(pick(50, 70)))
      put('--dsw-alias-scrollbar-hover-l1', nv(pick(55, 70)))
      put('--dsw-alias-scrollbar-hover-l2', nv(pick(65, 60)))

      // --- 状态与差异 ---
      put('--dsw-alias-state-business-primary', primary)
      put('--dsw-alias-state-business-tertiary', primaryContainer)
      put('--dsw-alias-code-diff-added', rgba(g(pick(80, 38)), light ? 0.14 : 0.16))
      put('--dsw-alias-code-diff-deleted', rgba(error, light ? 0.12 : 0.16))
      put('--dsw-alias-file-diff-added-bg', mix(surface, g(pick(30, 90)), 0.5))
      put('--dsw-alias-file-diff-added-gutter', mix(surface, g(pick(20, 85)), 0.58))
      put('--dsw-alias-file-diff-added-marker', g(pick(80, 38)))
      put('--dsw-alias-file-diff-deleted-bg', mix(surface, e(pick(30, 90)), 0.5))
      put('--dsw-alias-file-diff-deleted-gutter', mix(surface, e(pick(20, 85)), 0.58))
      put('--dsw-alias-file-diff-deleted-marker', error)
      put('--dsw-alias-state-done-primary', tertiary)
      put('--dsw-alias-state-error-primary', error)
      put('--dsw-alias-state-error-secondary', e(pick(70, 45)))
      put('--dsw-alias-state-idle-primary', nv(pick(50, 55)))
      put('--dsw-alias-state-success-primary', g(pick(80, 38)))
      put('--dsw-alias-state-success-secondary', g(pick(70, 45)))
      put('--dsw-alias-state-success-tertiary', g(pick(30, 90)))
      put('--dsw-alias-state-warn-label', w(pick(85, 35)))
      put('--dsw-alias-state-warn-primary', w(pick(80, 40)))
      put('--dsw-alias-state-warn-secondary', w(pick(70, 45)))
      put('--dsw-alias-state-warn-tertiary', w(pick(30, 90)))
      put('--dsw-alias-switch-thumb', nv(pick(70, 60)))
      put('--dsw-alias-toast-action', primary)
      put('--dsw-alias-toast-bg', layer3)
      put('--dsw-alias-toast-label', n(pick(100, 10)))
      put('--dsw-alias-turn-trigger-bg', rgba(onSurface, 0.08))
      put('--dsw-alias-turn-trigger-bg-hover', rgba(onSurface, 0.14))
      put('--dsw-alias-tooltip-bg', layer3)
      put('--dsw-alias-tooltip-key-bg', layer4)
      put('--dsw-alias-tooltip-label', n(pick(100, 10)))
      put('--dsw-alias-trajectory-accent', primary)

      // --- 组件专用 ---
      put('--dsw-specific-bubble', primaryContainer)
      put('--dsw-specific-bubble-highlight', p(pick(35, 85)))
      put('--dsw-specific-file-upload-track', 'rgba(0, 0, 0, 0.16)')
      put('--dsw-specific-guide-hero', layer3)
      put('--dsw-specific-sidebar-right-flash', primary)
      put('--dsw-specific-input-major', layer3)
      put('--dsw-specific-login-input', layer2)
      put('--dsw-menu-surface-fill', rgba(layer2, 0.78))
      put('--dsw-alias-menu-group-header-fill', rgba(layer2, 0.94))
      put('--dsw-specific-menu', rgba(layer2, 0.78))
      put('--dsw-specific-selector', layer3)
      put('--dsw-specific-sidebar-fill', sidebar)
      put('--dsw-specific-sidebar-nav-item-active-accent', s(pick(30, 90)))
      put('--dsw-specific-sidebar-nav-item-active', s(pick(30, 90)))
      put('--dsw-specific-tip', layer3)
      put('--dsw-specific-sidebar-glass-fill', rgba(layer2, 0.5))
      put('--dsw-specific-sidebar-glass-hover', rgba(onSurface, 0.12))
      put('--dsw-specific-sidebar-glass-collapsed-fill', rgba(layer2, 0.5))
      put('--dsw-specific-sidebar-glass-collapsed-hover', rgba(onSurface, 0.12))
      put('--dsw-specific-sidebar-tint', rgba(layer2, 0.4))
      put('--dsw-specific-sidebar-wash-top', rgba(primary, 0.06))
      put('--dsw-specific-sidebar-wash-top-clear', rgba(primary, 0))
      put('--dsw-specific-sidebar-wash-bottom', rgba(primary, 0.04))
      put('--dsw-specific-sidebar-wash-bottom-clear', rgba(primary, 0))

      // --- 引导页 ---
      put('--dsw-alias-onboarding-accent', primary)
      put('--dsw-alias-onboarding-card-fill', rgba(layer2, 0.8))
      put('--dsw-alias-onboarding-secondary-fill', layer3)
      put('--dsw-alias-onboarding-checkbox-border', rgba(outline, 0.4))

      // --- 形状（M3 激进胶囊化） ---
      // 小控件 / 行 / 输入框等（sm/md）胶囊化；卡片与面板保留大圆角以避免巨型胶囊。
      put('--dsw-radius-xs', '12px')
      put('--dsw-radius-sm', '999px')
      put('--dsw-radius-md', '999px')
      put('--dsw-radius-lg', '28px')
      put('--dsw-radius-xl', '32px')
      put('--dsw-radius-panel', '36px')

      // --- 阴影（M3 elevation 1..3） ---
      put('--dsw-shadow-lv1', '0 1px 2px rgba(0, 0, 0, 0.32), 0 1px 3px 1px rgba(0, 0, 0, 0.16)')
      put('--dsw-shadow-lv1-blur', '0 4px 12px rgba(0, 0, 0, 0.22)')
      put('--dsw-shadow-lv2', '0 1px 2px rgba(0, 0, 0, 0.32), 0 2px 6px 2px rgba(0, 0, 0, 0.16)')
      put('--dsw-shadow-lv3', '0 1px 3px rgba(0, 0, 0, 0.32), 0 4px 8px 3px rgba(0, 0, 0, 0.16)')

      // --- 过渡曲线 ---
      put('--ds-ease-in-out', 'cubic-bezier(0.2, 0, 0, 1)')
      put('--ds-transition-duration', '0.22s')
      put('--ds-transition-duration-fast', '0.12s')
      put('--ds-transition-duration-slow', '0.32s')

      return T
    }

    // ---------- 状态 ----------
    function loadState() {
      const fallback = { seed: DEFAULT_SEED, pureBlack: false, enabled: true, sidebar: true }
      try {
        const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null')
        if (!raw || typeof raw !== 'object') return fallback
        return {
          seed: normalizeHex(raw.seed) || DEFAULT_SEED,
          pureBlack: raw.pureBlack === true,
          enabled: raw.enabled !== false,
          sidebar: raw.sidebar !== false,
        }
      } catch {
        return fallback
      }
    }

    function saveState(state) {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, seed: state.seed, pureBlack: state.pureBlack, enabled: state.enabled, sidebar: state.sidebar !== false }))
      } catch { /* 仅影响持久化 */ }
    }

    // ---------- 文案 ----------
    const zh = {
      nav: 'Material 3',
      title: 'Material 3 主题',
      subtitle: '把 DSH 的界面换成 Material 3 配色，支持浅色、深色与跟随系统。',
      enable: '启用 Material 3',
      enabled: '已启用',
      disabled: '已停用',
      appearance: '外观模式',
      appearanceHint: '选择浅色、深色或跟随系统；会同时切换 DSH 的外观设置，M3 色板随当前外观自动切换。',
      modeLight: '浅色',
      modeDark: '深色',
      modeSystem: '跟随系统',
      presets: '预设种子色',
      presetsHint: 'M3 动态取色；点击即应用（浅色/深色各有对应色板）。',
      purple: '暮山紫',
      blue: '沧海蓝',
      green: '松间绿',
      gray: '烟雨灰',
      cyan: '青瓷',
      orange: '琥珀',
      custom: '自定义种子色',
      customHint: '输入十六进制颜色，或用系统选色器挑选；主色、容器色与表面色会由种子自动生成。',
      hexLabel: '十六进制颜色值',
      apply: '应用',
      pureBlack: '纯黑模式',
      pureBlackHint: '深色模式下把最底层表面改为纯黑，卡片、浮层与侧栏保持轻微提亮以便分层。',
      reset: '恢复默认配色',
      resetHint: '恢复为 M3 默认深紫，并关闭纯黑模式。',
      invalidHex: '请输入 #RGB 或 #RRGGBB 形式的颜色值，例如 #6750A4。',
      preview: '当前配色预览',
      currentSeed: '当前种子色',
      sidebar: '侧栏 Material 3 造型',
      sidebarHint: '把整个左侧栏与设置弹窗换成 M3 Expressive 造型：面板入口、新建会话、工作区与会话列表、底部设置，以及设置弹窗的导航与常用控件；行高与密度保持原样。',
      sidebarEnable: '启用侧栏 Material 3 造型',
    }
    const en = {
      nav: 'Material 3',
      title: 'Material 3 theme',
      subtitle: 'Applies a Material 3 palette to DSH in light, dark or system mode.',
      enable: 'Enable Material 3',
      enabled: 'Enabled',
      disabled: 'Disabled',
      appearance: 'Appearance mode',
      appearanceHint: 'Choose Light, Dark or System. This also switches DSH\'s appearance setting; the M3 palette follows the active scheme automatically.',
      modeLight: 'Light',
      modeDark: 'Dark',
      modeSystem: 'System',
      presets: 'Seed presets',
      presetsHint: 'Material 3 dynamic colors; click to apply (light and dark schemes get their own palette).',
      purple: 'Dusk Violet',
      blue: 'Deep Sea',
      green: 'Pine Mist',
      gray: 'Misty Slate',
      cyan: 'Celadon',
      orange: 'Amber',
      custom: 'Custom seed color',
      customHint: 'Enter a hex color or pick one with the system color picker; primary, container and surface tones are generated from the seed.',
      hexLabel: 'Hex color value',
      apply: 'Apply',
      pureBlack: 'Pure black mode',
      pureBlackHint: 'In dark mode, makes the base surface pure black while cards, overlays and the sidebar stay slightly lifted.',
      reset: 'Reset palette',
      resetHint: 'Restores the default M3 purple and turns off pure black.',
      invalidHex: 'Enter a color as #RGB or #RRGGBB, for example #6750A4.',
      preview: 'Palette preview',
      currentSeed: 'Current seed',
      sidebar: 'Material 3 sidebar styling',
      sidebarHint: 'Styles the whole sidebar and the settings dialog with M3 Expressive visuals: panel entries, new session, workspaces and sessions, footer settings, plus the settings dialog navigation and common controls; row height and density stay unchanged.',
      sidebarEnable: 'Enable Material 3 sidebar styling',
    }

    // ---------- 样式 ----------
    const CSS = `
.m3p-root{
  height:100%; min-height:0; overflow-y:auto; overflow-x:hidden; box-sizing:border-box;
  color:var(--dsw-alias-label-primary); background:var(--dsw-alias-bg-base);
  font-family:var(--dsw-font-family, "Segoe UI Variable","Segoe UI","Microsoft YaHei UI",system-ui,sans-serif);
}
.m3p-root *{box-sizing:border-box}
.m3p-page{max-width:820px; margin:0 auto; padding:28px 32px 72px; display:flex; flex-direction:column; gap:16px}
.m3p-header{display:flex; align-items:flex-start; justify-content:space-between; gap:20px; flex-wrap:wrap; padding:24px 26px;
  background:var(--dsw-alias-bg-layer-1); border:1px solid var(--dsw-alias-border-l1); border-radius:var(--dsw-radius-xl)}
.m3p-title{margin:0; font-size:24px; line-height:30px; font-weight:650; letter-spacing:-.2px}
.m3p-subtitle{margin:8px 0 0; font-size:13px; line-height:20px; color:var(--dsw-alias-label-secondary); max-width:560px}
.m3p-status-pill{display:inline-flex; align-items:center; gap:8px; padding:6px 14px; border-radius:999px; font-size:12px; font-weight:600;
  background:var(--dsw-alias-bg-layer-2); color:var(--dsw-alias-label-secondary); white-space:nowrap}
.m3p-status-dot{width:8px; height:8px; border-radius:50%; background:var(--dsw-alias-state-idle-primary)}
.m3p-root[data-enabled="1"] .m3p-status-dot{background:var(--dsw-alias-brand-primary)}
.m3p-card{background:var(--dsw-alias-bg-layer-1); border:1px solid var(--dsw-alias-border-l1); border-radius:var(--dsw-radius-xl); padding:20px 22px}
.m3p-card-head{display:flex; align-items:center; justify-content:space-between; gap:14px}
.m3p-card-title{margin:0; font-size:15px; line-height:22px; font-weight:650}
.m3p-card-hint{margin:4px 0 0; font-size:12px; line-height:18px; color:var(--dsw-alias-label-secondary)}
.m3p-switch{position:relative; width:52px; height:32px; flex:none; border:0; padding:0; border-radius:999px; cursor:pointer;
  background:var(--dsw-alias-bg-layer-3); outline:1px solid var(--dsw-alias-border-l3); outline-offset:-1px;
  transition:background-color .2s ease, outline-color .2s ease}
.m3p-switch[aria-checked="true"]{background:var(--dsw-alias-brand-primary); outline-color:transparent}
.m3p-switch-knob{position:absolute; top:6px; left:6px; width:20px; height:20px; border-radius:50%; background:var(--dsw-alias-label-primary-inverted);
  transition:transform .22s cubic-bezier(.2,0,0,1), background-color .2s ease}
.m3p-switch[aria-checked="true"] .m3p-switch-knob{transform:translateX(20px); background:var(--dsw-alias-label-primary-foreground)}
.m3p-switch:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary); outline-offset:2px}
.m3p-note{margin:0; padding:10px 12px; border-radius:var(--dsw-radius-md); font-size:12px; line-height:18px;
  background:var(--dsw-alias-state-warn-tertiary); color:var(--dsw-alias-state-warn-label)}
.m3p-presets{display:grid; grid-template-columns:repeat(3, minmax(0,1fr)); gap:10px; margin-top:14px}
.m3p-preset{display:flex; align-items:center; gap:10px; min-height:52px; padding:8px 10px; border-radius:var(--dsw-radius-lg);
  border:1px solid var(--dsw-alias-border-l2); background:var(--dsw-alias-bg-layer-2); color:var(--dsw-alias-label-primary);
  font:inherit; font-size:13px; line-height:18px; cursor:pointer; text-align:left; transition:background-color .16s ease, border-color .16s ease, transform .16s ease}
.m3p-preset:hover{background:var(--dsw-alias-bg-layer-3)}
.m3p-preset:active{transform:scale(.985)}
.m3p-preset[aria-pressed="true"]{border-color:var(--dsw-alias-brand-primary); box-shadow:inset 0 0 0 1px var(--dsw-alias-brand-primary)}
.m3p-preset:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary); outline-offset:2px}
.m3p-modes{display:flex; gap:10px; margin-top:14px; flex-wrap:wrap}
.m3p-mode{display:inline-flex; align-items:center; justify-content:center; height:38px; padding:0 20px; border-radius:999px;
  border:1px solid var(--dsw-alias-border-l2); background:transparent; color:var(--dsw-alias-label-primary); font:inherit; font-size:13px; font-weight:600;
  cursor:pointer; transition:background-color .2s ease, color .2s ease, border-color .2s ease, transform .16s ease}
.m3p-mode:hover{background:var(--dsw-alias-bg-layer-3)}
.m3p-mode:active{transform:scale(.97)}
.m3p-mode[aria-pressed="true"]{background:var(--dsw-alias-button-primary-fill); color:var(--dsw-alias-label-primary-foreground); border-color:transparent}
.m3p-mode:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary); outline-offset:2px}
.m3p-swatch{width:30px; height:30px; flex:none; border-radius:50%; box-shadow:inset 0 0 0 1px rgba(255,255,255,.18), 0 1px 2px rgba(0,0,0,.35)}
.m3p-custom{display:flex; align-items:center; gap:10px; margin-top:14px; flex-wrap:wrap}
.m3p-color-input{width:46px; height:42px; padding:3px; border-radius:var(--dsw-radius-md); border:1px solid var(--dsw-alias-border-l2);
  background:var(--dsw-alias-bg-layer-2); cursor:pointer}
.m3p-color-input::-webkit-color-swatch-wrapper{padding:0}
.m3p-color-input::-webkit-color-swatch{border:none; border-radius:calc(var(--dsw-radius-md) - 5px)}
.m3p-hex{flex:1 1 150px; min-width:120px; height:42px; padding:0 14px; border-radius:var(--dsw-radius-md); font:inherit; font-size:14px;
  color:var(--dsw-alias-label-primary); background:var(--dsw-alias-bg-layer-2); border:1px solid var(--dsw-alias-border-l2); outline:none}
.m3p-hex:focus{border-color:var(--dsw-alias-brand-primary); box-shadow:0 0 0 1px var(--dsw-alias-brand-primary)}
.m3p-btn{display:inline-flex; align-items:center; justify-content:center; height:40px; padding:0 22px; border:0; border-radius:999px;
  font:inherit; font-size:13px; font-weight:600; cursor:pointer; transition:background-color .16s ease, transform .16s ease, opacity .16s ease}
.m3p-btn:active{transform:scale(.98)}
.m3p-btn:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary); outline-offset:2px}
.m3p-btn-primary{background:var(--dsw-alias-button-primary-fill); color:var(--dsw-alias-label-primary-foreground)}
.m3p-btn-primary:hover{background:var(--dsw-alias-button-primary-hover)}
.m3p-btn-tonal{background:var(--dsw-alias-bg-layer-3); color:var(--dsw-alias-label-primary)}
.m3p-btn-tonal:hover{background:var(--dsw-alias-bg-layer-4)}
.m3p-error{margin:8px 0 0; font-size:12px; line-height:18px; color:var(--dsw-alias-state-error-primary)}
.m3p-row{display:flex; align-items:center; justify-content:space-between; gap:16px}
.m3p-row + .m3p-row{margin-top:14px; padding-top:14px; border-top:1px solid var(--dsw-alias-border-l1)}
.m3p-preview{display:flex; gap:10px; margin-top:14px; flex-wrap:wrap}
.m3p-preview-chip{display:flex; align-items:center; gap:8px; padding:6px 12px 6px 8px; border-radius:999px; font-size:12px;
  background:var(--dsw-alias-bg-layer-2); border:1px solid var(--dsw-alias-border-l1); color:var(--dsw-alias-label-secondary)}
.m3p-preview-dot{width:18px; height:18px; border-radius:50%; box-shadow:inset 0 0 0 1px rgba(255,255,255,.18)}
.m3p-footer{margin:2px 4px 0; font-size:12px; line-height:18px; color:var(--dsw-alias-label-caption)}
@media (max-width:720px){ .m3p-presets{grid-template-columns:repeat(2, minmax(0,1fr))} .m3p-page{padding:20px 16px 60px} }
@media (prefers-reduced-motion: reduce){ .m3p-root *, .m3p-root *::before, .m3p-root *::after{transition-duration:.001ms !important; animation-duration:.001ms !important} }
html[data-dsh-m3="1"] body,
html[data-dsh-m3="1"] body *{
  --dsw-elevation-panel: var(--dsw-elevation-stroke), 0 1px 2px rgba(0,0,0,.32), 0 2px 6px 2px rgba(0,0,0,.16);
  --dsw-elevation-prominent: var(--dsw-elevation-stroke), 0 2px 6px rgba(0,0,0,.34), 0 4px 12px 3px rgba(0,0,0,.18);
  --dsw-elevation-soft: var(--dsw-elevation-stroke), 0 2px 8px rgba(0,0,0,.22), 0 0 24px rgba(0,0,0,.14);
}
/* ---------- 侧栏 M3 Expressive 造型（阶段 A：面板入口 + 更多菜单；独立开关） ---------- */
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] body{
  --m3sb-primary: var(--dsw-alias-brand-primary);
  --m3sb-on-primary: var(--dsw-alias-label-primary-foreground);
  --m3sb-container: var(--dsw-alias-state-business-tertiary);
  --m3sb-spring: cubic-bezier(.3,1.45,.55,1);
  --m3sb-ease: cubic-bezier(.2,0,0,1);
}
/* 行外层不再承载背景（含原生 hover / active 底色），统一交给行按钮绘制 */
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-slot="sidebar"] nav > div{
  background-color: transparent !important;
}
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-slot="sidebar"] nav > div > button:first-child{
  position: relative;
  background-color: transparent;
  transition: transform .42s var(--m3sb-spring), border-radius .42s var(--m3sb-spring), background-color .2s var(--m3sb-ease), color .2s var(--m3sb-ease);
}
@media (hover: hover){
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-slot="sidebar"] nav > div > button:first-child:hover:not(:active){
    background-color: var(--dsw-alias-interactive-bg-hover);
    background-color: color-mix(in srgb, var(--m3sb-primary) 13%, transparent) !important;
    transform: scale(1.012);
  }
}
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-slot="sidebar"] nav > div > button:first-child[aria-expanded="true"]{
  background-color: color-mix(in srgb, var(--m3sb-primary) 12%, transparent) !important;
}
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"]:not(.dsh-spo-dragging) [data-slot="sidebar"] nav > div > button:first-child:active{
  background-color: color-mix(in srgb, var(--m3sb-primary) 20%, transparent) !important;
  transform: scale(.955);
  border-radius: 20px !important;
  transition-duration: .085s;
  transition-timing-function: var(--m3sb-ease);
}
/* 活动项：primaryContainer 行填充 + primary 文字 / 指示器 */
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-slot="sidebar"] nav > div > button:first-child[aria-current="page"]{
  background-color: var(--m3sb-container) !important;
}
@media (hover: hover){
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-slot="sidebar"] nav > div > button:first-child[aria-current="page"]:hover:not(:active){
    background-color: color-mix(in srgb, var(--m3sb-container) 84%, var(--m3sb-primary)) !important;
  }
}
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"]:not(.dsh-spo-dragging) [data-slot="sidebar"] nav > div > button:first-child[aria-current="page"]:active{
  background-color: color-mix(in srgb, var(--m3sb-primary) 26%, var(--m3sb-container)) !important;
}
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-slot="sidebar"] nav > div > button:first-child[aria-current="page"] > span:not([aria-hidden="true"]){
  color: var(--m3sb-primary);
  font-weight: 600;
}
/* 图标胶囊指示器（button::before 绝对定位，不占流内几何，也不改 glyph 的定位上下文） */
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-slot="sidebar"] nav > div > button:first-child::before{
  content: "";
  position: absolute; left: 50%; top: 50%;
  width: 20px; height: 20px; border-radius: 999px;
  background-color: var(--m3sb-primary);
  transform: translate(-50%, -50%) scale(.3);
  opacity: 0;
  transition: transform .14s cubic-bezier(.4,0,1,1), opacity .12s linear;
  pointer-events: none;
  z-index: 0;
}
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-slot="sidebar"] nav > div > button:first-child:has(> span:not([aria-hidden="true"]))::before{
  left: 17px;
}
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-slot="sidebar"] nav > div > button:first-child > span[aria-hidden="true"] svg{
  position: relative;
  z-index: 1;
  transition: transform .42s var(--m3sb-spring);
}
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-slot="sidebar"] nav > div > button:first-child[aria-current="page"] > span[aria-hidden="true"]{
  color: var(--m3sb-on-primary);
}
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-slot="sidebar"] nav > div > button:first-child[aria-current="page"]::before{
  transform: translate(-50%, -50%) scale(1);
  opacity: 1;
  transition: transform .46s var(--m3sb-spring), opacity .16s linear;
}
@media (hover: hover){
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-slot="sidebar"] nav > div > button:first-child[aria-current="page"]:hover:not(:active)::before{
    transform: translate(-50%, -50%) scale(1.08);
  }
}
/* “更多”菜单（portal，用其中的 sidebar.panellist.actions 槽定位） */
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [role="menu"]:has([data-slot="sidebar.panellist.actions"]) button[role="menuitem"]{
  border-radius: 999px;
  transform: translateZ(0);
  transition: transform .42s var(--m3sb-spring), border-radius .42s var(--m3sb-spring), background-color .2s var(--m3sb-ease);
}
@media (hover: hover){
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [role="menu"]:has([data-slot="sidebar.panellist.actions"]) button[role="menuitem"]:hover:not(:active){
    background-color: color-mix(in srgb, var(--m3sb-primary) 14%, transparent) !important;
  }
}
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [role="menu"]:has([data-slot="sidebar.panellist.actions"]) button[role="menuitem"]:active{
  background-color: color-mix(in srgb, var(--m3sb-primary) 22%, transparent) !important;
  transform: scale(.955);
  border-radius: 20px !important;
  transition-duration: .085s;
  transition-timing-function: var(--m3sb-ease);
}
@media (prefers-reduced-motion: reduce){
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-slot="sidebar"] nav > div > button:first-child,
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-slot="sidebar"] nav > div > button:first-child::before,
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-slot="sidebar"] nav > div > button:first-child > span[aria-hidden="true"] svg,
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [role="menu"]:has([data-slot="sidebar.panellist.actions"]) button[role="menuitem"]{
    transition-duration: .001ms !important;
    animation-duration: .001ms !important;
  }
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-slot="sidebar"] nav > div > button:first-child:hover,
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-slot="sidebar"] nav > div > button:first-child:active,
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [role="menu"]:has([data-slot="sidebar.panellist.actions"]) button[role="menuitem"]:hover,
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [role="menu"]:has([data-slot="sidebar.panellist.actions"]) button[role="menuitem"]:active{
    transform: none;
  }
}

/* ======================================================================
 * 阶段 B：侧栏下半部分（新建会话 / 工作区与会话列表 / 底部入口）+ 设置弹窗 + 入场动画
 * 稳定锚点：data-slot / data-sidebar-workspace-header / data-sidebar-list-area /
 * [data-row-key^="session:"] / [aria-selected="true"] / [data-shortcut-modal="settings"]
 * 行高 32px、新建会话 38px、内边距与图标尺寸保持原样，只换视觉形态。
 * ====================================================================== */

/* ---------- 新建会话：filled tonal 胶囊（38px 高度不变）+ 状态层 + 弹簧按压 ---------- */
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-slot="sidebar.session.action"] > button{
  border-color: transparent !important;
  background-color: var(--m3sb-container) !important;
  color: var(--m3sb-primary) !important;
  font-weight: 600;
  transition: transform .42s var(--m3sb-spring), border-radius .42s var(--m3sb-spring), background-color .2s var(--m3sb-ease), color .2s var(--m3sb-ease);
}
@media (hover: hover){
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-slot="sidebar.session.action"] > button:hover:not(:active){
    background-color: color-mix(in srgb, var(--m3sb-container) 84%, var(--m3sb-primary)) !important;
    transform: scale(1.012);
  }
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-slot="sidebar.session.action"] > button:hover svg{
    transform: scale(1.08);
  }
}
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-slot="sidebar.session.action"] > button:active{
  background-color: color-mix(in srgb, var(--m3sb-primary) 26%, var(--m3sb-container)) !important;
  transform: scale(.955);
  border-radius: 20px !important;
  transition-duration: .085s;
  transition-timing-function: var(--m3sb-ease);
}
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-slot="sidebar.session.action"] > button svg{
  transition: transform .42s var(--m3sb-spring);
}
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-slot="sidebar.session.action"] kbd{
  color: inherit;
  background: transparent;
  border-color: color-mix(in srgb, var(--m3sb-primary) 38%, transparent);
}

/* ---------- 工作区标题行的图标按钮（搜索 / 视图选项 / 添加工作区） ---------- */
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-sidebar-workspace-header] button{
  border-radius: 999px !important;
  transition: transform .42s var(--m3sb-spring), border-radius .42s var(--m3sb-spring), background-color .2s var(--m3sb-ease), color .2s var(--m3sb-ease);
}
@media (hover: hover){
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-sidebar-workspace-header] button:hover:not(:active){
    background-color: color-mix(in srgb, var(--m3sb-primary) 13%, transparent) !important;
  }
}
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-sidebar-workspace-header] button:active{
  background-color: color-mix(in srgb, var(--m3sb-primary) 20%, transparent) !important;
  transform: scale(.92);
  border-radius: 20px !important;
  transition-duration: .085s;
  transition-timing-function: var(--m3sb-ease);
}

/* ---------- 工作区行 / 会话行：胶囊、状态层、按压；活动会话行只用 tonal 胶囊（不再加左侧指示色块，保留原生运行中图标） ---------- */
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-sidebar-list-area] [role="treeitem"]{
  position: relative;
  transition: transform .42s var(--m3sb-spring), border-radius .42s var(--m3sb-spring), background-color .2s var(--m3sb-ease), color .2s var(--m3sb-ease);
}
/* 工作区展开箭头：弹簧旋转 */
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-sidebar-list-area] [data-row-key^="workspace:"] svg{
  transition: transform .42s var(--m3sb-spring);
}
@media (hover: hover){
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-sidebar-list-area] [data-row-key^="session:"]:not([aria-selected="true"]):hover:not(:active),
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-sidebar-list-area] [data-row-key^="workspace:"]:hover:not(:active){
    background-color: color-mix(in srgb, var(--m3sb-primary) 13%, transparent) !important;
    transform: scale(1.012);
  }
}
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-sidebar-list-area] [role="treeitem"]:active{
  background-color: color-mix(in srgb, var(--m3sb-primary) 20%, transparent) !important;
  transform: scale(.955);
  border-radius: 20px !important;
  transition-duration: .085s;
  transition-timing-function: var(--m3sb-ease);
}
/* 活动会话：primaryContainer 行填充 + primary 文字（不再加左侧指示色块） */
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-sidebar-list-area] [data-row-key^="session:"][aria-selected="true"]{
  background-color: var(--m3sb-container) !important;
  color: var(--m3sb-primary) !important;
}
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-sidebar-list-area] [data-row-key^="session:"][aria-selected="true"] > span:nth-of-type(2){
  font-weight: 600;
}
@media (hover: hover){
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-sidebar-list-area] [data-row-key^="session:"][aria-selected="true"]:hover:not(:active){
    background-color: color-mix(in srgb, var(--m3sb-container) 84%, var(--m3sb-primary)) !important;
    transform: scale(1.012);
  }
}
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-sidebar-list-area] [data-row-key^="session:"][aria-selected="true"]:active{
  background-color: color-mix(in srgb, var(--m3sb-primary) 26%, var(--m3sb-container)) !important;
}
/* 行内悬浮操作按钮（省略号 / 归档 / 置顶）：圆形状态层 */
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-sidebar-list-area] [role="treeitem"] button{
  border-radius: 999px;
  transition: transform .42s var(--m3sb-spring), border-radius .42s var(--m3sb-spring), background-color .2s var(--m3sb-ease), color .2s var(--m3sb-ease);
}
@media (hover: hover){
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-sidebar-list-area] [role="treeitem"] button:hover:not(:active){
    background-color: color-mix(in srgb, var(--m3sb-primary) 13%, transparent) !important;
  }
}
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-sidebar-list-area] [role="treeitem"] button:active{
  background-color: color-mix(in srgb, var(--m3sb-primary) 20%, transparent) !important;
  transform: scale(.86);
  transition-duration: .085s;
  transition-timing-function: var(--m3sb-ease);
}
/* “展开其余 N 个会话” */
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-sidebar-list-area] [data-row-key^="overflow:"]{
  border-radius: 999px !important;
  transition: transform .42s var(--m3sb-spring), border-radius .42s var(--m3sb-spring), background-color .2s var(--m3sb-ease);
}
@media (hover: hover){
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-sidebar-list-area] [data-row-key^="overflow:"]:hover:not(:active){
    background-color: color-mix(in srgb, var(--m3sb-primary) 10%, transparent) !important;
  }
}
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-sidebar-list-area] [data-row-key^="overflow:"]:active{
  background-color: color-mix(in srgb, var(--m3sb-primary) 20%, transparent) !important;
  transform: scale(.97);
  transition-duration: .085s;
  transition-timing-function: var(--m3sb-ease);
}

/* ---------- 底部设置入口（账号菜单触发按钮 + 底部卡片行） ---------- */
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-slot="sidebar.settings"] button{
  border-radius: 999px;
  transition: transform .42s var(--m3sb-spring), border-radius .42s var(--m3sb-spring), background-color .2s var(--m3sb-ease), color .2s var(--m3sb-ease);
}
@media (hover: hover){
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-slot="sidebar.settings"] button:hover:not(:active){
    background-color: color-mix(in srgb, var(--m3sb-primary) 13%, transparent) !important;
  }
}
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-slot="sidebar.settings"] button:active{
  background-color: color-mix(in srgb, var(--m3sb-primary) 20%, transparent) !important;
  transform: scale(.94);
  border-radius: 20px !important;
  transition-duration: .085s;
  transition-timing-function: var(--m3sb-ease);
}
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-slot="sidebar.footer.action"] [role="button"],
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-slot="sidebar.footer.action"] button{
  border-radius: 999px;
  transition: transform .42s var(--m3sb-spring), border-radius .42s var(--m3sb-spring), background-color .2s var(--m3sb-ease);
}
@media (hover: hover){
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-slot="sidebar.footer.action"] [role="button"]:hover:not(:active),
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-slot="sidebar.footer.action"] button:hover:not(:active){
    background-color: color-mix(in srgb, var(--m3sb-primary) 10%, transparent) !important;
  }
}
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-slot="sidebar.footer.action"] [role="button"]:active,
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-slot="sidebar.footer.action"] button:active{
  background-color: color-mix(in srgb, var(--m3sb-primary) 18%, transparent) !important;
  transform: scale(.97);
  transition-duration: .085s;
  transition-timing-function: var(--m3sb-ease);
}

/* ---------- 设置弹窗：外壳、左侧导航、常用控件 ---------- */
@keyframes m3sb-dialog-in{
  from{ opacity: 0; transform: translateY(10px) scale(.96); }
  to{ opacity: 1; transform: none; }
}
@keyframes m3sb-scrim-in{
  from{ opacity: 0; }
  to{ opacity: 1; }
}
@keyframes m3sb-dialog-out{
  from{ opacity: 1; }
  to{ opacity: 0; }
}
@keyframes m3sb-dialog-panel-out{
  from{ opacity: 1; transform: none; }
  to{ opacity: 0; transform: translateY(6px) scale(.96); }
}
/* 入场：只在“真弹窗”的 overlay 上触发；排除 JS 残影 overlay */
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [role="presentation"]:not([data-dsh-m3-dialog-ghost]) > [role="dialog"][data-shortcut-modal="settings"]{
  animation: m3sb-dialog-in .34s var(--m3sb-ease) backwards;
}
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [role="presentation"]:not([data-dsh-m3-dialog-ghost]):has(> [role="dialog"][data-shortcut-modal="settings"]){
  animation: m3sb-scrim-in .26s var(--m3sb-ease) backwards;
}
/* 出场：原生关闭时整层 overlay（mask + panel）被同步移除；JS 克隆一份 data-dsh-m3-dialog-ghost 播放退场 */
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] body > [role="presentation"][data-dsh-m3-dialog-ghost="1"]{
  pointer-events: none !important;
  animation: m3sb-dialog-out .20s var(--m3sb-ease) forwards !important;
}
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] body > [role="presentation"][data-dsh-m3-dialog-ghost="1"] > [role="dialog"][data-shortcut-modal="settings"]{
  animation: m3sb-dialog-panel-out .20s var(--m3sb-ease) forwards !important;
}
@media (prefers-reduced-motion: reduce){
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] body > [role="presentation"][data-dsh-m3-dialog-ghost="1"],
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] body > [role="presentation"][data-dsh-m3-dialog-ghost="1"] > [role="dialog"][data-shortcut-modal="settings"]{
    animation-duration: .001ms !important;
  }
}
/* 左侧导航：与面板入口同一套 tonal 胶囊 + 指示器 + 弹簧 */
/* 导航自身的滚动容器：悬停放大（1.012）会让行在右缘溢出 1px，从而长出横向滚动条；裁掉横向溢出 */
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-shortcut-modal="settings"] nav > div{
  overflow-x: hidden !important;
}
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-shortcut-modal="settings"] nav button{
  position: relative;
  border-radius: 999px !important;
  background-color: transparent;
  transition: transform .42s var(--m3sb-spring), border-radius .42s var(--m3sb-spring), background-color .2s var(--m3sb-ease), color .2s var(--m3sb-ease);
}
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-shortcut-modal="settings"] nav button > *{
  position: relative;
  z-index: 1;
}
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-shortcut-modal="settings"] nav button::before{
  content: "";
  position: absolute; left: 20px; top: 50%;
  width: 20px; height: 20px; border-radius: 999px;
  background-color: var(--m3sb-primary);
  transform: translate(-50%, -50%) scale(.3);
  opacity: 0;
  transition: transform .14s cubic-bezier(.4,0,1,1), opacity .12s linear;
  pointer-events: none;
  z-index: 0;
}
@media (hover: hover){
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-shortcut-modal="settings"] nav button:hover:not(:active){
    background-color: color-mix(in srgb, var(--m3sb-primary) 13%, transparent) !important;
    transform: scale(1.012);
  }
}
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-shortcut-modal="settings"] nav button:active{
  background-color: color-mix(in srgb, var(--m3sb-primary) 20%, transparent) !important;
  transform: scale(.955);
  border-radius: 20px !important;
  transition-duration: .085s;
  transition-timing-function: var(--m3sb-ease);
}
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-shortcut-modal="settings"] nav button[aria-current="true"]{
  background-color: var(--m3sb-container) !important;
  color: var(--m3sb-primary);
  font-weight: 600;
}
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-shortcut-modal="settings"] nav button[aria-current="true"] > span:first-child{
  color: var(--m3sb-on-primary);
}
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-shortcut-modal="settings"] nav button[aria-current="true"]::before{
  transform: translate(-50%, -50%) scale(1);
  opacity: 1;
  transition: transform .46s var(--m3sb-spring), opacity .16s linear;
}
@media (hover: hover){
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-shortcut-modal="settings"] nav button[aria-current="true"]:hover:not(:active){
    background-color: color-mix(in srgb, var(--m3sb-container) 84%, var(--m3sb-primary)) !important;
  }
}
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-shortcut-modal="settings"] nav button[aria-current="true"]:active{
  background-color: color-mix(in srgb, var(--m3sb-primary) 26%, var(--m3sb-container)) !important;
}
/* 关闭按钮（圆形状态层） */
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-shortcut-modal="settings"] button:has([data-slot="settings.close"]){
  border-radius: 999px !important;
  transition: transform .42s var(--m3sb-spring), border-radius .42s var(--m3sb-spring), background-color .2s var(--m3sb-ease);
}
@media (hover: hover){
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-shortcut-modal="settings"] button:has([data-slot="settings.close"]):hover:not(:active){
    background-color: color-mix(in srgb, var(--m3sb-primary) 13%, transparent) !important;
  }
}
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-shortcut-modal="settings"] button:has([data-slot="settings.close"]):active{
  background-color: color-mix(in srgb, var(--m3sb-primary) 20%, transparent) !important;
  transform: scale(.88);
  transition-duration: .085s;
  transition-timing-function: var(--m3sb-ease);
}
/* 顶部“打开配置文件”等动作按钮 + 下拉选择器（胶囊 + 状态层） */
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-shortcut-modal="settings"] [data-slot="settings.action"] button,
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-shortcut-modal="settings"] button[aria-haspopup="menu"]{
  border-radius: 999px;
  transition: transform .42s var(--m3sb-spring), border-radius .42s var(--m3sb-spring), background-color .2s var(--m3sb-ease), color .2s var(--m3sb-ease);
}
@media (hover: hover){
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-shortcut-modal="settings"] [data-slot="settings.action"] button:hover:not(:active),
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-shortcut-modal="settings"] button[aria-haspopup="menu"]:hover:not(:active){
    background-color: color-mix(in srgb, var(--m3sb-primary) 13%, var(--dsw-alias-bg-layer-2)) !important;
  }
}
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-shortcut-modal="settings"] [data-slot="settings.action"] button:active,
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-shortcut-modal="settings"] button[aria-haspopup="menu"]:active{
  background-color: color-mix(in srgb, var(--m3sb-primary) 20%, var(--dsw-alias-bg-layer-2)) !important;
  transform: scale(.955);
  border-radius: 20px !important;
  transition-duration: .085s;
  transition-timing-function: var(--m3sb-ease);
}
/* 外观三宫格（主题卡片）：选中项主色描边 + 淡色底，按压反馈 */
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-shortcut-modal="settings"] button[aria-pressed]{
  transition: transform .42s var(--m3sb-spring), border-radius .42s var(--m3sb-spring), background-color .2s var(--m3sb-ease), box-shadow .2s var(--m3sb-ease);
}
@media (hover: hover){
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-shortcut-modal="settings"] button[aria-pressed]:hover:not(:active){
    background-color: color-mix(in srgb, var(--m3sb-primary) 8%, transparent) !important;
  }
}
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-shortcut-modal="settings"] button[aria-pressed]:active{
  transform: scale(.97);
  transition-duration: .085s;
  transition-timing-function: var(--m3sb-ease);
}
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-shortcut-modal="settings"] button[aria-pressed="true"]{
  background-color: color-mix(in srgb, var(--m3sb-primary) 12%, transparent) !important;
  box-shadow: inset 0 0 0 1.5px var(--m3sb-primary);
}
/* 开关：胶囊轨道跟随主色，按压轻微收缩 */
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-shortcut-modal="settings"] [role="switch"]{
  border-radius: 999px !important;
  transition: background-color .2s var(--m3sb-ease), transform .42s var(--m3sb-spring), box-shadow .2s var(--m3sb-ease);
}
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-shortcut-modal="settings"] [role="switch"]:active{
  transform: scale(.92);
  transition-duration: .085s;
  transition-timing-function: var(--m3sb-ease);
}
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-shortcut-modal="settings"] [role="switch"][aria-checked="true"]{
  background-color: var(--m3sb-primary) !important;
}
/* 字号步进箭头 / 展开按钮：圆形状态层 */
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-shortcut-modal="settings"] button[class*="_arrow"],
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-shortcut-modal="settings"] button[class*="_expander"]{
  border-radius: 999px !important;
  transition: background-color .2s var(--m3sb-ease), transform .42s var(--m3sb-spring), border-radius .42s var(--m3sb-spring);
}
@media (hover: hover){
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-shortcut-modal="settings"] button[class*="_arrow"]:hover:not(:active),
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-shortcut-modal="settings"] button[class*="_expander"]:hover:not(:active){
    background-color: color-mix(in srgb, var(--m3sb-primary) 13%, transparent) !important;
  }
}
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-shortcut-modal="settings"] button[class*="_arrow"]:active,
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-shortcut-modal="settings"] button[class*="_expander"]:active{
  background-color: color-mix(in srgb, var(--m3sb-primary) 20%, transparent) !important;
  transform: scale(.86);
  transition-duration: .085s;
  transition-timing-function: var(--m3sb-ease);
}
/* 文本输入 / 文本域 / 原生下拉：中等圆角 + 主色聚焦环 */
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-shortcut-modal="settings"] input:not([type="checkbox"]):not([type="radio"]):not([type="range"]),
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-shortcut-modal="settings"] textarea,
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-shortcut-modal="settings"] select{
  border-radius: 12px !important;
  transition: border-color .2s var(--m3sb-ease), box-shadow .2s var(--m3sb-ease);
}
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-shortcut-modal="settings"] input:not([type="checkbox"]):not([type="radio"]):not([type="range"]):focus-visible,
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-shortcut-modal="settings"] textarea:focus-visible,
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-shortcut-modal="settings"] select:focus-visible{
  outline: none;
  border-color: var(--m3sb-primary) !important;
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--m3sb-primary) 55%, transparent);
}


/* ---------- 侧栏弹出菜单（左下角账号菜单 + 面板入口“更多”菜单）浮层：入场（CSS）+ 出场（JS 残影克隆） ---------- */
@keyframes m3sb-menu-in{
  from{ opacity: 0; transform: translateY(var(--m3sb-menu-shift, 8px)) scale(.92); }
  to{ opacity: 1; transform: none; }
}
@keyframes m3sb-menu-out{
  from{ opacity: 1; transform: none; }
  to{ opacity: 0; transform: translateY(calc(var(--m3sb-menu-shift, 8px) * .5)) scale(.96); }
}
/* 入场：菜单挂到 body 时播放；账号菜单用“设置 Ctrl+,”锚定，“更多”菜单用其中的 sidebar.panellist.actions 槽锚定 */
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] body > [role="menu"]:is(:has([role="menuitem"][aria-keyshortcuts="Control+,"]), :has([data-slot="sidebar.panellist.actions"])):not([data-dsh-m3-ghost]){
  --m3sb-menu-shift: 8px;
  transform-origin: left bottom;
  animation: m3sb-menu-in .19s var(--m3sb-ease) backwards;
}
/* 菜单在触发按钮下方展开时，从顶部（触发端）开始展开，位移方向反过来 */
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] body > [role="menu"]:is(:has([role="menuitem"][aria-keyshortcuts="Control+,"]), :has([data-slot="sidebar.panellist.actions"]))[data-anchor-side="bottom"]:not([data-dsh-m3-ghost]){
  --m3sb-menu-shift: -8px;
  transform-origin: left top;
}
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] body > [role="menu"]:is(:has([role="menuitem"][aria-keyshortcuts="Control+,"]), :has([data-slot="sidebar.panellist.actions"]))[data-anchor-align="end"]:not([data-dsh-m3-ghost]){
  transform-origin: right bottom;
}
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] body > [role="menu"]:is(:has([role="menuitem"][aria-keyshortcuts="Control+,"]), :has([data-slot="sidebar.panellist.actions"]))[data-anchor-align="end"][data-anchor-side="bottom"]:not([data-dsh-m3-ghost]){
  transform-origin: right top;
}
/* 出场：原生在关闭瞬间卸载菜单，JS 在卸载瞬间克隆一份 data-dsh-m3-ghost 覆盖层播放退场 */
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] body > [data-dsh-m3-ghost="1"]{
  --m3sb-menu-shift: 8px;
  transform-origin: left bottom;
  pointer-events: none !important;
  animation: m3sb-menu-out .13s var(--m3sb-ease) forwards !important;
}
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] body > [data-dsh-m3-ghost="1"][data-anchor-side="bottom"]{
  --m3sb-menu-shift: -8px;
  transform-origin: left top;
}
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] body > [data-dsh-m3-ghost="1"][data-anchor-align="end"]{
  transform-origin: right bottom;
}
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] body > [data-dsh-m3-ghost="1"][data-anchor-align="end"][data-anchor-side="bottom"]{
  transform-origin: right top;
}
@media (prefers-reduced-motion: reduce){
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] body > [role="menu"]:is(:has([role="menuitem"][aria-keyshortcuts="Control+,"]), :has([data-slot="sidebar.panellist.actions"])):not([data-dsh-m3-ghost]),
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] body > [data-dsh-m3-ghost="1"]{
    animation-duration: .001ms !important;
  }
}

/* ---------- 入场动画：仅页面加载/刷新后的一次性窗口（data-dsh-m3-enter），不随切换/展开重播 ---------- */
@keyframes m3sb-enter{
  from{ opacity: 0; transform: translateY(6px); }
  to{ opacity: 1; transform: none; }
}
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"][data-dsh-m3-enter="1"] [data-slot="sidebar.session.action"] > button{
  animation: m3sb-enter .30s var(--m3sb-ease) backwards;
}
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"][data-dsh-m3-enter="1"] [data-sidebar-workspace-header]{
  animation: m3sb-enter .30s var(--m3sb-ease) .04s backwards;
}
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"][data-dsh-m3-enter="1"] [data-sidebar-list-area] [role="treeitem"]{
  animation: m3sb-enter .30s var(--m3sb-ease) backwards;
}
/* 错峰：每行包在 span 包装层里（虚拟列表结构），按包装层在分组内的序号延迟，只取前 8 行 */
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"][data-dsh-m3-enter="1"] [data-sidebar-list-area] span:has(> [role="treeitem"]):nth-child(2) > [role="treeitem"]{ animation-delay: .025s; }
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"][data-dsh-m3-enter="1"] [data-sidebar-list-area] span:has(> [role="treeitem"]):nth-child(3) > [role="treeitem"]{ animation-delay: .05s; }
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"][data-dsh-m3-enter="1"] [data-sidebar-list-area] span:has(> [role="treeitem"]):nth-child(4) > [role="treeitem"]{ animation-delay: .075s; }
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"][data-dsh-m3-enter="1"] [data-sidebar-list-area] span:has(> [role="treeitem"]):nth-child(5) > [role="treeitem"]{ animation-delay: .10s; }
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"][data-dsh-m3-enter="1"] [data-sidebar-list-area] span:has(> [role="treeitem"]):nth-child(6) > [role="treeitem"]{ animation-delay: .125s; }
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"][data-dsh-m3-enter="1"] [data-sidebar-list-area] span:has(> [role="treeitem"]):nth-child(7) > [role="treeitem"]{ animation-delay: .15s; }
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"][data-dsh-m3-enter="1"] [data-sidebar-list-area] span:has(> [role="treeitem"]):nth-child(8) > [role="treeitem"]{ animation-delay: .175s; }
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"][data-dsh-m3-enter="1"] [data-sidebar-list-area] [data-row-key^="overflow:"]{
  animation: m3sb-enter .30s var(--m3sb-ease) .175s backwards;
}
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"][data-dsh-m3-enter="1"] [data-slot="sidebar.footer.action"] > *,
html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"][data-dsh-m3-enter="1"] [data-slot="sidebar.settings"] > *{
  animation: m3sb-enter .32s var(--m3sb-ease) .12s backwards;
}

/* ---------- B 阶段 reduced-motion 降级 ---------- */
@media (prefers-reduced-motion: reduce){
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-slot="sidebar.session.action"] > button,
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-sidebar-workspace-header] button,
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-sidebar-list-area] [role="treeitem"],
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-sidebar-list-area] [data-row-key^="workspace:"] svg,
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-sidebar-list-area] [role="treeitem"] button,
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-sidebar-list-area] [data-row-key^="overflow:"],
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-slot="sidebar.settings"] button,
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-slot="sidebar.footer.action"] [role="button"],
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-slot="sidebar.footer.action"] button,
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-shortcut-modal="settings"] nav button,
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-shortcut-modal="settings"] nav button::before,
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-shortcut-modal="settings"] button,
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-shortcut-modal="settings"] input,
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-shortcut-modal="settings"] textarea,
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-shortcut-modal="settings"] select{
    transition-duration: .001ms !important;
    animation-duration: .001ms !important;
    animation-delay: 0s !important;
  }
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [role="dialog"][data-shortcut-modal="settings"],
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [role="presentation"]:has(> [role="dialog"][data-shortcut-modal="settings"]){
    animation-duration: .001ms !important;
  }
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-slot="sidebar.session.action"] > button:hover,
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-slot="sidebar.session.action"] > button:active,
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-sidebar-workspace-header] button:active,
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-sidebar-list-area] [role="treeitem"]:hover,
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-sidebar-list-area] [role="treeitem"]:active,
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-sidebar-list-area] [role="treeitem"] button:active,
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-sidebar-list-area] [data-row-key^="overflow:"]:active,
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-slot="sidebar.settings"] button:active,
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-slot="sidebar.footer.action"] [role="button"]:active,
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-slot="sidebar.footer.action"] button:active,
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-shortcut-modal="settings"] nav button:hover,
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-shortcut-modal="settings"] nav button:active,
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-shortcut-modal="settings"] nav button[aria-current="true"]::before,
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-shortcut-modal="settings"] button:has([data-slot="settings.close"]):active,
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-shortcut-modal="settings"] [data-slot="settings.action"] button:active,
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-shortcut-modal="settings"] button[aria-haspopup="menu"]:active,
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-shortcut-modal="settings"] button[aria-pressed]:active,
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-shortcut-modal="settings"] [role="switch"]:active,
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-shortcut-modal="settings"] [role="switch"]:hover,
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-shortcut-modal="settings"] button[class*="_arrow"]:active,
  html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"] [data-shortcut-modal="settings"] button[class*="_expander"]:active{
    transform: none !important;
  }
}

/* ---------- 第三方大块容器：sm/md 的胶囊化不适合大内容区（技能市场 SkillPie） ---------- */
html[data-dsh-m3="1"] .dsh-skillpie-doc,
html[data-dsh-m3="1"] .dsh-skillpie-textarea,
html[data-dsh-m3="1"] .dsh-skillpie-tier,
html[data-dsh-m3="1"] .dsh-skillpie-strip,
html[data-dsh-m3="1"] .dsh-skillpie-buy-card{
  border-radius: 16px !important;
}
/* ---------- 对话内 Markdown 图片：缩略图用 sm/md 胶囊会被裁成椭圆，改回中等圆角 ---------- */
html[data-dsh-m3="1"] [data-text-interaction-source] img,
html[data-dsh-m3="1"] [data-text-interaction-source] button:has(> img){
  border-radius: 16px !important;
}
`

    // ---------- 侧栏图标与面板组件 ----------
    let controller = null

    function SidebarIcon(props) {
      const size = props && props.size ? props.size : 16
      return h('span', { className: 'dsh-m3-nav-icon', style: { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: size, height: size }, 'aria-hidden': true },
        h('svg', { width: size, height: size, viewBox: '0 0 24 24', focusable: 'false' },
          h('path', { fill: 'currentColor', d: 'M12 3a9 9 0 0 0 0 18h1.5a2.5 2.5 0 0 0 0-5H12a1.5 1.5 0 0 1 0-3h3.5A5.5 5.5 0 0 0 21 7.5C21 5 17 3 12 3Zm-5 9a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3Zm2.5-4.5a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3Zm5 0a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3Zm3.5 3a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3Z' }),
        ))
    }

    function Material3Panel(props) {
      const t = props.t
      const [snap, setSnap] = useState(() => controller.snapshot())
      const [draft, setDraft] = useState(() => controller.snapshot().state.seed)
      const [error, setError] = useState('')
      useEffect(() => controller.subscribe(setSnap), [])
      useEffect(() => { setDraft(snap.state.seed) }, [snap.state.seed])
      const state = snap.state
      const scheme = snap.scheme
      const preference = snap.preference || 'system'
      const light = scheme === 'light'
      const active = state.enabled

      const applySeed = (raw) => {
        const hex = normalizeHex(raw)
        if (!hex) { setError(t('invalidHex')); return }
        setError('')
        setDraft(hex)
        controller.update({ seed: hex })
      }

      const onHexInput = (value) => {
        setDraft(value.toUpperCase())
        const hex = normalizeHex(value)
        if (hex) { setError(''); controller.update({ seed: hex }) } else { setError('') }
      }

      return h('div', { className: 'm3p-root', 'data-enabled': active ? '1' : '0' },
        h('div', { className: 'm3p-page' },
          h('div', { className: 'm3p-header' },
            h('div', null,
              h('h1', { className: 'm3p-title' }, t('title')),
              h('p', { className: 'm3p-subtitle' }, t('subtitle')),
            ),
            h('div', { style: { display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '10px' } },
              h('span', { className: 'm3p-status-pill' },
                h('span', { className: 'm3p-status-dot', 'aria-hidden': true }),
                active ? t('enabled') : t('disabled'),
              ),
              h('button', {
                type: 'button', className: 'm3p-switch', role: 'switch',
                'aria-checked': state.enabled, 'aria-label': t('enable'),
                onClick: () => controller.setEnabled(!state.enabled),
              }, h('span', { className: 'm3p-switch-knob', 'aria-hidden': true })),
            ),
          ),
          h('div', { className: 'm3p-card' },
            h('h2', { className: 'm3p-card-title' }, t('appearance')),
            h('p', { className: 'm3p-card-hint' }, t('appearanceHint')),
            h('div', { className: 'm3p-modes', role: 'group', 'aria-label': t('appearance') },
              [['light', t('modeLight')], ['dark', t('modeDark')], ['system', t('modeSystem')]].map(([id, label]) =>
                h('button', {
                  key: id, type: 'button', className: 'm3p-mode', 'aria-pressed': preference === id,
                  onClick: () => controller.setMode(id),
                }, label),
              ),
            ),
          ),
          h('div', { className: 'm3p-card' },
            h('h2', { className: 'm3p-card-title' }, t('presets')),
            h('p', { className: 'm3p-card-hint' }, t('presetsHint')),
            h('div', { className: 'm3p-presets' },
              PRESETS.map(preset => {
                const P = buildPalettes(preset.hex)
                const selected = state.seed === preset.hex
                return h('button', {
                  key: preset.id, type: 'button', className: 'm3p-preset', 'aria-pressed': selected,
                  onClick: () => { setError(''); setDraft(preset.hex); controller.update({ seed: preset.hex }) },
                },
                  h('span', { className: 'm3p-swatch', style: { backgroundColor: P.p(light ? 40 : 80) }, 'aria-hidden': true }),
                  h('span', null, t(preset.id)),
                )
              }),
            ),
            h('div', { className: 'm3p-custom' },
              h('input', {
                type: 'color', className: 'm3p-color-input', 'aria-label': t('hexLabel'),
                value: normalizeHex(draft) || state.seed,
                onChange: event => applySeed(event.target.value),
              }),
              h('input', {
                type: 'text', className: 'm3p-hex', 'aria-label': t('hexLabel'), spellCheck: false,
                value: draft, placeholder: '#6750A4', maxLength: 7,
                onChange: event => onHexInput(event.target.value),
                onKeyDown: event => { if (event.key === 'Enter') { event.preventDefault(); applySeed(draft) } },
              }),
              h('button', { type: 'button', className: 'm3p-btn m3p-btn-primary', onClick: () => applySeed(draft) }, t('apply')),
            ),
            error ? h('p', { className: 'm3p-error', role: 'alert' }, error) : null,
            h('p', { className: 'm3p-card-hint', style: { marginTop: '10px' } }, t('customHint')),
          ),
          h('div', { className: 'm3p-card' },
            h('div', { className: 'm3p-row' },
              h('div', null,
                h('h2', { className: 'm3p-card-title' }, t('pureBlack')),
                h('p', { className: 'm3p-card-hint' }, t('pureBlackHint')),
              ),
              h('button', {
                type: 'button', className: 'm3p-switch', role: 'switch',
                'aria-checked': state.pureBlack, 'aria-label': t('pureBlack'),
                onClick: () => controller.update({ pureBlack: !state.pureBlack }),
              }, h('span', { className: 'm3p-switch-knob', 'aria-hidden': true })),
            ),
            h('div', { className: 'm3p-row' },
              h('div', null,
                h('h2', { className: 'm3p-card-title' }, t('reset')),
                h('p', { className: 'm3p-card-hint' }, t('resetHint')),
              ),
              h('button', {
                type: 'button', className: 'm3p-btn m3p-btn-tonal',
                onClick: () => { setError(''); setDraft(DEFAULT_SEED); controller.update({ seed: DEFAULT_SEED, pureBlack: false }) },
              }, t('reset')),
            ),
          ),
          h('div', { className: 'm3p-card' },
            h('div', { className: 'm3p-row' },
              h('div', null,
                h('h2', { className: 'm3p-card-title' }, t('sidebar')),
                h('p', { className: 'm3p-card-hint' }, t('sidebarHint')),
              ),
              h('button', {
                type: 'button', className: 'm3p-switch', role: 'switch',
                'aria-checked': state.sidebar !== false, 'aria-label': t('sidebarEnable'),
                onClick: () => controller.update({ sidebar: !(state.sidebar !== false) }),
              }, h('span', { className: 'm3p-switch-knob', 'aria-hidden': true })),
            ),
          ),
          h('div', { className: 'm3p-card' },
            h('h2', { className: 'm3p-card-title' }, t('preview')),
            h('p', { className: 'm3p-card-hint' }, t('currentSeed') + ': ' + state.seed),
            (() => {
              const P = buildPalettes(state.seed)
              const chips = light ? [
                ['primary', P.p(40)], ['primaryContainer', P.p(90)], ['surface', P.n(98)],
                ['surfaceHigh', P.n(92)], ['secondary', P.s(40)], ['tertiary', P.t(40)],
                ['error', P.e(40)], ['onSurface', P.n(10)],
              ] : [
                ['primary', P.p(80)], ['primaryContainer', P.p(30)], ['surface', P.n(6)],
                ['surfaceHigh', P.n(17)], ['secondary', P.s(80)], ['tertiary', P.t(80)],
                ['error', P.e(80)], ['onSurface', P.n(90)],
              ]
              return h('div', { className: 'm3p-preview' }, chips.map(([name, color]) =>
                h('span', { key: name, className: 'm3p-preview-chip' },
                  h('span', { className: 'm3p-preview-dot', style: { backgroundColor: color }, 'aria-hidden': true }),
                  name,
                )))
            })(),
          ),
          h('p', { className: 'm3p-footer' }, 'dsh-material3-theme · Material 3'),
        ),
      )
    }

    // ---------- 插件入口 ----------
    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'material3-theme: locale')
      const t = ctx.locale.bind(NS)
      const theme = ctx.theme

      ctx.effect(() => {
        const style = document.createElement('style')
        style.setAttribute('data-plugin', NS)
        style.textContent = CSS
        document.head.appendChild(style)
        return () => { style.remove() }
      }, 'material3-theme: styles')

      let state = loadState()
      let layerDispose = null
      let layerKey = ''
      let scheme = 'dark'
      let preference = 'system'
      let disposed = false
      let syncing = false
      let pendingSync = false
      let entryTries = 0
      let entryTimer = 0
      let clearMenuGhost = () => {}
      const listeners = new Set()

      function notify() {
        const snap = controller.snapshot()
        for (const fn of listeners) { try { fn(snap) } catch { /* ignore */ } }
      }

      function removeLayer() {
        const dispose = layerDispose
        layerDispose = null
        layerKey = ''
        if (dispose) { try { dispose() } catch { /* ignore */ } }
      }

      // Drop any layer registered under our source, including one left behind by a previous
      // instance of this plugin (replace with an empty layer, then dispose it).
      function clearOwnLayer() {
        removeLayer()
        try {
          const empty = theme.overrideTokens(LAYER_SOURCE, {})
          empty()
        } catch { /* ignore */ }
      }

      function applyLayer() {
        const key = state.seed + '|' + (state.pureBlack ? '1' : '0')
        if (layerDispose && layerKey === key) return
        const lightTokens = buildTokens(state.seed, false, 'light')
        const darkTokens = buildTokens(state.seed, state.pureBlack, 'dark')
        const pairs = {}
        for (const name of Object.keys(darkTokens)) pairs[name] = { light: lightTokens[name], dark: darkTokens[name] }
        removeLayer()
        try {
          layerDispose = theme.overrideTokens(LAYER_SOURCE, pairs)
          layerKey = key
        } catch (error) {
          console.warn('[dsh-material3-theme] 无法应用主题令牌层：', error)
        }
      }

      function syncNow() {
        const snap = theme.getTheme()
        scheme = snap.active && snap.active.colorScheme === 'dark' ? 'dark' : 'light'
        preference = snap.preference || 'system'
        if (state.enabled) {
          applyLayer()
          document.documentElement.setAttribute('data-dsh-m3', '1')
          document.documentElement.setAttribute('data-dsh-m3-scheme', scheme)
          if (state.sidebar !== false) document.documentElement.setAttribute('data-dsh-m3-sidebar', '1')
          else document.documentElement.removeAttribute('data-dsh-m3-sidebar')
        } else {
          removeLayer()
          document.documentElement.removeAttribute('data-dsh-m3')
          document.documentElement.removeAttribute('data-dsh-m3-scheme')
          document.documentElement.removeAttribute('data-dsh-m3-sidebar')
        }
        if (!(state.enabled && state.sidebar !== false)) clearMenuGhost()
        notify()
      }

      // Coalesce re-entrant theme/change emissions caused by our own override layer calls.
      function sync() {
        if (disposed) return
        if (syncing) { pendingSync = true; return }
        syncing = true
        try {
          do {
            pendingSync = false
            syncNow()
          } while (pendingSync && !disposed)
        } finally {
          syncing = false
        }
      }

      function update(patch) {
        const next = { ...state, ...patch }
        if (patch.seed !== undefined) next.seed = normalizeHex(patch.seed) || state.seed
        state = next
        saveState(state)
        sync()
      }

      controller = {
        snapshot: () => ({ state: { ...state }, scheme, preference }),
        subscribe: (fn) => { listeners.add(fn); return () => { listeners.delete(fn) } },
        update,
        setEnabled: (value) => { update({ enabled: !!value }) },
        setMode: (mode) => {
          if (mode !== 'light' && mode !== 'dark' && mode !== 'system') return
          try { theme.setTheme(mode) } catch { /* ignore */ }
          sync()
        },
      }

      ctx.effect(() => {
        const off = ctx.on('theme/change', sync)
        return () => { try { off?.() } catch { /* ignore */ } }
      }, 'material3-theme: theme sync')

      // 一次性入场窗口：页面加载/刷新后给 html 挂 data-dsh-m3-enter，约 0.9s 后移除；
      // 之后列表增删、工作区展开、会话切换、面板切换都不再重播入场动画。
      function armEntryOnce() {
        if (disposed) return
        if (!state.enabled || state.sidebar === false) return
        if (!document.querySelector('[data-sidebar-scrollport]')) {
          if (entryTries++ < 80) entryTimer = setTimeout(armEntryOnce, 50)
          return
        }
        document.documentElement.setAttribute('data-dsh-m3-enter', '1')
        entryTimer = setTimeout(() => {
          document.documentElement.removeAttribute('data-dsh-m3-enter')
        }, 900)
      }

      // 账号菜单（左下角头像 + 昵称）、“更多”菜单、设置弹窗的出场残影：原生关闭瞬间会卸载节点，
      // 这里在卸载时克隆一份 pointer-events:none 的覆盖层播放退场动画，随后移除；
      // 不拦截原生 Esc / 点外 / 键盘逻辑。
      ctx.effect(() => {
        const TARGET_ITEM = '[role="menuitem"][aria-keyshortcuts="Control+,"], [data-slot="sidebar.panellist.actions"]'
        let ghost = null
        let ghostTimer = 0
        let dialogGhost = null
        let dialogGhostTimer = 0
        const reducedMotion = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)
        const findTargetMenu = (node) => {
          if (!node || node.nodeType !== 1) return null
          const menu = node.matches('[role="menu"]') ? node : node.querySelector('[role="menu"]')
          if (!menu || !menu.querySelector(TARGET_ITEM)) return null
          return menu
        }
        // 设置弹窗关闭时整层 overlay（role=presentation 的 .AnXs9G_overlay，内含 mask + panel）被移除
        const findDialogOverlay = (node) => {
          if (!node || node.nodeType !== 1) return null
          if (node.getAttribute && node.getAttribute('data-dsh-m3-dialog-ghost')) return null
          const dlg = node.matches && node.matches('[role="dialog"][data-shortcut-modal="settings"]')
            ? node
            : (node.querySelector && node.querySelector('[role="dialog"][data-shortcut-modal="settings"]'))
          if (!dlg) return null
          const ov = dlg.parentElement
          if (!ov || ov.getAttribute('data-dsh-m3-dialog-ghost')) return null
          return ov
        }
        const dropGhost = () => {
          if (ghostTimer) { clearTimeout(ghostTimer); ghostTimer = 0 }
          if (ghost) { ghost.remove(); ghost = null }
        }
        const dropDialogGhost = () => {
          if (dialogGhostTimer) { clearTimeout(dialogGhostTimer); dialogGhostTimer = 0 }
          if (dialogGhost) { dialogGhost.remove(); dialogGhost = null }
        }
        const spawnGhost = (menu) => {
          if (disposed) return
          if (!state.enabled || state.sidebar === false) return
          if (reducedMotion()) return
          dropGhost()
          const clone = menu.cloneNode(true)
          clone.removeAttribute('role')
          clone.setAttribute('aria-hidden', 'true')
          clone.setAttribute('inert', '')
          clone.setAttribute('data-dsh-m3-ghost', '1')
          clone.style.pointerEvents = 'none'
          document.body.appendChild(clone)
          ghost = clone
          clone.addEventListener('animationend', (ev) => {
            if (ev.target === clone && ghost === clone) dropGhost()
          })
          ghostTimer = setTimeout(() => {
            if (ghost === clone) { clone.remove(); ghost = null; ghostTimer = 0 }
          }, 400)
        }
        const spawnDialogGhost = (overlay) => {
          if (disposed) return
          if (!state.enabled || state.sidebar === false) return
          if (reducedMotion()) return
          dropDialogGhost()
          const clone = overlay.cloneNode(true)
          clone.setAttribute('data-dsh-m3-dialog-ghost', '1')
          clone.setAttribute('aria-hidden', 'true')
          clone.setAttribute('inert', '')
          clone.style.pointerEvents = 'none'
          document.body.appendChild(clone)
          dialogGhost = clone
          clone.addEventListener('animationend', (ev) => {
            if (ev.target === clone && dialogGhost === clone) dropDialogGhost()
          })
          dialogGhostTimer = setTimeout(() => {
            if (dialogGhost === clone) { clone.remove(); dialogGhost = null; dialogGhostTimer = 0 }
          }, 400)
        }
        const observer = new MutationObserver((records) => {
          for (const rec of records) {
            for (const n of rec.removedNodes) {
              const menu = findTargetMenu(n)
              if (menu) spawnGhost(menu)
              const overlay = findDialogOverlay(n)
              if (overlay) spawnDialogGhost(overlay)
            }
            for (const n of rec.addedNodes) {
              if (findTargetMenu(n)) dropGhost()
              if (findDialogOverlay(n)) dropDialogGhost()
            }
          }
        })
        observer.observe(document.body, { childList: true })
        clearMenuGhost = () => { dropGhost(); dropDialogGhost() }
        return () => {
          observer.disconnect()
          dropGhost()
          dropDialogGhost()
          clearMenuGhost = () => {}
        }
      }, 'material3-theme: menu ghost')

      ctx.effect(() => () => {
        disposed = true
        if (entryTimer) clearTimeout(entryTimer)
        clearOwnLayer()
        document.documentElement.removeAttribute('data-dsh-m3')
        document.documentElement.removeAttribute('data-dsh-m3-scheme')
        document.documentElement.removeAttribute('data-dsh-m3-sidebar')
        document.documentElement.removeAttribute('data-dsh-m3-enter')
        listeners.clear()
        controller = null
      }, 'material3-theme: teardown')

      ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
        name: 'sidebar.panellist',
        id: PANEL_ID,
        order: 35,
        label: () => t('nav'),
        locale: NS,
      }, SidebarIcon))

      ctx.slots.inject('main', () => ctx.slots.register({
        name: 'main',
        key: PANEL_ID,
        locale: NS,
      }, Material3Panel))

      // Remove any stale layer from an earlier instance before applying the persisted choice.
      clearOwnLayer()
      sync()
      armEntryOnce()
    }

    return {
      name: 'material3-theme',
      inject: ['slots', 'locale', 'theme'],
      apply,
      __test: { buildTokens, buildPalettes, PRESETS, DEFAULT_SEED, normalizeHex, parseHex },
    }
  },
})
