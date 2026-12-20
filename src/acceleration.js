import { findExecutable, runFile } from './process.js'

const KWINT = 'org.kde.KWin'
const INPUT_DEVICE_INTERFACE = 'org.kde.KWin.InputDevice'
const YDOTOOL_DEVICE_NAME = 'ydotoold virtual device'
const DEVICE_PATH_PATTERN = /\/org\/kde\/KWin\/InputDevice\/[A-Za-z0-9_]+/g
const ACCEL_PROFILE_ENABLED = 'libinput Accel Profile Enabled'
const ACCEL_PROFILES_AVAILABLE = 'libinput Accel Profiles Available'
const XINPUT_TIMEOUT_MS = 10000

function errorText(cause) {
  return cause instanceof Error ? cause.message : String(cause)
}

/**
 * XInput controls pointer acceleration on X11. Wayland sessions (including
 * KDE KWin on Wayland) are handled through the KWin D-Bus interface instead,
 * and a bare TTY has no XInput device to configure.
 */
function shouldUseXInput(env = process.env) {
  const sessionType = env.XDG_SESSION_TYPE ?? ''
  const waylandDisplay = env.WAYLAND_DISPLAY ?? ''
  const display = env.DISPLAY ?? ''
  const isWaylandSession = sessionType === 'wayland'
    || (sessionType === '' && waylandDisplay !== '')
  return !isWaylandSession && display !== ''
}

function unsupported(reason) {
  return {
    state: 'unsupported',
    device: '',
    canChange: false,
    error: reason,
  }
}

function unknown(reason) {
  return {
    state: 'unknown',
    device: YDOTOOL_DEVICE_NAME,
    canChange: false,
    error: reason,
  }
}

function requireBusctl() {
  const busctl = findExecutable('busctl')
  if (busctl === '') {
    throw new Error('busctl was not found on PATH')
  }
  return busctl
}

function parseStringProperty(output) {
  const trimmed = String(output).trim()
  const match = /^s\s+("(?:\\.|[^"\\])*")$/.exec(trimmed)
  if (match !== null) {
    try {
      return JSON.parse(match[1])
    } catch {
      return trimmed
    }
  }
  return trimmed.replace(/^s\s+/, '')
}

function parseBoolProperty(output) {
  const match = /^b\s+(true|false)$/.exec(String(output).trim())
  if (match === null) {
    throw new Error(`unexpected KWin boolean property output: ${JSON.stringify(String(output).trim())}`)
  }
  return match[1] === 'true'
}

function requireXInput() {
  const xinput = findExecutable('xinput')
  if (xinput === '') {
    throw new Error('xinput was not found on PATH; install xinput to control X11 pointer acceleration')
  }
  return xinput
}

function parseXInputProperty(output, name) {
  for (const line of String(output).split(/\r?\n/)) {
    const match = /^\s*(.*?)\s+\(\d+\):\s*(.*)$/.exec(line)
    if (match === null || match[1].trim() !== name) continue
    const tokens = match[2].trim().split(/[,\s]+/).filter((token) => token !== '')
    const values = []
    for (const token of tokens) {
      if (token === '0') values.push(false)
      else if (token === '1') values.push(true)
      else return null
    }
    return values
  }
  return null
}

