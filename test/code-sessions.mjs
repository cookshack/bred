import { equal } from 'node:assert/strict'
import * as Area from '../js/Area.mjs'
import * as Bred from '../js/bred.mjs'
import * as Buf from '../js/Buf.mjs'
import * as Cmd from '../js/cmd.mjs'
import * as Code from '../ext/code/code.mjs'
import * as Css from '../js/css.mjs'
import * as Em from '../js/Em.mjs'
import * as Mess from '../js/mess.mjs'
import * as Mode from '../js/mode.mjs'
import * as Pane from '../js/Pane.mjs'
import * as Sessions from '../ext/code/sessions.mjs'
import * as Ui from '../ext/code/ui.mjs'
import * as Win from '../js/win.mjs'
import { setupDom } from './dom-help.mjs'
import { injectClient, setBuf, setupPanes, wait, waitFor } from './pane-helpers.mjs'

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name,
                      // Await the case: these are async, and a harness that did
                      // not would call the test passing before its assertions ran.
                      cb: async () => {
                        let dom, prev

                        prev = globalThis.document
                        dom = setupDom()
                        try {
                          await cb()
                        }
                        finally {
                          globalThis.document = prev
                          dom?.happyDOM?.cancelAsync()
                        }
                      } })
}

function session
(id, parentID, agent) {
  return { id,
           parentID,
           agent,
           title: id,
           time: { created: 1 } }
}

function ids
(rows) {
  return rows.map(r => r.session.id)
}

tests = {}

test('sessionTitle', 'root session is unmarked',
     () => {
       let el

       el = Sessions.sessionTitle(undefined, 'build', 'A title')
       equal(el.className, 'code-sessions-title')
       equal(el.querySelector('.code-sessions-agent'), null)
       equal(el.textContent, 'A title')
     })

test('sessionTitle', 'child session is marked with its agent',
     () => {
       let el

       el = Sessions.sessionTitle('ses_parent', 'explore', 'Find things', 1)
       equal(el.className, 'code-sessions-title code-sessions-child')
       equal(el.querySelector('.code-sessions-agent').textContent, '@explore')
       equal(el.textContent.endsWith('Find things'), true)
     })

test('sessionTitle', 'child session without an agent falls back to subagent',
     () => {
       let el

       el = Sessions.sessionTitle('ses_parent', undefined, 'Find things', 1)
       equal(el.querySelector('.code-sessions-agent').textContent, '@subagent')
     })

test('sessionTitle', 'nested child indents further',
     () => {
       let el

       el = Sessions.sessionTitle('ses_parent', 'general', 'Deeper', 2)
       equal(el.style.paddingLeft, '2rem')
     })

// The initial-prompt cell. The store keeps a prompt exactly as it was typed --
// newlines, indentation and all -- and the cell is one line, so the whitespace
// is collapsed for display. The hover is the same line cut short: the hover
// window is a nowrap popup sized to its text, so the whole prompt would open it
// meters wide.
test('sessionFirst', 'a prompt is one collapsed line with the full text as hover',
     () => {
       let el

       el = Sessions.sessionFirst('  first line\n\tsecond   line  ')
       equal(el.className, 'code-sessions-first')
       equal(el.textContent, 'first line second line')
       equal(el.getAttribute('data-hover'), 'First prompt: first line second line')
     })

test('sessionFirst', 'an absent prompt is an empty cell, not a hover',
     () => {
       let el

       el = Sessions.sessionFirst(undefined)
       equal(el.className, 'code-sessions-first')
       equal(el.textContent, '')
       equal(el.getAttribute('data-hover'), null)
     })

test('sessionFirst', 'a long prompt is cut before the hover window sizes to it',
     () => {
       let el, hover

       el = Sessions.sessionFirst('x'.repeat(400))
       hover = el.getAttribute('data-hover')
       equal(hover.startsWith('First prompt: ' + 'x'.repeat(140)), true)
       equal(hover.endsWith('…'), true, 'the cut is marked')
       equal(hover.length < 200, true, 'the hover stays a readable popup')
     })

// The list is scanned by the first eight characters of the id, the way it was
// read on screen. The full id still names the session in `data-session-id`,
// which is what opening and deleting use.
test('shortID', 'strips the prefix and keeps eight characters',
     () => {
       equal(Sessions.shortID('ses_dc462d12fffeql04G7PAJTstqe'), 'dc462d12')
     })

test('shortID', 'a missing id is an empty cell',
     () => {
       equal(Sessions.shortID(undefined), '')
     })

test('groupByParent', 'keeps roots in server order',
     () => {
       let rows

       rows = Sessions.groupByParent([ session('r1'), session('r2') ])
       equal(ids(rows).join(), 'r1,r2')
       equal(rows[0].depth, 0)
     })

test('groupByParent', 'places a child under its parent',
     () => {
       let rows

       // the server can return the child before the parent
       rows = Sessions.groupByParent([ session('c1', 'r1', 'explore'), session('r2'), session('r1') ])
       equal(ids(rows).join(), 'r2,r1,c1')
       equal(rows[2].depth, 1)
     })

test('groupByParent', 'nests grandchildren under their parent',
     () => {
       let rows

       rows = Sessions.groupByParent([ session('g1', 'c1', 'general'), session('c1', 'r1', 'explore'), session('r1') ])
       equal(ids(rows).join(), 'r1,c1,g1')
       equal(rows.map(r => r.depth).join(), '0,1,2')
     })

test('groupByParent', 'keeps a child whose parent is missing',
     () => {
       let rows

       rows = Sessions.groupByParent([ session('c1', 'gone', 'explore') ])
       equal(ids(rows).join(), 'c1')
       equal(rows[0].depth, 0)
     })

test('groupByParent', 'does not repeat a session in a cycle',
     () => {
       let rows

       rows = Sessions.groupByParent([ session('a', 'b'), session('b', 'a') ])
       equal(rows.length, 2)
       equal(new Set(ids(rows)).size, 2)
     })

// A stub client that hands out `total` messages, `limit` at a time, honouring
// the order the real one does: newest first for `desc`, walkable by cursor.
function fakeClient
(total) {
  let calls, seen

  calls = 0
  seen = []
  return { calls: () => calls,
           seen: () => seen,
           c: { message: { list: async params => {
                                             let data, end, start

                                             calls++
                                             seen.push({ ...params })
                                             // The server's rule, so a regression
                                             // fails here the way it did in the app.
                                             if (params.cursor && ('order' in params))
                                               throw new Error('Cursor cannot be combined with order')
                                             // `desc`: index 0 is the newest, so the
                                             // cursor is how many are already taken.
                                             start = params.cursor ? Number(params.cursor) : 0
                                             end = Math.min(start + (params.limit || 50), total)
                                             data = []
                                             for (let i = start; i < end; i++)
                                               data.push({ id: 'm' + (total - 1 - i),
                                                           type: 'user',
                                                           text: 't' + (total - 1 - i) })
                                             return { data,
                                                      cursor: end < total ? { next: String(end) } : null }
                                           } } } }
}

