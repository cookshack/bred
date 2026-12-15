import { button, create, divCl, span } from '../../js/dom.mjs'

import * as Assist from '../assist/assist.mjs'
import * as Buf from '../../js/Buf.mjs'
import * as Cmd from '../../js/cmd.mjs'
import * as Css from '../../js/css.mjs'
import * as Cut from '../../js/cut.mjs'
import * as Ed from '../../js/ed.mjs'
import * as Em from '../../js/Em.mjs'
import * as Hist from '../../js/hist.mjs'
import * as Icon from '../../js/icon.mjs'
import * as Loc from '../../js/loc.mjs'
import * as Mess from '../../js/mess.mjs'
import * as Mode from '../../js/mode.mjs'
import * as Opt from '../../js/opt.mjs'
import * as Pane from '../../js/Pane.mjs'
import * as Tron from '../../js/tron.mjs'
import * as View from '../../js/view.mjs'
import * as Win from '../../js/win.mjs'
import { v4 as uuidv4 } from '../../lib/uuid/index.js'

import * as Comm from './comm.mjs'
import * as Ev from './event.mjs'
import * as PartCache from './part-cache.mjs'
import * as Prompt from './prompt.mjs'
import * as Search from './search.mjs'
import * as Stop from './stop.mjs'
import * as Subagent from './subagent.mjs'
import * as Ui from './ui.mjs'
import * as Util from './util.mjs'
import * as Sessions from './sessions.mjs'
import { blockPaste } from './md.mjs'

import VopenCode from './lib/opencode/version.json' with { type: 'json' }

let agentCycle, hist, chatHist, stopTimeout, stopPending, tools, events, mostRecentAgents, usageCache, usageAt, usagePending, netWatchStarted, netWatchOff, onSetBuf

function getSubagentIds
(buf) {
  return buf.vars('code').subagentIds || (buf.vars('code').subagentIds = new Map())
}

// The bred-side id for this session's workspaces. It keys the worktree root and
// is stamped into the session so a restart can find the same root again.
function sessionMetadata
(buf) {
  let workspace

  workspace = buf.vars('code').workspaceID
  if (workspace)
    return { bred: { workspace } }
}

function codeInit
() {
  let pane, dir, name, provider, model, existingBuf, buf

  provider = Util.getProvider()
  model = Util.getModel()
  pane = Pane.current()
  dir = pane.dir
  name = 'CO ' + dir

  existingBuf = Buf.find(b => b.name == name && b.mode.key == 'code')
  if (existingBuf && existingBuf.vars('code').sessionID) {
    if (existingBuf.vars('code').busy) {
      Mess.yell('Agent is busy')
      return
    }
    existingBuf.vars('code').busy = 1
    showBusy(existingBuf)
    pane.setBuf(existingBuf)
    existingBuf.vars('code').agentStopped = 0
    Ui.appendMsg(existingBuf, 'user', '/init', undefined, undefined, { agent: 'build' })
    updateBufAgent(existingBuf, 'build')
    Ev.startSub(existingBuf, events)
    Comm.ensureClient(existingBuf).then(async c => {
                                          await c.session.switchAgent({ sessionID: existingBuf.vars('code').sessionID,
                                                                        agent: 'build' })
                                          await c.session.command({ sessionID: existingBuf.vars('code').sessionID,
                                                                    name: 'init',
                                                                    text: '' })
                                        })
    return
  }

  buf = Buf.add(name, 'code', Ui.divW(dir, 'build'), pane.dir)
  buf.vars('code').prompt = '/init'
  buf.vars('code').provider = provider
  buf.vars('code').model = model
  buf.vars('code').thinkingHidden = 1
  buf.opts.set('core.lint.enabled', 1)

  Comm.ensureClient(buf).then(c => {
                                c.session.create({ location: { directory: Util.apiDir(buf) },
                                                   title: '/init',
                                                   agent: 'build',
                                                   metadata: sessionMetadata(buf),
                                                   model: { id: model, providerID: provider } })
                                  .then(res => {
                                          buf.vars('code').sessionID = res.id
                                          buf.vars('code').sessionStart = res.time?.created

                                          pane.setBuf(buf, {}, () => {
                                                                 Prompt.nestBuf(buf, hist)
                                                                 buf.vars('code').firstPromptSent = 1
                                                                 buf.vars('code').busy = 1
                                                                 updateNav(buf)
                                                                 showBusy(buf)
                                                                 Ui.appendMsg(buf, 'user', '/init', undefined, undefined, { agent: 'build' })
                                                                 updateBufAgent(buf, 'build')
                                                                 Ui.updateDocker(buf)
                                                                 Ev.startSub(buf, events)

                                                                 c.session.command({ sessionID: res.id,
                                                                                     name: 'init',
                                                                                     text: '' })
                                                               })
                                        })
                                  .catch(err => {
                                           Mess.yell('Failed: ' + err.message)
                                         })
                              })
}

function setCreditsText
(buf, text) {
  buf.views.forEach(view => {
                      if (view.eleOrReserved) {
                        let el

                        el = view.eleOrReserved.querySelector('.code-under-credits')
                        if (el)
                          el.innerText = text
                      }
                    })
}

function getOpenrouterKey
() {
  let key

  key = Opt.get('code.key')
  if (key.length == 0)
    key = Opt.get('query.key')
  return key
}

// ProviderInfo in the v2 client carries no key (v1's had one inline), so the
// DeepInfra key lives in the credential list: the entry whose integrationID is
// deepinfra and whose value is a plain key. Empty when none is configured,
// which is a configuration state, not an error.
function deepinfraKey
(list) {
  let entry

  entry = (list || []).find(e => (e.integrationID == 'deepinfra') && (e.value?.type == 'key'))
  return entry?.value?.key || ''
}

// The old body declared `key`, never assigned it on any path, and then tested
// `if (key)`: the fetch was unreachable, so the balance never appeared and
// nothing reported a reason. The provider list it also fetched was used as
// `providers.data?.some(...)`, whose boolean was discarded; the credential
// list is what actually answers "is DeepInfra configured with a key".
function updateDeepinfraCredits
(buf) {
  Comm.ensureClient(buf).then(async c => {
                                let key

                                key = deepinfraKey(await c.credential?.list())
                                if (key.length)
                                  fetch('https://api.deepinfra.com/v1/me?checklist=true',
                                        { method: 'GET',
                                          headers: { Authorization: 'Bearer ' + key,
                                                     'Content-Type': 'application/json' } })
                                    .then(response => {
                                            if (response.ok) {
                                              response.json().then(data => {
                                                                     let bal, recent

                                                                     bal = data.checklist?.stripe_balance
                                                                     recent = data.checklist?.recent || 0
                                                                     if (bal == null)
                                                                       setCreditsText(buf, 'DI:$0.00')
                                                                     else {
                                                                       let left

                                                                       left = -bal - recent
                                                                       if (left >= 0)
                                                                         setCreditsText(buf, 'DI:$' + left.toFixed(2))
                                                                       else
                                                                         setCreditsText(buf, 'DI:-$' + (-left).toFixed(2))
                                                                     }
                                                                   })
                                                .catch(() => {
                                                       })
                                              return
                                            }
                                          })
                                    .catch(() => {
                                           })
                              })
}

// Exported so the tests can reach the guard: the DeepInfra path's defect is
// that it decides whether to fetch and then throws the decision away, which is
// invisible from the outside.
export
function updateCredits
(buf, provider) {
  if (provider == 'openrouter') {
    let key

    key = getOpenrouterKey()
    if (key.length == 0)
      return

    fetch('https://openrouter.ai/api/v1/auth/key',
          { method: 'GET',
            headers: { Authorization: 'Bearer ' + key,
                       'Content-Type': 'application/json' } })
      .then(response => {
              if (response.ok) {
                response.json().then(data => {
                                       let dol

                                       dol = parseFloat(data.data.limit_remaining)
                                       if (isNaN(dol))
                                         setCreditsText(buf, 'OR:$')
                                       else
                                         setCreditsText(buf, 'OR:$' + dol.toFixed(2))
                                     })
                  .catch(() => {
                         })
                return
              }
            })
      .catch(() => {
             })
    return
  }
  if (provider == 'deepinfra')
    updateDeepinfraCredits(buf)
}

// Plan quota is account-wide, so one fetch and one cache serve every code
// buffer on that provider. Goat's billing endpoints are undocumented and
// Synthetic's quota endpoint is free to call, but a 60s floor keeps turn ends
// from hitting either one repeatedly.
function refreshUsage
(buf) {
  let provider, now

  provider = Util.getProvider(buf)
  if ([ 'goat', 'synthetic' ].includes(provider) == 0) {
    buf.vars('code').usage = 0
    Ui.updateUsage(buf, 0)
    return
  }

  usageCache = usageCache || {}
  usageAt = usageAt || {}
  usagePending = usagePending || {}

  if (usageCache[provider]) {
    buf.vars('code').usage = usageCache[provider]
    Ui.updateUsage(buf, usageCache[provider])
  }

  now = Date.now()
  if (usagePending[provider] || (usageAt[provider] > 0 && ((now - usageAt[provider]) < 60000)))
    return

  usageAt[provider] = now
  usagePending[provider] = 1
  Tron.acmd('code.usage', [ provider ]).then(res => {
                                               let usage

                                               usagePending[provider] = 0
                                               if (res?.err)
                                                 return
                                               usage = Util.usageFor(res)
                                               usageCache[provider] = usage
                                               Buf.forEach(b => {
                                                             if (b.mode.key == 'code' && (Util.getProvider(b) == provider)) {
                                                               b.vars('code').usage = usage
                                                               Ui.updateUsage(b, usage)
                                                             }
                                                           })
                                             })
    .catch(() => {
             usagePending[provider] = 0
           })
}

// The candidate mount list is fetched once per buffer. The checkboxes only
// matter before the server starts; afterwards they are frozen in the ui.
function refreshMounts
(buf) {
  if (buf.vars('code').deferSpawn) {
    let list

    list = buf.vars('code').mountCandidates
    if (list) {
      Ui.updateMounts(buf, list)
      return
    }
    Tron.acmd('code.mounts', [ buf.dir, Opt.get('code.mounts.extra') ]).then(candidates => {
                                                                               if (buf.vars('code').deferSpawn == 0)
                                                                                 return
                                                                               if (Array.isArray(candidates) == 0)
                                                                                 return
                                                                               buf.vars('code').mountCandidates = candidates
                                                                               if (buf.vars('code').mounts == null)
                                                                                 buf.vars('code').mounts = Util.mountPaths(candidates)
                                                                               Ui.updateMounts(buf, candidates)
                                                                             }).catch(err => Mess.warn('CO mounts: ' + err.message))
  }
  else
    Ui.updateMounts(buf, 0)
}

function fileLabel
(buf, tool, path, status, spec) {
  function bounds
  () {
    if (spec.input?.offset)
      return ' ' + spec.input.offset + '-' + (spec.input.offset + (spec.input?.limit || 0))
    return ''
  }

  spec = spec || {}
  return [ tool + ' file ',
           divCl('code-file',
                 Util.makeRelative(buf, path),
                 { 'data-run': 'open link', 'data-runaux': 'open link in other pane', 'data-path': path }),
           bounds(),
           status ? Ui.toolMarkSpan(status) : '' ]
}

function appendPermission
(buf, perm) {
  let id, label, callID

  function pattern
  () {
    let action, patterns

    action = perm.req.permission || perm.req.type || '?'
    patterns = perm.req.patterns || perm.req.pattern || []
    if (typeof patterns == 'string')
      patterns = [ patterns ]
    return '🗝 ' + action + (patterns.length ? ': ' + patterns[0] : '')
  }

  id = perm.id
  callID = perm.req.callID || perm.req.tool?.callID
  if (callID)
    label = Ui.labelText(buf.vars('code').callLabels?.[callID])
  buf.views.forEach(view => {
                      if (view.eleOrReserved) {
                        let w

                        w = view.eleOrReserved.querySelector('.code-w')
                        Ui.appendAlways(w,
                                        divCl('code-msg code-msg-permission',
                                              [ divCl('code-msg-text',
                                                      [ '▣ Allow?',
                                                        button([ span('y', 'key'), 'es' ], 'onfill', { 'data-run': 'yes' }),
                                                        button([ span('n', 'key'), 'o' ], 'onfill', { 'data-run': 'no' }) ]),
                                                label && divCl('code-msg-label', label),
                                                divCl('code-msg-pattern', pattern()) ],
                                              { 'data-permissionid': id,
                                                'data-permission-callid': callID || '??' }))
                      }
                    })
}

function ynRespond
(buf, id, yes) {
  let perm, sessionID, response

  perm = buf.vars('code').permissions.find(p => p.id == id)
  sessionID = perm?.sessionID || buf.vars('code')?.sessionID
  response = yes ? 'once' : 'reject'
  // Answering resumes the turn, so show that before the reply even leaves.
  buf.vars('code').turnActive = 1
  showBusy(buf)

  Comm.ensureClient(buf).then(async c => {
                                try {

                                  // Seems they often move args and things break, so if you're stuck:
                                  // Check the SDK method parameters against the OpenAPI spec in
                                  // `http://127.0.0.1:PORT/doc` to verify all required params
                                  // (especially query params like `directory`) are being passed.
                                  await c.permission.reply({ sessionID,
                                                             requestID: id,
                                                             decision: response })
                                }
                                catch {
                                }
                              }).catch(() => {
                                       })

  // Drop it by id, not by position: the queue is the same one the server's
  // replies prune, so by the time a reply here settles the head may be another
  // request. The reply is what the user asked for, so the local queue goes even
  // if the server reports it already settled (NotFound).
  dropPermission(buf, id)
}

// Forget a request the server no longer has. `permission.replied` is published
// for requests bred did not answer -- rejecting one settles every other pending
// ask, an always-allow the ones that become allowed, and a close rejects them
// all -- so the queued request must go or promptBlocked blocks the prompt
// forever and a reply for it fails with NotFound.
function dropPermission
(buf, id) {
  let perms, wasHead

  perms = buf.vars('code').permissions || []
  wasHead = (perms.length > 0) && (perms[0].id == id)
  buf.vars('code').permissions = perms.filter(p => p.id == id ? 0 : 1)
  Util.eachCodeW(buf, (view, w) => {
                        let el

                        el = w.querySelector('.code-msg-permission[data-permissionid="' + id + '"]')
                        el?.remove()
                      })
  // Only the head was on screen; a later request never drew one, so it must not
  // append the next twice when the head is already showing.
  if (wasHead && buf.vars('code').permissions.length)
    appendPermission(buf, buf.vars('code').permissions[0])
}

// Exported so a test can assert the state the prompt is blocked on.
export
function permissionReplied
(buf, id) {
  dropPermission(buf, id)
}

// whether the buf's input prompt is showing
function promptOpen
(buf) {
  let open

  buf?.views.forEach(view => {
                       let container

                       container = view.ele?.querySelector?.('.code-prompt-w')
                       if (container && Css.has(container, 'retracted') == 0)
                         open = 1
                     })
  return open
}

function yn
(yes) {
  let buf, id, perms

  buf = Pane.current()?.buf
  perms = buf?.vars('code')?.permissions
  id = perms?.length && perms[0]?.id
  if (id)
    ynRespond(buf, id, yes)
  else {
    let codeBuf, promptBuf, block, lane

    codeBuf = buf.parent || buf
    if (promptOpen(codeBuf)) {
      Mess.yell('Close the prompt first')
      return
    }
    lane = promptLane(codeBuf, paneView(codeBuf))
    block = Util.promptBlocked(codeBuf, lane)
    if (block) {
      Mess.yell(block)
      return
    }
    // A lane has its own agent; picking build is about Main's next turn.
    if (lane == 0)
      setAgent(codeBuf, 'build')
    promptBuf = codeBuf.vars('code').promptBuf
    promptBuf.clear()
    promptBuf.append(yes ? 'yes' : 'no')
    submitPrompt()
  }
}

function updateBufAgent
(buf, agent) {
  buf.views.forEach(view => {
                      if (view.eleOrReserved) {
                        let h

                        h = view.eleOrReserved.querySelector('.code-h')
                        if (h) {
                          let agentEl

                          agentEl = h.querySelector('.code-agent')
                          if (agentEl)
                            agentEl.innerText = Util.iconAgent() + agent
                        }
                      }
                    })
}

function updateIdle
(buf, tokenInfo) {
  let stopped

  Ui.updateStatus(buf, 'OK', '', tokenInfo, VopenCode.version)
  refreshUsage(buf)
  // The stop marker belongs to the turn being ended, so it goes before the
  // model footer (which reads as the turn's end line).
  stopped = 0
  if (buf.vars('code').agentStopped) {
    buf.vars('code').agentStopped = 0
    Ui.appendMsg(buf, 0, '...stopped', undefined, undefined, { stopped: 1 })
    buf.vars('code').stepActiveSessions = new Set()
    stopped = 1
  }
  if (buf.vars('code').netStopped) {
    buf.vars('code').netStopped = 0
    Ui.appendMsg(buf, 0, netMessage(buf.vars('code').netGone ? 0 : 1, ' — turn stopped'), undefined, undefined, { stopped: 1 })
    buf.vars('code').stepActiveSessions = new Set()
    stopped = 1
  }
  // v2 streams the response after the prompt resolves, so the model footer is
  // appended when the turn ends rather than when the prompt is accepted.
  if (buf.vars('code').busy)
    Ui.appendModel(buf, Util.modelName(buf.vars('code').model, buf.vars('code').variant), Util.fmtCost(buf.vars('code').lastCost), undefined, buf.vars('code').curMessageID)
  buf.vars('code').busy = 0
  buf.vars('code').turnActive = 0
  buf.vars('code').promptSent = 0
  buf.vars('code').recovering = 0
  buf.vars('code').netHinted = 0
  buf.vars('code').retryShown = 0
  reconcileQuestions(buf)
  reconcileLanes(buf, stopped)
  // The turn's own state is clear now, so the header control can go back to the
  // plus. It cannot be left to `updateStatus` above: that ran while the turn was
  // still marked active.
  buf.views.forEach(view => Ui.updateStop(view))
  Mess.yell('')
}

