import * as Opt from '../../js/opt.mjs'

// Command Code's plan catalog, mirroring the `cmd` CLI. The credits endpoint
// reports only what is left, so the monthly percentage needs the grant size.
let planCredits

planCredits = { 'individual-go': 10,
                'individual-go-v1': 10,
                'individual-goat': 70,
                'individual-pro': 30,
                'individual-pro-v1': 80,
                'individual-provider': 15,
                'individual-max': 150,
                'individual-ultra': 300,
                'teams-pro': 40 }

export
function iconAgent
() {
  return '⚡'
}

export
function iconRightArrow
() {
  return '➔'
}

export
function modelName
(model, variant) {
  return model + (variant ? ':' + variant : '')
}

// The model a message ran on, from the ref the API carries. A v2 message and a
// `session.model.selected` both send a `ModelRef` (`{ id, providerID, variant }`);
// an older stored one may still spell the model `modelID`. Reading only one of
// the two is how a reopened transcript drew "undefined:max" for its model: the
// footer asked for `modelID` on a v2 ref, which has `id`.
export
function refModelName
(modelRef) {
  let id

  if (modelRef == null)
    return ''
  id = modelRef.id || modelRef.modelID
  if (id == null)
    return ''
  return modelName(id, modelRef.variant)
}

// The model a lane runs on, as the tab head shows it: the same
// `provider/model:variant` shape the main view's under-bar draws, read from the
// model ref a `session.created` carries. Absent for a lane whose creation this
// buffer never saw (a stored transcript, a reconnect), so the caller decides
// whether an empty string is worth drawing.
export
function laneModelName
(modelRef) {
  let name

  name = refModelName(modelRef)
  if (name.length == 0)
    return ''
  return modelRef.providerID ? modelRef.providerID + '/' + name : name
}

export
function fmtCost
(cost) {
  if (cost && cost > 0)
    return '$' + cost.toFixed(4)
  return ''
}

// What the under-bar says while the server waits to try the turn again. The
// attempt number is what makes a second retry visible at all: the same provider
// error, word for word, writes the same string, so a line carrying only the
// message sat unchanged while the server retried behind it and a repeat could
// not be told from a stuck line. The message is kept whole -- it is the whole
// reason the turn is waiting -- and it is the bar that wraps it (see the rule on
// `.code-under-status`).
export
function retryText
(status) {
  return '🔁 retry' + (status.attempt ? ' ' + status.attempt : '') + (status.message ? ': ' + status.message : '')
}

export
function makeRelative
(buf, path) {
  let dir

  if (path == undefined)
    return path
  dir = apiDir(buf)
  if (path == dir)
    return ''
  // The prefix has to end at a separator, so /a/b does not claim /a/b2 or
  // /a/b-backup as though they were inside it.
  if (dir == '/' || path.startsWith(dir + '/'))
    return path.slice(dir.length)
  return path
}

// Provider and model come from Opt.declare in code.mjs (code.provider.agent,
// code.model.agent) — the single source of truth. No fallbacks here on purpose:
// a missing value is a configuration bug, and promptBlocked reports it rather
// than us sending a made-up model.

export
function getProvider
(buf) {
  return (buf && buf.vars('code').provider) || Opt.get('code.provider.agent')
}

export
function getModel
(buf) {
  return (buf && buf.vars('code').model) || Opt.get('code.model.agent')
}

export
function getVariant
(buf) {
  return (buf && buf.vars('code').variant) || Opt.get('code.variant.agent') || ''
}

export
function getAgent
(buf) {
  return (buf && buf.opts.get('code.agent')) || Opt.get('code.agent')
}

export
function isSubagentId
(buf, id) {
  return buf?.vars('code')?.subagentIds?.has(id)
}

