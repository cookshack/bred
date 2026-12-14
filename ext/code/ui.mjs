import { append, create, divCl, img, span } from '../../js/dom.mjs'
import * as Css from '../../js/css.mjs'
import * as Ed from '../../js/ed.mjs'
import * as Icon from '../../js/icon.mjs'

import * as Util from './util.mjs'
import { extTables, padTableText } from './tables.mjs'

import * as CMState from '../../lib/@codemirror/state.js'
import * as CMView from '../../lib/@codemirror/view.js'
import { patch } from '../../js/wode-lang-patch.mjs'
import * as CMMarkdown from '../../lib/@codemirror/lang-markdown.js'
import { langs } from '../../js/wode-lang.mjs'
import { makeMarkdown } from '../../js/wode-lang-md.mjs'
import { modeFor } from '../../js/wode-mode.mjs'
import { themeExtension } from '../../js/wode-theme.mjs'

import { extMath, hideMarks } from './md.mjs'

import { atEnd, makeStick, nextMsgIndex, prevMsgIndex, visibleOnly } from './scroll.mjs'

export { atEnd }

export
function divW
(dir, agent) {
  let navDown, navUp

  navUp = divCl('code-nav-up', img(Icon.path('arrow-up'), 'Previous message', 'filter-clr-text'),
                { 'data-run': 'message prev' })
  navDown = divCl('code-nav-down', img(Icon.path('arrow-down'), 'Next message', 'filter-clr-text'),
                  { 'data-run': 'message next' })

  return divCl('code-ww',
               [ divCl('code-h',
                       [ divCl('code-icon',
                               img(Icon.modePath('code'), 'Code', 'filter-clr-text')),
                         divCl('code-title', Ed.makeMlDir(dir)),
                         divCl('code-h-right',
                               [ divCl('code-docker onfill',
                                       [ img(Icon.path('docker'), 'Docker', 'filter-clr-text'),
                                         span('', 'code-docker-name') ],
                                       { 'data-run': 'docker details', 'data-id': '' }),
                                 divCl('code-agent', Util.iconAgent() + (agent || ''),
                                       { 'data-run': 'Set Agent',
                                         'data-runaux': 'toggle code agent',
                                         'data-hover': 'Set Agent (middle click toggles)' }),
                                 divCl('code-stop code-icon',
                                       img('img/plus.svg', 'New prompt', 'filter-clr-text'),
                                       { 'data-run': 'respond' }),
                                 divCl('code-thought code-icon',
                                       img(Icon.path('thinking.active'), 'Thinking', 'filter-clr-text'),
                                       { 'data-run': 'toggle thinking' }),
                                 divCl('code-nav', [ navUp, navDown ]) ]) ]),
                 divCl('code-w bred-scroller',
                       [ divCl('code-session-title'),
                         divCl('code-out code-out-main code-out-shown'),
                         divCl('code-under-w',
                               [ divCl('code-under code-under-status'),
                                 divCl('code-under code-under-model'),
                                 divCl('code-under-end',
                                       [ divCl('code-under code-under-credits', ''),
                                         divCl('code-under code-under-usage', ''),
                                         divCl('code-under code-under-version', ''),
                                         divCl('code-under code-under-tokens', '') ]) ]) ]),
                 divCl('code-prompt-w retracted',
                       [ divCl('code-prompt-ml',
                               [ divCl('code-prompt-model onfill', '', { 'data-run': 'set code model' }),
                                 span('↵', 'code-submit onfill', { 'data-run': 'code submit' }) ]),
                         divCl('code-prompt-scroll',
                               divCl('bred-nested-pane-w')),
                         divCl('code-prompt-mounts') ]) ])
}

function scroll
(underW) {
  underW.scrollIntoView({ block: 'end', inline: 'nearest', behavior: 'instant' })
}

let sticks

sticks = new WeakMap()

// whether w should stay pinned to the end (until the user scrolls away)
export
function pinned
(w) {
  let fn

  fn = sticks.get(w)
  if (fn == null) {
    fn = makeStick(w)
    sticks.set(w, fn)
  }
  return fn()
}

export
function keepAtEnd
(w) {
  let anchor

  anchor = scrollAnchor(w)
  if (anchor)
    scroll(anchor)
}

export
function withScroll
(w, cb) { // (underW)
  let anchor, wasVisible

  anchor = scrollAnchor(w)

  wasVisible = pinned(w)

  if (cb)
    cb(anchor)

  if (wasVisible && anchor)
    scroll(anchor)
}

// What "the end" of the shown transcript is: the main status strip, or -- while a
// lane's tab is showing, when that strip is hidden -- the lane's own bar. Either
// way it is the last thing the reader wants kept in view as output arrives.
function scrollAnchor
(w) {
  let underW

  underW = w?.querySelector('.code-under-w')
  if (underW && (Css.has(underW, 'code-under-hidden') == 0))
    return underW
  // A lane's bar is only in the shown box, so the head is the fallback for one
  // that was built before the bar existed.
  return w?.querySelector('.code-out-shown .code-out-foot')
         || w?.querySelector('.code-out-shown .code-out-head')
         || underW
}

export
function appendX
(w, el) {
  appendOut({ w, box: mainBox(w) || w }, el)
}

// Permission and question blocks stay outside the tabs: they block the turn, so
// they have to be visible whichever tab is showing. That is why this one wants
// the strip itself rather than `scrollAnchor`: the strip is where they go,
// whether or not a lane tab is hiding it.
export
function appendAlways
(w, el) {
  withScroll(w, () => {
                  let underW

                  underW = w.querySelector('.code-under-w')
                  if (underW) {
                    let prev

                    prev = underW.previousElementSibling
                    if (prev && Css.has(prev, 'code-msg-permission'))
                    // keep the permission check at the end
                      prev.before(el)
                    else
                      underW.before(el)
                  }
                  else
                    append(w, el)
                })
}

// A transcript keeps only its newest messages, so say where it starts rather
// than letting an old session look as though it began mid-conversation. Only
// whether something was dropped is known, not how much.
export
function appendSkipped
(buf, dropped) {
  if (dropped == 0)
    return
  Util.eachOut(buf, 0, (view, w, box) => {
                         appendOut({ w, box },
                                   divCl('code-skipped',
                                         '⋯ earlier messages not shown'))
                       })
}

// A question block blocks the turn, so it has to be visible whichever tab is
// showing. It goes at the end of the shown transcript rather than before the
// status strip: inside the box, messages that arrive later append below it, so
// answering it does not leave it stranded at the bottom of the conversation.
export
function appendQuestion
(w, el) {
  let box

  box = mainBox(w)
  if (box == null)
    return appendAlways(w, el)
  appendOut({ w, box }, el)
}

function mainBox
(w) {
  return w?.querySelector('.code-out-main')
}

function appendOut
(out, el, beforeStopped) {
  withScroll(out.w, () => {
                      let foot

                      if (out.box == null)
                        return
                      // A message that lands after its lane was stopped belongs
                      // above the stop line, which is the terminal marker. A
                      // restarted lane has a running status, so its new output
                      // appends below the old stop line as usual.
                      if (beforeStopped) {
                        let stop

                        stop = [ ...out.box.querySelectorAll('.code-msg-stopped') ].at(-1)
                        if (stop) {
                          stop.before(el)
                          return
                        }
                      }
                      // A lane's box ends with its own bar. Appending after it
                      // would put the message *below* the model line, so the bar
                      // moves to the end instead of the message moving above it.
                      foot = out.box.querySelector('.code-out-foot')
                      if (foot)
                        foot.before(el)
                      else
                        out.box.appendChild(el)
                    })
}

// Whether a child session's lane has ended as stopped. Used when a message is
// appended late: the stop line is the end of that lane's transcript, not a
// message somewhere in the middle of it.
function laneStopped
(buf, sessionID) {
  return sessionID ? (buf.vars('code').subagents?.get(sessionID)?.status == 'stopped') : 0
}