// A lane's mark is the last thing the transcript keeps saying after a turn
// ends, and the lane's own status events are not guaranteed to arrive: a
// reconnect drops them, a subsession never had a call result to end it, and a
// stop fails the call that was waiting on the child. So when a turn ends, ask
// the server which sessions it is still running and end the lanes it is not.
// A lane still in `active` keeps its ◌ -- stopping the main turn does not stop
// a subsession, and an icon that said it did would be wrong.
//
// `stopped` comes from `updateIdle`: the turn itself was stopped, so every lane
// of it that has gone quiet ended as stopped rather than as finished.
function reconcileLanes
(buf, stopped) {
  Comm.ensureClient(buf)
    .then(c => c.session.active())
    .then(active => Subagent.reconcile(buf, active, stopped))
    .catch(err => Mess.warn('CO lane reconcile failed: ' + err.message))
}

// The wave is painted as soon as the work starts, not when the server gets
// round to saying it is busy: the startup chain can take a while, and an idle
// OK left on screen until then reads as a prompt that never went out.
function showBusy
(buf) {
  buf.vars('code').retryShown = 0
  Ui.updateStatus(buf, '🌊', Util.modelName(buf.vars('code').model, buf.vars('code').variant), Util.calculateTokenPercentage(buf), VopenCode.version)
}

// A scheduled retry leaves its reason in the under-bar, and nothing on the
// status channel takes it back -- so the line sat there through the thinking and
// the tool calls that followed, reading as a turn that never resumed. Work
// arriving is the only proof the wait is over, so the part handlers call this.
// Only the main session's parts say anything about this bar: a lane streams
// through the same handlers while the main turn is the one waiting.
function clearRetry
(buf) {
  if ((buf.vars('code').retryShown || 0) == 0)
    return
  showBusy(buf)
}

function updateStatus
(buf, req, tokenInfo) {

  if (req.status?.type == 'busy') {
    buf.vars('code').turnActive = 1
    showBusy(buf)
  }
  else if (req.status?.type == 'idle')
    updateIdle(buf, tokenInfo)
  else if (req.status?.type == 'retry') {
    // A waiting turn is still this turn: the server has it and will run it, so
    // the header keeps the stop control rather than going back to the plus. The
    // reason gets the strip's own row: it is a paragraph, not a glyph.
    buf.vars('code').turnActive = 1
    buf.vars('code').retryShown = 1
    Ui.updateStatus(buf, Util.retryText(req.status), Util.modelName(buf.vars('code').model, buf.vars('code').variant), tokenInfo, VopenCode.version, { retry: 1 })
  }
}

function netMessage
(hasNetwork, tail) {
  return (hasNetwork ? 'Network changed' : 'The network went away') + tail
}

function hintNet
(buf, hasNetwork) {
  let state

  state = buf.vars('code')
  if (state.netHinted)
    return
  state.netHinted = 1
  Ui.appendMsg(buf, 0, netMessage(hasNetwork, ' — if the agent does not continue, press s twice to stop.'), undefined, undefined, { log: 1 })
  Mess.yell(netMessage(hasNetwork, ' — press s twice if the agent stalls'))
}

async function stopForNet
(buf, hasNetwork) {
  let state

  state = buf.vars('code')
  state.recovering = 1
  state.netStopped = 1
  state.netGone = hasNetwork ? 0 : 1
  state.retryShown = 0
  Ui.updateStatus(buf, '🔁 stopping', '', '', VopenCode.version)
  // Only a send that has not prompted is cancelled here. A turn the server
  // started on its own has `promptSent` at 0 too, and it still needs the
  // interrupt below.
  if (((state.promptSent || 0) == 0) && state.busy) {
    cancelSend(buf)
    return
  }
  try {
    let client, res

    client = await Comm.ensureClient(buf)
    res = await Stop.cancel(client, state.sessionID, { signal: AbortSignal.timeout(10000) })
    // The turn may have settled just before the interrupt landed.
    if (res?.interrupted == 0) {
      state.netStopped = 0
      state.recovering = 0
      if (state.busy)
        updateIdle(buf, Util.calculateTokenPercentage(buf))
      else
        Ui.updateStatus(buf, 'OK', '', '', VopenCode.version)
    }
  }
  catch (err) {
    state.recovering = 0
    state.netStopped = 0
    Mess.yell('Stop failed: ' + err.message)
  }
}

function recoverOnNet
(buf, hasNetwork) {
  let state

  state = buf.vars('code')
  if ((state.turnActive == null) || (state.turnActive == 0))
    return
  if (state.recovering)
    return
  if (state.gotContent) {
    hintNet(buf, hasNetwork)
    return
  }
  stopForNet(buf, hasNetwork)
}

function eachBufOnNet
(b, hasNetwork) {
  if (b.mode?.key == 'code')
    recoverOnNet(b, hasNetwork)
}

export
function onNetworkChange
(data) {
  let hasNetwork

  hasNetwork = data?.hasNetwork ? 1 : 0
  Buf.forEach(b => eachBufOnNet(b, hasNetwork))
}

function netChanged
(err, data) {
  if (err)
    return
  onNetworkChange(data)
}

function startNetWatch
() {
  if (netWatchStarted)
    return
  netWatchStarted = 1
  netWatchOff = Tron.on('net.change', netChanged)
}

// The catalog entry a model's context limit comes from. The catalog is empty
// until the location's plugins have activated, and spawn's health check can pass
// before that (which is what `Comm.waitForPlugins` is for), so a miss is asked
// again once the plugins are up instead of being remembered: caching "asked"
// against an empty catalog kept the token strip's percentage off for the rest of
// the session.
async function modelContextEntry
(client, buf, providerID, modelID) {
  let found, models

  models = await client.model.list({ location: { directory: Util.apiDir(buf) } })
  found = (models.data || []).find(m => (m.providerID == providerID) && (m.modelID == modelID))
  if (found == null) {
    await Comm.waitForPlugins(client, buf)
    models = await client.model.list({ location: { directory: Util.apiDir(buf) } })
    found = (models.data || []).find(m => (m.providerID == providerID) && (m.modelID == modelID))
  }
  return found
}

function updateModelContextLimit
(buf, providerID, modelID) {
  let client, key

  // Do not spawn a deferred buffer just to size its context. send() calls this
  // again once the client exists.
  client = buf.vars('code').client
  if (client?.model?.list == null)
    return
  if ((providerID == undefined) || (modelID == undefined))
    return

  // One lookup per model, so the stream of updates around a turn does not ask the
  // catalog again per event.
  key = providerID + '/' + modelID
  if (key == buf.vars('code').contextLimitKey)
    return
  buf.vars('code').contextLimitKey = key
  lookUpContextLimit(buf, key, client, providerID, modelID)
}

async function lookUpContextLimit
(buf, key, client, providerID, modelID) {
  try {
    let entry

    entry = await modelContextEntry(client, buf, providerID, modelID)
    // A miss gives the claim back, because the catalog may simply not be
    // published yet and the next update has to be allowed to look again.
    if (entry == null) {
      if (buf.vars('code').contextLimitKey == key)
        buf.vars('code').contextLimitKey = 0
      return
    }
    if (entry.limit?.context) {
      buf.vars('code').modelContextLimit = entry.limit.context
      Ui.updateTokens(buf, Util.calculateTokenPercentage(buf))
    }
  }
  catch {
    if (buf.vars('code').contextLimitKey == key)
      buf.vars('code').contextLimitKey = 0
  }
}

function checkForPatch
(buf, req) {
  if ((req.permission == 'edit') || (req.type == 'edit')) {
    let path

    path = (req.metadata?.filepath || req.metadata?.filePath || req.metadata?.path)
    if (path) {
      buf.vars('code').patch = req.metadata?.diff
      Ui.appendToolMsg(buf, (req.callID || req.tool.callID), fileLabel(buf, 'Edit', path), req.metadata?.diff, { format: 'patch' })
    }
  }
}

function handlePermission
(buf, req) {
  checkForPatch(buf, req)
  buf.vars('code').permissions = buf.vars('code').permissions || []
  buf.vars('code').permissions.push({ id: req.id, sessionID: req.sessionID, req })
  if (buf.vars('code').permissions.length == 1)
    // Free to ask.
    appendPermission(buf, buf.vars('code').permissions[0])
}

function handleQuestionAsked
(buf, event) {
  let req

  req = event.properties
  buf.vars('code').questions = buf.vars('code').questions || []
  buf.vars('code').questions.push({ id: req.id, sessionID: req.sessionID, questions: req.questions, tool: req.tool })
  if (req.tool?.callID) {
    buf.vars('code').callLabels = buf.vars('code').callLabels || {}
    buf.vars('code').callLabels[req.tool.callID] = 'Questions (' + req.questions.length + ')'
  }
  if (buf.vars('code').questions.length == 1)
    appendQuestion(buf, buf.vars('code').questions[0])
}

// The option rows carry no `data-qid`/`data-qi`: they were a second spelling
// of the request id and the question index, and nothing read either. The answer
// is taken from the DOM order -- `answerQuestion` walks `.code-question-item`
// and its selected `.code-question-option` rows -- so the attributes were a
// surface no code could check. test/code-question-attrs.mjs pins the rule that
// every `data-*` attribute written here is read somewhere.
function appendQuestion
(buf, req) {
  Util.eachCodeW(buf, (view, w) => {
                        if (w.querySelector('.code-msg-question[data-requestid="' + req.id + '"]'))
                          return
                        Ui.appendQuestion(w,
                                          divCl('code-msg code-msg-question',
                                                [ divCl('code-msg-text', [ '▣ Questions' ]),
                                                  ...req.questions.map(q => divCl('code-question-item',
                                                                                  [ divCl('code-question-header', q.header),
                                                                                    divCl('code-question-text', q.question),
                                                                                    ...(q.options || []).map(opt => divCl('code-question-option',
                                                                                                                          [ span(opt.label + ':'), ' ', span(opt.description) ],
                                                                                                                          { 'data-run': 'toggle question option',
                                                                                                                            'data-opt': opt.value ?? opt.label })),
                                                                                    q.custom && create('input', [],
                                                                                                       'code-question-custom',
                                                                                                       { placeholder: 'Your answer...' }) ],
                                                                                  { 'data-multiple': (q.multiple || q.multiSelect) ? '1' : '0' })),
                                                  divCl('code-msg-text',
                                                        [ button([ span('a', 'key'), 'nswer' ], 'onfill', { 'data-run': 'answer question' }),
                                                          button([ span('s', 'key'), 'kip' ], 'onfill', { 'data-run': 'skip question' }) ]) ],
                                                { 'data-requestid': req.id }))
                      })
}

export
function formAnswer
(req, answers) {
  let out, questions, i

  questions = req?.questions || []
  out = {}
  for (i = 0; i < questions.length; i++) {
    let sel

    sel = answers[i] || []
    if (questions[i].multiple)
      out[questions[i].key || String(i)] = sel
    else
      out[questions[i].key || String(i)] = sel[0] || ''
  }
  return out
}

function markQuestion
(buf, requestID, text, cls) {
  Util.eachCodeW(buf, (view, w) => {
                        let el

                        el = w.querySelector('.code-msg-question[data-requestid="' + requestID + '"]')
                        if (el) {
                          let textEl

                          Css.add(el, cls)
                          textEl = el.querySelector('.code-msg-text')
                          if (textEl)
                            textEl.innerText = text
                          el.querySelectorAll('.code-question-option').forEach(o => o.removeAttribute('data-run'))
                          el.querySelectorAll('button').forEach(b => b.removeAttribute('data-run'))
                        }
                      })
}

// Forget a question the server no longer has (eg. the turn was interrupted
// while it was pending) so it does not block the prompt forever.
function dropQuestion
(buf, requestID) {
  buf.vars('code').questions = (buf.vars('code').questions || []).filter(q => (q.id == requestID) == 0)
  if (buf.vars('code').questions.length)
    appendQuestion(buf, buf.vars('code').questions[0])
}

function questionCancelled
(buf, requestID) {
  markQuestion(buf, requestID, '▣ Questions (cancelled)', 'code-question-cancelled')
  dropQuestion(buf, requestID)
}

// A form the server settled without bred's reply -- another client answered it,
// or the server did -- is answered, not cancelled, and is gone for the same
// reason: while the entry is queued `promptBlocked` reports a pending question
// and the prompt cannot be used. Exported so a test can assert the state.
export
function questionReplied
(buf, requestID) {
  markQuestion(buf, requestID, '▣ Questions (answered)', 'code-question-answered')
  dropQuestion(buf, requestID)
}

// The server reports FormNotFound / FormAlreadySettled once a form is gone.
function formGone
(err) {
  let msg

  msg = ((err.reason || '') + ' ' + (err.message || '')).toLowerCase()
  return (msg.indexOf('not found') >= 0) || (msg.indexOf('already settled') >= 0)
}

function questionRespond
(buf, requestID, answers) {
  // Answering resumes the turn, so show that before the reply even leaves.
  buf.vars('code').turnActive = 1
  showBusy(buf)
  Comm.ensureClient(buf).then(async c => {
                                let req, sessionID

                                req = (buf.vars('code').questions || []).find(q => q.id == requestID)
                                sessionID = req?.sessionID || buf.vars('code').sessionID
                                try {
                                  if (answers) {
                                    await c.session.form.reply({ sessionID, formID: requestID, answer: formAnswer(req, answers) })
                                    markQuestion(buf, requestID, '▣ Questions (answered)', 'code-question-answered')
                                  }
                                  else {
                                    await c.session.form.cancel({ sessionID, formID: requestID })
                                    markQuestion(buf, requestID, '▣ Questions (skipped)', 'code-question-skipped')
                                  }
                                  dropQuestion(buf, requestID)
                                }
                                catch (err) {
                                  Mess.yell('Question reply failed: ' + err.message)
                                  if (formGone(err))
                                    // Settle it locally too, otherwise the stale
                                    // question keeps the prompt blocked.
                                    questionCancelled(buf, requestID)
                                }
                              })
}

// Forms are live-only (no replay on reconnect) and the server cancels pending
// ones when a turn is interrupted, so a missed form.cancelled leaves the
// prompt blocked for good. When a turn ends, ask the server which forms are
// still pending and settle the rest.
function reconcileQuestions
(buf) {
  let questions, groups

  questions = buf.vars('code').questions || []
  if (questions.length == 0)
    return
  groups = {}
  questions.forEach(q => {
                      let sid

                      sid = q.sessionID || buf.vars('code').sessionID
                      groups[sid] = groups[sid] || []
                      groups[sid].push(q.id)
                    })
  Object.keys(groups).forEach(sid => reconcileSessionQuestions(buf, sid, groups[sid]))
}

function reconcileSessionQuestions
(buf, sessionID, ids) {
  Comm.ensureClient(buf).then(async c => {
                                try {
                                  let live

                                  live = (await c.session.form.list({ sessionID })).map(f => f.id)
                                  ids.forEach(id => {
                                                if (live.includes(id))
                                                  return
                                                if ((buf.vars('code').questions || []).every(q => (q.id == id) == 0))
                                                  // Already settled locally.
                                                  return
                                                questionCancelled(buf, id)
                                              })
                                }
                                catch {
                                }
                              })
}

function toggleQuestionOption
(u, we) {
  let opt, item, multiple

  opt = we?.e?.target?.closest?.('.code-question-option')
  if (opt == null)
    return
  item = opt.closest('.code-question-item')
  multiple = item.dataset.multiple == '1'
  if (Css.has(opt, 'code-option-selected'))
    Css.remove(opt, 'code-option-selected')
  else {
    if (multiple == 0) {
      let allOpts

      allOpts = item.querySelectorAll('.code-question-option')
      allOpts.forEach(o => Css.remove(o, 'code-option-selected'))
    }
    Css.add(opt, 'code-option-selected')
  }
}

function activeQuestionID
(buf) {
  let req

  req = buf.vars('code')?.questions?.[0]
  return req?.id
}

function questionEl
(buf, requestID, we) {
  let el, w

  el = we?.e?.target?.closest?.('.code-msg-question')
  if (el)
    return el
  w = Pane.current().view.eleOrReserved.querySelector('.code-w')
  if (w)
    el = w.querySelector('.code-msg-question[data-requestid="' + requestID + '"]')
  return el
}

function answerQuestion
(u, we) {
  let buf, requestID, el, items, answers

  buf = Pane.current().buf
  requestID = activeQuestionID(buf)
  if (requestID == null) {
    Mess.yell('No question pending')
    return
  }
  el = questionEl(buf, requestID, we)
  items = el ? el.querySelectorAll('.code-question-item') : []
  answers = []
  items.forEach(item => {
                  let selected, custom, ans

                  selected = item.querySelectorAll('.code-question-option.code-option-selected')
                  ans = []
                  selected.forEach(o => ans.push(o.dataset.opt))
                  custom = item.querySelector('.code-question-custom')
                  if (custom && custom.value.trim())
                    ans.push(custom.value.trim())
                  answers.push(ans)
                })
  questionRespond(buf, requestID, answers)
}

function skipQuestion
() {
  let buf, requestID

  buf = Pane.current().buf
  requestID = activeQuestionID(buf)
  if (requestID == null) {
    Mess.yell('No question pending')
    return
  }
  questionRespond(buf, requestID)
}

function skipQuestionOrStop
() {
  let buf

  buf = Pane.current().buf
  if (buf.vars('code')?.questions?.length)
    skipQuestion()
  else
    stopWithCaution()
}

function handlePermissionAsked
(buf, event) {
  let req

  req = event.properties
  handlePermission(buf, req)
}

function handleSessionUpdated
(buf, event) {
  let title

  title = event.properties.info?.title
  if (title) {
    buf.vars('code').sessionTitle = title
    buf.views.forEach(view => {
                        if (view.eleOrReserved) {
                          let titleEl

                          titleEl = view.eleOrReserved.querySelector('.code-session-title')
                          if (titleEl)
                            titleEl.innerText = title
                        }
                      })
    // Update assist sidebar extras
    Buf.forEach(b => {
                  if (b.mode.key == 'assist')
                    b.views.forEach(v => {
                                      let el

                                      el = v.ele?.querySelector('.assist-extra.assist-mode-session-title')
                                      if (el)
                                        el.innerText = title
                                    })
                })
  }
  if (event.properties.info?.time?.created) {
    let ts

    ts = event.properties.info.time.created
    buf.vars('code').sessionStart = buf.vars('code').sessionStart || ts
    Buf.forEach(b => {
                  if (b.mode.key == 'assist')
                    b.views.forEach(v => {
                                      let el

                                      el = v.ele?.querySelector('.assist-extra.assist-mode-session-start')
                                      if (el)
                                        el.innerText = 'Started: ' + Util.fmtSessionStart(ts)
                                    })
                })
  }
}

