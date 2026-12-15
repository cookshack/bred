import { append, div, divCl, span } from '../../js/dom.mjs'
import * as Buf from '../../js/Buf.mjs'
import * as Cmd from '../../js/cmd.mjs'
import * as Css from '../../js/css.mjs'
import * as Ed from '../../js/ed.mjs'
import * as Em from '../../js/Em.mjs'
import * as Hist from '../../js/hist.mjs'
import * as Icon from '../../js/icon.mjs'
import * as Mess from '../../js/mess.mjs'
import * as Mode from '../../js/mode.mjs'
import * as Opt from '../../js/opt.mjs'
import * as Pane from '../../js/Pane.mjs'
import * as Tron from '../../js/tron.mjs'
import * as View from '../../js/view.mjs'
import { ask } from '../../js/prompt.mjs'

import * as Comm from './comm.mjs'
import * as Ev from './event.mjs'
import * as Prompt from './prompt.mjs'
import * as Search from './search.mjs'
import * as Subagent from './subagent.mjs'
import * as Ui from './ui.mjs'
import * as Util from './util.mjs'

// The list and a search both draw into one pane's `.code-sessions-w` and both
// answer asynchronously across IPC. Each request takes a newer generation and a
// reply from an older one is dropped, so quitting or restarting a search cannot
// have the previous request repaint the pane over the current one.
let drawSeqs

drawSeqs = new WeakMap()

function nextDrawSeq
(buf) {
  let seq

  seq = (drawSeqs.get(buf) || 0) + 1
  drawSeqs.set(buf, seq)
  return seq
}

function currentDrawSeq
(buf) {
  return drawSeqs.get(buf) || 0
}

// The bred workspace id stamped into a session's metadata, when it has one.
// The list provides metadata as an object; the search query as JSON text.
function workspaceOf
(s) {
  let md

  md = s.metadata
  if (typeof md == 'string')
    try {
      md = JSON.parse(md)
    }
    catch {
      md = undefined
    }
  return md?.bred?.workspace || ''
}

function toolText
(state) {
  let i, out

  if (state?.output)
    return state.output
  if (state?.error)
    return state.error.message || JSON.stringify(state.error)
  out = []
  for (i = 0; i < (state?.content || []).length; i++)
    if (state.content[i].type == 'text')
      out.push(state.content[i].text)
  return out.join('\n')
}

// A long session is slow to open because every message becomes markup, and the
// oldest are the least useful, so a transcript is capped at this many messages:
// the newest ones are kept and the rest are dropped.
export
function maxMessages
() {
  return 800
}

// Walk the transcript newest-first and stop once `limit` messages are in hand,
// so opening a long session reads only the pages it will show rather than the
// whole history. The transcript renders oldest-first, so the result is
// reversed. `dropped` says whether older messages were left out, which is all
// the walk can know: the cursor does not carry a count, so the exact number is
// not available without reading to the end.
export
async function fetchMessages
(c, sessionID, limit) {
  let cursor, data, guard, more

  limit = limit || maxMessages()
  data = []
  more = 0
  guard = 0
  while (1) {
    let params, res

    params = { sessionID, limit: Math.min(200, limit - data.length) }
    if (cursor)
      // The order travels inside the cursor; the server rejects a cursor and an
      // order together ("Cursor cannot be combined with order").
      params.cursor = cursor
    else
      params.order = 'desc'
    res = await c.message.list(params)
    if ((res.data || []).length == 0)
      break
    data = data.concat(res.data)
    cursor = res.cursor?.next
    guard++
    if ((cursor == null) || (guard >= 1000))
      break
    if (data.length >= limit) {
      // Another page exists, so there is more history than is being shown.
      more = 1
      break
    }
  }
  data = data.slice(0, limit).reverse()
  return { data, dropped: more }
}

// The last row of a list that stopped at its cap, so a short list is never
// mistaken for a complete one. It spans the grid, like a search snippet.
export
function moreRow
(n, what) {
  return divCl('code-sessions-more', '… newest ' + n + ' ' + what + ' shown')
}

// One list row is one element (`code-sessions-row`), which holds the cells and
// shares the list's grid columns (see the rule in ext/code/code.css). A row's
// cells are found from the row instead of by scanning from one ✗ to the next,
// so deleting a search hit takes its snippet with it.
export
function rowOf
(el) {
  return el?.closest?.('.code-sessions-row') || 0
}

// The rows of a drawn list, in order.
function listRows
(w) {
  return [ ...w.querySelectorAll('.code-sessions-row') ]
}

// The command and the facts a session row opens with. A row is a flat grid of
// sibling cells, and a click runs the `data-run` of the cell it lands on or of
// its nearest ancestor (`js/Em.mjs`'s `weRun`): with them on the id cell only, a
// click on the title, the age, the first prompt or a search snippet ran nothing,
// and `selectRow` follows only the keyboard, so the click also left the
// selection where it was and Enter then opened the first row rather than the one
// that was clicked. On the row element the whole row answers: the cells inherit
// the pointer cursor, the ✗ keeps its own `delete session` (the nearest
// `data-run` wins), and each column keeps its own colour.
function openAttrs
(s, dir, ts) {
  return { 'data-run': 'open code session',
           'data-session-id': s.id,
           'data-session-dir': dir,
           'data-session-workspace': workspaceOf(s),
           'data-session-agent': s.agent || '',
           'data-session-time': ts,
           'data-hover': 'Open Code Session: ' + s.id }
}

// One list row: the cells as one element. It is `display: contents` in the
// stylesheet, so the cells are the list grid's items and every row shares its
// columns; the element is the row for the code, not a box of its own. `open` is
// the row's command and facts, which is why the cells of a row can be clicked.
function sessionRow
(cells, open) {
  return divCl('code-sessions-row', cells, open)
}

