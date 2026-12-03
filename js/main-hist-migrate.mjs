function setVersion
(db, version) {
  db.prepare("INSERT INTO meta (name, value) VALUES ('db_version', ?) ON CONFLICT (name) DO UPDATE SET value = EXCLUDED.value")
    .run(version)
}

function hasTable
(db, name) {
  return db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(name)
}

export
function migrate
(db) {
  let row, ver

  db.prepare('CREATE TABLE IF NOT EXISTS meta (id INTEGER PRIMARY KEY, name, value, UNIQUE(name))').run()

  row = db.prepare("SELECT value FROM meta WHERE name = 'db_version'").get()
  ver = parseInt(row?.value || 0)
  if (ver == 0) {
    // Version 0 is either a pre-migration db (has an old urls table) or a
    // brand new db (no tables yet). Only migrate when the old table exists.
    if (hasTable(db, 'urls'))
      db.transaction(() => {
                       db.prepare('ALTER TABLE urls RENAME TO visits').run()
                       setVersion(db, 1)
                     })()
    else
      setVersion(db, 1)
    ver = 1
  }

  db.prepare('CREATE TABLE IF NOT EXISTS urls (id INTEGER PRIMARY KEY, type, href, title, hostname, port, pathname, search, hash, last, count, UNIQUE(href))').run()
  db.prepare('CREATE TABLE IF NOT EXISTS visits (id INTEGER PRIMARY KEY, type, href, title, hostname, port, pathname, search, hash, time)').run()

  if (ver == 1)
    db.transaction(() => {
                   // One row per href, carrying that href's most recent visit.
                   // It used to take MIN(id) per href, which is the row created
                   // first, so a migrated url's `last` was its FIRST visit --
                   // and Recent, which sorts on `last`, put a url you opened
                   // this morning behind one you had not touched in a year.
                   //
                   // `count` is the number of visits, not a literal 1. It is
                   // what profile suggest ranks on, so a hardcoded 1 made every
                   // url from a migrated database equally frequent and dropped
                   // frequency from the ranking entirely.
                     db.prepare(`WITH ranked_table AS (SELECT *,
                                      ROW_NUMBER() OVER (PARTITION BY href ORDER BY time DESC, id DESC) AS rn,
                                      COUNT(*) OVER (PARTITION BY href) AS visits
                                      FROM visits)
                                INSERT INTO urls (type, href, title, hostname, port, pathname, search, hash, last, count)
                                SELECT type, href, title, hostname, port, pathname, search, hash, time, visits
                                FROM ranked_table
                                WHERE rn = 1`)
                       .run()
                     setVersion(db, 2)
                   })()

  db.prepare('CREATE TABLE IF NOT EXISTS prompts (id INTEGER PRIMARY KEY, name, text, time)').run()

}
