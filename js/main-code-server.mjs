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

async function spawnDocker
(spec) {
  let name, workingDir, config, dockerTimeout, healthTimeout, authPath, args, dataDir, password, worktreeDir, workspaceID

  spec = spec || {}
  name = containerName(spec.bufferID)
  workingDir = spec.workingDir
  workingDir || U.toss('workingDir required')
  (workingDir.at(0) == '/') || U.toss('workingDir must be absolute: ' + workingDir)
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

  await removeContainer(name)

  args = []
  args.push('run', '-d', '--rm', '--name', name, '-p', '4096', ...Mounts.argList(workingDir, dataDir, authPath, spec.mounts, undefined, undefined, worktreeDir), '-e', 'BRED_WORKTREE_ROOT=' + worktreeDir, '-e', 'BRED_WORKSPACE=' + workspaceID, '-e', 'EXA_API_KEY', '-e', 'OPENCODE_WEBSEARCH_PROVIDER=' + (process.env.OPENCODE_WEBSEARCH_PROVIDER || 'exa'), '-e', 'OPENCODE_ENABLE_EXA=' + (process.env.OPENCODE_ENABLE_EXA || 'true'), '-e', 'OPENCODE_LOG_LEVEL=' + (process.env.OPENCODE_LOG_LEVEL || 'DEBUG'), '-e', 'OPENCODE_PASSWORD=' + password, '-e', 'OPENCODE_CONFIG_CONTENT=' + JSON.stringify(config), 'opencode-bred', 'serve', '--hostname=0.0.0.0', '--port=4096')
  d('CODE SERVER docker: ' + args.join(' '))

  return new Promise((resolve, reject) => {
                       let proc, output, timedOut, dockerTimer

                       timedOut = 0
                       proc = spawn('docker', args)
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
                                                                           spec.send({ log: text })
                                                                           d('CO log: ' + text)
                                                                         })
                                              logsProc.stderr.on('data', chunk => {
                                                                           let text

                                                                           text = chunk.toString()
                                                                           spec.send({ log: text })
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
                                                    return healthCheck(url, healthTimeout, name, spec.send, password).then(async () => {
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
                                                     spec.send({ log: 'CO spawn failed: ' + err.message })
                                                     try {
                                                       let finalLogs

                                                       finalLogs = spawn('docker', [ 'logs', name ])
                                                       finalLogs.stdout.on('data',
                                                                           chunk => {
                                                                             spec.send({ log: chunk.toString() })
                                                                             d('CO final log: ' + chunk.toString())
                                                                           })
                                                       finalLogs.stderr.on('data',
                                                                           chunk => {
                                                                             spec.send({ log: chunk.toString() })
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
// Bounded, because a build must never wedge the ability to open a chat: a
// timeout kills the build and the spawn goes ahead with whatever image exists.
// The failure is reported rather than swallowed, so a stale skill is visible.
export
function ensureImage
(spec, timeout, spawnFn) {
  return new Promise(resolve => {
                       let dir, proc, timer, settled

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
                       timer = setTimeout(() => {
                                            if (settled)
                                              return
                                            settled = 1
                                            try {
                                              proc.kill('SIGTERM')
                                            }
                                            catch {
                                            }
                                            spec?.send?.({ log: 'oc-ensure: timed out after ' + timeout + 'ms' })
                                            resolve({ ok: 0, why: 'timed out' })
                                          }, timeout)
                       proc.on('error', err => {
                                          if (settled)
                                            return
                                          settled = 1
                                          clearTimeout(timer)
                                          spec?.send?.({ log: 'oc-ensure: ' + err.message })
                                          resolve({ ok: 0, why: err.message })
                                        })
                       proc.on('close', code => {
                                          if (settled)
                                            return
                                          settled = 1
                                          clearTimeout(timer)
                                          resolve({ ok: code ? 0 : 1, why: code ? 'exit ' + code : '' })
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
  built = await ensureImage(spec, spec?.buildTimeout || 600000, spec?.spawnFn)
  if (built.ok == 0)
    d('CO image not rebuilt: ' + built.why)

  return spawnDocker(spec)
}
