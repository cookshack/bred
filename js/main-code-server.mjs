import http from 'node:http'
import fs from 'node:fs'
import Path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { randomBytes } from 'node:crypto'
import * as U from './common-util.mjs'
import * as Mounts from './main-code-mounts.mjs'
import { d } from './main-log.mjs'

import { resolveDataDir } from './main-oc-data.mjs'
import { resolveTz } from './main-oc-tz.mjs'

export
function containerName
(bufferID) {
  return 'bred-code-' + process.pid + '-' + bufferID
}

// A container left behind by an earlier spawn (a wedged server, or a close that
// has not finished stopping) would block the run with a name clash, so clear the
// name first. Names are per app run and buffer, so this is a no-op normally.
function removeContainer
(name) {
  return new Promise(resolve => {
                       let proc

                       proc = spawn('docker', [ 'rm', '-f', name ])
                       proc.on('close', () => resolve())
                       proc.on('error', () => resolve())
                     })
}

let inspectTimeout

inspectTimeout = 5000

// Docker inspect can hang (a wedged daemon) but it must not stall the spawn, so
// give up after inspectTimeout. Resolve with what was learned instead of a bare
// boolean: a timeout, an exited container and a failed inspect all used to look
// the same to the caller, which then blamed the container for exiting.
export
function containerRunning
(name, spawnFn, timeout) {
  return new Promise(resolve => {
                       let proc, output, timer, settled

                       function finish
                       (result) {
                         if (settled)
                           return
                         settled = 1
                         clearTimeout(timer)
                         resolve(result)
                       }

                       function lastWord
                       () {
                         return output.trim() || 'no output'
                       }

                       settled = 0
                       spawnFn = spawnFn || spawn
                       timeout = timeout || inspectTimeout
                       output = ''

                       proc = spawnFn('docker', [ 'inspect', '--format={{.State.Status}}', name ])

                       timer = setTimeout(() => {
                                            spawnFn('docker', [ 'stop', name ])
                                            finish({ timedOut: 1,
                                                     running: 0,
                                                     state: '',
                                                     error: lastWord() })
                                          }, timeout)

                       proc.stdout.on('data', chunk => {
                                                output += chunk.toString()
                                              })
                       proc.stderr.on('data', chunk => {
                                                output += chunk.toString()
                                              })
                       proc.on('close', code => {
                                          if (code) {
                                            finish({ timedOut: 0,
                                                     running: 0,
                                                     state: '',
                                                     error: lastWord() })
                                            return
                                          }
                                          finish({ timedOut: 0,
                                                   running: output.trim() == 'running' ? 1 : 0,
                                                   state: output.trim(),
                                                   error: '' })
                                        })
                       proc.on('error', err => {
                                          finish({ timedOut: 0,
                                                   running: 0,
                                                   state: '',
                                                   error: err.message })
                                        })
                     })
}

export
function containerFailure
(info, timeout) {
  timeout = timeout || inspectTimeout
  if (info.timedOut)
    return 'docker inspect did not answer within ' + timeout + 'ms (last: ' + info.error + ')'
  if (info.state)
    return 'docker container not running during health check (state: ' + info.state + ')'
  return 'docker inspect failed during health check: ' + info.error
}

function containerPort
(name) {
  return new Promise((resolve, reject) => {
                       let proc, output, timedOut, timer

                       timedOut = 0
                       proc = spawn('docker', [ 'port', name, '4096' ])
                       output = ''

                       timer = setTimeout(() => {
                                            timedOut = 1
                                            reject(new Error('docker port timed out'))
                                          }, 5000)

                       proc.stdout.on('data', chunk => {
                                                output += chunk.toString()
                                              })
                       proc.stderr.on('data', chunk => {
                                                output += chunk.toString()
                                              })
                       proc.on('close', code => {
                                          let match, lines, line

                                          clearTimeout(timer)
                                          if (timedOut)
                                            return
                                          if (code) {
                                            reject(new Error('docker port failed with code ' + code + ': ' + output))
                                            return
                                          }
                                          lines = output.trim().split('\n')
                                          line = lines.find(l => /\d+\.\d+\.\d+\.\d+:/.test(l)) || lines[0]
                                          match = line.match(/:(\d+)/)
                                          if (match)
                                            resolve(parseInt(match[1]))
                                          else
                                            reject(new Error('failed to parse docker port from: ' + output))
                                        })
                       proc.on('error', err => {
                                          if (timedOut)
                                            return
                                          clearTimeout(timer)
                                          reject(err)
                                        })
                     })
}

