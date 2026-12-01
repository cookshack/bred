// The run's clock. One source: a small file in the loop's state directory,
// `<checkout>/out/loop/clock.json` -- untracked, host-shared, and the same
// directory as `supervisor.json` and the worker records.
//
// The 2026-11-25 11:51Z run set stopNew for 14:21Z, never read the clock again,
// and declared the stop reached at 12:28Z from the amount of work done. A prose
// rule did not survive that; a budget the tool can refuse does.
//
// Why this is a file of its own and not the queue's `run` block, which it was
// from round 48 until now. Tracking it made every clock write a *commit*: the
// clock lives in a tracked file, so writing it dirties `doc/`, and
// `bin/loop-merge.mjs` refuses every settle on a dirty doc tree. The commit that
// kept `doc/` clean ran the pre-commit hook, which runs the whole test suite; that
// suite is flaky under load, so arming could fail for a reason having nothing to
// do with the clock -- and a failed commit left `doc/` dirty, which silently
// stopped the rig landing work. None of that is a property the clock needs.
//
// The file is read only by the commands that enforce the stop, and those refuse
// from a lane (`round`, `merge`, `note`), so a lane does not need it. It is still
// resolved from the git common directory, so that if a lane ever does read it, it
// reads the live one rather than a stale copy of its own.
//
//   path()                         -> the clock file
//   load()                         -> clock | 0      (from the file)
//   read(queue)                    -> clock | 0      (from a queue-shaped object)
//   save(clock)                    -> clock          (atomic write)
//   budget(clock, now, lastRoundMs) -> { canStart, roundsLeft, ... }
//   why(budget)                    -> the refusal reason, or ''
//   format(budget)                 -> the multi-line clock
//   summary(budget)                -> one line for `status`
//   duration(ms)                   -> "38s", "9m05s", "4h45m"

import Fs from 'node:fs'
import Path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

function time
(value) {
  let t

  t = Date.parse(value || '')
  return Number.isNaN(t) ? 0 : t
}

// The loop's state directory, `<checkout>/out/loop` -- the untracked, host-shared
// one `bin/loop.mjs status` calls `state`. It is resolved from the git common
// directory rather than from this file's own path, so every lane resolves the
// same directory as the main checkout and a lane reads the live clock instead of
// whatever its own branch happened to commit.
//
// `LOOP_ROOT` is the same seam `bin/loop-run.mjs` already takes (`--dir` and the
// test fixtures use it), and it wins here so that a fixture's clock is the one a
// fixture's `hours` wrote, not the one beside this module's own checkout.
function dir
() {
  let repo, res, common

  if (process.env.LOOP_ROOT)
    return Path.join(process.env.LOOP_ROOT, 'out', 'loop')
  repo = Path.dirname(Path.dirname(fileURLToPath(import.meta.url)))
  res = spawnSync('git', [ '-C', repo, 'rev-parse', '--path-format=absolute',
                           '--git-common-dir' ], { encoding: 'utf8' })
  common = (res.status == 0) ? String(res.stdout || '').trim() : ''
  if (common.length == 0)
    return Path.join(repo, 'out', 'loop')
  return Path.join(Path.dirname(common), 'out', 'loop')
}

export
function path
() {
  return Path.join(dir(), 'clock.json')
}

// The three times as a clock. The one place the shape is understood, so `read`
// (a queue-shaped object) and `load` (the file) cannot disagree.
function clockOf
(run) {
  let start, stopnew, deadline

  start = time(run.start)
  stopnew = time(run.stopNew ?? run.stopnew)
  deadline = time(run.deadline)
  if ((start == 0) || (stopnew == 0) || (deadline == 0))
    return 0
  return { start, stopnew, deadline, state: run.state || 'active' }
}

// The run block as a queue-shaped object. Kept for the pure clock tests, which
// pin the budget arithmetic without a filesystem; the tool reads `load`.
export
function read
(queue) {
  return clockOf((queue && queue.run) || {})
}

