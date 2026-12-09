import { equal } from 'node:assert/strict'
import Database from 'better-sqlite3'
import Fs from 'node:fs'
import Os from 'node:os'
import Path from 'node:path'
import * as Search from '../js/main-code-search.mjs'
import * as Sessions from '../ext/code/sessions.mjs'
import { setupDom } from './dom-help.mjs'

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// A store in the shape the server writes: session rows plus a message row per
// session, which is what the LIKE walks and what `firstPrompts` reads for the
// earliest `user` row. `rows` is [ id, title, parentID, messages... ]; the
// messages are prompts, in order, so the first one is the session's first
// prompt.
function store
(rows, spec) {
  let db

  function insert
  (row) {
    let i

    db.prepare('INSERT INTO session_v2 VALUES (?,?,?,?,?,?,?,?)')
      .run(row[0], row[1], '/w', Number(row[0].slice(4)) || 1,
           Number(row[0].slice(4)) || 1, row[2] || null, 'build',
           spec.metadata == undefined ? null : spec.metadata)
    for (i = 0; i < row.slice(3).length; i++)
      db.prepare('INSERT INTO session_message VALUES (?,?,?,?,?)')
        .run(row[0] + '-m' + i, row[0], 'user', i + 1,
             JSON.stringify({ time: { created: i + 1 }, text: row.slice(3)[i] }))
  }

  spec = spec || {}
  // `spec.file` writes the store where `findDataDir` resolves a directory to,
  // so a test can drive the by-directory reads (`search`, `firstPrompts`).
  db = new Database(spec.file || ':memory:')
  db.exec(`
    CREATE TABLE session_v2 (id TEXT PRIMARY KEY, title TEXT, directory TEXT,
                             time_created INTEGER, time_updated INTEGER, parent_id TEXT,
                             agent TEXT, metadata TEXT);
    CREATE TABLE session_message (id TEXT PRIMARY KEY, session_id TEXT, type TEXT,
                                  seq INTEGER, data TEXT);
  `)
  rows.forEach(row => insert(row))
  return db
}

function hits
(out) {
  return out.rows.map(r => r.id)
}

// A throwaway store tree, laid out as `findDataDir` expects it:
// `<base>/code-data-<version>/<dir>`. An older version name is used because
// `findDataDir` falls back to one when the current version's directory is not
// there, which keeps the test independent of the version this tree is on.
function tree
() {
  let base

  base = Fs.mkdtempSync(Path.join(Os.tmpdir(), 'bred-search-'))
  Fs.mkdirSync(Path.join(base, 'code-data-1.0.0/w'), { recursive: true })
  return base
}

// A Code Sessions view's two elements, in a fresh document, with `tron.acmd`
// answering through `answer`. Returns the fake buffer `showSearchResults`
// takes, which is where the pane and the label are read from afterwards.
function pane
(answer) {
  let buf, doc, label, prev, w

  prev = globalThis.tron
  globalThis.tron = { acmd: answer }

  doc = globalThis.document.createElement('div')
  w = doc.appendChild(globalThis.document.createElement('div'))
  w.className = 'code-sessions-w'
  label = doc.appendChild(globalThis.document.createElement('div'))
  label.className = 'edMl-file'

  buf = { dir: '/w',
          vars: () => ({}),
          anyView: () => ({ eleOrReserved: doc }) }
  return { buf, doc, label, w, restore: () => (globalThis.tron = prev) }
}

tests = {}

test('sessionTable', 'reads the v2 table when there is one',
     () => {
       let db

       db = store([])
       equal(Search.sessionTable(db), 'session_v2')
       db.close()
     })

test('sessionTable', 'falls back to the v1 table',
     () => {
       let db

       db = new Database(':memory:')
       db.exec('CREATE TABLE session (id TEXT PRIMARY KEY)')
       equal(Search.sessionTable(db), 'session')
       db.close()
     })

test('searchSessions', 'matches a message, not just a title',
     () => {
       let db, out

       db = store([ [ 'ses_1', 'unrelated', null, 'actually render the thing' ],
                    [ 'ses_2', 'another', null, 'nothing to see' ] ])
       out = Search.searchSessions(db, 'render')
       equal(hits(out).join(), 'ses_1')
       equal(out.rows[0].snippet_source.includes('render'), true, 'and carries the matching row')
       db.close()
     })

test('searchSessions', 'matches a title with no snippet',
     () => {
       let db, out

       db = store([ [ 'ses_1', 'a render session', null, 'unrelated message' ] ])
       out = Search.searchSessions(db, 'render')
       equal(hits(out).join(), 'ses_1')
       equal(out.rows[0].snippet_source, null, 'a title hit has no message to quote')
       db.close()
     })