// A long session was slow to open because every message became markup. The
// newest are kept, oldest first, and only the pages that are shown are read.
test('fetchMessages', 'keeps only the newest messages, oldest first',
     async () => {
       let fake, out

       fake = fakeClient(5000)
       out = await Sessions.fetchMessages(fake.c, 's1')
       equal(out.data.length, Sessions.maxMessages(), 'capped')
       equal(out.data.at(-1).id, 'm4999', 'the newest is last')
       equal(out.data[0].id, 'm' + (5000 - Sessions.maxMessages()), 'it is the tail of the transcript')
     })

test('fetchMessages', 'reads only the pages it will show',
     async () => {
       let fake, out

       fake = fakeClient(5000)
       out = await Sessions.fetchMessages(fake.c, 's1')
       // 800 messages at 200 a page is 4 calls, not the 25 a full walk costs.
       equal(fake.calls(), 4, 'stopped once it had enough')
       equal(out.dropped, 1, 'and knows that more history exists')
     })

test('fetchMessages', 'a short session is all read and nothing dropped',
     async () => {
       let fake, out

       fake = fakeClient(12)
       out = await Sessions.fetchMessages(fake.c, 's1')
       equal(out.data.length, 12, 'nothing is dropped')
       equal(out.dropped, 0)
       equal(out.data[0].id, 'm0', 'still oldest first')
     })

test('fetchMessages', 'an exact fit drops nothing',
     async () => {
       let fake, out

       fake = fakeClient(800)
       out = await Sessions.fetchMessages(fake.c, 's1')
       equal(out.data.length, 800)
       equal(out.dropped, 0, 'the cursor ran out exactly at the cap')
     })

test('fetchMessages', 'an empty session is fine',
     async () => {
       let fake, out

       fake = fakeClient(0)
       out = await Sessions.fetchMessages(fake.c, 's1')
       equal(out.data.length, 0)
       equal(out.dropped, 0)
     })

// The server rejects a cursor together with an order ("Cursor cannot be combined
// with order"): the order is encoded in the cursor, so only the first page may
// ask for one. Sending it on every page made a long session hang at
// "Loading session...".
test('fetchMessages', 'never sends an order with a cursor',
     async () => {
       let calls, fake

       fake = fakeClient(5000)
       await Sessions.fetchMessages(fake.c, 's1')
       calls = fake.seen()
       equal(calls.length > 1, true, 'it paged more than once')
       equal(calls[0].order, 'desc', 'the first page asks for the newest first')
       equal(calls[0].cursor, undefined, 'and has no cursor')
       equal(calls.slice(1).filter(c => 'order' in c).length, 0,
             'no later page sends an order')
       equal(calls.slice(1).every(c => c.cursor.length > 0), true,
             'each later page walks the cursor')
     })

test('moreRow', 'names what was cut',
     () => {
       let el

       el = Sessions.moreRow(1000, 'root sessions')
       equal(el.className, 'code-sessions-more')
       equal(el.textContent, '… newest 1000 root sessions shown')
     })

// The list is keyboard-usable: a row is always selected, and a fresh list starts
// on its first one. The fill is on the row's cells, because the row element is
// `display: contents` and has no box to paint.
test('showSessions', 'a drawn list selects its first row',
     () => {
       let l, rows

       l = listView()
       Sessions.showSessions(l.view, { data: [ session('ses_a'), session('ses_b', 'ses_a', 'explore') ], dropped: 0 })
       rows = [ ...l.w.querySelectorAll('.code-sessions-row') ]
       equal(rows.length, 2)
       equal(rows[0].querySelectorAll('.code-sessions-current').length, 5,
             'the first row\'s cells are not filled')
       equal(rows[1].querySelectorAll('.code-sessions-current').length, 0,
             'the second row is selected instead of the first')
       equal([ ...l.w.querySelectorAll('.code-sessions-row') ]
         .filter(r => r.querySelector('.code-sessions-current')).length, 1,
             'more than one row carries the selection')
     })

// The pane the list draws into, with its file label. Seeded with a row from an
// earlier list, so a test can see the fetch replace what was there. `showSessions`
// is the resolve half and the reject half in one place, so a test can hand it
// what a failed read answers.
function listView
() {
  let label, w

  w = globalThis.document.createElement('div')
  w.className = 'code-sessions-w'
  w.innerHTML = 'an older list'
  label = globalThis.document.createElement('div')
  label.className = 'edMl-file'
  return { w,
           label,
           view: { eleOrReserved: { querySelector: sel => {
                                                        if (sel == '.code-sessions-w')
                                                          return w
                                                        if (sel == '.edMl-file')
                                                          return label
                                                        return null
                                                      } },
                   buf: { dir: '/tmp', vars: () => ({ showSubagents: 0 }) } } }
}

// A session row as `code.listSessions` answers it: the server's `session.list`
// shape, with the first prompt the store attaches to it.
function listRow
(s) {
  return { id: s.id,
           title: s.title,
           directory: '/tmp',
           parentID: s.parentID,
           agent: s.agent,
           metadata: s.metadata,
           first: s.first,
           time: s.time || { created: 1 } }
}

// `fetchSessionList` asks main for the list through the tron bridge. `answer` is
// what that call resolves to (a rejected promise makes the call fail too); the
// bridge is restored after, because a list of one chat's sessions must not leak
// into the next test.
function listBridge
(answer) {
  let prev

  prev = globalThis.tron
  globalThis.tron = { ...prev,
                      acmd: name => Promise.resolve(name == 'code.listSessions' ? answer : {}) }
  return () => (globalThis.tron = prev)
}

// A `listView()` a search can draw into: `showSearchResults` finds the pane's
// view through the buffer, so the fixture has to answer `anyView`.
function searchView
() {
  let l, view

  l = listView()
  view = l.view
  view.buf.anyView = () => view
  return l
}

// The index of the row the keyboard is on, or -1 when none is marked.
function currentRow
(buf) {
  return [ ...buf.anyView(1).eleOrReserved.querySelectorAll('.code-sessions-row') ]
    .findIndex(r => r.querySelector('.code-sessions-current'))
}

// A real Code Sessions pane holding `sessions`, drawn through the real fetch:
// the movement and Enter commands act on `View.current()`, so a stand-in view
// would not exercise them.
async function drawnList
(sessions) {
  let answer, buf

  if (Mode.get('Code Sessions')?.cmds?.[ 'Open Code Session' ] == null)
    Sessions.init([], {})
  setupPanes()
  answer = { data: sessions.map(listRow), dropped: 0 }
  listBridge(answer)
  Cmd.run('code sessions')
  await waitFor(() => (Pane.current()?.buf?.mode?.key == 'code sessions'), 2000)
  buf = Pane.current().buf
  await waitFor(() => (buf.anyView(1)?.eleOrReserved?.querySelectorAll('.code-sessions-row').length == sessions.length), 3000)
  return buf
}