function basicAuth
(password) {
  return 'Basic ' + Buffer.from('opencode:' + password).toString('base64')
}

// The outer bound of the health check, as opposed to containerFailure which
// reports a failed state check. Name what was waited on and for how long: the
// old text said only "docker health check timed out", which does not say which
// server, and blames docker even when the server was attached by URL and no
// container is involved (cName is empty then).
export
function healthTimeoutMessage
(url, timeout, cName) {
  return 'health check timed out after ' + timeout + 'ms: ' +
         (cName ? 'container ' + cName : 'external server') +
         ' at ' + url + ' did not answer'
}

export
function healthCheck
(url, timeout, cName, send, password) {
  let start, ms, attempts, headers, lastErr

  start = Date.now()
  ms = 200
  attempts = 0
  headers = password ? { authorization: basicAuth(password) } : undefined

  d('CODE SERVER waiting for ' + url)
  send({ log: 'Waiting for server at ' + url })

  return new Promise((resolve, reject) => {
                       async function check
                       () {
                         let req

                         attempts++

                         if (Date.now() - start > timeout) {
                           let msg

                           msg = healthTimeoutMessage(url, timeout, cName)
                           // The last connection error says more than "did not
                           // answer": a refused port and a wedged server time
                           // out the same way but send the reader elsewhere.
                           if (lastErr)
                             msg += ' (last error: ' + lastErr + ')'
                           d('CODE SERVER ' + msg)
                           reject(new Error(msg))
                           return
                         }

                         if (cName && attempts % 10 == 0) {
                           let info

                           info = await containerRunning(cName)
                           if (info.running == 0) {
                             reject(new Error(containerFailure(info, inspectTimeout)))
                             return
                           }
                         }

                         req = http.get(url + '/api/info', { headers }, res => {
                                                                          if (res.statusCode == 200) {
                                                                            res.resume()
                                                                            d('CODE SERVER healthy ' + url)
                                                                            resolve()
                                                                            return
                                                                          }
                                                                          res.resume()
                                                                          setTimeout(check, ms)
                                                                        })
                         req.setTimeout(2000, () => {
                                                req.destroy()
                                                setTimeout(check, ms)
                                              })
                         req.on('error', err => {
                                           lastErr = err.message
                                           if (attempts == 1 || attempts % 50 == 0)
                                             d('CODE SERVER health check error: ' + err.message)
                                           setTimeout(check, ms)
                                         })
                       }
                       setTimeout(check, 1000)
                     })
}

function readAuthKeys
() {
  let file, json, out

  file = process.env.HOME + '/.local/share/opencode/auth.json'
  out = []
  try {
    json = JSON.parse(fs.readFileSync(file, 'utf8'))
  }
  catch {
    return out
  }
  Object.keys(json).forEach(id => {
                              let value

                              value = json[id]
                              if (value && value.type == 'api' && value.key)
                                out.push([ id, value.key ])
                            })
  return out
}

// Fresh per-dir databases do not import the legacy auth.json credentials, so
// seed them through the server's own API. The id is stable per integration; a
// re-run after one key rotated must not leave the first-seeded key in the DB,
// so a 409 conflict drops the stale credential and re-posts the new value.
async function seedCredentials
(url, password) {
  let keys, i

  keys = readAuthKeys()
  for (i = 0; i < keys.length; i++) {
    let id, headers

    id = 'cred_legacy_' + keys[i][0].replace(/[^a-zA-Z0-9._-]/g, '_')
    headers = { 'content-type': 'application/json' }
    if (password)
      headers.authorization = basicAuth(password)
    try {
      let res

      // A wedged server must not stall the spawn forever: the seed is a nicety,
      // not a reason to leave the buffer on 'Spawning docker...'.
      res = await fetch(url + '/api/credential', { method: 'POST',
                                                   headers,
                                                   signal: AbortSignal.timeout(10000),
                                                   body: JSON.stringify({ id,
                                                                          integrationID: keys[i][0],
                                                                          label: 'API key',
                                                                          value: { type: 'key', key: keys[i][1] } }) })
      if (res.status == 409) {
        await fetch(url + '/api/credential/' + encodeURIComponent(id),
                    { method: 'DELETE',
                      headers,
                      signal: AbortSignal.timeout(10000) })
        res = await fetch(url + '/api/credential', { method: 'POST',
                                                     headers,
                                                     signal: AbortSignal.timeout(10000),
                                                     body: JSON.stringify({ id,
                                                                            integrationID: keys[i][0],
                                                                            label: 'API key',
                                                                            value: { type: 'key', key: keys[i][1] } }) })
      }
      if (res.ok == 0)
        d('CODE SERVER credential seed failed for ' + keys[i][0] + ': ' + res.status)
    }
    catch (err) {
      d('CODE SERVER credential seed failed for ' + keys[i][0] + ': ' + err.message)
    }
  }
}

