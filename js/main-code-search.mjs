import Database from 'better-sqlite3'
import Fs from 'node:fs'
import Path from 'node:path'

import { findDataDir } from './main-oc-data.mjs'

// Searching a session store is a full scan of `session_message`, which is every
// message the rig ever wrote (55k rows and 400 MB here), and a phrase that
// matches nothing pays for the whole scan. So the search is capped, it says
// when it hit the cap, and it never returns the 50 it used to quietly pretend
// was everything.
//
// The same store answers the Code Sessions list itself: its rows, ordered as the
// server ordered them, each carrying the first prompt the session was given.
// The server's `session.title` is not that text -- opencode rewrites a title
// from a later prompt -- so the list reads the original out of the messages.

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
// LIKE treats `%` and `_` (and the escape character itself) as syntax, so a
// phrase typed by the user has to be escaped before it is put between the two
// `%` wildcards. Without this, searching `_` matched every session with any
// non-empty title or message.
function likePattern
(phrase) {
  return '%' + phrase.replace(/[\\%_]/g, ch => '\\' + ch) + '%'
}

export
function searchSessions
(db, phrase, limit) {
  let table, cols, rows, more, pattern

  limit = limit || maxMatches()
  table = sessionTable(db)
  cols = columns(db, table)
  pattern = likePattern(phrase)
  rows = db.prepare(`
    SELECT s.id, s.title, s.directory, s.time_created, s.time_updated, s.parent_id, s.agent,
           ${cols.metadata ? 's.metadata' : 'NULL'} as metadata,
           (SELECT m2.data FROM session_message m2
            WHERE m2.session_id = s.id AND m2.data LIKE ? ESCAPE '\\'
            LIMIT 1) as snippet_source
    FROM ${table} s
    WHERE s.title LIKE ? ESCAPE '\\'
       OR EXISTS (SELECT 1 FROM session_message m
                  WHERE m.session_id = s.id AND m.data LIKE ? ESCAPE '\\')
    ORDER BY s.time_created DESC
    LIMIT ?
  `).all(pattern, pattern, pattern, limit + 1)

  // One extra row is asked for, so a full page is known to have more behind it
  // rather than assuming it does.
  more = rows.length > limit ? 1 : 0
  return { rows: rows.slice(0, limit), dropped: more }
}

// The first prompt a session was given: its earliest `user` message. The store
// keeps every prompt in `session_message` ordered by `seq`, and
// `session_message_session_type_seq_idx` (session_id, type, seq) serves exactly
// this lookup -- 618 sessions of the rig's store answer in ~17ms in one pass.
// A session with no `user` row (a subagent lane the server starts from a
// synthetic task) has no first prompt to show, so it is simply absent.
//
// The statement is prepared once per call and run per row: preparing it per id
// would dominate the read.
function firstPromptRows
(db, rows) {
  let st

  st = db.prepare(`SELECT json_extract(data, '$.text') AS text
                   FROM session_message
                   WHERE session_id = ? AND type = 'user'
                   ORDER BY seq ASC
                   LIMIT 1`)
  for (let row of rows)
    row.first = st.get(row.id)?.text || undefined
  return rows
}

// The list is capped rather than paged by a click. A 5000-message transcript is
// slow to open, but a session row is cheap: the loop rig's 444 sessions at one
// directory are 300 KB and a few hundred milliseconds in all, so the newest
// thousand is room to grow and still cannot hang the buffer. `dropped` says the
// cap was hit, so the list says so instead of looking complete.
export
function maxSessions
() {
  return 1000
}

// The Code Sessions list, read from the store rather than over the server's
// `session.list`. Both answer the same rows, but the server answer costs a
// container: opening the list used to call `Comm.ensureClient`, so merely
// looking at sessions started a code server for the directory -- a docker run,
// its health check and, when `docker/opencode/` had changed, an image rebuild.
// The rows are on disk, in the same file `search` opens.
//
// The order is the server's (most recently updated first), and the cap is asked
// for one row past itself so `dropped` is known rather than assumed. The first
// prompt rides in the same read, because the column is on every row and a
// second round trip was only there because the rows came from the server.
export
function listSessions
(dir, showSubagents, limit, base) {
  let db

  limit = limit || maxSessions()
  try {
    let out

    db = openStore(dir, base)
    if (db == null)
      return { data: [], dropped: 0 }
    out = sessionRows(db, showSubagents, limit)
    return { data: out.data, dropped: out.dropped }
  }
  catch (err) {
    return { data: [], dropped: 0, error: err.message }
  }
  finally {
    db?.close()
  }
}

function sessionRows
(db, showSubagents, limit) {
  let cols, data, dropped, table

  table = sessionTable(db)
  cols = columns(db, table)
  data = db.prepare(`
    SELECT id, title, directory, time_created, time_updated, parent_id, agent,
           ${cols.metadata ? 'metadata' : 'NULL'} as metadata
    FROM ${table}
    ${showSubagents ? '' : 'WHERE parent_id IS NULL'}
    ORDER BY coalesce(time_updated, time_created) DESC, time_created DESC
    LIMIT ?
  `).all(limit + 1)
  dropped = data.length > limit ? 1 : 0
  data = data.slice(0, limit)
  firstPromptRows(db, data)
  return { data: data.map(serverRow), dropped }
}

// The shape the server's `session.list` answered, which `showSessions` draws:
// the store's columns are snake-case and its times are two columns rather than a
// nested object.
function serverRow
(row) {
  return { id: row.id,
           title: row.title,
           directory: row.directory,
           parentID: row.parent_id,
           agent: row.agent,
           metadata: row.metadata,
           first: row.first,
           time: { created: row.time_created, updated: row.time_updated } }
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
    let out

    db = openStore(dir, base)
    if (db == null)
      return { rows: [], dropped: 0 }
    // A hit's first prompt travels with it: a match can be a later prompt in a
    // session whose title has already been rewritten from another, which is
    // exactly the row where the two columns differ.
    out = searchSessions(db, phrase, limit)
    out.rows = firstPromptRows(db, out.rows)
    return out
  }
  catch (err) {
    return { rows: [], dropped: 0, error: err.message }
  }
  finally {
    db?.close()
  }
}
