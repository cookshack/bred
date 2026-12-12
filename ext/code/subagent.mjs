// State for the subagents a code buffer has started, and the tabs their output
// goes to. The code buffer shows the main transcript or one subagent at a time;
// the Assist sidebar lists them and switches between them.

import * as Cmd from '../../js/cmd.mjs'

import * as Ui from './ui.mjs'
import * as Util from './util.mjs'

// The lane map a code buffer holds. Module-private on purpose: every caller is
// one of the functions below, and exposing it made it the surface a test read
// its assertions through -- ch335 found the export named by nothing in js/,
// ext/ or bin/, only by the cases written for it.
function all
(buf) {
  return buf.vars('code').subagents || (buf.vars('code').subagents = new Map())
}

// The mark says what the lane is doing: a background lane is only *launched*
// when its call returns, so "running" is the truth until the child session ends.
function head
(sub) {
  return Util.subagentTitle(sub.desc || '', sub.agent || 'subagent', Util.laneWord(sub)) +
         ' ' + Util.subagentMark(sub.status)
}

// A lane that reported an error ends as one, not as a tick, and stays that way.
// A lane that was stopped (it went quiet while the app was not listening, or the
// turn it belonged to was stopped) ends as stopped: it neither finished its
// work nor failed, which is the distinction `...stopped` makes in the main
// transcript.
function endStatus
(sub) {
  if (sub.errored || (sub.status == 'error'))
    return 'error'
  return sub.stopped ? 'stopped' : 'done'
}

// Rewrite the call's Task line in the main transcript, so its mark follows the
// lane instead of staying at whatever it said when the call returned. It is
// updated in place: redrawing the call would move it to the end of the log.
//
// An adopted lane has no call id, so its line is keyed by the child's session id
// (`adopt` writes it that way). Same rewrite, different key.
function redrawCall
(buf, sub) {
  if ((sub.callID || sub.adopted) == 0)
    return
  Ui.updateToolLabel(buf, sub.callID || sub.sessionID, Ui.subagentLaneLabel(sub, buf))
}

// Set a lane's state, and redraw the two places it is shown: its tab head and
// the line it left in the main transcript.
function setStatus
(buf, sub, status) {
  if (sub.status == status)
    return
  sub.status = status
  // The time the lane ended, for the bar that finishes its tab the way Main's
  // turn footer opens with its own time. Running again (a steered lane) clears
  // it, so the tab never carries an end that is not one.
  sub.at = (status == 'running') ? 0 : Date.now()
  sub.head = head(sub)
  Ui.updateOut(buf, sub.sessionID)
  redrawCall(buf, sub)
  // The lane's own tab says why it ended. A stop is not a finish and carries no
  // result, so without this the tab simply goes quiet; the reader who did not
  // press the stop still needs to know it was stopped.
  if (status == 'stopped')
    Ui.appendMsg(buf, 0, '...stopped', undefined, undefined, { sessionID: sub.sessionID, stopped: 1 })
  repaint()
}

// The sidebar repaints on focus and cursor moves, so nudge it when a subagent
// appears or finishes while the code buffer has focus.
export
function repaint
() {
  try {
    if (Cmd.get('update'))
      Cmd.run('update')
  }
  catch {
    // Not in the app yet (a test, or before init): there is nothing to repaint.
    // A lane's lifecycle must not depend on the UI being up, or the same code
    // path that runs in the app cannot be tested without it.
  }
}

// The model a lane runs on, when the server tells us: a lane can be switched to
// another model after it was created, and the tab says so rather than keeping
// whatever `session.created` said.
export
function setModel
(buf, sessionID, modelRef) {
  let sub

  sub = all(buf).get(sessionID)
  if (sub == null)
    return
  sub.model = Util.laneModelName(modelRef)
  Ui.updateOut(buf, sessionID)
}

// The prompt is appended where it belongs: the lane's tab, or main while that tab
// does not exist yet (a prompt can arrive before `adopt` made one). `eachOut`
// falls back rather than dropping it, the same as the rest of a child's output.
//
// A prompt this app steered was drawn when the server took it, keyed by the
// inbox id the delivery repeats, and either can arrive first. `ensureUserMsg`
// updates the message that is already there rather than adding a second one; the
// same guard keeps a replay into a live lane from doubling its first prompt.
export
function notePrompt
(buf, sessionID, text, partID, messageID) {
  let sub

  sub = all(buf).get(sessionID)
  if ((sub == null) || (text == null) || (text.length == 0))
    return
  sub.prompt = text
  Ui.ensureUserMsg(buf, sessionID, text, partID, messageID)
}

