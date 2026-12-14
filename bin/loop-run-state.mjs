// The run's observable state, in the repository rather than the session's
// worktree root.
//
// Why it lives here: `$BRED_WORKTREE_ROOT/bred-loop` is mounted per container,
// and `bin/codesh` mints a fresh workspace directory for each one. So a claims
// file written by a worker in one container is invisible to an agent in another,
// which means "how is the run doing?" could not be answered from a Code buffer.
// `~/src/bred` is mounted into every container, so state under `out/loop/` -- and
// `out/` is already gitignored -- is visible from anywhere, including the host.
//
// What is here: one heartbeat per worker and one for the supervisor, plus an
// append-only log. Claims stay in the worktree root because a lease is a
// per-container question (it names a pid), and `pick` reads them there.
//
// `out/loop/` also holds `carry.json`, a lane-keyed map rather than a job
// record, and `labels.json`, the per-slot worker counts. `all()` skips anything
// that does not name a `job`.
//
// Interface:
//   put(job, extra)        write out/loop/<job>.json atomically
//   beat(job, extra)       put() with a fresh timestamp -- the liveness signal
//   del(job)               remove it
//   all()                  every job record, for status
//   live(record, now, ms)  1 when its heartbeat is recent and it has not stopped
//   label(repo, slot)      the next sidebar name for a worker in `slot`
//   log(event)             append one line to out/loop/log.jsonl, capped
//   lines(n)               the last n log records, oldest first
//   dir(repo)              out/loop for a repository

import Fs from 'node:fs'
import Path from 'node:path'

let defaultStaleMs, defaultCap

// A worker writes a beat between steps, so a minute of silence means it is
// stalled or gone. The supervisor beats more often.
defaultStaleMs = 120000
// The log is for a person and for an agent; a few thousand lines is a day.
defaultCap = 4000

export
function dir
(repo) {
  return Path.join(repo, 'out', 'loop')
}

function ensure
(repo) {
  Fs.mkdirSync(dir(repo), { recursive: true })
}

// A write that fails names the file it could not write. A rig that cannot record
// its own state has to stop -- a heartbeat nobody can read is a rig `status`
// cannot see -- but the one thing it must not do is die in a raw stack from
// inside a logger: the run is unattended, and its own line is the only account
// anyone gets. `bin/hours` reports the same failure the same way (test/loop.mjs's
// hoursSaysWhyItCouldNotWrite), and the supervisor prints this message as
// `loop-run: <message>`.
function write
(file, text, spec) {
  try {
    if (spec)
      Fs.writeFileSync(file, text, spec)
    else
      Fs.writeFileSync(file, text)
  }
  catch (err) {
    throw new Error('could not write ' + file + ': ' + (err?.message || err))
  }
}

function rename
(from, to) {
  try {
    Fs.renameSync(from, to)
  }
  catch (err) {
    throw new Error('could not write ' + to + ': ' + (err?.message || err))
  }
}

function fileOf
(repo, job) {
  return Path.join(dir(repo), job + '.json')
}

export
function put
(repo, job, extra) {
  let tmp

  ensure(repo)
  // Written and renamed, so a reader never sees half a record.
  tmp = fileOf(repo, job) + '.tmp'
  write(tmp, JSON.stringify(Object.assign({ job, at: new Date().toISOString() }, extra), null, 2) + '\n')
  rename(tmp, fileOf(repo, job))
}

export
function beat
(repo, job, extra) {
  put(repo, job, extra)
}

export
function del
(repo, job) {
  try {
    Fs.unlinkSync(fileOf(repo, job))
    return 1
  }
  catch {
    return 0
  }
}

// Every job record under out/loop/. Not every `*.json` there is one: `carry.json`
// is a lane-keyed map (see `carryPath` in bin/loop.mjs) whose values are
// `{ kind, ref, tip }`. Read as a job it has no `job`, `at` or `step`, so it
// reaches `status` as a phantom worker named `undefined` and inflates the count.
// A record that does not name its job is not a job record.
export
function all
(repo) {
  let out

  out = []
  try {
    Fs.readdirSync(dir(repo)).forEach(f => {
                                        if ((f.endsWith('.json') == 0) || f.endsWith('.tmp'))
                                          return
                                        try {
                                          let rec

                                          rec = JSON.parse(Fs.readFileSync(Path.join(dir(repo), f), 'utf8'))
                                          if (rec && ((rec.job == undefined) == 0))
                                            out.push(rec)
                                        }
                                        catch {
                                        // A torn record is not a reason to fail a status call.
                                        }
                                      })
  }
  catch {
    return []
  }
  return out.sort((a, b) => String(a.job).localeCompare(String(b.job)))
}