test('searchSessions', 'is newest first',
     () => {
       let db, out

       db = store([ [ 'ses_1', 'render one', null ],
                    [ 'ses_9', 'render nine', null ] ])
       out = Search.searchSessions(db, 'render')
       equal(hits(out).join(), 'ses_9,ses_1')
       db.close()
     })

test('searchSessions', 'a phrase with no match is an empty result',
     () => {
       let db, out

       db = store([ [ 'ses_1', 'render', null, 'render' ] ])
       out = Search.searchSessions(db, 'zzzznothing')
       equal(out.rows.length, 0)
       equal(out.dropped, 0)
       db.close()
     })

// The old query stopped at 50 and said nothing, so a phrase with more matches
// than that looked exhausted. Now the cap is the only limit and it reports it.
test('searchSessions', 'reads past the old 50-row limit',
     () => {
       let db, out, rows

       rows = []
       for (let i = 0; i < 120; i++)
         rows.push([ 'ses_' + String(i).padStart(4, '0'), 'render ' + i, null ])
       db = store(rows)
       out = Search.searchSessions(db, 'render')
       equal(out.rows.length, 120, 'all of them, not the newest 50')
       equal(out.dropped, 0)
       db.close()
     })

test('searchSessions', 'stops at its cap and says there is more',
     () => {
       let db, out, rows

       rows = []
       for (let i = 0; i < 120; i++)
         rows.push([ 'ses_' + String(i).padStart(4, '0'), 'render ' + i, null ])
       db = store(rows)
       out = Search.searchSessions(db, 'render', 50)
       equal(out.rows.length, 50)
       equal(out.dropped, 1, 'a full page is known to have more behind it')
       db.close()
     })

test('searchSessions', 'an exact fit at the cap drops nothing',
     () => {
       let db, out, rows

       rows = []
       for (let i = 0; i < 50; i++)
         rows.push([ 'ses_' + String(i).padStart(4, '0'), 'render ' + i, null ])
       db = store(rows)
       out = Search.searchSessions(db, 'render', 50)
       equal(out.rows.length, 50)
       equal(out.dropped, 0, 'the extra row is what proves the cap was not hit')
       db.close()
     })

test('searchSessions', 'a v1 store has no metadata column',
     () => {
       let db, out

       db = new Database(':memory:')
       db.exec(`CREATE TABLE session (id TEXT PRIMARY KEY, title TEXT, directory TEXT,
                                      time_created INTEGER, time_updated INTEGER,
                                      parent_id TEXT, agent TEXT);
                CREATE TABLE session_message (id TEXT PRIMARY KEY, session_id TEXT, data TEXT);`)
       db.prepare('INSERT INTO session VALUES (?,?,?,?,?,?,?)')
         .run('ses_1', 'render', '/w', 1, 1, null, 'build')
       out = Search.searchSessions(db, 'render')
       equal(hits(out).join(), 'ses_1')
       equal(out.rows[0].metadata, null, 'asked for as NULL rather than a missing column')
       db.close()
     })

test('maxMatches', 'is well clear of the old hard-coded 50',
     () => {
       equal(Search.maxMatches() > 50, true)
     })

test('search', 'a directory with no store is empty, not an error',
     () => {
       let out

       out = Search.search('/definitely/not/a/dir/here', 'anything')
       equal(out.rows.length, 0)
       equal(out.dropped, 0)
     })

// A store that is there but cannot be read (a truncated file, a mode-000 one)
// used to throw out of `search`, which `onAcmd` turns into a rejected
// `invoke`. The renderer's rejection had no handler, so the pane stayed on
// "Searching..." and the label -- written only on the resolve path -- never
// appeared. The answer says why instead of throwing.
test('search', 'a store that cannot be read is answered, not thrown',
     () => {
       let base, out

       base = tree()
       Fs.writeFileSync(Path.join(base, 'code-data-1.0.0/w/opencode.db'),
                        'garbage, not a database')
       out = Search.search('/w', 'anything', undefined, base)
       equal(out.rows.length, 0)
       equal(out.dropped, 0)
       equal(/not a database/.test(out.error), true, 'and says why, got: ' + out.error)
       Fs.rmSync(base, { recursive: true, force: true })
     })

// The store file `findDataDir` resolves for the temporary tree, so a test can
// write one and let `firstPrompts`/`search` open it by directory.
function storeFile
(base) {
  return Path.join(base, 'code-data-1.0.0/w/opencode.db')
}

test('firstPrompts', 'the earliest user message is the session\'s first prompt',
     () => {
       let base, db, out

       base = tree()
       db = store([ [ 'ses_1', 'a title', null, 'the first thing', 'a later thing' ] ],
                  { file: storeFile(base) })
       db.close()
       out = Search.firstPrompts('/w', [ 'ses_1' ], base)
       equal(out.data.ses_1, 'the first thing', 'not the later prompt the title may name')
       Fs.rmSync(base, { recursive: true, force: true })
     })

