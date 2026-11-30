import { equal } from 'node:assert/strict'
import Database from 'better-sqlite3'
import * as Search from '../js/main-code-search.mjs'

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// A store in the shape the server writes: session rows plus a message row per
// session, which is what the LIKE walks. `rows` is [ id, title, parentID,
// messages... ].
function store
(rows, spec) {
  let db

  function insert
  (row) {
    let i

    db.prepare('INSERT INTO session_v2 VALUES (?,?,?,?,?,?,?)')
      .run(row[0], row[1], '/w', Number(row[0].slice(4)) || 1, row[2] || null, 'build',
           spec.metadata == undefined ? null : spec.metadata)
    for (i = 0; i < row.slice(3).length; i++)
      db.prepare('INSERT INTO session_message VALUES (?,?,?)')
        .run(row[0] + '-m' + i, row[0], row.slice(3)[i])
  }

  spec = spec || {}
  db = new Database(':memory:')
  db.exec(`
    CREATE TABLE session_v2 (id TEXT PRIMARY KEY, title TEXT, directory TEXT,
                             time_created INTEGER, parent_id TEXT, agent TEXT, metadata TEXT);
    CREATE TABLE session_message (id TEXT PRIMARY KEY, session_id TEXT, data TEXT);
  `)
  rows.forEach(row => insert(row))
  return db
}

function hits
(out) {
  return out.rows.map(r => r.id)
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
                                      time_created INTEGER, parent_id TEXT, agent TEXT);
                CREATE TABLE session_message (id TEXT PRIMARY KEY, session_id TEXT, data TEXT);`)
       db.prepare('INSERT INTO session VALUES (?,?,?,?,?,?)')
         .run('ses_1', 'render', '/w', 1, null, 'build')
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

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