function handleMessageUpdated
(buf, event) {
  let info, modelID

  info = event.properties.info
  if (info.tokens) {
    let total

    total = Util.sumTokens(info.tokens)
    if (total > 0) {
      buf.vars('code').lastTokens = total
      Ui.updateTokens(buf, Util.calculateTokenPercentage(buf))
    }
  }
  if (info.cost && info.cost > 0)
    buf.vars('code').lastCost = info.cost
  // v2 usage events carry no model, and ModelRef uses id rather than modelID.
  // Fall back to the buffer's current model so the context limit is fetched
  // at least once per model (updateModelContextLimit caches by provider/model).
  modelID = info.model?.modelID || info.model?.id
  updateModelContextLimit(buf, info.model?.providerID || Util.getProvider(buf), modelID || Util.getModel(buf))
}

// A sleep is redrawn in place rather than appended: its progress events arrive
// once a second, and re-appending the line each time would move it to the end
// and rebuild its bar. The label carries the countdown; updateSleep keeps the
// bar. A part whose input is still streaming has no duration to state yet.
function drawSleep
(buf, part) {
  let ended, input, label, status

  input = part.state?.input || {}
  if ((input.seconds == null) && (part.state?.metadata?.totalMs == null))
    return
  status = part.state?.status
  ended = part.state?.metadata?.interrupted || part.state?.metadata?.stopped
  label = Ui.sleepLabel(part, [ 'pending', 'running' ].includes(status) ? 1 : 0,
                        status == 'running' ? 1 : 0)
  if (status == 'completed')
    // A sleep the reader stopped is settled, not a failure, and not a completed
    // wait either: its line says "(stopped)"/"(stopped early)" and gets no tick.
    label = [ label, Ui.toolMarkSpan(ended ? 'stopped' : 'completed') ]
  else if (status == 'error')
    label = [ label, Ui.toolMarkSpan('error') ]
  if (Ui.updateSleep(buf, part, label) == 0) {
    Ui.appendToolMsg(buf, part.callID, label)
    Ui.updateSleep(buf, part, label)
  }
}

function handleToolPart
(buf, part) {
  let status, h

  if (part.callID) {
    // Every part of a tool call, including the Task line that starts a
    // subagent, is routed by the session that made the call.
    buf.vars('code').callSessions = buf.vars('code').callSessions || {}
    buf.vars('code').callSessions[part.callID] = part.sessionID
  }
  if (part.messageID && Util.isChildSession(buf, part.sessionID) == 0)
    buf.vars('code').curMessageID = part.messageID
  status = part.state?.status

  h = tools[part.tool]
  if (h) {
    if (status == 'completed' && h.onComplete)
      h.onComplete(buf, part)
    else if (status == 'error' && h.onErr)
      h.onErr(buf, part)
    else if (status == 'pending' && h.onPend)
      h.onPend(buf, part)
    else if (status == 'running' && h.onRun)
      h.onRun(buf, part)
    else if ([ 'pending', 'running' ].includes(status) && h.onPendOrRun)
      h.onPendOrRun(buf, part)
    else
      Ui.appendToolMsg(buf, part.callID, 'Tool call: ' + part.tool + (status ? (' (' + status + ')') : ''))
    return
  }
  Ui.appendToolMsg(buf, part.callID, 'Tool call: ' + part.tool + (status ? (' (' + status + ')') : ''))
}

function handlePart
(buf, event) {
  let part

  part = event.properties.part

  if (part.sessionID == buf.vars('code').sessionID)
    clearRetry(buf)

  if (part.messageID && Util.isChildSession(buf, part.sessionID) == 0)
    buf.vars('code').curMessageID = part.messageID

  // A child's output goes to the tab of its subagent call, so the tab has to
  // exist before the first part lands. The Task part usually came first.
  if (Util.isChildSession(buf, part.sessionID))
    Subagent.ensure(buf, part.sessionID)

  // Subagent steps have their own (smaller) usage; only the main session's
  // steps drive the context percentage.
  if (part.tokens && (part.sessionID == buf.vars('code').sessionID)) {
    let total

    total = Util.sumTokens(part.tokens)
    if (total > 0) {
      buf.vars('code').lastTokens = total
      Ui.updateTokens(buf, Util.calculateTokenPercentage(buf))
    }
  }

  if (part.type == 'step-start') {
    let steps

    steps = buf.vars('code').stepActiveSessions
    if (steps == null) {
      steps = new Set()
      buf.vars('code').stepActiveSessions = steps
    }
    steps.add(part.sessionID)
  }
  else if (part.type == 'step-finish') {
    let steps

    steps = buf.vars('code').stepActiveSessions
    if (steps)
      steps.delete(part.sessionID)
  }
  else if (part.type == 'text') {
    buf.vars('code').gotContent = 1
    // A delta needs its step, but a finished part carries the authoritative
    // text, so it still renders when the step that would have drawn it is gone
    // (eg step-finish and the ended part arrive out of order).
    if (buf.vars('code').stepActiveSessions?.size || part.text)
      Ui.appendMsg(buf, 0, part.text, part.id, part.time, { sessionID: part.sessionID, messageID: part.messageID })
  }
  else if (part.type == 'reasoning') {
    let buffered

    buffered = (event.properties.delta || '')
    if (buffered) {
      buf.vars('code').gotContent = 1
      Ui.appendThinking(buf, buffered, part.id, part.time, part.sessionID)
    }
    else if (part.text) {
      // The ended part has the complete thinking text and no delta; replace
      // what the deltas built, which a reconnect can have left short.
      buf.vars('code').gotContent = 1
      Ui.finalizeThinking(buf, part.text, part.id, part.time, part.sessionID)
    }
  }
  else if (part.type == 'tool') {
    buf.vars('code').gotContent = 1
    handleToolPart(buf, part)
  }
}

function partCache
(view) {
  let cache

  cache = view.vars('code').partEls
  if (cache == null) {
    cache = new Map()
    view.vars('code').partEls = cache
  }
  return cache
}

// A streaming tool's input arrives as raw JSON fragments, one delta at a time,
// so it is not parsed into an object here. The tool message may not exist yet:
// a tool handler draws its line only once its input has the key it reads, and
// during streaming the input is still a string. So the first delta draws a
// pending line (the tool name rides the delta for this) and each later one grows
// a preview under it. code-msg-prompt is the one detail style a tool line shows
// without expanding, so the growing JSON is visible while the call is still
// streaming; the ended part carries the parsed input and re-renders the whole
// message through appendToolMsg, which removes this element with it.
function previewToolInput
(buf, callID, delta, sessionID, tool) {
  let exists

  // A tool handler draws its line only once its input has the key it reads, so
  // while the input is streaming nothing may be there. Draw the pending line
  // first (appendToolMsg draws in every box, so it cannot go inside eachOut).
  exists = buf.views.some(view => Boolean(view.eleOrReserved?.querySelector('.code-msg-tool[data-callid="' + callID + '"]')))
  if (exists == 0)
    Ui.appendToolMsg(buf, callID, 'Tool call: ' + (tool || '?') + ' (streaming)', 0, { sessionID })

  Util.eachOut(buf, sessionID, (view, w, box) => {
                                 let el, previewEl

                                 el = box.querySelector('.code-msg-tool[data-callid="' + callID + '"]')
                                 if (el == null)
                                   return
                                 previewEl = el.querySelector('.code-msg-input')
                                 if (previewEl == null) {
                                   previewEl = divCl('code-msg-text code-msg-prompt code-msg-input', '')
                                   el.append(previewEl)
                                 }
                                 Ui.withScroll(w, () => previewEl.innerText = (previewEl.innerText || '') + delta)
                               })
}

function handlePartDelta
(buf, event) {
  let chunked, delta, field, opened, partID, sessionID

  delta = event.properties.delta
  field = event.properties.field
  partID = event.properties.partID
  sessionID = event.properties.sessionID

  if (sessionID == buf.vars('code').sessionID)
    clearRetry(buf)

  // A streaming tool's input is a JSON fragment, not assistant text, so it grows
  // the pending tool line's preview instead of a message box.
  if ((field == 'input') && delta) {
    previewToolInput(buf, partID, delta, sessionID, event.properties.tool)
    return
  }

  // A delta's text belongs to a child session when it is that child's streamed
  // output, which is what its result is compared against when the call
  // completes.
  if ((field == 'text') && delta && Util.isChildSession(buf, sessionID))
    Subagent.noteDelta(buf, sessionID, delta)

  // A reconnect can drop the started event that names a text part, leaving the
  // delta with part id 0. No element can own it, and the ended part carries the
  // whole text, so leave the delta to that rather than drawing a thinking block
  // (or a second assistant message) for it.
  if (field == 'text' && (partID || 0) == 0)
    return

  // A box that holds this part's thinking block makes the delta thinking text.
  // Ask every box, not the one view anyView happens to return: appendThinking
  // draws the block where it is missing and chunks the delta into the boxes
  // that have it, so one view must not decide for another.
  if (field == 'text' && delta) {
    let think

    think = 0
    Util.eachOut(buf, sessionID, (view, w, box) => {
                                   if (PartCache.find(partCache(view), box, partID, 'code-msg-thinking', 'think'))
                                     think = 1
                                 })
    if (think) {
      Ui.appendThinking(buf, delta, partID, 0, sessionID)
      return
    }
  }

  // chunkText and appendMsg draw in every view at once, so each is called at
  // most once however many boxes this delta reaches; calling either per box
  // appends the same delta once per view.
  chunked = 0
  opened = 0
  Util.eachOut(buf, sessionID, (view, w, box) => {
                                 let cache, mdEl, msgEl, textEl

                                 cache = partCache(view)
                                 msgEl = PartCache.find(cache, box, partID, 'code-msg-assistant', 'msg')
                                 textEl = msgEl?.querySelector('.code-msg-text')
                                 mdEl = msgEl?.querySelector('.code-markdown-ed')
                                 if (textEl && field == 'text')
                                   Ui.withScroll(w, () => textEl.innerText = (textEl.innerText || '') + delta)
                                 else if (mdEl && field == 'text' && view.vars('code').partEds?.[partID]) {
                                   if (chunked == 0) {
                                     chunked = 1
                                     Ui.chunkText(buf, partID, delta)
                                   }
                                 }
                                 else if (mdEl && field == 'text') {
                                   let contentEl

                                   // A box whose content was copied (a split, or a view
                                   // from another window) has the element but no editor
                                   // in its own vars, so the delta goes into the rendered
                                   // node and the ended part builds that view's editor.
                                   contentEl = msgEl.querySelector('.cm-content')
                                   if (contentEl)
                                     Ui.withScroll(w, () => contentEl.innerText = (contentEl.innerText || '') + delta)
                                 }
                                 else if (field == 'text' && msgEl == null && opened == 0) {
                                   // The element the part's started event would have
                                   // drawn is gone (a re-render), so the delta opens
                                   // the assistant text box itself; the ended part then
                                   // finishes that message. It draws in every box and
                                   // seeds the part's text, so no chunk follows.
                                   opened = 1
                                   chunked = 1
                                   Ui.appendMsg(buf, 0, delta, partID, 0, { sessionID })
                                 }
                               })
}

function handleSubagentIdle
(buf, event) {
  let sessionID

  sessionID = event.properties.sessionID
  // A child's idle is the lane's end. The status stream is not guaranteed to
  // deliver a separate idle, so the lane's own state has to be told here.
  // The lane stays routed (`subagentIds` keeps its id): a child can be prompted
  // again after it went idle, and then it has to reach its tab -- and its busy
  // status has to reopen the lane -- instead of being dropped at the filter.
  Subagent.childStatus(buf, sessionID, 'idle')
}

function ensureTitle
(c, buf, sessionID, text) {
  if (buf.vars('code').prompt)
    return
  if (buf.vars('code').titleUpdated)
    return
  buf.vars('code').titleUpdated = 1
  c.session.update({ sessionID,
                     title: text })
    .catch(err => Mess.warn('CO title err: ' + err.message))
}

// v2 rejects an unknown model variant at execution time, so only send one the
// model advertises in its catalog. A catalog we cannot read (offline, server
// still starting) says nothing about the variant, so keep it and let the send
// report the real error.
async function resolveVariant
(c, buf, providerID, modelID, variant) {
  let models, model

  if (variant == undefined || variant.length == 0)
    return variant
  try {
    models = await c.model.list({ location: { directory: Util.apiDir(buf) } },
                                { signal: AbortSignal.timeout(30000) })
  }
  catch {
    return variant
  }
  model = (models.data || []).find(m => m.providerID == providerID && m.modelID == modelID)
  if (model == undefined)
    return variant
  if ((model.variants || []).some(v => v.id == variant))
    return variant
  Ui.appendMsg(buf, 'assistant', 'Warning: variant "' + variant + '" unavailable for ' + providerID + '/' + modelID + ' (omitting)')
  return 0
}

// How long each startup step may take before it is called a stall. Booting the
// per-location services is the slow one in practice; the rest are local calls
// against a server that has already answered a health check. The prompt is not
// bounded: a turn can legitimately run for minutes.
let startupLimits

startupLimits = { session: 60000, boot: 60000, stream: 15000, model: 60000, agent: 60000 }

// A step's `run` is handed the signal, but not every run can use it: the stream
// step awaits the buffer's `streamReady` promise, which knows nothing about the
// step's clock. Racing the wait here is what makes the timeout and sendCtrl
// apply to every step, not only the ones that pass the signal to a request.
function untilAborted
(p, signal) {
  let onAbort

  function settle
  (fn, val) {
    signal.removeEventListener('abort', onAbort)
    fn(val)
  }

  return new Promise((resolve, reject) => {
                       onAbort = () => reject(signal.reason)
                       if (signal.aborted)
                         return onAbort()
                       signal.addEventListener('abort', onAbort, { once: 1 })
                       Promise.resolve(p).then(res => settle(resolve, res),
                                               err => settle(reject, err))
                     })
}

// A stalled request prints nothing, so the last line in the buffer stays
// 'Creating session...' whatever step is actually stuck. Name the step when it
// turns slow, retry it once, and fail it with its name when it runs out of
// time: a stall then reads as a stall instead of a hang, and a server that was
// only slow is not thrown away.
//
// `limit` overrides the step's time limit (tests pass a short one).
export
async function startupStep
(buf, c, name, run, limit) {
  let ms, i, t0, err, out

  ms = limit || startupLimits[name] || 30000
  i = 0
  err = 0
  while (i < 2) {
    let signal, slow

    i++
    t0 = Date.now()
    slow = setTimeout(() => {
                        Ui.appendMsg(buf, 0, '\u{1F331} waiting on ' + name + ' (still no answer after 5s)...', undefined, undefined, { log: 1 })
                        Ui.updateStatus(buf, '\u{1F501} ' + name, '', '')
                      }, 5000)
    signal = AbortSignal.any([ AbortSignal.timeout(ms), buf.vars('code').sendCtrl.signal ])
    try {
      let res

      res = await untilAborted(run(signal), signal)
      clearTimeout(slow)
      return res
    }
    catch (e) {
      clearTimeout(slow)
      err = e
      if (signal.reason?.name == 'TimeoutError' && i < 2)
        Ui.appendMsg(buf, 0, '\u{1F331} ' + name + ' timed out, trying once more...', undefined, undefined, { log: 1 })
      else
        break
    }
  }
  out = new Error(name + ' step failed after ' + (Date.now() - t0) + 'ms: ' + (err?.message || err))
  out.startupStep = name
  out.client = c
  throw out
}

// A stalled step has to say whether the server answers, whether the location
// it waits on exists, and whether the session is readable. Every probe is
// bounded, so a wedged server cannot stall the report about the wedge.
async function startupReport
(buf, c, step) {
  let state

  function say
  (line) {
    Ui.appendMsg(buf, 0, line, undefined, undefined, { log: 1 })
    // The renderer log is not in the logfile, so mirror the line there too.
    Tron.acmd('log', [ line ]).catch(() => {})
  }

  function probe
  (label, fn) {
    return Promise.resolve()
      .then(fn)
      .then(res => {
              say('startup: ' + label + ' ok' + (res == undefined ? '' : ': ' + res))
            }, err => {
                 say('startup: ' + label + ' failed: ' + (err?.message || err))
               })
  }

  state = buf.vars('code')

  say('startup: step=' + (step || 'manual')
      + ' busy=' + (state.busy || 0)
      + ' session=' + (state.sessionID || 'none')
      + ' server=' + (state.serverUrl || 'none')
      + ' gen=' + (state.sendGen || 0)
      + ' container=' + (state.containerName || 'none'))

  if (c == null) {
    say('startup: no client yet')
    return
  }

  await probe('server', async () => {
                          let info

                          info = await c.server.info({ signal: AbortSignal.timeout(3000) })
                          return 'pid=' + info.pid + ' version=' + info.version
                        })
  await probe('locations', async () => {
                             let dirs

                             dirs = await c.debug.location.list({ signal: AbortSignal.timeout(3000) })
                             return dirs.length + ' loaded, ours='
                                 + (dirs.some(r => r.directory && Util.sameDir(r.directory, buf.dir)) ? 'yes' : 'no')
                                 + ' (' + dirs.map(r => r.directory).join(', ') + ')'
                           })
  if (state.sessionID)
    await probe('session', async () => {
                             await c.session.get({ sessionID: state.sessionID },
                                                 { signal: AbortSignal.timeout(3000) })
                             return 'readable'
                           })
}

// The container's own account, from `bin/code-diag`, asked while it still
// exists: whether it is running, whether its port answers from the host, and
// whether it answers from inside it. Those three answers are the difference
// between a crash, docker's plumbing, and a blocked server -- and the `code.close`
// a few lines below destroys all of them. Bounded by the main process, and a
// failure to ask is a missing paragraph, not a second error.
async function startupDiag
(buf) {
  let state, res, verdict

  state = buf.vars('code')

  if (state.containerName == null || state.containerName.length == 0)
    return 'unknown'

  try {
    res = await Tron.acmd('code.diag', [ state.containerName ])
  }
  catch {
    return 'unknown'
  }

  verdict = res?.verdict || 'unknown'
  (res?.lines || []).forEach(line => {
                               if (line.length == 0)
                                 return
                               Ui.appendMsg(buf, 0, line, undefined, undefined, { log: 1 })
                               Tron.acmd('log', [ line ]).catch(() => {})
                             })
  return verdict
}

