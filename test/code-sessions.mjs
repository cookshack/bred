import { equal } from 'node:assert/strict'
import * as Sessions from '../ext/code/sessions.mjs'
import { setupDom } from './dom-help.mjs'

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

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
