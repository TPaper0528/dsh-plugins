# 更新记录

## v1.1.0（2026-12-27）

适配 **DSH 0.4.0-rc.1**，并在 **Windows 10 / Windows 11** 虚拟机中验证（DSH 0.2.2-rc.5 兼容保留）。

### dsh-material3-theme

- 新增**外观模式**：浅色 / 深色 / 跟随系统（同步 DSH 外观设置，M3 面板与设置页保持一致）。
- 新增浅色 M3 色板：与深色共用种子色，按浅色 tone 映射生成主色 / 容器 / 表面 / 文字 / 状态色等全套令牌。
- 主题令牌层同时提供 light / dark 两套值，由 DSH 按当前外观自动取用；跟随系统时随系统深浅色自动切换。
- DSH 设置“外观”里的“浅色”选项不再被隐藏。
- 纯黑模式仅在深色模式下生效；面板文案与预览按当前浅色/深色显示。

### dsh-session-recycle-bin

- 适配 DSH 0.4.0 的多目录工作区：工作区实体不再有 `path`，改为通过 `workspaceRegistry.environments.mainDirectory(defaultEnvironmentId)` 解析主目录（旧版 `entity.path` 兼容保留）。
- 浅色 / 深色两套 M3 色板跟随 DSH 当前外观；已验证 0.4.0 下的列表、取消归档、删除并移入 Windows 回收站。

### dsh-sidebar-panel-order

- 无需改动逻辑即适配 DSH 0.4.0：已验证拖动手柄、拖动排序、顺序持久化（刷新后保留）。
- 补充浅色 / 深色说明：手柄、落点线、幽灵副本均使用 DSH 主题令牌自动适配。

### 其他

- 三个插件版本统一升至 `1.1.0`。
- 文档更新：兼容版本、外观模式说明、浅色/深色说明。

## v1.0.0（2026-12-27）

- 首次开源发布：`dsh-session-recycle-bin`、`dsh-sidebar-panel-order`、`dsh-material3-theme`（适配 DSH 0.2.2-rc.5）。