// What the reader is told once the container is gone. One sentence used to cover
// all three faults, and it sent everyone to the same place: "the server stopped
// answering", when the container may have exited with a code, or been fine while
// docker's port forward died. The verdict names which, and the name is there so the
// same probes can be repeated by hand (`bin/code-diag <name>`).
export
function startupClosedText
(buf) {
  let verdict, how

  verdict = buf.vars('code').diagVerdict
  how = buf.vars('code').containerName
        ? ' (`bin/code-diag ' + buf.vars('code').containerName + '`)'
        : ''

  if (verdict == 'exited')
    return 'The container exited during startup' + how +
           ', so it was closed. Send again to start a new one.'
  if (verdict == 'port')
    return 'The container was running, but its published port stopped answering' + how +
           ', so it was closed. If it repeats, restart docker: the forward is the fault, not bred.'
  // The one fault here that is fixed by a number, not by a restart: every
  // container runs as one uid, and `fs.inotify.max_user_instances` is per-user, so
  // a machine with enough containers open starves every new server at boot.
  if (verdict == 'inotify')
    return 'The container started but could not watch its workspace: the host is out of inotify ' +
           'instances' + how + ', so it was closed. Raise fs.inotify.max_user_instances, or stop ' +
           'the containers holding them, then send again.'
  if (verdict == 'server')
    return 'The server inside the container stopped answering' + how +
           ', so it was closed. Send again to start a new one.'
  return 'The server stopped answering during startup, so the container was closed' + how +
         '. Send again to start a new one.'
}

// A stop pressed before the prompt went out cancels the send rather than a
// turn, so the chain must not walk on to session.prompt after it, and must not
// report the cancelled request as a startup failure.
function checkSend
(buf, gen) {
  let e

  if (buf.vars('code').sendGen == gen)
    return
  e = new Error('send cancelled')
  e.cancelled = 1
  throw e
}

// A chain that a newer send (or a stop) has superseded must not report its own
// abort as a startup failure.
function sendStale
(buf, gen, err) {
  if (err?.cancelled)
    return 1
  return buf.vars('code').sendGen == gen ? 0 : 1
}

// The lines that explain a wait before the session exists (the docker spawn and
// the session create) are not parts of the turn. They are drawn with ids no
// part can claim, so they are found exactly and can be removed as a unit once
// the turn they announced has started.
let startupSpawnID, startupSessionID

startupSpawnID = 'code-startup-spawn'
startupSessionID = 'code-startup-session'

function clearStartupMsgs
(buf) {
  for (let partID of [ startupSpawnID, startupSessionID ]) {
    for (let view of buf.views) {
      let ed, els, w

      ed = view.vars('code').partEds?.[partID]
      if (ed)
        ed.destroy()
      if (view.vars('code').partEds)
        delete view.vars('code').partEds[partID]
      if (ed && view.vars('code').eds) {
        let i

        i = view.vars('code').eds.indexOf(ed)
        if (i >= 0)
          view.vars('code').eds.splice(i, 1)
      }
      w = view.eleOrReserved?.querySelector('.code-w')
      els = w?.querySelectorAll('.code-msg[data-partid="' + partID + '"]')
      if (els)
        els.forEach(el => el.remove())
    }
    if (buf.vars('code').partTexts)
      delete buf.vars('code').partTexts[partID]
  }
}

function send
(buf, text, provider, model, variant) {
  let agent, tmpID, gen

  // Each send owns a generation and an abort controller: a stop pressed while
  // the startup chain is still running bumps the generation, so the chain sees
  // it at the next step and never reaches the prompt.
  buf.vars('code').sendGen = (buf.vars('code').sendGen || 0) + 1
  buf.vars('code').sendCtrl = new AbortController()
  buf.vars('code').promptSent = 0
  gen = buf.vars('code').sendGen
  buf.vars('code').firstPromptSent = 1
  buf.vars('code').agentStopped = 0
  buf.vars('code').busy = 1
  buf.vars('code').turnActive = 1
  buf.vars('code').netStopped = 0
  buf.vars('code').netHinted = 0
  buf.vars('code').gotContent = 0
  updateNav(buf)
  showBusy(buf)
  // A prompt is about the main conversation, so stop watching a subagent.
  buf.views.forEach(view => Ui.setTab(buf, view, 0))

  provider = provider || Util.getProvider(buf)
  model = model || Util.getModel(buf)
  variant = variant || Util.getVariant(buf)

  agent = Util.getAgent(buf)
  tmpID = 'tmp_' + uuidv4()

  if (buf.vars('code').client == null)
    Ui.appendMsg(buf, 0, 'Spawning docker...', startupSpawnID)
  Ui.appendMsg(buf, 'user', text, undefined, undefined, { agent, messageID: tmpID })

  Comm.ensureClient(buf).then(async c => {
                                let res, sessionID

                                // A stop during the spawn must not go on to create a session.
                                checkSend(buf, gen)
                                updateModelContextLimit(buf, provider, model)

                                // A promptless start defers both the container
                                // and its session until the first prompt, so
                                // the chosen mounts can still apply.
                                sessionID = buf.vars('code').sessionID
                                if (sessionID == null) {
                                  Ui.appendMsg(buf, 0, 'Creating session...', startupSessionID)
                                  res = await startupStep(buf, c, 'session', signal => c.session.create({ location: { directory: Util.apiDir(buf) },
                                                                                                          title: text || ('New session - ' + new Date().toISOString()),
                                                                                                          metadata: sessionMetadata(buf) },
                                                                                                        { signal }))
                                  sessionID = res.id
                                  buf.vars('code').sessionID = sessionID
                                  buf.vars('code').sessionStart = res.time?.created
                                  buf.vars('code').deferSpawn = 0
                                  buf.vars('code').startupPending = 0
                                }

                                checkSend(buf, gen)

                                // The first session-scoped request is what boots the
                                // per-location services, so give it its own step: a slow
                                // boot then does not look like a slow model switch.
                                await startupStep(buf, c, 'boot', signal => c.session.get({ sessionID }, { signal }))
                                checkSend(buf, gen)

                                Ev.startSub(buf, events)

                                await startupStep(buf, c, 'stream', () => buf.vars('code').streamReady)

                                updateBufAgent(buf, agent)

                                variant = await resolveVariant(c, buf, provider, model, variant)
                                checkSend(buf, gen)

                                await startupStep(buf, c, 'model', signal => c.session.switchModel({ sessionID, model: { id: model, providerID: provider, variant: variant || undefined } },
                                                                                                   { signal }))
                                checkSend(buf, gen)
                                await startupStep(buf, c, 'agent', signal => c.session.switchAgent({ sessionID, agent }, { signal }))
                                checkSend(buf, gen)

                                buf.vars('code').promptSent = 1
                                res = await c.session.prompt({ sessionID, text })

                                // The server has accepted the turn, so the wait
                                // the startup lines explained is over and they
                                // must not stay above the first message.
                                if (buf.vars('code').sendGen == gen)
                                  clearStartupMsgs(buf)

                                if (res?.id)
                                  Ui.setMessageID(buf, tmpID, res.id)

                                ensureTitle(c, buf, sessionID, text)

                                if (provider == 'openrouter' || provider == 'deepinfra')
                                  updateCredits(buf, provider)
                              }).catch(async err => {
                                         // A cancelled send is already reported by cancelSend; this
                                         // chain only has to stop, not reset what a newer state owns.
                                         if (sendStale(buf, gen, err))
                                           return

                                         // A failed startup must not leave a
                                         // progress line for a wait that is over.
                                         clearStartupMsgs(buf)
                                         // Probe the server before the teardown below takes it
                                         // away: the report is the only record of why the step
                                         // stalled. Each probe is bounded, so this cannot hang.
                                         if (err.startupStep) {
                                           Ui.updateStatus(buf, '🔁 startup report', '', '')
                                           await startupReport(buf, err.client, err.startupStep)
                                           // After the server's side of the story, the
                                           // container's: whether it is even running, and
                                           // whether its port answers from inside. Before
                                           // the close below, which is what destroys both.
                                           buf.vars('code').diagVerdict = await startupDiag(buf)
                                         }
                                         Ui.appendMsg(buf, 'assistant', 'Error: ' + (err.message || JSON.stringify(err)))
                                         buf.vars('code').busy = 0
                                         buf.vars('code').turnActive = 0
                                         buf.vars('code').client = 0
                                         buf.vars('code').streamActive = 0
                                         if (err.startupStep) {
                                           // A server that stopped answering stays that way,
                                           // and its container left running would block the next
                                           // spawn with a name clash. Close it and let the next
                                           // send start a fresh one.
                                           buf.vars('code').spawnedBufferID = 0
                                           Tron.acmd('code.close', [ buf.id ])
                                           Ui.appendMsg(buf, 0, startupClosedText(buf), undefined, undefined, { log: 1 })
                                           Ui.updateStatus(buf, 'OK', '', '', VopenCode.version)
                                           return
                                         }
                                         Ev.startSub(buf, events)
                                       })
}

// Steers this buffer is waiting on, by the inbox id the server reports them
// under, with the session each belongs to. A steer is drawn with an hourglass
// until the inbox delivers it; the entry is what tells `delivered` and
// `cancelled` which drawn message to change, and the context menu what it may
// still cancel.
function steers
(buf) {
  return buf.vars('code').steers || (buf.vars('code').steers = new Map())
}

// Whether a prompt keyed by this inbox id is already on screen. `steers` only
// knows the steers this run sent; an ordinary prompt is drawn from its send and
// keyed by the same id the inbox reports, so a restore has to look at the
// transcript as well or a reconnect would draw it twice.
function hasMessage
(buf, sessionID, inboxID) {
  let found

  found = 0
  Util.eachOut(buf, sessionID, (view, w, box) => {
                                 if (box.querySelector('[data-messageid="' + inboxID + '"]'))
                                   found = 1
                               })
  return found
}

// Prompt a lane instead of starting this buffer's own turn. It is a steer: the
// server holds it in the child's inbox and delivers it at the child's next step
// boundary, so a sub that is working gets the correction in this turn, and an
// idle lane -- a finished one included -- starts a turn of its own. None of the
// main turn moves: the child has its own agent and model, and the view stays on
// the lane the reader is in.
function steerLane
(buf, sessionID, text) {
  Comm.ensureClient(buf).then(async c => {
                                let res

                                res = await c.session.prompt({ sessionID, text, delivery: 'steer' })
                                // Draw it as soon as the inbox has it, keyed by
                                // the id the delivery reports: a steer can wait
                                // behind a long tool call, and waiting for the
                                // delivered event would leave the reader with
                                // nothing after Enter. `ensureUserMsg` updates
                                // this message when that event arrives, and does
                                // not add a second one if it arrived first.
                                if (res?.id) {
                                  steers(buf).set(res.id, { sessionID })
                                  Ui.ensureUserMsg(buf, sessionID, text, res.id, res.id, { pending: 1 })
                                }
                              }).catch(err => Mess.yell('Steer failed: ' + (err?.message || err)))
}

// A steer to this buffer's own running turn: the server holds it in the
// session's inbox and delivers it at the next step boundary, so the agent gets
// the correction inside the turn. None of the turn's state is touched -- the send
// that started it owns that -- and the agent and model stay as the turn began,
// which is why this does not go through `send`.
function steerMain
(buf, sessionID, text) {
  Comm.ensureClient(buf).then(async c => {
                                let res

                                res = await c.session.prompt({ sessionID, text, delivery: 'steer' })
                                // Drawn now and keyed by the inbox id, with the
                                // hourglass until the delivery clears it: the
                                // agent does not see it until its next step.
                                if (res?.id) {
                                  steers(buf).set(res.id, { sessionID })
                                  Ui.appendMsg(buf, 'user', text, undefined, undefined, { agent: Util.getAgent(buf),
                                                                                          messageID: res.id,
                                                                                          pending: 1 })
                                }
                              }).catch(err => Mess.yell('Steer failed: ' + (err?.message || err)))
}

// A steer lives only in the inbox until the agent's next step, so a reconnect, a
// buffer opened after the fact, or a prompt this run did not send (another
// client) leaves a message the app never drew. The inbox is the truth for that:
// list it for the main session and every lane, and draw the entries that are not
// drawn already.
async function restoreInbox
(buf) {
  let c, sessions, state

  state = buf.vars('code')
  if (state?.sessionID == null)
    return
  sessions = [ state.sessionID ]
  if (state.subagents)
    state.subagents.forEach(sub => sessions.push(sub.sessionID))
  try {
    c = await Comm.ensureClient(buf)
  }
  catch {
    return
  }
  for (let sessionID of sessions)
    try {
      let items

      items = await c.session.inbox.list({ sessionID })
      items.forEach(item => {
                      let text

                      text = item.payload?.text || ''
                      // Only a prompt still waiting on the agent is worth a
                      // message; a synthetic, compaction or move entry is not
                      // something the reader typed.
                      if ((item.type == 'user') && (text.length > 0) && (steers(buf).has(item.id) == 0)
                          && (hasMessage(buf, sessionID, item.id) == 0)) {
                        steers(buf).set(item.id, { sessionID })
                        // No scroll: a restored prompt is not the newest thing
                        // on screen, and the transcript may have filled in since
                        // it was sent.
                        Ui.ensureUserMsg(buf, sessionID, text, item.id, item.id,
                                         { pending: 1 })
                      }
                    })
    }
    catch {
    }
}

function viewMessageJSON
(buf, messageID, pane) {
  pane = pane || Pane.current()
  Comm.ensureClient(buf).then(async c => {
                                let res

                                res = await c.session.message.get({ sessionID: buf.vars('code').sessionID, messageID })
                                Ed.make(pane,
                                        { name: 'code-msg-' + messageID.replace(/^msg_/, '') + '.json',
                                          dir: buf.dir },
                                        view => {
                                          view.buf.opts.set('core.lang', 'json')
                                          view.insert(JSON.stringify(res, null, 2))
                                          view.buf.modified = 0
                                        })
                              }).catch(err => {
                                         Mess.yell('View failed: ' + err.message)
                                       })
}

// v2 has no per-message delete. The closest thing is a revert to the message,
// which removes it and everything after it, so the ui says so before doing it.
// Files the agent changed are left alone (stage's default would restore them).
// Only offered on user messages: reverting from an assistant message would
// leave the prompt that caused it behind.
export
async function removeFromMessage
(buf, messageID) {
  let sessionID

  sessionID = buf.vars('code').sessionID
  buf.vars('code').busy = 1
  Ui.updateStatus(buf, '🔃 Removing...', '', '', '')
  try {
    let c

    c = await Comm.ensureClient(buf)
    await c.session.revert.stage({ sessionID, messageID, files: false })
    await c.session.revert.commit({ sessionID })
    await reloadTranscript(buf, c)
    Mess.say('Removed')
  }
  catch (err) {
    Mess.yell('Remove failed: ' + err.message)
  }
  finally {
    buf.vars('code').busy = 0
    Ui.updateStatus(buf, 'OK', '', Util.calculateTokenPercentage(buf), '')
  }
}

// Render the session's transcript again from the server, eg after a revert
// removed messages.
async function reloadTranscript
(buf, c) {
  let fetched, loaded

  Ui.clearMsgs(buf)
  Subagent.repaint()
  Ui.updateStatus(buf, '🔃 Loading session...', '', '', '')
  fetched = await Sessions.fetchMessages(c, buf.vars('code').sessionID)
  loaded = await Sessions.fetchSubagentMessages(c, fetched.data,
                                                { sessionID: buf.vars('code').sessionID, dir: buf.dir })
  await new Promise(resolve => Sessions.renderHistory(buf, fetched.data, loaded.children, resolve, loaded.infos))
  Ui.appendSkipped(buf, fetched.dropped)
  // A steer is in the inbox, not the transcript, so the reload above drew none
  // of them; a pending one is still waiting and belongs back on screen.
  restoreInbox(buf)
}

// The message element under a click. Assistant and thinking messages hold their
// own row; user messages put the timestamp row after the bubble.
function messageEl
(target) {
  let el, prev

  el = target?.closest?.('.code-msg')
  if (el)
    return el
  el = target?.closest?.('.code-msg-ts')
  prev = el?.previousElementSibling
  if (prev?.classList.contains('code-msg'))
    return prev
  return 0
}

// The message the context menu was opened on. Items are dispatched from the
// menu itself, so the click that matters is the one that opened it, not the
// item click. The pane is the one the menu was opened in, which need not be
// current by the time an item runs.
function menuMessage
() {
  let p, win, target

  win = Win.current()
  p = win?.context?.pane || Pane.current()
  target = win?.context?.target
  return { pane: p,
           buf: p?.buf,
           el: messageEl(target),
           messageID: target?.closest?.('[data-messageid]')?.dataset.messageid }
}

// The markdown link the context menu was opened on. Items are dispatched from
// the menu, so the click that names the link is the one that opened it, and the
// item itself carries no url.
function menuLink
() {
  let link

  link = Win.current()?.context?.target?.closest?.('.code-md-link')
  return link?.dataset.url
}

// The system browser, the same destination as a middle click on the link. The
// current pane keeps the buffer it was reading; only the desktop opens.
function openLinkExternally
() {
  let url

  url = menuLink()
  if (url == null || url.length == 0) {
    Mess.yell('No link under the menu')
    return
  }
  Tron.cmd('shell.open', [ url ], err => {
                                    if (err)
                                      Mess.yell('shell.open: ' + err.message)
                                  })
}

// The raw markdown behind a rendered message. The markdown view hides the
// marks (** and # etc) and replaces tables with widgets, so copying the
// selection loses them; partTexts keeps what the server sent.
function messageMarkdown
(buf, el) {
  let partID, parts, textEl

  partID = el.dataset.partid
  parts = buf.vars('code').partTexts
  if (parts && partID && Object.hasOwn(parts, partID))
    return parts[partID]
  textEl = el.querySelector('.code-msg-text')
  return (textEl || el).innerText
}

function copyMessage
() {
  let buf, el, text

  ({ buf, el } = menuMessage())
  if (el == null)
    return
  text = messageMarkdown(buf, el).trim()
  if (text.length == 0) {
    Mess.yell('Nothing to copy')
    return
  }
  Cut.add(text)
  Mess.say('Copied as markdown')
}