// The server spawn the open path expects, pointed at a port nothing listens on:
// the load fails and says so, which is past the buffer this test reads.
function spawnBridge
() {
  globalThis.tron.acmd = async name => (name == 'code.mounts') ? [] : { data: {} }
  globalThis.tron.cmd = async () => 'code-spawn-ch'
  globalThis.tron.receive = (ch, cb) => {
                              if (ch == 'code-spawn-ch')
                                cb({ err: 0, url: 'http://127.0.0.1:9' })
                              else
                                cb({ err: 0 })
                            }
}

// A store that cannot be read is an answer, not a silence: the list sits on
// "Fetching..." when the fetch only draws on resolve, and a reader cannot tell
// that from a fetch still running.
test('fetchSessionList', 'a store that rejects says so instead of staying on Fetching',
     async () => {
       let l, restore

       l = listView()
       restore = listBridge(Promise.reject(new Error('file is not a database')))
       try {
         await Sessions.fetchSessionList(l.view, 0)
       }
       finally {
         restore()
       }
       equal(l.w.textContent.includes('Fetching'), false)
       equal(l.w.textContent, 'Could not read sessions: file is not a database')
     })

test('fetchSessionList', 'a store that answers draws its rows and clears Fetching',
     async () => {
       let l, restore

       l = listView()
       restore = listBridge({ data: [ listRow(session('ses_a')) ], dropped: 0 })
       try {
         await Sessions.fetchSessionList(l.view, 0)
       }
       finally {
         restore()
       }
       equal(l.w.textContent.includes('Fetching'), false)
       equal(l.w.querySelectorAll('.code-sessions-id').length, 1)
     })

// The first prompt is in the same answer as the row, so the column is drawn in
// the same pass and never appears later.
test('fetchSessionList', 'the first prompts are drawn with the rows',
     async () => {
       let a, l, restore

       l = listView()
       a = session('ses_a')
       a.first = 'the original ask'
       restore = listBridge({ data: [ listRow(a) ], dropped: 0 })
       try {
         await Sessions.fetchSessionList(l.view, 0)
       }
       finally {
         restore()
       }
       equal(l.w.querySelectorAll('.code-sessions-id').length, 1, 'the list drew')
       equal(l.w.querySelector('.code-sessions-first').textContent, 'the original ask')
     })

// The message log is what the user reads when something goes wrong, so a list
// that answers must add nothing to it. `d()` is not silent: it pushes a 'debug'
// message js/about.mjs draws like any other, and fetchSessionList logged the
// whole answer on its success path -- so opening Code Sessions, toggling
// subagents, searching or deleting a session wrote every session row into
// Messages. The calls stay for hand debugging; only the live one is the debris.
//
// The pin asserts the list really drew, so a fetch that wrote nothing because it
// did nothing cannot pass.

// The debug messages ext/code/sessions.mjs added since `before`, as text, so a
// failure names what was written rather than only its count.
function sessionsDebris
(before) {
  return Mess.messages()
    .slice(before)
    .filter(m => m.type == 'debug' && String(m.file).endsWith('ext/code/sessions.mjs'))
    .map(m => m.text)
}

test('log', 'a session list that answers writes no sessions debug line',
     async () => {
       let before, debris, l, restore

       l = listView()
       before = Mess.messages().length
       restore = listBridge({ data: [ listRow(session('ses_a')),
                                      listRow(session('ses_b', 'ses_a', 'explore')) ],
                              dropped: 0 })
       try {
         await Sessions.fetchSessionList(l.view, 0)
       }
       finally {
         restore()
       }
       equal(l.w.querySelectorAll('.code-sessions-id').length, 2, 'the list did not draw')
       debris = sessionsDebris(before)
       equal(debris.length, 0, 'fetching the list wrote: ' + debris.join(' | '))
     })

test('showSessions', 'rows are drawn and the file label counts them',
     () => {
       let l

       l = listView()
       Sessions.showSessions(l.view, { data: [ session('ses_a'), session('ses_b', 'ses_a', 'explore') ],
                                       dropped: 0 })
       equal(l.w.textContent.includes('Fetching'), false)
       equal(l.w.querySelectorAll('.code-sessions-id').length, 2)
       equal(l.label.innerText, 'Code Sessions: 2')
     })

// The first prompt is a column on the row, beside the title. A row the store did
// not answer for draws the cell empty rather than shifting the row or borrowing
// another session's prompt.
test('showSessions', 'each row draws its own first prompt, or an empty cell',
     () => {
       let a, b, l, rows

       l = listView()
       a = session('ses_a')
       a.first = 'the original ask'
       b = session('ses_b', 'ses_a', 'explore')
       Sessions.showSessions(l.view, { data: [ a, b ], dropped: 0 })
       rows = [ ...l.w.querySelectorAll('.code-sessions-row') ]
       equal(rows[0].querySelector('.code-sessions-first').classList.contains('code-sessions-first'), true)
       equal(rows[0].querySelector('.code-sessions-first').textContent, 'the original ask')
       equal(rows[1].querySelector('.code-sessions-first').classList.contains('code-sessions-first'), true,
             'the child row has its own cell')
       equal(rows[1].querySelector('.code-sessions-first').textContent, '')
     })

test('showSessions', 'a cut list says how much was shown',
     () => {
       let l

       l = listView()
       Sessions.showSessions(l.view, { data: [ session('ses_a') ], dropped: 1 })
       equal(l.w.querySelector('.code-sessions-more').textContent, '… newest 1 root sessions shown')
     })

// The row reads delete, id, age, title, first prompt: the age is between the id
// and the title so the title starts at the same x on every row, and the first
// prompt follows the title.
test('showSessions', 'the id is short and the age sits between it and the title',
     () => {
       let cells, l, s

       l = listView()
       s = session('ses_dc462d12fffeql04G7PAJTstqe')
       s.time = { created: Date.now() - (5 * 60000), updated: Date.now() - (5 * 60000) }
       Sessions.showSessions(l.view, { data: [ s ], dropped: 0 })
       cells = [ ...l.w.querySelector('.code-sessions-row').children ]
       equal(cells[1].classList.contains('code-sessions-id'), true)
       equal(cells[1].textContent, 'dc462d12')
       // The click and the hover are the row's (`sessionRow`), and both handlers
       // climb from the element they land on: the nearest `[data-hover]` from the
       // id cell is the row for the click, while the age keeps its own below.
       equal(cells[1].closest('[data-hover]').getAttribute('data-hover'),
             'Open Code Session: ses_dc462d12fffeql04G7PAJTstqe',
             'the full id is Bred\'s hover text')
       equal(cells[1].getAttribute('title'), null, 'the browser title is not used')
       equal(cells[2].classList.contains('code-sessions-age'), true)
       equal(cells[2].textContent, '5m')
       equal(cells[2].getAttribute('title'), null, 'the browser title is not used')
       equal(cells[2].getAttribute('data-hover').startsWith('Last activity: '), true,
             'the absolute time is Bred\'s hover text')
       equal(cells[3].classList.contains('code-sessions-title'), true)
       equal(cells[4].classList.contains('code-sessions-first'), true)
     })

