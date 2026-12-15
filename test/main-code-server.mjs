import { EventEmitter } from 'node:events'
import { equal, deepEqual } from 'node:assert/strict'
import Fs from 'node:fs'
import Os from 'node:os'
import Path from 'node:path'
import * as Server from '../js/main-code-server.mjs'

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// The module's seam: a spawnfn that hands back a stub process and runs steps on
// the next tick, the way node delivers a child's first output.
function fakeDocker
(steps) {
  let spawnFn

  spawnFn = (cmd, args) => {
              let proc

              spawnFn.calls.push(args)
              proc = new EventEmitter()
              proc.stdout = new EventEmitter()
              proc.stderr = new EventEmitter()
              proc.kill = () => {}
              setImmediate(() => steps(args, proc))
              return proc
            }
  spawnFn.calls = []
  return spawnFn
}

tests = {}

test('containerRunning', 'a hung inspect times out and keeps the last state',
     async () => {
       let info, spawnFn

       spawnFn = fakeDocker((args, proc) => {
                              if (args[0] == 'inspect')
                                proc.stdout.emit('data', 'starting\n')
                            })
       info = await Server.containerRunning('box', spawnFn, 20)
       equal(info.timedOut, 1)
       equal(info.running, 0)
       equal(info.error, 'starting', 'the last state seen is kept')
       equal(spawnFn.calls.some(a => a[0] == 'stop'), true, 'the wedged container is still stopped')
     })

test('containerRunning', 'a container that never answers says no output',
     async () => {
       let info

       info = await Server.containerRunning('box', fakeDocker(() => {}), 20)
       equal(info.timedOut, 1)
       equal(Server.containerFailure(info, 20), 'docker inspect did not answer within 20ms (last: no output)')
     })

// The image bakes `skills/`, so a skill edit does not reach a Code buffer until
// the image is rebuilt. `create` runs `bin/oc-ensure` first, and these pin the
// properties that make that safe rather than the build itself.
//
// There is deliberately no timeout: waiting for an up-to-date image is the point,
// and both outcomes are still reported. The case that made a bound attractive --
// a wedged build hanging the chat -- is a wedged docker daemon, which hangs every
// other docker call in the module too.
test('ensureImage', 'a build that finishes is a success',
     async () => {
       let res, spawnFn

       spawnFn = fakeDocker((args, proc) => {
                              proc.emit('close', 0)
                            })
       res = await Server.ensureImage({}, spawnFn)
       equal(res.ok, 1)
       equal(spawnFn.calls.length, 1, 'it runs the ensure script exactly once')
     })

// A failed build is reported, not swallowed, and the spawn still happens: a chat
// on the previous image is better than no chat, and the log says which image it
// is. (A *successful* build is never skipped -- see the wiring test.)
test('ensureImage', 'a failed build reports itself and does not throw',
     async () => {
       let logs, res, spawnFn

       logs = []
       spawnFn = fakeDocker((args, proc) => {
                              proc.stderr.emit('data', 'docker build failed\n')
                              proc.emit('close', 1)
                            })
       res = await Server.ensureImage({ send: e => logs.push(e.log) }, spawnFn)
       equal(res.ok, 0)
       equal(res.why, 'exit 1')
       equal(logs.join('').includes('docker build failed'), true, 'the output reaches the user')
     })

test('ensureImage', 'create rebuilds before it spawns a container',
     async () => {
       let calls, dir

       calls = []
       // The worktree dir is derived from the user's home by default, which a
       // test must not write into; give it one it owns.
       dir = Fs.mkdtempSync(Path.join(Os.tmpdir(), 'bred-code-wiring-'))
       try {
         await Server.create({ bufferID: 'test-wiring',
                               workingDir: '/tmp',
                               workspaceID: 'test-wiring',
                               worktreeDir: dir,
                               timeout: 50,
                               buildTimeout: 50,
                               spawnFn: (cmd, args) => {
                                          let proc

                                          calls.push(cmd + ' ' + (args || []).join(' '))
                                          proc = new EventEmitter()
                                          proc.stdout = new EventEmitter()
                                          proc.stderr = new EventEmitter()
                                          proc.kill = () => {}
                                          setImmediate(() => proc.emit('close', 1))
                                          return proc
                                        } })
       }
       catch {
         // The container spawn itself fails on the fake; only the order matters.
       }
       try {
         equal((calls[ 0 ] || '').trim().endsWith('/bin/oc-ensure'), true,
               'the build is the first thing it does: ' + JSON.stringify(calls))
         // The fake has to cover the container spawn too: on a machine with
         // docker, the real one started a container named for the test and its
         // logs follower called a `send` the spec did not have.
         equal(calls.some(c => c.startsWith('docker run ')), true,
               'the container spawn is the same seam, so no real container starts: ' + JSON.stringify(calls))
       }
       finally {
         Fs.rmSync(dir, { recursive: true, force: true })
       }
     })