// The session a prompt from this buffer would steer, or 0 for "no turn to
// steer": then a prompt starts one. `promptSent` is this buffer's own turn;
// `turnActive` without `busy` is a turn the server started -- another client,
// a lane's report waking Main, an answered question. `busy` before `promptSent`
// is this buffer's startup chain: there is no turn to steer yet, and a steer
// admitted then would arrive before the prompt it means to correct.
export
function steerTarget
(buf) {
  let state

  state = buf.vars('code')
  if (state?.sessionID == null)
    return 0
  if (state.promptSent || (((state.busy || 0) == 0) && state.turnActive))
    return state.sessionID
  return 0
}

// why a prompt can't be sent now, if any. `sessionID` is a lane's when the
// prompt goes to a child session instead of this buffer's own turn.
export
function promptBlocked
(buf, sessionID) {
  let steer

  // A lane prompt steers a child session. The buffer being busy is the moment it
  // is wanted -- a task call blocks Main for as long as the child runs -- and the
  // child has its own model and its own pending asks. The server holds the steer
  // until the child's next step boundary either way.
  if (sessionID && (sessionID == buf.vars('code')?.sessionID) == 0)
    return
  if (buf.vars('code').permissions?.length)
    return 'Permission check pending'
  if (buf.vars('code').questions?.length)
    return 'Question pending'
  if (buf.vars('code').sessionID || buf.vars('code').deferSpawn) {
    // ok
  }
  else
    return 'ERR session missing'
  // A turn that is running takes the prompt as a steer; only a startup chain,
  // with no turn yet, is busy in a way that blocks.
  steer = steerTarget(buf)
  if (buf.vars('code').busy && (steer == 0))
    return 'Agent is busy'
  if (steer)
    return
  if (getProvider(buf) && getModel(buf)) {
    // ok
  }
  else
    return 'No model selected'
}

export
function isSessionMatch
(buf, id) {
  return (id == buf.vars('code')?.sessionID) || isSubagentId(buf, id)
}

// Whether a part belongs to a subagent session rather than this buf's own.
export
function isChildSession
(buf, sessionID) {
  let main

  main = buf.vars('code')?.sessionID
  return Boolean(main) && Boolean(sessionID) && ((sessionID == main) == 0)
}

// Where a session's output goes in a view: the main transcript, or the tab of
// the subagent that started it. A missing tab falls back to main so output is
// never dropped just because it arrived before its tab existed.
//
// No `export`: `eachOut` below is its only caller, and the `export` word said a
// caller could reach in and ask one view a question `eachOut` already asks of
// every view (ch361).
function outBox
(buf, view, sessionID) {
  let box, w

  w = view?.eleOrReserved?.querySelector('.code-w')
  if (w == null)
    return
  // Only a child session has a tab; everything else is the main transcript.
  if (sessionID)
    box = w.querySelector('.code-out[data-sessionid="' + sessionID + '"]')
  if (box == null)
    box = w.querySelector('.code-out-main') || w
  return { w, box }
}

// fn(view, w, box) for each view, where w is the scroller and box the transcript
// that this session's messages belong to.
export
function eachOut
(buf, sessionID, fn) {
  buf.views.forEach(view => {
                      let out

                      out = outBox(buf, view, sessionID)
                      if (out)
                        fn(view, out.w, out.box)
                    })
}

export
function eachCodeW
(buf, fn) {
  eachOut(buf, 0, (view, w) => fn(view, w))
}

export
function sameDir
(sessionDir, bufDir) {
  let a, b

  if (sessionDir == '/')
    return bufDir == '/'

  a = sessionDir.replace(/\/$/, '')
  b = bufDir.replace(/\/$/, '')
  return a == b
}

// The server stores session directories without a trailing slash and matches
// them exactly, so strip the buffer's trailing slash before calling the API.
export
function apiDir
(buf) {
  return buf.dir.length > 1 ? buf.dir.replace(/\/$/, '') : buf.dir
}

export
function ensureThinkChunks
(buf) {
  let chunks

  chunks = buf.vars('code').thinkChunks
  if (chunks)
    return chunks
  return buf.vars('code').thinkChunks = {}
}