export
function load
() {
  let text

  try {
    text = Fs.readFileSync(path(), 'utf8')
  }
  catch {
    return 0
  }
  try {
    return clockOf(JSON.parse(text))
  }
  catch {
    // A half-written file is the one thing an atomic write cannot leave, but a
    // hand edit can. A clock that will not parse is missing, not a guess.
    return 0
  }
}

// Written next to the file and renamed, so a killed writer leaves the old clock
// rather than half of a new one. Timestamps are ISO, which is what `time` parses.
// `stopNew` and `stopnew` are both accepted: `read` returns the lower-case one,
// `hours` has the word as a variable, and a clock that silently wrote `Invalid
// Date` for the other spelling is the bug this guards against.
export
function save
(clock) {
  let file, stopnew, tmp

  file = path()
  tmp = file + '.tmp'
  stopnew = (clock.stopnew == undefined) ? clock.stopNew : clock.stopnew
  Fs.mkdirSync(Path.dirname(file), { recursive: true })
  Fs.writeFileSync(tmp, JSON.stringify({ start: new Date(clock.start).toISOString(),
                                         deadline: new Date(clock.deadline).toISOString(),
                                         stopNew: new Date(stopnew).toISOString(),
                                         state: clock.state || 'active' }, null, 2) + '\n')
  Fs.renameSync(tmp, file)
  return clock
}

export
function budget
(clock, now, lastRoundMs) {
  let roundMs, left

  roundMs = (lastRoundMs > 0) ? lastRoundMs : 10 * 60000
  left = clock.stopnew - now
  return { clock,
           now,
           elapsedMs: now - clock.start,
           stopNewInMs: left,
           deadlineInMs: clock.deadline - now,
           roundMs,
           roundsLeft: (left > 0) ? Math.floor(left / roundMs) : 0,
           canStart: ((left > 0) && (clock.state == 'active')) ? 1 : 0 }
}

export
function why
(b) {
  if (b.clock.state == 'active') {
    if (b.stopNewInMs <= 0)
      return 'stopNew passed ' + duration(-b.stopNewInMs) + ' ago'
    return ''
  }
  return 'the run is ' + b.clock.state
}

function pad
(n) {
  return (n < 10 ? '0' : '') + n
}

export
function duration
(ms) {
  let h, m, s

  s = Math.round(Math.abs(ms) / 1000)
  if (s < 60)
    return s + 's'
  m = Math.floor(s / 60)
  if (m < 60)
    return m + 'm' + pad(s % 60) + 's'
  h = Math.floor(m / 60)
  return h + 'h' + pad(m % 60) + 'm'
}

function hhmm
(ms) {
  return new Date(ms).toISOString().slice(11, 16) + 'Z'
}

// "in 1h35m" while there is time, "29h33m ago" once there is not. `duration`
// takes an absolute value, so the sign has to be said in words: printing
// "stopNew in 29h33m" for a stop that passed 29h33m ago is the same sentence a
// live run prints, and it reads as the opposite of what `can-start` says on the
// next line.
function until
(ms) {
  return (ms < 0) ? duration(ms) + ' ago' : 'in ' + duration(ms)
}

export
function format
(b) {
  let tail

  tail = (b.canStart == 0) ? '   (' + why(b) + ')' : ''
  return [ 'now        ' + hhmm(b.now) + '   start ' + hhmm(b.clock.start),
           'deadline   ' + hhmm(b.clock.deadline) + '   stopNew ' + hhmm(b.clock.stopnew),
           'elapsed    ' + duration(b.elapsedMs) + '   stopNew ' + until(b.stopNewInMs),
           'last round ' + duration(b.roundMs) + '   rounds that fit before stopNew: ' + b.roundsLeft,
           'can-start  ' + b.canStart + tail ].join('\n')
}

export
function summary
(b) {
  let tail

  tail = (b.canStart == 0) ? ', cannot start: ' + why(b) : ''
  return 'elapsed ' + duration(b.elapsedMs) + ' of ' + duration(b.clock.deadline - b.clock.start) +
         ', stopNew ' + until(b.stopNewInMs) + ', ~' + b.roundsLeft + ' rounds' + tail
}