test('ensureImage', 'a script that cannot start is reported',
     async () => {
       let res, spawnFn

       spawnFn = () => {
                   let proc

                   proc = new EventEmitter()
                   proc.stdout = new EventEmitter()
                   proc.stderr = new EventEmitter()
                   proc.kill = () => {}
                   setImmediate(() => proc.emit('error', new Error('spawn ENOENT')))
                   return proc
                 }
       res = await Server.ensureImage({}, spawnFn)
       equal(res.ok, 0)
       equal(res.why, 'spawn ENOENT')
     })

test('containerFailure', 'a timeout names the wait and the last state',
     () => {
       let msg

       msg = Server.containerFailure({ timedOut: 1, running: 0, state: '', error: 'starting' }, 5000)
       equal(msg.includes('5000ms'), true, 'names the wait')
       equal(msg.includes('starting'), true, 'names the last state')
       equal(msg.includes('exited'), false, 'does not blame the container')
     })

test('containerRunning', 'an exited container reports its state, not a timeout',
     async () => {
       let info, spawnFn

       spawnFn = fakeDocker((args, proc) => {
                              if (args[0] == 'inspect') {
                                proc.stdout.emit('data', 'exited\n')
                                proc.emit('close', 0)
                              }
                            })
       info = await Server.containerRunning('box', spawnFn, 20)
       equal(info.running, 0)
       equal(info.timedOut, 0)
       equal(info.state, 'exited')
       equal(Server.containerFailure(info), 'docker container not running during health check (state: exited)')
     })

test('containerRunning', 'a running container resolves as running',
     async () => {
       let info, spawnFn

       spawnFn = fakeDocker((args, proc) => {
                              if (args[0] == 'inspect') {
                                proc.stdout.emit('data', 'running\n')
                                proc.emit('close', 0)
                              }
                            })
       info = await Server.containerRunning('box', spawnFn, 20)
       equal(info.running, 1)
       equal(info.timedOut, 0)
       equal(Server.containerFailure(info), 'docker container not running during health check (state: running)')
     })

test('containerRunning', 'a failed inspect keeps the docker error',
     async () => {
       let info, spawnFn

       spawnFn = fakeDocker((args, proc) => {
                              if (args[0] == 'inspect') {
                                proc.stderr.emit('data', 'Error: No such object: box\n')
                                proc.emit('close', 1)
                              }
                            })
       info = await Server.containerRunning('box', spawnFn, 20)
       equal(info.running, 0)
       equal(info.timedOut, 0)
       equal(info.error, 'Error: No such object: box')
       equal(Server.containerFailure(info).includes('No such object'), true)
       equal(Server.containerFailure(info).includes('exited'), false)
     })

test('containerRunning', 'a spawn failure is an inspect failure, not an exit',
     async () => {
       let info

       info = await Server.containerRunning('box',
                                            fakeDocker((args, proc) => {
                                                         if (args[0] == 'inspect')
                                                           proc.emit('error', new Error('spawn docker ENOENT'))
                                                       }),
                                            20)
       equal(info.running, 0)
       equal(info.state, '')
       equal(info.error, 'spawn docker ENOENT')
       equal(Server.containerFailure(info), 'docker inspect failed during health check: spawn docker ENOENT')
     })

// The outer health check bound said only "docker health check timed out": no
// server, no wait, and "docker" even for a server attached by URL.
test('healthTimeoutMessage', 'names the wait, the container and the url',
     () => {
       let msg

       msg = Server.healthTimeoutMessage('http://127.0.0.1:32768', 5000, 'bred-code-1-2')
       equal(msg, 'health check timed out after 5000ms: container bred-code-1-2 at http://127.0.0.1:32768 did not answer')
     })

test('healthTimeoutMessage', 'an external server is not called a container',
     () => {
       let msg

       msg = Server.healthTimeoutMessage('http://127.0.0.1:4096', 5000, '')
       equal(msg.includes('external server'), true)
       equal(msg.includes('container'), false, 'there is no container')
       equal(msg.includes('docker'), false, 'nothing docker was involved')
     })