// The list is driven from the keyboard: `n`/`p` move the selected row, and at
// either end the selection stays on the last row rather than wrapping.
test('selection', 'n and p move the selected row and stop at the ends',
     async () => {
       let buf

       buf = await drawnList([ session('ses_a'), session('ses_b'), session('ses_c') ])
       equal(currentRow(buf), 0, 'the list did not start on its first row')

       Cmd.run('next session', buf)
       equal(currentRow(buf), 1, 'n did not move down one row')
       Cmd.run('next session', buf)
       equal(currentRow(buf), 2)
       Cmd.run('next session', buf)
       equal(currentRow(buf), 2, 'n ran past the last row')

       Cmd.run('previous session', buf)
       equal(currentRow(buf), 1, 'p did not move up one row')
       Cmd.run('previous session', buf)
       Cmd.run('previous session', buf)
       equal(currentRow(buf), 0, 'p ran past the first row')

       Cmd.run('next line', buf)
       equal(currentRow(buf), 1, 'C-n did not move down one row')
       Cmd.run('previous line', buf)
       equal(currentRow(buf), 0, 'C-p did not move up one row')
     })

// The selection has to be on screen: a move that leaves the row outside the list
// scrolls it into view, and C-l recenters it.
test('selection', 'moving the selection scrolls the row into view, and recenter centres it',
     async () => {
       let buf, calls, rows

       buf = await drawnList([ session('ses_a'), session('ses_b'), session('ses_c') ])
       calls = []
       rows = [ ...buf.anyView(1).eleOrReserved.querySelectorAll('.code-sessions-row') ]
       rows[1].firstElementChild.scrollIntoView = opts => calls.push(opts)

       Cmd.run('next session', buf)
       equal(calls.length, 1, 'moving the selection did not scroll the new row into view')
       equal(calls[0].block, 'nearest', 'the moved-to row is not brought into view')

       Cmd.run('recenter', buf)
       equal(calls.length, 2, 'recenter did not scroll the selected row')
       equal(calls.at(-1).block, 'center', 'recenter does not centre the selected row')
     })

// Paging and the ends work on the same selection: PageUp/PageDown move by a
// page of rows and Home/End jump to the first/last row, so a long list is
// reachable without stepping n/p through it.
test('selection', 'PageDown and PageUp move a page, and Home/End reach the ends',
     async () => {
       let buf, first, w

       buf = await drawnList([ session('ses_a'), session('ses_b'), session('ses_c'),
                               session('ses_d'), session('ses_e') ])
       w = buf.anyView(1).eleOrReserved.querySelector('.code-sessions-w')
       // Lay the list out as a pane would: a 60px list of 20px rows shows three
       // rows, so a page step is two rows (one row stays on screen).
       Object.defineProperty(w, 'clientHeight', { value: 60, configurable: 1 })
       first = w.querySelector('.code-sessions-row').firstElementChild
       first.getBoundingClientRect = () => ({ height: 20 })

       Cmd.run('scroll down', buf)
       equal(currentRow(buf), 2, 'PageDown did not move a page')
       Cmd.run('scroll down', buf)
       equal(currentRow(buf), 4, 'PageDown did not stop on the last row')
       Cmd.run('scroll up', buf)
       equal(currentRow(buf), 2, 'PageUp did not move a page up')

       Cmd.run('buffer end', buf)
       equal(currentRow(buf), 4, 'End did not select the last row')
       Cmd.run('buffer start', buf)
       equal(currentRow(buf), 0, 'Home did not select the first row')
     })

// Enter opens the row the keyboard is on, without a mouse: the same path a click
// on the row's id takes.
test('selection', 'Enter opens the row the list starts on',
     async () => {
       let buf, opened

       buf = await drawnList([ session('ses_enter_one'), session('ses_enter_two') ])
       spawnBridge()
       opened = () => Buf.find(b => (b.mode.key == 'code') && (b.vars('code').sessionID == 'ses_enter_one'))

       Cmd.run('open selected session', buf)
       await waitFor(opened, 3000)
       // Let the open path settle (the fake server's load fails and says so)
       // before the harness takes this test's document away.
       await wait(150)
       equal(opened() ? 1 : 0, 1, 'Enter did not open the selected session')
     })

test('selection', 'Enter opens the row n moved to',
     async () => {
       let buf, opened

       buf = await drawnList([ session('ses_enter_one'), session('ses_enter_two') ])
       spawnBridge()
       opened = () => Buf.find(b => (b.mode.key == 'code') && (b.vars('code').sessionID == 'ses_enter_two'))

       Cmd.run('next session', buf)
       equal(currentRow(buf), 1)
       Cmd.run('open selected session', buf)
       await waitFor(opened, 3000)
       await wait(150)
       equal(opened() ? 1 : 0, 1, 'Enter opened a row other than the selected one')
     })

// A row is one grid of sibling cells, and the click has to reach the row's
// command from any of them: `js/Em.mjs`'s `weRun` climbs from the clicked
// element with `closest('[data-run]')` and runs nothing when no ancestor has
// one. Only the ✗ and the id cell carried it, so a click on the title, the age
// or the first prompt did nothing -- and since `selectRow` follows only the
// keyboard, the selection stayed on the first row, so Enter afterwards opened
// the first session rather than the one that was clicked.
async function clickCell
(cell) {
  let restore

  restore = [ globalThis.document.elementFromPoint,
              globalThis.document.elementsFromPoint ]
  globalThis.document.elementFromPoint = () => cell
  globalThis.document.elementsFromPoint = () => [ cell ]
  try {
    Bred.handleMouse('click',
                     { button: 0, clientX: 0, clientY: 0, target: cell })
  }
  finally {
    globalThis.document.elementFromPoint = restore[0]
    globalThis.document.elementsFromPoint = restore[1]
  }
  await wait(150)
}

test('selection', 'a click on the title cell opens the row it lands on',
     async () => {
       let buf, opened, rows

       buf = await drawnList([ session('ses_click_one'), session('ses_click_two') ])
       spawnBridge()
       opened = () => Buf.find(b => (b.mode.key == 'code') && (b.vars('code').sessionID == 'ses_click_two'))
       rows = [ ...buf.anyView(1).eleOrReserved.querySelectorAll('.code-sessions-row') ]

       await clickCell(rows[1].querySelector('.code-sessions-title'))
       await waitFor(opened, 1500)
       await wait(150)
       equal(opened() ? 1 : 0, 1, 'a click on the title did not open the row it landed on')
     })