// Mark row `i` as the one the keyboard is on: the row Enter opens and `n`/`p`
// move. The index is clamped to the rows that are drawn, so a step past either
// end stays put and a delete cannot leave the selection off the list, and it is
// kept on the buffer so the next command can step from where the last one left
// off.
//
// The fill goes on the row's cells, not on the row: a `display: contents` row
// has no box to paint, and the list has no column gap for the cells to leave a
// seam through.
export
function selectRow
(view, i, skipScroll) {
  let all, cell, cells, row, w

  w = view.eleOrReserved?.querySelector('.code-sessions-w')
  if (w == null)
    return -1
  all = listRows(w)
  if (all.length == 0) {
    view.buf.vars('Code Sessions').sel = -1
    return -1
  }
  i = Number(i)
  if (isNaN(i) || (i < 0))
    i = 0
  i = Math.min(i, all.length - 1)
  all.forEach(r => {
                [ ...r.children ].forEach(c => Css.remove(c, 'code-sessions-current'))
              })
  row = all[i]
  cells = [ ...row.children ]
  cells.forEach(c => Css.add(c, 'code-sessions-current'))
  view.buf.vars('Code Sessions').sel = i
  // The list scrolls in whichever ancestor is taller than the pane, so the
  // browser picks the scroller; the nearest block keeps the row beside the
  // reader rather than centring the whole list on it. A redraw passes
  // `skipScroll` so seeding the selection does not move the list.
  if (skipScroll == 1)
    return i
  cell = row.firstElementChild
  if (cell)
    cell.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  return i
}

// The row the keyboard is on, or 0 when no cell carries the fill yet.
function selectedRow
(view) {
  let w

  w = view.eleOrReserved?.querySelector('.code-sessions-w')
  if (w == null)
    return 0
  return listRows(w).find(r => r.querySelector('.code-sessions-current')) || 0
}

// Sessions reopened from history store subagent calls as `task` (live events
// call the tool `subagent`). Return { callID, sessionID } for each child
// session so its transcript can be loaded too.
export
function subagentCalls
(messages) {
  let calls, seen

  calls = []
  seen = new Set()
  for (let msg of (messages || []))
    if (msg.type == 'assistant')
      for (let content of (msg.content || []))
        if ((content.type == 'tool')
            && ((content.name == 'subagent') || (content.name == 'task'))) {
          let id

          id = Util.subagentChildId(content)
          if (id && (seen.has(id) == 0)) {
            seen.add(id)
            calls.push({ callID: content.id, sessionID: id })
          }
        }
  return calls
}

// Load the transcripts of every child session a stored subagent call started,
// plus the sessions this one adopted (see `fetchAdoptedChildren`).
export
async function fetchSubagentMessages
(c, messages, adopt) {
  let children, infos, calls

  children = new Map()
  infos = new Map()
  calls = subagentCalls(messages)
  for (let call of calls)
    try {
      children.set(call.sessionID, (await fetchMessages(c, call.sessionID)).data)
    }
    catch {
    }
  if (adopt)
    await fetchAdoptedChildren(c, adopt, calls, children, infos)
  return { children, infos }
}

// The subsessions this session adopted, which a stored transcript cannot name.
//
// A child a tool call started is found again by reading the call out of the
// parent's messages. A child created on the server with `parentID` set (a
// subsession, the loop rig's workers) left no such call: the only record is the
// parent id on the child. So the children are asked for directly, and every one
// no call named is a subsession -- which is what has to happen for a reopened
// session to show the workers it started at all. They were adopted on arrival
// and never mentioned again, so reopening a session dropped them: the tabs came
// back empty, and the sidebar listed lanes with nothing behind them.
//
// `adopt` is { sessionID, dir } of the parent, and a missing one means the caller
// has no server / no session and only wants the calls. `infos` collects the
// session record of each adopted child, which is all a replayed lane has to say
// what it is: there is no tool part to carry a description or an agent.
async function fetchAdoptedChildren
(c, adopt, calls, children, infos) {
  let seen

  seen = new Set(calls.map(call => call.sessionID))
  try {
    for (let child of await childSessions(c, adopt))
      if ((child.id) && ((child.id == adopt.sessionID) == 0) && (seen.has(child.id) == 0)) {
        seen.add(child.id)
        infos.set(child.id, child)
        children.set(child.id, (await fetchMessages(c, child.id)).data)
      }
  }
  catch {
  }
}

// The sessions this one is the parent of. The list is paged like every other,
// and a loop round makes a worker per slot, so it is walked rather than asked
// for in one page.
async function childSessions
(c, adopt) {
  let cursor, data, guard

  data = []
  guard = 0
  while (1) {
    let params, res

    params = { parentID: adopt.sessionID, limit: 200 }
    if (adopt.dir)
      params.directory = adopt.dir
    if (cursor)
      params = { cursor, limit: params.limit }
    res = await c.session.list(params)
    data = data.concat(res.data || [])
    cursor = res.cursor?.next
    guard++
    if ((cursor == null) || (guard >= 200))
      break
  }
  return data
}

function toolLabel
(buf, content) {
  let input, label

  input = content.state?.input || {}
  label = content.name
  if (content.name == 'shell' && input.command)
    label += ': ' + input.command
  else if (content.name == 'sleep' && input.seconds)
    label = Ui.sleepLabel(content, content.state?.status == 'running' ? 1 : 0)
  else if (input.path)
    label = [ content.name + ' ', span(Util.makeRelative(buf, input.path), 'code-file', { 'data-run': 'open link', 'data-runaux': 'open link in other pane', 'data-path': input.path }) ]
  else if (input.pattern)
    label += ' "' + input.pattern + '"'
  else if (input.query)
    label += ': ' + input.query
  else if (input.url)
    label = [ content.name + ' ', span(input.url, 'code-file', { 'data-run': 'open link', 'data-runaux': 'open link in other pane', 'data-path': input.url }) ]
  return label
}