// The `docker run` arguments for a Code container. Extracted so the ordering
// that matters (every -e before the image name) can be checked without a docker
// daemon.
export
function dockerRunArgs
(o) {
  let args

  args = []
  args.push('run', '-d', '--rm', '--name', o.name, '-p', '4096')
  args.push(...Mounts.argList(o.workingDir, o.dataDir, o.authPath, o.mounts, undefined, undefined, o.worktreeDir))
  args.push('-e', 'BRED_WORKTREE_ROOT=' + o.worktreeDir)
  args.push('-e', 'BRED_WORKSPACE=' + o.workspaceID)
  args.push('-e', 'EXA_API_KEY')
  args.push('-e', 'OPENCODE_WEBSEARCH_PROVIDER=' + (process.env.OPENCODE_WEBSEARCH_PROVIDER || 'exa'))
  args.push('-e', 'OPENCODE_ENABLE_EXA=' + (process.env.OPENCODE_ENABLE_EXA || 'true'))
  args.push('-e', 'OPENCODE_LOG_LEVEL=' + (process.env.OPENCODE_LOG_LEVEL || 'DEBUG'))
  args.push('-e', 'OPENCODE_PASSWORD=' + o.password)
  args.push('-e', 'OPENCODE_CONFIG_CONTENT=' + JSON.stringify(o.config))
  // A container otherwise runs in the image's zone (Etc/UTC), so `date` and git
  // stamps in it would disagree with the host.
  if (o.tz.length)
    args.push('-e', 'TZ=' + o.tz)
  args.push('opencode-bred', 'serve', '--hostname=0.0.0.0', '--port=4096')
  return args
}