function viewMessage
() {
  let buf, messageID, pane

  ({ buf, messageID, pane } = menuMessage())
  if (messageID == null || messageID.length == 0)
    return
  viewMessageJSON(buf, messageID, pane)
}

// reverting deletes the message and everything after it, so only offer it
// where that means "drop this prompt and the turn it started"
function removeFromHere
() {
  let buf, el, messageID, pane

  ({ buf, el, messageID, pane } = menuMessage())
  if (el == null || messageID == null || messageID.length == 0)
    return
  if (buf.vars('code').busy) {
    Mess.yell('Agent is busy')
    return
  }
  // the confirm is a row in the pane, so it has to be the pane the menu was
  // opened in, not whatever pane happens to be current
  pane?.focus()
  Prompt.yn('Remove this prompt and everything after it? File changes are kept.',
            { icon: 'arrow-left',
              nest: 1 },
            yes => {
              if (yes)
                removeFromMessage(buf, messageID)
            })
}

// A steer still waiting in an inbox never became a message. The server owns the
// queue, so this asks it to drop the entry; `inbox.cancelled` is what removes the
// drawn prompt, so a cancel that loses a race to delivery leaves the message
// standing rather than hiding one the agent did receive.
async function cancelSteer
() {
  let buf, messageID, rec

  ({ buf, messageID } = menuMessage())
  rec = (buf && messageID) ? steers(buf).get(messageID) : 0
  if (rec == null) {
    Mess.yell('That steer is already delivered')
    return
  }
  try {
    let c

    c = await Comm.ensureClient(buf)
    await c.session.inbox.cancel({ sessionID: rec.sessionID, inboxID: messageID })
  }
  catch (err) {
    Mess.yell('Cancel steer failed: ' + (err?.message || err))
  }
}

function isWebURL
(url) {
  return url?.startsWith('http://') || url?.startsWith('https://')
}

// The message items on the context menu, which is where they belong now that
// the ⋯ button on each message is gone. A click that is not on a message gets
// none of them.
function contextItems
(buf, target) {
  let el, items, link, messageID

  items = []
  // A markdown link already opens on a click; the menu adds the external
  // browser, which until now only the middle button knew about. Only http(s)
  // has a browser to go to -- a relative link is a file, and a fragment is a
  // place in this buffer that `open externally` scrolls to.
  link = target?.closest?.('.code-md-link')
  if (isWebURL(link?.dataset.url))
    items.push({ name: 'Open Externally', cmd: 'open link externally' })
  messageID = target?.closest?.('[data-messageid]')?.dataset.messageid
  if (messageID == null || messageID.length == 0)
    return items
  el = messageEl(target)
  if (el)
    items.push({ name: 'Copy As Markdown', cmd: 'copy message' })
  items.push({ name: 'View JSON', cmd: 'view message json' })
  if (buf.vars('code').steers?.has(messageID))
    items.push({ name: 'Cancel Steer', cmd: 'cancel steer' })
  if (el && Css.has(el, 'code-msg-user'))
    items.push({ name: 'Remove From Here',
                 cmd: 'remove from here',
                 enable: buf.vars('code').busy ? 0 : 1 })
  return items
}

// Before the prompt goes out there is no turn to interrupt: the thing to stop
// is the pending send, so the chain is abandoned and the message never leaves.
function cancelSend
(buf) {
  let state

  state = buf.vars('code')
  state.sendGen = (state.sendGen || 0) + 1
  state.sendCtrl?.abort()
  state.sendCtrl = new AbortController()
  state.busy = 0
  state.turnActive = 0
  state.promptSent = 0
  state.recovering = 0
  state.netStopped = 0
  Ui.appendMsg(buf, 0, 'Send cancelled', undefined, undefined, { log: 1 })
  Ui.updateStatus(buf, 'OK', '', '', VopenCode.version)
  Mess.yell('Send cancelled')
}

function stopLane
(buf, sub) {
  let sessionID

  // A lane that has already ended has nothing to interrupt, and its mark must
  // not be repainted as a stop because someone pressed `s s` on its tab.
  if (Util.isSubagentActive(sub) == 0) {
    Mess.yell('That lane is not running')
    return
  }
  sessionID = sub.sessionID
  // The idle that follows the interrupt ends the lane as stopped rather than
  // done. It is the same flag a stopped turn's reconcile sets.
  sub.stopped = 1
  Comm.ensureClient(buf).then(async client => {
                                try {
                                  let res

                                  res = await Stop.cancel(client, sessionID, { signal: AbortSignal.timeout(10000) })
                                  // A dropped stream can lose the idle that ends a
                                  // lane, so once the server has accepted the stop
                                  // say it ended here rather than leave it on ◌.
                                  if (res?.interrupted == 0)
                                    sub.stopped = 0
                                  Subagent.childStatus(buf, sessionID, 'idle')
                                  if (sub.stopped) {
                                    let text

                                    text = Util.subagentTitle(sub.desc, sub.agent, Util.laneWord(sub))
                                           + ' was stopped by the user and will not continue.'
                                    // The note belongs in the main session's context,
                                    // not its transcript: a synthetic message with no
                                    // description is context only, and `resume: false`
                                    // does not wake an idle turn.
                                    try {
                                      await client.session.synthetic({ sessionID: buf.vars('code').sessionID,
                                                                       text,
                                                                       resume: false })
                                    }
                                    catch (err) {
                                      Mess.warn('CO lane stop note failed: ' + err.message)
                                    }
                                    Mess.yell('Stopped lane')
                                  }
                                }
                                catch (err) {
                                  sub.stopped = 0
                                  Mess.yell('Stop failed: ' + err.message)
                                }
                              }).catch(err => {
                                         sub.stopped = 0
                                         Mess.yell('Stop failed: ' + err.message)
                                       })
}

function stopAgent
(buf, sessionID) {
  let state, sub

  state = buf.vars('code')
  sub = state.subagents?.get(sessionID)
  if (sub) {
    stopLane(buf, sub)
    return
  }
  // `promptSent` only says this buffer's own send left. A turn the server
  // started by itself -- a stopped lane's report waking Main, an answered
  // question, a session another client is running -- leaves it at 0 (or unset,
  // on a session created without a prompt), and a busy status sets `turnActive`
  // alone. Stopping one of those is still a stop.
  if ((state.promptSent || 0) == 0) {
    if (state.busy) {
      cancelSend(buf)
      return
    }
    if ((state.turnActive || 0) == 0) {
      Mess.yell('Nothing to stop')
      return
    }
  }
  state.agentStopped = 1
  Comm.ensureClient(buf).then(async client => {
                                try {
                                  await Stop.cancel(client, sessionID, { signal: AbortSignal.timeout(10000) })
                                  Mess.yell('Stopped agent')
                                }
                                catch (err) {
                                  Mess.yell('Stop failed: ' + err.message)
                                }
                              }).catch(err => {
                                         Mess.yell('Stop failed: ' + err.message)
                                       })
}

// The session `s s` acts on: the lane whose tab is showing, or the main turn
// when Main is showing or that lane has already ended. A subsession outlives
// the turn that made it, so the tab, not the buffer's own session, says what
// the reader is looking at.
function stopTarget
(buf) {
  let state, sub, tab, view

  state = buf.vars('code')
  if (state == null)
    return
  view = paneView(buf)
  tab = view?.vars('code')?.tab
  sub = tab ? state.subagents?.get(tab) : 0
  if (sub && Util.isSubagentActive(sub))
    return sub.sessionID
  return state.sessionID
}

// The lane a prompt goes to: the child session whose tab the view is showing,
// or 0 for Main. Unlike `stopTarget` a finished lane is still a target -- the
// server starts it again (see `handleSubagentIdle`), which is what the plus in a
// done lane's header offers.
function promptLane
(buf, view) {
  let tab

  tab = view?.vars('code')?.tab
  return (tab && buf.vars('code').subagents?.get(tab)) ? tab : 0
}

function stop
() {
  let buf, sessionID

  buf = Pane.current().buf
  sessionID = stopTarget(buf)

  if (sessionID)
    stopAgent(buf, sessionID)
  else
    Mess.yell('missing sessionID')
}

function stopWithCaution
() {
  let pending

  if (stopTimeout) {
    clearTimeout(stopTimeout)
    stopTimeout = 0
    pending = stopPending
    stopPending = 0
    if (pending) {
      Ui.setStopWarn(pending.buf, 0)
      stopAgent(pending.buf, pending.sessionID)
    }
    return
  }
  pending = { buf: Pane.current().buf, sessionID: 0 }
  pending.sessionID = stopTarget(pending.buf)
  if (pending.sessionID == null) {
    Mess.yell('missing sessionID')
    return
  }
  // The second `s` has to mean what the first named: a lane can finish, or the
  // reader can switch tabs, in between.
  stopPending = pending
  Ui.setStopWarn(pending.buf, 1)
  Mess.yell('Again to stop agent')
  stopTimeout = setTimeout(() => {
                             stopTimeout = 0
                             stopPending = 0
                             Ui.setStopWarn(pending.buf, 0)
                             Mess.yell('stop timed out')
                           }, 5000)
}

// One row per buffer with agent work in flight, for the quit confirm: js/ owns
// no code state, so it asks this through `Ext.get('code')` on the way out and
// builds the same name/detail list the modified-file confirm uses.
export
function busyAgents
() {
  return Buf.filter(b => (b.mode?.key == 'code') && Util.isAgentBusy(b))
    .map(b => [ b.name, b.vars('code').sessionTitle || Util.getAgent(b) ])
}

// The Assist sidebar lists the tabs; a click there switches the code view the
// sidebar is describing.
// The sidebar's filter row: show all subagents, or only the lanes still
// running. The click is dispatched through data-run like a subagent row.
function toggleSubagentFilter
(u, we) {
  let buf, row, state

  row = we?.e?.target?.closest?.('[data-run="code subagents filter"]')
  if (row == null)
    return
  buf = Buf.find(b => b.id == +row.dataset.bufid)
  if (buf == null)
    return
  state = buf.vars('code')
  // Unset means the initial state: every lane is listed. The first click
  // narrows the list to the running ones.
  state.subagentsActive = state.subagentsActive ? 0 : 1
  if (state.subagentsActive)
    reconcileLanes(buf, 0)
  // `refreshFor` resolves the view from each sidebar's own tab. Passing a view
  // picked by focus meant the click that got us here (in the sidebar) made the
  // match fail, and the fallback could redraw against a different view of this
  // buffer altogether.
  Assist.refreshFor()
  Subagent.repaint()
}

function selectSubagent
(u, we) {
  let buf, row, view

  row = we?.e?.target?.closest?.('[data-run="code subagent"]')
  if (row == null)
    return
  buf = Buf.find(b => b.id == +row.dataset.bufid)
  view = buf?.views.find(v => v.vid == +row.dataset.viewid)
  if (view == null) {
    Mess.yell('That code buffer is no longer shown')
    return
  }
  // `setTab` moves the emphasis, from the state it just changed. Doing it here as
  // well would be a second source of truth for what is on screen.
  Ui.setTab(buf, view, row.dataset.sessionid)
}

// Switch to a lane's tab, or back to Main. Clicked from three places -- a tab
// head's Main link, the word on a lane's line in the transcript, and the `m`
// key -- so it is one command rather than a handler per caller.
//
// Nothing here can take a buffer: `Cmd.run` hands a callback the universal
// argument, never the buffer it resolved the command through. A link that knows
// which buffer it was drawn for says so in `data-bufid`; the key, which has none,
// acts on whatever pane has focus.
//
// Not exported: the module's own `init` is the only caller (the `Cmd.add` below),
// and nothing in the tree names `Code.laneTab`.
function laneTab
(buf, we) {
  let row, sessionID, view

  // Named on the element, so a link drawn in one code buffer cannot switch a
  // different one that happens to be under the pointer.
  row = we?.e?.target?.closest?.('[data-run="code lane tab"]')
  if (row) {
    // The tab head's Main link and a sidebar row name the buffer they were
    // drawn for. The word on a lane's line in the transcript cannot: it is a
    // label, built without a view, so its buffer is the one whose pane the
    // click landed in.
    buf = row.dataset.bufid ? Buf.find(b => b.id == +row.dataset.bufid)
                            : Pane.holding(row)?.buf
    sessionID = row.dataset.sessionid || 0
    if (buf == null)
      return
  }
  else
    sessionID = 0
  view = paneView(buf)
  if (view == null)
    return
  Ui.setTab(view.buf, view, sessionID)
}

// The icon on a live sleep line ends that wait only. It cannot be the session
// interrupt: that stops every tool in the turn and settles the call as
// interrupted, while this one asks the sleep plugin to end the wait and settle
// the call completed, so the model carries on with the next step. The result it
// gets names the user, so the stop does not read as a tool limit.
//
// Not exported: the module's own `init` is the only caller (the `Cmd.add`
// below), and nothing in the tree names `Code.stopSleep`.
async function stopSleep
(u, we) {
  let buf, callID, el

  // Its own command name, so a click on another link can not end a wait.
  el = we?.e?.target?.closest?.('[data-run="stop sleep"]')
  if (el == null)
    return
  // A label is built without a view, so the line's buffer is the one whose pane
  // the click landed in, exactly as the lane-tab word resolves its own.
  buf = Pane.holding(el)?.buf
  callID = el.dataset.callid
  if ((buf == null) || (callID == null))
    return
  try {
    await Comm.stopSleep(buf, callID)
  }
  catch (err) {
    Mess.yell('Stop sleep failed: ' + (err?.message || err))
  }
}

// The view of `buf` a bare command acts on: the focused pane's when it shows
// this buffer, else the first. A key pressed in a code buffer has focus in it,
// so that is the common case, and two views of one buffer differ only in which
// tab each is showing.
function paneView
(buf) {
  let p, view

  // `Cmd.run` hands a callback the universal argument, not the buffer, so a
  // command that is bound to a key arrives with nothing here and has to find one.
  // The buffer is whatever has focus: the binding belongs to its mode.
  buf = buf || Pane.current()?.buf
  if (buf == null)
    return
  p = Pane.current()
  view = (p?.buf == buf) ? p.view : 0
  return view || buf.views?.[0]
}

// Back to the main transcript. From Main, `m` goes the other way: to the first
// lane still running, so the key that leaves a lane also opens one -- the work a
// prompt started is one press away rather than a hunt through the tabs.
//
// Takes the buffer only when a caller has one; `m` does not. `Cmd.run` passes the
// universal argument as the first param and the pinned twin is never touched by a
// key, so this is always `undefined` in practice -- the lookup is `paneView`'s.
function toMain
(buf) {
  let view

  view = paneView((typeof buf?.vars == 'function') ? buf : 0)
  if (view == null)
    return
  if ((view.vars('code').tab || 0) == 0) {
    let sub

    sub = Util.subagentsShown(view.buf.vars('code').subagents, 1)[ 0 ]
    if (sub)
      return Ui.setTab(view.buf, view, sub.sessionID)
  }
  Ui.setTab(view.buf, view, 0)
}

function toggleThinking
() {
  let p

  p = Pane.current()
  p.buf.vars('code').thinkingHidden = p.buf.vars('code').thinkingHidden ? 0 : 1
  p.buf.views.forEach(view => {
                        let w

                        w = view.eleOrReserved?.querySelector('.code-w')
                        if (w == null)
                          return
                        // Showing the blocks grows the transcript above the reader,
                        // so a view that was following the end has to follow it
                        // again; one scrolled up keeps the place it was reading.
                        Ui.withScroll(w, () => {
                                           let img, h

                                           h = view.eleOrReserved.querySelector('.code-h')
                                           img = h?.querySelector('.code-thought img')
                                           if (p.buf.vars('code').thinkingHidden) {
                                             Css.add(w, 'code-thinking-hidden')
                                             if (img)
                                               img.src = Icon.path('thinking.zen')
                                           }
                                           else {
                                             Css.remove(w, 'code-thinking-hidden')
                                             if (img)
                                               img.src = Icon.path('thinking.active')
                                           }
                                         })
                      })
}

function toggleDetails
(u, we) {
  let el, w

  el = we?.e?.target?.closest?.('.code-msg-tool')
  if (el == null)
    return
  w = el.closest('.code-w')
  if (Css.has(el, 'code-details-open')) {
    Css.remove(el, 'code-details-open')
    Css.add(el, 'code-closed')
  }
  else if (Css.has(el, 'code-closed')
           || (w && Css.has(w, 'code-thinking-hidden'))) {
    Css.remove(el, 'code-closed')
    Css.add(el, 'code-details-open')
  }
  else
    Css.add(el, 'code-closed')
}

function setAgent
(buf, agent) {
  buf.opts.set('code.agent', agent)
  Hist.ensure('code.agent').add(agent)
  updateBufAgent(buf, agent)
}

function toggleAgent
() {
  let buf

  // the prompt's own buf is current while the prompt has the focus: the agent
  // the header shows is the code buf's, so hop to the parent the same way `yn`
  // does
  buf = Pane.current()?.buf
  buf = buf?.parent || buf
  setAgent(buf, Util.getAgent(buf) == 'planner' ? 'build' : 'planner')
}

function setModel
(buf, providerID, modelID, variant) {
  buf.vars('code').provider = providerID
  buf.vars('code').model = modelID
  buf.vars('code').variant = variant || ''
  buf.opts.set('code.provider.agent', providerID)
  buf.opts.set('code.model.agent', modelID)
  buf.opts.set('code.variant.agent', variant || '')
  Hist.ensure('code.model').add(modelID)
  updateModelContextLimit(buf, providerID, modelID)
  refreshUsage(buf)
  updateModelPromptLabel(buf)
}

function updateModelPromptLabel
(buf) {
  let provider, model, variant

  provider = buf.vars('code').provider
  model = buf.vars('code').model
  variant = buf.vars('code').variant
  buf.views.forEach(view => {
                      let container

                      container = view.ele?.querySelector?.('.code-prompt-w')
                      if (container) {
                        let mlModel

                        mlModel = container.querySelector('.code-prompt-model')
                        if (mlModel)
                          mlModel.innerText = '🗩 ' + provider + '/' + Util.modelName(model, variant)
                      }
                    })
}

function promptAgent
() {
  let buf

  buf = Pane.current().buf
  Prompt.choose(Util.iconAgent() + ' Agent',
                [ 'build', 'planner' ],
                {},
                agent => {
                  if (agent) {
                    agent = agent.trim()
                    setAgent(buf, agent)
                    return
                  }
                  Mess.toss('ERR: agent: ' + agent)
                })
}

