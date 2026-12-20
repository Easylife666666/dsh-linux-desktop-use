# Linux Desktop Use

[中文](README.zh.md)

A DSH plugin for **Linux** desktop and TTY automation. It provides a
`linux_*` tool family and a bundled `linux-desktop-use` skill:

- screenshots through the companion
  [`drmtap-screenshot`](https://github.com/Easylife666666/drmtap-screenshot)
  command, which captures the DRM/KMS framebuffer
- PNG conversion, crops, and preview crosshairs through FFmpeg
- keyboard and mouse input through ydotool, which injects events at the
  uinput level
- a read-only preview tool that never moves the pointer or clicks
- explicit, consent-based switching of the pointer acceleration profile for
  the ydotoold virtual mouse (KDE KWin D-Bus on Wayland, xinput on X11)

The plugin is not tied to a display-server protocol. Because capture happens
at the DRM/KMS level and input is injected through uinput, the same tools work
on Wayland (including KDE Plasma and other compositors), X11, and TTY
consoles. It does not need `WAYLAND_DISPLAY`, a Wayland compositor, or
`xdotool`.

This project is the general-Linux successor to
`dsh-wayland-desktop-use`; its tools were renamed from `wayland_*` to
`linux_*`.

## Compatibility

The same package is intended to load on both:

- DSH `0.2.1-rc.2`
- DSH `0.3.0-rc.3`

It uses only the common plugin APIs (`ctx.tools`, `ctx.attachments`,
`ctx.computerUse`, and `ctx.skills`). `@deepseek-ai/dsh-computer-use` is
provided by the DSH installation and is mounted by this bundle without a
pinned plugin dependency.

Only one computer-use provider can be enabled in a deployment at a time.
Therefore, do not enable this plugin together with
[dsh-x11-desktop-use](https://github.com/Easylife666666/dsh-x11-desktop-use)
or the older `dsh-wayland-desktop-use`. Use the plugin switch in the DSH
profile to choose exactly one provider.

## Prerequisites

### 1. Install the screenshot CLI first

Install the companion
[`drmtap-screenshot`](https://github.com/Easylife666666/drmtap-screenshot) CLI
before enabling this plugin, and make sure the command is on `PATH`.

That project's README contains the system setup for:

- libdrmtap, including its helper and helper group/capability setup
- building and installing `drmtap-screenshot`
- FFmpeg, which is used for PNG conversion and preview composition

The plugin intentionally does not hardcode `/usr/bin` or any other install
prefix. It finds `drmtap-screenshot`, `ydotool`, `ffmpeg`, and (on X11)
`xinput` through `PATH`.

### 2. Install ydotool and its daemon

The plugin calls the `ydotool` client. The `ydotoold` user service must already
be running and the current user must be allowed to access the daemon socket.

On a typical Debian/KDE setup:

```bash
# once, as root: let the input group use /dev/uinput
cat >/etc/udev/rules.d/60-uinput.rules <<'EOF'
KERNEL=="uinput", GROUP="input", MODE="0660", OPTIONS+="static_node=uinput"
EOF
udevadm control --reload-rules
udevadm trigger --action=change /sys/class/misc/uinput
udevadm settle
usermod -aG input "$USER"
```

Then **log out and log back in** so the user manager gets the new group, and
start the user service:

```bash
systemctl --user enable --now ydotoold.service
systemctl --user is-active ydotoold.service
```

The socket default is `$XDG_RUNTIME_DIR/.ydotool_socket`. If ydotool was
installed from source without the user unit, start `ydotoold` through your
normal user-session supervisor instead.

The CLI and ffmpeg are also required by this plugin. The CLI itself does not
need FFmpeg, but the plugin uses FFmpeg for PNG output and previews.

### 3. Install xinput for X11 pointer acceleration (optional)

On X11, `linux_pointer_acceleration` uses the `xinput` command to set the
libinput acceleration profile of the ydotoold virtual pointer instead of
changing the global pointer acceleration. The plugin resolves the active X11
session's `DISPLAY` and Xauthority automatically when systemd-logind is
available, so DSH may run on another TTY; the active X11 session must belong to
the same user. Install `xinput`:

```bash
sudo apt install xinput
```

Without `xinput`, capture, preview, keyboard input, and clicks still work, but
the pointer acceleration tool reports `unsupported` on X11 and coordinate
positioning may be affected by the X11 acceleration profile.

### 4. systemd-logind for active-session detection (recommended)

The plugin reads the foreground VT from `/sys/class/tty/tty0/active` and uses
`loginctl` to find the graphical session on that VT. This lets the reported
session type, display variables, and pointer-acceleration backend follow the
active desktop even when DSH was started on another TTY. If `loginctl` or
systemd-logind is unavailable, detection falls back to the environment of the
DSH process.

### 5. Install this bundle

Open **Plugins** > **Add plugin** in the DSH Web UI and add this bundle:

- for a local checkout, select this directory;
- for a published copy, use the repository's package specifier.

After installation, its plugin switch must have this provider enabled and any
other desktop-use provider (for example `dsh-x11-desktop-use` or
`dsh-wayland-desktop-use`) disabled.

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
| `linux_scroll` | Scroll up or down at the current pointer |
| `linux_pointer_acceleration` | Switch the ydotoold virtual mouse between flat and adaptive profiles (KWin D-Bus on Wayland, xinput on X11), only after explicit user consent |

## Session behavior

- The plugin determines the active session from the foreground VT and
  systemd-logind, then falls back to the DSH process environment. This means
  DSH can run on tty2 while the plugin controls XFCE or KDE on another VT.
- **Wayland**: capture uses DRM/KMS directly, so no PipeWire or desktop portal
  permission prompt is needed. Wayland compositors other than KDE KWin report
  the pointer acceleration setting as `unsupported`; preview and input still
  work.
- **X11**: capture and input are independent of the X server. If `xinput` is
  installed and the virtual device is managed by libinput,
  `linux_pointer_acceleration` can switch its acceleration profile to flat.
  The plugin passes the active X11 session's `DISPLAY` and Xauthority to
  `xinput`, so the DSH process does not need its own X11 environment.
  Otherwise X11 acceleration and scaling can still affect relative
  positioning; verify coordinates with `linux_preview` when needed.
- **TTY**: keyboard input and screenshots work on the DRM console. Mouse
  operations depend on whether the console has a pointer device and may have
  no effect. Re-capture after switching VT or changing resolution.
- Only one computer-use provider can be active. Do not mix `linux_*` tools with
  `x11_*` tools in the same deployment.

## Pointer acceleration and consent

Accurate absolute positioning is implemented with relative movement:
first clamp to the top-left edge, then move by the target offset. For that to
be 1:1, the ydotoold virtual mouse needs the `flat` acceleration profile.

`linux_environment` reports the current state:

```json
{
  "state": "adaptive",
  "device": "ydotoold virtual device",
  "canChange": true,
  "error": ""
}
```

If the state is `adaptive`, the plugin does **not** silently change it. The
skill instructs the agent to explain the change and ask the user first. Only
after the user explicitly agrees may the agent call:

```text
linux_pointer_acceleration({ "profile": "flat" })
```

This changes only the synthetic ydotool input device, not physical mice. If
the user declines, the setting is left unchanged and the agent should warn
that relative positioning may be less precise.

The plugin selects the acceleration backend by session:

- **KDE KWin (Wayland)**: uses the KWin D-Bus input-device interface
  (`pointerAccelerationProfileFlat` / `pointerAccelerationProfileAdaptive`).
  KWin persists the setting in KDE settings.
- **X11**: uses `xinput list` to find the `ydotoold virtual device` slave
  pointer (not the keyboard subdevice), then reads and sets
  `libinput Accel Profile Enabled`. The value order is adaptive, flat,
  optionally custom; the plugin preserves the device's value count. This
  setting is runtime-only and may reset when Xorg restarts or the virtual
  device is re-created. The active X11 session must belong to the current
  user and expose a usable Xauthority file; the plugin discovers the session's
  `DISPLAY` and passes it only to the `xinput` subprocess.
- **Other sessions**: Wayland compositors without the KWin D-Bus interface,
  X11 sessions owned by another user, X11 sessions without `xinput` or without
  the libinput properties, active TTY sessions, and greeter sessions report
  `unsupported`; preview and input may still work, but no automatic
  acceleration change is available there.

## Limits

- Only the first active display is captured. Multi-monitor selection and
  HiDPI/scale conversion are not implemented in this version.
- `linux_environment` reports the captured display size. The skill assumes a
  single screen at 1:1 scale; do not reuse coordinates across layouts.
- Absolute pointer positioning uses ydotool's relative movement after an edge
  reset. `ydotool mousemove --absolute` is not used.
- Text input and keyboard behavior depend on the active keyboard layout.
  Non-ASCII text is not guaranteed.
- On a TTY without a pointer device, mouse tools may have no visible effect.
- On X11, the libinput acceleration profile set through `xinput` is not
  persistent; switching to flat again may be necessary after the X session or
  the virtual device is re-created.
- Without systemd-logind/`loginctl`, active-session detection falls back to
  the DSH process environment and can misidentify the desktop when DSH runs on
  a different TTY.
- X11 pointer-acceleration control requires the active X11 session to belong
  to the current user and to have an accessible Xauthority file.
- On a VMware/vmwgfx guest, an enabled 3D acceleration path can make DRM
  capture return a black frame. Configure libdrmtap/VMware as described by the
  CLI project before using this plugin.

## Dependencies and licenses

This plugin is MIT-licensed. It invokes separately installed programs and does
not bundle their source code:

- `drmtap-screenshot` and libdrmtap: MIT
- ydotool: AGPL-3.0
- `xinput` (optional, X11): MIT
- systemd `loginctl` (optional, session detection): LGPL-2.1-or-later
- FFmpeg: LGPL-2.1-or-later or GPL depending on the build

Check the exact licenses and source-availability obligations before
redistributing binaries or combining components.