async function spawnDocker
(spec) {
  let name, workingDir, config, dockerTimeout, healthTimeout, authPath, args, dataDir, password, worktreeDir,
      workspaceID, tz, spawnFn, send

  spec = spec || {}
  // A spec need not carry `send`: `create` is called by tests with only a
  // `spawnFn`, and on a host with docker the logs follower then called
  // `spec.send` and a TypeError killed an unrelated test. The rest of this
  // module already tolerates a missing one, so this path should too.
  send = spec.send || (() => {})
  // The seam `ensureImage` takes for the same reason: a test that fakes the
  // build must not start a real container beside it.
  spawnFn = spec.spawnFn || spawn
  name = containerName(spec.bufferID)
  workingDir = spec.workingDir
  workingDir || U.toss('workingDir required')
  // An `if`, not `||`: a line starting with `(` continues the statement above,
  // so the guard line became part of the previous expression and never ran.
  if ((workingDir.at(0) == '/') == 0)
    U.toss('workingDir must be absolute: ' + workingDir)
  config = spec.config || {}
  dockerTimeout = 10000
  healthTimeout = spec.timeout || 30000
  authPath = process.env.HOME + '/.local/share/opencode/auth.json'
  dataDir = resolveDataDir(workingDir)
  password = randomBytes(24).toString('base64url')

  // The agent writes into this dir; because it is a host path mounted at the
  // same location, the user can browse the worktrees live while the agent works.
  // The workspace id keys the root, not the container: it is stable for the
  // session's life, so a restart lands the agent back in the same worktrees.
  workspaceID = spec.workspaceID || name
  worktreeDir = spec.worktreeDir || Mounts.worktreeRoot(process.env.HOME, workspaceID)
  fs.mkdirSync(worktreeDir, { recursive: true })
  tz = resolveTz()

  await removeContainer(name)

  args = dockerRunArgs({ name,
                         workingDir,
                         dataDir,
                         authPath,
                         mounts: spec.mounts,
                         worktreeDir,
                         workspaceID,
                         password,
                         config,
                         tz })
  d('CODE SERVER docker: ' + args.join(' '))

  return new Promise((resolve, reject) => {
                       let proc, output, timedOut, dockerTimer

                       timedOut = 0
                       proc = spawnFn('docker', args)
                       output = ''

                       dockerTimer = setTimeout(() => {
                                                  timedOut = 1
                                                  spawn('docker', [ 'stop', name ])
                                                  reject(new Error('Timeout waiting for docker run after ' + dockerTimeout + 'ms'))
                                                }, dockerTimeout)

                       proc.stdout.on('data', chunk => {
                                                output += chunk.toString()
                                              })

                       proc.stderr.on('data', chunk => {
                                                output += chunk.toString()
                                              })

                       proc.on('close', code => {
                                          let containerID, logsProc

                                          function stopLogFollower
                                          () {
                                            if (logsProc) {
                                              logsProc.kill()
                                              logsProc = undefined
                                            }
                                          }

                                          function stop
                                          () {
                                            stopLogFollower()
                                            d('CODE SERVER docker stop ' + name)
                                            spawn('docker', [ 'stop', name ])
                                          }

                                          clearTimeout(dockerTimer)

                                          if (timedOut)
                                            return

                                          if (code) {
                                            reject(new Error('docker run failed with code ' + code + ': ' + output))
                                            return
                                          }

                                          containerID = output.trim()

                                          if (containerID)
                                            try {
                                              logsProc = spawn('docker', [ 'logs', '-f', name ])
                                              logsProc.stdout.on('data', chunk => {
                                                                           let text

                                                                           text = chunk.toString()
                                                                           send({ log: text })
                                                                           d('CO log: ' + text)
                                                                         })
                                              logsProc.stderr.on('data', chunk => {
                                                                           let text

                                                                           text = chunk.toString()
                                                                           send({ log: text })
                                                                           d('CO log: ' + text)
                                                                         })
                                              logsProc.on('error', err => {
                                                                     d('CO logs proc error: ' + err.message)
                                                                   })
                                            }
                                            catch (ex) {
                                              d('CO logs spawn failed: ' + ex.message)
                                            }

                                          d('CODE SERVER docker container ' + containerID + ' fetching assigned port')

                                          containerPort(name)
                                            .then(hostPort => {
                                                    let url

                                                    url = 'http://127.0.0.1:' + hostPort

                                                    d('CODE SERVER docker container ' + containerID + ' on ' + url)
                                                    d('CODE SERVER running health check for ' + containerID + ' on ' + url)
                                                    return healthCheck(url, healthTimeout, name, send, password).then(async () => {
                                                                                                                        await seedCredentials(url, password)
                                                                                                                        return url
                                                                                                                      })
                                                  })
                                            .then(url => {
                                                    d('CODE SERVER docker container healthy: ' + containerID)
                                                    resolve({ url,
                                                              containerName: name,
                                                              containerID,
                                                              password,
                                                              workspaceID,
                                                              worktreeRoot: worktreeDir,
                                                              close: stop })
                                                  })
                                            .catch(err => {
                                                     d('CODE SERVER docker failed: ' + err.message)
                                                     send({ log: 'CO spawn failed: ' + err.message })
                                                     try {
                                                       let finalLogs

                                                       finalLogs = spawn('docker', [ 'logs', name ])
                                                       finalLogs.stdout.on('data',
                                                                           chunk => {
                                                                             send({ log: chunk.toString() })
                                                                             d('CO final log: ' + chunk.toString())
                                                                           })
                                                       finalLogs.stderr.on('data',
                                                                           chunk => {
                                                                             send({ log: chunk.toString() })
                                                                             d('CO final log: ' + chunk.toString())
                                                                           })
                                                       finalLogs.on('close',
                                                                    () => {
                                                                      stop()
                                                                      reject(err)
                                                                    })
                                                       finalLogs.on('error',
                                                                    () => {
                                                                      stop()
                                                                      reject(err)
                                                                    })
                                                     }
                                                     catch (ex) {
                                                       d('CO final logs spawn failed: ' + ex.message)
                                                       stop()
                                                       reject(err)
                                                     }
                                                   })
                                        })

                       proc.on('error', err => {
                                          if (timedOut)
                                            return
                                          clearTimeout(dockerTimer)
                                          reject(err)
                                        })
                     })
}

