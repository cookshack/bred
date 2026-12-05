import Database from 'better-sqlite3'
import Fs from 'node:fs'
import Path from 'node:path'

import { findDataDir } from './main-oc-data.mjs'

// Searching a session store is a full scan of `session_message`, which is every
// message the rig ever wrote (55k rows and 400 MB here), and a phrase that
// matches nothing pays for the whole scan. So the search is capped, it says
// when it hit the cap, and it never returns the 50 it used to quietly pretend
// was everything.

// The newest N matches are shown. Same shape as the session list's cap, but
// smaller: a match carries a transcript snippet, so a row is heavier than a
// list row.
export
function maxMatches
() {
  return 500
}

// The table holding sessions and its columns. A store written by this version
// has `session_v2`; an older one only has `session`.
export
function sessionTable
(db) {
  try {
    db.prepare('SELECT 1 FROM session_v2 LIMIT 1')
    return 'session_v2'
  }
  catch {
    return 'session'
  }
}

// `title` and `parent_id` carry the same names in both tables, but a v1 store
// has no `metadata` on the row, so ask for what exists rather than guessing in
// SQL.
function columns
(db, table) {
  let names

  names = db.prepare('PRAGMA table_info(' + table + ')').all().map(c => c.name)
  return { metadata: names.includes('metadata') }
}

// Match the phrase against a session title or any of its messages, newest
// first, and carry the first matching message row for the snippet. The
// snippet subquery is guarded by the same LIKE, so a hit with no message hit
// (a title-only match) does not scan its transcript.
export
function searchSessions
(db, phrase, limit) {
  let table, cols, rows, more

  limit = limit || maxMatches()
  table = sessionTable(db)
  cols = columns(db, table)
  rows = db.prepare(`
    SELECT s.id, s.title, s.directory, s.time_created, s.time_updated, s.parent_id, s.agent,
           ${cols.metadata ? 's.metadata' : 'NULL'} as metadata,
           (SELECT m2.data FROM session_message m2
            WHERE m2.session_id = s.id AND m2.data LIKE ?
            LIMIT 1) as snippet_source
    FROM ${table} s
    WHERE s.title LIKE ?
       OR EXISTS (SELECT 1 FROM session_message m
                  WHERE m.session_id = s.id AND m.data LIKE ?)
    ORDER BY s.time_created DESC
    LIMIT ?
  `).all('%' + phrase + '%', '%' + phrase + '%', '%' + phrase + '%', limit + 1)

  // One extra row is asked for, so a full page is known to have more behind it
  // rather than assuming it does.
  more = rows.length > limit ? 1 : 0
  return { rows: rows.slice(0, limit), dropped: more }
}

// A store that is not there is not an error to report: a directory that has
// never spawned a server has no sessions, and the search should say so rather
// than throw a SQLITE_CANTOPEN at the buffer.
//
// Not exported: `search` below is its only caller, in this file. The `export`
// used to promise a caller could open a store on its own and nothing ever did
// (test/main-code-search-exports.mjs pins the surface now).
function openStore
(dir, base) {
  let dataDir, file

  dataDir = findDataDir(dir, base)
  if (dataDir == undefined)
    return null
  file = Path.join(dataDir, 'opencode.db')
  if (Fs.existsSync(file) == 0)
    return null
  return new Database(file, { readonly: true })
}

// Open the store for `dir` and run the search. Kept separate from the SQL so a
// test can drive a temporary DB through the same path. `base` is the store
// tree, defaulting to the one under HOME; a test points it at a temporary one.
export
function search
(dir, phrase, limit, base) {
  let db

  // A store that is there and cannot be read throws rather than answering:
  // better-sqlite3 reads the file header at `prepare`, so a truncated store is
  // "file is not a database" and an unreadable one is SQLITE_CANTOPEN, and
  // `new Database` can throw too. Both were errors nobody saw -- the renderer's
  // `invoke` rejects, and the search pane only writes its result on resolve, so
  // it sat on "Searching..." for good. A failure is an answer here, the same
  // way a missing store already was.
  try {
    db = openStore(dir, base)
    if (db == null)
      return { rows: [], dropped: 0 }
    return searchSessions(db, phrase, limit)
  }
  catch (err) {
    return { rows: [], dropped: 0, error: err.message }
  }
  finally {
    db?.close()
  }
}
