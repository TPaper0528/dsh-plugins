# Material 3 主题（dsh-material3-theme）

把 DeepSeek Harness 的界面换成 Material 3 配色与激进胶囊化圆角，支持浅色 / 深色 / 跟随系统，并提供可选的种子色 / 纯黑模式。

## 使用

1. 启用插件后，左侧栏会出现 **Material 3** 面板入口（可用“侧栏排序”拖动）。
2. 面板顶部开关：启用 / 停用 M3 配色；停用后界面立即回到 DSH 自带令牌。
2. **外观模式**：浅色 / 深色 / 跟随系统。会同时切换 DSH 的外观设置（与设置页“外观”保持同步）；M3 色板随当前浅色 / 深色自动切换，跟随系统时随系统深浅色自动变化。
3. **预设种子色**：暮山紫（M3 默认 `#6750A4`）、沧海蓝 `#1F4E8A`、松间绿 `#1F5C3A`、烟雨灰 `#44474E`、青瓷 `#145C63`、琥珀 `#8A4B12`，点击即应用。
4. **自定义种子色**：十六进制输入（`#RGB` / `#RRGGBB`）+ 系统选色器。
5. **圆角（激进胶囊化）**：`xs=12px`；`sm/md=999px`（按钮、输入框、行、标签等胶囊化）；`lg=28px`；`xl=32px`；`panel=36px`。
6. **纯黑模式**（仅深色模式生效）：最底层表面改为纯黑，卡片、浮层与侧栏保持轻微提亮以便分层。
7. **恢复默认配色**：回到深紫并关闭纯黑模式。
8. **侧栏 Material 3 造型**（独立开关，默认开，同时控制上下两部分）：
   - **面板入口与“更多”菜单**：左侧入口（插件 / 插件市场 / … / 更多）与“更多”弹出菜单应用 M3 Expressive 造型——活动项 primaryContainer 胶囊行 + primary 指示器（带弹簧弹入）、悬停/按压状态层、按压时形状 morph 与轻微弹簧回弹。
   - **侧栏下半部分**：新建会话改为 filled tonal 胶囊；工作区行、会话列表行悬停/按压状态层与轻微缩放；活动会话行 container 底 + primary 文字；底部设置入口状态层。
   - **设置弹窗**：面板/遮罩外壳、左侧导航（与侧栏入口同款指示器胶囊，无横向滚动条）、关闭按钮、动作按钮、下拉、外观卡片、开关、步进器、文本输入框统一圆角与状态层；“外观”里的浅色 / 深色 / 跟随系统均可用，并与 M3 面板的外观模式同步。
   - **动效**：页面加载时侧栏下半部分入场一次；设置弹窗每次打开播放入场、关闭播放出场；左下角账号菜单与“更多”菜单打开/关闭带方向感知的入场/出场动画；全部 ≤0.5s，并遵守 `prefers-reduced-motion`。
   - 保持现有行高与密度；不替换图标；拖拽排序手柄、图钉、折叠行为保持原样。关闭开关（或停用主题）立即回到 DSH 原生侧栏样式。
9. 配色与侧栏开关在启用/停用、刷新页面后保留（`localStorage` 键 `dsh-material3-theme.v1`）；外观模式（浅色 / 深色 / 跟随系统）保存在 DSH 外观设置中。

## 实现说明与限制

- 通过 `ctx.theme.overrideTokens('dsh-material3-theme', …)` 叠加主题令牌层（约 180 个 `--dsw-alias-*` / `--dsw-specific-*` 令牌 + 圆角、阴影、过渡）；令牌层同时提供 light / dark 两套值，由 DSH 按当前外观取用。外观模式按钮通过 `theme.setTheme()` 切换 DSH 外观偏好；停用/卸载时移除令牌层。
- 色板由种子经 OKLCH 色调映射生成：深色用主色 tone 80、容器 tone 30、表面 tone 6/10/12/17/22；浅色用主色 tone 40、容器 tone 90、表面 tone 98/96/94/92/90；错误/成功/警告为固定语义色。不是完整的 HCT 实现，个别色与官方 Material Color Utilities 可能有轻微差异。
- 不替换图标、字体。侧栏造型以 `html[data-dsh-m3="1"][data-dsh-m3-sidebar="1"]` 下的 CSS 覆盖实现，选择器基于 `data-slot`、`data-row-key`、`data-shortcut-modal`、`aria-*` 等稳定锚点与 DOM 结构，不依赖 CSS Modules 哈希类名；覆盖范围包括面板入口与“更多”菜单、新建会话行、工作区/会话列表、底部设置入口、设置弹窗，以及账号菜单/“更多”菜单/设置弹窗的入场与出场动画。第三方面板只跟随令牌配色。
- 大块内容区圆角修正：技能市场（SkillPie）把 `--dsw-radius-sm/md` 用于大容器（`.dsh-skillpie-doc` 的 SKILL.md 文本区、`.dsh-skillpie-textarea`、`.dsh-skillpie-tier`、`.dsh-skillpie-strip`、`.dsh-skillpie-buy-card`），999px 胶囊会让它们变成椭圆并影响可读性；主题在 `html[data-dsh-m3="1"]` 下把这些容器的圆角固定为 16px。
- 对话内 Markdown 图片：`[data-text-interaction-source] img` 与 `[data-text-interaction-source] button:has(> img)` 原本用 `--dsw-radius-md/sm`（999px），缩略图会被裁成椭圆；主题下同样固定为 16px（头像等其它图片不受影响）。
- 侧栏造型的按压态排除了 `html.dsh-spo-dragging`（侧栏排序插件的拖拽进行中），避免按住拖动手柄时触发行的按压缩放。
- 侧栏下半部分、设置弹窗与菜单动画通过 CSS 覆盖 + 少量 `MutationObserver`（为立即卸载的菜单/弹窗生成“残影”副本播放出场动画）实现，依赖 DSH 当前版本的 DOM 锚点（如 `[data-shortcut-modal="settings"]`、`body > [role="menu"]`、`[data-slot="sidebar.panellist.actions"]`）与 `data-*`/`aria-*` 属性；DSH 升级若改动结构可能失效。
- 主题令牌层是同源单层（`source = 'dsh-material3-theme'`）；重复加载/热重载时启动与卸载都会清理旧层，避免残留。
- 如果以后 DSH 调整令牌名，未匹配的新令牌会回退到 DSH 默认值，可能局部观感不一致，需要回归适配。