// The visible id of a row. Eight characters are enough to tell the rows in
// one list apart; the full id stays on the cell (`title`) and in
// `data-session-id`, which is what opening and deleting read.
export
function shortID
(id) {
  return (id || '').replace(/^ses_/, '').slice(0, 8)
}

// The age cell of a session row. The compact age is the visible text and the
// absolute time is Bred's hover text: a row you are scanning has room for one.
function sessionAge
(ts) {
  return divCl('code-sessions-age', Util.fmtAge(ts),
               ts ? { 'data-hover': 'Last activity: ' + Util.fmtSessionStart(ts) } : undefined)
}

// The title cell of a session row. Child sessions (started by a subagent call)
// are marked with their agent so they are readable while subagents are shown.
// `depth` is how many parents above the row is, which sets the indent.
export
function sessionTitle
(child, agent, title, depth) {
  let kids, indent

  kids = []
  if (child)
    kids.push(span('@' + (agent || 'subagent'), 'code-sessions-agent'))
  if (title)
    kids.push(title)
  indent = depth || 0
  return divCl('code-sessions-title' + (indent ? ' code-sessions-child' : ''), kids,
               indent > 1 ? { style: 'padding-left: ' + indent + 'rem' } : undefined)
}

// The initial-prompt cell of a session row, after the title. The server's
// title can name a later prompt -- opencode rewrites it -- so this is the text
// the session actually started with, read from the store. It is drawn as one
// line and dimmed: it is context beside the title, not the row's label.
//
// The hover carries the same line, cut short. The hover window is sized to its
// nowrap content (js/main.mjs `hover.on`), so an uncut prompt of a few thousand
// characters would open a popup meters wide.
export
function sessionFirst
(text) {
  let one

  one = (text || '').replace(/\s+/g, ' ').trim()
  return divCl('code-sessions-first', one,
               one ? { 'data-hover': 'First prompt: ' + (one.length > 140 ? one.slice(0, 140) + '…' : one) } : undefined)
}

// Sessions arrive in the server's order (most recently updated first) with
// child sessions mixed in. Group each child under the session that started it
// so the list's indent means what it looks like. Returns [ { session, depth } ].
export
function groupByParent
(sessions) {
  let roots, kids, out, seen

  function add
  (session, depth) {
    if (seen.has(session.id))
      return
    seen.add(session.id)
    out.push({ session, depth })
    for (let child of (kids.get(session.id) || []))
      add(child, depth + 1)
  }

  roots = []
  kids = new Map()
  out = []
  seen = new Set()

  for (let session of sessions)
    if (session.parentID == null)
      roots.push(session)
    else {
      if (kids.has(session.parentID) == 0)
        kids.set(session.parentID, [])
      kids.get(session.parentID).push(session)
    }

  for (let root of roots)
    add(root, 0)

  // A child whose parent is not in the list (eg deleted) is still shown. It is
  // unindented so it does not look like it belongs to the row above.
  for (let session of sessions)
    if (seen.has(session.id) == 0)
      add(session, 0)

  return out
}

