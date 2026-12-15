import * as Server from './main-code-server.mjs'
import * as Config from './main-code-config.mjs'
import * as Mounts from './main-code-mounts.mjs'
import * as Search from './main-code-search.mjs'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'

let servers

servers = new Map()

export
function init
() {
  servers = new Map()
}

function basicAuth
(password) {
  return 'Basic ' + Buffer.from('opencode:' + password).toString('base64')
}

export
async function onSpawn
(e, ch, args) {
  let [ bufferID, workingDir, statusCh, mounts, workspaceID, added ] = args
  let external, name

  external = process.env.BRED_OC_SERVER_URL
  name = external ? '' : Server.containerName(bufferID)
  // Stable for the session's life (reopening passes the one stored in its
  // metadata), so the agent's worktrees survive a restart instead of moving to
  // a new root keyed by the app pid and buffer id.
  workspaceID = workspaceID || randomUUID()

  e.sender.send(statusCh, { containerName: name,
                            workspaceID,
                            worktreeRoot: name ? Mounts.worktreeRoot(process.env.HOME, workspaceID) : '' })

  try {
    let server

    //provider: { openrouter: { options: { provider: { sort: 'throughput' } } } }, // nitro, maybe expensive
    server = await Server.create({ hostname: '127.0.0.1',
                                   bufferID,
                                   workingDir,
                                   workspaceID,
                                   mounts,
                                   added,
                                   send: msg => e.sender.send(statusCh, msg),
                                   config: Config.build(mounts, workingDir, added) })

    servers.set(bufferID, server)
    e.sender.send(ch, { url: server.url,
                        containerName: server.containerName || name,
                        containerID: server.containerID,
                        workspaceID: server.workspaceID || workspaceID,
                        worktreeRoot: server.worktreeRoot || '',
                        auth: server.password ? basicAuth(server.password) : process.env.BRED_OC_SERVER_AUTH })
  }
  catch (err) {
    e.sender.send(ch, { err: { message: 'Failed to start server: ' + err.message } })
  }
}

export
function onClose
(e, args) {
  let [ bufferID ] = args
  let server

  server = servers.get(bufferID)

  if (server) {
    server.close()
    servers.delete(bufferID)
  }
  return {}
}

// The container's account of a failed startup, asked before `code.close` takes it
// away. A buffer knows the container's name (it printed it), not its buffer id and
// not its port, so the name is the argument and the script resolves the rest.
export
function onDiag
(e, args) {
  let [ name ] = args

  return Server.diag(name).then(res => {
                                  return { verdict: res.verdict, lines: res.text.split('\n') }
                                })
}

export
function onSearchSessions
(e, args) {
  let [ dir, search ] = args

  return Search.search(dir, search)
}

// The Code Sessions list itself: the store's rows, newest first, each with its
// first prompt, read in main rather than asked of a code server. Opening the
// list used to spawn one for data that is on disk.
export
function onListSessions
(e, args) {
  let [ dir, showSubagents ] = args

  return Search.listSessions(dir, showSubagents)
}

// opencode stores one entry per provider id in auth.json, with an api key
// under `.key` for api providers (oauth providers keep a different shape).
function getAuthKey
(providerId) {
  let file, json

  file = process.env.HOME + '/.local/share/opencode/auth.json'
  try {
    json = JSON.parse(fs.readFileSync(file, 'utf8'))
  }
  catch {
    return ''
  }
  return json[providerId]?.key || ''
}

async function billingGet
(path, key) {
  let res, text

  res = await fetch('https://api.commandcode.ai' + path,
                    { headers: { Authorization: 'Bearer ' + key },
                      signal: AbortSignal.timeout(5000) })
  text = await res.text()
  if (res.ok == 0)
    return { err: 'HTTP ' + res.status }
  return { data: JSON.parse(text) }
}

async function syntheticGet
(path, key) {
  let res, text

  res = await fetch('https://api.synthetic.new' + path,
                    { headers: { Authorization: 'Bearer ' + key,
                                 Accept: 'application/json' },
                      signal: AbortSignal.timeout(5000) })
  text = await res.text()
  if (res.ok == 0)
    return { err: 'HTTP ' + res.status }
  return { data: JSON.parse(text) }
}

// Command Code's alpha billing endpoints, the same ones the cmd CLI uses.
// Undocumented, so the caller treats any error as "show nothing".
async function goatUsage
() {
  let key

  key = getAuthKey('goat')
  if (key.length == 0)
    return { err: 'no goat key' }

  try {
    let credits, subs

    credits = await billingGet('/alpha/billing/credits', key)
    if (credits.err)
      return credits
    subs = await billingGet('/alpha/billing/subscriptions', key)
    return { provider: 'goat',
             credits: credits.data,
             planId: subs.data?.data?.planId || '',
             periodEnd: subs.data?.data?.currentPeriodEnd || '' }
  }
  catch (err) {
    return { err: err.message }
  }
}

// The quota endpoint is documented, free, and does not draw on the plan. One
// call answers with the weekly pool and the next regen tick; the caller reads
// `planWeeklyLimit` (older accounts spell it `weeklyTokenLimit`).
async function syntheticUsage
() {
  let key

  key = getAuthKey('synthetic')
  if (key.length == 0)
    return { err: 'no synthetic key' }

  try {
    let res

    res = await syntheticGet('/v2/quotas', key)
    if (res.err)
      return res
    return { provider: 'synthetic', quotas: res.data }
  }
  catch (err) {
    return { err: err.message }
  }
}

// Whatever the buffer's provider can say about the plan's remaining budget.
// An unknown provider returns nothing, and the renderer draws no usage.
export
async function onUsage
(e, args) {
  let provider

  provider = args?.[0]
  if (provider == 'synthetic')
    return syntheticUsage()
  if (provider == 'goat')
    return goatUsage()
  return {}
}

export
function onMounts
(e, args) {
  let [ workingDir, added ] = args

  return Mounts.candidateList(workingDir, undefined, undefined, added)
}

// Sweep the containers of bred runs that are gone. Called at startup and on an
// interval: `--rm` removes a container only when it exits, so a bred killed
// without quitting leaves one live server per open buffer behind, and nothing
// else would ever stop them.
export
async function reapStale
() {
  let res

  res = await Server.reapStale()
  if (res.reaped.length)
    console.log('CO reaped ' + res.reaped.length + ' orphaned container(s): ' + res.reaped.join(' '))
  else if (res.why)
    console.log('CO reap skipped: ' + res.why)
  return res
}

// Resolves when every container has been stopped, or after stopTimeout, so the
// quit that triggered it waits for the stop instead of racing it. `docker stop`
// is a child process, and the app exiting underneath it used to abandon the
// stop it had just issued.
let stopTimeout

stopTimeout = 5000

export
function closeAll
() {
  let all

  all = []

  for (let [ , server ] of servers)
    all.push(server.close())

  servers = new Map()

  return new Promise(resolve => {
                       let timer

                       timer = setTimeout(() => {
                                            console.log('CO stop did not finish within ' + stopTimeout + 'ms')
                                            resolve()
                                          }, stopTimeout)
                       Promise.all(all).then(() => {
                                               clearTimeout(timer)
                                               resolve()
                                             })
                     })
}