// The store's sequence also carries agent/model switches and the assistant's
// own rows; only `user` rows are prompts. A subagent lane has none at all (it is
// started from a synthetic task), so its id is simply absent and the row draws
// that column empty.
test('firstPrompts', 'only user rows count, and a session without one is absent',
     () => {
       let base, db, out

       base = tree()
       db = store([ [ 'ses_1', 'a title', null ],
                    [ 'ses_2', 'a subagent lane', 'ses_1' ] ],
                  { file: storeFile(base) })
       db.prepare('INSERT INTO session_message VALUES (?,?,?,?,?)')
         .run('ses_1-m0', 'ses_1', 'agent-switched', 1,
              JSON.stringify({ agent: 'build' }))
       db.prepare('INSERT INTO session_message VALUES (?,?,?,?,?)')
         .run('ses_1-m1', 'ses_1', 'user', 2,
              JSON.stringify({ text: 'the real first prompt' }))
       db.prepare('INSERT INTO session_message VALUES (?,?,?,?,?)')
         .run('ses_1-m2', 'ses_1', 'assistant', 3,
              JSON.stringify({ text: 'an answer' }))
       db.close()
       out = Search.firstPrompts('/w', [ 'ses_1', 'ses_2' ], base)
       equal(out.data.ses_1, 'the real first prompt')
       equal('ses_2' in out.data, false, 'a lane with no user row has no first prompt')
       Fs.rmSync(base, { recursive: true, force: true })
     })

test('firstPrompts', 'a store that is not there or cannot be read still answers',
     () => {
       let base, out

       base = tree()
       out = Search.firstPrompts('/w', [ 'ses_1' ], base)
       equal(Object.keys(out.data).length, 0)
       Fs.writeFileSync(storeFile(base), 'garbage, not a database')
       out = Search.firstPrompts('/w', [ 'ses_1' ], base)
       equal(Object.keys(out.data).length, 0)
       equal(/not a database/.test(out.error), true, 'and says why, got: ' + out.error)
       Fs.rmSync(base, { recursive: true, force: true })
     })

// The search list carries the same column: a hit can be a later prompt in a
// session whose title has been rewritten from another, which is the pair of
// columns disagreeing.
test('search', 'a hit carries the session\'s first prompt',
     () => {
       let base, db, out

       base = tree()
       db = store([ [ 'ses_1', 'retitled', null, 'the original ask', 'render the thing' ] ],
                  { file: storeFile(base) })
       db.close()
       out = Search.search('/w', 'render', undefined, base)
       equal(out.rows.length, 1)
       equal(out.rows[0].first, 'the original ask')
       Fs.rmSync(base, { recursive: true, force: true })
     })

test('showSearchResults', 'a failed search leaves the spinner and says why',
     async () => {
       let dom, p, prev

       prev = globalThis.document
       dom = setupDom()
       try {
         p = pane(() => Promise.reject(new Error('file is not a database')))
         Sessions.showSearchResults(p.buf, 'anything')
         await new Promise(resolve => setTimeout(resolve, 0))
         equal(p.w.textContent.includes('Searching'), false, 'the spinner is gone')
         equal(p.w.textContent.includes('Search failed: file is not a database'), true,
               'the pane says why, got: ' + p.w.textContent)
         equal(p.label.innerText, 'Search failed: file is not a database')
       }
       finally {
         p?.restore()
         globalThis.document = prev
         dom?.happyDOM?.cancelAsync()
       }
     })

test('showSearchResults', 'a result draws its rows and its count',
     async () => {
       let dom, p, prev

       prev = globalThis.document
       dom = setupDom()
       try {
         p = pane(() => Promise.resolve({ rows: [ { id: 'ses_1',
                                                    title: 'a render session',
                                                    directory: '/w',
                                                    parent_id: null,
                                                    agent: 'build',
                                                    time_created: 1,
                                                    time_updated: Date.now() - (5 * 60000),
                                                    first: 'the original ask',
                                                    snippet_source: 'please render this' } ],
                                          dropped: 0 }))
         Sessions.showSearchResults(p.buf, 'render')
         await new Promise(resolve => setTimeout(resolve, 0))
         equal(p.label.innerText, 'Search: 1 results')
         equal(p.w.querySelectorAll('.code-sessions-snippet').length, 1)
         equal(p.w.querySelectorAll('.code-sessions-age').length, 1,
               'the hit carries its last activity')
         equal(p.w.querySelector('.code-sessions-age').textContent, '5m')
         equal(p.w.querySelector('.code-sessions-first').textContent, 'the original ask',
               'the hit carries its first prompt beside the title')
         equal(p.w.textContent.includes('please render this'), true,
               'the row carries the matching snippet, got: ' + p.w.textContent)
       }
       finally {
         p?.restore()
         globalThis.document = prev
         dom?.happyDOM?.cancelAsync()
       }
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
