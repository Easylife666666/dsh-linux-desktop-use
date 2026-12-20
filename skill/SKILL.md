---
name: linux-desktop-use
description: 在 Linux 桌面或 TTY（Wayland、X11、控制台）用 drmtap-screenshot 抓取 DRM 画面、用 FFmpeg 做预览、用 ydotool 注入输入（X11 滚轮使用 xdotool），完成任意 GUI 或终端操作。优先使用 linux_* 工具；不依赖 Wayland，也不需要 x11_* 工具。
whenToUse: 需要观察或操作 Linux 图形桌面（Wayland、X11）或 TTY 控制台（截图、预览、点击、拖拽、输入、快捷键、滚轮）时加载。
---

# Linux Desktop Use（插件工具）

Linux 桌面操作闭环：**检查环境 → 截图 → 判断 → 预览确认 → 操作 → 再截图验证**。不绑定具体应用，以当前屏幕内容为准。

这个插件主要通过 `drmtap-screenshot` 在 DRM/KMS 层抓取画面，通过 `ydotool`
的 uinput 设备注入输入；X11 下的滚轮由插件内部调用 `xdotool` 注入，因此
Wayland、X11 和 TTY 控制台都可以工作。不要使用 `x11_*` 工具，也不要绕过
本插件直接用 `xdotool` 替代其他操作。

## 第一步：检查环境

先调用 `linux_environment`。

它检查：通过前台 VT 和 systemd-logind 解析出的当前活动会话类型（Wayland/X11/TTY）与显示变量（即使 DSH 运行在另一个 tty）、`drmtap-screenshot`、`ydotool`、`ydotoold` socket、`ffmpeg`、当前用户组、实际截图，以及 ydotool 虚拟鼠标的指针加速设置（KDE KWin 走 D-Bus，X11 走 xinput）。

判定规则：

- `ok: false`：停止操作，把 `error` 中缺少的组件和路径原样告诉用户。不要擅自安装软件或修改系统。
- `pointerAcceleration.state` 为 `adaptive` 且 `canChange: true`：
  1. 先向用户说明：为了提高相对定位精度，需要把 `ydotoold virtual device` 的指针加速切换为 `flat` profile；这只影响合成输入设备，不影响物理鼠标。KDE KWin 会保存该设置；X11（xinput）的设置只在当前 X 会话内生效，重启 Xorg 或重建虚拟设备后可能恢复。
  2. **明确征得用户同意后**，才可调用 `linux_pointer_acceleration`，参数 `profile: "flat"`。
  3. 用户拒绝或没有明确同意时，不要调用该工具，保持原设置，并告知用户定位可能不精确。
- `pointerAcceleration.state` 为 `unsupported` 或 `unknown`：说明当前会话（例如没有 KWin D-Bus 的其他 Wayland 合成器、没有安装 `xinput` 或设备不提供 libinput 属性的 X11、属于其他用户的图形会话、TTY、登录界面）无法检测或切换该设置；可以继续截图和输入，但定位精度可能有限，不要声称已经关闭了加速。
- `ok: true` 但加速不是 flat：截图和预览仍可使用；输入前按上面的同意流程处理。

不要为了“省事”自动切换用户设置。`linux_pointer_acceleration` 只能在用户明确同意后调用。

在 X11 会话中使用 `linux_scroll` 需要系统安装 `xdotool`；缺少时该工具会
报错，不要改用其他工具绕过。

## 工具

- `linux_environment`：环境、会话类型与屏幕尺寸检查。
- `linux_screenshot`：抓取全屏或指定 `region`，返回图片和坐标映射。
- `linux_preview`：给定猜测的屏幕坐标，返回该点周围带红色十字准星的局部图；不移动指针、不点击。
- `linux_move`：移动指针到屏幕坐标。
- `linux_click`：移动并点击；`button` 为 1 左 / 2 中 / 3 右（默认 1），`clicks` 默认 1。
- `linux_drag`：从起点按下、分步移动到终点、松开；`button` 同上，`steps` 默认 10。
- `linux_type`：输入文本；纯 ASCII 最稳，其他字符可能依赖键盘布局。
- `linux_key`：按键或组合键，如 `ctrl+l`、`Return`、`Escape`、`Tab`、`ctrl+shift+s`、`Page_Up`。
- `linux_scroll`：在当前位置上下滚动滚轮（X11 由插件调用 `xdotool`，Wayland/TTY 用 `ydotool`）。
- `linux_pointer_acceleration`：在用户明确同意后切换 ydotool 虚拟设备的 flat/adaptive 加速档（KDE KWin 走 D-Bus，X11 走 xinput）。