function listModels
() {
  let buf

  buf = Pane.current().buf
  if (buf.vars('code') == null) {
    Mess.yell('Not a code buffer')
    return
  }

  Comm.ensureClient(buf).then(async c => {
                                let res, catalog

                                // Two steps: the catalog is one long flat list of
                                // every provider/model, which is slow to scan when
                                // the answer is "the model on goat". Step one is the
                                // providers that own a model, step two their models.
                                Mess.yell('Loading models...')
                                await Comm.waitForPlugins(c, buf)
                                res = await c.model.list({ location: { directory: Util.apiDir(buf) } })
                                Mess.yell('')
                                catalog = res.data || []
                                if (catalog.length == 0) {
                                  Mess.yell('No models available yet')
                                  return
                                }
                                chooseProvider(buf, catalog)
                              }).catch(err => {
                                         Mess.yell('Failed: ' + err.message)
                                       })
}

// A stable, case-insensitive ordering for provider and model ids.
function byLowerId
(a, b) {
  let ka, kb

  ka = a.toLowerCase()
  kb = b.toLowerCase()
  if (ka < kb)
    return -1
  if (ka > kb)
    return 1
  return 0
}

// The providers in a model catalog, in display order. `current` marks the
// buffer's own provider so the first step says where it already is.
function providersOf
(catalog, provider) {
  let byID, out, i

  byID = new Map()
  for (i = 0; i < catalog.length; i++)
    byID.set(catalog[ i ].providerID, 1)
  out = [ ...byID.keys() ].map(id => ({ id,
                                        current: (id == provider) ? 1 : 0 }))
  out.sort((a, b) => byLowerId(a.id, b.id))
  return out
}

// The models of one provider, ordered by id, with `current` on the buffer's own
// model. Kept separate from the chooser so a test can state the rule without a
// dialog.
function modelsOf
(catalog, providerID, modelID) {
  let out

  out = catalog
    .filter(m => m.providerID == providerID)
    .map(m => ({ providerID: m.providerID,
                 modelID: m.modelID,
                 current: (m.modelID == modelID) ? 1 : 0 }))
  out.sort((a, b) => byLowerId(a.modelID, b.modelID))
  return out
}

// Step one of the two-step picker: the provider, then its models, then the
// variant, which is still the shortest list and the same question as before.
function chooseProvider
(buf, catalog) {
  let choices, providers, i

  choices = []
  providers = providersOf(catalog, buf.vars('code').provider)
  for (i = 0; i < providers.length; i++) {
    let p, shown

    p = providers[ i ]
    shown = p.current ? [ p.id, span('◀ current', 'code-model-current') ] : p.id
    choices.push({ name: shown, value: p.id })
  }

  Prompt.choose(Util.iconAgent() + ' Set code provider',
                choices,
                {},
                providerID => {
                  if (providerID)
                    chooseModel(buf, catalog, providerID)
                })
}

// Step two: the models of the provider chosen in step one.
function chooseModel
(buf, catalog, providerID) {
  let choices, models

  choices = []
  models = modelsOf(catalog, providerID, buf.vars('code').model)
  models.forEach(m => {
                   if (m.current)
                     choices.push({ name: [ m.modelID, span('◀ current', 'code-model-current') ],
                                    value: m.modelID })
                   else
                     choices.push(m.modelID)
                 })

  Prompt.choose(Util.iconAgent() + ' Set code model in ' + providerID,
                choices,
                {},
                modelID => {
                  if (modelID)
                    chooseVariant(buf, catalog, { providerID, modelID })
                })
}

// The variant list for a model, or straight to the model when it has none, so
// the common case is two picks rather than three.
function chooseVariant
(buf, catalog, info) {
  let model, variantKeys

  model = catalog.find(m => m.providerID == info.providerID && m.modelID == info.modelID)
  variantKeys = (model?.variants || []).map(v => v.id)
  if (variantKeys.length == 0) {
    setModel(buf, info.providerID, info.modelID, '')
    return
  }

  Prompt.choose(Util.iconAgent() + ' Set variant in ' + info.providerID + '/' + info.modelID,
                [ '(default)', ...variantKeys ],
                {},
                vsel => {
                  let variant

                  if (vsel == null)
                    return
                  variant = vsel == '(default)' ? '' : vsel
                  setModel(buf, info.providerID, info.modelID, variant)
                })
}

function openPrompt
(buf, pane) {
  let wh

  updateModelContextLimit(buf, Util.getProvider(buf), Util.getModel(buf))
  refreshMounts(buf)
  Mess.yell('')
  wh = whichHistFromBuf(buf)
  buf.vars('code').promptBuf.placeholder = wh?.nth(0)?.toString()

  buf.views.forEach(view => {
                      let container, w

                      container = view.ele.querySelector('.code-prompt-w')
                      w = view.ele.querySelector('.code-w')
                      if (container) {
                        let mlModel

                        // the prompt takes height from the scroller, so keep
                        // the end in view if it was there before
                        if (w && Ui.atEnd(w)) {
                          Css.expand(container)
                          globalThis.requestAnimationFrame(() => Ui.keepAtEnd(w))
                        }
                        else
                          Css.expand(container)
                        mlModel = container.querySelector('.code-prompt-model')
                        if (mlModel)
                          mlModel.innerText = Ui.promptModelText(buf, view.vars('code').tab)
                      }
                    })

  if (pane.view?.nestedViews) {
    let nestedView

    nestedView = pane.view.nestedViews.find(nv => nv.buf == buf.vars('code').promptBuf)
    if (nestedView?.ele)
      pane.focusViewAt(nestedView.ele)
  }
}

// A view with a real element. A buried buf's sole view is closed (view.ele
// undefined) but stays in buf.views, so presence in buf.views is not enough.
function liveView
(buf) {
  return buf.views.find(v => v.ele)
}

// Startup work that needs a live view: nest the prompt buffer and, for a
// promptless start, open it. A deferred start keeps startupPending set until
// the first send, so burying and reopening the buf shows the prompt again.
function finishStartup
(buf) {
  let pending, view

  pending = buf.vars('code').startupPending
  if (pending == null)
    return
  view = liveView(buf)
  if (view == null)
    return
  Prompt.nestBuf(buf, hist)
  if (pending.open)
    openPrompt(buf, Pane.holdingView(view))
}

function next
() {
  let p, buf, block, lane

  p = Pane.current()
  buf = p.buf

  lane = promptLane(buf, paneView(buf))
  block = Util.promptBlocked(buf, lane)
  if (block) {
    Mess.yell(block)
    return
  }

  // A buffer opened with its first prompt -- bred's `code hi`, or the code
  // buffer command -- never had a prompt made: `finishStartup` nests one only
  // for a promptless start. Enter still has to open the input.
  if (buf.vars('code').promptBuf == null)
    Prompt.nestBuf(buf, whichHistFromBuf(buf))

  openPrompt(buf, p)
}

function code
(given, givenDir) {
  let pane, dir, name, provider, model, variant

  async function run
  (prompt) {
    let buf

    if (prompt)
      hist.add(prompt)

    buf = Buf.add(name, 'code', Ui.divW(dir, Opt.get('code.agent')), dir)
    buf.vars('code').prompt = prompt
    buf.vars('code').provider = provider
    buf.vars('code').model = model
    buf.vars('code').variant = variant
    buf.vars('code').thinkingHidden = 1
    buf.opts.set('core.lint.enabled', 1)

    pane.setBuf(buf, {}, () => {
                           if (prompt)
                             send(buf, prompt, provider, model, variant)
                           else {
                             // No session or container until the first prompt,
                             // so the mount checkboxes can still be changed.
                             buf.vars('code').deferSpawn = 1
                             buf.vars('code').startupPending = { open: 1 }
                             finishStartup(buf)
                           }
                         })
  }

  pane = Pane.current()
  dir = givenDir || pane.dir
  name = 'CO ' + dir
  provider = Util.getProvider()
  model = Util.getModel()
  variant = Util.getVariant()
  {
    let buf

    buf = Buf.find(b => b.name == name)
    if (buf) {
      pane.setBuf(buf)
      updateModelContextLimit(buf, Util.getProvider(buf), Util.getModel(buf))
      refreshUsage(buf)
      refreshMounts(buf)
      if (provider == 'openrouter' || provider == 'deepinfra')
        updateCredits(buf, provider)
      return
    }
  }

  if (given)
    run(given)
  else
    run()
}

function codeQuestion
() {
  let dir

  dir = Loc.make('~/tmp/question').expand()
  // `dir.make` is an `onCmdCh` channel (js/main.mjs), so it has to be reached
  // over `Tron.cmd`, and `Dir.onMake` takes the path itself rather than a list.
  // Through `Tron.acmd` it stayed an onAcmd miss, which resolves with `{ err }`
  // instead of rejecting: the callback below ran anyway and opened a buffer in a
  // directory that was never made.
  Tron.cmd('dir.make', dir, err => {
                              if (err) {
                                Mess.yell('code question: ' + err.message)
                                return
                              }
                              code(0, dir)
                            })
}

function applyNav
(view) {
  let w

  w = view.ele?.querySelector?.('.code-ww')
  if (w == null)
    return
  if (view.buf.vars('code').firstPromptSent)
    Css.remove(w, 'code-nav-hidden')
  else
    Css.add(w, 'code-nav-hidden')
}

function updateNav
(buf) {
  if (buf)
    buf.views.forEach(applyNav)
}

// The header is read only, and a non-primary release pastes the primary
// selection into whichever editable buf has the focus -- the prompt, while it is
// open. Cancel the button on the header only: the aux click still reaches the
// agent toggle (auxclick fires after this), a right click's menu is Bred's own
// (from the contextmenu event), and the prompt editor keeps the paste gesture.
function blockNonPrimary
(event) {
  if (event.button) {
    event.preventDefault()
    return 1
  }
  return 0
}

function viewInit
(view, spec, cb) { // (view)
  let h, w

  h = view.ele?.querySelector?.('.code-h')
  if (h) {
    h.onmousedown = blockNonPrimary
    h.onmouseup = blockNonPrimary
  }
  // the message log is read only too, and a middle click on one of its links
  // opens the link; the same release must not paste into the focused prompt
  w = view.ele?.querySelector?.('.code-w')
  if (w) {
    w.onmousedown = blockPaste
    w.onmouseup = blockPaste
  }
  applyNav(view)
  Ui.syncOuts(view.buf)
  Ui.applyTab(view)
  refreshUsage(view.buf)
  if (view.buf?.vars('code')?.thinkingHidden) {
    w = view.ele?.querySelector?.('.code-w')
    if (w) {
      Css.add(w, 'code-thinking-hidden')
      if (h) {
        let img

        img = h.querySelector('.code-thought img')
        if (img)
          img.src = Icon.path('thinking.zen')
      }
    }
  }
  finishStartup(view.buf)
  if (cb)
    cb(view)
}

function viewCopy
(to, from, lineNum, cb) {
  let fromW, toW

  applyNav(to)
  fromW = from.ele.querySelector('.code-w')
  toW = to.ele.querySelector('.code-w')
  if (fromW && toW) {
    let fromTitle, toTitle, toUnderW

    if (to.buf.vars('code').thinkingHidden) {
      let h

      Css.add(toW, 'code-thinking-hidden')

      h = to.ele.querySelector('.code-h')
      if (h) {
        let img

        img = h.querySelector('.code-thought img')
        if (img)
          img.src = Icon.path('thinking.zen')
      }
    }

    fromTitle = fromW.querySelector('.code-session-title')
    toTitle = toW.querySelector('.code-session-title')
    if (fromTitle && toTitle)
      toTitle.innerText = fromTitle.innerText
    toUnderW = toW.querySelector('.code-under-w')
    if (toUnderW) {
      let fromUnderW

      fromUnderW = fromW.querySelector('.code-under-w')
      if (fromUnderW) {
        let statusEl, modelEl, versionEl, tokensEl

        statusEl = toUnderW.querySelector('.code-under-status')
        if (statusEl) {
          let fromStatus

          fromStatus = fromUnderW.querySelector('.code-under-status')
          if (fromStatus)
            statusEl.innerHTML = fromStatus.innerHTML
        }
        modelEl = toUnderW.querySelector('.code-under-model')
        if (modelEl) {
          let fromModel

          fromModel = fromUnderW.querySelector('.code-under-model')
          if (fromModel)
            modelEl.innerHTML = fromModel.innerHTML
        }
        versionEl = toUnderW.querySelector('.code-under-version')
        if (versionEl) {
          let fromVersion

          fromVersion = fromUnderW.querySelector('.code-under-version')
          if (fromVersion)
            versionEl.innerText = fromVersion.innerText
        }
        tokensEl = toUnderW.querySelector('.code-under-tokens')
        if (tokensEl) {
          let fromTokens

          fromTokens = fromUnderW.querySelector('.code-under-tokens')
          if (fromTokens)
            tokensEl.innerText = fromTokens.innerText
        }
      }
    }
    ;[ ...fromW.children ].forEach(child => {
                                     if (Css.has(child, 'code-session-title'))
                                       return
                                     if (Css.has(child, 'code-under-w'))
                                       return
                                     if (Css.has(child, 'code-out'))
                                       return
                                     toW.insertBefore(child.cloneNode(1), toUnderW)
                                   })
    // The transcript is boxes now: the main one, plus one per subagent.
    fromW.querySelectorAll('.code-out').forEach(box => {
                                                  let toBox

                                                  toBox = box.dataset.sessionid
                                                                 ? toW.querySelector('.code-out[data-sessionid="' + box.dataset.sessionid + '"]')
                                                                 : toW.querySelector('.code-out-main')
                                                  if (toBox == null) {
                                                    toBox = box.cloneNode(0)
                                                    toW.insertBefore(toBox, toUnderW)
                                                  }
                                                  toBox.innerHTML = box.innerHTML
                                                })
    to.vars('code').tab = from.vars('code').tab
    Ui.applyTab(to)
    {
      let toH

      toH = to.ele.querySelector('.code-h')
      if (toH) {
        let elAgent

        elAgent = toH.querySelector('.code-agent')
        if (elAgent)
          elAgent.innerText = Util.iconAgent() + to.buf.opt('code.agent')

        {
          let elDocker

          elDocker = toH.querySelector('.code-docker')
          if (elDocker) {
            let elName

            elDocker.dataset.id = to.buf.vars('code').containerID || ''
            elName = elDocker.querySelector('.code-docker-name')
            if (elName)
              elName.innerText = to.buf.vars('code').containerName || ''
          }
        }
      }
    }
    {
      let fromPrompt, toPrompt

      fromPrompt = from.ele.querySelector('.code-prompt-w')
      toPrompt = to.ele.querySelector('.code-prompt-w')
      if (fromPrompt && toPrompt) {
        if (Css.has(fromPrompt, 'retracted') == 0)
          Css.remove(toPrompt, 'retracted')
        {
          let fromModel, toModel

          fromModel = fromPrompt.querySelector('.code-prompt-model')
          toModel = toPrompt.querySelector('.code-prompt-model')
          if (fromModel && toModel)
            toModel.innerText = fromModel.innerText
        }
      }
    }
  }

  if (from.nestedViews) {
    let fromPane

    // only the nested view that was current in the source pane stays current:
    // making the prompt current would send Enter to submit prompt instead of
    // opening it
    fromPane = Pane.holding(from.ele)
    from.nestedViews.forEach(nv => {
                               let fromPrompt, outer, nestedView, src

                               fromPrompt = fromPane?.currentNestedView == nv
                               src = from.ele.querySelector('[data-bred-nested-buf-id="' + nv.buf.id + '"]')
                               if (src?.closest('.code-prompt-w') == null)
                                 return

                               outer = to.ele.querySelector('.code-prompt-w .bred-nested-pane-w')
                               if (outer) {
                                 let inner, paneW, pane, overlayW, overlay, point, pointLine, headW, head, lint, col

                                 inner = outer.querySelector('[data-bred-nested-buf-id="' + nv.buf.id + '"]')
                                 if (inner)
                                   inner.innerHTML = ''
                                 else {
                                   inner = divCl('bred-nested-pane-w', [], { 'data-bred-nested-buf-id': nv.buf.id })
                                   outer.appendChild(inner)
                                 }

                                 point = divCl('bred-point')
                                 pointLine = divCl('bred-point-line')
                                 lint = divCl('bred-head-ed bred-head-lint hidden',
                                              divCl('bred-lint-marker', [],
                                                    { 'data-run': 'first diagnostic' }))
                                 col = divCl('bred-head bred-head-end',
                                             [ divCl('bred-head-ed bred-head-col', 'C1') ])
                                 head = divCl('bred-head bred-head-mid', [ lint ])
                                 headW = divCl('bred-head-w', [ head, col ])
                                 overlay = divCl('bred-overlay', [ point, pointLine, headW ])
                                 overlayW = divCl('bred-overlay-w bred-nested', overlay)
                                 pane = divCl('pane bred-nested', [])
                                 paneW = divCl('paneW bred-nested', [ pane, overlayW ])

                                 paneW.onscroll = () => {
                                                    if (nestedView.ed)
                                                      return
                                                    if (nestedView.scroll?.manual)
                                                      return
                                                    nestedView.point.ensureInView()
                                                  }

                                 inner.appendChild(paneW)

                                 nestedView = Buf.view(nv.buf,
                                                       { ele: pane, elePoint: point },
                                                       v => {
                                                         if (v.ed) {
                                                           Css.add(paneW, 'ed')
                                                           v.ed.focus()
                                                         }
                                                       })

                                 if (fromPrompt)
                                   Css.add(pane, 'current')

                                 to.nestedViews = to.nestedViews || []
                                 to.nestedViews.push(nestedView)
                               }
                             })
  }

  if (cb)
    cb(to)
}

function viewReopen
(view, lineNum, whenReady) {

  if (view.ele)
    // timeout so behaves like viewInit, owned by the view so close() cancels it
    view.deferReady(() => {
                      let w

                      w = view.ele?.querySelector?.('.code-w')
                      // `reopen` restored the scrollTop it saved when the view
                      // closed. A reader who had scrolled up keeps that place;
                      // only one who was following the end follows it again,
                      // since the transcript may have grown while it was hidden.
                      if (w && Ui.pinned(w))
                        bufEnd(view)
                      applyNav(view)
                      finishStartup(view.buf)
                      if (whenReady)
                        whenReady(view)
                    })
  else
    // probably buf was switched out before init happened.
    viewInit(view,
             { lineNum },
             whenReady)
}