export
function ensureTextChunks
(buf) {
  let chunks

  chunks = buf.vars('code').textChunks
  if (chunks)
    return chunks
  return buf.vars('code').textChunks = {}
}

// The task prompt a parent agent sent to a subagent. The field name is not
// documented in the v2 types, so accept the obvious aliases.
export
function subagentPrompt
(part) {
  let input

  input = part.state?.input || {}
  return input.prompt || input.message || input.task || ''
}

// The subagent's result, or why it failed. Errors can be an object. Live parts
// carry output/error; parts loaded from history carry content instead.
export
function subagentResult
(part) {
  let err, out

  if (part.state?.output)
    return part.state.output
  err = part.state?.error
  if (err)
    return (typeof err == 'string') ? err : (err.message || String(err))
  out = []
  for (let content of (part.state?.content || []))
    if (content.type == 'text')
      out.push(content.text)
  return out.join('\n')
}

// A lane is active while it is running and has not gone idle. A background
// lane's own session status is the end (its call only launched it), so an idle
// flag is terminal even when the call's result never arrived.
export
function isSubagentActive
(sub) {
  return (sub?.status == 'running') && ((sub.idle || 0) == 0) ? 1 : 0
}

// Whether a buffer has agent work in flight, which is what the quit confirm
// asks before it throws that work away. `busy` is a startup chain or a send
// that has not left, `promptSent` is this buffer's own turn and `turnActive` a
// turn the server started by itself (an answered question, a retry, a sleep).
// A live lane counts on its own: an adopted subsession outlives the turn that
// made it, so Main can be idle while its child is not.
export
function isAgentBusy
(buf) {
  let state

  state = buf.vars().code
  if (state == undefined)
    return 0
  if (state.busy || state.promptSent || state.turnActive)
    return 1
  for (let sub of state.subagents?.values() || [])
    if (isSubagentActive(sub))
      return 1
  return 0
}

// Whether a lane is *streaming* right now, which is what its own status line
// shows.
//
// This is not the same question as `isSubagentActive`. That one is liveness --
// is the turn still going -- and it is what the tab head and the sidebar mark
// say. A lane can be live and between steps, and on a slow model that gap is
// minutes; a reader watching one work needs to tell "the model is answering"
// from "the turn is alive but nothing is arriving". The wave is the main
// under-bar's glyph for exactly the first, so the two bars read alike.
export
function isSubagentBusy
(sub) {
  if (sub == undefined)
    return 0
  return (((sub.idle || 0) == 0) && sub.busy) ? 1 : 0
}

// Which kind of lane this is: 'call' for one a `subagent` tool call started,
// 'adopt' for a subsession (a session parented to this one, no tool part).
//
// `callID` is the whole test, because it can only come from a tool part -- so it
// cannot be forgotten in one place and remembered in another. It is also the real
// difference rather than a name: a call is part of this turn, an adopted session
// is a separate one that happens to have this session as its parent, so it can
// outlive the turn that made it.
//
// No `adopted` check: that flag records how a lane was registered, and a lane
// that a call has since taken over (the tool's `sessionID` input continues an
// existing child) is a call, which is what the reader needs to see.
export
function laneKind
(lane) {
  if (lane == undefined)
    return 'call'
  return lane.callID ? 'call' : 'adopt'
}

// The word a lane's line starts with in the main transcript. A subagent call
// leaves `Task:` because that is the tool's own word; an adopted session did not
// come from a call, so calling it a task would be the lie that hid the
// difference.
export
function laneWord
(lane) {
  return laneKind(lane) == 'adopt' ? 'Subsession' : 'Task'
}

// The lanes the Assist sidebar lists: all of them, or only the active ones, and
// only the requested kind when one is named.
export
function subagentsShown
(subs, active, kind) {
  let out

  out = []
  if (subs)
    subs.forEach(sub => {
                   if ((kind == undefined) == 0 && (laneKind(sub) == kind) == 0)
                     return
                   if (active ? isSubagentActive(sub) : 1)
                     out.push(sub)
                 })
  return out
}