function parseXInputPointerId(output) {
  const pattern = /id=(\d+)\s+\[slave\s+pointer\b/
  for (const line of String(output).split(/\r?\n/)) {
    if (!line.includes(YDOTOOL_DEVICE_NAME)) continue
    const match = pattern.exec(line)
    if (match !== null) return match[1]
  }
  return ''
}

function xinputProfileState(enabled) {
  if (enabled.length < 2) {
    throw new Error('unexpected libinput Accel Profile Enabled value list')
  }
  const adaptive = enabled[0]
  const flat = enabled[1]
  const custom = enabled.length > 2 ? enabled[2] : false
  if (flat && !adaptive && !custom) return 'flat'
  if (adaptive && !flat && !custom) return 'adaptive'
  return 'unknown'
}

function xinputProfilesSupported(available) {
  if (available === null) return true
  return available.length >= 2 && available[0] && available[1]
}

function buildXInputProfileValues(enabled, profile) {
  const values = enabled.map(() => false)
  values[0] = profile === 'adaptive'
  values[1] = profile === 'flat'
  return values.map((value) => (value ? '1' : '0'))
}

async function findXInputDeviceId(xinput, signal) {
  const { stdout } = await runFile(xinput, ['list'], {
    signal,
    timeoutMs: XINPUT_TIMEOUT_MS,
  })
  return parseXInputPointerId(stdout)
}

async function readXInputState(xinput, deviceId, signal) {
  const { stdout } = await runFile(xinput, ['list-props', String(deviceId)], {
    signal,
    timeoutMs: XINPUT_TIMEOUT_MS,
  })
  const enabled = parseXInputProperty(stdout, ACCEL_PROFILE_ENABLED)
  if (enabled === null) {
    throw new Error('the ydotoold virtual device does not expose libinput Accel Profile Enabled')
  }
  const available = parseXInputProperty(stdout, ACCEL_PROFILES_AVAILABLE)
  return { enabled, available }
}

async function queryXInputPointerAcceleration(signal) {
  let xinput
  try {
    xinput = requireXInput()
  } catch (cause) {
    return unsupported(errorText(cause))
  }

  let deviceId
  try {
    deviceId = await findXInputDeviceId(xinput, signal)
  } catch (cause) {
    return unsupported(errorText(cause))
  }

  if (deviceId === '') {
    return unknown('the ydotoold virtual device was not found in XInput; is ydotoold running?')
  }

  try {
    const { enabled, available } = await readXInputState(xinput, deviceId, signal)
    const state = xinputProfileState(enabled)
    const canChange = xinputProfilesSupported(available)
    return {
      state,
      device: YDOTOOL_DEVICE_NAME,
      canChange,
      error: canChange
        ? ''
        : 'the device does not expose both adaptive and flat libinput acceleration profiles',
    }
  } catch (cause) {
    return {
      state: 'unknown',
      device: YDOTOOL_DEVICE_NAME,
      canChange: false,
      error: errorText(cause),
    }
  }
}

async function setXInputPointerAcceleration(profile, signal) {
  const before = await queryXInputPointerAcceleration(signal)
  if (!before.canChange) {
    throw new Error(before.error || 'the libinput pointer acceleration setting cannot be changed')
  }
  if (before.state === profile) {
    return {
      device: before.device,
      before: before.state,
      after: before.state,
      changed: false,
    }
  }

  const xinput = requireXInput()
  const deviceId = await findXInputDeviceId(xinput, signal)
  if (deviceId === '') {
    throw new Error('the ydotoold virtual device was not found in XInput')
  }

  const { enabled } = await readXInputState(xinput, deviceId, signal)
  await runFile(xinput, [
    'set-prop', String(deviceId), ACCEL_PROFILE_ENABLED,
    ...buildXInputProfileValues(enabled, profile),
  ], { signal, timeoutMs: XINPUT_TIMEOUT_MS })

  const after = await queryXInputPointerAcceleration(signal)
  if (after.state !== profile) {
    throw new Error(`XInput did not accept the requested ${profile} profile (now: ${after.state})`)
  }

  return {
    device: before.device,
    before: before.state,
    after: after.state,
    changed: true,
  }
}

async function findYdotoolDevicePath(busctl, signal) {
  const { stdout } = await runFile(busctl, ['--user', 'tree', KWINT], {
    signal,
    timeoutMs: 10000,
  })
  const paths = [...new Set(String(stdout).match(DEVICE_PATH_PATTERN) ?? [])]

  for (const devicePath of paths) {
    const { stdout: nameOutput } = await runFile(busctl, [
      '--user', 'get-property', KWINT, devicePath, INPUT_DEVICE_INTERFACE, 'name',
    ], { signal, timeoutMs: 10000 })
    if (parseStringProperty(nameOutput) === YDOTOOL_DEVICE_NAME) {
      return devicePath
    }
  }
  return ''
}

async function readState(busctl, devicePath, signal) {
  const { stdout: adaptiveOutput } = await runFile(busctl, [
    '--user', 'get-property', KWINT, devicePath, INPUT_DEVICE_INTERFACE,
    'pointerAccelerationProfileAdaptive',
  ], { signal, timeoutMs: 10000 })
  const { stdout: flatOutput } = await runFile(busctl, [
    '--user', 'get-property', KWINT, devicePath, INPUT_DEVICE_INTERFACE,
    'pointerAccelerationProfileFlat',
  ], { signal, timeoutMs: 10000 })

  const adaptive = parseBoolProperty(adaptiveOutput)
  const flat = parseBoolProperty(flatOutput)
  // libinput defaults to adaptive when both profiles are enabled.
  const state = flat && !adaptive ? 'flat' : adaptive ? 'adaptive' : 'unknown'
  return { adaptive, flat, state }
}

/**
 * Read the KWin pointer acceleration profile for the ydotool virtual device.
 * This is read-only; it never changes the user's KDE configuration.
 */
export async function queryPointerAcceleration(signal) {
  if (shouldUseXInput()) {
    return await queryXInputPointerAcceleration(signal)
  }

  let busctl
  try {
    busctl = requireBusctl()
  } catch (cause) {
    return unsupported(cause instanceof Error ? cause.message : String(cause))
  }

  let devicePath
  try {
    devicePath = await findYdotoolDevicePath(busctl, signal)
  } catch (cause) {
    return unsupported(cause instanceof Error ? cause.message : String(cause))
  }

  if (devicePath === '') {
    return unknown('the ydotoold virtual device was not found in KWin; is ydotoold running?')
  }

  try {
    const { state } = await readState(busctl, devicePath, signal)
    return {
      state,
      device: YDOTOOL_DEVICE_NAME,
      canChange: true,
      error: '',
    }
  } catch (cause) {
    return {
      state: 'unknown',
      device: YDOTOOL_DEVICE_NAME,
      canChange: true,
      error: cause instanceof Error ? cause.message : String(cause),
    }
  }
}

async function setProperty(busctl, args, signal) {
  await runFile(busctl, ['--user', 'set-property', KWINT, ...args], {
    signal,
    timeoutMs: 10000,
  })
}

/**
 * Change the KWin acceleration profile for the synthetic ydotool device.
 * The caller must obtain explicit user consent before invoking this operation.
 */
export async function setPointerAcceleration(profile, signal) {
  if (profile !== 'flat' && profile !== 'adaptive') {
    throw new Error('profile must be "flat" or "adaptive"')
  }
  if (shouldUseXInput()) {
    return await setXInputPointerAcceleration(profile, signal)
  }

  const before = await queryPointerAcceleration(signal)
  if (!before.canChange) {
    throw new Error(before.error || 'the KWin pointer acceleration setting cannot be changed')
  }
  if (before.state === profile) {
    return {
      device: before.device,
      before: before.state,
      after: before.state,
      changed: false,
    }
  }

  const busctl = requireBusctl()
  const devicePath = await findYdotoolDevicePath(busctl, signal)
  if (devicePath === '') {
    throw new Error('the ydotoold virtual device was not found in KWin')
  }

  // Enable the desired profile before disabling the other one, so at least one
  // profile stays enabled throughout the change.
  if (profile === 'flat') {
    await setProperty(busctl, [
      devicePath, INPUT_DEVICE_INTERFACE, 'pointerAccelerationProfileFlat', 'b', 'true',
    ], signal)
    await setProperty(busctl, [
      devicePath, INPUT_DEVICE_INTERFACE, 'pointerAccelerationProfileAdaptive', 'b', 'false',
    ], signal)
  } else {
    await setProperty(busctl, [
      devicePath, INPUT_DEVICE_INTERFACE, 'pointerAccelerationProfileAdaptive', 'b', 'true',
    ], signal)
    await setProperty(busctl, [
      devicePath, INPUT_DEVICE_INTERFACE, 'pointerAccelerationProfileFlat', 'b', 'false',
    ], signal)
  }

  const after = await queryPointerAcceleration(signal)
  if (after.state !== profile) {
    throw new Error(`KWin did not accept the requested ${profile} profile (now: ${after.state})`)
  }

  return {
    device: before.device,
    before: before.state,
    after: after.state,
    changed: true,
  }
}
