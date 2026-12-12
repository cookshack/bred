import * as U from '../../js/common-util.mjs'
import * as Tron from '../../js/tron.mjs'

import * as Comm from './comm.mjs'
import * as Pacer from './pacer.mjs'
import * as Ui from './ui.mjs'
import * as Util from './util.mjs'

import VopenCode from './lib/opencode/version.json' with { type: 'json' }

let ignored

ignored = { 'session.step.streamed': 'the reference sets assistant.time.streamed, and bred reads no first-token time',
            'provider.updated': 'session-less: the reference invalidates a provider store and re-syncs it, and bred calls provider.list fresh',
            'model.updated': 'session-less: the reference invalidates a model store and re-syncs it, and bred calls model.list fresh',
            'session.reasoning.started': 'it opens a reasoning part and draws nothing until the delta or the ended event, which derive the part id from the event',
            'session.compaction.delta': 'the ended event carries the whole summary, so the streamed deltas are not drawn',
            'session.inbox.enqueued': 'the prompt is held until session.inbox.delivered, because a cancellation or revert means it was never a message',
            // The rest of the union's session types, none of which this UI draws.
            // They are here rather than left out because an omission and a decision
            // read the same in the conformance report, and because
            // bin/check-oc-events.mjs fails when a client upgrade adds a session
            // event that is neither translated nor named here.
            'session.step.first-token': 'the reference records when the first token arrived, and bred draws no time to first token',
            'session.agent.selected': 'the header agent line is set by the send path and by set agent, so this echo of a choice bred made itself adds nothing',
            'session.moved': 'a move changes the directory a session lives in, and bred has no move command and would have to remount the buffer',
            'session.metadata.updated': 'the metadata is the workspace id bred wrote at create, and nothing reads it back',
            'session.viewed': 'the unread flag for the reference session list, and bred draws no unread marker',
            'session.archived': 'the sessions tab rebuilds its list on open and on refresh, and bred has no archive command',
            'session.unarchived': 'the sessions tab rebuilds its list on open and on refresh, and bred has no unarchive command',
            'session.deleted': 'the sessions tab removes its own row on delete and rebuilds on refresh',
            'session.forked': 'a fork is a create with a boundary, and bred starts sessions with create and draws no boundary',
            'session.inbox.delivery.changed': 'the queued or steer mode of an inbox item, and bred holds the prompt until it is delivered',
            'session.shell.started': 'a session shell is the reference terminal pane, and bred has no shell view for a session',
            'session.shell.ended': 'a session shell is the reference terminal pane, and bred has no shell view for a session',
            'session.revert.staged': 'bred stages and commits a revert itself and then reloads the transcript, so the echo draws nothing',
            'session.revert.cleared': 'the echo of a revert bred did not run, and the path that reverts reloads the transcript from the server',
            'session.revert.committed': 'the echo of a revert bred did not run, and the path that reverts reloads the transcript from the server',
            'session.usage.recorded': 'the cost of a title, compaction or generate turn, and the footer reads the session cumulative usage.updated',
            'session.permissions': 'the ruleset behind the requests, and bred draws the requests (asked and replied) rather than the rules',
            'session.message.content.updated': 'it replaces the whole assistant content, which the deltas and the tool events already drew, and the one path that rebuilds a message list (revert) reloads it from the server' }

// Events bred deliberately does not translate into a legacy event, with the
// reason. They are named rather than left to the silent `default` or an empty
// case, so a decided drop stays distinguishable from an unhandled one:
// bin/oc-conformance.mjs counts a type with no legacy output as `ignored` when
// this answers, and as `dropped` when it does not.
export
function ignoredReason
(type) {
  return ignored[ type ]
}

function legacy
(type, properties) {
  return { type, properties: properties || {} }
}

function parseJson
(s) {
  try {
    return JSON.parse(s)
  }
  catch {
    return {}
  }
}

function textOf
(content) {
  let i, out

  out = []
  content = content || []
  for (i = 0; i < content.length; i++)
    if (content[i].type == 'text')
      out.push(content[i].text)
  return out.join('\n')
}