// The image bakes `skills/` (see docker/opencode/Dockerfile), so a skill edit on
// disk does not reach a Code buffer until the image is rebuilt. `bin/oc-ensure`
// is exactly that check -- it builds only when `docker/opencode/` is newer than
// `.oc-stamp`, and is a no-op otherwise -- and `bin/code`/`bin/codesh` already
// call it. The Code buffer did not, which meant a stale skill ran in every chat
// until someone remembered `make oc`. `oc-ensure`'s own comment says the Code
// server calls it; now it does.
//
// Not bounded: waiting for an up-to-date image is the point, and a chat opened on
// a stale one is worse than a chat that opened later. A build that fails or exits
// still resolves -- only a wedged process hangs, and a wedged docker daemon hangs
// every other docker call in this file too. The outcome is reported rather than
// swallowed, so a failure is visible instead of looking like a slow start.
export
function ensureImage
(spec, spawnFn) {
  return new Promise(resolve => {
                       let dir, proc, settled

                       // From this file, not from `app.getAppPath()`: a test imports
                       // this module without electron, and the checkout is the same
                       // either way.
                       dir = Path.join(Path.dirname(fileURLToPath(import.meta.url)), '..')
                       settled = 0
                       spawnFn = spawnFn || spawn
                       proc = spawnFn(dir + '/bin/oc-ensure', [],
                                      { cwd: dir, env: { ...process.env, BRED_ROOT: dir } })
                       proc.stdout?.on('data', chunk => spec?.send?.({ log: 'oc-ensure: ' + chunk.toString() }))
                       proc.stderr?.on('data', chunk => spec?.send?.({ log: 'oc-ensure: ' + chunk.toString() }))
                       proc.on('error', err => {
                                          if (settled)
                                            return
                                          settled = 1
                                          spec?.send?.({ log: 'oc-ensure: ' + err.message })
                                          resolve({ ok: 0, why: err.message })
                                        })
                       proc.on('close', code => {
                                          if (settled)
                                            return
                                          settled = 1
                                          resolve({ ok: code ? 0 : 1, why: code ? 'exit ' + code : '' })
                                        })
                     })
}

// What the container itself says about why it stopped answering.
//
// The three faults that look identical from bred -- the container exited, the
// published port died, the server's event loop blocked -- each send a reader
// somewhere different, and a failed startup used to close the container before
// anything asked. So the ask happens on the way out, and it is `bin/code-diag`:
// the same script a person runs, which keeps one implementation of the probes and
// means a diagnosis from the buffer can be repeated by hand against the same name.
//
// Bounded, because this runs where something is already wrong: a wedged daemon
// must not turn a failed startup into a hung one.
let diagTimeout

diagTimeout = 20000

export
function diag
(name, spawnFn, timeout) {
  return new Promise(resolve => {
                       let dir, proc, output, timer, settled

                       function finish
                       (result) {
                         if (settled)
                           return
                         settled = 1
                         clearTimeout(timer)
                         resolve(result)
                       }

                       settled = 0
                       output = ''
                       spawnFn = spawnFn || spawn
                       timeout = timeout || diagTimeout
                       dir = Path.join(Path.dirname(fileURLToPath(import.meta.url)), '..')

                       if ((name == undefined) || (name.length == 0)) {
                         finish({ verdict: 'unknown', text: 'code-diag: no container name' })
                         return
                       }

                       proc = spawnFn(dir + '/bin/code-diag', [ name ],
                                      { cwd: dir, env: { ...process.env, BRED_ROOT: dir } })
                       timer = setTimeout(() => {
                                            proc.kill()
                                            finish({ verdict: 'unknown',
                                                     text: output.trim() +
                                                           '\n          code-diag did not finish in ' +
                                                           timeout + 'ms' })
                                          }, timeout)
                       proc.stdout.on('data', chunk => {
                                                output += chunk.toString()
                                              })
                       proc.stderr.on('data', chunk => {
                                                output += chunk.toString()
                                              })
                       proc.on('error', err => finish({ verdict: 'unknown', text: 'code-diag: ' + err.message }))
                       proc.on('close', () => {
                                          let m

                                          m = output.match(/^verdict\s+(\S+)/m)
                                          finish({ verdict: m ? m[ 1 ] : 'unknown',
                                                   text: output.trimEnd() })
                                        })
                     })
}

export
async function create
(spec) {
  let url, built

  // Dev-only seam: attach to an already-running server instead of spawning a
  // container. Used to iterate against a scoped container we start by hand.
  url = process.env.BRED_OC_SERVER_URL
  if (url) {
    let send, password

    send = spec?.send || (() => {})
    password = process.env.BRED_OC_SERVER_PASSWORD
    send({ log: 'CO attaching to external server ' + url })
    await healthCheck(url, spec?.timeout || 30000, '', send, password)
    return { url,
             containerName: '',
             containerID: '',
             password,
             workspaceID: spec?.workspaceID || '',
             worktreeRoot: process.env.BRED_WORKTREE_ROOT || '',
             close: () => {} }
  }
  built = await ensureImage(spec, spec?.spawnFn)
  if (built.ok == 0)
    d('CO image not rebuilt: ' + built.why)

  return spawnDocker(spec)
}