test('healthCheck', 'a timeout rejects with what it waited on',
     async () => {
       let err

       try {
         // The first attempt is a second away, so the bound expires before any
         // connection is made: this needs no server and no docker.
         await Server.healthCheck('http://127.0.0.1:1', 50, 'box', () => {})
       }
       catch (e) {
         err = e
       }
       equal(err?.message.includes('50ms'), true, 'names the bound that expired')
       equal(err?.message.includes('http://127.0.0.1:1'), true, 'names the server that was waited on')
       equal(err?.message.includes('box'), true, 'names the container')
       equal(err?.message.includes('docker'), false, 'does not blame a docker inspect that never ran')
     })

// The container must run in the host's zone, or `date` and git stamps inside it
// disagree with the tool that started it.
function runArgs
(tz, mounts, added) {
  return Server.dockerRunArgs({ name: 'bred-code-x',
                                workingDir: '/home/matt/src/bred',
                                dataDir: '/home/matt/.local/state/bred/code-data-x',
                                authPath: '/home/matt/.local/share/opencode/auth.json',
                                mounts: mounts || [],
                                added,
                                worktreeDir: '/home/matt/worktrees/w',
                                workspaceID: 'w',
                                password: 'pw',
                                config: {},
                                tz })
}

test('dockerRunArgs', 'passes the timezone to the container',
     () => {
       let args

       args = runArgs('Africa/Johannesburg')
       equal(args.includes('TZ=Africa/Johannesburg'), true, 'the zone reaches the container')
     })

test('dockerRunArgs', 'passes no TZ when the zone is unknown',
     () => {
       let args

       args = runArgs('')
       equal(args.some(a => a.startsWith('TZ=')), false, 'no empty TZ= is passed')
     })

test('dockerRunArgs', 'an added mount is mounted when selected',
     () => {
       let args

       args = runArgs('', [ '/tmp' ], [ '/tmp' ])
       equal(args.includes('/tmp:/tmp'), true)
     })

// docker reads the image name as the first argument that is not a flag, so an
// -e after it would be handed to the container's command instead.
test('dockerRunArgs', 'every environment goes before the image name',
     () => {
       let args, imageAt

       args = runArgs('Africa/Johannesburg')
       imageAt = args.indexOf('opencode-bred')
       equal(imageAt > 0, true, 'the image is named')
       equal(args.slice(imageAt).some(a => a == '-e'), false, 'no -e after the image')
       equal(args[imageAt - 1], 'TZ=Africa/Johannesburg', 'the zone is the last env set')
     })

// Docker's published ports bypass UFW, so a bare `-p 4096` puts the Code
// server on every interface (LAN, and the mesh once h is reachable remotely).
test('dockerRunArgs', 'publishes the port on loopback only',
     () => {
       let args, at

       args = runArgs('')
       at = args.indexOf('-p')
       equal(at > 0, true, 'the port is published')
       equal(args[at + 1], '127.0.0.1::4096', 'a random host port bound to loopback')
     })

// `bin/code-diag` is the one implementation of the probes, and a diagnosis from
// the buffer has to be the one a person can repeat by hand against the same
// container name -- so what matters here is that the name is passed through, the
// verdict is the script's own last word, and nothing about it can hang a startup
// that has already failed.
test('diag', 'the verdict is the script\'s, and the name is passed through',
     async () => {
       let res, spawnFn

       spawnFn = fakeDocker((args, proc) => {
                              proc.stdout.emit('data', 'container  bred-code-1-13\nverdict    port\n')
                              proc.emit('close', 0)
                            })
       res = await Server.diag('bred-code-1-13', spawnFn)
       equal(res.verdict, 'port', 'the last verdict line wins')
       equal(res.text.includes('container  bred-code-1-13'), true, 'the text is kept: ' + res.text)
       equal(spawnFn.calls[ 0 ][ 0 ], 'bred-code-1-13', 'the container name is the argument')
     })

test('diag', 'no container name is answered without spawning anything',
     async () => {
       let res, spawnFn

       spawnFn = fakeDocker(() => {})
       res = await Server.diag('', spawnFn)
       equal(res.verdict, 'unknown')
       equal(spawnFn.calls.length, 0)
     })

