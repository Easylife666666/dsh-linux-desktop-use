# Linux Desktop Use

[中文](README.md)

A DSH plugin for operating **Linux desktops and TTY consoles**. It captures the
DRM/KMS framebuffer through
[`drmtap-screenshot`](https://github.com/Easylife666666/drmtap-screenshot) and
injects keyboard and mouse input through `ydotool` (X11 scrolling uses
`xdotool`), so the same tools work on Wayland, X11, and text consoles; capture
does not depend on a display server.

**Covers every Linux scenario: one plugin works on both Wayland/X11 graphical
desktops and TTY consoles.** Note: to use this full-scenario mode, DSH itself
must be running in a TTY environment.

- 10 `linux_*` tools for screenshots, coordinate preview, pointer, drag,
  keyboard, and scroll input
- active-session detection through the foreground VT and systemd-logind
- optional pointer-acceleration control through `xinput` (X11) or KDE KWin
  D-Bus (Wayland)
- no PipeWire, desktop portal, or Wayland compositor required for capture

## Prerequisites

> If you find these operations difficult, you can ask your agent to implement
> them for you.

Install `drmtap-screenshot`, `ydotool` (with `ydotoold`), and `ffmpeg`. On X11,
scrolling also requires `xdotool`; for X11 pointer-acceleration control, install
`xinput` as well. See the [guide](doc/guide.md#prerequisites) for full setup
instructions.

Then add this directory as a bundle in DSH: **Plugins** > **Add plugin**.

## GNOME users: turn off these two settings

GNOME enables the top-left **Hot Corner** and **Mouse Acceleration** by
default. This plugin positions the pointer by pushing it to the top-left corner
and then moving it relatively; with these settings enabled, pointer actions may
open the Activities overview or land at the wrong coordinates. Before using
pointer tools on GNOME, turn off:

- **Settings → Multitasking → Hot Corner**
- **Settings → Mouse & Touchpad → Mouse Acceleration**

These are global GNOME settings, so changing them also affects other mice, not
just the plugin's virtual mouse. Pointer-acceleration control currently supports
only X11 `xinput` and KDE KWin, so GNOME users need to turn this off manually.

## VMware users: disable 3D acceleration

In a VMware virtual machine, turn off **3D acceleration** (Accelerate 3D
graphics). With 3D acceleration enabled, DRM/KMS capture may produce black
frames, making screenshots and visual tools unusable. Power-cycle the VM after
changing this setting.

## Tools

| Tool | Purpose |
| --- | --- |
| `linux_environment` | Check the active session type, commands, groups, capture, daemon, screen size, and pointer acceleration |
| `linux_screenshot` | Capture the screen or a screen-pixel region and return a PNG attachment |
| `linux_preview` | Crop around a guessed point and draw a red crosshair; no pointer movement or click |
| `linux_move` | Move the pointer to a screen coordinate |
| `linux_click` | Click at a screen coordinate; button 1/2/3, optional repeat count |
| `linux_drag` | Press, move in steps, and release; guarantee a release attempt on failure |
| `linux_type` | Type text |
| `linux_key` | Send a key or combination such as `ctrl+l`, `Return`, or `ctrl+shift+s` |
| `linux_scroll` | Scroll up or down at the current pointer (X11 uses `xdotool`; Wayland/TTY uses `ydotool`) |
| `linux_pointer_acceleration` | Switch the ydotoold virtual mouse between flat and adaptive profiles (KWin D-Bus on Wayland, xinput on X11), only after explicit user consent |

## Compatibility

Test environment:

- OS: Debian 13.6 (trixie), Linux 6.12.101+deb13-amd64, x86_64
- Virtualization: VMware (VMware SVGA II)
- Desktop sessions: GNOME 48.7 (Wayland), KDE Plasma 6.3.6 (Wayland), XFCE
  4.20.2 (X11), Openbox 3.6.1 (X11), TTY
- Login manager and system services: LightDM 1.32.0, systemd 257.13
- Display: single screen, 2230×1286
- Runtime: DSH 0.3.0-rc.3, Node.js v26.5.0, DSH running on tty2

The plugin is theoretically distribution-agnostic, but desktop environments,
systemd-logind, or related tool behavior may differ slightly between
distributions and require adjustments.

Tested only with the DSH version above; other DSH versions have not been tested.
See the [guide](doc/guide.md#compatibility) for details.

## Documentation

- [English guide](doc/guide.md): full prerequisites, session detection, pointer acceleration, limits, and licenses
- [Chinese guide](doc/guide.zh.md)
- [Chinese README](README.md)

This project is the general-Linux successor to
`dsh-wayland-desktop-use`, with tools renamed from `wayland_*` to `linux_*`.
Licensed under [MIT](LICENSE).