test('selection', 'a click on the age opens the row it lands on',
     async () => {
       let buf, opened, rows

       buf = await drawnList([ session('ses_click_one'), session('ses_click_two') ])
       spawnBridge()
       opened = () => Buf.find(b => (b.mode.key == 'code') && (b.vars('code').sessionID == 'ses_click_two'))
       rows = [ ...buf.anyView(1).eleOrReserved.querySelectorAll('.code-sessions-row') ]

       await clickCell(rows[1].querySelector('.code-sessions-age'))
       await waitFor(opened, 1500)
       await wait(150)
       equal(opened() ? 1 : 0, 1, 'a click on the age did not open the row it landed on')
     })

test('selection', 'a click on the first prompt opens the row it lands on',
     async () => {
       let buf, opened, rows, two

       two = session('ses_click_two')
       two.first = 'the second session\'s first prompt'
       buf = await drawnList([ session('ses_click_one'), two ])
       spawnBridge()
       opened = () => Buf.find(b => (b.mode.key == 'code') && (b.vars('code').sessionID == 'ses_click_two'))
       rows = [ ...buf.anyView(1).eleOrReserved.querySelectorAll('.code-sessions-row') ]

       await clickCell(rows[1].querySelector('.code-sessions-first'))
       await waitFor(opened, 1500)
       await wait(150)
       equal(opened() ? 1 : 0, 1, 'a click on the first prompt did not open the row it landed on')
     })

// The ✗ keeps its own command: the row's open command must not take over a
// click that is meant to delete. The nearest `data-run` wins, so a click on the
// ✗ deletes and does not open the row.
test('selection', 'the ✗ keeps its own command, so a click there does not open the row',
     async () => {
       let buf, opened, rows

       buf = await drawnList([ session('ses_del_one'), session('ses_del_two') ])
       opened = () => Buf.find(b => (b.mode.key == 'code') && (b.vars('code').sessionID == 'ses_del_two'))
       rows = [ ...buf.anyView(1).eleOrReserved.querySelectorAll('.code-sessions-row') ]

       equal(rows[1].querySelector('.code-sessions-del').dataset.run, 'delete session',
             'the ✗ lost its delete command')
       await clickCell(rows[1].querySelector('.code-sessions-del'))
       await wait(150)
       equal(opened() ? 1 : 0, 0, 'a click on the ✗ opened the row instead of deleting it')
     })

// A result list is the same surface as the session list, so it starts on its
// first hit and Enter opens that one.
test('search', 'a result list selects its first hit',
     async () => {
       let l, prev, rows

       prev = globalThis.tron
       globalThis.tron = { acmd: name => Promise.resolve(name == 'code.searchSessions'
                                                         ? { rows: [ { id: 'ses_hit_one', directory: '/tmp', title: 'one', time_created: 1, snippet_source: 'a needle here' },
                                                                     { id: 'ses_hit_two', directory: '/tmp', title: 'two', time_created: 2 } ],
                                                             dropped: 0 }
                                                         : {}) }
       try {
         l = searchView()
         Sessions.showSearchResults(l.view.buf, 'needle')
         await wait(100)
       }
       finally {
         globalThis.tron = prev
       }

       rows = [ ...l.w.querySelectorAll('.code-sessions-row') ]
       equal(rows.length, 2, 'the hits did not draw')
       equal(rows[0].querySelector('.code-sessions-current') ? 1 : 0, 1,
             'the first hit is not selected')
       equal(rows[1].querySelector('.code-sessions-current') ? 1 : 0, 0)
       equal(rows[0].querySelector('.code-sessions-snippet') ? 1 : 0, 1,
             'the hit with a snippet did not draw it inside its row')
     })

// A session is identified by its id, not by the directory it lives in. The list
// hands the click to `open code session` with the row's `data-session-id`, and a
// buffer for a session already open has to be found by that id: a lookup by the
// directory's display name ('CO /dir/') matches the first session opened for the
// directory and re-focuses it, so every later session in it opens the wrong
// transcript instead of its own.
test('openCodeSession', 'a second session in a directory gets its own buffer, not the first one',
     async () => {
       let buf, clicked, found, panes, second, we

       second = b => (b.mode.key == 'code') && (b.vars('code').sessionID == 'ses_second')
       if (Mode.get('Code Sessions')?.cmds?.[ 'Open Code Session' ] == null)
         Sessions.init([], {})
       panes = setupPanes()
       buf = Buf.add('CO /tmp/', 'code', Ui.divW('/tmp', 'build'), '/tmp')
       buf.vars('code').sessionID = 'ses_first'
       await setBuf(panes.pB, buf)

       clicked = globalThis.document.createElement('div')
       clicked.dataset.sessionId = 'ses_second'
       clicked.dataset.sessionDir = '/tmp'
       we = { mouse: 1,
              e: { target: clicked,
                   button: 0 } }

       Cmd.runMo('open code session', 'Code Sessions', 1, we)
       // chooseMounts asks main for candidates before it opens the buffer, so
       // the buffer is not there on the next line. Poll, then assert what was
       // found: a timeout is not a finding.
       await waitFor(() => Buf.find(second), 1000).catch(() => 0)

       found = Buf.find(second)
       equal(found == null, false, 'the clicked session has a buffer of its own')
       equal(found == buf, false, 'not the buffer holding the other session in the directory')
     })

