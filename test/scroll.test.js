import assert from 'node:assert/strict'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, before, beforeEach, describe, it } from 'node:test'

import { scrollPointer } from '../src/input.js'

let binDir
let ydotoolOnlyDir
let homeDir
let runtimeDir
let logFile
let originalEnv

const X11_SESSION = {
  sessionType: 'x11',
  display: ':0',
  waylandDisplay: '',
  sameUser: true,
}

const WAYLAND_SESSION = {
  sessionType: 'wayland',
  display: '',
  waylandDisplay: 'wayland-0',
  sameUser: true,
}

const TTY_SESSION = {
  sessionType: 'tty',
  display: '',
  waylandDisplay: '',
  sameUser: true,
}

function writeLoggingStub(file, name) {
  writeFileSync(file, `#!/bin/sh
{
  printf '%s' '${name}'
  for arg in "$@"; do printf ' %s' "$arg"; done
  printf '\\n'
  if [ '${name}' = xdotool ]; then
    printf 'DISPLAY=%s\\n' "$DISPLAY"
    printf 'XAUTHORITY=%s\\n' "$XAUTHORITY"
  fi
} >> "$FAKE_LOG"
`)
  chmodSync(file, 0o755)
}

describe('scrolling backend selection', () => {
  before(() => {
    originalEnv = { ...process.env }
    binDir = mkdtempSync(path.join(tmpdir(), 'linux-desktop-use-scroll-'))
    ydotoolOnlyDir = mkdtempSync(path.join(tmpdir(), 'linux-desktop-use-scroll-ydotool-'))
    homeDir = mkdtempSync(path.join(tmpdir(), 'linux-desktop-use-scroll-home-'))
    runtimeDir = mkdtempSync(path.join(tmpdir(), 'linux-desktop-use-scroll-runtime-'))
    logFile = path.join(binDir, 'calls.log')

    writeLoggingStub(path.join(binDir, 'xdotool'), 'xdotool')
    writeLoggingStub(path.join(binDir, 'ydotool'), 'ydotool')
    writeLoggingStub(path.join(ydotoolOnlyDir, 'ydotool'), 'ydotool')
    mkdirSync(homeDir, { recursive: true })
  })

  beforeEach(() => {
    process.env.PATH = binDir
    process.env.HOME = homeDir
    process.env.XDG_RUNTIME_DIR = runtimeDir
    process.env.FAKE_LOG = logFile
    delete process.env.XAUTHORITY
    writeFileSync(logFile, '')
  })

  after(() => {
    process.env = originalEnv
    rmSync(binDir, { recursive: true, force: true })
    rmSync(ydotoolOnlyDir, { recursive: true, force: true })
    rmSync(homeDir, { recursive: true, force: true })
    rmSync(runtimeDir, { recursive: true, force: true })
  })

  it('uses xdotool on X11 and maps wheel directions to buttons 4 and 5', async () => {
    await scrollPointer('up', 3, undefined, X11_SESSION)
    let log = readFileSync(logFile, 'utf8')
    assert.match(log, /^xdotool click --repeat 3 4$/m)
    assert.match(log, /^DISPLAY=:0$/m)
    assert.doesNotMatch(log, /^ydotool /m)

    writeFileSync(logFile, '')
    await scrollPointer('down', 2, undefined, X11_SESSION)
    log = readFileSync(logFile, 'utf8')
    assert.match(log, /^xdotool click --repeat 2 5$/m)
    assert.doesNotMatch(log, /^ydotool /m)
  })

  it('uses ydotool on Wayland and TTY', async () => {
    await scrollPointer('down', 2, undefined, WAYLAND_SESSION)
    let log = readFileSync(logFile, 'utf8')
    assert.match(log, /^ydotool mousemove --wheel -x 0 -y -2$/m)
    assert.doesNotMatch(log, /^xdotool /m)

    writeFileSync(logFile, '')
    await scrollPointer('up', 1, undefined, TTY_SESSION)
    log = readFileSync(logFile, 'utf8')
    assert.match(log, /^ydotool mousemove --wheel -x 0 -y 1$/m)
    assert.doesNotMatch(log, /^xdotool /m)
  })

  it('fails clearly when xdotool is missing on X11', async () => {
    process.env.PATH = ydotoolOnlyDir
    await assert.rejects(
      scrollPointer('up', 1, undefined, X11_SESSION),
      /xdotool.*scroll on X11/,
    )
    assert.equal(readFileSync(logFile, 'utf8'), '')
  })

  it('does not use xdotool for another user\'s X11 session', async () => {
    await assert.rejects(
      scrollPointer('up', 1, undefined, { ...X11_SESSION, sameUser: false }),
      /another user/,
    )
    assert.equal(readFileSync(logFile, 'utf8'), '')
  })

  it('requires a DISPLAY for X11 scrolling', async () => {
    await assert.rejects(
      scrollPointer('up', 1, undefined, { ...X11_SESSION, display: '' }),
      /DISPLAY/,
    )
    assert.equal(readFileSync(logFile, 'utf8'), '')
  })
})