// Render a stored transcript into a code buffer. `children` maps child session
// IDs to their messages so subagent output can be replayed where it happened,
// and `infos` maps the ones this session adopted to their session record (see
// `fetchAdoptedChildren`): a subsession has no call to replay, so its lane is
// built from that record and its output is what the map above holds.
export
function renderHistory
(buf, messages, children, done, infos) {
  let pendingModel

  function flushModel
  () {
    if (pendingModel) {
      pendingModel.model && Ui.appendModel(buf, pendingModel.model, Util.fmtCost(pendingModel.cost), pendingModel.at, pendingModel.messageID)
      pendingModel = 0
    }
  }

  function renderChild
  (childID) {
    let at, msgs, cur

    msgs = children.get(childID)
    if (msgs == null)
      return
    cur = buf.vars('code').curMessageID
    for (let msg of msgs)
      // A child's `user` messages are the prompts it was started with. They are
      // drawn like any other so a reopened lane shows its task, and for the same
      // reason they are drawn here as they are live: a lane started by a script
      // has nothing else to say what it was asked to do.
      if (msg.type == 'user') {
        if (msg.text)
          Subagent.notePrompt(buf, childID, msg.text, msg.id, msg.id)
      }
      else if (msg.type == 'assistant') {
        // The last thing the lane said is the end its bar names: a reopened lane
        // has no live status event to stamp one.
        at = msg.time?.created ?? at
        buf.vars('code').curMessageID = msg.id
        // Index the parts so several text/reasoning parts of one stored
        // message stay separate (live parts get their own id from the server).
        for (let [ i, content ] of (msg.content || []).entries())
          if (content.type == 'reasoning' && content.text)
            Ui.appendThinking(buf, content.text, msg.id + ':' + i, 0, childID)
          else if (content.type == 'text' && content.text) {
            Subagent.noteText(buf, childID, content.text)
            Ui.appendMsg(buf, 0, content.text, msg.id + ':' + i, 0, { sessionID: childID })
          }
          else if (content.type == 'tool') {
            // Child tool calls are routed to the tab by the session that made
            // them, which the stored part no longer carries.
            buf.vars('code').callSessions = buf.vars('code').callSessions || {}
            buf.vars('code').callSessions[content.id] = childID
            renderTool(content)
          }
      }
    buf.vars('code').curMessageID = cur
    Subagent.noteAt(buf, childID, at)
  }

  function renderTool
  (content) {
    if ((content.name == 'subagent') || (content.name == 'task')) {
      let childID, sub

      childID = Util.subagentChildId(content)
      Subagent.ensure(buf, childID, content)
      sub = Subagent.finish(buf, content, content.state?.status == 'error' ? 'error' : 'done')
      // The line is drawn after the lane's own state is known, so a stored lane
      // shows its end mark rather than a running one.
      Ui.appendToolMsg(buf, content.id, sub ? Ui.subagentLaneLabel(sub, buf) : Ui.subagentLabel(buf, content), 0)
      renderChild(childID)
      return
    }
    // A sleep's line already states the wait, so its "Slept 30s" result would
    // only repeat it under a details arrow.
    renderStoredTool(content)
  }

  // A web tool's output is markdown, and a search's records are rewritten as
  // results so a reopened transcript reads like a live one. An error is not
  // markdown, so it keeps the plain block.
  function renderStoredTool
  (content) {
    let format, under

    under = (content.name == 'sleep') ? 0 : toolText(content.state)
    format = (Search.isWebTool(content.name) && (content.state?.error == null)) ? 'markdown' : 0
    if (format)
      under = Search.webMarkdown(content.name, under)
    Ui.appendToolMsg(buf, content.id, toolLabel(buf, content), under, { format })
  }

  function processBatch
  (i) {
    let end

    end = Math.min(i + 10, messages.length)
    for (; i < end; i++) {
      let msg, role

      msg = messages[i]
      role = msg.type
      buf.vars('code').curMessageID = msg.id
      if (role == 'user') {
        flushModel()
        if (msg.text)
          Ui.appendMsg(buf, 'user', msg.text, msg.id, msg.time?.created, { agent: msg.agents?.[0]?.name })
      }
      else if (role == 'assistant') {
        // Index the parts so several text parts of one message stay separate.
        for (let [ j, content ] of (msg.content || []).entries())
          if (content.type == 'reasoning' && content.text)
            Ui.appendThinking(buf, content.text, msg.id + ':' + j)
          else if (content.type == 'text' && content.text)
            Ui.appendMsg(buf, 0, content.text, msg.id + ':' + j)
          else if (content.type == 'tool')
            renderTool(content)
        if (msg.tokens) {
          let total

          total = Util.sumTokens(msg.tokens)
          if (total > 0)
            buf.vars('code').lastTokens = total
        }
        pendingModel = { model: Util.refModelName(msg.model),
                         cost: msg.cost,
                         at: msg.time?.created,
                         messageID: msg.id }
      }
    }
    Ui.updateStatus(buf, '🔃 Loading... ' + end + '/' + messages.length, '', '', '')

    if (end < messages.length)
      globalThis.requestAnimationFrame(() => processBatch(end))
    else {
      flushModel()
      infos.forEach((info, childID) => renderChild(childID))
      if (done)
        done()
    }
  }

  messages = messages || []
  children = children || new Map()
  infos = infos || new Map()

  // An adopted subsession has no call in the transcript, so its lane is drawn
  // from its own record before the messages: what it is (a title) and where its
  // output goes. `adopt` leaves one line in the main transcript, the way a
  // running session does, and the tab is filled by `renderChild`.
  infos.forEach((info, childID) => {
                  Subagent.adopt(buf, childID, buf.vars('code').sessionID, { title: info.title, agent: info.agent })
                })

  if (messages.length == 0) {
    if (done)
      done()
    return
  }

  Ui.updateStatus(buf, '🔃 Loading... 0/' + messages.length, '', '', '')
  processBatch(0)
}

// The snippet a match carries: the phrase and a little of either side of it.
// `…` marks a side that was cut, so a row is not mistaken for a whole message.
function extractSnippet
(data, phrase) {
  let idx

  if (data == null)
    return ''
  idx = data.toLowerCase().indexOf(phrase.toLowerCase())
  if (idx < 0)
    return ''
  return (idx > 40 ? '…' : '') + data.slice(Math.max(0, idx - 40), idx + phrase.length + 40).trim() + (idx + phrase.length + 40 < data.length ? '…' : '')
}

// Search the session store from `phrase` and draw the answer in the pane: the
// rows in `.code-sessions-w`, the count in the file label.
//
// A failure is drawn here too, because it is an answer. The search crosses IPC,
// and a store that could not be read (truncated, or unreadable) used to reject
// the invoke; nothing handled that rejection, and the pane writes its result
// only on resolve, so it stayed on "Searching..." with no result label ever --
// the one state a reader cannot tell from a search that is still running. The
// main side answers the failure now, and a rejection (a closed or older server,
// an ipc channel that is gone) becomes the same answer here.
export
function showSearchResults
(buf, phrase) {
  let seq, view, w

  function draw
  (res) {
    let el, rows

    if (seq < currentDrawSeq(buf))
      return
    w.innerHTML = ''
    el = view.eleOrReserved?.querySelector('.edMl-file')
    if (res?.error) {
      if (el)
        el.innerText = 'Search failed: ' + res.error
      append(w, div('Search failed: ' + res.error))
      return
    }
    rows = res.rows || []
    if (el)
      el.innerText = 'Search: ' + rows.length + (res.dropped ? '+' : '') + ' results'

    append(w,
           rows.map(s => {
                      let snippet, isTitle

                      snippet = s.snippet_source ? extractSnippet(s.snippet_source, phrase) : ''
                      if (snippet.length == 0 && s.title) {
                        snippet = extractSnippet(s.title, phrase)
                        isTitle = 1
                      }
                      if (snippet.length == 0)
                        return sessionRow([ divCl('code-sessions-del', '✗',
                                                  { 'data-run': 'delete session',
                                                    'data-session-id': s.id,
                                                    'data-session-dir': s.directory }),
                                            divCl('code-sessions-id', shortID(s.id)),
                                            sessionAge(s.time_updated ?? s.time_created),
                                            sessionTitle(s.parent_id, s.agent, (s.title || '').split('\n')[0]),
                                            sessionFirst(s.first) ],
                                          openAttrs(s, s.directory, s.time_created))
                      snippet = isTitle ? 'Title: ' + snippet : snippet
                      return sessionRow([ divCl('code-sessions-del', '✗',
                                                { 'data-run': 'delete session',
                                                  'data-session-id': s.id,
                                                  'data-session-dir': s.directory }),
                                          divCl('code-sessions-id', shortID(s.id)),
                                          sessionAge(s.time_updated ?? s.time_created),
                                          sessionTitle(s.parent_id, s.agent, (s.title || '').split('\n')[0]),
                                          sessionFirst(s.first),
                                          divCl('code-sessions-snippet', snippet) ],
                                        openAttrs(s, s.directory, s.time_created))
                    }))
    if (res.dropped)
      append(w, moreRow(rows.length, 'matches'))
    // A fresh result list starts on its first hit, like the list does.
    selectRow(view, 0, 1)
  }

  view = buf.anyView(1)
  w = view?.eleOrReserved?.querySelector('.code-sessions-w')
  if (w == null)
    return

  seq = nextDrawSeq(buf)
  w.innerHTML = 'Searching...'
  buf.vars('Code Sessions').searchActive = phrase

  {
    let searchEl

    searchEl = view.eleOrReserved?.querySelector('.code-sessions-search')
    if (searchEl)
      searchEl.innerText = '✕'
  }

  Tron.acmd('code.searchSessions', [ buf.dir, phrase ])
    .then(draw, err => draw({ rows: [], dropped: 0, error: err?.message || String(err) }))
}