// v2 forms replace v1 questions: map each field to a question the UI understands.
function fieldQuestions
(form) {
  return (form.fields || []).map(f => ({ key: f.key, header: f.title, question: f.description, custom: f.custom, multiple: f.type == 'multiselect', options: (f.options || []).map(o => ({ value: o.value, label: o.label, description: o.description })) }))
}

// Translate a v2 event into the legacy events the code handlers consume.
export
function translate
(buf, ev) {
  let data, state, out

  function toolPart
  (status, input, extra) {
    let st

    st = Object.assign({ status, input: input || state.toolInputs?.[data.id] || {}, output: '', metadata: {} }, extra)
    return { id: data.id, type: 'tool', tool: data.name || state.toolNames?.[data.id], callID: data.id, messageID: data.assistantMessageID, sessionID: data.sessionID, state: st }
  }

  data = ev.data || {}
  state = buf.vars('code')
  out = []

  switch (ev.type) {
  case 'server.connected':
    out.push(legacy('server.connected'))
    break
  case 'session.idle':
    out.push(legacy('session.idle', { sessionID: data.sessionID }))
    break
  case 'session.status':
    out.push(legacy('session.status', { sessionID: data.sessionID, status: data.status }))
    break
  case 'session.execution.started':
    out.push(legacy('session.status', { sessionID: data.sessionID, status: { type: 'busy' } }))
    break
  case 'session.execution.succeeded':
    out.push(legacy('session.status', { sessionID: data.sessionID, status: { type: 'idle' } }))
    break
  case 'session.execution.interrupted':
    // The status is idle either way; `interrupted` is what tells a child lane
    // it was stopped rather than finished, whoever stopped it.
    out.push(legacy('session.status', { sessionID: data.sessionID, status: { type: 'idle' }, interrupted: 1 }))
    break
  case 'session.execution.failed':
    out.push(legacy('session.error', { sessionID: data.sessionID, error: data.error }))
    out.push(legacy('session.status', { sessionID: data.sessionID, status: { type: 'idle' } }))
    break
  case 'session.step.failed':
    out.push(legacy('session.error', { sessionID: data.sessionID, error: data.error }))
    break
  case 'session.synthetic':
    // A synthetic transcript item: the reference client inserts it as its own
    // message. The text is what the turn would have said; the description says
    // why it did not.
    out.push(legacy('session.synthetic', { sessionID: data.sessionID,
                                           text: data.text,
                                           description: data.description }))
    break
  case 'session.skill.activated':
    // The model loaded a skill. The reference client inserts a skill item
    // naming it, because it is how the reader knows why the turn suddenly
    // behaves differently; without it the transcript silently changes
    // behaviour. This fell through the `default` and read as an unhandled
    // drop to the measure, which is the worst of both: no line and no reason.
    out.push(legacy('session.skill', { sessionID: data.sessionID,
                                       id: data.id,
                                       name: data.name,
                                       text: data.text }))
    break
  case 'session.instructions.updated':
    // The reference inserts a system item naming the files whose hash moved
    // (`Instructions updated: AGENTS.md`). A long turn can change them mid-way,
    // so without this the transcript jumps with no explanation. It returns when
    // there is no text to show, so a delta-only update stays silent.
    if (data.text == undefined)
      break
    out.push(legacy('session.instructions', { sessionID: data.sessionID,
                                              text: data.text,
                                              files: Object.keys(data.delta || {}) }))
    break
  case 'session.compaction.started':
  case 'session.compaction.ended':
  case 'session.compaction.failed':
    // One log line per phase. The ended event carries the whole summary, so
    // the deltas are not drawn (and the handler caps what it shows).
    out.push(legacy('session.compaction', { sessionID: data.sessionID,
                                            phase: ev.type.slice('session.compaction.'.length),
                                            reason: data.reason,
                                            text: data.text,
                                            error: data.error }))
    break
  case 'session.retry.scheduled':
    // The server is waiting to try the turn again; updateStatus draws the
    // attempt and the reason. Nothing on the status channel takes it back: the
    // execution that is retrying never ended, so no `started` follows, and the
    // server publishes no busy status for the attempt it begins -- the first
    // part of the retried attempt is what ends the wait (see `clearRetry`).
    out.push(legacy('session.status', { sessionID: data.sessionID,
                                        status: { type: 'retry',
                                                  attempt: data.attempt,
                                                  message: data.error?.message } }))
    break
  case 'session.renamed':
    out.push(legacy('session.updated', { info: { id: data.sessionID, title: data.title } }))
    break
  case 'session.created':
    // Only a child matters here: a top-level session is somebody else's chat,
    // and adopting it would draw their transcript in this buffer. A child is a
    // lane even when no tool call started it -- `parentID` is the whole fact,
    // because a script can create a session parented to this one, and that is
    // how the loop's workers can appear as subagents instead of as processes
    // whose output nobody can watch.
    //
    // The parent is not in `data`'s `location`, so the handler compares this
    // against its own session id.
    if (data.parentID)
      out.push(legacy('session.spawned', { sessionID: data.sessionID,
                                           parentID: data.parentID,
                                           title: data.title,
                                           agent: data.agent,
                                           // A child's own model updates are not routed
                                           // to the buffer, so this is where a lane's
                                           // model comes from.
                                           model: data.model }))
    break
  case 'session.usage.updated':
    // Tokens here are cumulative for the whole session, so they would read as a
    // huge context percentage. The context percentage uses the step usage below.
    out.push(legacy('message.updated', { info: { sessionID: data.sessionID, cost: data.cost } }))
    break
  case 'session.model.selected':
    // v2 sends ModelRef ({ id, providerID, variant }); the handlers expect the
    // legacy modelID field.
    out.push(legacy('message.updated', { info: { sessionID: data.sessionID,
                                                 model: { providerID: data.model?.providerID,
                                                          modelID: data.model?.id,
                                                          variant: data.model?.variant } } }))
    break
  case 'permission.asked':
    out.push(legacy('permission.asked', { id: data.id, sessionID: data.sessionID, permission: data.action, type: data.action, resources: data.resources, patterns: data.resources, always: data.save || [], save: data.save, metadata: data.metadata, callID: data.metadata?.callID, tool: { callID: data.metadata?.callID } }))
    break
  case 'permission.replied':
    // The server settles requests bred did not answer: rejecting one settles
    // every other pending ask in the session, an always-allow settles the rest
    // that become allowed, and a server close rejects them all. Without this
    // the request stays queued and promptBlocked reports a permission check
    // pending for good, and a reply for it fails with NotFound. The request is
    // `requestID`; `id` on the envelope is the event's own id.
    out.push(legacy('permission.replied', { id: data.requestID, sessionID: data.sessionID, reply: data.reply }))
    break
  case 'form.created':
    out.push(legacy('question.asked', { id: data.form.id, sessionID: data.form.sessionID, questions: fieldQuestions(data.form), tool: { callID: data.form.metadata?.callID } }))
    break
  case 'form.cancelled':
    // The server cancels pending forms when a turn is interrupted. Without
    // this the question stays in the UI and blocks the prompt.
    out.push(legacy('question.cancelled', { id: data.id, sessionID: data.sessionID }))
    break
  case 'form.replied':
    // A form answered by somebody else -- another client, or the server
    // settling it -- is gone, and the reference removes it on this event
    // exactly as on form.cancelled. Without it the question stays queued and
    // blocks the prompt until the turn ends, which then labels an answered
    // question as cancelled. `data.id` is the form's id, the field form.cancelled
    // and form.created use (permission.replied's request id is its own field).
    out.push(legacy('question.replied', { id: data.id, sessionID: data.sessionID }))
    break
  case 'session.step.started':
    out.push(legacy('message.part.updated', { part: { type: 'step-start', sessionID: data.sessionID } }))
    break
  case 'session.step.ended':
    // The step's own usage, not the session totals. handlePart uses it for the
    // context percentage.
    out.push(legacy('message.part.updated', { part: { type: 'step-finish',
                                                      sessionID: data.sessionID,
                                                      tokens: data.tokens } }))
    break
  case 'session.text.started':
    // The part id is derived from the event everywhere (started, delta, ended),
    // so a delta whose started event a reconnect dropped still lands on it.
    // time is when the part was sent, so each streamed update can show its own
    // timestamp instead of the turn's start time.
    out.push(legacy('message.part.updated', { part: { id: data.assistantMessageID + ':text:' + data.ordinal, type: 'text', text: '', messageID: data.assistantMessageID, sessionID: data.sessionID, time: ev.created || Date.now() } }))
    break
  case 'session.text.delta':
    // The delta names its own part (assistantMessageID and ordinal), so derive
    // the id from the event rather than state.textID: a reconnect can drop the
    // started event, and session.step.started resets the state id to 0.
    out.push(legacy('message.part.delta', { sessionID: data.sessionID, partID: data.assistantMessageID + ':text:' + data.ordinal, field: 'text', delta: data.delta }))
    break
  case 'session.text.ended':
    // The ended part carries the complete text, replacing what the deltas
    // streamed. handlePart records it as the part's text: it picks up a part
    // whose started/deltas a reconnect dropped, and it is what copy and the
    // deferred markdown finalize use when the provider's final text differs
    // from the concatenated deltas.
    out.push(legacy('message.part.updated', { part: { id: data.assistantMessageID + ':text:' + data.ordinal, type: 'text', text: data.text, messageID: data.assistantMessageID, sessionID: data.sessionID, time: ev.created || Date.now() } }))
    break
  case 'session.reasoning.started':
    // No id needed: the delta and ended cases derive it from the event.
    break
  case 'session.reasoning.delta':
    // Same as text.delta: derive the part id from the event, so a dropped
    // started event (and the reset state id) does not lose the streamed text.
    out.push(legacy('message.part.updated', { part: { id: data.assistantMessageID + ':reason:' + data.ordinal, type: 'reasoning', messageID: data.assistantMessageID, sessionID: data.sessionID, time: ev.created || Date.now() }, delta: data.delta }))
    break
  case 'session.reasoning.ended':
    // Like the ended text part above, the ended reasoning carries the
    // complete thinking text, replacing what the deltas streamed. The id is
    // derived rather than read from thinkID so a part whose started event a
    // reconnect dropped still lands whole.
    out.push(legacy('message.part.updated', { part: { id: data.assistantMessageID + ':reason:' + data.ordinal, type: 'reasoning', text: data.text, messageID: data.assistantMessageID, sessionID: data.sessionID, time: ev.created || Date.now() } }))
    break
  case 'session.inbox.enqueued':
    // A prompt was queued for a session. This is the only place a child's
    // prompt is visible while it runs: the queue is delivered as a message
    // later (`session.inbox.delivered`), but the text is here first.
    //
    // Held rather than drawn, because `enqueued` is not "it is a message now":
    // a cancellation, a revert or a delivery that ends elsewhere would draw a
    // prompt the session never received. Delivered is the fact that decides.
    if (data.item?.type == 'user') {
      state.prompts = state.prompts || {}
      state.prompts[data.inboxID] = { text: data.item.payload?.text || '', sessionID: data.sessionID }
    }
    break
  case 'session.inbox.delivered':
    // The queue entry became one of its messages, and only now is it real.
    if (state.prompts?.[data.inboxID])
      out.push(legacy('message.user', { id: data.inboxID, sessionID: data.sessionID, text: state.prompts[data.inboxID].text }))
    if (state.prompts)
      delete state.prompts[data.inboxID]
    break
  case 'session.inbox.cancelled':
    // The entry never became a message. A prompt this app steered was drawn when
    // the inbox took it -- with the hourglass that says it has not been seen --
    // and the message has to go with the entry.
    if (state.prompts)
      delete state.prompts[data.inboxID]
    out.push(legacy('inbox.cancelled', { id: data.inboxID, sessionID: data.sessionID }))
    break
  case 'session.tool.input.started':
    state.toolNames = state.toolNames || {}
    state.toolNames[data.id] = data.name
    // The reference marks the tool part streaming here, and only a streaming
    // part accumulates a delta.
    state.toolStreaming = state.toolStreaming || {}
    state.toolStreaming[data.id] = 1
    out.push(legacy('message.part.updated', { part: toolPart('pending', {}) }))
    break
  case 'session.tool.input.delta':
    // A streaming tool's input arrives as raw JSON fragments: a fragment on its
    // own does not parse (JSON.parse('{"path":"/tmp/a') throws), and the
    // reference accumulates a string and parses only at .ended. So the fragment
    // rides the same carrier text uses, keyed by the call id (which is the tool
    // part's id), and the view appends it under the pending tool message. A
    // delta whose .started a reconnect dropped has no part to draw under, so it
    // stays dropped; the authoritative .ended text still lands whole.
    if (state.toolStreaming?.[data.id])
      // The name rides the delta so the preview can draw the pending line
      // itself: a tool handler draws no line until its input has the key it
      // reads, and while streaming the input is still a fragment.
      out.push(legacy('message.part.delta', { sessionID: data.sessionID, partID: data.id, field: 'input', delta: data.delta, tool: state.toolNames?.[data.id] }))
    break
  case 'session.tool.input.ended':
    delete state.toolStreaming?.[data.id]
    state.toolInputs = state.toolInputs || {}
    state.toolInputs[data.id] = parseJson(data.text)
    out.push(legacy('message.part.updated', { part: toolPart('pending', state.toolInputs[data.id]) }))
    break
  case 'session.tool.called':
    // The tool has its input now and is no longer streaming.
    delete state.toolStreaming?.[data.id]
    state.toolInputs = state.toolInputs || {}
    state.toolInputs[data.id] = data.input
    out.push(legacy('message.part.updated', { part: toolPart('running', data.input, { metadata: data.metadata || {} }) }))
    break
  case 'session.tool.progress':
    out.push(legacy('message.part.updated', { part: toolPart('running', 0, { metadata: data.metadata }) }))
    break
  case 'session.tool.success':
    out.push(legacy('message.part.updated', { part: toolPart('completed', 0, { output: textOf(data.content), metadata: data.metadata }) }))
    break
  case 'session.tool.failed':
    out.push(legacy('message.part.updated', { part: toolPart('error', 0, { output: textOf(data.content), error: data.error }) }))
    break
  default:
    break
  }
  return out
}

