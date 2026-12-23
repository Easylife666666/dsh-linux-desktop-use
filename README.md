# Linux 桌面操作

> [!Note]
> DSH Computer Use for Linux  Wayland, X11 and TTY

[English](README.en.md)

一个用于操作 **Linux 桌面和 TTY 控制台** 的 DSH 插件。它通过
[`drmtap-screenshot`](https://github.com/Easylife666666/drmtap-screenshot)
抓取 DRM/KMS 帧缓冲，通过 `ydotool` 注入键盘和鼠标输入，X11 的滚轮由
`xdotool` 注入；因此同一套工具可以在 Wayland、X11 和文本控制台上工作，
截图不依赖显示服务器。

**覆盖 Linux 全场景：同一套插件同时支持 Wayland/X11 图形桌面和 TTY 控制台。**
备注：若要实现这种全场景操作，需要让 DSH 本身在 TTY 环境下运行。

- 10 个 `linux_*` 工具：截图、坐标预览、指针、拖拽、键盘和滚轮输入
- 通过前台 VT 和 systemd-logind 检测当前活动会话
- 可选的指针加速控制：X11 用 `xinput`，Wayland 用 KDE KWin D-Bus
- 抓屏不需要 PipeWire、桌面授权弹窗或 Wayland 合成器

## 前置条件

> 如果你觉得这些操作比较困难，可以让你的 Agent 帮你实现。

安装 `drmtap-screenshot`、`ydotool`（含 `ydotoold`）和 `ffmpeg`；X11 下滚动
还需要 `xdotool`，如需控制 X11 指针加速再安装 `xinput`。完整安装步骤见
[详细指南](doc/guide.zh.md#前置条件)。

然后在 DSH 中把本目录添加为 bundle：**插件** → **添加插件**。

## GNOME 用户注意

GNOME 默认开启左上角的**热区**（Hot Corner）和**鼠标加速**（Mouse
Acceleration）。本插件通过“先把指针推到左上角，再相对移动”来定位坐标；
这两项保持开启时，指针操作可能弹出**活动概览**（Activities Overview），或
落到错误的位置。使用前请关闭：

- **设置 → 多任务 → 热区**（Settings → Multitasking → Hot Corner）→ 关闭
- **设置 → 鼠标和触摸板 → 鼠标加速**（Settings → Mouse & Touchpad → Mouse Acceleration）→ 关闭

这两项是 GNOME 的全局设置，修改会影响所有鼠标，而不是只影响本插件的
虚拟鼠标。指针加速控制目前仅支持 X11 的 `xinput` 和 KDE KWin，GNOME 下
需要手动关闭。

## VMware 用户注意

在 VMware 虚拟机中，请关闭 **3D 加速**（Accelerate 3D graphics）。开启 3D
加速时，DRM/KMS 抓屏可能得到全黑帧，导致截图和依赖画面的功能不可用。
修改该设置后需要重新启动虚拟机。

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
| `linux_scroll` | 在当前位置上下滚动（X11 用 `xdotool`，Wayland/TTY 用 `ydotool`） |
| `linux_pointer_acceleration` | 仅在用户明确同意后，切换 ydotoold 虚拟鼠标的 flat/adaptive 档（Wayland 下 KDE KWin 走 D-Bus，X11 走 xinput） |

## 兼容性

测试环境：

- 系统：Debian 13.6（trixie），Linux 6.12.101+deb13-amd64，x86_64
- 虚拟化：VMware（VMware SVGA II）
- 桌面会话：GNOME 48.7（Wayland）、KDE Plasma 6.3.6（Wayland）、XFCE 4.20.2（X11）、Openbox 3.6.1（X11）、TTY
- 登录管理与系统服务：LightDM 1.32.0、systemd 257.13
- 显示：单屏 2230×1286
- 运行环境：DSH 0.3.0-rc.3、Node.js v26.5.0，DSH 运行在 tty2

理论上本插件支持任意 Linux 发行版，但不同发行版的桌面环境、
systemd-logind 或相关工具行为可能略有差异，需要按实际情况调整。

仅在上述 DSH 版本上做了测试；其他 DSH 版本尚未测试。详见
[详细指南](doc/guide.zh.md#兼容性)。

## 文档

- [中文详细指南](doc/guide.zh.md)：完整的前置条件、会话检测、指针加速、限制和许可证说明
- [English guide](doc/guide.md)
- [English README](README.en.md)

本项目是 `dsh-wayland-desktop-use` 的通用 Linux 后续版本，工具前缀由
`wayland_*` 改为 `linux_*`。使用 [MIT](LICENSE) 许可证。