function updateCount
(view, n) {
  let el

  el = view.eleOrReserved?.querySelector('.edMl-file')
  if (el)
    el.innerText = 'Code Sessions: ' + n
}

// Draw the session list for a view: its rows, or the reason the store could not
// be read. `firsts` maps session ids to their first prompt (see
// `fetchFirstPrompts`); a row whose id is missing draws that column empty.
//
// The failure is an answer here for the same reason it is one in
// `showSearchResults`: the list crosses IPC to a store, and a store that will
// not open or a query that throws rejects instead of answering. The fetch only
// drew on resolve, so the pane kept the "Fetching..." line it was built with and
// a reader could not tell that from a fetch still running -- every time the
// buffer was opened, not only after a search.
export
function showSessions
(view, answer, seq) {
  let rows, w

  w = view.eleOrReserved?.querySelector('.code-sessions-w')
  if (w == null)
    return
  if (seq && (seq < currentDrawSeq(view.buf)))
    return
  w.innerHTML = ''
  if (answer?.error) {
    append(w, div('Could not read sessions: ' + answer.error))
    return
  }
  rows = groupByParent(answer.data || [])
  updateCount(view, rows.length)
  append(w,
         rows.map(r => {
                    let s

                    s = r.session
                    return sessionRow([ divCl('code-sessions-del', '✗',
                                              { 'data-run': 'delete session',
                                                'data-session-id': s.id,
                                                'data-session-dir': view.buf.dir }),
                                        divCl('code-sessions-id', shortID(s.id)),
                                        sessionAge(s.time?.updated ?? s.time?.created),
                                        sessionTitle(s.parentID, s.agent, (s.title || ('New session - ' + new Date(s.time?.created || Date.now()).toISOString())).split('\n')[0], r.depth),
                                        sessionFirst(s.first) ],
                                      openAttrs(s, view.buf.dir, s.time?.created))
                  }))
  if (answer.dropped)
    append(w, moreRow(rows.length, view.buf.vars('Code Sessions').showSubagents ? 'sessions' : 'root sessions'))
  // A fresh list starts on its first row, so one is always selected.
  selectRow(view, 0, 1)
}

// Fetch the list and draw it. This is the whole path from opening the buffer to
// a drawn pane, so it sets the placeholder and ends in a draw whichever way it
// goes: a store that will not answer is an answer the pane has to show, not
// silence it sits on.
//
// The list is a store read in main (`js/main-code-search.mjs`), the same SQLite
// file the search reads, not a server request. It used to go through
// `Comm.ensureClient` + `session.list`, which meant merely opening Code Sessions
// started a code server -- a docker run, its health check and sometimes an image
// rebuild -- for rows that sit on disk. The rows carry their first prompt in the
// same answer, so a row never appears without its column and then grows it.
export
function fetchSessionList
(view, showSubagents) {
  let seq, w

  w = view.eleOrReserved?.querySelector('.code-sessions-w')
  if (w == null)
    return
  seq = nextDrawSeq(view.buf)
  w.innerHTML = 'Fetching...'
  return Tron.acmd('code.listSessions', [ Util.apiDir(view.buf), showSubagents ? 1 : 0 ])
    .then(answer => showSessions(view, answer, seq),
          err => showSessions(view, { error: err?.message || String(err) }, seq))
}

