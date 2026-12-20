import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, before, describe, it } from 'node:test'

import { environmentInfo } from '../src/environment.js'

let binDir
let originalEnv

function writeStub(name, body) {
  const file = path.join(binDir, name)
  writeFileSync(file, `#!/bin/sh\n${body}\n`)
  chmodSync(file, 0o755)
}

function setSession(vars) {
  process.env.PATH = binDir
  delete process.env.WAYLAND_DISPLAY
  delete process.env.DISPLAY
  process.env.XDG_SESSION_TYPE = vars.sessionType
  if (vars.waylandDisplay !== undefined) process.env.WAYLAND_DISPLAY = vars.waylandDisplay
  if (vars.display !== undefined) process.env.DISPLAY = vars.display
}

const fakeCtx = { computerUse: { providerName: 'linux-desktop-use' } }

describe('environmentInfo', () => {
  before(() => {
    binDir = mkdtempSync(path.join(tmpdir(), 'linux-desktop-use-test-'))
    originalEnv = { ...process.env }

    // 2x1 P6 image; the bytes after the header are the raster.
    writeStub('drmtap-screenshot', "printf 'P6\\n2 1\\n255\\n\\001\\002\\003\\004\\005\\006'")
    writeStub('ydotool', 'exit 0')
    writeStub('ffmpeg', 'exit 0')
  })

  after(() => {
    process.env = originalEnv
    rmSync(binDir, { recursive: true, force: true })
  })

  it('accepts an X11 session without Wayland variables', async () => {
    setSession({ sessionType: 'x11', display: ':0' })
    const info = await environmentInfo(fakeCtx)
    assert.equal(info.ok, true)
    assert.equal(info.sessionType, 'x11')
    assert.equal(info.display, ':0')
    assert.equal(info.waylandDisplay, '')
    assert.equal(info.screenWidth, 2)
    assert.equal(info.screenHeight, 1)
    assert.equal(info.pointerAcceleration.state, 'unsupported')
  })

  it('accepts a bare TTY session without any display variable', async () => {
    setSession({ sessionType: 'tty' })
    const info = await environmentInfo(fakeCtx)
    assert.equal(info.ok, true)
    assert.equal(info.sessionType, 'tty')
    assert.equal(info.display, '')
    assert.equal(info.screenWidth, 2)
    assert.equal(info.screenHeight, 1)
  })
})
