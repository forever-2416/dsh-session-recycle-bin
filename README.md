# 会话回收站 · Session Recycle Bin

为 DeepSeek Harness 提供一个真正的「后悔药」：删掉的会话先进入设置里的回收站，想恢复就恢复，不想留了再彻底删除；**30 天没动过的记录会自动清理**。

A 30-day recycle bin for DeepSeek Harness sessions. Delete from the session's three-dot menu, restore later in Settings, or permanently remove an entry after a confirmation.

## 安装

```sh
dsh plugin add github:forever-2416/dsh-session-recycle-bin
```

也可以在 DSH 的插件管理器中通过仓库地址 `github:forever-2416/dsh-session-recycle-bin` 安装。本包是纯 JavaScript 的 DSH bundle，没有原生依赖、安装脚本或构建步骤。

安装后在插件管理器中启用即可；若页面没有自动刷新，请刷新页面或重启 DSH。当前发布版本针对 **DeepSeek Harness 0.3.0-rc.4** 开发并在 Windows 桌面端验证。

## 使用

### 删除会话

1. 在左侧会话列表把鼠标移到会话上，点击右侧的「⋯」（三个点）。
2. 原生菜单的最底部会多出一项红色垃圾桶图标 + 红色「删除会话」。
3. 点击后，会话立即从列表隐藏并进入「设置 → 回收站」。正在运行的目标会话会先被停止。
4. 即使侧栏的「视图选项 → 筛选会话」设为「全部对话（显示已归档）」或「仅显示已归档」，回收站中的会话也不会出现在侧栏；恢复后会重新显示。

其它会话菜单项保持 DeepSeek Harness 原生样式与行为。

### 恢复或彻底删除

打开 **设置 → 回收站**：

- 每条记录显示会话标题、删除日期和剩余保留天数。
- **恢复**：把会话放回原来的位置，并恢复删除前的置顶状态。
- **彻底删除**：二次确认后永久移除，无法撤销。
- 恢复或彻底删除后，插件会同步 Harness 的官方工作区模型和会话列表。彻底删除会从当前窗口的会话列表里移除该条目，不会在「未分组」里留下删不掉的“幽灵会话”；即使侧栏开着「显示已归档」也一样。等待官方列表刷新期间，插件会继续保持该行隐藏，直到同步完成并渲染下一帧，因此不会在侧栏里闪回；同步失败时也会保持隐藏，并在后续刷新时重试。

### 自动清理

以删除时间起算，超过 **30 天**未恢复的会话会在 DSH 启动时或之后每小时的清理中自动彻底删除。设置页底部会提示：

> 回收站中的会话三十天内未操作，将自动彻底删除。

## 彻底删除会清理什么

确认彻底删除后，插件先停止目标会话的运行时，再清理：

- 会话日志目录；
- 工作区对它的引用，以及归档、置顶记录；
- 回收站条目和会话投影缓存。

其它会话不受影响。如果中途某一步失败，记录会保留在回收站里，可以直接重试。

## 数据与权限

- 回收站索引：`$DSH_HOME/storages/session-recycle-bin.json`（未设置 `DSH_HOME` 时为 `~/.dsh`）。
- 插件在 Harness 进程内运行，宿主端只使用 Harness 提供的 `workspaceRegistry`、`agents`、`sessionPersistence`、`sessionProjectionCache` 和 `webServer` 服务读取/操作本机会话；界面端只调用官方 `workspaces` 与 `sessions` 客户端模型来同步归档状态和会话列表。
- 界面通过同源 `POST /_dsh-session-recycle-bin/api` 调用插件，沿用 Harness 自身的路由鉴权，默认拒绝匿名请求。
- 接口只接受 `list`、`trash`、`restore`、`purge` 四种 JSON 操作，并校验会话 ID。
- 插件本身不发起外部网络请求，不收集或上传遥测。
- 和所有 DSH 插件一样，启用后代码以当前用户权限在 Harness 进程内运行；请只安装你信任的来源。

## 从源码验证

要求 Node.js 22 或更高版本，无第三方依赖：

```sh
npm test
npm pack --dry-run
```

测试覆盖：30 天清理策略与定时器、归档/恢复/置顶状态的保存、只卸载目标任务、投影缓存异步回写竞态、永久删除的磁盘清理、失败重试、索引损坏保护、显示已归档视图下的回收站隐藏/恢复显示、恢复与彻底删除后直到同步完成才解除侧栏隐藏（含刷新失败重试）、侧栏归档/会话列表同步及 HTTP 接口。

## 许可证

[MIT](LICENSE)