// Adopt a child session that no tool call started.
//
// A `subagent` call registers its lane through `ensure`, because the tool part
// is the thing that knows the call happened. A session created directly on the
// server with `parentID` set has no such part -- that is the whole point of it:
// a script can create workers this way, and they get a tab and a sidebar entry
// instead of being invisible processes whose output nobody can read.
//
// So `parentID` is the fact that makes a child, and it is the *only* fact: there
// must be no other difference between an adopted lane and a called one, or the
// tab would be second-class. Everything downstream (`outBox`, `childStatus`,
// `handleSubagentIdle`) treats it as an ordinary lane once it is in the map.
//
// Returns the lane, or 0 when there is nothing to adopt: a session parented to
// itself, or one already registered by its tool part (which knows the call id
// and the description, so it is the better record).
export
function adopt
(buf, sessionID, parentID, meta) {
  let main, sub, subs

  main = buf.vars('code')?.sessionID
  if ((main == null) || (sessionID == main) || ((parentID == main) == 0))
    return 0
  subs = all(buf)
  if (subs.has(sessionID))
    return subs.get(sessionID)
  meta = meta || {}
  sub = { sessionID,
          status: 'running',
          adopted: 1,
          agent: meta.agent || 'general',
          desc: meta.title || '' }
  // The creation event carries the model the lane runs on, which nothing else
  // reports for a child: a `message.updated` for it is not routed to the buffer.
  // Kept apart from `head` so the tab can draw it where the main view draws its
  // own, without a second round of rewriting when it arrives.
  sub.model = Util.laneModelName(meta.model)
  subs.set(sessionID, sub)
  sub.head = head(sub)
  // Draw the line the lane leaves in the main transcript. A called lane gets one
  // from its tool part, so an adopted lane with none was invisible in the
  // conversation while its tab streamed -- which is what made a script-created
  // worker look like it had never run. The key is the session id: there is no
  // call id, and something stable is needed for `updateToolLabel` to rewrite the
  // mark when the lane ends.
  Ui.appendToolMsg(buf, sessionID, Ui.subagentLaneLabel(sub, buf), 0)
  buf.vars('code').callSessions = buf.vars('code').callSessions || {}
  buf.vars('code').callSessions[ sessionID ] = buf.vars('code').sessionID
  // Nothing to draw when there is no view yet, and `repaint` needs the command
  // system, which a buffer without views does not have. A lane registered
  // before its view exists is picked up by `Ui.syncOuts` on the next open.
  if (buf.views.length > 0) {
    buf.views.forEach(view => Ui.addOut(view, sub))
    Ui.updateOut(buf, sessionID)
    repaint()
  }
  return sub
}

// Register the session a subagent call started. `part` is the tool part that
// started it, absent when the child's own output arrived first.
export
function ensure
(buf, sessionID, part) {
  let before, beforePrompt, created, sub, subs

  if ((sessionID == null) || (sessionID == ''))
    return
  subs = all(buf)
  sub = subs.get(sessionID)
  if (sub == null) {
    sub = { sessionID, status: 'running' }
    subs.set(sessionID, sub)
    created = 1
  }
  before = sub.head
  beforePrompt = sub.prompt
  if (part) {
    // A tool call owns this lane now, so it is no longer a subsession: drop the
    // line `adopt` drew and the flag that said otherwise, or the reader sees a
    // subsession line and a Task line for one child.
    if (sub.adopted) {
      Ui.removeToolMsg(buf, sessionID)
      // The line's own record goes too, or `labelText` would keep answering for
      // a line that no longer exists.
      delete buf.vars('code').callLabels?.[ sessionID ]
      delete sub.adopted
    }
    sub.agent = Util.subagentAgent(part)
    sub.desc = part.state?.input?.description || ''
    sub.prompt = Util.subagentPrompt(part) || sub.prompt
    // A live part names the call callID; a stored one only has id.
    sub.callID = part.callID || part.id
    // A background call returns as soon as the lane starts, so the call's
    // completion is not the lane's completion (see `ended`).
    sub.background = part.state?.input?.background ? 1 : sub.background
  }
  sub.head = head(sub)
  if (created || ((before == sub.head) == 0) || ((beforePrompt == sub.prompt) == 0)) {
    buf.views.forEach(view => Ui.addOut(view, sub))
    Ui.updateOut(buf, sessionID)
    repaint()
  }
  return sub
}