function bufEnd
(v) {
  let w

  w = v.ele.querySelector('.code-w')
  if (w)
    w.scrollTop = w.scrollHeight
}

function bufStart
(v) {
  let w

  w = v.ele.querySelector('.code-w')
  if (w)
    w.scrollTop = 0
}

function submitPrompt
() {
  let buf, p, text, codeBuf, whichHist, block, lane

  p = Pane.current()
  buf = p.buf
  codeBuf = buf.parent || buf
  lane = promptLane(codeBuf, paneView(codeBuf))
  block = Util.promptBlocked(codeBuf, lane)
  if (block) {
    Mess.yell(block)
    return
  }
  text = buf.vars('code').promptBuf.text()
  if (text.length)
    text = text.trim()
  else
    text = buf.vars('code').promptBuf.placeholder || ''

  if (text.length == 0) {
    Mess.yell('Empty prompt')
    return
  }

  if (lane || codeBuf.vars('code').firstPromptSent)
    whichHist = chatHist
  else {
    whichHist = hist
    codeBuf.vars('code').firstPromptSent = 1
  }
  cancelPrompt(p)
  whichHist.add(text)
  buf.vars('code').promptBuf.clear()
  if (lane)
    steerLane(codeBuf, lane, text)
  else {
    let steer

    steer = Util.steerTarget(codeBuf)
    if (steer)
      steerMain(codeBuf, steer, text)
    else
      send(buf, text, buf.vars('code').provider, buf.vars('code').model, buf.vars('code').variant)
  }
}

// Hide the prompt and hand the keys back to the code buffer. `C-g` runs this
// before the first send too, so `b`/`p` can pick the agent the first prompt goes
// out with; the same retract is what a send leaves behind.
function cancelPrompt
(p) {
  let buf, codeBuf

  p = p || Pane.current()
  buf = p.buf
  codeBuf = buf.parent || buf
  buf.views.forEach(view => {
                      let container

                      container = view.ele.querySelector('.code-prompt-w')
                      if (container) {
                        let nestedPane

                        Css.retract(container)
                        nestedPane = view.ele.querySelector('.pane.bred-nested.current')
                        if (nestedPane)
                          Css.remove(nestedPane, 'current')
                      }
                    })
  // Stay hidden: a deferred start keeps startupPending until the first send, so
  // without this a bury/reopen or a split would open the prompt again.
  if (codeBuf.vars('code').startupPending)
    codeBuf.vars('code').startupPending.open = 0
  p.focus()
}

function codeCancel
() {
  let p, buf, codeBuf

  p = Pane.current()
  buf = p.buf
  codeBuf = buf.parent || buf
  if (promptOpen(codeBuf))
    cancelPrompt(p)
  else
    Cmd.run('cancel', buf)
}

function whichHistFromBuf
(buf) {
  let codeBuf

  codeBuf = buf.parent || buf
  if (codeBuf.vars('code').firstPromptSent)
    return chatHist
  return hist
}

function prevHist
() {
  let view, wh

  view = View.current()
  wh = whichHistFromBuf(view.buf)
  wh.prev(view.buf)
}

function nextHist
() {
  let view, wh

  view = View.current()
  wh = whichHistFromBuf(view.buf)
  wh.next(view.buf)
}

function isShownInCurrentTab
(b, tab) {
  let f

  f = 0
  Pane.forEach(pane => {
                 // A retracted frame is not on screen. Its pane still holds the
                 // buffer it had when the frame was hidden, so counting it said
                 // "Only agent" while that agent was nowhere in sight.
                 if (pane.buf == b && pane.frame.tab == tab && (Css.has(pane.frame.el, 'retracted') == 0))
                   f = 1
               })
  return f
}

// Every open agent is a candidate, not only the ones shown since this extension
// loaded. `Pane.onSetBuf` is the only thing that fills `mostRecentAgents`, so an
// agent created into a buffer that was never brought up -- or one shown before
// `Code.init`, or after a reload -- was invisible to the command. The shown
// order stays in front; the rest follow in the order their buffers exist.
function seedAgents
() {
  let open

  open = Buf.shared().buffers
  mostRecentAgents = mostRecentAgents.filter(b => open.indexOf(b) >= 0)
  open.forEach(b => {
                 if (b.mode.key == 'code' && (mostRecentAgents.indexOf(b) < 0))
                   mostRecentAgents.push(b)
               })
}

// The sidebar is a pane of its own in the same tab, and switching it replaces
// the sidebar rather than the code view beside it. An agent the cursor is in
// wins; otherwise the tab's main view is the one to switch.
function agentPane
() {
  let p

  p = Pane.current()
  if (p?.buf?.mode?.key == 'code')
    return p
  return Pane.current(p?.frame?.tab?.frame1) || p
}

// Snapshot the recency order starting just after cur (cur wraps at the end),
// preferring an agent that is not already on screen in this tab. Visibility is
// a preference, not a filter: when every agent is on screen the cycle still
// moves, because telling the reader this is the only agent would be false.
function startAgentCycle
(cur, tab) {
  let i, order, start

  i = mostRecentAgents.indexOf(cur)
  if (i >= 0)
    order = mostRecentAgents.slice(i + 1).concat(mostRecentAgents.slice(0, i + 1))
  else
    order = mostRecentAgents.slice()
  start = order.findIndex(b => ((b == cur) == 0) && (isShownInCurrentTab(b, tab) == 0))
  if (start > 0)
    order = order.slice(start).concat(order.slice(0, start))
  return { list: order, idx: 0, last: 0, tab }
}

function mostRecentAgent
() {
  let buf, cur, list, p, restart, tab

  seedAgents()
  if (mostRecentAgents.length == 0) {
    Mess.yell('Run an agent first')
    return
  }
  p = agentPane()
  cur = p.buf
  tab = p.frame.tab
  restart = (agentCycle && (agentCycle.last == cur) && (agentCycle.tab == tab)) ? 0 : 1
  if (restart)
    agentCycle = startAgentCycle(cur, tab)
  list = agentCycle.list
  if (list.every(b => b == cur)) {
    Mess.yell('Only agent')
    agentCycle = 0
    return
  }
  buf = list[agentCycle.idx]
  agentCycle.idx = (agentCycle.idx + 1) % list.length
  agentCycle.last = buf
  p.setBuf(buf)
}