// Draw a child's prompt in its lane, once. A steered prompt is drawn the moment
// the server takes it and the inbox reports it again when it is delivered, and
// either can arrive first, so this updates the message if it is already there
// rather than appending a second one. A prompt that was never drawn -- the task
// a tool call gave a lane -- is appended here. `spec` is the append's own (the
// pending hourglass, or nothing), and a message that is already drawn keeps the
// one it has.
export
function ensureUserMsg
(buf, sessionID, text, partID, messageID, spec) {
  let found

  found = 0
  Util.eachOut(buf, sessionID, (view, w, box) => {
                                 let el, textEl

                                 el = box.querySelector('.code-msg-user[data-partid="' + partID + '"]')
                                 if (el == null)
                                   return
                                 textEl = el.querySelector('.code-msg-text')
                                 if (textEl)
                                   textEl.innerText = text
                                 found = 1
                               })
  if (found == 0)
    appendMsg(buf, 'user', text, partID, undefined, { sessionID, messageID, pending: spec?.pending })
}

// The hourglass on a steer is only true until the inbox delivers it. Delivery
// repeats the inbox id under `data-messageid`, so the hourglass is found there
// and dropped; the message itself stays where it was drawn.
export
function steerDelivered
(buf, sessionID, inboxID) {
  Util.eachOut(buf, sessionID, (view, w, box) => {
                                 box.querySelectorAll('[data-messageid="' + inboxID + '"] .code-msg-steer-pending')
                                   .forEach(el => el.remove())
                               })
}

// A steer the inbox cancelled never became a message, so the prompt drawn for it
// goes: keeping it would read as something the agent was given.
export
function steerCancelled
(buf, sessionID, inboxID) {
  Util.eachOut(buf, sessionID, (view, w, box) => {
                                 let els

                                 els = box.querySelectorAll('[data-messageid="' + inboxID + '"]')
                                 withScroll(w, () => els.forEach(el => el.remove()))
                               })
}

