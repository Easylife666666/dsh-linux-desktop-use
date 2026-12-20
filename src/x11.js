import { existsSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'

export function xauthorityCandidates(env = process.env) {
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

/**
 * Candidate environments for connecting to the active X11 display. DSH may be
 * running on another TTY, so the X11 subprocess needs the active session's
 * DISPLAY and Xauthority rather than the DSH process environment.
 */
export function x11Environments(session, env = process.env) {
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