export
function init
() {
  let mo, moCodePrompt

  function executeLabel
  (part) {
    let calls, n

    calls = part.state?.metadata?.toolCalls
    n = Array.isArray(calls) ? calls.length : 0
    return 'Execute' + (n ? (' (' + n + (n == 1 ? ' call' : ' calls') + ')') : '')
  }

  function executeResult
  (part) {
    let result

    result = part.state?.error || part.state?.output
    if (typeof result == 'object')
      result = JSON.stringify(result)
    return result
  }

  tools = { execute: { onPendOrRun
                       (buf, part) {
                         let label, snippet

                         snippet = part.state?.input?.code
                         label = executeLabel(part)
                         if (snippet && (Ui.toolHasCode(buf, part.callID) == 0))
                           Ui.appendToolMsg(buf, part.callID, label, snippet, { format: 'code', path: 'execute.mjs' })
                         else if (snippet)
                           Ui.updateToolLabel(buf, part.callID, label)
                         else
                           Ui.appendToolMsg(buf, part.callID, label)
                       },
                       onComplete
                       (buf, part) {
                         let label, result, snippet

                         snippet = part.state?.input?.code
                         result = executeResult(part)
                         label = [ executeLabel(part),
                                   Ui.toolMarkSpan(part.state.metadata?.error ? 'error' : 'completed') ]
                         if (snippet && Ui.toolHasCode(buf, part.callID)) {
                           Ui.updateToolLabel(buf, part.callID, label)
                           if (result)
                             Ui.appendToolResult(buf, part.callID, result)
                         }
                         else
                           Ui.appendToolMsg(buf, part.callID, label, snippet, { format: 'code', path: 'execute.mjs', result })
                       },
                       onErr
                       (buf, part) {
                         let label, result, snippet

                         snippet = part.state?.input?.code
                         result = executeResult(part)
                         label = [ executeLabel(part), Ui.toolMarkSpan('error') ]
                         if (snippet && Ui.toolHasCode(buf, part.callID)) {
                           Ui.updateToolLabel(buf, part.callID, label)
                           if (result)
                             Ui.appendToolResult(buf, part.callID, result)
                         }
                         else
                           Ui.appendToolMsg(buf, part.callID, label, snippet, { format: 'code', path: 'execute.mjs', result })
                       } },
            read: { onPendOrRun
                    (buf, part) {
                      let path

                      path = part.state.input.path
                      if (path)
                      Ui.appendToolMsg(buf, part.callID, fileLabel(buf, 'Read', path, 0,
                                                                   { input: part.state.input }))
                    },
                    onComplete
                    (buf, part) {
                      let path

                      path = part.state.input.path
                      if (path)
                      Ui.appendToolMsg(buf, part.callID, fileLabel(buf, 'Read', path, 'completed',
                                                                   { input: part.state.input }))
                    } },
            glob: { onPendOrRun
                    (buf, part) {
                      let pattern

                      pattern = part.state.input.pattern
                      if (pattern)
                      Ui.appendToolMsg(buf, part.callID, 'Glob "' + pattern)
                    },
                    onComplete
                    (buf, part) {
                      let count

                      count = part.state.metadata?.count
                      if (1)
                      Ui.appendToolMsg(buf,
                                       part.callID,
                                       'Glob "' + part.state.input.pattern + ' (' + count + ' matches)',
                                       part.state.output)
                    } },
            grep: { onPendOrRun
                    (buf, part) {
                      let pattern, path

                      pattern = part.state.input.pattern
                      path = part.state.input.path
                      if (pattern)
                      Ui.appendToolMsg(buf, part.callID, 'Grep "' + pattern + '" in ' + (path || '.'))
                    },
                    onComplete
                    (buf, part) {
                      let matches, path

                      matches = part.state.metadata?.matches
                      path = part.state.input.path
                      if (matches)
                      Ui.appendToolMsg(buf,
                                       part.callID,
                                       'Grep "' + part.state.input.pattern + '" in ' + (path || '.') + ' (' + matches + ' matches)',
                                       part.state.output)
                    } },
            shell: { onPendOrRun
                     (buf, part) {
                       let command

                       command = part.state.input.command
                       if (command)
                       Ui.appendToolMsg(buf, part.callID, 'shell: ' + command + (part.state?.status == 'pending' ? ' (pending)' : ''))
                     },
                     onComplete
                     (buf, part) {
                       let command, exitCode

                       command = part.state.input.command
                       exitCode = part.state.metadata?.exit
                       if (command)
                       Ui.appendToolMsg(buf, part.callID, 'shell: $ ' + command + ' (exit ' + exitCode + ')', part.state.output)
                     } },
            sleep: { onPendOrRun
                     (buf, part) {
                       drawSleep(buf, part)
                     },
                     onRun
                     (buf, part) {
                       drawSleep(buf, part)
                     },
                     onComplete
                     (buf, part) {
                       drawSleep(buf, part)
                     },
                     onErr
                     (buf, part) {
                       drawSleep(buf, part)
                     } },
            write: { onPendOrRun
                     (buf, part) {
                       let path

                       path = part.state.input.path
                       if (path)
                       Ui.appendToolMsg(buf, part.callID, fileLabel(buf, 'Write', path, 0,
                                                                    { input: part.state.input }),
                                        part.state?.input?.content,
                                        { format: 'code', path })
                     },
                     onComplete
                     (buf, part) {
                       let path

                       path = part.state.input.path
                       if (path)
                       Ui.appendToolMsg(buf, part.callID, fileLabel(buf, 'Write', path, 'completed',
                                                                    { input: part.state.input }),
                                        part.state?.input?.content,
                                        { format: 'code', path })
                     } },
            edit: { onPendOrRun
                    (buf, part) {
                      let path

                      path = part.state.input.path
                      if (path)
                      Ui.appendToolMsg(buf, part.callID, fileLabel(buf, 'Edit', path, 0,
                                                                   { input: part.state.input }))
                    },
                    onComplete
                    (buf, part) {
                      let path

                      path = part.state.input.path
                      if (path) {
                        let under

                        under = '- ' + part.state?.input?.oldString + '\n+ ' + part.state?.input?.newString
                        under = part.state?.metadata?.diff || buf.vars('code').patch || under
                        Ui.appendToolMsg(buf, part.callID, fileLabel(buf, 'Edit', path, 'completed',
                                                                     { input: part.state.input }),
                                         under , { format: 'patch' })
                      }
                    },
                    onErr
                    (buf, part) {
                      let path

                      path = part.state.input.path
                      if (path) {
                        let under

                        under = '- ' + part.state?.input?.oldString + '\n+ ' + part.state?.input?.newString
                        under = buf.vars('code').patch || under
                        Ui.appendToolMsg(buf, part.callID, fileLabel(buf, 'Edit', path, 'error',
                                                                     { input: part.state.input }),
                                         under)
                        Ui.appendMsg(buf, 0, part.state?.error, part.id)
                      }
                    } },
            patch: { onPendOrRun
                     (buf, part) {
                       Ui.appendToolMsg(buf, part.callID, 'Patch')
                     },
                     onComplete
                     (buf, part) {
                       let files

                       files = part.state.metadata?.files
                       Ui.appendToolMsg(buf, part.callID, 'Patch' + (files ? ' (' + files.length + ' files)' : ''),
                                        part.state.output, { format: 'patch' })
                     } },
            websearch: { onPendOrRun
                         (buf, part) {
                           let query

                           query = part.state.input.query
                           if (query)
                           Ui.appendToolMsg(buf, part.callID, 'Web search: ' + query)
                          },
                         onComplete
                         (buf, part) {
                           let query, results

                           query = part.state.input.query
                           results = part.state.metadata?.results
                           if (query) {
                             let label

                             label = 'Web search: ' + query
                             if (results)
                               label += ' (' + results + ' results)'
                             Ui.appendToolMsg(buf,
                                              part.callID,
                                              label,
                                              Search.webMarkdown('websearch', part.state.output),
                                              { format: 'markdown' })
                           }
                         },
                         onErr
                         (buf, part) {
                           let query

                           query = part.state.input.query
                           if (query)
                           Ui.appendToolMsg(buf,
                                            part.callID,
                                            'Web search: ' + query,
                                            part.state.error)
                         } },
            webfetch: { onPendOrRun
                        (buf, part) {
                          let url

                          url = part.state.input.url
                          if (url)
                          Ui.appendToolMsg(buf, part.callID, [ 'Fetch ', span(url, 'code-file', { 'data-run': 'open link', 'data-runaux': 'open link in other pane', 'data-path': url }) ])
                        },
                        onComplete
                        (buf, part) {
                          let url, size

                          url = part.state.input.url
                          size = part.state.output?.length
                          if (url)
                          Ui.appendToolMsg(buf,
                                           part.callID,
                                           [ 'Fetch ', span(url, 'code-file', { 'data-run': 'open link', 'data-runaux': 'open link in other pane', 'data-path': url }), size ? ' (' + size + ' bytes)' : '' ],
                                           part.state.output,
                                           { format: 'markdown' })
                        },
                        onErr
                        (buf, part) {
                          let url

                          url = part.state.input.url
                          if (url)
                          Ui.appendToolMsg(buf,
                                           part.callID,
                                           [ 'Fetch ', span(url, 'code-file', { 'data-run': 'open link', 'data-runaux': 'open link in other pane', 'data-path': url }) ],
                                           part.state.error)
                        } },
            subagent: { onPendOrRun
                        (buf, part) {
                      let sessionId

                      sessionId = Util.subagentChildId(part)
                      if (sessionId)
                        getSubagentIds(buf).set(sessionId, 1)
                      Subagent.ensure(buf, sessionId, part)
                      Ui.appendToolMsg(buf, part.callID, Ui.subagentLabel(buf, part), 0)
                    },
                        onComplete
                        (buf, part) {
                      let label, sub

                      // A background lane is still running when its call returns,
                      // so its output keeps going to its tab until the child's own
                      // status ends it. `subagentIds` keeps the child either way:
                      // a foreground child can be continued from a later call, and
                      // then its output belongs in the tab that already exists.
                      sub = Subagent.finish(buf, part, 'done')
                      // The subagent's own transcript is its tab, so the main
                      // transcript only says the call started and finished. A
                      // background call has finished *starting* the lane, so its
                      // line keeps saying the lane is still going.
                      label = sub ? Ui.subagentLaneLabel(sub, buf) : Ui.subagentLabel(buf, part)
                      Ui.appendToolMsg(buf, part.callID, label, 0)
                    },
                        onErr
                        (buf, part) {
                      let sub

                      sub = Subagent.finish(buf, part, 'error')
                      Ui.appendToolMsg(buf, part.callID, sub ? Ui.subagentLaneLabel(sub, buf) : Ui.subagentLabel(buf, part), 0)
                    } } }

  events = { 'session.idle': { onArrive
                               (buf, event) {
                                 if (Util.isSessionMatch(buf, event.properties.sessionID))
                                   if (event.properties.sessionID == buf.vars('code').sessionID)
                                     updateIdle(buf, Util.calculateTokenPercentage(buf))
                                   else
                                     handleSubagentIdle(buf, event)
                               } },
             'session.status': { onArrive
                                 (buf, event) {
                                   let props

                                   props = event.properties
                                   // A background lane's call returned at launch, so
                                   // its own status is the end (see Subagent.ended).
                                   // An idle ends the lane but keeps it routed: a
                                   // child prompted again has to reach its tab.
                                   if (Util.isSessionMatch(buf, props.sessionID))
                                     if (props.sessionID == buf.vars('code').sessionID)
                                       updateStatus(buf, props, Util.calculateTokenPercentage(buf))
                                     else
                                       Subagent.childStatus(buf, props.sessionID, props.status?.type, props.interrupted)
                                 } },
             'session.synthetic': { onArrive
                                    (buf, event) {
                                      let p

                                      p = event.properties
                                      if (p.sessionID == buf.vars('code').sessionID) {
                                        let text

                                        // A synthetic note is context for the model.
                                        // Only a description makes it a message the
                                        // reader should see, which is the reference
                                        // client's rule; the note that tells the main
                                        // agent a lane was stopped has none.
                                        text = String(p.description || '').replace(/\s+/g, ' ').slice(0, 200)
                                        if (text.trim().length > 0)
                                          Ui.appendMsg(buf, 0, text, undefined, undefined, { log: 1 })
                                      }
                                    } },
             'session.skill': { onArrive
                                (buf, event) {
                                  let p

                                  p = event.properties
                                  if (p.sessionID == buf.vars('code').sessionID) {
                                    let text

                                    // One log line naming the skill, the way the
                                    // compaction and instruction notes are drawn: a
                                    // marker, not a chat turn. The server's `text` is
                                    // the skill's own blurb and can be long, so it is
                                    // cut like those, and dropped when empty.
                                    text = '🧩 skill: ' + (p.name || '?') +
                                           (p.text ? ' -- ' + String(p.text).replace(/\s+/g, ' ').slice(0, 200) : '')
                                    Ui.appendMsg(buf, 0, text, undefined, undefined, { log: 1 })
                                  }
                                } },
             'session.instructions': { onArrive
                                       (buf, event) {
                                         let p

                                         p = event.properties
                                         if (p.sessionID == buf.vars('code').sessionID) {
                                           let files, text

                                           files = (p.files || []).slice(0, 5).join(', ')
                                           text = '📜 instructions updated' +
                                                  (files ? ': ' + files : '') +
                                                  (p.text ? ' -- ' + String(p.text).replace(/\s+/g, ' ').slice(0, 200) : '')
                                           Ui.appendMsg(buf, 0, text, undefined, undefined, { log: 1 })
                                         }
                                       } },
             'session.compaction': { onArrive
                                     (buf, event) {
                                       let p, text

                                       p = event.properties
                                       if (p.sessionID == buf.vars('code').sessionID) {
                                         if (p.phase == 'started')
                                           text = '🗜️ compacting the context' + (p.reason ? ' (' + p.reason + ')' : '')
                                         else if (p.phase == 'ended')
                                           text = '🗜️ context compacted' +
                                                  (p.text ? ': ' + String(p.text).replace(/\s+/g, ' ').slice(0, 200) : '')
                                         else
                                           text = '🗜️ context compaction failed' +
                                                  (p.error?.message ? ': ' + p.error.message : '')
                                         Ui.appendMsg(buf, 0, text, undefined, undefined, { log: 1 })
                                       }
                                     } },
             'permission.asked': { onArrive
                                   (buf, event) {
                                     if (Util.isSessionMatch(buf, event.properties.sessionID))
                                       handlePermissionAsked(buf, event)
                                   } },
             'permission.replied': { onArrive
                                     (buf, event) {
                                       if (Util.isSessionMatch(buf, event.properties.sessionID))
                                         permissionReplied(buf, event.properties.id)
                                     } },
             'question.asked': { onArrive
                                 (buf, event) {
                                   if (Util.isSessionMatch(buf, event.properties.sessionID))
                                     handleQuestionAsked(buf, event)
                                 } },
             'question.cancelled': { onArrive
                                     (buf, event) {
                                       if (Util.isSessionMatch(buf, event.properties.sessionID))
                                         questionCancelled(buf, event.properties.id)
                                     } },
             'question.replied': { onArrive
                                   (buf, event) {
                                     if (Util.isSessionMatch(buf, event.properties.sessionID))
                                       questionReplied(buf, event.properties.id)
                                   } },
             'session.error': { onArrive
                                (buf, event) {
                                  let error, sessionID, text

                                  sessionID = event.properties?.sessionID
                                  error = event.properties?.error
                                  text = 'Error: ' + (error?.message || error?.data?.message || error?.type || error?.name || 'session error - details missing')
                                  if (Util.isChildSession(buf, sessionID)) {
                                    let sub

                                    Subagent.ensure(buf, sessionID)
                                    sub = buf.vars('code').subagents?.get(sessionID)
                                    // A stop fails the step that was running, and
                                    // the server reports that as an error. The
                                    // reader stopped this lane, so it did not
                                    // break: its tab already says stopped, and the
                                    // server's "Step interrupted" must not be
                                    // printed as a failure.
                                    if (sub?.stopped) {
                                      Subagent.childStatus(buf, sessionID, 'idle')
                                      return
                                    }
                                    Subagent.noteError(buf, sessionID)
                                    Ui.appendMsg(buf, 'assistant', text, undefined, undefined, { sessionID })
                                    return
                                  }
                                  if (sessionID == buf.vars('code').sessionID) {
                                    Ui.appendMsg(buf, 'assistant', text)
                                    // An interrupted turn can leave a question that
                                    // the server already dropped.
                                    reconcileQuestions(buf)
                                  }
                                } },
             'session.spawned': { onArrive
                                  (buf, event) {
                                    let p

                                    p = event.properties
                                    // A lane created outside a tool call gets a
                                    // tab like any other, so a script's workers
                                    // are visible instead of being sessions whose
                                    // output nothing routes (see Subagent.adopt).
                                    // `getSubagentIds`, not `?.set`: the map may not
                                    // exist yet, and `?.set` on undefined is a no-op
                                    // that leaves the lane with a tab and no routing.
                                    if (Subagent.adopt(buf, p.sessionID, p.parentID, p))
                                      getSubagentIds(buf).set(p.sessionID, 1)
                                  } },
             'session.updated': { onArrive
                                  (buf, event) {
                                    if (Util.isSessionMatch(buf, event.properties.info.id)
                                        && event.properties.info.id == buf.vars('code').sessionID)
                                      handleSessionUpdated(buf, event)
                                  } },
             'message.updated': { onArrive
                                  (buf, event) {
                                    let info

                                    info = event.properties.info
                                    if (info.sessionID == buf.vars('code').sessionID)
                                      handleMessageUpdated(buf, event)
                                    // A lane can be switched to another model after it
                                    // was created, and its tab shows the model, so the
                                    // child's own update has to reach it.
                                    else if (Util.isChildSession(buf, info.sessionID) && info.model)
                                      Subagent.setModel(buf, info.sessionID, info.model)
                                  } },
             'message.user': { onArrive
                               (buf, event) {
                                 let p

                                 p = event.properties
                                 // The inbox delivered it: a steer can stop
                                 // saying the agent has not seen it yet. The
                                 // hourglass is found by the id the message was
                                 // drawn under, whether or not the entry is still
                                 // in `steers` -- delivery is the fact either way.
                                 steers(buf).delete(p.id)
                                 Ui.steerDelivered(buf, p.sessionID, p.id)
                                 // A child's prompt: the task it was started with.
                                 //
                                 // Only a child, because this buffer appends its own
                                 // prompt optimistically when it sends one (see the
                                 // `tmpID` in `send`) and would draw it twice.
                                 //
                                 // It matters most for a lane no tool call started: a
                                 // subsession showed its output but never the task it was
                                 // given, because the only record of that prompt is the
                                 // child's own first message.
                                 if (Util.isChildSession(buf, p.sessionID) == 0)
                                   return
                                 Subagent.notePrompt(buf, p.sessionID, p.text, p.id)
                               } },
             'inbox.cancelled': { onArrive
                                  (buf, event) {
                                    let p

                                    p = event.properties
                                    // A cancelled entry never became a message,
                                    // so the prompt drawn for it goes too.
                                    steers(buf).delete(p.id)
                                    Ui.steerCancelled(buf, p.sessionID, p.id)
                                  } },
             'message.part.updated': { onArrive
                                       (buf, event) {
                                         if (Util.isSessionMatch(buf, event.properties.part.sessionID))
                                           handlePart(buf, event)
                                       } },
             'message.part.delta': { onArrive
                                     (buf, event) {
                                       if (Util.isSessionMatch(buf, event.properties.sessionID))
                                         handlePartDelta(buf, event)
                                     } },
             'server.connected': { onArrive
                                   (buf) {
                                     let client

                                      client = buf.vars('code').client
                                      if (client)
                                        Comm.ensureClient(buf).then(async c => {
                                          try {
                                            await c.server.info()
                                          }
                                          catch {
                                          }
                                        })
                                      // A (re)connect may have missed the whole
                                      // life of a steer: the entry is still in the
                                      // inbox, so put its hourglass back.
                                      restoreInbox(buf)
                                    } },
             'server.heartbeat': {},
             'sync': {} } // workspace sync messages

  hist = Hist.ensure('code')
  chatHist = Hist.ensure('code.chat')

  mostRecentAgents = []
  // The cycle snapshot is module state too, and a reload of the extension would
  // otherwise continue a list built from the panes of the previous load.
  agentCycle = 0

  Opt.declare('code.agent', 'str', 'planner')
  Opt.declare('code.model.agent', 'str', 'hf:deepseek-ai/DeepSeek-V4.1-Flash-1214')
  Opt.declare('code.provider.agent', 'str', 'synthetic')
  Opt.declare('code.variant.agent', 'str', '')
  Opt.declare('code.key', 'str', '')
  // Extra directories offered as mount checkboxes. Kept an option so personal
  // repositories live in the user's init, not this public tree: entries are a
  // path string or { path, ro: 1, value: 0 } (`~` expands, `value` is the
  // checkbox's starting state, default 1).
  Opt.declare('code.mounts.extra', 'array', [])
  mo = Mode.add('code',
                { viewInit,
                  viewCopy,
                  viewReopen,
                  context: contextItems,
                  assist: { extras: [ { key: 'session-title',
                                        co
                                        (view) {
                                          return view.buf.vars('code')?.sessionTitle || view.buf.vars('code')?.prompt || ''
                                        } },
                                      { key: 'session-start',
                                        co
                                        (view) {
                                          let ts

                                          ts = view.buf.vars('code')?.sessionStart
                                          return 'Started: ' + (ts ? Util.fmtSessionStart(ts) : '?')
                                        } },
                                      // One list of tabs, with a heading per
                                      // kind. Every heading is always drawn: a
                                      // section that hid when empty took its
                                      // heading with it, and an empty section is
                                      // exactly when you want to know it exists.
                                      { key: 'tabs',
                                        skip
                                        () {
                                          return 0
                                        },
                                        co
                                        (view) {
                                          return Ui.subagentsList(view, 'main')
                                        } },
                                      { key: 'subagents',
                                        skip
                                        () {
                                          return 0
                                        },
                                        head
                                        () {
                                          return [ 'Subagents ' ]
                                        },
                                        co
                                        (view) {
                                          return Ui.subagentsList(view, 'call')
                                        } },
                                      // A subsession is a lane too -- same tab, same
                                      // mark, same click -- but it did not come from
                                      // a tool call, so it gets its own heading
                                      // rather than being listed as if this turn
                                      // had spawned it.
                                      { key: 'subsessions',
                                        skip
                                        () {
                                          return 0
                                        },
                                        head
                                        () {
                                          return [ 'Subsessions ' ]
                                        },
                                        co
                                        (view) {
                                          return Ui.subagentsList(view, 'adopt')
                                        } } ],
                      // A row knows which tab is showing when it is built, so this
                      // is only for a list that was already drawn: clicking the row
                      // that is already current changes nothing and rebuilds
                      // nothing. It belongs inside `assist` -- as a sibling of it,
                      // `mode.assist.afterRefresh` found nothing and this silently
                      // never ran.
                            afterRefresh
                            (view) {
                        if (view?.buf?.mode?.key == 'code')
                          Ui.applyCurrent(view)
                      } },
                  onRemove
                  (buf) {
                    let i

                    i = mostRecentAgents.indexOf(buf)
                    if (i >= 0)
                      mostRecentAgents.splice(i, 1)
                    agentCycle = 0
                    buf.vars('code').streamActive = 0
                    buf.views?.forEach(view => {
                      view.vars('code').eds?.forEach(ed => ed.destroy())
                    })
                    Tron.acmd('code.close', [ buf.id ])
                  } })

  mo.bufEnd = bufEnd
  mo.bufStart = bufStart

  Cmd.add('code', (u, we, prompt) => code(prompt))
  Cmd.add('code init', codeInit)
  Cmd.add('code question', () => codeQuestion())
  Cmd.add('code startup report', () => {
                                   let buf

                                   buf = Pane.current()?.buf
                                   if (buf?.mode?.key == 'code') {
                                     let c

                                     c = buf.vars('code').client
                                     // Detached: the report probes take up to a few seconds
                                     // on a wedged server, and the prompt must stay responsive.
                                     startupReport(buf, c, 'manual')
                                       .catch(err => Mess.warn('CO startup report failed: ' + (err?.message || err)))
                                     return
                                   }
                                   Mess.yell('Not a code buffer')
                                 }, mo)

  // The Assist sidebar dispatches against its own buffer, so this has to be
  // global rather than part of the code mode.
  Cmd.add('code subagent', (u, we) => selectSubagent(u, we))
  Cmd.add('code subagents filter', (u, we) => toggleSubagentFilter(u, we))
  // A lane's tab, from the Main link in its head or the word on its line, and
  // back to Main from `m`.
  Cmd.add('code lane tab', (u, we) => laneTab(u, we))
  Cmd.add('code main tab', buf => toMain(buf), mo)
  Cmd.add('stop sleep', stopSleep, mo)

  Cmd.add('respond', () => next(), mo)

  Cmd.add('stop', stop, mo)
  Cmd.add('stop with caution', stopWithCaution, mo)

  Cmd.add('yes', () => yn(1), mo)
  Cmd.add('no', () => yn(), mo)

  Em.on('y', 'yes', mo)
  Em.on('n', 'no', mo)
  Em.on('+', 'respond', mo)
  Em.on('Enter', 'respond', mo)

  Em.on('Backspace', 'scroll up', mo)
  Em.on(' ', 'scroll down', mo)
  Em.on('b', 'set agent build', mo)
  Em.on('p', 'set agent planner', mo)
  Em.on('m', 'code main tab', mo)
  Em.on('q', 'bury', mo)
  Em.on('s', 'skip question or stop', mo)
  Em.on('t', 'toggle thinking', mo)
  Em.on('C-g', 'cancel prompt or cancel', mo)

  Cmd.add('toggle thinking', toggleThinking, mo)
  Cmd.add('toggle details', toggleDetails, mo)
  Cmd.add('cancel prompt or cancel', () => codeCancel(), mo)

  Cmd.add('set agent', () => promptAgent(), mo)
  Cmd.add('toggle code agent', () => toggleAgent(), mo)
  Cmd.add('set agent planner', () => setAgent(Pane.current().buf, 'planner'), mo)
  Cmd.add('set agent build', () => setAgent(Pane.current().buf, 'build'), mo)

  Cmd.add('set code model', () => listModels(), mo)

  Cmd.add('copy message', copyMessage, mo)
  Cmd.add('view message json', viewMessage, mo)
  Cmd.add('remove from here', removeFromHere, mo)
  Cmd.add('open link externally', openLinkExternally, mo)
  Cmd.add('cancel steer', cancelSteer, mo)
  Cmd.add('message prev', (u, we) => Ui.navMsg(we, -1), mo)
  Cmd.add('message next', (u, we) => Ui.navMsg(we, 1), mo)

  Em.on('a', 'answer question', mo)

  Cmd.add('toggle question option', toggleQuestionOption, mo)
  Cmd.add('answer question', answerQuestion, mo)
  Cmd.add('skip question', skipQuestion, mo)
  Cmd.add('skip question or stop', skipQuestionOrStop, mo)

  Cmd.add('code buffer', () => {
                           code(Pane.current().buf.text())
                         })

  Cmd.add('most recent agent', mostRecentAgent)

  // `Pane.onSetBufs` is a module-level Set, so this registration outlives the
  // extension unless `free()` deletes it (`Ext.unload` runs `free()` and
  // `Cmd.removeOwned`, and neither walks that Set). Keep the handle for that.
  onSetBuf = Pane.onSetBuf(view => {
                             if (view.buf.mode.key == 'code') {
                               let i

                               i = mostRecentAgents.indexOf(view.buf)
                               if (i >= 0)
                                 mostRecentAgents.splice(i, 1)
                               mostRecentAgents.unshift(view.buf)
                             }
                           })

  moCodePrompt = Mode.add('Code Prompt', { minor: 1 })

  Cmd.add('submit prompt', () => submitPrompt(), moCodePrompt)
  Cmd.add('code submit', () => submitPrompt(), mo)
  Cmd.add('cancel prompt', () => cancelPrompt(), moCodePrompt)
  Cmd.add('previous history item', () => prevHist(), moCodePrompt)
  Cmd.add('next history item', () => nextHist(), moCodePrompt)

  Em.on('Enter', 'submit prompt', moCodePrompt)
  Em.on('C-g', 'cancel prompt', moCodePrompt)
  Em.on('A-p', 'previous history item', moCodePrompt)
  Em.on('A-n', 'next history item', moCodePrompt)

  Sessions.init(events, { contextLimit: updateModelContextLimit })

  startNetWatch()
}

// Take the extension out. `Cmd.removeOwned` takes back every command `init`
// registered, but nothing takes back a mode: `Mode.remove` is the only thing
// that deletes the mode and the global '<key> mode' command it registers, so
// the three modes go here. 'Code Sessions' is added by sessions.mjs during this
// module's `init`, and it is this extension's to remove. The net watch is a Tron
// listener with no owner and the stop timeout is a timer, so both are ended here
// too: a removed extension that still answers a network change is a listener
// nobody can turn off.
export
function free
() {
  Cmd.remove('code')
  Cmd.remove('code init')
  Cmd.remove('code question')
  Cmd.remove('code subagent')
  Cmd.remove('code subagents filter')
  Cmd.remove('code lane tab')
  Cmd.remove('code buffer')
  Cmd.remove('most recent agent')
  Cmd.remove('code sessions')
  Mode.remove('code')
  Mode.remove('Code Prompt')
  Mode.remove('Code Sessions')
  if (netWatchOff) {
    netWatchOff()
    netWatchOff = 0
  }
  // The Set outlives this module, so the callback has to come out with it: a
  // registration left behind runs on every buffer shown and pushes into
  // `mostRecentAgents` for a mode that is no longer registered.
  if (onSetBuf) {
    onSetBuf.free()
    onSetBuf = 0
  }
  netWatchStarted = 0
  if (stopTimeout) {
    clearTimeout(stopTimeout)
    stopTimeout = 0
  }
  if (stopPending)
    Ui.setStopWarn(stopPending.buf, 0)
  stopPending = 0
}