// Which agent a subagent call used. Live parts say agent, stored ones say
// subagent_type.
export
function subagentAgent
(part) {
  let input

  input = part.state?.input || {}
  return input.agent || input.subagent_type || 'general'
}

export
// The lane's own title, tab head included. A called lane is a task in this turn;
// an adopted one is a subsession, and calling it a Task in the tab head was the
// last place the two were indistinguishable by eye.
function subagentTitle
(desc, agent, word) {
  let label

  label = word || 'Task'
  return (desc ? label + ': ' + desc : label) + ' (' + agent + ' agent)'
}

// What a lane is doing, as one glyph: a lane still going, one that ended, one
// that ended badly, and one that was stopped. Stopped is not done: the lane did
// not finish its work, and it is not an error either -- the same distinction
// the transcript's `...stopped` line makes for the main turn. Mono glyphs from
// the same font as the transcript, so the call line can draw them upright
// inside its italic text.
//
// The stopped mark is the small square (▪) and not the full one (■) it used to
// be: a solid block that big is the heaviest glyph of the four -- heavier than
// ✔ and ✘ -- so it shouted from a tab head and a sidebar row where the lane is
// only a secondary thing. The small square keeps the "a square means stopped"
// reading against the ring that means running, at about the weight of ✔.
export
function subagentMark
(status) {
  if ((status == 'done') || (status == 'completed'))
    return '✔'
  if (status == 'error')
    return '✘'
  if (status == 'stopped')
    return '▪'
  return '◌'
}

// Whether a tool call is still going, which is most of them: only a call that
// reached a finished state shows a mark. A tool with no status at all (a stored
// part that never said) is left unmarked rather than guessed at.
export
function toolMark
(status) {
  return (status == 'completed') || (status == 'done') ? '✔' : (status == 'error' ? '✘' : '')
}

// The lane a tool part describes, in the shape the transcript draws. A part's
// status names the call's end, which for a background call is only the launch.
export
function subagentLane
(part) {
  let desc, input, status

  input = part.state?.input || {}
  status = part.state?.status
  desc = input.description
  // `callID` is what `laneKind` reads, and this lane came from a tool part, so it
  // has to carry one: without it a real subagent call reads as an adopted
  // subsession in the transcript and the sidebar. `id` is the fallback because a
  // stored part may not repeat the callID.
  return { desc: desc || '',
           agent: subagentAgent(part),
           callID: part.callID || part.id,
           sessionID: subagentChildId(part),
           status: status == 'completed' ? 'done' : (status == 'error' ? 'error' : 'running') }
}

export
function subagentLabel
(part) {
  let lane

  lane = subagentLane(part)
  return subagentTitle(lane.desc, lane.agent) + ' ' + subagentMark(lane.status)
}

// The child session a subagent call started. Live parts use sessionID, stored
// ones use sessionId.
export
function subagentChildId
(part) {
  let md

  md = part.state?.metadata || {}
  return md.sessionID || md.sessionId || ''
}

export
function sumTokens
(tokens) {
  return (tokens.input || 0)
    + (tokens.output || 0)
    + (tokens.reasoning || 0)
    + (tokens.cache?.read || 0)
    + (tokens.cache?.write || 0)
}

export
function fmtSessionStart
(ts) {
  let dt, h, m

  dt = new Date(ts)
  h = String(dt.getHours()).padStart(2, '0')
  m = String(dt.getMinutes()).padStart(2, '0')
  return String(dt.getFullYear()) + '-'
    + String(dt.getMonth() + 1).padStart(2, '0') + '-'
    + String(dt.getDate()).padStart(2, '0') + ' ' + h + 'h' + m
}