// The failure path must not become a second failure: a wedged daemon makes the
// probe hang, and the answer after it is "unknown" plus what was printed.
test('diag', 'a probe that never finishes is stopped and says so',
     async () => {
       let res

       res = await Server.diag('box', fakeDocker((args, proc) => {
                                                   proc.stdout.emit('data', 'container  box\n')
                                                 }), 20)
       equal(res.verdict, 'unknown')
       equal(res.text.includes('did not finish in 20ms'), true, res.text)
     })

test('diag', 'a script that cannot be spawned is a missing paragraph, not a throw',
     async () => {
       let res, spawnFn

       spawnFn = () => {
                   let proc

                   proc = new EventEmitter()
                   proc.stdout = new EventEmitter()
                   proc.stderr = new EventEmitter()
                   proc.kill = () => {}
                   setImmediate(() => proc.emit('error', new Error('no such file')))
                   return proc
                 }
       res = await Server.diag('box', spawnFn)
       equal(res.verdict, 'unknown')
       equal(res.text, 'code-diag: no such file')
     })

// An OOM kill is a SIGKILL, so neither a closed buffer nor a quit gets to stop
// anything: the name of a container is the only record of which bred made it,
// and the pid in it is gone. Reading it back is what makes the leftovers
// collectable at all.
test('ownerPid', 'a buffer container names the bred that made it',
     () => {
       equal(Server.ownerPid('bred-code-4242-17'), 4242)
       equal(Server.ownerPid('bred-code-4242-a1'), 4242, 'a buffer id with dashes')
     })

test('ownerPid', 'the tui container from bin/code names its shell',
     () => {
       equal(Server.ownerPid('bred-code-tui-4242'), 4242)
     })

test('ownerPid', 'a name from something else is not ours',
     () => {
       equal(Server.ownerPid('opencode-bred'), 0)
       equal(Server.ownerPid('some-other-box'), 0)
       equal(Server.ownerPid('bred-code-'), 0, 'no pid')
       equal(Server.ownerPid('bred-code-abc-1'), 0, 'a pid that is not a number')
     })

test('staleNames', 'only a container whose owner is gone is reclaimed',
     () => {
       let names, alive

       alive = pid => (pid == 4242) ? 1 : 0
       names = [ 'bred-code-4242-1',
                 'bred-code-999999-2',
                 'bred-code-tui-999999',
                 'opencode-bred',
                 'bred-code-' ]
       deepEqual(Server.staleNames(names, alive),
                 [ 'bred-code-999999-2', 'bred-code-tui-999999' ])
     })

test('reapStale', 'one docker ps, then a removal per dead owner',
     async () => {
       let res, spawnFn

       spawnFn = fakeDocker((args, proc) => {
                              if (args[0] == 'ps')
                                proc.stdout.emit('data', 'bred-code-1-mine\nbred-code-2-theirs\nbroken\n')
                              proc.emit('close', 0)
                            })
       res = await Server.reapStale({ spawnFn, alive: pid => (pid == 1) ? 1 : 0 })
       deepEqual(res.reaped, [ 'bred-code-2-theirs' ])
       equal(spawnFn.calls.filter(a => a[0] == 'ps').length, 1, 'one listing')
       deepEqual(spawnFn.calls.filter(a => a[0] == 'rm'),
                 [ [ 'rm', '-f', 'bred-code-2-theirs' ] ])
     })

test('reapStale', 'a ps that fails reaps nothing and says why',
     async () => {
       let res

       res = await Server.reapStale({ spawnFn: fakeDocker((args, proc) => {
                                                                 proc.stderr.emit('data', 'daemon down')
                                                                 proc.emit('close', 1)
                                                               }) })
       deepEqual(res.reaped, [])
       equal(res.why.includes('daemon down'), true, res.why)
     })

test('reapStale', 'a ps that never answers is killed, and reaps nothing',
     async () => {
       let res

       res = await Server.reapStale({ spawnFn: fakeDocker(() => {}), timeout: 20 })
       deepEqual(res.reaped, [])
       equal(res.why.includes('did not answer within 20ms'), true, res.why)
     })

// A leftover is only usefully identifiable on the host if `docker ps` says whose
// it is, and the label is the half a person can read without parsing the name.
test('dockerRunArgs', 'labels the container with the bred that made it',
     () => {
       let args

       args = runArgs('')
       equal(args.includes('bred.code=1'), true, 'a person can see it is bred\'s')
       equal(args.includes('bred.pid=' + process.pid), true, 'and which bred')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