// A buffer opened from the session list is a session that has already sent its
// first prompt: that is what `firstPromptSent` means, and it is why the header
// shows the message nav. `openCodeSession` sets it inside `pane.setBuf`'s
// whenReady callback, but `setBuf` builds the view first, so the mode's own
// `viewInit` (ext/code/code.mjs `applyNav`) reads it as undefined on the way in
// and hides the nav. Nothing re-applies it afterwards on this path -- code.mjs's
// own `code` command calls `updateNav` once it has set the flag -- so the arrows
// a reopened session needs to move through its transcript stay hidden.
test('openCodeSession', 'a reopened session keeps the message nav the mode hid on the way in',
     async () => {
       let buf, clicked, hidden, opt, w, we

       if (Mode.get('Code Sessions')?.cmds?.[ 'Open Code Session' ] == null)
         Sessions.init([], {})
       Code.init()
       setupPanes()
       // The reopen path spawns a server before it sets the buffer, so the fake
       // answers the spawn and hands back a URL no client connects to: the load
       // fails and says so, which is past the point this test reads.
       globalThis.tron.acmd = async () => ({})
       globalThis.tron.cmd = async () => 'code-spawn-ch'
       globalThis.tron.receive = (ch, cb) => {
                                   if (ch == 'code-spawn-ch')
                                     cb({ err: 0, url: 'http://127.0.0.1:9' })
                                   else
                                     cb({ err: 0 })
                                 }
       clicked = globalThis.document.createElement('div')
       clicked.dataset.sessionId = 'ses_reopen'
       clicked.dataset.sessionDir = '/tmp'
       we = { mouse: 1,
              e: { target: clicked,
                   button: 0 } }

       Cmd.runMo('open code session', 'Code Sessions', 1, we)
       await waitFor(() => Buf.find(b => (b.mode.key == 'code') && (b.vars('code').sessionID == 'ses_reopen')
                                        && b.views[0]?.ele), 3000)
       buf = Buf.find(b => b.vars('code').sessionID == 'ses_reopen')
       w = buf.views[0].ele.querySelector('.code-ww')
       // Read the drawn header before the cleanup below takes the options back.
       hidden = Css.has(w, 'code-nav-hidden')

       // `Code.init` declares its own `code.*` options on the shared opt, and
       // test/opt.mjs sorts that map by name and reads the first entry: left
       // behind, `code.key` heads it and that test fails in suite order only.
       opt = globalThis.bred?._shared?.()?.opt
       if (opt)
         'code.agent code.model.agent code.provider.agent code.variant.agent code.key'.split(' ')
           .forEach(k => {
                      delete opt.values[ k ]
                      delete opt.types[ k ]
                    })

       equal(hidden, false,
             'the message nav is hidden in a reopened session, so its arrows are gone')
     })

// The search icon on the session list asks for one string and has nothing to
// show under it, so the rule test/prompt-nest.mjs states applies: it must nest
// in the pane and leave the list you were reading in place. `searchSessions`
// called `ask({ text, hist })` with no `nest`, so the prompt opened as a float
// in `bred-float` and replaced the Code Sessions buffer with `Prompt2` -- the
// list you were about to search was hidden behind the question.
test('searchSessions', 'asks in the pane instead of replacing the session list',
     async () => {
       let after, before, float, p, w

       if (Mode.get('Code Sessions')?.cmds?.[ 'Search Sessions' ] == null)
         Sessions.init([], {})
       setupPanes()

       // The real Code Sessions buffer, so this is the surface the command is
       // pressed on and not a stand-in that happens to hold the same mode key.
       Cmd.run('code sessions')
       await waitFor(() => (Pane.current()?.buf?.mode?.key == 'code sessions'), 2000)
       await wait(100)

       before = Pane.current().buf
       Cmd.run('search sessions', before)
       // Either shape counts as "the prompt opened": the fixed one nests the
       // prompt in the pane, the base one replaces the buffer with the float.
       await waitFor(() => {
                       let vars

                       vars = Pane.current()?.buf?.vars('prompt')
                       return (vars?.nest && vars.nest.promptBuf) ? 1 : (vars?.run ? 1 : 0)
                     }, 3000)
       await wait(150)

       p = Pane.current()
       after = p.buf.vars('prompt').nest
       float = Area.getByName(Win.current(), 'bred-float')
       w = p.view?.ele?.querySelector('.bred-prompt-ask-nest-w')

       equal(p.buf == before, true,
             'the pane kept the session list: the prompt was ' + p.buf.name)
       equal(float ? 1 : 0, 0, 'the prompt went to a float area')
       equal(w ? 1 : 0, 1, 'the prompt has no nested container')
       equal(w && w.classList.contains('retracted') ? 1 : 0, 0,
             'the nested container is still retracted')

       if (after?.promptBuf)
         Cmd.run('cancel', after.promptBuf)
     })

// The mounts dialog asks a yes/no question about the session you clicked, and it
// has an `under` list to show (the checkbox grid). It went through
// `Prompt.yn` with no `nest`, so it opened in the `bred-float` area and the pane
// became `Prompt2`: the session list you picked from disappeared behind the
// question. The grid is part of the question -- it is where you choose what that
// session mounts -- so both belong in the pane, and `nestYn` has to append
// `spec.under` for that to be possible at all.
test('openCodeSession', 'the mounts dialog asks in the pane and shows its grid there',
     async () => {
       let before, clicked, float, nest, p, under, we, w

       if (Mode.get('Code Sessions')?.cmds?.[ 'Open Code Session' ] == null)
         Sessions.init([], {})
       setupPanes()
       // The reopen path asks main for the mounts before it opens the buffer.
       // Two candidates, so the dialog has a grid to show.
       globalThis.tron.acmd = async name => (name == 'code.mounts')
         ? [ { path: '/a', label: '~/a', ro: 0 }, { path: '/b', label: '~/b', ro: 0 } ]
         : {}
       globalThis.tron.cmd = async () => 'code-spawn-ch'
       globalThis.tron.receive = (ch, cb) => cb({ err: 0 })
       clicked = globalThis.document.createElement('div')
       clicked.dataset.sessionId = 'ses_nest'
       clicked.dataset.sessionDir = '/tmp'
       we = { mouse: 1,
              e: { target: clicked,
                   button: 0 } }

       // The pane has to hold the list the click came from.
       Cmd.run('code sessions')
       await waitFor(() => (Pane.current()?.buf?.mode?.key == 'code sessions'), 2000)
       before = Pane.current().buf

       Cmd.runMo('open code session', 'Code Sessions', 1, we)
       // Either shape counts as "the dialog opened": the fixed one puts a confirm
       // row in the pane, the base one puts a float in `bred-float`. Waiting on
       // only the nested shape timed out instead of naming the reason.
       await waitFor(() => {
                       let cur

                       cur = Pane.current()
                       return ((cur?.view?.ele?.querySelector('.bred-confirm-w') ? 1 : 0)
                               || (Area.getByName(Win.current(), 'bred-float') ? 1 : 0))
                     }, 3000)
       await wait(150)

       p = Pane.current()
       nest = p?.buf?.vars('prompt')?.nest
       float = Area.getByName(Win.current(), 'bred-float')
       // The list's own view, not the pane's: a float prompt takes the pane's
       // buffer, so Pane.current() no longer holds the list on the buggy path.
       w = before.views.find(v => v.ele)?.ele?.querySelector('.bred-confirm-w')
       under = before.views.find(v => v.ele)?.ele?.querySelector('.code-prompt-mounts')

       equal(float ? 1 : 0, 0, 'the dialog went to a float area')
       equal(w ? 1 : 0, 1, 'the dialog has no confirm row in the pane')
       equal(under ? 1 : 0, 1, 'the grid the question is about was not drawn in the pane')
       equal(under?.querySelectorAll('input').length || 0, 2, 'the grid lost its checkboxes')

       if (nest?.promptBuf)
         Cmd.run('cancel', nest.promptBuf)
     })

