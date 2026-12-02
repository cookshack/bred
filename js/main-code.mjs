import * as Server from './main-code-server.mjs'
import * as Config from './main-code-config.mjs'
import * as Mounts from './main-code-mounts.mjs'
import * as Search from './main-code-search.mjs'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import { d } from './main-log.mjs'

let servers

servers = new Map()

export
function init
() {
  d('CODE init')
  servers = new Map()
}

function basicAuth
(password) {
  return 'Basic ' + Buffer.from('opencode:' + password).toString('base64')
}

export
async function onSpawn
(e, ch, args) {
  let [ bufferID, workingDir, statusCh, mounts, workspaceID ] = args
  let external, name

  external = process.env.BRED_OC_SERVER_URL
  name = external ? '' : Server.containerName(bufferID)
  // Stable for the session's life (reopening passes the one stored in its
  // metadata), so the agent's worktrees survive a restart instead of moving to
  // a new root keyed by the app pid and buffer id.
  workspaceID = workspaceID || randomUUID()

  d('CODE spawn ' + bufferID + ' in ' + workingDir + ' workspace ' + workspaceID)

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
                                   send: msg => e.sender.send(statusCh, msg),
                                   config: Config.build(mounts, workingDir) })

    servers.set(bufferID, server)
    e.sender.send(ch, { url: server.url,
                        containerName: server.containerName || name,
                        containerID: server.containerID,
                        workspaceID: server.workspaceID || workspaceID,
                        worktreeRoot: server.worktreeRoot || '',
                        auth: server.password ? basicAuth(server.password) : process.env.BRED_OC_SERVER_AUTH })
  }
  catch (err) {
    d('CODE spawn failed: ' + err.message)
    e.sender.send(ch, { err: { message: 'Failed to start server: ' + err.message } })
  }
}

export
function onClose
(e, args) {
  let [ bufferID ] = args
  let server

  server = servers.get(bufferID)

  d('CODE close ' + bufferID)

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

  d('CODE diag ' + name)
  return Server.diag(name).then(res => {
                                  if (res.text)
                                    d('CODE diag says:\n' + res.text)
                                  return { verdict: res.verdict, lines: res.text.split('\n') }
                                })
}

export
function onSearchSessions
(e, args) {
  let [ dir, search ] = args

  return Search.search(dir, search)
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
  let [ workingDir ] = args

  return Mounts.candidateList(workingDir)
}

export
function closeAll
() {
  d('CODE closing ' + servers.size + ' servers')

  for (let [ bufferID, server ] of servers) {
    d('CODE closing server for buffer ' + bufferID)
    server.close()
  }

  servers = new Map()
}