// A clean stop is the supervisor's last act, and it writes a beat as fresh as a
// running one -- so an age rule alone reads a finished run as a working one for
// the whole window: `status` printed "supervisor alive 44s ago 3 worker(s)" with
// a worker table, while `bin/hours`, which asks `step` first, said there was no
// run. `hours` is the command a person arms the clock against, so the two
// disagreeing about the same record is the bug; the stop is read as a stop here,
// which is where both of them ask.
export
function live
(record, now, staleMs) {
  let ms

  if (record == undefined)
    return 0
  if (record.step == 'stopped')
    return 0
  ms = (now || Date.now()) - Date.parse(record.at)
  return (ms >= 0) && (ms < (staleMs || defaultStaleMs)) ? 1 : 0
}

// The sidebar name for the next worker in `slot`.
//
// A title that is just the slot number repeats: the supervisor reuses a slot for
// the whole run, so every turn in slot 1 was "Loop worker 1" -- twelve of them in
// an hour, all identical in the tab strip and the sidebar. A per-slot counter
// makes them distinguishable ("Loop worker 1.1", "1.2") without changing which
// lane a worker ran in, which is what the slot actually means.
//
// The count is monotonic across runs on purpose: `out/loop/` outlives a rig, and
// sessions from yesterday's run are still in the sidebar. Counting from 1 again
// would mint "Loop worker 1.1" a second time, which is the problem being fixed.
export
function label
(repo, slot) {
  let file, counts

  file = Path.join(dir(repo), 'labels.json')
  try {
    counts = JSON.parse(Fs.readFileSync(file, 'utf8'))
  }
  catch {
    // A missing or torn count starts over; a duplicate title is cosmetic, so this
    // is never a reason to refuse to start a worker.
    counts = {}
  }
  counts[ slot ] = (counts[ slot ] || 0) + 1
  try {
    ensure(repo)
    // Written whole, not appended: the count is small and a torn read would only
    // reset it.
    Fs.writeFileSync(file, JSON.stringify(counts) + '\n')
  }
  catch {
    // Uncounted, so the title repeats; the worker still runs.
  }
  return 'Loop worker ' + slot + '.' + counts[ slot ]
}

export
function age
(record, now) {
  if (record == undefined)
    return 0
  return (now || Date.now()) - Date.parse(record.at)
}

export
function log
(repo, event) {
  let file

  ensure(repo)
  file = Path.join(dir(repo), 'log.jsonl')
  // The append is not guarded: a log that cannot be written is the rig's own
  // state failing, and `log()`'s caller turns the throw into one line (see
  // `write` above). The trim below can be skipped -- a log that cannot be
  // trimmed is still a log.
  try {
    Fs.appendFileSync(file, JSON.stringify(Object.assign({ ts: new Date().toISOString() }, event)) + '\n')
  }
  catch (err) {
    throw new Error('could not write ' + file + ': ' + (err?.message || err))
  }

  // Cap by rewriting, which is safe because only one supervisor writes here and
  // a cap is housekeeping rather than a guarantee.
  try {
    let text

    text = Fs.readFileSync(file, 'utf8')
    if (text.split('\n').length > defaultCap)
      Fs.writeFileSync(file, text.split('\n').slice(-defaultCap).join('\n'))
  }
  catch {
    // A log that cannot be trimmed is still a log.
  }
}

export
function lines
(repo, n) {
  let out

  out = []
  try {
    Fs.readFileSync(Path.join(dir(repo), 'log.jsonl'), 'utf8').split('\n').forEach(l => {
                                                                                     if (l.length == 0)
                                                                                       return
                                                                                     try {
                                                                                       out.push(JSON.parse(l))
                                                                                     }
                                                                                     catch {
                                                                                     // A torn line is expected: the log is appended without a lock.
                                                                                     }
                                                                                   })
  }
  catch {
    return []
  }
  return out.slice(-(n || 20))
}