// The ✗ on a session row asks a yes/no question with nothing to show under the
// line, so it nests in the pane for the reason Chmod, Delete, Make Dir and the
// mounts dialog above do: its float replaced the list with `Prompt2`, so the row
// you were deleting vanished behind the question about it. The confirm then
// re-read `View.current().buf` to find the rows to remove, and that was the
// prompt's buffer on the float path, so answering yes removed nothing at all.
test('deleteSession', 'the delete confirm asks in the pane and removes the row',
     async () => {
       let before, clicked, confirm, float, removed, rows, server, we, w

       if (Mode.get('Code Sessions')?.cmds?.[ 'Delete Session' ] == null)
         Sessions.init([], {})
       setupPanes()
       rows = [ session('ses_del_one'), session('ses_del_two') ]
       removed = []
       server = { session: { remove: async params => {
                                         removed.push(params.sessionID)
                                         return {}
                                       } } }

       // The list is a store read in main; the remove still goes through the
       // code server, so both bridges are up before the first click.
       listBridge({ data: rows.map(listRow), dropped: 0 })
       // The pane has to hold the list the ✗ was clicked on.
       Cmd.run('code sessions')
       await waitFor(() => (Pane.current()?.buf?.mode?.key == 'code sessions'), 2000)
       before = Pane.current().buf
       injectClient(before, server)
       Cmd.run('refresh', before)
       await waitFor(() => before.anyView(1)?.eleOrReserved?.querySelectorAll('.code-sessions-id').length == 2, 3000)

       clicked = before.anyView(1).eleOrReserved.querySelector('[data-run="delete session"]')
       we = { mouse: 1,
              e: { target: clicked,
                   button: 0 } }
       Cmd.runMo('delete session', 'Code Sessions', 1, we)
       // Either shape counts as "the question opened": the fixed one puts a
       // confirm row in the pane, the base one a float in `bred-float`.
       await waitFor(() => {
                       let cur

                       cur = Pane.current()
                       return ((cur?.view?.ele?.querySelector('.bred-confirm-w') ? 1 : 0)
                               || (Area.getByName(Win.current(), 'bred-float') ? 1 : 0))
                     }, 3000)
       await wait(150)

       float = Area.getByName(Win.current(), 'bred-float')
       // The list's own view, not the pane's: a float prompt takes the pane's
       // buffer, so Pane.current() no longer holds the list on the buggy path.
       w = before.views.find(v => v.ele)?.ele
       confirm = w?.querySelector('.bred-confirm-w')

       equal(float ? 1 : 0, 0, 'the question went to a float area')
       equal(confirm ? 1 : 0, 1, 'the question has no confirm row in the pane')

       Cmd.run('nested yes', before)
       await waitFor(() => removed.length > 0, 3000)
       await waitFor(() => w.querySelectorAll('.code-sessions-id').length == 1, 3000)
       equal(removed.join(), 'ses_del_one', 'the row that was clicked was not the one removed')
       equal(w.querySelectorAll('.code-sessions-id').length, 1, 'the deleted row is still listed')
       equal([ ...w.querySelectorAll('.code-sessions-row') ].filter(r => r.querySelector('.code-sessions-current')).length, 1,
             'no row is selected after the selected row was deleted')
       equal(w.querySelector('.code-sessions-current.code-sessions-id').textContent, 'del_two',
             'the next row did not take the deleted row\'s place in the selection')
     })

// A delete asks the server through `session.remove`, and the chain that takes
// the row out of the list had no rejection handler. With the server down (or a
// remove that fails) the confirm looked accepted and then nothing happened: the
// row stayed listed and no message named the reason, exactly the shape
// test/hist.mjs pins for a save that cannot be written. The list is a read from
// main and the remove is the one call that still crosses to the code server, so
// a stub that rejects is the whole failure.
test('deleteSession', 'a failed delete is reported, not left as an unhandled rejection',
     async () => {
       let before, caught, onRej, rows, server, w

       if (Mode.get('Code Sessions')?.cmds?.[ 'Delete Session' ] == null)
         Sessions.init([], {})
       setupPanes()
       rows = [ session('ses_del_one'), session('ses_del_two') ]
       server = { session: { remove: async () => {
                                          throw new Error('server gone')
                                        } } }

       listBridge({ data: rows.map(listRow), dropped: 0 })
       Cmd.run('code sessions')
       await waitFor(() => (Pane.current()?.buf?.mode?.key == 'code sessions'), 2000)
       before = Pane.current().buf
       injectClient(before, server)
       Cmd.run('refresh', before)
       await waitFor(() => before.anyView(1)?.eleOrReserved?.querySelectorAll('.code-sessions-id').length == 2, 3000)

       caught = []
       onRej = reason => caught.push(reason?.message || String(reason))
       process.on('unhandledRejection', onRej)
       try {
         let clicked, confirm, we

         clicked = before.anyView(1).eleOrReserved.querySelector('[data-run="delete session"]')
         we = { mouse: 1,
                e: { target: clicked,
                     button: 0 } }
         Cmd.runMo('delete session', 'Code Sessions', 1, we)
         await waitFor(() => Pane.current()?.view?.ele?.querySelector('.bred-confirm-w') ? 1 : 0, 3000)
         await wait(150)

         w = before.views.find(v => v.ele)?.ele
         confirm = w?.querySelector('.bred-confirm-w')
         equal(confirm ? 1 : 0, 1, 'the question has no confirm row in the pane')

         Cmd.run('nested yes', before)
         // The rejection settles a microtask later and the report runs after
         // that, so give the turn more than one tick to land.
         await wait(300)
       }
       finally {
         process.removeListener('unhandledRejection', onRej)
       }

       equal(caught.length, 0, 'the failed delete raised an unhandled rejection: ' + caught.join(', '))
       equal(Mess.messages().some(m => (m.text || '').includes('server gone')), true,
             'the failed delete said nothing: ' + Mess.messages().map(m => m.text).slice(-3).join(' | '))
       equal(w.querySelectorAll('.code-sessions-id').length, 2,
             'the row was removed although the server refused')
     })