// How long ago a session last did anything, for the session list's age
// column: compact enough to sit between the id and the title. `now` is a
// parameter so a test can pin the clock instead of racing it.
export
function fmtAge
(ts, now) {
  let minutes

  if (ts == null)
    return ''
  minutes = Math.floor(((now || Date.now()) - ts) / 60000)
  if (minutes < 1)
    return 'now'
  if (minutes < 60)
    return minutes + 'm'
  if (minutes < 1440)
    return Math.floor(minutes / 60) + 'h'
  if (minutes < 43200)
    return Math.floor(minutes / 1440) + 'd'
  if (minutes < 525600)
    return Math.floor(minutes / 43200) + 'mo'
  return Math.floor(minutes / 525600) + 'y'
}

export
function calculateTokenPercentage
(buf) {
  let tokens, modelLimit, ret

  ret = ''
  tokens = buf.vars('code').lastTokens
  modelLimit = buf.vars('code').modelContextLimit
  if (tokens)
    ret += ('T:' + tokens)
  if (modelLimit) {
    if (tokens)
      ret += ' '
    ret += (Math.round(((tokens || 0) / modelLimit) * 100) + '%')
  }
  return ret
}

// longest key first, so eg individual-pro-v1 wins over individual-pro
function planGrant
(planId) {
  let id, keys, key

  id = (planId || '').toLowerCase().replace(/_/g, '-')
  keys = Object.keys(planCredits)
  keys.sort((a, b) => b.length - a.length)
  key = keys.find(k => id.startsWith(k))
  if (key)
    return planCredits[key]
  return 0
}

function usagePct
(used, cap) {
  if (cap > 0)
    return Math.min(100, Math.round((used / cap) * 100))
  return 0
}

// resetAt can be epoch ms or an ISO string (the alpha endpoints are not
// consistent about it), and 0 when the window has never been used.
function resetMs
(at) {
  if (typeof at == 'number')
    return at
  if (typeof at == 'string' && at.length) {
    let ms

    ms = Date.parse(at)
    if (isNaN(ms))
      return 0
    return ms
  }
  return 0
}

// The rolling windows use used/cap directly; monthly is what is left of the
// plan grant for the current billing period.
export
function goatUsage
(credits, planId, periodEnd) {
  let usage, w, grant, remaining

  usage = []
  w = credits?.windowLimits
  if (w?.fiveHour?.cap > 0)
    usage.push({ key: '5h',
                 pct: usagePct(w.fiveHour.used, w.fiveHour.cap),
                 resetAt: w.fiveHour.resetAt })
  if (w?.weekly?.cap > 0)
    usage.push({ key: '1w',
                 pct: usagePct(w.weekly.used, w.weekly.cap),
                 resetAt: w.weekly.resetAt })
  grant = planGrant(planId)
  remaining = credits?.credits?.monthlyCredits
  if ((grant > 0) && Number.isFinite(remaining))
    usage.push({ key: '1m',
                 pct: usagePct(Math.max(0, grant - remaining), grant),
                 resetAt: periodEnd })
  return usage
}

// Synthetic publishes only what is left of the weekly pool and when the next
// regen tick lands, so a row is percent remaining — the opposite sense to
// goat's percent used, which is why usageCls takes the `low` flag below.
// Nothing in the payload needs the grant size or the 2% cadence: the tick time
// and its size come straight from the response.
export
function syntheticUsage
(quotas) {
  let w, pct

  w = quotas?.planWeeklyLimit || quotas?.weeklyTokenLimit
  if (w?.percentRemaining == null)
    return []
  pct = Math.min(100, Math.max(0, Math.round(w.percentRemaining)))
  return [ { key: 'wk',
             pct,
             low: 1,
             nextPct: w.nextRegenPercent || 0,
             nextAt: (pct == 100 ? 0 : resetMs(w.nextRegenAt)) } ]
}

// One acmd fetch serves whichever provider the buffer is on, so the normaliser
// picks by the tag the main process echoes back.
export
function usageFor
(res) {
  if (res?.provider == 'synthetic')
    return syntheticUsage(res.quotas)
  if (res?.provider == 'goat')
    return goatUsage(res.credits, res.planId, res.periodEnd)
  return []
}