// The last text a child streamed, so its result is not shown twice: the stream
// already ends with the answer the tool call reports.
export
function noteText
(buf, sessionID, text) {
  let sub

  sub = (text == null) ? 0 : all(buf).get(sessionID)
  if (sub)
    sub.lastText = text
}

// When the lane ended, for a lane rebuilt from storage: a reopened session has no
// live status event to stamp, so the time of the last thing the lane said is its
// end. `setStatus` stamps a live lane; this corrects the one replay built. A
// stored lane whose messages carry no times at all gets no time: the stamp
// `finish` gave it was the replay's clock, which is not when it ended.
export
function noteAt
(buf, sessionID, at) {
  let sub

  sub = all(buf).get(sessionID)
  if (sub == null)
    return
  sub.at = at
  Ui.updateOut(buf, sessionID)
}

export
function noteDelta
(buf, sessionID, delta) {
  let sub

  sub = (delta == null) ? 0 : all(buf).get(sessionID)
  if (sub)
    sub.lastText = (sub.lastText || '') + delta
}

// A subagent call finished: mark the tab and, when the child's stream did not
// already end with it, show the result there. For a background lane the call
// only launched it, so nothing is shown and the lane stays running.
export
function finish
(buf, part, status) {
  let result, sessionID, sub

  sessionID = Util.subagentChildId(part)
  if ((sessionID == null) || (sessionID == '')) {
    let id

    // The completed part does not necessarily carry the child id again, so
    // fall back to the call that started it. A stored part carries only `id`,
    // which is what `ensure` stored as the lane's callID (`part.callID ||
    // part.id`); comparing `part.callID` alone missed its own lane. A part with
    // neither names nothing and must match nothing: `undefined == undefined`
    // matched every adopted lane, so a stranger's result ended one and rewrote
    // its mark.
    id = part.callID || part.id
    if (id)
      all(buf).forEach(s => {
                         if (s.callID == id)
                           sessionID = s.sessionID
                       })
  }
  if ((sessionID == null) || (sessionID == ''))
    return
  sub = all(buf).get(sessionID)
  if (sub == null)
    return
  if (sub.background && (status == 'done')) {
    // The call means "started". A lane that was already idle when the call
    // returned is done; otherwise the child's own status says when it ends.
    sub.callDone = 1
    setStatus(buf, sub, sub.idle ? endStatus(sub) : 'running')
    return sub
  }
  // A stop fails the call that was waiting on the child, so the error that
  // arrives right after `s s` is the stop, not a failure of the lane. The lane
  // was already marked stopped when the turn ended (see `reconcile`), and an
  // error must not turn that into the cross that means "the subagent broke".
  // An error must not turn a stop into the cross that means "the subagent
  // broke" (see `finish`).
  setStatus(buf, sub, (status == 'error' && sub.stopped && ((sub.errored || 0) == 0)) ? 'stopped' : status)
  result = Util.subagentResult(part)
  if (result && ((sub.lastText || '').includes(result.trim()) == 0))
    Ui.appendMsg(buf, 0, result, 'result:' + sessionID, 0, { sessionID })
  return sub
}

// A background lane has ended when its child session has gone idle since the
// call returned. `session.status`'s idle comes from the execution ending, so a
// lane that is sitting on a permission or a question has not ended.
//
// Read only by `childStatus` below, which is the one caller that can see an idle
// arriving: it is a predicate, not part of the module's surface.
function ended
(sub) {
  // Idle is the end, for a background lane and a foreground one alike. Waiting
  // for the call's result as well leaves a lane that finished before (or
  // without) its result stuck as running for ever.
  return sub.idle ? 1 : 0
}

