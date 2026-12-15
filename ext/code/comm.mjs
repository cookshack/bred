import * as Opt from '../../js/opt.mjs'
import * as U from '../../js/common-util.mjs'
import * as Tron from '../../js/tron.mjs'

import { OpenCode } from './lib/opencode/promise/index.js'
import * as Ui from './ui.mjs'
import * as Util from './util.mjs'

let pluginsTimeout, pluginsInterval

pluginsTimeout = 15000
pluginsInterval = 150

// opencode 2.4 activates a cold location's plugins in a forked fiber, so the
// health check that spawn waits on can pass before the plugins that register
// providers and models have run. The inventory is published only after an
// activation pass, so an empty list means "still starting" and a non-empty one
// means the model catalog is safe to read. One-shot callers cannot refresh on
// model.updated the way a long-lived client does, so they wait here instead.
export
async function waitForPlugins
(c, buf, opts) {
  let start, timeout, interval

  opts = opts || {}
  timeout = opts.timeout ?? pluginsTimeout
  interval = opts.interval ?? pluginsInterval
  // An older server without the route is not a wait; the caller's own request
  // will say whether it has a catalog.
  if (c.plugin?.list == null)
    return
  start = Date.now()
  for (;;) {
    try {
      let res

      res = await c.plugin.list({ location: { directory: Util.apiDir(buf) } })
      if ((res.data || []).length > 0)
        return
    }
    catch {
      return
    }
    if ((Date.now() - start) >= timeout)
      return
    await U.cede(interval)
  }
}

export
async function ensureClient
(buf) {
  let client, spawnPromise

  client = buf.vars('code').client
  if (client)
    return client

  if (buf.vars('code').spawnPromise)
    return buf.vars('code').spawnPromise

  spawnPromise = new Promise((resolve, reject) => {
                               let sent, statusCh, off, m

                               sent = 0
                               m = buf.vars('code').mounts ?? null

                               statusCh = 'code.spawn.status.' + buf.id
                               off = Tron.on(statusCh, (err, data) => {
                                                         if (err)
                                                           return
                                                         if (data.containerName) {
                                                           buf.vars('code').containerName = data.containerName
                                                           Ui.updateDocker(buf)
                                                         }
                                                         if (data.workspaceID)
                                                           buf.vars('code').workspaceID = data.workspaceID
                                                         if (data.log)
                                                           Ui.appendServerLog(buf, data.log)
                                                       })

                               buf.vars('code').mountsLocked = 1
                               Ui.updateMounts(buf, buf.vars('code').mountCandidates)
                               Tron.cmd('code.spawn', [ buf.id, buf.dir, statusCh, m, buf.vars('code').workspaceID, Opt.get('code.mounts.extra') ], (err, data) => {
                                                                                                                                                      off()

                                                                                                                                                      if (sent)
                                                                                                                                                        return

                                                                                                                                                      if (err) {
                                                                                                                                                        sent = 1
                                                                                                                                                        buf.vars('code').spawnPromise = 0
                                                                                                                                                        buf.vars('code').mountsLocked = 0
                                                                                                                                                        Ui.updateMounts(buf, buf.vars('code').mountCandidates)
                                                                                                                                                        reject(new Error(err.message || String(err)))
                                                                                                                                                        return
                                                                                                                                                      }

                                                                                                                                                      if (data.url) {
                                                                                                                                                        sent = 1
                                                                                                                                                        client = OpenCode.make({ baseUrl: data.url,
                                                                                                                                                                                 headers: data.auth ? { authorization: data.auth } : undefined })
                                                                                                                                                        buf.vars('code').client = client
                                                                                                                                                        buf.vars('code').serverUrl = data.url
                                                                                                                                                        buf.vars('code').containerID = data.containerID
                                                                                                                                                        buf.vars('code').workspaceID = data.workspaceID || buf.vars('code').workspaceID
                                                                                                                                                        buf.vars('code').worktreeRoot = data.worktreeRoot || ''
                                                                                                                                                        buf.vars('code').spawnedBufferID = buf.id
                                                                                                                                                        Ui.updateDocker(buf)
                                                                                                                                                        buf.vars('code').spawnPromise = 0
                                                                                                                                                        resolve(client)
                                                                                                                                                      }
                                                                                                                                                    })
                             })

  buf.vars('code').spawnPromise = spawnPromise
  return spawnPromise
}

// End a running sleep early, as if its time had passed. The sleep plugin owns
// the wait and exposes this as its own RPC, so the call settles completed and
// the turn carries on; `session.interrupt` would stop every tool in the turn.
export
async function stopSleep
(buf, callID) {
  let client, res

  client = await ensureClient(buf)
  res = await client.rpc.call({ rpcID: 'sleep',
                                method: 'stop',
                                input: { callID },
                                location: { directory: Util.apiDir(buf) } })
  return res?.output || {}
}