// The model a lane runs on, as its bar draws it: `model:variant` with no
// provider, which is what `Util.modelName` gives the main transcript's bar. The
// provider prefix is load-bearing in the widget that *picks* a model and noise in
// a bar that only reports one.
function laneModelText
(sub) {
  return (sub?.model || '').replace(/^[^/]+\//, '')
}

// Move the transcript to the main view, or to one subagent's tab. The boxes are
// siblings in the one scroller, so only the shown one takes up layout.
//
// The status strip belongs to the *main* session and is the last thing in the
// scroller, so a lane tab showing it drew the main turn's model and status at the
// bottom of the lane: a second model line, for another session, under a bar that
// already names its own. It is hidden while a lane is shown; the lane's own bar
// ends its box instead.
export
function applyTab
(view) {
  let state, tab, underW, w

  state = view.vars('code')
  tab = state.tab
  w = view.eleOrReserved?.querySelector('.code-w')
  w?.querySelectorAll('.code-out').forEach(box => {
                                             let shown

                                             shown = tab ? (box.dataset.sessionid == tab)
                                                            : Css.has(box, 'code-out-main')
                                             if (shown)
                                               Css.add(box, 'code-out-shown')
                                             else
                                               Css.remove(box, 'code-out-shown')
                                           })
  underW = w?.querySelector('.code-under-w')
  if (underW)
    if (tab)
      Css.add(underW, 'code-under-hidden')
    else
      Css.remove(underW, 'code-under-hidden')
  // The session title names Main, so a lane tab hides it. A lane says what it is
  // in its own head, and the title is in the Assist bar either way.
  if (w)
    if (tab)
      Css.add(w, 'code-lane-tab')
    else
      Css.remove(w, 'code-lane-tab')
  updateStop(view)
}

// Whose turn a send from the prompt goes to, and on which model. Rebuilt with the
// stop control: both say what the next key does in this tab, and the tab or the
// turn's own state can change while the prompt is open.
function updatePromptTarget
(view) {
  let mlModel

  mlModel = view.eleOrReserved?.querySelector('.code-prompt-model')
  if (mlModel)
    mlModel.innerText = promptModelText(view.buf, view.vars('code')?.tab)
}

// The prompt's modeline. In a lane tab a send steers that child session, and in
// Main while a turn is running it steers that turn; the line says so either way.
// Otherwise it is the model Main's next prompt would run.
export
function promptModelText
(buf, tab) {
  let state, sub

  state = buf.vars('code')
  sub = tab ? state?.subagents?.get(tab) : 0
  if (sub)
    return '🗩 steer ' + (sub.agent || 'subagent')
  return '🗩 ' + (Util.steerTarget(buf) ? 'steer ' : '') +
               Util.getProvider(buf) + '/' + Util.modelName(Util.getModel(buf), Util.getVariant(buf))
}

// Whether the control belongs in the header at all. A blank buffer has nothing
// to stop and no prompt to continue, so the control is not shown until the
// buffer has been used: a prompt sent, a lane, or an active turn.
function stopVisible
(view) {
  let state

  state = view.buf.vars('code')
  return (state.firstPromptSent || state.turnActive || state.busy || state.promptSent
          || (state.subagents?.size || 0) > 0) ? 1 : 0
}

// Whether the tab showing has an agent to stop. The lane's own state is the
// answer in a lane tab: a stopped lane shows the plus even when Main is still
// running, because the control describes the tab, not the fallback target `s`
// would use.
function stopEnabled
(view) {
  let state, tab

  state = view.buf.vars('code')
  tab = view.vars('code').tab
  if (tab) {
    let sub

    sub = state.subagents?.get(tab)
    return Util.isSubagentActive(sub) ? 1 : 0
  }
  return (state.turnActive || state.busy || state.promptSent) ? 1 : 0
}

// The header's one control has two states: a stop mark while there is work to
// stop, and a plus that opens the prompt (what Enter does) when there is not.
// The header is built once, so every state that changes the target calls this.
// The prompt's own target line moves with it, for the same reason.
export
function updateStop
(view) {
  let active, el

  updatePromptTarget(view)
  el = view.eleOrReserved?.querySelector('.code-stop')
  if (el == null)
    return
  if (stopVisible(view) == 0) {
    Css.add(el, 'code-stop-hidden')
    Css.remove(el, 'code-stop-warn')
    return
  }
  Css.remove(el, 'code-stop-hidden')
  active = stopEnabled(view)
  if (active) {
    if (el.dataset.run == 'skip question or stop')
      return
    el.dataset.run = 'skip question or stop'
    el.replaceChildren(img('img/stop-square.svg', 'Stop', 'filter-clr-text'))
  }
  else {
    Css.remove(el, 'code-stop-warn')
    if (el.dataset.run == 'respond')
      return
    el.dataset.run = 'respond'
    el.replaceChildren(img('img/plus.svg', 'New prompt', 'filter-clr-text'))
  }
}

// The first stop press arms the confirm step; paint the control in the error
// colour until the second press or the timeout, whichever comes first.
export
function setStopWarn
(buf, on) {
  buf.views?.forEach(view => {
                       let el

                       el = view.eleOrReserved?.querySelector('.code-stop')
                       if (el == null)
                         return
                       if (on == 0)
                         Css.remove(el, 'code-stop-warn')
                       else if (el.dataset.run == 'skip question or stop')
                         Css.add(el, 'code-stop-warn')
                     })
}

// Move the emphasis to the row whose transcript is showing, in a list that is
// already drawn.
//
// Rare, and only for the case the row cannot cover by being drawn again: a click
// on the row that is already current changes nothing on screen, and `setTab`
// returns before anything is rebuilt. Every other path rebuilds the list, and a
// row that is built knows which tab is showing.
export
function applyCurrent
(view) {
  let rows, tab

  tab = view.vars('code').tab || 0
  rows = globalThis.document?.querySelectorAll('.assist-subagent[data-bufid="' + view.buf.id + '"]')
  if (rows == null)
    return
  rows.forEach(row => {
                 if ((tab == (row.dataset.sessionid || 0)))
                   Css.add(row, 'assist-subagent-current')
                 else
                   Css.remove(row, 'assist-subagent-current')
               })
}

// Create the tab a subagent's output goes to. Called for every view of the buf,
// and again for views opened later.
// A lane's own tab: its head (name, mark), its transcript, and the bar with its
// model and status.
//
// There is no `code-out-prompt` block any more. A prompt is a message, drawn
// where it happened like any other, because a lane started by a script never had
// the block and one started by a tool call showed a header *and* no message --
// the same fact stored two ways depending on how the lane was made. See the
// `message.user` handler and `Subagent.notePrompt`.
export
function addOut
(view, sub) {
  let box, w

  w = view.eleOrReserved?.querySelector('.code-w')
  if (w == null)
    return
  if (w.querySelector('.code-out[data-sessionid="' + sub.sessionID + '"]'))
    return
  box = divCl('code-out',
              [ divCl('code-out-head',
                      [ span('Main', 'code-out-main-link',
                             { 'data-run': 'code lane tab',
                               'data-bufid': view.buf.id,
                               'data-hover': 'Back to the main transcript (m)' }),
                        ' ',
                        span(sub.head, 'code-out-head-text') ]),
                // The model and status, in the bar the main transcript keeps at
                // its bottom, so a lane and the turn that made it read the same
                // way. A copy per lane rather than one bar for the buffer, because
                // the main bar is the last thing in the scroller and would sit
                // under a lane's messages reading as the lane's own.
                //
                // Same column order as the main bar: the model in the middle
                // column, the lane's status in the left one.
                divCl('code-out-foot',
                      [ divCl('code-out-status'),
                        divCl('code-out-model') ]) ],
              { 'data-sessionid': sub.sessionID })
  {
    let underW

    underW = w.querySelector('.code-under-w')
    if (underW)
      underW.before(box)
    else
      append(w, box)
  }
  applyTab(view)
}

export
function syncOuts
(buf) {
  let subs

  subs = buf.vars('code').subagents
  if (subs)
    buf.views.forEach(view => subs.forEach(sub => addOut(view, sub)))
}

// The model a lane runs on and its own status, drawn where the main view draws
// its own: in the bar under the transcript, not in the tab head, so a lane and
// the turn that made it read the same way. The foot is built with the tab, so
// this only ever writes into it.
//
// The status is the lane's own for a reason: the strip at the bottom of the pane
// belongs to the *main* session, and a lane tab showing it read as the lane's --
// so a worker streaming away under a 🌊, or sitting on OK while it worked, was
// reporting the other session's turn. `Util.isSubagentBusy` is the question, and
// it is deliberately not `isSubagentActive`: liveness says the turn is alive, and
// on a slow model the gap between steps is minutes, so a mark that meant "still
// going" would never go out and would say nothing.
export
function updateOut
(buf, sessionID) {
  let sub, subs

  subs = buf.vars('code').subagents
  sub = subs?.get(sessionID)
  if (sub)
    Util.eachCodeW(buf, (view, w) => {
                          let box, el, foot, modelEl, statusEl

                          box = w.querySelector('.code-out[data-sessionid="' + sessionID + '"]')
                          el = box?.querySelector('.code-out-head-text')
                          // Only the text, not the whole head: the Main link is the
                          // head's other child and would be dropped.
                          if (el && (el.innerText == sub.head) == 0)
                            el.innerText = sub.head
                          modelEl = box?.querySelector('.code-out-model')
                          if (modelEl && (modelEl.innerText == laneModelText(sub)) == 0)
                            modelEl.innerText = laneModelText(sub)
                          // A finished lane lays its bar out like a turn's footer in
                          // Main -- time, then model -- instead of the running one's
                          // left status beside a centred model.
                          foot = box?.querySelector('.code-out-foot')
                          if (foot)
                            if ((sub.status == 'running') || (sub.at == undefined))
                              Css.remove(foot, 'code-out-foot-done')
                            else
                              Css.add(foot, 'code-out-foot-done')
                          statusEl = box?.querySelector('.code-out-status')
                          // The left column is the lane's news: the mark while it
                          // streams, nothing between steps, and the time it ended
                          // once it has, which is where Main's footer starts.
                          if (statusEl) {
                            let text

                            text = (sub.status == 'running')
                                     ? (Util.isSubagentBusy(sub) ? '🌊' : '')
                                     : (sub.at ? ts(sub.at) : '')
                            if ((statusEl.innerText == text) == 0)
                              statusEl.innerText = text
                          }
                          updateStop(view)
                        })
}

// Show the main transcript, or one subagent's tab. A tab that was left at the
// end comes back at the end: the transcript keeps growing while it is hidden,
// so the old pixel position would land in the middle of it.
export
function setTab
(buf, view, sessionID) {
  let state, sub, w

  state = view.vars('code')
  // Selecting the tab that is already showing must not touch the scroll, but the
  // emphasis is not the scroll: it still has to follow, or a click on the
  // current row leaves another row marked as current.
  if ((state.tab || 0) == (sessionID || 0)) {
    applyCurrent(view)
    return
  }
  w = view.eleOrReserved?.querySelector('.code-w')
  if (w) {
    state.tabScroll = state.tabScroll || {}
    state.tabScroll[state.tab || 'main'] = { top: w.scrollTop, pinned: atEnd(w) }
  }
  state.tab = sessionID || 0
  sub = state.tab && buf.vars('code').subagents?.get(state.tab)
  applyTab(view)
  applyCurrent(view)
  if (w) {
    let saved

    saved = state.tabScroll[state.tab || 'main']
    if (saved)
      w.scrollTop = saved.pinned ? w.scrollHeight : saved.top
    else if (sub)
      // A subagent still running is followed from the end; a finished one is
      // read from the top.
      w.scrollTop = (sub.status == 'running') ? w.scrollHeight : 0
  }
}

// Whether finished lanes are listed. One state for every kind, drawn wherever it
// is reachable: it lives on the Main row, because a heading that hides itself
// when it has no rows would take the control with it, and then a buffer whose
// subsessions had all finished had no way to list them again.
function subagentFilter
(view) {
  let active

  active = view?.buf?.vars('code')?.subagentsActive == undefined
           ? 0
           : (view.buf.vars('code').subagentsActive ? 1 : 0)
  return span(active ? '▽' : '≡',
              'assist-mode-subagents-filter' + (active ? ' assist-mode-subagents-filter-on' : ''),
              { 'data-run': 'code subagents filter',
                'data-bufid': view?.buf?.id,
                'data-viewid': view?.vid,
                'data-hover': active ? 'Showing only running lanes (click for all)'
                                     : 'Showing all lanes (click for running only)' })
}

// `spec.sessionID` is 0 for Main, so a row knows what it is by the same test the
// tab does. Derived here rather than passed in: `subagentsList` is called once
// per section while the sidebar is assembled, and a caller that has to remember
// which row is current is a second source of truth for what is on screen.
function subagentRow
(view, spec) {
  let current, parts

  current = ((view.vars('code').tab || 0) == (spec.sessionID || 0))
  parts = []
  if (spec.name)
    parts.push(span(spec.name, 'assist-subagent-name'))
  else {
    parts.push(span('@' + (spec.agent || 'subagent'), 'assist-subagent-name'))
    if (spec.desc)
      parts.push(span(spec.desc, 'assist-subagent-desc'))
    parts.push(laneMark(spec.status, 'assist-subagent-state'))
  }
  if (spec.name)
    parts.push(subagentFilter(view))
  return divCl('assist-subagent' + (current ? ' assist-subagent-current' : ''),
               parts,
               { 'data-run': 'code subagent',
                 'data-bufid': view.buf.id,
                 'data-viewid': view.vid,
                 'data-sessionid': spec.sessionID || '' })
}

// The Assist sidebar's tab controls: one row per tab.
//
// `kind` chooses which rows without duplicating the renderer: 'main' is this
// buffer's own transcript, 'call' a lane a `subagent` tool call started, 'adopt'
// a subsession (a session parented to this one, no tool part), and `undefined`
// is all of them. They share the click handler and the mark; only their origin
// differs, so the sections are one list with headings between the kinds.
export
function subagentsList
(view, kind) {
  let frag, state

  // The filter state is the buffer's (one answer per buffer); which tab is
  // showing is the view's, because two views of one buffer can show different
  // ones. Reading `tab` from the buffer here meant the list never saw a
  // selection, so Main was always the current row.
  state = view.buf.vars('code')
  frag = new globalThis.DocumentFragment()
  if ((kind == 'main') || (kind == undefined))
    append(frag, subagentRow(view, { name: 'Main' }))
  if (kind == 'main') {
    // Main is the whole section.
  }
  else
    Util.subagentsShown(state.subagents,
                        state.subagentsActive == undefined ? 0 : state.subagentsActive,
                        kind).forEach(sub => append(frag, subagentRow(view, sub)))
  return frag
}
function makePatchEd
(text) {
  let el, state, ed

  el = divCl('code-patch-ed')
  state = CMState.EditorState.create({ doc: text,
                                       extensions: [ CMView.EditorView.editable.of(false),
                                                     CMView.EditorView.lineWrapping,
                                                     patch(),
                                                     themeExtension ] })
  ed = new CMView.EditorView({ state, parent: el })
  return { el, ed }
}

function makeMarkdownEd
(text, decorate) {
  let el, state, ed, exts

  exts = [ CMView.EditorView.editable.of(false),
           CMView.EditorView.lineWrapping,
           makeMarkdown(CMMarkdown,
                        { base: CMMarkdown.markdownLanguage,
                          codeLanguages: langs }),
           themeExtension ]
  if (decorate)
    exts.push(hideMarks, extTables, extMath)
  el = divCl('code-markdown-ed')
  state = CMState.EditorState.create({ doc: padTableText(text),
                                       extensions: exts })
  ed = new CMView.EditorView({ state, parent: el })
  return { el, ed }
}

function makeCodeEd
(path, text) {
  let el, state, ed, lang, exts

  el = divCl('code-code-ed')
  lang = langs.find(l => l.id == modeFor(path))
  exts = [ CMView.EditorView.editable.of(false),
           CMView.EditorView.lineWrapping,
           themeExtension ]
  if (lang?.language)
    exts.unshift(lang.language)
  state = CMState.EditorState.create({ doc: text, extensions: exts })
  ed = new CMView.EditorView({ state, parent: el })
  return { el, ed }
}

export
function updateTokens
(buf, tokenInfo) {
  buf.views.forEach(view => {
                      let tokenEl

                      tokenEl = view.eleOrReserved?.querySelector('.code-under-tokens')
                      if (tokenEl) {
                        let i

                        // the colon reads as a separator, not as the T: label
                        i = (tokenInfo || '').indexOf(':')
                        tokenEl.innerText = ''
                        if (i > 0)
                          append(tokenEl, [ tokenInfo.slice(0, i),
                                            span(':', 'code-under-token-colon'),
                                            tokenInfo.slice(i + 1) ])
                        else if (tokenInfo)
                          tokenEl.innerText = tokenInfo
                      }
                    })
}

export
function updateStatus
(buf, status, model, tokenInfo, versionInfo, spec) {
  buf.views.forEach(view => {
                      if (view.eleOrReserved) {
                        let underW, w

                        w = view.eleOrReserved.querySelector('.code-w')
                        underW = view.eleOrReserved.querySelector('.code-under-w')
                        if (underW) {
                          let statusEl, modelEl, versionEl

                          statusEl = underW.querySelector('.code-under-status')
                          modelEl = underW.querySelector('.code-under-model')
                          versionEl = underW.querySelector('.code-under-version')
                          if (statusEl) {
                            statusEl.innerText = status
                            // A reason the strip cannot share its row with: the
                            // retry line takes a row of its own across the bar
                            // (see `.code-under-retry` in code.css). Last writer
                            // wins, the same way the text does, so every other
                            // status puts the strip back on one row.
                            if (spec?.retry)
                              Css.add(statusEl, 'code-under-retry')
                            else
                              Css.remove(statusEl, 'code-under-retry')
                          }
                          if (modelEl)
                            modelEl.innerText = model
                          if (versionEl)
                            if (versionInfo)
                              versionEl.innerText = versionInfo
                            else
                              versionEl.innerText = ''
                        }
                        // The retry line is several lines taller than the glyph
                        // it replaces, and the strip is the last thing in the
                        // scroller, so its wrapped lines are laid out below the
                        // fold: a reader pinned to the end has to follow them,
                        // the way a streamed message does (see `laterTick`).
                        if (underW && w && pinned(w))
                          scroll(underW)
                        updateStop(view)
                      }
                    })
  updateTokens(buf, tokenInfo)
}

// Goat rows are used percentages (`12%/34%/56%`). A Synthetic row is what is
// left of the weekly pool plus the wait for the next regen tick
// (`wk:95% +2%:2h59m`). The countdown is drawn from an absolute timestamp, so
// re-rendering on mouseenter keeps it honest without a timer or a request —
// the same trick the goat hover text uses.
export
function updateUsage
(buf, usage) {
  buf.views.forEach(view => {
                      let el

                      el = view.eleOrReserved?.querySelector('.code-under-usage')
                      if (el) {
                        renderUsage(el, usage)
                        if (usage && (usage[0].nextPct == null))
                          el.dataset.hover = Util.usageHover(usage, Date.now())
                        else
                          delete el.dataset.hover
                        el.onmouseenter = () => {
                                            let current

                                            current = buf.vars('code').usage
                                            if (current)
                                              renderUsage(el, current)
                                          }
                      }
                    })
}

function renderUsage
(el, usage) {
  let parts

  parts = []
  el.innerText = ''
  if (usage)
    usage.forEach((u, i) => {
                    if (i > 0)
                      parts.push(span('/', 'code-usage-sep'))
                    if (u.nextPct == null) {
                      parts.push(span(u.pct + '%', Util.usageCls(u.pct)))
                      return
                    }
                    parts.push(span(u.key + ':' + u.pct + '%', Util.usageCls(u.pct, u.low)))
                    // The wait is part of the same reading, not a separate
                    // one, so it takes the percentage's colour.
                    if (u.nextAt > Date.now())
                      parts.push(span(' +' + u.nextPct + '%:' + Util.fmtDurShort(u.nextAt - Date.now()),
                                      Util.usageCls(u.pct, u.low)))
                  })
  append(el, parts)
}

// Render the mount checkbox grid into el. state is { candidates, mounts, locked }
// and state.mounts is mutated in place. onChange re-renders, eg every view of a
// code buffer or the single container in the session-open demand.
export
function renderMounts
(el, state, onChange) {
  let parts

  function toggle
  (c, checked) {
    if (checked) {
      if (state.mounts.includes(c.path) == 0)
        state.mounts.push(c.path)
    }
    else {
      let i

      i = state.mounts.indexOf(c.path)
      if (i >= 0)
        state.mounts.splice(i, 1)
    }
    if (onChange)
      onChange()
  }

  parts = []
  el.innerText = ''
  if (state.candidates?.length) {
    state.candidates.forEach(c => {
                               let input, label

                               input = create('input', [],
                                              'code-prompt-mount-check',
                                              { type: 'checkbox' })
                               input.checked = state.mounts.includes(c.path) ? 1 : 0
                               input.onmousedown = e => e.preventDefault()
                               label = create('label',
                                              [ input,
                                                span(c.label + (c.ro ? ' (ro)' : ''),
                                                     'code-prompt-mount-name') ],
                                              'code-prompt-mount')
                               label.dataset.hover = c.path + (c.ro ? ' (read-only)' : '')
                               label.dataset.native = '1'
                               label.onmousedown = e => e.preventDefault()
                               if (state.locked)
                                 input.disabled = 1
                               else
                               // bred prevents click defaults, so toggle
                               // ourselves and keep focus in the editor
                                 label.onclick = e => {
                                                   e.preventDefault()
                                                   toggle(c, state.mounts.includes(c.path) == 0)
                                                 }
                               parts.push(label)
                             })
    if (state.locked)
      parts.push(span('(fixed)', 'code-prompt-mount-fixed'))
  }
  append(el, parts)
}

// Mounts for the first prompt of a code buffer. Real checkboxes, with mousedown
// cancelled so clicking one does not take focus from the prompt editor (bred's
// key handler prevents every keydown, so a focused checkbox would block typing).
export
function updateMounts
(buf, candidates) {
  let state

  if (candidates?.length && (buf.vars('code').mounts == null))
    buf.vars('code').mounts = Util.mountPaths(candidates)
  state = { candidates,
            mounts: buf.vars('code').mounts || [],
            locked: buf.vars('code').mountsLocked }

  buf.views.forEach(view => {
                      let el

                      el = view.eleOrReserved?.querySelector('.code-prompt-mounts')
                      if (el)
                        renderMounts(el, state, () => updateMounts(buf, candidates))
                    })
}

// A prompt is drawn before the server answers with its real message id, so
// swap the placeholder for the id the server knows (revert, message.get etc).
export
function setMessageID
(buf, fromID, toID) {
  for (let view of buf.views) {
    let w

    w = view.eleOrReserved?.querySelector('.code-w')
    if (w)
      for (let el of w.querySelectorAll('[data-messageid="' + fromID + '"]'))
        el.dataset.messageid = toID
  }
}

// Drop every rendered message so the transcript can be rendered again (eg
// after a revert deleted messages on the server).
export
function clearMsgs
(buf) {
  buf.vars('code').partTexts = {}
  buf.vars('code').curMessageID = 0
  buf.vars('code').callLabels = {}
  buf.vars('code').callSessions = {}
  buf.vars('code').subagents = new Map()
  // The drawn prompts are gone with the transcript, so the steers that point at
  // them are too; a pending entry that is still in an inbox comes back from
  // `inbox.list` when the stream reconnects.
  buf.vars('code').steers = new Map()
  for (let view of buf.views) {
    let w

    view.vars('code').eds?.forEach(ed => ed.destroy())
    view.vars('code').eds = []
    view.vars('code').partEds = {}
    view.vars('code').partEls = new Map()
    view.vars('code').tab = 0
    view.vars('code').tabScroll = {}
    w = view.eleOrReserved?.querySelector('.code-w')
    if (w) {
      w.querySelectorAll('.code-out[data-sessionid]').forEach(el => el.remove())
      w.querySelector('.code-out-main')?.replaceChildren()
      for (let el of [ ...w.children ])
        // the header, footer and main transcript of the message area stay
        if ([ 'code-session-title', 'code-under-w', 'code-out' ].includes(el.classList[0]) == 0)
          el.remove()
      applyTab(view)
    }
  }
}

// Per-part time, overlaid on the message (see .code-msg-foot in code.css). The
// message menu is the context menu now, so there is no button here.
function msgFoot
(at) {
  return divCl('code-msg-foot',
               at ? span(ts(at),
                         'code-msg-timestamp',
                         { 'data-hover': fullDate(at) }) : 0)
}

export
function appendMsg
(buf, role, text, partID, at, spec) {
  let beforeStopped

  if (spec?.sessionID) {
    let sub

    // The last full text a child sent, used to avoid repeating its result when
    // the call completes.
    sub = buf.vars('code').subagents?.get(spec.sessionID)
    if (sub)
      sub.lastText = text || ''
  }
  // The stop line itself is the terminal marker and appends normally; anything
  // else that arrives while the lane is stopped belongs above it.
  beforeStopped = spec?.stopped ? 0 : laneStopped(buf, spec?.sessionID)
  Util.eachOut(buf, spec?.sessionID, (view, w, box) => {
                                       let contentEl, mdResult, messageID, tsText

                                       messageID = spec?.messageID ?? buf.vars('code').curMessageID

                                       if (role == 'user') {
                                       }
                                       else {
                                         let el

                                         el = box.querySelector('.code-msg-assistant[data-partid="' + partID + '"]')
                                         if (el) {
                                           let ed

                                           ed = view.vars('code').partEds?.[partID]
                                           buf.vars('code').partTexts = buf.vars('code').partTexts || {}
                                           buf.vars('code').partTexts[partID] = text
                                           if (ed) {
                                             // The part is complete, so drop a delta still queued
                                             // and put the authoritative text through the markdown
                                             // reconciliation now rather than waiting for the next
                                             // finalize.
                                             if (buf.vars('code').textChunks)
                                               delete buf.vars('code').textChunks[partID]
                                             finalizeText(buf)
                                           }
                                           else {
                                             let oldMdEl

                                             oldMdEl = el.querySelector('.code-markdown-ed')
                                             if (oldMdEl) {
                                               let mdEd

                                               mdEd = makeMarkdownEd(text, 1)
                                               withScroll(w, () => oldMdEl.replaceWith(mdEd.el))
                                               view.vars('code').eds = view.vars('code').eds || []
                                               view.vars('code').eds.push(mdEd.ed)
                                               view.vars('code').partEds = view.vars('code').partEds || {}
                                               view.vars('code').partEds[partID] = mdEd.ed
                                             }
                                             else {
                                               let textEl

                                               // A plain node (eg a stopped turn) has no editor to
                                               // reconcile, so rewrite it in place.
                                               textEl = el.querySelector('.code-msg-text')
                                               if (textEl && (textEl.innerText == text) == 0)
                                                 withScroll(w, () => textEl.innerText = text)
                                             }
                                           }
                                           return
                                         }
                                       }

                                       // A part knows when it was sent; anything else (eg an
                                       // errored out turn) has no time to show.
                                       tsText = at ? ts(at) : ''

                                       if (role == 'user')
                                         contentEl = divCl('code-msg-text' + (text ? '' : ' code-msg-hidden'), text)
                                       else if (spec?.log || spec?.stopped)
                                         contentEl = divCl('code-msg-text', text || '')
                                       else {
                                         mdResult = makeMarkdownEd(text || '', 1)
                                         contentEl = mdResult.el
                                       }
                                       if (role == 'user') {
                                         let agentEl, pendingEl

                                         appendOut({ w, box },
                                                   divCl('code-msg code-msg-user',
                                                         [ contentEl ],
                                                         { 'data-partid': partID || 0,
                                                           'data-messageid': messageID || '' }))
                                         agentEl = spec?.agent ? span(Util.iconAgent() + spec.agent, 'code-msg-agent') : 0
                                         // A steer waits in the session's inbox until
                                         // the agent's next step, so it is drawn
                                         // before the agent has seen it. The
                                         // hourglass says so until `steerDelivered`.
                                         pendingEl = spec?.pending ? span('⏳', 'code-msg-steer-pending') : 0
                                         appendOut({ w, box },
                                                   divCl('code-msg-ts code-msg-ts-user',
                                                         [ pendingEl,
                                                           agentEl,
                                                           span(tsText || ts(),
                                                                'code-msg-timestamp',
                                                                { 'data-hover': fullDate(at) }) ],
                                                         { 'data-messageid': messageID || '' }))
                                       }
                                       else
                                         appendOut({ w, box },
                                                   divCl('code-msg code-msg-assistant'
                                        + (spec?.log ? ' code-msg-log' : '')
                                        + (spec?.subagent ? ' code-msg-subagent' : '')
                                        + (spec?.stopped ? ' code-msg-stopped' : ''),
                                                         [ contentEl,
                                          spec?.log ? 0 : msgFoot(at) ],
                                                         { 'data-partid': partID || 0,
                                                           'data-messageid': messageID || '' }),
                                                   beforeStopped)
                                       if (mdResult) {
                                         view.vars('code').eds = view.vars('code').eds || []
                                         view.vars('code').eds.push(mdResult.ed)
                                         buf.vars('code').partTexts = buf.vars('code').partTexts || {}
                                         buf.vars('code').partTexts[partID] = text || ''
                                         view.vars('code').partEds = view.vars('code').partEds || {}
                                         view.vars('code').partEds[partID] = mdResult.ed
                                       }
                                       if ((role == 'user') && (spec?.sessionID == null)) {
                                         let underW

                                         // Only the prompt this buffer sent follows the end.
                                         // A child's prompt arrives as a user message too, drawn
                                         // in the lane's own tab while the reader may be scrolled
                                         // up in Main, so following it moved the pane for a
                                         // message that was not even on screen.
                                         underW = w.querySelector('.code-under-w')
                                         scroll(underW)
                                       }
                                     })
}

// Server/spawn log lines are useful but can pile up over a long-lived buffer,
// so keep only the newest ones.
export
function appendServerLog
(buf, text) {
  let maxServerLogs

  maxServerLogs = 20
  appendMsg(buf, 0, text, undefined, undefined, { log: 1 })
  Util.eachCodeW(buf, (view, w) => {
                        let els, excess, beforeTop, beforeH, afterH

                        els = w.querySelectorAll('.code-msg-log')
                        excess = els.length - maxServerLogs
                        if (excess <= 0)
                          return
                        beforeTop = w.scrollTop
                        beforeH = w.scrollHeight
                        for (let i = 0; i < excess; i++)
                          els[i].remove()
                        if (pinned(w))
                          return
                        afterH = w.scrollHeight
                        w.scrollTop = beforeTop - (beforeH - afterH)
                      })
}

// The Task label for a subagent call, with the marker tinted so it reads as
// "green means subagent output". The mark gets its own span because the line is
// italic, and a mono glyph drawn obliquely reads as slanted.
export
function subagentLabel
(buf, part) {
  return subagentLaneLabel(Util.subagentLane(part), buf)
}

// The same label for a lane that is no longer a live part, so a lane that ends
// later can rewrite the line it left in the main transcript.
//
// The word in front is the kind of lane, and it is the only place the two are
// visibly different: a `subagent` call is a tool call in this turn, so it reads
// `Task: <desc> (agent agent)`; an adopted subsession is a session that merely
// has this one as its parent, so it reads `Subsession:`. Without that word the
// two look identical in the transcript, which is exactly how a script-created
// lane was mistaken for a called one.
//
// The word itself is the link to the lane's tab, the way the tab's head carries
// a link back to Main: clicking `Subsession` here opens that lane, so the line
// the lane leaves in the transcript is also the way to read it.
//
// The link names the buffer it was drawn for, the way a sidebar row does. A click
// resolves its command with the buffer at the pointer, and resolves the *command*
// through that buffer's mode -- so a line drawn in one code buffer must not rely
// on whichever buffer happens to be under the pointer.
export
function subagentLaneLabel
(lane, buf) {
  let link, sessionID, title, word

  word = Util.laneWord(lane)
  sessionID = lane.sessionID || ''
  title = Util.subagentTitle(lane.desc, lane.agent, word)
  link = (sessionID && buf) ? { 'data-run': 'code lane tab',
                                'data-sessionid': sessionID,
                                'data-bufid': buf.id,
                                'data-hover': 'Open this lane' }
                            : {}
  return [ span(word, 'code-msg-subagent-task code-msg-tab-link', link),
           // `subagentTitle` is `<word>: <desc> (<agent> agent)`; drop the word,
           // keeping the colon, which the span above does not draw.
           title.slice(word.length) + ' ',
           laneMark(lane.status, 'code-msg-mark') ]
}

// A lane's state mark. The state rides on the class as well as the glyph, so a
// stopped lane can be told apart by eye from one that finished: it did not
// finish its work, and it did not fail.
function laneMark
(status, base) {
  return span(Util.subagentMark(status), base + (status == 'stopped' ? ' ' + base + '-stopped' : ''))
}

// A tool line's end mark, in its own upright span for the same reason the
// Task line's is (see subagentLaneLabel). Empty when the call has not ended.
export
function toolMarkSpan
(status) {
  let mark

  mark = Util.toolMark(status)
  return mark ? [ ' ', span(mark, 'code-msg-mark') ] : ''
}

// A sleep call's duration, from the result's metadata when it has one and from
// the input otherwise. The server meters the wait, so its metadata is the more
// exact of the two once it is there.
function sleepTotal
(part) {
  let meta, seconds

  meta = part.state?.metadata || {}
  if (typeof meta.totalMs == 'number')
    return meta.totalMs
  seconds = part.state?.input?.seconds
  return (typeof seconds == 'number') ? (seconds * 1000) : 0
}

function sleepRemaining
(part) {
  let meta

  meta = part.state?.metadata || {}
  if (typeof meta.remainingMs == 'number')
    return meta.remainingMs
  return sleepTotal(part)
}

// One line, so a reason with a newline cannot split the call into two rows.
function sleepReason
(part) {
  let reason

  reason = part.state?.input?.reason
  if (typeof reason == 'string') {
    reason = reason.replace(/\s+/g, ' ').trim()
    return (reason.length > 80) ? (reason.slice(0, 79) + '…') : reason
  }
  return ''
}

// The line for a sleep call. `live` adds the countdown the server's progress
// carries; a finished call, and the stored-history label, state only the wait.
// `stop` adds the icon that ends the wait early, after the countdown; only the
// live transcript draws it, since a rendered stored session has no run to stop.
export
function sleepLabel
(part, live, stop) {
  let label, reason

  label = 'Sleep ' + Util.fmtSleepTotal(sleepTotal(part))
  reason = sleepReason(part)
  if (reason)
    label += ' — ' + reason
  if (part.state?.metadata?.interrupted)
    label += ' (stopped)'
  else if (part.state?.metadata?.stopped)
    label += ' (stopped by user)'
  if (live == 0)
    return label
  return [ label,
           span(' · ' + Util.fmtSleepLeft(sleepRemaining(part)) + ' left', 'code-msg-sleep-left'),
           stop ? span(img('img/stop-square.svg', 'Stop sleep'),
                       'code-msg-sleep-stop',
                       { 'data-run': 'stop sleep', 'data-callid': part.callID }) : '' ]
}

// Update a live sleep line: its label (which carries the countdown) and the bar
// under it. The bar is added to a line that has none, so a view opened mid-sleep
// catches up on the next progress event; a finished call drops it. Returns how
// many views had the line, so the caller can draw it on the first event.
export
function updateSleep
(buf, part, label) {
  let callID, total, remaining, running, found

  callID = part.callID
  total = sleepTotal(part)
  remaining = sleepRemaining(part)
  running = [ 'pending', 'running' ].includes(part.state?.status)
  found = 0
  Util.eachCodeW(buf, (view, w) => {
                        let el, labelEl, barEl, fill, left

                        el = w.querySelector('.code-msg-tool[data-callid="' + callID + '"]')
                        if (el == null)
                          return
                        found += 1
                        labelEl = el.querySelector('.code-msg-label')
                        if (labelEl)
                          setLabel(labelEl, label)
                        barEl = el.querySelector('.code-msg-sleep-bar')
                        if (running == 0) {
                          if (barEl)
                            barEl.remove()
                          return
                        }
                        if (barEl == null) {
                          barEl = divCl('code-msg-sleep-bar', divCl('code-msg-sleep-fill', '', { style: 'width: 100%' }))
                          labelEl?.closest('.code-msg-text')?.after(barEl)
                        }
                        fill = barEl.querySelector('.code-msg-sleep-fill')
                        // The fill is the time left, so it starts full and
                        // drains as the wait runs.
                        left = (total > 0) ? (remaining / total) : 0
                        left = Math.max(0, Math.min(1, left))
                        if (fill)
                          fill.style.width = (left * 100).toFixed(2) + '%'
                      })
  return found
}

// A label is either text or a list (possibly nested) of nodes. Each view needs
// its own nodes: a node given to one view's transcript is moved out of the
// next one's.
function cloneLabel
(label) {
  if (Array.isArray(label))
    return label.map(cloneLabel)
  return (typeof label == 'string') ? label : label.cloneNode(true)
}

// The first text a label draws, or 0 when it draws a node first.
function leadingText
(label) {
  if (typeof label == 'string')
    return label
  if (Array.isArray(label))
    return label.length ? leadingText(label[ 0 ]) : 0
  return 0
}

// The word a tool line is opened by: the phrase its colon ends, when the label
// states one ("shell: $ ...", "Web search: ...", "Tool call: ..."), the first
// word otherwise.
function leadingWord
(text) {
  let m

  m = text.match(/^[\w-]+(?: [\w-]+)?:/) || text.match(/^\S+/)
  return m ? m[ 0 ] : 0
}

// Replace a label's first text with the word and the rest of that text. Only
// the element of the label holding that text changes; every later node, a
// filename or a URL with its own link, is left as it was.
function splitLeading
(label, word, run) {
  if (typeof label == 'string')
    return [ span(word, 'code-msg-word', { 'data-run': run }), label.slice(word.length) ]
  return [ splitLeading(label[ 0 ], word, run), ...label.slice(1) ]
}

// A tool line's head is also its handle: the leading word runs `run`, the
// arrow's own command, so the details open from where the eye already is.
//
// A label that begins with a node of its own already carries a link there (a
// lane's word opens its tab), and is left alone: wrapping the text after it
// would put the toggle on a word that is not the line's name.
function toolLabel
(label, run) {
  let text, word

  text = run ? leadingText(label) : 0
  word = text ? leadingWord(text) : 0
  return word ? splitLeading(label, word, run) : label
}

// The plain text of a label, for places that only remember what a call said
// (the logger, a permission prompt) rather than drawing it.
export
function labelText
(label) {
  if (Array.isArray(label))
    return label.map(labelText).join('')
  return (typeof label == 'string') ? label : (label.textContent || '')
}

// Replace an element's content with a label: text, or the label's own nodes.
function setLabel
(el, label) {
  el.replaceChildren()
  append(el, cloneLabel(label))
}

export
function appendThinking
(buf, text, partId, at, sessionID) {
  let beforeStopped, have, total

  have = 0
  total = 0
  Util.eachOut(buf, sessionID, (view, w, box) => {
                                 total += 1
                                 if (box.querySelector('.code-msg-thinking[data-partid="' + partId + '"]'))
                                   have += 1
                               })
  if (total == 0)
    return
  if (have == total) {
    chunkThink(buf, partId, text)
    return
  }
  beforeStopped = laneStopped(buf, sessionID)
  // A box without the block gets one; the boxes that had it take the text as
  // a delta. One view's state must not decide what another view draws.
  Util.eachOut(buf, sessionID, (view, w, box) => {
                                 if (box.querySelector('.code-msg-thinking[data-partid="' + partId + '"]'))
                                   return
                                 appendOut({ w, box },
                                           divCl('code-msg code-msg-thinking',
                                                 [ divCl('code-msg-text', have == 0 ? text : ''),
                                                   msgFoot(at) ],
                                                 { 'data-partid': partId || 0,
                                                   'data-messageid': buf.vars('code').curMessageID || '' }),
                                           beforeStopped)
                               })
  if (have > 0)
    chunkThink(buf, partId, text)
}

// The ended reasoning part carries the whole thinking text, so it replaces
// what the deltas built: a reconnect can leave the block short. Drop any flush
// still queued first, or it would append the old deltas on top of the full
// text. The ended id is derived from the message, so this also creates the
// block when the started event was the one the reconnect dropped.
export
function finalizeThinking
(buf, text, partId, at, sessionID) {
  let chunks, found

  chunks = buf.vars('code').thinkChunks
  if (chunks)
    delete chunks[partId]
  found = 0
  Util.eachOut(buf, sessionID, (view, w, box) => {
                                 let textEl

                                 textEl = box.querySelector('.code-msg-thinking[data-partid="' + partId + '"] .code-msg-text')
                                 if (textEl) {
                                   found = 1
                                   if (textEl.innerText == text)
                                     return
                                   withScroll(w, () => textEl.innerText = text)
                                 }
                               })
  if (found == 0)
    appendThinking(buf, text, partId, at, sessionID)
}

// The strip down the left of a details block, which runs the arrow's command.
// It is as wide as the block's own left padding, so a click on it never lands on
// the text; the bar it covers keeps being drawn by the block's ::before.
function detailsRail
() {
  return divCl('code-msg-rail', '', { 'data-run': 'toggle details' })
}

export
function appendToolMsg
(buf, callID, label, under, spec) {
  let beforeStopped, sessionID

  spec = spec || {}
  if (callID) {
    buf.vars('code').callLabels = buf.vars('code').callLabels || {}
    buf.vars('code').callLabels[callID] = label
  }
  // Every tool call belongs to the session that made it; the Task line that
  // starts a subagent belongs to the parent, so it stays in the main tab.
  sessionID = spec.sessionID ?? buf.vars('code').callSessions?.[callID]
  beforeStopped = laneStopped(buf, sessionID)
  Util.eachOut(buf, sessionID, (view, w, box) => {
                                 let els, underEl, alwaysEl, resultEl

                                 els = box.querySelectorAll('.code-msg-tool[data-callid="' + callID + '"]')
                                 els?.forEach(el => el.remove())
                                 if (spec.always)
                                   alwaysEl = divCl('code-msg-text code-msg-prompt', spec.always)
                                 if (under && (spec.format == 'code')) {
                                   let codeResult

                                   codeResult = makeCodeEd(spec.path, under)
                                   underEl = codeResult.el
                                   view.vars('code').eds = view.vars('code').eds || []
                                   view.vars('code').eds.push(codeResult.ed)
                                 }
                                 else if (under && (spec.format == 'patch')) {
                                   let patchResult

                                   patchResult = makePatchEd(under)
                                   underEl = patchResult.el
                                   view.vars('code').eds = view.vars('code').eds || []
                                   view.vars('code').eds.push(patchResult.ed)
                                 }
                                 else if (under && (spec.format == 'markdown')) {
                                   let mdResult

                                   // A tool's markdown is rendered like a message's:
                                   // marks hidden, links clickable, tables as widgets.
                                   // The result is a detail of the line, not a message,
                                   // so the stylesheet takes away the message's fill.
                                   mdResult = makeMarkdownEd(under, 1)
                                   underEl = mdResult.el
                                   view.vars('code').eds = view.vars('code').eds || []
                                   view.vars('code').eds.push(mdResult.ed)
                                 }
                                 else if (under)
                                   underEl = divCl('code-msg-text code-msg-under', under)
                                 if (spec.result)
                                   resultEl = divCl('code-msg-text code-msg-under code-msg-result', spec.result)
                                 // A long output is put away from its own bar: the strip
                                 // down the block is a handle, so the reader does not
                                 // have to scroll back up to the arrow.
                                 if (underEl)
                                   append(underEl, detailsRail())
                                 if (resultEl)
                                   append(resultEl, detailsRail())
                                 appendOut({ w, box },
                                           divCl('code-msg code-msg-tool',
                                                 [ divCl('code-msg-text',
                                                         [ ((underEl || resultEl) ? divCl('code-msg-arrow', '', { 'data-run': 'toggle details' }) : Util.iconRightArrow()),
                                                           ' ',
                                                           span(cloneLabel(toolLabel(label, (underEl || resultEl) ? 'toggle details' : 0)), 'code-msg-label') ]),
                                                   alwaysEl,
                                                   underEl,
                                                   resultEl ],
                                                 { 'data-callid': callID,
                                                   'data-messageid': (spec.messageID ?? buf.vars('code').curMessageID) || '' }),
                                           beforeStopped)
                               })
  if (callID && label)
    Util.eachCodeW(buf, (view, w) => {
                          let permEl

                          permEl = w.querySelector('.code-msg-permission[data-permission-callid="' + callID + '"]')
                          if (permEl) {
                            let labelEl

                            labelEl = permEl.querySelector('.code-msg-label')
                            if (labelEl)
                              setLabel(labelEl, label)
                            else {
                              let patternEl

                              patternEl = permEl.querySelector('.code-msg-pattern')
                              labelEl = divCl('code-msg-label', cloneLabel(label))
                              if (patternEl)
                                patternEl.before(labelEl)
                              else
                                permEl.append(labelEl)
                            }
                          }
                        })
}

// Drop a line a lane drew, when the lane turns out to be something else. An
// adopted subsession draws its line from `session.created`, but a real subagent
// call also creates its child session, so that line appears first and then the
// tool part arrives. Without this the reader sees both the subsession line and
// the call's Task line for one lane.
export
function removeToolMsg
(buf, callID) {
  Util.eachCodeW(buf, (view, w) => {
                        w.querySelectorAll('.code-msg-tool[data-callid="' + callID + '"]').forEach(el => el.remove())
                      })
}

// Update just the label of an existing tool message, leaving its details (and
// their codemirror) alone. Used by execute, whose nested call count streams, and
// by a subagent lane, whose mark changes without the call being redrawn.
export
function updateToolLabel
(buf, callID, label) {
  Util.eachCodeW(buf, (view, w) => {
                        let detailEl, el, run

                        el = w.querySelector('.code-msg-tool[data-callid="' + callID + '"] .code-msg-label')
                        if (el == null)
                          return
                        // A line with nothing under it has no arrow, so its word
                        // is not a handle either; the query is the same test the
                        // arrow is drawn by in appendToolMsg.
                        detailEl = el.closest('.code-msg-tool')?.querySelector('.code-msg-under, .code-code-ed, .code-patch-ed, .code-markdown-ed')
                        run = detailEl ? 'toggle details' : 0
                        setLabel(el, toolLabel(label, run))
                      })
}

export
function toolHasCode
(buf, callID) {
  return buf.views.some(view => Boolean(view.eleOrReserved?.querySelector('.code-msg-tool[data-callid="' + callID + '"] .code-code-ed')))
}

// Add the tool's output to an existing message, below its code/details. The
// result shares the under styling so the existing toggle hides/shows it too.
export
function appendToolResult
(buf, callID, result) {
  Util.eachCodeW(buf, (view, w) => {
                        let el, resultEl, underEl

                        el = w.querySelector('.code-msg-tool[data-callid="' + callID + '"]')
                        if ((el == null) || (result == null) || (result.length == 0))
                          return
                        if (el.querySelector('.code-msg-result'))
                          return
                        resultEl = divCl('code-msg-text code-msg-under code-msg-result', result)
                        append(resultEl, detailsRail())
                        underEl = el.querySelector('.code-msg-under, .code-code-ed, .code-patch-ed')
                        if (underEl)
                          underEl.after(resultEl)
                        else
                          el.append(resultEl)
                      })
}

export
function updateDocker
(buf) {
  let name, id

  name = buf.vars('code').containerName || ''
  id = buf.vars('code').containerID || ''
  buf.views.forEach(view => {
                      if (view.eleOrReserved) {
                        let h

                        h = view.eleOrReserved.querySelector('.code-h')
                        if (h) {
                          let dockerEl, el

                          dockerEl = h.querySelector('.code-docker')
                          if (dockerEl)
                            dockerEl.dataset.id = id
                          el = h.querySelector('.code-docker-name')
                          if (el)
                            el.innerText = name
                        }
                      }
                    })
}

function chunkThink
(buf, partId, delta) {
  let chunks

  chunks = Util.ensureThinkChunks(buf)
  chunks[partId] = (chunks[partId] || '') + delta
  if (buf.vars('code').thinkPending)
    return
  buf.vars('code').thinkPending = 1
  globalThis.requestAnimationFrame(() => flushThink(buf))
}

export
function flushThink
(buf) {
  let chunks

  chunks = buf.vars('code').thinkChunks
  if (chunks) {
    buf.vars('code').thinkChunks = {}
    buf.vars('code').thinkPending = 0

    Util.eachCodeW(buf, (view, w) => {
                          for (let [ partID, text ] of Object.entries(chunks)) {
                            let el

                            el = w.querySelector('.code-msg-thinking[data-partid="' + partID + '"]')
                            if (el) {
                              let textEl

                              textEl = el.querySelector('.code-msg-text')
                              if (textEl)
                                withScroll(w, () => textEl.innerText = (textEl.innerText || '') + text)
                            }
                          }
                        })
  }
}

function laterTick
(underW, w) {
  if (pinned(w))
    scroll(underW)
}

export
function chunkText
(buf, partId, delta) {
  let chunks

  globalThis.clearTimeout(buf.vars('code').finalizeTimer)
  chunks = Util.ensureTextChunks(buf)
  chunks[partId] = (chunks[partId] || '') + delta
  buf.vars('code').partTexts = buf.vars('code').partTexts || {}
  buf.vars('code').partTexts[partId] = (buf.vars('code').partTexts[partId] || '') + delta
  if (buf.vars('code').textPending)
    return
  buf.vars('code').textPending = 1
  globalThis.requestAnimationFrame(() => flushText(buf))
}

export
function flushText
(buf) {
  let chunks

  chunks = buf.vars('code').textChunks
  if (chunks) {
    buf.vars('code').textChunks = {}
    buf.vars('code').textPending = 0

    Util.eachCodeW(buf, (view, w) => {
                          let eds

                          eds = view.vars('code').partEds
                          for (let partID of Object.keys(chunks))
                            if (eds?.[partID]) {
                              let ed, delta, tr, underW, wasVisible

                              ed = eds[partID]
                              delta = chunks[partID]
                              tr = { changes: { from: ed.state.doc.length, to: ed.state.doc.length, insert: delta } }
                              underW = w.querySelector('.code-under-w')
                              wasVisible = underW && pinned(w)
                              ed.dispatch(tr)
                              // CM defers DOM writes; re-check scroll next frame
                              if (wasVisible && underW)
                                globalThis.requestAnimationFrame(() => laterTick(underW, w))
                            }
                        })
    globalThis.clearTimeout(buf.vars('code').finalizeTimer)
    buf.vars('code').finalizeTimer = globalThis.setTimeout(() => finalizeText(buf), 500)
  }
}

function finalizeText
(buf) {
  let parts

  parts = buf.vars('code').partTexts
  if (parts)
    Util.eachCodeW(buf, (view, w) => {
                          let eds

                          eds = view.vars('code').partEds
                          if (eds)
                            for (let partID of Object.keys(eds)) {
                              let raw, padded, ed, tr

                              raw = parts[partID]
                              if (raw == null)
                                continue
                              padded = padTableText(raw)
                              ed = eds[partID]
                              if (padded == ed.state.doc.toString())
                                continue
                              tr = { changes: { from: 0, to: ed.state.doc.length, insert: padded } }
                              withScroll(w, () => ed.dispatch(tr))
                            }
                        })
}

function ts
(at) {
  let now, h, m, s

  now = at ? new Date(at) : new Date()
  h = String(now.getHours()).padStart(2, '0')
  m = String(now.getMinutes()).padStart(2, '0')
  s = String(now.getSeconds()).padStart(2, '0')
  return h + 'h' + m + ':' + s
}

// Full local date for the timestamp hovers; the labels themselves only show
// the time of day.
function fullDate
(at) {
  let dt, pad

  pad = n => String(n).padStart(2, '0')
  dt = at ? new Date(at) : new Date()
  return dt.getFullYear() + '-' + pad(dt.getMonth() + 1) + '-' + pad(dt.getDate())
    + ' ' + pad(dt.getHours()) + ':' + pad(dt.getMinutes()) + ':' + pad(dt.getSeconds())
}

// The bit of the previous message to leave visible above a jumped-to one. Also
// used as the step size so a repeated click keeps advancing.
function halfRem
(w) {
  return Math.round(0.5 * parseFloat(globalThis.getComputedStyle(w).fontSize))
}

function msgEls
(w) {
  // Only the shown transcript's messages are jump targets: a lane tab is
  // `display: none` while Main is up, and its messages measure at a top far
  // above the viewport (see `visibleOnly`), so counting them made every click
  // re-select the same hidden message and step by only the pad.
  return visibleOnly([ ...w.querySelectorAll('.code-msg-user') ])
}

// Top of each message in the scroller's scroll coordinates (offsetTop is not
// usable because .code-w is not a positioned element). Keep them fractional:
// rounding would fight the sub-pixel snapping the browser does on scroll.
function msgTops
(w, els) {
  let rect

  rect = w.getBoundingClientRect()
  return els.map(el => el.getBoundingClientRect().top - rect.top + w.scrollTop)
}

function scrollMsgW
(w, dir) {
  let els, i, pad, tops

  els = msgEls(w)
  tops = msgTops(w, els)
  pad = halfRem(w)
  i = dir < 0 ? prevMsgIndex(tops, w.scrollTop)
              : nextMsgIndex(tops, w.scrollTop, pad, w.scrollHeight - w.clientHeight)
  if (i < 0)
    w.scrollTop = dir < 0 ? 0 : w.scrollHeight
  else {
    els[i].scrollIntoView({ block: 'start', behavior: 'instant' })
    w.scrollTop -= pad
  }
}

// Header nav: step to the previous (dir < 0) or next user message.
export
function navMsg
(we, dir) {
  let w

  w = we?.e?.target?.closest?.('.code-ww')?.querySelector('.code-w')
  if (w)
    scrollMsgW(w, dir)
}

export
function appendModel
(buf, model, cost, at, messageID) {
  Util.eachCodeW(buf, (view, w) => {
                        messageID = messageID ?? buf.vars('code').curMessageID
                        appendX(w,
                                divCl('code-msg code-msg-role',
                                      [ span(ts(at),
                                             'code-msg-timestamp',
                                             { 'data-hover': fullDate(at) }),
                                        span(model,
                                             'code-msg-model',
                                             { 'data-run': 'set code model' }),
                                        span(cost,
                                             'code-msg-cost') ],
                                      { 'data-messageid': messageID || '' }))
                      })
}