function handle
(buf, events, ev) {
  let legacies

  // Every buffer shares one event stream and each event names the directory its
  // session belongs to. An event for another directory is not this buffer's to
  // draw, and dispatching it anyway (the skip used to be a log line with no
  // return) let another project's session.idle end this buffer's turn. The skip
  // is ordinary -- a second project streams past this buffer continuously -- so
  // it says nothing either.
  if (ev.location?.directory && (Util.sameDir(ev.location.directory, buf.dir) == 0))
    return

  legacies = translate(buf, ev)
  legacies.forEach(le => {
                     let h

                     h = events[le.type]
                     if (h?.onArrive)
                       h.onArrive(buf, le)
                   })
}

export
function startSub
(buf, events) {
  let state

  // The server sends SSE comment heartbeats (every 15s) that the client does
  // not yield as events; it reports them via onActivity. Only treat the stream
  // as dead when there has been no activity at all for three heartbeats.
  function nextWithWatchdog
  (iter, controller) {
    return new Promise((resolve, reject) => {
                         let timer

                         function rearm
                         () {
                           clearTimeout(timer)
                           timer = setTimeout(() => {
                                                if (state.streamActive == 0) {
                                                  controller.abort()
                                                  return
                                                }
                                                if ((Date.now() - state.lastActivity) >= 45000)
                                                  reject(new Error('heartbeat-timeout'))
                                                else
                                                  rearm()
                                              }, 5000)
                         }

                         rearm()
                         iter.next().then(result => {
                                            clearTimeout(timer)
                                            resolve(result)
                                          }, err => {
                                               clearTimeout(timer)
                                               reject(err)
                                             })
                       })
  }

  function queueReconnect
  () {
    let delay

    if (state.streamActive == 0) return
    state.reconnectFails = (state.reconnectFails || 0) + 1
    // One promise per outage, not one per retry: a prompt's startup step waits
    // on this, and replacing it while it is unresolved left that waiter on a
    // resolver nobody would ever call again. The stream came back and the send
    // stayed on 'waiting on stream' forever. Keep it until a subscribe settles
    // it, which is the same promise the next attempt (successful or not) owns.
    if (state._resolveStreamReady == 0)
      state.streamReady = new Promise(resolve => state._resolveStreamReady = resolve)
    state.lastEventTime = Date.now()
    Ui.updateStatus(buf, '🔁 RECONNECTING', '', '')
    delay = Math.min(10000, 500 * Math.pow(2, Math.min(state.reconnectFails - 1, 6)))
    setTimeout(reconnect, delay)
  }

  // A stream drop does not mean the server is gone: re-subscribe to the same
  // client. Respawn the container only when the server is truly unreachable.
  async function reconnect
  () {
    let client

    if (state.streamActive == 0) return
    if (state.reconnectFails >= 3) {
      let alive

      alive = 0
      if (buf.vars('code').client)
        try {
          await buf.vars('code').client.server.info()
          alive = 1
        }
        catch {
        }
      if (alive == 0) {
        if (state.spawnedBufferID) {
          try {
            await Tron.acmd('code.close', [ state.spawnedBufferID ])
          }
          catch {
          }
          state.spawnedBufferID = 0
        }
        state.client = 0
      }
      state.reconnectFails = 0
    }
    try {
      client = await Comm.ensureClient(buf)
    }
    catch {
      queueReconnect()
      return
    }
    runStream(client)
  }

  async function runStream
  (client) {
    let controller, due, iter

    controller = new AbortController()
    try {
      iter = client.event.subscribe({ signal: controller.signal,
                                      onActivity: () => state.lastActivity = Date.now() })[Symbol.asyncIterator]()
    }
    catch (err) {
      if (err.name == 'AbortError') return
      queueReconnect()
      return
    }

    state._resolveStreamReady?.()
    state._resolveStreamReady = 0
    state.lastActivity = Date.now()
    if (state.busy)
      Ui.updateStatus(buf, '🌊', Util.modelName(state.model, state.variant), '', VopenCode.version)
    else
      Ui.updateStatus(buf, 'OK', '', '', VopenCode.version)

    due = Pacer.makePacer(16)

    while (state.streamActive)
      try {
        let result

        result = await nextWithWatchdog(iter, controller)

        state.lastEventTime = Date.now()
        if (result.done) {
          // The stream is over. Close its subscription before reconnecting, or
          // the old one stays open beside the new one.
          controller.abort()
          queueReconnect()
          return
        }
        state.reconnectFails = 0
        handle(buf, events, result.value)
        // yield only every frame, so a backlog drains fast but the ui breathes
        if (due(Date.now()))
          await U.cede()
      }
      catch (err) {
        if (err.name == 'AbortError') return
        // A dead stream is not a subscription to keep: abort it so the client
        // tears down the old connection before the retry makes another.
        controller.abort()
        queueReconnect()
        return
      }
  }

  state = buf.vars('code')
  if (state.streamActive) return
  state.streamActive = 1
  state.reconnectFails = 0
  state.lastActivity = Date.now()
  state.lastEventTime = Date.now()
  state.streamReady = new Promise(resolve => state._resolveStreamReady = resolve)
  Ui.updateStatus(buf, '🔁 CONNECTING', '', '')

  Comm.ensureClient(buf).then(runStream).catch(() => {
                                                 queueReconnect()
                                               })
}