// The next regen tick is at most a few hours away, so this never draws days.
export
function fmtDurShort
(ms) {
  let mins, h, m

  if (ms <= 0)
    return '0m'
  mins = Math.ceil(ms / 60000)
  h = Math.floor(mins / 60)
  m = mins % 60
  if (h > 0)
    return h + 'h' + (m > 0 ? m + 'm' : '')
  return m + 'm'
}

export
function fmtResetIn
(at, now) {
  let ms, mins, d, h, m

  ms = resetMs(at)
  if ((ms <= 0) || isNaN(ms))
    return ''
  if (ms <= now)
    return 'resets now'
  mins = Math.ceil((ms - now) / 60000)
  d = Math.floor(mins / 1440)
  h = Math.floor((mins % 1440) / 60)
  m = mins % 60
  if (d > 0)
    return 'resets in ' + d + 'd' + (h > 0 ? ' ' + h + 'h' : '')
  if (h > 0)
    return 'resets in ' + h + 'h' + (m > 0 ? ' ' + m + 'm' : '')
  return 'resets in ' + m + 'm'
}

// A sleep's length as its line states it: the unit the wait was asked for,
// without a clock shape (`2m`, `1m 30s`, `45s`). A long wait grows into `h`.
export
function fmtSleepTotal
(ms) {
  let secs, h, m, s

  secs = Math.max(0, Math.round(ms / 1000))
  h = Math.floor(secs / 3600)
  m = Math.floor((secs % 3600) / 60)
  s = secs % 60
  if (h > 0)
    return h + 'h' + (m > 0 ? ' ' + m + 'm' : '')
  if (m > 0)
    return m + 'm' + (s > 0 ? ' ' + s + 's' : '')
  return s + 's'
}

// The time left in a running sleep, as a clock so it reads as a countdown:
// `1:32`, or `1:02:03` for a wait over an hour. Rounded up, so the last whole
// second is not shown as 0:00 while there is still time on it.
export
function fmtSleepLeft
(ms) {
  let secs, h, m, s

  secs = Math.max(0, Math.ceil(ms / 1000))
  h = Math.floor(secs / 3600)
  m = Math.floor((secs % 3600) / 60)
  s = secs % 60
  if (h > 0)
    return h + ':' + (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s
  return m + ':' + (s < 10 ? '0' : '') + s
}

// A table keeps the label, percentage and reset countdown in columns, which
// the hover's proportional font would not do with padded text.
export
function usageHover
(usage, now) {
  let rows

  rows = usage.map(u => {
                     let reset

                     reset = fmtResetIn(u.resetAt, now)
                     return '<tr>'
                          + '<td>' + u.key + '</td>'
                          + '<td style="padding: 0 0.75rem; text-align: right;">' + u.pct + '%</td>'
                          + '<td>' + reset + '</td>'
                          + '</tr>'
                   })
  return '<table style="border-collapse: collapse; white-space: nowrap; width: max-content;">'
    + rows.join('')
    + '</table>'
}

// Goat's rows are percent used and Synthetic's are percent left, so `low`
// flips which end of the ramp is the bad one. Both sides warn at 20% of the
// plan's headroom and go critical at 10%, so a colour means the same thing
// whichever provider the buffer is on.
export
function usageCls
(pct, low) {
  if (low) {
    if (pct < 10)
      return 'code-usage-crit'
    if (pct < 20)
      return 'code-usage-warn'
    return ''
  }
  if (pct > 90)
    return 'code-usage-crit'
  if (pct > 80)
    return 'code-usage-warn'
  return ''
}

// The candidate mounts to start with: those whose starting value is 1 (a
// missing value means 1, the same default main uses).
export
function mountPaths
(candidates) {
  return candidates.filter(c => c.value == null || c.value).map(c => c.path)
}
