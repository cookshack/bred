import { equal } from 'node:assert/strict'
import * as Area from '../js/Area.mjs'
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

// A stub session store that serves `total` sessions, `page` at a time when one
// is named, and hands out a cursor, the way the real one does. With `rootsOnly`
// it also serves the parentID=null view, so a test can see which query the list
// asked for.
function fakeSessions
(total, rootsOnly) {
  let calls, all

  function list
  (params) {
    let limit, rows, start

    calls.push({ ...params })
    limit = params.limit || 50
    rows = (params.parentID == null) ? all.filter(s => s.parentID == null) : all
    start = params.cursor ? Number(params.cursor) : 0
    return { data: rows.slice(start, start + limit),
             cursor: (start + limit) < rows.length ? { next: String(start + limit) } : {} }
  }

  calls = []
  all = []
  for (let i = 0; i < total; i++)
    all.push({ id: 'ses_' + (total - 1 - i),
               parentID: (rootsOnly && (i % 3)) ? 'ses_parent' : undefined,
               title: 's' + (total - 1 - i),
               time: { created: total - 1 - i } })

  return { calls: () => calls,
           c: { session: { list: async params => list(params) } } }
}

// The server serves 50 rows when no size is named, and a directory with the
// loop rig in it has hundreds, so the list has to ask for more and follow the
// cursor. A single page was the whole bug: nine of those fifty were roots.
test('fetchSessions', 'reads past the first page',
     async () => {
       let fake, out

       fake = fakeSessions(444)
       out = await Sessions.fetchSessions(fake.c, { directory: '/w' })
       equal(out.data.length, 444, 'every session is handed back, not the first 50')
       equal(out.dropped, 0, 'and nothing was left behind')
     })

test('fetchSessions', 'asks for a page larger than the server default',
     async () => {
       let fake

       fake = fakeSessions(444)
       await Sessions.fetchSessions(fake.c, { directory: '/w' })
       equal(fake.calls()[0].limit, 200, 'the first request names its own size')
       equal(fake.calls()[0].limit > 50, true, 'which is more than the 50 a bare request gets')
     })

test('fetchSessions', 'stops at the cap and says so',
     async () => {
       let fake, out

       fake = fakeSessions(5000)
       out = await Sessions.fetchSessions(fake.c, { directory: '/w' }, 400)
       equal(out.data.length, 400, 'capped')
       equal(out.dropped, 1, 'and knows there is more')
     })

test('fetchSessions', 'a store under the cap drops nothing',
     async () => {
       let fake, out

       fake = fakeSessions(97)
       out = await Sessions.fetchSessions(fake.c, { directory: '/w' })
       equal(out.data.length, 97)
       equal(out.dropped, 0, 'the cursor ran out exactly at the cap')
     })

test('fetchSessions', 'an empty store is fine',
     async () => {
       let fake, out

       fake = fakeSessions(0)
       out = await Sessions.fetchSessions(fake.c, { directory: '/w' })
       equal(out.data.length, 0)
       equal(out.dropped, 0)
     })

test('fetchSessions', 'later pages carry only the cursor',
     async () => {
       let fake

       // The filters travel inside the cursor, so resending them buys nothing;
       // a page asks for the cursor and the size it wants.
       fake = fakeSessions(500)
       await Sessions.fetchSessions(fake.c, { directory: '/w', parentID: null })
       equal(fake.calls()[0].directory, '/w')
       equal(fake.calls()[0].parentID, null, 'the first page carries the filter')
       equal(fake.calls().slice(1).every(c => c.cursor && ('directory' in c) == false && ('parentID' in c) == false),
             true,
             'later pages walk only the cursor')
     })

// Subagents outnumber roots, so the newest fifty rows at a busy directory are
// mostly workers: filtering after the fetch showed nine roots out of 95. When
// they are hidden the server filters, so the page is roots.
test('listOpts', 'hides subagents at the server, not after the fact',
     () => {
       equal(Sessions.listOpts('/w', 0).parentID, null,
             'children are not requested when subagents are hidden')
       equal('parentID' in Sessions.listOpts('/w', 1), false,
             'children are requested when subagents are shown')
       equal(Sessions.listOpts('/w', 0).directory, '/w')
     })

