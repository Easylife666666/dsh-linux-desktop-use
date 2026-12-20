import { readFileSync, readdirSync } from 'node:fs'

import { findExecutable, runFile } from './process.js'

const ACTIVE_VT_FILE = '/sys/class/tty/tty0/active'
const LOGINCTL_TIMEOUT_MS = 5000

function currentUid() {
  return typeof process.getuid === 'function' ? process.getuid() : null
}

function readSystemActiveVt() {
  return readFileSync(ACTIVE_VT_FILE, 'utf8')
}

export function parseActiveVt(text) {
  const match = /^tty(\d+)$/.exec(String(text).trim())
  return match === null ? null : Number(match[1])
}

export function findWaylandDisplay(env = process.env) {
  const fromEnv = env.WAYLAND_DISPLAY ?? ''
  if (fromEnv !== '') return fromEnv

  const runtimeDir = env.XDG_RUNTIME_DIR ?? ''
  if (runtimeDir === '') return ''
  try {
    const candidates = []
    for (const entry of readdirSync(runtimeDir, { withFileTypes: true })) {
      if (entry.name.startsWith('wayland-') && !entry.name.endsWith('.lock')) {
        candidates.push(entry.name)
      }
    }
    candidates.sort()
    return candidates[0] ?? ''
  } catch {
    return ''
  }
}

function parseSessionIds(output) {
  const ids = []
  for (const line of String(output).split(/\r?\n/)) {
    const first = line.trim().split(/\s+/)[0]
    if (/^[A-Za-z0-9]+$/.test(first)) ids.push(first)
  }
  return ids
}

export function parseSessionProperties(output, id = '') {
  const props = {}
  for (const line of String(output).split(/\r?\n/)) {
    const index = line.indexOf('=')
    if (index > 0) props[line.slice(0, index).trim()] = line.slice(index + 1).trim()
  }
  const userId = Number.parseInt(props.User ?? '', 10)
  const vtNr = Number.parseInt(props.VTNr ?? '', 10)
  return {
    id: props.Id ?? id,
    userId: Number.isNaN(userId) ? null : userId,
    userName: props.Name ?? '',
    type: props.Type ?? '',
    display: props.Display ?? '',
    vtNr: Number.isNaN(vtNr) ? 0 : vtNr,
    seat: props.Seat ?? '',
    remote: props.Remote ?? '',
    active: props.Active === 'yes',
    state: props.State ?? '',
    class: props.Class ?? '',
  }
}

function isGraphicalSession(session) {
  return (session.type === 'x11' || session.type === 'wayland')
    && session.remote !== 'yes'
    && session.class !== 'manager'
}

function isActiveSession(session) {
  return session.active || session.state === 'active'
}

/**
 * Pick the graphical session on the active VT. Returning null means the
 * active VT has no graphical session (or no active VT was available).
 */
export function selectActiveSession(sessions, activeVtNumber) {
  const graphical = sessions.filter(isGraphicalSession)
  if (activeVtNumber !== null) {
    const onVt = graphical.filter((session) => session.vtNr === activeVtNumber)
    if (onVt.length === 0) return null
    return onVt.find(isActiveSession) ?? onVt[0]
  }
  const active = graphical.filter(isActiveSession)
  return active.find((session) => session.seat === 'seat0') ?? active[0] ?? null
}

async function readLogindSessions(signal) {
  const loginctl = findExecutable('loginctl')
  if (loginctl === '') return null

  let listOutput
  try {
    const { stdout } = await runFile(loginctl, ['list-sessions', '--no-legend'], {
      signal,
      timeoutMs: LOGINCTL_TIMEOUT_MS,
    })
    listOutput = stdout
  } catch {
    return null
  }

  const ids = parseSessionIds(listOutput)
  const sessions = []
  for (const id of ids) {
    try {
      const { stdout } = await runFile(loginctl, [
        'show-session', id,
        '-p', 'Id',
        '-p', 'User',
        '-p', 'Name',
        '-p', 'Type',
        '-p', 'Display',
        '-p', 'VTNr',
        '-p', 'Seat',
        '-p', 'Remote',
        '-p', 'Active',
        '-p', 'State',
        '-p', 'Class',
      ], { signal, timeoutMs: LOGINCTL_TIMEOUT_MS })
      sessions.push(parseSessionProperties(stdout, id))
    } catch {
      // A session may disappear between list-sessions and show-session.
    }
  }

  if (ids.length > 0 && sessions.length === 0) return null
  return sessions
}

function sessionContext(session, activeVtNumber, uid, env) {
  const sessionType = session.type
  const display = session.display
  const waylandDisplay = sessionType === 'wayland' ? findWaylandDisplay(env) : ''
  return {
    sessionType,
    display,
    waylandDisplay,
    sameUser: uid !== null && session.userId === uid,
    source: 'logind',
    sessionId: session.id,
    userId: session.userId,
    userName: session.userName,
    activeVt: activeVtNumber === null ? '' : `tty${activeVtNumber}`,
  }
}

function ttyContext(activeVtNumber, uid) {
  return {
    sessionType: 'tty',
    display: '',
    waylandDisplay: '',
    sameUser: true,
    source: 'logind',
    sessionId: '',
    userId: uid,
    userName: '',
    activeVt: activeVtNumber === null ? '' : `tty${activeVtNumber}`,
  }
}

export function sessionFromEnv(env = process.env, uid = currentUid()) {
  const rawType = env.XDG_SESSION_TYPE ?? ''
  const display = env.DISPLAY ?? ''
  const waylandDisplay = env.WAYLAND_DISPLAY ?? ''
  let sessionType = rawType
  if (rawType === 'wayland' || (rawType === '' && waylandDisplay !== '')) {
    sessionType = 'wayland'
  } else if (rawType === 'x11' || (rawType === '' && display !== '' && waylandDisplay === '')) {
    sessionType = 'x11'
  } else if (rawType === '') {
    sessionType = 'tty'
  }
  const resolvedWaylandDisplay = sessionType === 'wayland'
    ? (waylandDisplay || findWaylandDisplay(env))
    : waylandDisplay
  return {
    sessionType,
    display,
    waylandDisplay: resolvedWaylandDisplay,
    sameUser: true,
    source: 'env',
    sessionId: '',
    userId: uid,
    userName: '',
    activeVt: '',
  }
}

/**
 * Detect the active graphical session using logind and the foreground VT.
 * Returns null when logind is unavailable or cannot identify the session,
 * allowing the caller to fall back to the process environment.
 */
export async function detectActiveSession(signal, options = {}) {
  const env = options.env ?? process.env
  const uid = options.uid ?? currentUid()
  const readActiveVt = options.readActiveVt ?? readSystemActiveVt

  let activeVtText = ''
  try {
    activeVtText = readActiveVt()
  } catch {
    // Logind may still have an active graphical session without a readable VT.
  }
  const activeVtNumber = parseActiveVt(activeVtText)
  const sessions = await readLogindSessions(signal)
  if (sessions === null) return null

  const session = selectActiveSession(sessions, activeVtNumber)
  if (session !== null) {
    return sessionContext(session, activeVtNumber, uid, env)
  }
  if (activeVtNumber !== null) {
    return ttyContext(activeVtNumber, uid)
  }
  return null
}

export async function resolveActiveSession(signal, options = {}) {
  const env = options.env ?? process.env
  const uid = options.uid ?? currentUid()
  const detected = await detectActiveSession(signal, { ...options, env, uid })
  return detected ?? sessionFromEnv(env, uid)
}
