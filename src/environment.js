import { queryPointerAcceleration } from './acceleration.js'
import { captureFrame } from './capture.js'
import { findExecutable, runFile } from './process.js'
import { resolveActiveSession } from './session.js'

function errorText(cause) {
  return cause instanceof Error ? cause.message : String(cause)
}

async function readGroups(signal) {
  const id = findExecutable('id')
  if (id === '') return ''
  try {
    const { stdout } = await runFile(id, ['-nG'], { signal, timeoutMs: 5000 })
    return String(stdout).trim()
  } catch {
    return ''
  }
}

export async function environmentInfo(ctx, signal) {
  const session = await resolveActiveSession(signal)
  const sessionType = session.sessionType
  const waylandDisplay = session.waylandDisplay
  const display = session.display

  const screenshotCli = findExecutable('drmtap-screenshot')
  const ydotool = findExecutable('ydotool')
  const ffmpeg = findExecutable('ffmpeg')
  const errors = []

  if (screenshotCli === '') {
    errors.push('drmtap-screenshot not found on PATH; install the drmtap-screenshot CLI first')
  }
  if (ydotool === '') {
    errors.push('ydotool not found on PATH; install ydotool first')
  }
  if (ffmpeg === '') {
    errors.push('ffmpeg not found on PATH; install ffmpeg first')
  }

  let screenWidth = 0
  let screenHeight = 0
  if (screenshotCli !== '') {
    try {
      const frame = await captureFrame(signal)
      screenWidth = frame.width
      screenHeight = frame.height
    } catch (cause) {
      errors.push(errorText(cause))
    }
  }

  let ydotoolSocket = false
  if (ydotool !== '') {
    try {
      await runFile(ydotool, ['debug'], { signal, timeoutMs: 10000 })
      ydotoolSocket = true
    } catch (cause) {
      errors.push(`ydotool daemon is not usable: ${errorText(cause)}`)
    }
  }

  const groups = await readGroups(signal)
  const pointerAcceleration = await queryPointerAcceleration(signal, session)

  const ok = screenshotCli !== ''
    && ydotool !== ''
    && ffmpeg !== ''
    && screenWidth > 0
    && screenHeight > 0
    && ydotoolSocket

  return {
    ok,
    sessionType,
    waylandDisplay,
    display,
    ffmpeg,
    ydotool,
    screenshotCli,
    ydotoolSocket,
    groups,
    screenWidth,
    screenHeight,
    provider: ctx.computerUse.providerName ?? '',
    pointerAcceleration,
    error: errors.join('; '),
  }
}