test('maxSessions', 'is generous enough for a busy loop directory',
     () => {
       // 444 sessions at ~/src/bred; 50 was the server default that truncated,
       // so the cap has to be well clear of a rig's day, not just above it.
       equal(Sessions.maxSessions() > 500, true)
     })

test('moreRow', 'names what was cut',
     () => {
       let el

       el = Sessions.moreRow(1000, 'root sessions')
       equal(el.className, 'code-sessions-more')
       equal(el.textContent, '… newest 1000 root sessions shown')
     })

// The list is keyboard-usable: a row is always selected, and a fresh list starts
// on its first one.
test('showSessions', 'a drawn list selects its first row',
     () => {
       let l, rows

       l = listView()
       Sessions.showSessions(l.view, { data: [ session('ses_a'), session('ses_b', 'ses_a', 'explore') ], dropped: 0 })
       rows = [ ...l.w.querySelectorAll('.code-sessions-row') ]
       equal(rows.length, 2)
       equal(rows[0].classList.contains('code-sessions-current'), true,
             'no row is selected when the list is drawn')
       equal(rows[1].classList.contains('code-sessions-current'), false,
             'the second row is selected instead of the first')
       equal(l.w.querySelectorAll('.code-sessions-current').length, 1,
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

// fetchSessionList asks the store for the rows' first prompts through the tron
// bridge. `answer` is what that call resolves to; the bridge is restored after,
// because a list of one chat's sessions must not leak into the next test.
function firstPromptBridge
(answer) {
  let prev

  prev = globalThis.tron
  globalThis.tron = { acmd: name => Promise.resolve(name == 'code.firstPrompts' ? answer : {}) }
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
    .findIndex(r => r.classList.contains('code-sessions-current'))
}

// A real Code Sessions pane holding `sessions`, drawn through the real fetch:
// the movement and Enter commands act on `View.current()`, so a stand-in view
// would not exercise them.
async function drawnList
(sessions) {
  let buf, server

  if (Mode.get('Code Sessions')?.cmds?.[ 'Open Code Session' ] == null)
    Sessions.init([], {})
  setupPanes()
  server = { session: { list: async () => ({ data: sessions, cursor: {} }) },
             message: { list: async () => ({ data: [] }) } }
  Cmd.run('code sessions')
  await waitFor(() => (Pane.current()?.buf?.mode?.key == 'code sessions'), 2000)
  buf = Pane.current().buf
  injectClient(buf, server)
  Cmd.run('refresh', buf)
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
       let l

       l = listView()
       l.view.buf.vars = () => ({ showSubagents: 0,
                                  client: { session: { list: async () => {
                                                                           throw new Error('SQLITE_CANTOPEN unable to open database file')
                                                                         } } } })
       await Sessions.fetchSessionList(l.view, 0)
       equal(l.w.textContent.includes('Fetching'), false)
       equal(l.w.textContent, 'Could not read sessions: SQLITE_CANTOPEN unable to open database file')
     })

test('fetchSessionList', 'a store that answers draws its rows and clears Fetching',
     async () => {
       let l

       l = listView()
       l.view.buf.vars = () => ({ showSubagents: 0,
                                  client: { session: { list: async () => ({ data: [ session('ses_a') ],
                                                                            cursor: undefined }) } } })
       await Sessions.fetchSessionList(l.view, 0)
       equal(l.w.textContent.includes('Fetching'), false)
       equal(l.w.querySelectorAll('.code-sessions-id').length, 1)
     })

// The first prompt is a store read beside the server's list, so it must never
// take the rows down with it: a store that cannot be read (or an older server
// with no such channel) answers nothing, and the list is still the list.
test('fetchSessionList', 'the first prompts are drawn with the rows',
     async () => {
       let l, restore

       l = listView()
       l.view.buf.vars = () => ({ showSubagents: 0,
                                  client: { session: { list: async () => ({ data: [ session('ses_a') ],
                                                                            cursor: undefined }) } } })
       restore = firstPromptBridge({ data: { ses_a: 'the original ask' } })
       try {
         await Sessions.fetchSessionList(l.view, 0)
       }
       finally {
         restore()
       }
       equal(l.w.querySelectorAll('.code-sessions-id').length, 1, 'the list still drew')
       equal(l.w.querySelector('.code-sessions-first').textContent, 'the original ask')
     })

test('fetchSessionList', 'a failed first-prompt read leaves the column empty, not the list',
     async () => {
       let l, prev

       l = listView()
       l.view.buf.vars = () => ({ showSubagents: 0,
                                  client: { session: { list: async () => ({ data: [ session('ses_a') ],
                                                                            cursor: undefined }) } } })
       prev = globalThis.tron
       globalThis.tron = { acmd: () => Promise.reject(new Error('no such channel')) }
       try {
         await Sessions.fetchSessionList(l.view, 0)
       }
       finally {
         globalThis.tron = prev
       }
       equal(l.w.querySelectorAll('.code-sessions-id').length, 1, 'the list still drew')
       equal(l.w.querySelector('.code-sessions-first').textContent, '')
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
       let l, before, debris, restore

       l = listView()
       l.view.buf.vars = () => ({ showSubagents: 0,
                                  client: { session: { list: async () => ({ data: [ session('ses_a'),
                                                                                session('ses_b', 'ses_a', 'explore') ],
                                                                            cursor: undefined }) } } })
       before = Mess.messages().length
       restore = firstPromptBridge({ data: {} })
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

// The first prompt is drawn from the map the fetch passed in, beside the title.
// A row the store did not answer for draws the cell empty rather than shifting
// the row or borrowing another session's prompt.
test('showSessions', 'each row draws its own first prompt, or an empty cell',
     () => {
       let l, rows

       l = listView()
       Sessions.showSessions(l.view, { data: [ session('ses_a'), session('ses_b', 'ses_a', 'explore') ], dropped: 0 },
                             { ses_a: 'the original ask' })
       rows = [ ...l.w.querySelectorAll('.code-sessions-row') ]
       equal(rows[0].querySelector('.code-sessions-first').className, 'code-sessions-first')
       equal(rows[0].querySelector('.code-sessions-first').textContent, 'the original ask')
       equal(rows[1].querySelector('.code-sessions-first').className, 'code-sessions-first',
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
       equal(cells[1].className, 'code-sessions-id')
       equal(cells[1].textContent, 'dc462d12')
       equal(cells[1].getAttribute('data-hover'), 'Open Code Session: ses_dc462d12fffeql04G7PAJTstqe',
             'the full id is Bred\'s hover text')
       equal(cells[1].getAttribute('title'), null, 'the browser title is not used')
       equal(cells[2].className, 'code-sessions-age')
       equal(cells[2].textContent, '5m')
       equal(cells[2].getAttribute('title'), null, 'the browser title is not used')
       equal(cells[2].getAttribute('data-hover').startsWith('Last activity: '), true,
             'the absolute time is Bred\'s hover text')
       equal(cells[3].className, 'code-sessions-title')
       equal(cells[4].className, 'code-sessions-first')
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
       rows[1].scrollIntoView = opts => calls.push(opts)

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
       first = w.querySelector('.code-sessions-row')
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
       equal(rows[0].classList.contains('code-sessions-current'), true,
             'the first hit is not selected')
       equal(rows[1].classList.contains('code-sessions-current'), false)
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
       rows = [ { id: 'ses_del_one', title: 'one', time: { created: 1 } },
                { id: 'ses_del_two', title: 'two', time: { created: 2 } } ]
       removed = []
       server = { session: { list: async () => ({ data: rows, cursor: {} }),
                             remove: async params => {
                               removed.push(params.sessionID)
                               return {}
                             } } }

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
       equal(w.querySelectorAll('.code-sessions-current').length, 1,
             'no row is selected after the selected row was deleted')
       equal(w.querySelector('.code-sessions-current .code-sessions-id').textContent, 'del_two',
             'the next row did not take the deleted row\'s place in the selection')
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
