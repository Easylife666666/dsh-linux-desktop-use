import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, before, beforeEach, describe, it } from 'node:test'

import { queryPointerAcceleration, setPointerAcceleration } from '../src/acceleration.js'

let binDir
let stateFile
let originalEnv

const DEVICE = 'ydotoold virtual device'

describe('XInput pointer acceleration', () => {
  before(() => {
    binDir = mkdtempSync(path.join(tmpdir(), 'linux-desktop-use-xinput-'))
    stateFile = path.join(binDir, 'state')
    originalEnv = { ...process.env }

    const stub = path.join(binDir, 'xinput')
    writeFileSync(stub, `#!/bin/sh
state="$FAKE_XINPUT_STATE"
case "$1" in
  list)
    printf '    ydotoold virtual device id=10 [slave  pointer  (2)]\\n'
    printf '    ydotoold virtual device id=11 [slave  keyboard (3)]\\n'
    ;;
  list-props)
    if [ "$2" != "10" ]; then
      echo "unexpected device: $2" >&2
      exit 1
    fi
    read -r adaptive flat custom < "$state"
    printf '\\tlibinput Accel Profiles Available (268):\\t1, 1, 1\\n'
    printf '\\tlibinput Accel Profile Enabled (269):\\t%s, %s, %s\\n' "$adaptive" "$flat" "$custom"
    ;;
  set-prop)
    if [ "$2" != "10" ] || [ "$3" != "libinput Accel Profile Enabled" ]; then
      echo "unexpected set-prop: $*" >&2
      exit 1
    fi
    printf '%s %s %s\\n' "$4" "$5" "$6" > "$state"
    ;;
  *)
    echo "unexpected arguments: $*" >&2
    exit 1
    ;;
esac
`)
    chmodSync(stub, 0o755)
  })

  beforeEach(() => {
    process.env.XDG_SESSION_TYPE = 'x11'
    process.env.DISPLAY = ':0'
    delete process.env.WAYLAND_DISPLAY
    process.env.PATH = binDir
    process.env.FAKE_XINPUT_STATE = stateFile
    writeFileSync(stateFile, '1 0 0\n')
  })

  after(() => {
    process.env = originalEnv
    rmSync(binDir, { recursive: true, force: true })
  })

  it('reads the adaptive profile from the slave pointer device', async () => {
    assert.deepEqual(await queryPointerAcceleration(), {
      state: 'adaptive',
      device: DEVICE,
      canChange: true,
      error: '',
    })
  })

  it('switches to flat and back to adaptive', async () => {
    assert.deepEqual(await setPointerAcceleration('flat'), {
      device: DEVICE,
      before: 'adaptive',
      after: 'flat',
      changed: true,
    })
    assert.equal(readFileSync(stateFile, 'utf8').trim(), '0 1 0')

    assert.deepEqual(await setPointerAcceleration('flat'), {
      device: DEVICE,
      before: 'flat',
      after: 'flat',
      changed: false,
    })

    assert.deepEqual(await setPointerAcceleration('adaptive'), {
      device: DEVICE,
      before: 'flat',
      after: 'adaptive',
      changed: true,
    })
    assert.equal(readFileSync(stateFile, 'utf8').trim(), '1 0 0')
  })

  it('reports unsupported when xinput is unavailable', async () => {
    process.env.PATH = path.join(binDir, 'missing')
    const result = await queryPointerAcceleration()
    assert.equal(result.state, 'unsupported')
    assert.equal(result.canChange, false)
    assert.match(result.error, /xinput/)
  })

  it('reports unsupported for an active TTY session', async () => {
    const result = await queryPointerAcceleration(undefined, {
      sessionType: 'tty',
      display: '',
      waylandDisplay: '',
      sameUser: true,
    })
    assert.equal(result.state, 'unsupported')
    assert.match(result.error, /tty/i)
  })

  it('does not touch another user\'s X11 session', async () => {
    const result = await queryPointerAcceleration(undefined, {
      sessionType: 'x11',
      display: ':0',
      waylandDisplay: '',
      sameUser: false,
    })
    assert.equal(result.state, 'unsupported')
    assert.match(result.error, /another user/)
  })
})