// A delete walks every view of the buffer and takes the row out of each. A view
// that does not list that row is not a failure -- the two views of one buffer
// can show different lists, which is what searching in one pane leaves behind --
// but the loop's guard tested `row == null` against `rowOf`, which answers `0`
// for a view with no such row. So the guard could not fire, the next line called
// `remove()` on `0`, and the throw left the pane the row was deleted from still
// listing it. The server had already removed the session: what stayed was a row
// that opens nothing.
test('deleteSession', 'a view that does not list the deleted row does not stop the delete',
     async () => {
       let hit, panes, prev, removed, rows, server, viewA, viewP

       if (Mode.get('Code Sessions')?.cmds?.[ 'Delete Session' ] == null)
         Sessions.init([], {})
       panes = setupPanes()
       rows = [ session('ses_del_one'), session('ses_del_two') ]
       hit = { id: 'ses_hit',
               directory: '/tmp',
               title: 'a hit',
               time_created: 1,
               snippet_source: 'a needle here' }
       removed = []
       server = { session: { remove: async params => {
                                         removed.push(params.sessionID)
                                         return {}
                                       } } }

       // The list comes from main and the search from the same bridge, so one
       // stub answers both. The hit is deliberately not the row being deleted.
       prev = globalThis.tron
       globalThis.tron = { ...prev,
                           acmd: name => Promise.resolve(name == 'code.listSessions'
                                                         ? { data: rows.map(listRow), dropped: 0 }
                                                         : (name == 'code.searchSessions'
                                                            ? { rows: [ hit ], dropped: 0 }
                                                            : {})) }
       try {
         let buf, clicked, confirm, we

         Cmd.run('code sessions')
         await waitFor(() => (Pane.current()?.buf?.mode?.key == 'code sessions'), 2000)
         buf = Pane.current().buf
         injectClient(buf, server)
         await waitFor(() => buf.anyView(1)?.eleOrReserved?.querySelectorAll('.code-sessions-id').length == 2, 3000)

         // A second view of the same buffer, and the first view redrawn with a
         // list that does not hold the row -- the state a search in that pane
         // leaves behind.
         await setBuf(panes.pA, buf)
         await waitFor(() => (buf.views.filter(v => v.ele).length == 2), 3000)
         viewP = buf.views.find(v => v.ele)
         viewA = buf.views.filter(v => v.ele).at(-1)
         Sessions.showSessions(viewP, { data: [ listRow(hit) ], dropped: 0 })
         await waitFor(() => viewP.eleOrReserved.querySelectorAll('.code-sessions-row').length == 1, 2000)
         equal(viewP.eleOrReserved.querySelector('[data-session-id="ses_del_one"]'), null,
               'the first view still lists the row this test deletes')

         // Delete the row from the view that does list it.
         panes.pA.focus()
         clicked = viewA.eleOrReserved.querySelector('[data-run="delete session"]')
         we = { mouse: 1,
                e: { target: clicked,
                     button: 0 } }
         Cmd.runMo('delete session', 'Code Sessions', 1, we)
         await waitFor(() => Pane.current()?.view?.ele?.querySelector('.bred-confirm-w') ? 1 : 0, 3000)
         await wait(150)
         confirm = viewA.ele?.querySelector('.bred-confirm-w')
         equal(confirm ? 1 : 0, 1, 'the question has no confirm row in the pane')

         Cmd.run('nested yes', buf)
         await waitFor(() => removed.length > 0, 3000)
         await wait(300)
       }
       finally {
         globalThis.tron = prev
       }

       equal(removed.join(), 'ses_del_one', 'the row that was clicked was not the one removed')
       equal(viewA.eleOrReserved.querySelectorAll('.code-sessions-id').length, 1,
             'the view the click came from still lists the deleted row')
       equal(viewP.eleOrReserved.querySelectorAll('.code-sessions-id').length, 1,
             'the searched view lost the row it drew')
       equal(Mess.messages().some(m => (m.text || '').includes('row.remove')), false,
             'the delete threw on the view that did not list the row: '
             + Mess.messages().map(m => m.text).slice(-3).join(' | '))
     })

// A Code Sessions buffer is a div buffer: its mode binds the movement keys
// itself and the pane has no editor, so the point moves through the rows with
// `View`'s div commands. Both horizontal arrows named `forward character` and
// `backward character`, and nothing registers those names for a div buffer --
// `ext/hex/hex.mjs` adds them on its own Hex mode, which is the only place they
// exist. So `Em.look` resolves the key to a command `Cmd.get` cannot find,
// `Cmd.run` only warns ('run missing: Forward Character') and the point does not
// move. It is the same defect `js/view-mode.mjs` carries a pin for
// (test/view-mode-keys.mjs), still present here because this mode writes its own
// binding rather than inheriting View's. The names the rest of the app uses for
// the same motion are `forward` and `backward` (`js/bred.mjs`'s `initDivMode`,
// `js/ed.mjs`), so the arrows have to name those.
//
// The pin is the lookup, not a grep: it drives the real Code Sessions map through
// `Em.look` and asserts the command each arrow lands on is one the app registers.
test('keys', 'the arrows and the row keys resolve to commands a div buffer can run',
     () => {
       let buf

       if (Mode.get('Code Sessions')?.cmds?.[ 'Open Code Session' ] == null)
         Sessions.init([], {})

       // `forward` and `backward` are added globally by js/bred.mjs, which a
       // lone mocha run does not load. Add them the same way, and only where a
       // co-loaded suite has not already: overwriting a real command with a
       // no-op would change what a peer test sees.
       ;[ 'forward', 'backward' ].forEach(name => {
                                            if (Cmd.get(name) == undefined)
                                              Cmd.add(name, () => {})
                                          })

       // The filter `test/view-mode-keys.mjs` uses is that a div buffer reaches
       // `Cmd.add`'s global commands but not Hex's; `forward` and `backward` are
       // the two `js/bred.mjs` adds globally for exactly that motion.
       buf = { name: 'Code Sessions Keys',
               mode: Mode.get('code sessions'),
               minors: [] }

       ;[ [ 'ArrowRight', 'Forward' ],
          [ 'ArrowLeft', 'Backward' ],
          [ 'n', 'Next session' ],
          [ 'p', 'Previous session' ],
          [ 'Enter', 'Open selected session' ],
          [ 'PageDown', 'Scroll down' ],
          [ 'PageUp', 'Scroll up' ],
          [ 'Home', 'Buffer start' ],
          [ 'End', 'Buffer end' ] ].forEach(pair => {
                                              let found

                                              Em.look([ { e: { key: pair[0],
                                                               code: pair[0],
                                                               ctrlKey: 0,
                                                               altKey: 0,
                                                               shiftKey: 0,
                                                               preventDefault: () => {} },
                                                          mouse: 0 } ],
                                                      Em.mainGetActive(buf),
                                                      buf,
                                                      (map, to) => {
                                                        found = to
                                                      })
                                              equal(found, pair[1].toLowerCase(),
                                                    pair[0] + ' resolves to ' + JSON.stringify(found) + ', not a command a Code Sessions buffer can run')
                                              equal(Cmd.get(found, buf) ? 1 : 0, 1,
                                                    pair[0] + ' names a command the app does not register')
                                            })

       // C-n, C-p and C-l are bound globally (js/bred.mjs's `initBindings`) to
       // these names, so the mode has to own them: otherwise the keys keep the
       // div buffer's point commands, and the point is stale after a redraw. The
       // global bindings are not loaded in a lone mocha run, so this asks for the
       // mode's commands rather than looking the keys up.
       ;[ 'next line', 'previous line', 'recenter' ].forEach(name => {
                                                               equal(Cmd.getMo(name, 'Code Sessions') ? 1 : 0, 1,
                                                                     name + ' is not a Code Sessions command')
                                                             })
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
