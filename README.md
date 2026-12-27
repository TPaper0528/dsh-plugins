# DSH 本地插件合集

为 **DeepSeek Harness（DSH）** 写的三个本地扩展插件。非官方项目，与 DeepSeek 无关。

> 适配版本：**DSH 0.2.2-rc.5**（Windows 实测）。插件依赖 DSH 的客户端槽位、DOM 结构与主题令牌；DSH 升级后可能需要适配，升级后请先备份配置再试。

## 包含的插件

| 目录 | 包名 | 作用 |
| --- | --- | --- |
| [dsh-session-recycle-bin](dsh-session-recycle-bin/) | `dsh-session-recycle-bin` | 侧边栏“回收站”：集中管理已归档会话，保留期 7/14/30 天，到期或手动删除时打包移入 Windows 回收站（可还原） |
| [dsh-sidebar-panel-order](dsh-sidebar-panel-order/) | `dsh-sidebar-panel-order` | 侧栏面板入口拖动排序：悬停出现“三条杠”手柄，按住上下拖动；带整行幽灵跟随与 FLIP 让位动效，顺序保存在本机 |
| [dsh-material3-theme](dsh-material3-theme/) | `dsh-material3-theme` | Material 3 深色主题 + 侧栏 M3 Expressive 造型：六预设种子色、自定义 hex/系统选色器、纯黑模式、侧栏入口/会话列表/设置弹窗样式与弹层动画 |

三个插件互相独立，可以只装其中一个；`dsh-material3-theme` 与 `dsh-sidebar-panel-order` 同时启用时，侧栏按压缩放会自动避让拖拽状态，可以一起用。

## 安装

DSH 的插件安装入口是“本地目录”：

1. 下载本仓库（`Code → Download ZIP` 后解压，或 `git clone https://github.com/TPaper0528/dsh-plugins.git`）。
2. 打开 DSH 左侧的 **插件 → 添加插件**。
3. 输入**要安装的那个插件子目录**的绝对路径（替换成您自己的实际解压位置），例如：
   - `C:\path\to\dsh-plugins\dsh-session-recycle-bin`
   - `C:\path\to\dsh-plugins\dsh-sidebar-panel-order`
   - `C:\path\to\dsh-plugins\dsh-material3-theme`
4. 点击“安装”，等待显示“已安装”，再点“立即启用”。

升级：`git pull` 后在插件页把对应插件关闭再开启（或直接重新添加），客户端代码改动可按 `Ctrl+R` 重新载入页面。

## 已知限制

- 仅在 **DSH 0.2.2-rc.5**、Windows 上实测；其他版本/系统未验证。
- 回收站插件的“移入回收站”使用 Windows 系统回收站（PowerShell），其他系统不适用。
- 侧栏排序、主题插件的 CSS 依赖当前 DSH 的 DOM 锚点与令牌名，DSH 升级后若界面结构变化可能失效。
- 主题插件只针对**深色主题**；浅色模式保持 DSH 原生（启用 M3 时设置里的“浅色”选项会被隐藏）。
- 第三方插件面板（插件市场等）只跟随配色令牌，不做组件级造型覆盖。

## 数据与安全

- 插件不联网、不收集数据、不包含任何密钥或个人路径。
- 回收站状态写在 `<DSH_HOME>/session-recycle-bin/state.json`；删除前会弹出确认窗口，并把会话/独占附件/工作树打包成带 `manifest.json` 的目录再移入系统回收站。
- 排序与主题设置保存在 DSH 页面本地存储（`dsh-sidebar-panel-order.v1`、`dsh-material3-theme.v1`）。

## 许可证

[MIT](LICENSE)。欢迎提 Issue / PR。