export
function init
(events, ctx) {
  let mo, searchHist

  function viewInit
  (view, spec, cb) { // (view)
    let w, showSubagents, subEl, h

    w = view.eleOrReserved.querySelector('.code-sessions-w')
    if (w == null) {
      if (cb)
        cb(view)
      return
    }

    h = view.eleOrReserved.querySelector('.code-sessions-h')
    if (h && h.querySelector('.code-sessions-search') == null) {
      h.appendChild(divCl('code-sessions-search', '🔍',
                          { 'data-run': 'search sessions',
                            'data-hover': 'Search sessions' }))
      h.appendChild(divCl('code-sessions-subagents', '⊞',
                          { 'data-run': 'toggle subagents',
                            'data-hover': 'Show/hide subagent sessions' }))
    }

    view.buf.vars('Code Sessions').searchActive = 0

    {
      let searchEl

      searchEl = view.eleOrReserved.querySelector('.code-sessions-search')
      if (searchEl)
        searchEl.innerText = '🔍'
    }

    showSubagents = view.buf.vars('Code Sessions').showSubagents ? 1 : 0
    subEl = view.eleOrReserved.querySelector('.code-sessions-subagents')
    if (subEl)
      subEl.innerText = showSubagents ? '⊟' : '⊞'

    fetchSessionList(view, showSubagents)

    if (cb)
      cb(view)
  }

  function toggleSubagents
  () {
    let buf, showSubagents

    buf = View.current().buf
    showSubagents = buf.vars('Code Sessions').showSubagents ? 1 : 0
    buf.vars('Code Sessions').showSubagents = showSubagents ? 0 : 1
    viewInit(View.current())
  }

  function quitSearchOrBury
  () {
    let buf

    buf = View.current().buf
    if (buf.vars('Code Sessions').searchActive)
      viewInit(View.current())
    else
      Cmd.run('bury', buf)
  }

  function searchSessions
  () {
    let buf, view

    view = View.current()
    buf = view.buf
    if (buf.vars('Code Sessions').searchActive) {
      viewInit(view)
      return
    }
    ask({ text: 'Search sessions:',
          hist: searchHist,
          // One string and nothing to show under the line, so the prompt
          // nests in the pane and leaves the session list in place: the list
          // is what the search is about, and a float replaced it with the
          // question while you typed.
          nest: 1 },
        phrase => {
          if (phrase == null || phrase.length == 0)
            return
          searchHist.add(phrase)
          showSearchResults(buf, phrase)
        })
  }

  function openCodeSession
  (u, we) {
    let target

    target = we?.e?.target
    if (target == null)
      return
    openSession(target)
  }

  // Open the session a row names. A click lands on one of the row's cells and
  // the facts are on the row (`data-session-*`, see `openAttrs`), so climb to
  // the element that carries them. Enter on the selected row hands this the id
  // cell, which is a cell like any other.
  function openSession
  (el) {
    let sessionID, sessionDir, sessionWorkspace, sessionAgent, ts, pane, name, existing

    function open
    (mounts) {
      let buf, provider, model, variant, agent

      function onMessages
      (c, res) {
        function afterHistory
        () {
          Ui.appendSkipped(buf, res.dropped)
          Ev.startSub(buf, events)
          buf.vars('code').busy = 0
          if (ctx?.contextLimit)
            ctx.contextLimit(buf, provider, model)
          globalThis.requestAnimationFrame(() => Ui.updateStatus(buf, 'OK', '', Util.calculateTokenPercentage(buf), ''))
        }

        function afterChildren
        (fetched) {
          renderHistory(buf, res.data, fetched.children, afterHistory, fetched.infos)
        }

        fetchSubagentMessages(c, res.data, { sessionID, dir: sessionDir }).then(afterChildren)
      }

      provider = Util.getProvider()
      model = Util.getModel()
      variant = Util.getVariant()
      // The agent the session was started with (a subagent's own agent, for a
      // child session), so the header and further prompts match the session.
      agent = sessionAgent || Opt.get('code.agent')

      buf = Buf.add(name, 'code', Ui.divW(sessionDir, agent), sessionDir)
      buf.opts.set('code.agent', agent)
      buf.vars('code').provider = provider
      buf.vars('code').model = model
      buf.vars('code').variant = variant
      buf.vars('code').sessionID = sessionID
      // Reuse this session's worktree root, so its checkouts survive restarts.
      buf.vars('code').workspaceID = sessionWorkspace
      buf.vars('code').mounts = mounts
      if (ts)
        buf.vars('code').sessionStart = ts
      buf.vars('code').thinkingHidden = 1
      buf.opts.set('core.lint.enabled', 1)
      // A stored session has already sent its first prompt, and `applyNav`
      // reads this flag while the view is built: setting it in setBuf's
      // callback was too late, so the mode hid the message nav on the way in
      // and nothing on this path re-applied it. code.mjs's own `code` command
      // sets the flag and then calls `updateNav` for the same reason.
      buf.vars('code').firstPromptSent = 1

      Comm.ensureClient(buf).then(c => {
                                    pane.setBuf(buf,
                                                {},
                                                () => {
                                                  function onFetched
                                                  (res) {
                                                    onMessages(c, res)
                                                  }

                                                  buf.vars('code').busy = 1
                                                  Ui.updateStatus(buf, '🔃 Loading session...', '', '', '')
                                                  // A failed load must end the wait and
                                                  // say so: an unhandled rejection left
                                                  // the buffer on "Loading session..."
                                                  // forever, with no way to retry.
                                                  fetchMessages(c, sessionID)
                                                    .then(onFetched)
                                                    .catch(err => {
                                                             buf.vars('code').busy = 0
                                                             Ui.updateStatus(buf, '☠ Load failed', '', '', '')
                                                             Mess.yell('Could not load the session: ' + err.message)
                                                           })

                                                  Prompt.nestBuf(buf)
                                                  buf.views.forEach(view => {
                                                                      if (view.eleOrReserved) {
                                                                        let w

                                                                        w = view.eleOrReserved.querySelector('.code-w')
                                                                        if (w) {
                                                                          let h

                                                                          Css.add(w, 'code-thinking-hidden')
                                                                          h = view.eleOrReserved.querySelector('.code-h')
                                                                          if (h) {
                                                                            let img

                                                                            img = h.querySelector('.code-thought img')
                                                                            if (img)
                                                                              img.src = Icon.path('thinking.zen')
                                                                          }
                                                                        }
                                                                      }
                                                                    })
                                                })
                                  }).catch(err => {
                                             buf.vars('code').busy = 0
                                             Ui.updateStatus(buf, '☠ Error', '', '', '')
                                             Mess.yell('Failed: ' + err.message)
                                           })
    }

    function showMounts
    (candidates) {
      let state

      // One grid per view: the pane can show a buf in several tab frames, and
      // they all have to answer the same `state`, so a click in any of them
      // redraws the rest.
      function draw
      () {
        Pane.current().buf.views.forEach(view => {
                                           let mountsEl

                                           mountsEl = view.ele?.querySelector('.code-prompt-mounts')
                                           if (mountsEl)
                                             Ui.renderMounts(mountsEl, state, draw)
                                         })
      }

      state = { candidates,
                mounts: Util.mountPaths(candidates),
                locked: 0 }

      // The dialog names the session and asks about its mounts, so the grid is
      // what the question is about and belongs with it in the pane. A float
      // replaced the session list you clicked from, which is the one thing you
      // need to see while choosing where that session mounts.
      Prompt.yn('Open session in ' + sessionDir + '?',
                { nest: 1, under: () => divCl('code-prompt-mounts') },
                yes => {
                  if (yes)
                    open(state.mounts)
                })
      // `yn` built the rows synchronously, so the containers are in the view now.
      draw()
    }

    function chooseMounts
    () {
      Tron.acmd('code.mounts', [ sessionDir, Opt.get('code.mounts.extra') ]).then(candidates => {
                                                                                    if ((Array.isArray(candidates) == 0) || (candidates.length == 0)) {
                                                                                      open(null)
                                                                                      return
                                                                                    }
                                                                                    showMounts(candidates)
                                                                                  }).catch(() => {
                                                                                             open(null)
                                                                                           })
    }

    // A click lands on one of the row's cells and the facts are on the row
    // (`data-session-*`, see `openAttrs`), so climb to the element that carries
    // them. Enter on the selected row hands this the id cell, a cell like any
    // other.
    el = el?.closest?.('[data-session-id]') || el

    sessionID = el.dataset.sessionId
    sessionDir = el.dataset.sessionDir
    sessionWorkspace = el.dataset.sessionWorkspace
    sessionAgent = el.dataset.sessionAgent
    ts = el.dataset.sessionTime
    if (ts)
      ts = Number(ts)

    pane = Pane.current()
    name = 'CO ' + (sessionDir || '').replace(/\/?$/, '/')
    // Find the buffer by the session it holds, not by the directory's display
    // name: two sessions in one directory share that name, and js/buf.mjs
    // uniquifies a repeated name ('CO /d/' then 'CO /d/<1>'), so a name lookup
    // answered the first session opened for the directory. Every later session
    // in it then re-focused that first buffer, showing the wrong transcript and
    // never opening its own.
    if (sessionID)
      existing = Buf.find(b => (b.mode.key == 'code') && (b.vars('code').sessionID == sessionID))
    if (existing)
      pane.setBuf(existing)
    else if (sessionDir)
      chooseMounts()
    else
      open(null)
  }

  // `n`/`p` step the selected row. At either end the selection stays on the
  // last row rather than wrapping, so a held key cannot run off the list.
  function moveSelection
  (delta) {
    let i, view

    view = View.current()
    i = view.buf.vars('Code Sessions').sel
    if ((i == null) || (i < 0))
      i = 0
    else
      i += delta
    selectRow(view, i)
  }

  // How many rows a page covers: what the list shows at once, less one so the
  // row the page ended on is still on screen after it. A view that has not been
  // laid out (a closed pane, a test) pages by one row rather than by none.
  function rowsPerPage
  (view) {
    let h, rows, rh, w

    w = view.eleOrReserved?.querySelector('.code-sessions-w')
    rows = w ? listRows(w) : []
    h = w?.clientHeight || 0
    rh = rows[0]?.firstElementChild?.getBoundingClientRect().height || 0
    if ((h <= 0) || (rh <= 0))
      return 1
    return Math.max(1, Math.floor(h / rh) - 1)
  }

  // PageUp/PageDown (and Backspace/space) step the selection by a page, so the
  // row keys reach a session far down a long list.
  function movePage
  (delta) {
    let i, view

    view = View.current()
    i = view.buf.vars('Code Sessions').sel
    if ((i == null) || (i < 0))
      i = 0
    else
      i += delta * rowsPerPage(view)
    selectRow(view, i)
  }

  // Home/End: the first or last row of the list.
  function moveTo
  (last) {
    let rows, view, w

    view = View.current()
    w = view.eleOrReserved?.querySelector('.code-sessions-w')
    rows = w ? listRows(w) : []
    selectRow(view, last ? rows.length - 1 : 0)
  }

  // C-l: put the selected row in the middle of the list, the same recenter the
  // other buffers give the point.
  function recenterSelected
  () {
    let cell

    cell = selectedRow(View.current())?.firstElementChild
    if (cell)
      cell.scrollIntoView?.({ block: 'center', inline: 'nearest' })
  }

  // Enter on the list opens the row the keyboard is on, through the same path a
  // click on any of the row's cells takes.
  function openSelected
  () {
    let cell, row

    row = selectedRow(View.current())
    cell = row?.querySelector('.code-sessions-id')
    if (cell)
      openSession(cell)
  }

  function deleteSession
  (u, we) {
    let buf, target, sessionID

    target = we?.e?.target
    if (target == null)
      return
    sessionID = target.dataset.sessionId
    if (sessionID == null)
      return

    // The list the ✗ was clicked on. It has to be read here, not from
    // `View.current()` inside the callback: nesting the confirm leaves the list
    // as the pane's buffer, but that is a fact about this prompt's shape and the
    // rows to remove are the ones this click came from either way. The float
    // form made `View.current().buf` the prompt's own buffer, so the callback
    // searched `Prompt2` for the row and removed nothing.
    buf = Pane.current().buf

    // A yes/no question with nothing under the line belongs in the pane
    // (`test/prompt-nest.mjs`): its float replaced the session list with
    // `Prompt2`, so the row being deleted disappeared behind the question.
    Prompt.yn('Delete session ' + sessionID.replace(/^sess_/, '') + '?',
              { icon: 'trash', nest: 1 },
              yes => {
                if (yes)
                  Comm.ensureClient(buf)
                    .then(c => c.session.remove({ sessionID }))
                    .then(() => {
                            let sel

                            // One row stays selected: the deleted row's own
                            // place, or the row above it when it was the last.
                            sel = buf.vars('Code Sessions').sel
                            buf.views.forEach(view => {
                                                let el, idx, row, w

                                                w = view.eleOrReserved?.querySelector('.code-sessions-w')
                                                el = w?.querySelector('[data-session-id="' + sessionID + '"]')
                                                row = rowOf(el)
                                                // `rowOf` answers 0 for a view that does not
                                                // list the row, so that is the sentinel to
                                                // test. A null check never fired, and the
                                                // next line removed() 0: the throw left every
                                                // later view, including the one the ✗ was
                                                // clicked in, still listing a deleted session.
                                                if (row == 0)
                                                  return
                                                idx = listRows(w).indexOf(row)
                                                row.remove()
                                                updateCount(view, w.querySelectorAll('.code-sessions-id').length)
                                                if ((idx >= 0) && (idx < sel))
                                                  sel -= 1
                                                selectRow(view, sel, 1)
                                              })
                          })
                    // A remove that fails leaves the row listed, so saying so is
                    // the only way the answer is distinguishable from a refusal:
                    // with no handler the confirm looked accepted, nothing was
                    // removed, and the reason reached the window as an unhandled
                    // rejection (test/hist.mjs pins the same shape for a save).
                    .catch(err => Mess.yell('Delete session: ' + (err?.message || err)))
              })
  }

  searchHist = Hist.ensure('code.sessions.search')

  mo = Mode.add('Code Sessions', { viewInit })

  Cmd.add('refresh', () => viewInit(View.current()), mo)

  Cmd.add('code sessions', () => {
                             let p, name, buf

                             p = Pane.current()
                             name = 'Code Sessions: ' + p.dir
                             buf = Buf.find(b => b.name == name)
                             if (buf)
                               p.setBuf(buf, {}, view => viewInit(view))
                             else {
                               buf = Buf.add(name, 'Code Sessions',
                                             divCl('code-sessions-ww',
                                                   [ divCl('code-sessions-h',
                                                           Ed.divMl(p.dir, 'Code Sessions',
                                                                    { icon: 'list' })),
                                                     divCl('code-sessions-w bred-surface', '') ]),
                                             p.dir)
                               buf.icon = 'list'
                               p.setBuf(buf)
                             }
                           })

  Cmd.add('open code session', openCodeSession, mo)

  Cmd.add('delete session', deleteSession, mo)

  Cmd.add('toggle subagents', toggleSubagents, mo)

  Cmd.add('search sessions', searchSessions, mo)

  Cmd.add('quit search or bury', quitSearchOrBury, mo)

  Cmd.add('next session', () => moveSelection(1), mo)

  Cmd.add('previous session', () => moveSelection(-1), mo)

  Cmd.add('open selected session', () => openSelected(), mo)

  // The movement names every div buffer binds its paging and start/end keys to
  // (`js/bred.mjs`'s `initDivMode`, `js/view-mode.mjs`), overridden here the way
  // Dir overrides them: those keys move the row selection, because the text
  // point is not what this list is read with.
  Cmd.add('scroll up', () => movePage(-1), mo)

  Cmd.add('scroll down', () => movePage(1), mo)

  Cmd.add('buffer start', () => moveTo(0), mo)

  Cmd.add('buffer end', () => moveTo(1), mo)

  // C-n/C-p are bound globally to these two, so the command names are what makes
  // them work here; they step the same selection `n`/`p` do.
  Cmd.add('next line', () => moveSelection(1), mo)

  Cmd.add('previous line', () => moveSelection(-1), mo)

  // C-l is bound globally to `recenter`, which here is the selected row.
  Cmd.add('recenter', () => recenterSelected(), mo)

  Em.on('g', 'refresh', mo)
  Em.on('q', 'quit search or bury', mo)
  Em.on('s', 'search sessions', mo)
  // `n`/`p` step the selected row, and Enter opens it, so the list is usable
  // without the mouse: one row is always selected and the keys move that
  // selection rather than a text point the redraw would leave behind.
  Em.on('n', 'next session', mo)
  Em.on('p', 'previous session', mo)
  Em.on('Enter', 'open selected session', mo)
  Em.on('Backspace', 'scroll up', mo)
  Em.on(' ', 'scroll down', mo)
  Em.on('ArrowUp', 'previous session', mo)
  Em.on('ArrowDown', 'next session', mo)
  // `forward`/`backward`, which js/bred.mjs's `initDivMode` registers for every
  // div buffer, not `forward character`/`backward character`: those two are
  // ext/hex's, on Hex's own mode, and no Code Sessions buffer can reach them, so
  // the arrows were dead keys that only warned. Same defect View mode fixed.
  Em.on('ArrowRight', 'forward', mo)
  Em.on('ArrowLeft', 'backward', mo)
  Em.on('PageUp', 'scroll up', mo)
  Em.on('PageDown', 'scroll down', mo)
  Em.on('Home', 'buffer start', mo)
  Em.on('End', 'buffer end', mo)
}