// The child session's own status: the only end a background lane has. Returns 1
// when this status ended the lane, so the caller can stop routing its output.
//
// Any status at all is the lane speaking through this app's stream, which is
// what `reconcile` needs before it may treat silence as an ending (see there).
export
function childStatus
(buf, sessionID, type, interrupted) {
  let sub

  sub = all(buf).get(sessionID)
  if (sub == null)
    return 0
  sub.seen = 1
  if (type == 'busy') {
    // Busy is the lane running again. It has to undo an idle, or a lane that was
    // swept while it was quiet (see `reconcile`) -- or one that was steered
    // after it finished -- can never say it is working again: `ended` treats
    // idle as terminal.
    sub.busy = 1
    sub.idle = 0
    sub.stopped = 0
    if ((sub.status == 'done') || (sub.status == 'stopped'))
      setStatus(buf, sub, 'running')
    else
      // Already running, so `setStatus` would return early and leave the status
      // line saying nothing is arriving while the model streams.
      Ui.updateOut(buf, sessionID)
    return 0
  }
  if (type == 'idle') {
    sub.idle = 1
    sub.busy = 0
    // An interruption is a stop even when this app did not ask for it: the lane
    // did not finish, so it must not end as done.
    if (interrupted)
      sub.stopped = 1
  }
  if (ended(sub) && ((sub.status == endStatus(sub)) == 0)) {
    setStatus(buf, sub, endStatus(sub))
    // The caller drops this lane's id from `subagentIds` as soon as this returns
    // 1, which is what routes events; every later event for the lane is then
    // dropped at the filter, including the one that would have repainted the
    // sidebar. `setStatus` repaints the tab head and the transcript line, but a
    // sidebar row is redrawn by `repaint` alone -- so an ended lane kept its
    // running mark until something else happened to refresh the list.
    repaint()
    return 1
  }
  // Still running, and it just stopped streaming: an idle by itself does not
  // always end the lane (a call is still to report its result), so the status
  // line has to drop the wave here rather than only on the way out.
  if ((sub.busy == 0) && ((sub.idle || 0) == 1) && (sub.status == 'running'))
    Ui.updateOut(buf, sessionID)
  return 0
}

// End every lane the server is no longer running, and leave the ones it is.
//
// The lane's own status events are the way a lane ends, but they are not the
// only fact there is: a lane can go quiet while the app is not listening (a
// reconnect, a dropped stream), and a subsession was never a call whose result
// could tell us. Then its mark stayed on ◌ for ever, which reads as work in
// progress that will never end. `session.active` is the ground truth -- it is
// the set of sessions this server is actually draining -- so a lane absent from
// it has ended, and one present in it is still running and keeps its ◌.
//
// A lane that is still in `active` is left exactly as it is: stopping the main
// turn does not stop a subsession, and an icon that says otherwise is the same
// lie in the other direction.
//
// `stopped` says the ending was a stop rather than a finish: the turn it
// belonged to was stopped, or the app found it quiet. Nothing recorded that the
// lane completed, so it ends as stopped -- the distinction the transcript's
// `...stopped` line already makes -- and not as a tick.
//
// `session.active` only answers for sessions on the server this buffer talks to.
// A lane created on that server but driven by a process talking to another one
// (two servers over one store: bred's and the background service `opencode run`
// uses) is running and absent from `active`, which reads as "finished" for the
// whole of its work. A lane that has never said a word through this stream is
// therefore left running: silence this app has never heard is not evidence of an
// ending, and a tick over live work is the worse failure of the two.
//
// A stop is different, and is why the rule above is conditional. `s s` is an
// explicit act on this buffer rather than an inference from what the stream did
// or did not carry, so the lanes of a stopped turn are ended whether they ever
// spoke or not. One that is alive elsewhere reopens on its next status.
//
// Returns how many lanes it ended.
export
function reconcile
(buf, active, stopped) {
  let count

  count = 0
  all(buf).forEach(sub => {
                     if ((sub.status == 'running') && ((sub.idle || 0) == 0) && ((sub.seen || 0) == 0) && (stopped == 0))
                       return
                     if ((sub.status == 'running') && ((sub.idle || 0) == 0) && (active?.[ sub.sessionID ] == null)) {
                       sub.idle = 1
                       sub.busy = 0
                       sub.stopped = stopped ? 1 : 0
                       setStatus(buf, sub, endStatus(sub))
                       count++
                     }
                   })
  return count
}
// A child reported an error, so the lane ends as one rather than as a tick. The
// child may have gone idle before the error arrived, hence the upgrade here.
export
function noteError
(buf, sessionID) {
  let sub

  sub = all(buf).get(sessionID)
  if (sub == null)
    return 0
  sub.errored = 1
  if ((sub.status == 'done') || (sub.status == 'stopped'))
    setStatus(buf, sub, 'error')
  return 1
}
