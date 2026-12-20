import { existsSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'

import { findExecutable, runFile } from './process.js'
import { resolveActiveSession } from './session.js'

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

function xauthorityCandidates(env = process.env) {
  const candidates = []
  const add = (file) => {
    if (file !== undefined && file !== '' && !candidates.includes(file) && existsSync(file)) {
      candidates.push(file)
    }
  }

  add(env.XAUTHORITY)
  add(path.join(env.HOME ?? homedir(), '.Xauthority'))

  const runtimeDir = env.XDG_RUNTIME_DIR ?? ''
  if (runtimeDir !== '') {
    for (const name of ['gdm', 'sddm']) {
      add(path.join(runtimeDir, name, 'Xauthority'))
    }
    try {
      for (const name of readdirSync(runtimeDir)) {
        if (name.startsWith('xauth_')) add(path.join(runtimeDir, name))
      }
    } catch {
      // Ignore an unreadable or missing runtime directory.
    }
  }
  return candidates
}

function xinputEnvironments(session, env = process.env) {
  const environments = []
  const seen = new Set()
  const add = (auth) => {
    const key = auth ?? ''
    if (seen.has(key)) return
    seen.add(key)
    environments.push(auth === undefined
      ? { DISPLAY: session.display }
      : { DISPLAY: session.display, XAUTHORITY: auth })
  }

  for (const file of xauthorityCandidates(env)) add(file)
  // Let Xlib perform its normal default Xauthority lookup as a final option.
  add(undefined)
  return environments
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

async function resolveXInputContext(session, signal) {
  const xinput = requireXInput()
  let lastError = null
  for (const env of xinputEnvironments(session)) {
    try {
      const { stdout } = await runFile(xinput, ['list'], {
        signal,
        timeoutMs: XINPUT_TIMEOUT_MS,
        env,
      })
      return { xinput, env, listOutput: stdout }
    } catch (cause) {
      lastError = cause
    }
  }
  throw lastError ?? new Error('xinput could not connect to the active X11 display')
}

async function readXInputState(xinput, deviceId, signal, env) {
  const { stdout } = await runFile(xinput, ['list-props', String(deviceId)], {
    signal,
    timeoutMs: XINPUT_TIMEOUT_MS,
    env,
  })
  const enabled = parseXInputProperty(stdout, ACCEL_PROFILE_ENABLED)
  if (enabled === null) {
    throw new Error('the ydotoold virtual device does not expose libinput Accel Profile Enabled')
  }
  const available = parseXInputProperty(stdout, ACCEL_PROFILES_AVAILABLE)
  return { enabled, available }
}

async function queryXInputPointerAcceleration(session, signal) {
  let context
  try {
    context = await resolveXInputContext(session, signal)
  } catch (cause) {
    return unsupported(errorText(cause))
  }

  const deviceId = parseXInputPointerId(context.listOutput)
  if (deviceId === '') {
    return unknown('the ydotoold virtual device was not found in XInput; is ydotoold running?')
  }

  try {
    const { enabled, available } = await readXInputState(
      context.xinput, deviceId, signal, context.env,
    )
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

async function setXInputPointerAcceleration(profile, session, signal) {
  const before = await queryXInputPointerAcceleration(session, signal)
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

  const context = await resolveXInputContext(session, signal)
  const deviceId = parseXInputPointerId(context.listOutput)
  if (deviceId === '') {
    throw new Error('the ydotoold virtual device was not found in XInput')
  }

  const { enabled } = await readXInputState(context.xinput, deviceId, signal, context.env)
  await runFile(context.xinput, [
    'set-prop', String(deviceId), ACCEL_PROFILE_ENABLED,
    ...buildXInputProfileValues(enabled, profile),
  ], { signal, timeoutMs: XINPUT_TIMEOUT_MS, env: context.env })

  const after = await queryXInputPointerAcceleration(session, signal)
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
 * Read the pointer acceleration profile for the ydotool virtual device in the
 * active session. X11 uses XInput, Wayland uses the KWin D-Bus interface, and
 * TTY sessions have no usable pointer acceleration control.
 */
export async function queryPointerAcceleration(signal, activeSession) {
  const session = activeSession ?? await resolveActiveSession(signal)

  if (session.sessionType === 'x11') {
    if (!session.sameUser) {
      return unsupported('the active X11 session belongs to another user')
    }
    if (session.display === '') {
      return unsupported('the active X11 session did not report a DISPLAY')
    }
    return await queryXInputPointerAcceleration(session, signal)
  }

  if (session.sessionType !== 'wayland') {
    return unsupported(`pointer acceleration is not controllable in the active ${session.sessionType || 'unknown'} session`)
  }
  if (!session.sameUser) {
    return unsupported('the active Wayland session belongs to another user')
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
  const session = await resolveActiveSession(signal)
  if (session.sessionType === 'x11') {
    if (!session.sameUser) {
      throw new Error('the active X11 session belongs to another user; cannot change its pointer acceleration')
    }
    if (session.display === '') {
      throw new Error('the active X11 session did not report a DISPLAY')
    }
    return await setXInputPointerAcceleration(profile, session, signal)
  }
  if (session.sessionType !== 'wayland') {
    throw new Error(`pointer acceleration cannot be changed in the active ${session.sessionType || 'unknown'} session`)
  }
  if (!session.sameUser) {
    throw new Error('the active Wayland session belongs to another user; cannot change its pointer acceleration')
  }

  const before = await queryPointerAcceleration(signal, session)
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

  const after = await queryPointerAcceleration(signal, session)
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
