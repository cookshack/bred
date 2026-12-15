import { equal } from 'node:assert/strict'

import * as Sessions from '../ext/code/sessions.mjs'
import { setupDom } from './dom-help.mjs'

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

// The Code Sessions pane draws either the session list or search results into
// the same `.code-sessions-w`, and both arrive asynchronously across IPC. A
// newer request must win: an older reply that lands after it must not paint the
// list over search results or search results over the list.
function pane
(buf, view) {
  let label, w

  w = globalThis.document.createElement('div')
  w.className = 'code-sessions-w'
  label = globalThis.document.createElement('div')
  label.className = 'edMl-file'
  view.eleOrReserved = { querySelector: sel => (sel == '.code-sessions-w') ? w
                                                    : (sel == '.edMl-file') ? label
                                                    : null }
  view.buf = buf
  return { label, w }
}

function fakeBuf
() {
  let maps, view

  maps = {}
  view = { buf: null }
  return { buf: { dir: '/tmp',
                  vars: name => (maps[name] || (maps[name] = { showSubagents: 0 })),
                  anyView: () => view },
           view }
}

function deferred
() {
  let resolve, promise

  promise = new Promise(res => {
                          resolve = res
                        })
  return { promise, resolve }
}

function tick
() {
  return new Promise(resolve => setTimeout(resolve, 0))
}

function tronHolding
(pending) {
  let prev

  prev = globalThis.tron
  globalThis.tron = { acmd: name => {
                             let d

                             d = deferred()
                             pending[name] = d
                             return d.promise
                           } }
  return prev
}

function listAnswer
() {
  return { data: [ { id: 'ses_list',
                     title: 'listed',
                     directory: '/tmp',
                     first: 'hello',
                     time: { created: 1 } } ],
           dropped: 0 }
}

function searchAnswer
() {
  return { rows: [ { id: 'ses_hit',
                     directory: '/tmp',
                     title: 'hit',
                     time_created: 1,
                     snippet_source: 'a needle here' } ],
           dropped: 0 }
}

test('race', 'a stale search reply does not overwrite the list a quit fetched',
     async () => {
       let dom, prev, prevDoc

       prevDoc = globalThis.document
       dom = setupDom()
       prev = globalThis.tron
       try {
         let fake, p, pending, rows

         pending = {}
         fake = fakeBuf()
         p = pane(fake.buf, fake.view)
         prev = tronHolding(pending)

         Sessions.showSearchResults(fake.buf, 'needle')
         // Quit resets the search state and asks for the list again.
         fake.buf.vars('Code Sessions').searchActive = 0
         Sessions.fetchSessionList(fake.view, 0)
         await tick()

         // The newer list request answers first, then the older search does.
         pending['code.listSessions'].resolve(listAnswer())
         await tick()
         pending['code.searchSessions'].resolve(searchAnswer())
         await tick()

         rows = [ ...p.w.querySelectorAll('.code-sessions-row') ]
         equal(rows.length, 1)
         equal(rows[0].querySelector('[data-session-id="ses_list"]') ? 1 : 0, 1,
               'the stale search reply painted its hits over the list')
         equal(fake.buf.vars('Code Sessions').searchActive, 0,
               'the list is showing, so the buffer is not in search mode')
       }
       finally {
         globalThis.tron = prev
         globalThis.document = prevDoc
         dom?.happyDOM?.cancelAsync()
       }
     })

test('race', 'a stale list reply does not overwrite newer search results',
     async () => {
       let dom, prev, prevDoc

       prevDoc = globalThis.document
       dom = setupDom()
       prev = globalThis.tron
       try {
         let fake, p, pending, rows

         pending = {}
         fake = fakeBuf()
         p = pane(fake.buf, fake.view)
         prev = tronHolding(pending)

         Sessions.fetchSessionList(fake.view, 0)
         Sessions.showSearchResults(fake.buf, 'needle')
         await tick()

         // Search answers first, then the older list request arrives.
         pending['code.searchSessions'].resolve(searchAnswer())
         await tick()
         pending['code.listSessions'].resolve(listAnswer())
         await tick()

         rows = [ ...p.w.querySelectorAll('.code-sessions-row') ]
         equal(rows.length, 1)
         equal(rows[0].querySelector('[data-session-id="ses_hit"]') ? 1 : 0, 1,
               'the stale list reply painted its rows over the search results')
       }
       finally {
         globalThis.tron = prev
         globalThis.document = prevDoc
         dom?.happyDOM?.cancelAsync()
       }
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
