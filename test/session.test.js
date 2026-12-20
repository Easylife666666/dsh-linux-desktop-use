import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, before, beforeEach, describe, it } from 'node:test'

import {
  parseActiveVt,
  parseSessionProperties,
  resolveActiveSession,
  selectActiveSession,
} from '../src/session.js'
import { queryPointerAcceleration } from '../src/acceleration.js'

let binDir
let runtimeDir
let originalEnv

const X11_SESSION = {
  id: '13',
  userId: 1000,
  userName: 'easylife',
  type: 'x11',
  display: ':0',
  vtNr: 7,
  seat: 'seat0',
  remote: 'no',
  active: true,
  state: 'active',
  class: 'user',
}

describe('active session detection', () => {
  before(() => {
    binDir = mkdtempSync(path.join(tmpdir(), 'linux-desktop-use-session-'))
    runtimeDir = mkdtempSync(path.join(tmpdir(), 'linux-desktop-use-runtime-'))
    writeFileSync(path.join(runtimeDir, 'wayland-0'), '')
    originalEnv = { ...process.env }

    const stub = path.join(binDir, 'loginctl')
    writeFileSync(stub, `#!/bin/sh
if [ "$1" = "list-sessions" ]; then
  printf ' 13 1000 easylife seat0 13965 user    -    no -\\n'
  printf ' 9 1000 easylife seat0 9957 user    -    no -\\n'
  printf ' 6 1000 easylife seat0 9011 user    tty2 no -\\n'
  printf ' 14 1000 easylife seat0 14000 user    tty8 no -\\n'
  printf ' c7 106 lightdm seat0 18128 greeter - no -\\n'
  exit 0
fi
if [ "$1" = "show-session" ]; then
  case "$2" in
    13)
      printf 'Id=13\\nUser=1000\\nName=easylife\\nVTNr=7\\nSeat=seat0\\nDisplay=:0\\nRemote=no\\nType=x11\\nClass=user\\nActive=yes\\nState=active\\n'
      ;;
    9)
      printf 'Id=9\\nUser=1000\\nName=easylife\\nVTNr=7\\nSeat=seat0\\nDisplay=:0\\nRemote=no\\nType=x11\\nClass=user\\nActive=no\\nState=closing\\n'
      ;;
    6)
      printf 'Id=6\\nUser=1000\\nName=easylife\\nVTNr=2\\nSeat=seat0\\nDisplay=\\nRemote=no\\nType=tty\\nClass=user\\nActive=no\\nState=online\\n'
      ;;
    14)
      printf 'Id=14\\nUser=1000\\nName=easylife\\nVTNr=8\\nSeat=seat0\\nDisplay=:0\\nRemote=no\\nType=wayland\\nClass=user\\nActive=no\\nState=online\\n'
      ;;
    c7)
      printf 'Id=c7\\nUser=106\\nName=lightdm\\nVTNr=9\\nSeat=seat0\\nDisplay=:1\\nRemote=no\\nType=x11\\nClass=greeter\\nActive=yes\\nState=active\\n'
      ;;
    *)
      exit 1
      ;;
  esac
  exit 0
fi
exit 1
`)
    chmodSync(stub, 0o755)
  })

  beforeEach(() => {
    process.env.PATH = binDir
    process.env.XDG_SESSION_TYPE = 'tty'
    process.env.DISPLAY = ''
    delete process.env.WAYLAND_DISPLAY
  })

  after(() => {
    process.env = originalEnv
    rmSync(binDir, { recursive: true, force: true })
    rmSync(runtimeDir, { recursive: true, force: true })
  })

  it('parses the foreground VT and session properties', () => {
    assert.equal(parseActiveVt('tty7\n'), 7)
    assert.equal(parseActiveVt('tty12'), 12)
    assert.equal(parseActiveVt(''), null)
    assert.equal(parseActiveVt('unknown'), null)

    const properties = parseSessionProperties([
      'Id=13',
      'User=1000',
      'Name=easylife',
      'Type=x11',
      'Display=:0',
      'VTNr=7',
      'Seat=seat0',
      'Remote=no',
      'Active=yes',
      'State=active',
      'Class=user',
    ].join('\n'), 'fallback')
    assert.deepEqual(properties, X11_SESSION)
  })

  it('selects the active graphical session on the foreground VT', () => {
    const closing = {
      ...X11_SESSION,
      id: '9',
      active: false,
      state: 'closing',
    }
    const tty = {
      ...X11_SESSION,
      id: '6',
      type: 'tty',
      display: '',
      vtNr: 2,
      active: false,
      state: 'online',
    }
    assert.equal(selectActiveSession([closing, X11_SESSION, tty], 7).id, '13')
    assert.equal(selectActiveSession([closing, X11_SESSION, tty], 3), null)
  })

  it('detects the active X11 session even when the host process is on tty2', async () => {
    const session = await resolveActiveSession(undefined, {
      uid: 1000,
      readActiveVt: () => 'tty7\n',
    })
    assert.equal(session.sessionType, 'x11')
    assert.equal(session.display, ':0')
    assert.equal(session.waylandDisplay, '')
    assert.equal(session.sameUser, true)
    assert.equal(session.source, 'logind')
    assert.equal(session.sessionId, '13')
  })

  it('reports tty when the foreground VT is not a graphical session', async () => {
    const session = await resolveActiveSession(undefined, {
      uid: 1000,
      readActiveVt: () => 'tty3\n',
    })
    assert.equal(session.sessionType, 'tty')
    assert.equal(session.display, '')
    assert.equal(session.waylandDisplay, '')
    assert.equal(session.source, 'logind')
  })

  it('detects the active Wayland session on the foreground VT', async () => {
    const session = await resolveActiveSession(undefined, {
      uid: 1000,
      readActiveVt: () => 'tty8',
      env: { ...process.env, WAYLAND_DISPLAY: '', XDG_RUNTIME_DIR: runtimeDir },
    })
    assert.equal(session.sessionType, 'wayland')
    assert.equal(session.display, ':0')
    assert.equal(session.waylandDisplay, 'wayland-0')
    assert.equal(session.sameUser, true)
    assert.equal(session.source, 'logind')
  })

  it('marks graphical sessions owned by another user as not current', async () => {
    const session = await resolveActiveSession(undefined, {
      uid: 2000,
      readActiveVt: () => 'tty7',
    })
    assert.equal(session.sessionType, 'x11')
    assert.equal(session.sameUser, false)
  })

  it('detects an X11 greeter with an alphanumeric session id', async () => {
    const session = await resolveActiveSession(undefined, {
      uid: 1000,
      readActiveVt: () => 'tty9',
    })
    assert.equal(session.sessionType, 'x11')
    assert.equal(session.display, ':1')
    assert.equal(session.waylandDisplay, '')
    assert.equal(session.sameUser, false)
    assert.equal(session.sessionId, 'c7')
    assert.equal(session.source, 'logind')

    const acceleration = await queryPointerAcceleration(undefined, session)
    assert.equal(acceleration.state, 'unsupported')
    assert.match(acceleration.error, /another user/)
  })

  it('falls back to the process environment without loginctl', async () => {
    process.env.PATH = path.join(binDir, 'missing')
    process.env.XDG_SESSION_TYPE = 'wayland'
    process.env.DISPLAY = ':0'
    process.env.WAYLAND_DISPLAY = 'wayland-0'
    const session = await resolveActiveSession(undefined, {
      uid: 1000,
      readActiveVt: () => 'tty8',
    })
    assert.equal(session.sessionType, 'wayland')
    assert.equal(session.display, ':0')
    assert.equal(session.waylandDisplay, 'wayland-0')
    assert.equal(session.source, 'env')
    assert.equal(session.sameUser, true)
  })
})