## 操作循环

1. 调用 `linux_screenshot`。目标较小时带 `region`。
2. 读出目标的屏幕像素坐标，确认当前焦点和窗口。
3. 对坐标不确定时，用 `linux_preview` 检查红色准星是否落在目标上；不对就调整坐标再预览。
4. 用 `linux_move`、`linux_click`、`linux_drag`、`linux_type`、`linux_key` 或 `linux_scroll` 操作。
5. 再截图验证；不符合预期就修正，不要连续盲操作。

## 定位与拖拽建议

- 坐标使用屏幕像素。`linux_environment` 和截图结果会给出屏幕尺寸和图像到屏幕的映射。
- `linux_preview` 是无副作用的，不要用 `linux_move` 去试探坐标，以免触发悬停菜单或改变焦点。
- 对小于约 100px 的目标，先截取 `region` 或用 `linux_preview` 放大确认，再从图中读坐标。
- 拖拽时使用 `linux_drag`，不要把多个 `linux_click` 拼成拖拽。拖拽工具会在失败或取消时尝试释放按键；若它返回错误仍应截图检查是否残留按住状态。
- `linux_move` 和 `linux_click` 每次都会先做边缘重置再相对定位，不依赖当前指针位置；不要在拖拽中间调用它们。

## 不同会话的注意事项

- **Wayland**：`drmtap-screenshot` 直接抓 DRM 画面，不需要 PipeWire 或桌面授权弹窗。只有 KDE KWin 能通过 D-Bus 切换 ydotool 虚拟设备的加速档。
- **X11**：截图、键盘和 ydotool 指针操作不依赖 X server；`linux_scroll` 由插件内部调用 `xdotool`，需要系统安装 `xdotool`，并且当前用户能够连接活动 X11 会话。插件会通过 logind 找到活动的 X11 会话，并把该会话的 `DISPLAY` 和 Xauthority 传给 `xdotool` 和 `xinput`；活动 X11 会话必须属于当前用户。如果本机安装了 `xinput` 且设备由 libinput 管理，可用 `linux_pointer_acceleration` 把虚拟设备切到 flat。没有 `xdotool` 时滚轮会报错；没有 `xinput` 或属性不可用时，坐标不准先用 `linux_preview` 确认。
- **TTY**：没有图形窗口时，`linux_type`/`linux_key` 可用于终端输入，`linux_screenshot` 可抓取当前 DRM 显示；鼠标移动/点击/拖拽取决于该系统是否有指针设备，可能无效果。切换 VT 或改变分辨率后必须重新截图。
- 一个部署中只启用一个 computer-use provider。使用本插件时不要再同时启用 `dsh-x11-desktop-use` 或旧的 `dsh-wayland-desktop-use`。

## 限制

- 当前截图只取第一个活动显示；多显示器选择和 HiDPI 缩放尚未完整处理。不要把这个工具用于未验证的多屏/缩放坐标推断。
- 指针定位依赖相对移动。用户拒绝把 ydotool 虚拟设备切到 flat 时，或会话使用其他加速机制时，坐标可能偏离目标。
- X11 的 libinput 加速档是运行时设置，不会持久化；X 会话重启或虚拟设备重建后需要重新切换。
- X11 的 `linux_scroll` 依赖 `xdotool` 和当前用户可连接的 X11 会话；缺少 `xdotool` 时滚轮会报错。
- 如果 systemd-logind 或 `loginctl` 不可用，活动会话检测会回退到 DSH 进程环境；DSH 运行在另一个 TTY 时可能误判当前桌面。
- 键盘输入受键盘布局限制；优先用 `linux_type` 输入文本，快捷键用 `linux_key` 的常见名称。
- 如果截图全黑、缺少命令（包括 X11 的 `xdotool`）、helper 权限错误或 ydotool 无法连接，先停止并报告具体错误；不要在错误环境里反复点击。

## 安全与验证

- 截图会过期：布局或焦点变化后必须重新截图取坐标，不能沿用旧截图的坐标。
- 一次判断 → 一次操作 → 一次验证；复杂任务拆成小步。
- 不可逆或有破坏性的操作（删除、覆盖、提权、安装软件、发送消息、关闭含未保存内容的窗口）先说明并征得用户确认。
- 不假设具体应用：始终以当前截图中的界面为准。
