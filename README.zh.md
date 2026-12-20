# Linux 桌面操作

[English](README.md)

一个用于 **Linux** 桌面和 TTY 自动化的 DSH 插件。它提供 `linux_*` 工具族和
内置的 `linux-desktop-use` 技能：

- 通过配套的
  [`drmtap-screenshot`](https://github.com/Easylife666666/drmtap-screenshot)
  命令截图，直接从 DRM/KMS 抓取帧缓冲
- 通过 FFmpeg 转 PNG、裁剪和合成预览十字准星
- 通过 ydotool 注入键盘和鼠标输入，在 uinput 层生效
- 无副作用的坐标预览工具，不移动指针、不点击
- 在用户明确同意后，切换 ydotoold 虚拟鼠标的指针加速档（Wayland 下 KDE KWin 走 D-Bus，X11 走 xinput）

本插件不绑定显示服务器协议。由于截图走 DRM/KMS、输入走 uinput，同一套工具
可以在 Wayland（包括 KDE Plasma 和其他合成器）、X11 以及 TTY 控制台上工作，
不需要 `WAYLAND_DISPLAY`、Wayland 合成器或 `xdotool`。

本项目是 `dsh-wayland-desktop-use` 的通用 Linux 后续版本，工具前缀由
`wayland_*` 改为 `linux_*`。

## 兼容性

同一个包计划同时支持：

- DSH `0.2.1-rc.2`
- DSH `0.3.0-rc.3`

实现只使用两个版本共有的插件 API：`ctx.tools`、`ctx.attachments`、
`ctx.computerUse` 和 `ctx.skills`。`@deepseek-ai/dsh-computer-use` 由
DSH 安装包提供，本 bundle 只插入它，不把它钉死为某个版本的插件依赖。

一个部署中同时只能启用一个 computer-use provider。因此不要同时启用本插件和
[dsh-x11-desktop-use](https://github.com/Easylife666666/dsh-x11-desktop-use)
或旧的 `dsh-wayland-desktop-use`。在当前 DSH profile 的插件开关里只启用一个
provider。

## 前置条件

### 1. 先安装截图 CLI

启用本插件前，先安装配套的
[`drmtap-screenshot`](https://github.com/Easylife666666/drmtap-screenshot)
命令行工具，并确保命令在 `PATH` 中。

该项目的 README 包含以下系统配置：

- 安装 libdrmtap，以及 helper 的用户组和 capability 配置
- 构建并安装 `drmtap-screenshot`
- 安装 FFmpeg（插件用它转 PNG 和合成预览）

本插件不硬编码 `/usr/bin` 或其他安装前缀，而是从 `PATH` 查找
`drmtap-screenshot`、`ydotool`、`ffmpeg` 和（X11 下的）`xinput`。

### 2. 安装 ydotool 和它的 daemon

插件调用 `ydotool` 客户端。`ydotoold` 用户服务必须已经运行，当前用户
必须能访问 daemon socket。

在典型的 Debian/KDE 环境中：

```bash
# 以 root 执行一次：让 input 组可以使用 /dev/uinput
cat >/etc/udev/rules.d/60-uinput.rules <<'EOF'
KERNEL=="uinput", GROUP="input", MODE="0660", OPTIONS+="static_node=uinput"
EOF
udevadm control --reload-rules
udevadm trigger --action=change /sys/class/misc/uinput
udevadm settle
usermod -aG input "$USER"
```

然后**完整注销并重新登录**，让用户管理器获得新的用户组，再启动用户
服务：

```bash
systemctl --user enable --now ydotoold.service
systemctl --user is-active ydotoold.service
```

默认 socket 是 `$XDG_RUNTIME_DIR/.ydotool_socket`。如果 ydotool 是从
源码安装且没有用户级 systemd 服务，请用你惯用的用户会话管理器启动
`ydotoold`。

插件还需要截图 CLI 和 FFmpeg。CLI 自身不依赖 FFmpeg，但插件用 FFmpeg
生成 PNG 和预览。

### 3. 安装 xinput（X11 指针加速控制，可选）

在 X11 下，`linux_pointer_acceleration` 使用 `xinput` 命令切换 ydotool 虚拟
指针设备的 libinput 加速档，而不是修改全局指针加速。systemd-logind 可用时，
插件会自动解析当前活动 X11 会话的 `DISPLAY` 和 Xauthority，所以即使 DSH
运行在另一个 TTY 也可以工作；活动 X11 会话必须属于当前用户。安装
`xinput`：

```bash
sudo apt install xinput
```

没有 `xinput` 时，截图、预览、键盘输入和点击仍然可用，但 X11 上的指针
加速工具会返回 `unsupported`，按坐标定位可能受 X11 加速设置影响。

### 4. systemd-logind（活动会话检测，推荐）

插件从 `/sys/class/tty/tty0/active` 读取当前前台 VT，并通过 `loginctl` 找到
该 VT 上的图形会话。这样即使 DSH 是从另一个 TTY 启动的，插件报告的会话类型、
显示变量和指针加速后端也会跟随当前活动桌面。如果 `loginctl` 或
systemd-logind 不可用，则回退到 DSH 进程的环境。

### 5. 安装本 bundle

在 DSH Web UI 里打开 **插件**（Plugins）→ **添加插件**（Add plugin），
加入这个 bundle：

- 本地 checkout：选择这个目录；
- 已发布的仓库：使用对应的仓库包标识符。

安装后，插件开关里应当启用本 provider，同时禁用其他桌面操作 provider
（例如 `dsh-x11-desktop-use` 或 `dsh-wayland-desktop-use`）。

## 工具

| 工具 | 用途 |
| --- | --- |
| `linux_environment` | 检查活动会话类型、命令、用户组、截图、daemon、屏幕尺寸和指针加速 |
| `linux_screenshot` | 抓取全屏或屏幕像素区域，返回 PNG 附件 |
| `linux_preview` | 裁剪猜测坐标附近区域并画红色准星；不移动指针、不点击 |
| `linux_move` | 移动指针到屏幕坐标 |
| `linux_click` | 在屏幕坐标点击；按钮 1/2/3，可指定次数 |
| `linux_drag` | 按下、分步移动、松开；失败时也会尝试松开 |
| `linux_type` | 输入文本 |
| `linux_key` | 发送按键或组合键，如 `ctrl+l`、`Return`、`ctrl+shift+s` |
| `linux_scroll` | 在当前位置上下滚动 |
| `linux_pointer_acceleration` | 仅在用户明确同意后，切换 ydotoold 虚拟鼠标的 flat/adaptive 档（Wayland 下 KDE KWin 走 D-Bus，X11 走 xinput） |

## 不同会话的行为

- 插件先通过当前前台 VT 和 systemd-logind 判断活动会话，失败时再回退到 DSH
  进程环境。因此 DSH 可以运行在 tty2，同时控制另一个 VT 上的 XFCE 或 KDE。
- **Wayland**：直接通过 DRM/KMS 抓取画面，不需要 PipeWire 或桌面授权弹窗。
  非 KDE KWin 的合成器会把指针加速报告为 `unsupported`；预览和输入仍可用。
- **X11**：截图和输入不依赖 X server。如果安装了 `xinput` 且虚拟设备由
  libinput 管理，可以用 `linux_pointer_acceleration` 将其加速档切换为 flat；
  插件会把当前 X11 会话的 `DISPLAY` 和 Xauthority 传给 `xinput` 子进程，
  不要求 DSH 进程本身带有 X11 环境。否则 X11 的指针加速和缩放仍可能影响
  相对定位，需要时先用 `linux_preview` 确认坐标。
- **TTY**：键盘输入和截图在 DRM 控制台上可用；鼠标操作取决于控制台是否有
  指针设备，可能没有效果。切换 VT 或改变分辨率后要重新截图。
- 同一部署只能启用一个 computer-use provider；不要混用 `linux_*` 和
  `x11_*` 工具。

## 指针加速与用户同意

精确的绝对定位通过相对移动实现：先把指针推到左上角，再移动目标偏移。
要让这个动作保持 1:1，ydotoold 虚拟鼠标需要使用 `flat` 加速档。

`linux_environment` 会报告当前状态：

```json
{
  "state": "adaptive",
  "device": "ydotoold virtual device",
  "canChange": true,
  "error": ""
}
```

如果状态是 `adaptive`，插件不会静默修改它。技能要求 agent 先解释这个
变化并询问用户；只有用户明确同意后，才可以调用：

```text
linux_pointer_acceleration({ "profile": "flat" })
```

这个操作只影响 ydotool 的合成输入设备，不影响物理鼠标。如果用户拒绝，
则保持原设置，并提示相对定位可能不够精确。

插件按会话选择加速控制后端：

- **KDE KWin（Wayland）**：使用 KWin 的 D-Bus 输入设备接口
  （`pointerAccelerationProfileFlat` / `pointerAccelerationProfileAdaptive`）。
  KWin 会把设置保存在 KDE 配置中。
- **X11**：先用 `xinput list` 找到 `ydotoold virtual device` 的 slave pointer
  （不能取键盘子设备），再读取和设置 `libinput Accel Profile Enabled`。值的
  顺序为 adaptive、flat（可选 custom），插件保持设备原有的值数量。该设置只在
  运行时生效，Xorg 重启或虚拟设备重建后可能恢复。活动 X11 会话必须属于当前
  用户，并且有可用的 Xauthority 文件。
- **其他会话**：没有 KWin D-Bus 的其他 Wayland 合成器、没有 `xinput` 或设备
  不提供 libinput 属性的 X11、属于其他用户的 X11 会话、TTY 和登录界面会话，
  会报告 `unsupported`；预览和输入可能仍然可用，但无法自动切换加速。

## 限制

- 当前只抓取第一个活动显示。多显示器选择和 HiDPI 缩放尚未实现。
- 环境检查返回的是所抓取显示的尺寸。技能按单屏、1:1 处理；
  不要跨布局复用坐标。
- 绝对指针定位使用 ydotool 的“边缘重置 + 相对移动”，不使用
  `ydotool mousemove --absolute`。
- 文本输入和键盘行为依赖当前键盘布局；非 ASCII 字符不保证可用。
- 没有指针设备的 TTY 上，鼠标工具可能没有可见效果。
- X11 上通过 `xinput` 设置的 libinput 加速档不会持久化；X 会话或虚拟设备
  重建后可能需要重新切换到 flat。
- 没有 systemd-logind 或 `loginctl` 时，活动会话检测会回退到 DSH 进程环境；
  当 DSH 运行在另一个 TTY 时可能误判当前桌面。
- X11 指针加速控制要求当前活动的 X11 会话属于当前用户，并且有可访问的
  Xauthority 文件。
- 在 VMware/vmwgfx 虚拟机中，启用 3D 加速可能导致 DRM 抓取得到全黑帧。
  使用前请按 CLI 项目说明处理。

## 依赖与许可证

本插件使用 MIT 许可证。它调用单独安装的程序，不内嵌其源码：

- `drmtap-screenshot` 和 libdrmtap：MIT
- ydotool：AGPL-3.0
- `xinput`（可选，X11）：MIT
- systemd `loginctl`（可选，会话检测）：LGPL-2.1-or-later
- FFmpeg：根据构建可能是 LGPL-2.1-or-later 或 GPL

分发二进制或组合组件前，请核对具体许可证和源码提供义务。
