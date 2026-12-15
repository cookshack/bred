import { deepEqual, equal } from 'node:assert/strict'

import * as Claims from '../bin/loop-claims.mjs'
import * as Clock from '../bin/loop-clock.mjs'
import * as RunState from '../bin/loop-run-state.mjs'
import * as Stamp from '../bin/loop-stamp.mjs'
import * as Hunt from '../bin/css-hunt.mjs'
import * as Measure from '../bin/loop-measure.mjs'
import * as Prompt from '../bin/loop-prompt.mjs'
import * as Queue from '../bin/loop-queue.mjs'
import { land, matches, mergeOne, mergeRound, provision } from '../bin/loop-merge.mjs'
import { spawn, spawnSync } from 'node:child_process'
import Fs from 'node:fs'
import Os from 'node:os'
import Path from 'node:path'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

// The loop tool is the loop's memory, so its safety rules are tested against a
// real repository rather than described in prose: a lane with an unmerged
// commit must never be reset, and neither must a dirty one.

let tests

tests = {}

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

let loopPath

loopPath = join(dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'loop.mjs')

// A pre-commit hook is handed GIT_DIR/GIT_INDEX_FILE and friends. A test that
// builds its own repository must not inherit them: `git worktree add` in the
// temp repo then looks for the outer repo's index and fails with "index file
// open failed: Not a directory".
function gitEnv
(env) {
  let out

  out = { ...(env || process.env) }
  Object.keys(out).forEach(key => {
                             if (key.startsWith('GIT_'))
                               delete out[key]
                           })
  return out
}

function git
(dir, args) {
  let res

  res = spawnSync('git', args, { cwd: dir, encoding: 'utf8', env: gitEnv() })
  equal(res.status, 0, 'git ' + args.join(' ') + ': ' + res.stderr)
  return res.stdout.trim()
}

function commit
(dir, name, file) {
  Fs.writeFileSync(Path.join(dir, file), name + '\n')
  git(dir, [ 'add', file ])
  git(dir, [ 'commit', '-qm', name ])
  return git(dir, [ 'rev-parse', 'HEAD' ])
}

function loop
(dir, args) {
  let res, env

  env = { ...gitEnv(), BRED_WORKTREE_ROOT: Path.join(dir, 'wt'), BRED_WORKSPACE: 'test1234' }
  // git relays the pre-commit hook's output to the CLI's stderr, and one test
  // installs a hook that prints 2 MB: a 1 MB capture bound would kill the test
  // process for the very output the CLI is supposed to tolerate.
  res = spawnSync('node', [ Path.join(dir, 'bin', 'loop.mjs') ].concat(args),
                  { cwd: dir, encoding: 'utf8', env, maxBuffer: 64 * 1024 * 1024 })
  equal(res.status, 0, 'loop ' + args.join(' ') + ': ' + res.stderr)
  return res.stdout
}

// A repository with the tool committed, one config per test.
function repo
() {
  let dir, names, i

  dir = Fs.mkdtempSync(Path.join(Os.tmpdir(), 'bred-loop-'))
  git(dir, [ 'init', '-q', '-b', 'main' ])
  git(dir, [ 'config', 'user.email', 'loop@test' ])
  git(dir, [ 'config', 'user.name', 'loop test' ])
  git(dir, [ 'config', 'commit.gpgsign', 'false' ])
  Fs.mkdirSync(Path.join(dir, 'bin'))
  names = [ 'loop.mjs', 'loop-clock.mjs', 'loop-queue.mjs', 'loop-claims.mjs', 'loop-merge.mjs',
            'loop-measure.mjs', 'loop-run-state.mjs', 'loop-stamp.mjs', 'hours' ]
  i = 0

  while (i < names.length) {
    Fs.copyFileSync(Path.join(dirname(loopPath), names[ i ]), Path.join(dir, 'bin', names[ i ]))
    i += 1
  }

  Fs.mkdirSync(Path.join(dir, 'doc', 'loop'), { recursive: true })
  Fs.writeFileSync(Path.join(dir, 'doc', 'loop', 'queue.json'),
                   JSON.stringify({ schema: 1, items: [] }, null, 2) + '\n')
  // The clock and the supervisor records are untracked run state, as they are in
  // the real checkout, where `/out/` is ignored. A tracked one would make every
  // clock write dirty the tree, which is the coupling this design removes.
  Fs.writeFileSync(Path.join(dir, '.gitignore'),
                   'out/\nwt/\n.pre-push.stamp\n.pre-push.head\n')
  armClock(dir, liveRun())
  commit(dir, 'init', 'a.txt')
  git(dir, [ 'add', '.gitignore' ])
  git(dir, [ 'commit', '-qm', 'ignore the run state' ])
  // Commit the queue that was just written, rather than using `commit`, which
  // writes its own name into the file: that turned queue.json into the word
  // "queue", which no test noticed until one read the queue before writeRows.
  git(dir, [ 'add', 'doc/loop/queue.json' ])
  git(dir, [ 'commit', '-qm', 'queue' ])

  return dir
}

function lane
(dir, n) {
  return Path.join(dir, 'wt', 'bred-a' + n)
}

function withRepo
(cb) {
  return wrapper.bind(0, cb)
}

// The fixture's clock file. `Clock.path()` resolves from the module's own
// checkout, which in a test is the real worktree, so a test reads the fixture's
// file rather than asking the module -- `bin/hours` and `bin/loop.mjs` are run
// inside the fixture and resolve it correctly there.
function clockFile
(dir) {
  return Path.join(dir, 'out', 'loop', 'clock.json')
}

function armClock
(dir, run) {
  Fs.mkdirSync(Path.dirname(clockFile(dir)), { recursive: true })
  Fs.writeFileSync(clockFile(dir), JSON.stringify(run, null, 2) + '\n')
}

// `Clock.read` takes the queue shape it was written against; the file holds the
// run block itself, which is what `load` parses. Wrapped here so a test asserts on
// the file the tool wrote without needing the module's own `LOOP_ROOT`.
function readClock
(dir) {
  return Clock.read({ run: JSON.parse(Fs.readFileSync(clockFile(dir), 'utf8')) })
}

function liveRun
() {
  return { start: '2020-01-01T00:00:00Z',
           deadline: '2099-01-01T00:00:00Z',
           stopNew: '2099-01-01T00:00:00Z',
           state: 'active' }
}

// Returns the callback's result, which matters for an async test: discarding the
// promise deleted the scratch repo from under a test that had not finished (and a
// wrapper that returned early left the clock behind for the next one to read).
function wrapper
(cb) {
  let dir, res

  dir = repo()
  try {
    res = cb(dir)
  }
  catch (err) {
    Fs.rmSync(dir, { recursive: true, force: true })
    throw err
  }
  if ((res instanceof Promise) == false) {
    Fs.rmSync(dir, { recursive: true, force: true })
    return res
  }
  return res.finally(() => Fs.rmSync(dir, { recursive: true, force: true }))
}

function createsLanes
(dir) {
  let tip

  tip = git(dir, [ 'rev-parse', 'main' ])
  loop(dir, [ 'lanes-up' ])
  for (let n = 1; n <= 3; n += 1)
    equal(git(lane(dir, n), [ 'rev-parse', 'HEAD' ]), tip)
  equal(Fs.existsSync(Path.join(lane(dir, 1), 'a.txt')), true)
}

test('lanes-up', 'creates three lane worktrees at main', withRepo(createsLanes))

function resetsCleanLane
(dir) {
  let behind

  loop(dir, [ 'lanes-up' ])
  behind = commit(dir, 'later', 'b.txt')
  loop(dir, [ 'lanes-up' ])
  equal(git(lane(dir, 1), [ 'rev-parse', 'HEAD' ]), behind)
}

test('lanes-up', 'brings a clean lane that is behind main up to main', withRepo(resetsCleanLane))

function keepsUnmerged
(dir) {
  let work, out

  loop(dir, [ 'lanes-up' ])
  work = commit(lane(dir, 1), 'lane work', 'lane.txt')
  commit(dir, 'main moves', 'main.txt')
  out = loop(dir, [ 'lanes-up' ])

  equal(git(lane(dir, 1), [ 'rev-parse', 'HEAD' ]), work)
  equal(out.includes('unmerged commits; not reset'), true)
}

test('lanes-up', 'never resets a lane with an unmerged commit', withRepo(keepsUnmerged))

function keepsDirty
(dir) {
  let out

  loop(dir, [ 'lanes-up' ])
  Fs.writeFileSync(Path.join(lane(dir, 2), 'dirty.txt'), 'work\n')
  commit(dir, 'main moves', 'main.txt')
  out = loop(dir, [ 'lanes-up' ])

  equal(Fs.existsSync(Path.join(lane(dir, 2), 'dirty.txt')), true)
  equal(out.includes('dirty tree; not reset'), true)
}

test('lanes-up', 'never resets a lane with a dirty tree', withRepo(keepsDirty))

function namesLanes
(dir) {
  let out

  loop(dir, [ 'lanes-up' ])
  out = loop(dir, [ 'status' ])
  equal(out.includes('record     none'), true)
  equal(out.includes('bred-a1'), true)
}

test('status', 'names the lanes and says there is no round record', withRepo(namesLanes))

// A supervisor line and a worker table are what a *live* rig looks like. An old
// record printed that way reads as a run at a glance, which is what a session's
// first `status` describes: nine days of stale beats from a rig nobody started.
// Past an hour it is one line, with the date it stopped and where the log is.
function staleRunReadsAsNone
(dir) {
  let out, old

  old = new Date(Date.now() - (10 * 86400000)).toISOString()
  Fs.mkdirSync(Path.join(dir, 'out', 'loop'), { recursive: true })
  Fs.writeFileSync(Path.join(dir, 'out', 'loop', 'supervisor.json'),
                   JSON.stringify({ job: 'supervisor', at: old, workers: 3, step: 'stopped', why: '(end of run)' }) + '\n')
  Fs.writeFileSync(Path.join(dir, 'out', 'loop', 'worker-1.json'),
                   JSON.stringify({ job: 'worker-1', at: old, item: 'p1', step: 'work' }) + '\n')

  out = loop(dir, [ 'status' ])
  equal(out.includes('run        none; last supervisor stopped'), true, out)
  equal(out.includes('10d ago'), true, 'the age is in days, not hours: ' + out)
  equal(out.includes('worker-1'), false, 'no dead worker table: ' + out)
  equal(out.includes('log        '), true, 'it names the run log: ' + out)

  // A live record keeps the table it describes.
  RunState.beat(dir, 'supervisor', { workers: 2, running: 1, step: 'running' })
  out = loop(dir, [ 'status' ])
  equal(out.includes('supervisor alive'), true, 'a live rig still reads as one: ' + out)
}

test('status', 'reads an old supervisor record as no run, not as a stale one',
     withRepo(staleRunReadsAsNone))

// A clean stop is not an age: `bin/loop-run.mjs` beats `step: 'stopped'` on its
// way out, so for the next five minutes `live()` -- which asked only how old the
// beat was -- said the rig was up. `status` printed "supervisor alive 44s ago 3
// worker(s)" beside a worker table, while `bin/hours` (which asks `stopped`
// first, and is the command a person arms the clock against) said there was no
// run: two commands disagreeing about the same record. The stop is read as a
// stop, and both commands agree about it, which is the observable the row is
// about -- not the word `status` prints for a record that is not live.
function stoppedIsNotAlive
(dir) {
  let out

  loop(dir, [ 'lanes-up' ])
  Fs.mkdirSync(Path.join(dir, 'out', 'loop'), { recursive: true })
  Fs.writeFileSync(Path.join(dir, 'out', 'loop', 'supervisor.json'),
                   JSON.stringify({ job: 'supervisor',
                                    at: new Date().toISOString(),
                                    workers: 3,
                                    running: 0,
                                    step: 'stopped',
                                    rounds: 2 }) + '\n')

  out = loop(dir, [ 'status' ])
  equal(out.includes('supervisor alive'), false, 'a stopped run is not a live one: ' + out)
  equal(out.includes('supervisor STALE'), true, 'and it is not silently dropped: ' + out)

  out = loop(dir, [ 'drain' ])
  equal(out.includes('no live rig'), true, 'drain refuses to ask a stopped rig: ' + out)
  equal(Fs.existsSync(Path.join(dir, 'out', 'loop', 'drain')), false, 'and writes no request')

  equal(hours(dir, [ '8' ]).code, 0, 'hours agrees it may arm a new run')

  // The control: the same age, one word different, is a live rig again. Without
  // it this test would pass on a `live()` that returned 0 for everything.
  RunState.beat(dir, 'supervisor', { workers: 3, running: 2, step: 'running' })
  out = loop(dir, [ 'status' ])
  equal(out.includes('supervisor alive'), true, 'a running rig still reads as one: ' + out)
}

test('status', 'a cleanly stopped supervisor is not a live one', withRepo(stoppedIsNotAlive))

// `pick` refuses a lane whose worktree holds uncommitted work -- it says
// `skip lane a2: dirty: ...` -- so `status` has to say so too. Without it a lane
// that no worker can take prints the same `at main` line as a lane waiting for
// one, and the `dirty` row is the main checkout only: the reader counts a lane
// that is out of the rig. It is the same reason the lane line states unmerged
// work rather than leaving it to a commit subject.
function namesDirtyLane
(dir) {
  let out

  loop(dir, [ 'lanes-up' ])
  Fs.writeFileSync(Path.join(lane(dir, 2), 'dirty.txt'), 'work\n')
  out = loop(dir, [ 'status' ])

  equal(/bred-a2\s+at main\s+[0-9a-f]+.*dirty: \?\? dirty\.txt/.test(out), true,
        'the dirty lane names its path: ' + out)
  equal(/bred-a1\s+at main\s+[0-9a-f]+.*dirty:/.test(out), false,
        'a clean lane is not called dirty: ' + out)
  equal(out.includes('1 lane(s) out of pick'), true,
        'and says the lane is out of pick: ' + out)
}

test('status', 'names a lane whose worktree is dirty, the way pick refuses it',
     withRepo(namesDirtyLane))

// The `verify` row is the other question a supervisor asks: not "did a round
// record a tip" but "is this tree one the push gate ran the checks and the suite
// on". The stamp is the gate's own file, so the test writes what the gate writes
// and then moves main past it -- the state a worker rebases into.
function reportsVerify
(dir) {
  let out, head, stamp

  out = loop(dir, [ 'status' ])
  equal(out.includes('verify     never verified'), true, 'no stamp reads as never verified: ' + out)

  head = git(dir, [ 'rev-parse', 'HEAD' ])
  stamp = Stamp.key(dir)
  Fs.writeFileSync(Path.join(dir, '.pre-push.stamp'), stamp)
  Fs.writeFileSync(Path.join(dir, '.pre-push.head'), head + '\n')
  out = loop(dir, [ 'status' ])
  equal(out.includes('verify     green at ' + head.slice(0, 8)), true,
        'the stamped tree reads green: ' + out)

  // A doc-only edit is enough: the key covers the dirty set, not only HEAD.
  Fs.appendFileSync(Path.join(dir, 'a.txt'), 'dirty\n')
  out = loop(dir, [ 'status' ])
  equal(out.includes('unverified: the working tree differs'), true, 'a dirty tree reads unverified: ' + out)

  git(dir, [ 'checkout', '--', 'a.txt' ])
  commit(dir, 'later', 'b.txt')
  out = loop(dir, [ 'status' ])
  equal(out.includes('unverified: 1 commit(s) since ' + head.slice(0, 8)), true,
        'a commit after the stamp names how far main moved: ' + out)
}

test('status', 'says whether main is the tree the push gate verified', withRepo(reportsVerify))

// `drain` is the graceful stop, and the rig is usually started with `setsid` from
// a shell the person has since closed -- so it is a file request in `out/loop/`
// rather than a signal to a pid nobody can find. The command must write that file
// (a live supervisor picks it up), refuse to pretend it asked a rig that is not
// running, and be withdrawable, because a drain asked for by mistake otherwise
// stops a long run at its next exit.
function drainsARig
(dir) {
  let out

  // No supervisor record: there is no rig, so the command says so instead of
  // leaving a request that the *next* rig would honour on its first pass.
  out = loop(dir, [ 'drain' ])
  equal(out.includes('no live rig'), true, 'it refuses to drain nothing: ' + out)
  equal(Fs.existsSync(Path.join(dir, 'out', 'loop', 'drain')), false, 'and writes no request')

  RunState.beat(dir, 'supervisor', { workers: 3, running: 2, step: 'running' })
  out = loop(dir, [ 'drain' ])
  equal(out.includes('waiting for 2 worker(s)'), true, 'it names what it is waiting for: ' + out)
  equal(Fs.existsSync(Path.join(dir, 'out', 'loop', 'drain')), true, 'the request is on disk')

  out = loop(dir, [ 'drain', '--cancel' ])
  equal(out.includes('cancelled'), true, 'it can be withdrawn: ' + out)
  equal(Fs.existsSync(Path.join(dir, 'out', 'loop', 'drain')), false, 'and the file is gone')
}

test('status', 'drain asks a live rig and can be withdrawn', withRepo(drainsARig))

function countsSince
(dir) {
  let out, verified

  verified = git(dir, [ 'rev-parse', 'main' ])
  git(dir, [ 'commit', '-q', '--allow-empty', '-m', 'doc: round 1\n\nLoop-round: 1\nLoop-verify: ' + verified ])
  git(dir, [ 'commit', '-q', '--allow-empty', '-m', 'man: a lane commit\n\nLoop-item: p9' ])
  out = loop(dir, [ 'status' ])

  equal(out.includes(verified), true)
  equal(out.includes('1 lane commit(s) since the last record'), true)
}

// A queue or record commit is not an unrecorded round, which is what counting
// distance rather than substance used to report.
function docOnlyAfter
(dir) {
  let out, verified

  verified = git(dir, [ 'rev-parse', 'main' ])
  git(dir, [ 'commit', '-q', '--allow-empty', '-m', 'doc: round 1\n\nLoop-round: 1\nLoop-verify: ' + verified ])
  Fs.mkdirSync(Path.join(dir, 'doc'), { recursive: true })
  Fs.writeFileSync(Path.join(dir, 'doc', 'note.md'), 'x\n')
  git(dir, [ 'add', 'doc/note.md' ])
  git(dir, [ 'commit', '-qm', 'doc: a note' ])
  out = loop(dir, [ 'status' ])

  equal(out.includes('no lane commits since the last record'), true)
}

test('status', 'a doc-only commit after the record is not an unrecorded round', withRepo(docOnlyAfter))

test('status', 'counts the commits since the last Loop-verify trailer', withRepo(countsSince))

// One landed item is named by two commits: the lane's own, and the
// `loop: record <id>` commit `merge` writes so `settle` can derive the row from
// the log. `trailers()` concatenates every `Loop-item` trailer it finds, so the
// `items` line named each landed item twice -- and `check`, the only other
// reader, asks it with `includes`, which a duplicate cannot change. That is why
// the duplicate reached the one place a person looks and nothing else.
function itemsNamedOnce
(dir) {
  let ids, line, out

  git(dir, [ 'commit', '-q', '--allow-empty', '-m', 'man: a lane commit\n\nLoop-item: p9' ])
  git(dir, [ 'commit', '-q', '--allow-empty', '-m', 'loop: record p9\n\nLoop-item: p9' ])
  out = loop(dir, [ 'status' ])
  line = out.split('\n').find(l => l.startsWith('items '))
  equal(line == undefined, false, 'status prints the items line: ' + out)
  ids = line.trim().split(/\s+/).slice(1)
  equal(ids.filter(id => id == 'p9').length, 1, 'the items line names p9 once: ' + line)
}

test('status', 'names a landed item once, not once per commit that carries it', withRepo(itemsNamedOnce))

// `status --json` is read by a machine, so a torn document is not a cosmetic
// problem: the reader gets "Unterminated string in JSON" and no status at all.
// The shape of the bug is a large write and an early exit -- a real queue is
// 260KB, which no pipe buffer holds, so `main()` returns while most of the
// document is still queued and `process.exit()` throws the rest away. The test
// therefore has to be bigger than a pipe buffer and has to read through a pipe;
// parsing a file proves nothing, because a file write is synchronous.
function jsonSurvivesAPipe
(dir) {
  let out, q, i, parsed

  // Pad well past 64KiB: one long note would do it, but a queue is many rows,
  // and the per-row JSON is what a real queue is made of.
  q = []
  i = 0
  while (i < 400) {
    q.push(queueRow('p' + i, { status: 'done',
                               doneHash: 'abc1234',
                               notes: 'a note long enough to make the row real '.repeat(8) }))
    i += 1
  }
  writeRowsCommitted(dir, q)

  out = loop(dir, [ 'status', '--json' ])
  equal(out.length > 65536, true, 'the fixture is bigger than a pipe buffer, got ' + out.length)
  // The observable claim: the machine-readable status is machine-readable.
  parsed = JSON.parse(out)
  equal(Object.keys(parsed).includes('queue'), true)
  equal(parsed.queue.done.length, 400)
}

test('status', 'status --json survives a pipe larger than 64KiB', withRepo(jsonSurvivesAPipe))

function matchGlobs
() {
  equal(matches('js/wode*.mjs', 'js/wode-view.mjs'), true)
  equal(matches('js/wode*.mjs', 'js/wode.mjs'), true)
  equal(matches('js/wode*.mjs', 'js/view.mjs'), false)
  equal(matches('js/man.mjs', 'js/man.mjs'), true)
  equal(matches('js/man.mjs', 'js/man-parse.mjs'), false)
}

test('merge', 'a file-set pattern is a glob, not a prefix', matchGlobs)

function laneSetup
(dir, name, files) {
  let wt, branch, i

  branch = 'agent/bred-test1234-' + name
  wt = Path.join(dir, 'wt', 'bred-' + name)
  git(dir, [ 'worktree', 'add', '-b', branch, wt, 'main' ])
  i = 0

  while (i < files.length) {
    Fs.mkdirSync(Path.dirname(Path.join(wt, files[ i ])), { recursive: true })
    Fs.writeFileSync(Path.join(wt, files[ i ]), 'x\n')
    i += 1
  }

  git(wt, [ 'add' ].concat(files))
  git(wt, [ 'commit', '-qm', 'lane work' ])
  return { id: 'p1', lane: name, branch, files, proof: 'test -f allowed.js' }
}

function mergeOpts
(dir) {
  return { laneRoot: Path.join(dir, 'wt'), logDir: Path.join(dir, 'lo'), round: 1, timeoutMs: 30000 }
}

function mergesClean
(dir) {
  let row, res

  git(dir, [ 'branch', 'work', 'main' ])
  row = laneSetup(dir, 'a1', [ 'allowed.js', 'test/allowed.mjs' ])
  res = mergeOne(dir, row, 'work', mergeOpts(dir))

  equal(res.ok, 1, res.problems.join('; '))
  equal(git(dir, [ 'rev-parse', 'work' ]), git(dir, [ 'rev-parse', row.branch ]))
  equal(res.notes.includes('red: red'), true)
}

test('merge', 'a lane that is red at base and green after the rebase merges', withRepo(mergesClean))

function parksOutside
(dir) {
  let row, res, problems

  git(dir, [ 'branch', 'work', 'main' ])
  row = laneSetup(dir, 'a1', [ 'allowed.js', 'other.js' ])
  row.files = [ 'allowed.js' ]
  res = mergeOne(dir, row, 'work', mergeOpts(dir))
  problems = res.problems.join('; ')

  equal(res.parked, 1)
  equal(problems.includes('outside its file set: other.js'), true)
  equal(problems.includes('aborted'), true)
  equal(Fs.existsSync(Path.join(dir, 'lo', 'p1.patch')), true)
  equal(git(dir, [ 'rev-parse', 'work' ]), git(dir, [ 'rev-parse', 'main' ]))
}

test('merge', 'a file outside the queue row parks the lane and keeps a patch', withRepo(parksOutside))

function parksNotRed
(dir) {
  let row, res

  git(dir, [ 'branch', 'work', 'main' ])
  row = laneSetup(dir, 'a1', [ 'allowed.js', 'test/allowed.mjs' ])
  row.proof = 'true'
  res = mergeOne(dir, row, 'work', mergeOpts(dir))

  equal(res.parked, 1)
  equal(res.problems.join('; ').includes('not red'), true)
}

test('merge', 'a proof that passes at base is not a red and parks', withRepo(parksNotRed))

// The red gate checks the lane's test files out onto the base, so a row whose
// fix *is* the test file runs the fixed file at base and the proof passes there:
// p153's test-isolation defect, where the pin and the fix are one file. That is
// indistinguishable from a pin that never failed, so it parks unless the lane's
// commit names a reason in a `Loop-not-red:` trailer -- and the reason is
// required, because the override is a claim about code the gate cannot see.
function testOnlyNotRed
(dir) {
  let row, res, wt

  git(dir, [ 'branch', 'work', 'main' ])
  row = laneSetup(dir, 'a1', [ 'test/allowed.mjs' ])
  row.proof = 'test -f test/allowed.mjs'
  wt = Path.join(dir, 'wt', 'bred-a1')
  git(wt, [ 'commit', '--amend', '-qm',
            'test: bind the root at test time\n\nLoop-item: p1\n' +
            'Loop-not-red: the pin and the fix are the same file' ])
  res = mergeOne(dir, row, 'work', mergeOpts(dir))

  equal(res.ok, 1, res.problems.join('; '))
  equal(res.notes.some(n => n.includes('not red at base, accepted: the pin and the fix')),
        true, res.notes.join('; '))
  equal(git(dir, [ 'rev-parse', 'work' ]), git(dir, [ 'rev-parse', row.branch ]))
}

test('merge', 'a test-only row that is green at base merges with a not-red reason',
     withRepo(testOnlyNotRed))

function testOnlyNoReason
(dir) {
  let row, res, problems

  git(dir, [ 'branch', 'work', 'main' ])
  row = laneSetup(dir, 'a1', [ 'test/allowed.mjs' ])
  row.proof = 'test -f test/allowed.mjs'
  res = mergeOne(dir, row, 'work', mergeOpts(dir))
  problems = res.problems.join('; ')

  equal(res.parked, 1)
  equal(problems.includes('not red'), true)
  equal(problems.includes('Loop-not-red'), true, 'the park names the trailer that would accept it')
}

test('merge', 'a green base without a not-red reason parks and names the trailer',
     withRepo(testOnlyNoReason))

// The override is narrow on purpose: a lane that also changes code is a lane the
// gate *can* see, so a green base there is a real failure and no reason is
// accepted for it.
function notRedOutsideTests
(dir) {
  let row, res, wt

  git(dir, [ 'branch', 'work', 'main' ])
  row = laneSetup(dir, 'a1', [ 'allowed.js', 'test/allowed.mjs' ])
  row.proof = 'true'
  wt = Path.join(dir, 'wt', 'bred-a1')
  git(wt, [ 'commit', '--amend', '-qm',
            'fix: it works now\n\nLoop-item: p1\nLoop-not-red: trust me' ])
  res = mergeOne(dir, row, 'work', mergeOpts(dir))

  equal(res.parked, 1)
  equal(res.problems.join('; ').includes('only for a test-only change'), true)
}

test('merge', 'a not-red reason outside a test-only change still parks',
     withRepo(notRedOutsideTests))

// A lane can be parked more than once in one round -- two different items, or
// a retry after the patch was read. The aborted name is derived from the lane
// and the round, so the second park found it taken and the work stayed on the
// lane branch, where the next `lanes-up` could not tell it from a live lane.
function parksTwice
(dir) {
  let row, res, wt

  git(dir, [ 'branch', 'work', 'main' ])
  row = laneSetup(dir, 'a1', [ 'allowed.js', 'other.js' ])
  row.files = [ 'allowed.js' ]
  res = mergeOne(dir, row, 'work', mergeOpts(dir))
  equal(res.parked, 1, res.problems.join('; '))

  // The first park left a fresh lane branch at `work`; give it another change
  // outside the set and park that too.
  wt = Path.join(dir, 'wt', 'bred-a1')
  Fs.writeFileSync(Path.join(wt, 'other2.js'), 'y\n')
  git(wt, [ 'add', 'other2.js' ])
  git(wt, [ 'commit', '-qm', 'lane work again' ])
  res = mergeOne(dir, row, 'work', mergeOpts(dir))

  equal(res.parked, 1, res.problems.join('; '))
  equal(res.problems.join('; ').includes('could not park the branch'), false,
        'a second park still renames its branch: ' + res.problems.join('; '))
  equal(git(dir, [ 'rev-parse', '--verify', 'agent/bred-test1234-a1-r1-aborted' ]).length > 0, true,
        'the first aborted branch is kept')
  equal(Fs.existsSync(Path.join(dir, 'lo', 'p1.patch')), true)
}

test('merge', 'a second park of the same lane gets its own aborted name', withRepo(parksTwice))

function landsWork
(dir) {
  let row, res, tip

  row = laneSetup(dir, 'a2', [ 'b.js' ])
  tip = git(dir, [ 'rev-parse', row.branch ])
  git(dir, [ 'branch', 'work', tip ])
  res = land(dir, { work: 'work' })

  equal(res.ok, 1, res.why)
  equal(git(dir, [ 'rev-parse', 'main' ]), tip)
}

test('land', 'fast-forwards main to the integration branch', withRepo(landsWork))

function landRefuses
(dir) {
  let res

  git(dir, [ 'branch', 'work', 'main' ])
  commit(dir, 'main moves', 'm.txt')
  res = land(dir, { work: 'work' })

  equal(res.ok, 0)
  equal(res.why.includes('not an ancestor'), true)
}

test('land', 'refuses when main has moved off the integration branch', withRepo(landRefuses))

// `land` already allows a doc-only commit after the verified tip, because the
// loop writes its own record there. The other side has to answer the same way: a
// `loop: file` or `loop: note` commit moves main while a two-minute suite runs,
// and nothing in that commit is code the suite should have tested. Refusing it
// parks a green gate for a change no suite would ever see -- seven of ch203's
// runs died here.
function landFoldsDocOnlyMain
(dir) {
  let wt, verified, res

  wt = Path.join(dir, 'wt', 'bred-a8')
  git(dir, [ 'worktree', 'add', '-b', 'work', wt, 'main' ])
  commit(wt, 'the lane work', 'code.js')
  verified = git(wt, [ 'rev-parse', 'HEAD' ])
  commit(wt, 'the merge record', 'doc/loop/merges.jsonl')
  commit(dir, 'loop: file p9', 'doc/loop/note.md')
  res = land(dir, { work: 'work', verify: verified })

  equal(res.ok, 1, res.why)
  equal(git(dir, [ 'rev-parse', 'main' ]), git(dir, [ 'rev-parse', 'work' ]))
  equal(Fs.existsSync(Path.join(dir, 'code.js')), true, 'the lane work is on main')
  equal(Fs.existsSync(Path.join(dir, 'doc', 'loop', 'note.md')), true,
        'and so is the doc commit main made while the gate ran')
}

test('land', 'folds a doc-only advance of main into the branch instead of refusing',
     withRepo(landFoldsDocOnlyMain))

// The merge lock must cover the record and the fast-forward, not stop at the
// gate. It used to be released in a `finally` around the gate, so every worker
// waiting on it was guaranteed to cut its branch from a main that the holder's
// land was about to move -- and then park its own green gate. The record commit
// is the observable point: if the lock covers it, it covers `land` after it.
function mergeHoldsLockThroughLand
(dir) {
  let hook, seen, out, wt

  writeRowsCommitted(dir, [ queueRow('p1', { status: 'ready',
                                             files: [ 'allowed.js' ],
                                             proof: 'true' }) ])
  loop(dir, [ 'lanes-up' ])
  wt = lane(dir, 1)
  Fs.writeFileSync(Path.join(wt, 'allowed.js'), 'x\n')
  git(wt, [ 'add', 'allowed.js' ])
  git(wt, [ 'commit', '-qm', 'lane work\n\nLoop-item: p1' ])

  // `post-commit`, not `pre-commit`: the record commit is doc-only and therefore
  // `--no-verify` (the gate has nothing to say about one JSONL line, and the
  // scratch worktree has no node_modules to run it in). `--no-verify` skips
  // `pre-commit` and `commit-msg`; `post-commit` still runs, inside the commit,
  // which is the window this asserts on.
  hook = Path.join(dir, '.git', 'hooks', 'post-commit')
  Fs.writeFileSync(hook, [ '#!/bin/sh',
                           'if git show --name-only --format= HEAD | grep -qx doc/loop/merges.jsonl; then',
                           '  root=$(dirname "$(cd "$(git rev-parse --git-common-dir)" && pwd)")',
                           '  if [ -f "$BRED_WORKTREE_ROOT/bred-loop/round.lock" ]; then',
                           '    echo locked > "$root/lock-seen"',
                           '  else',
                           '    echo free > "$root/lock-seen"',
                           '  fi',
                           'fi',
                           'exit 0' ].join('\n') + '\n')
  Fs.chmodSync(hook, 0o755)

  loop(dir, [ 'pick', '--claim', '--n', '1' ])
  out = loop(dir, [ 'merge', 'p1', '--no-suite' ])
  equal(out.includes('landed'), true, out)

  seen = Fs.readFileSync(Path.join(dir, 'lock-seen'), 'utf8').trim()
  equal(seen, 'locked', 'the record and the land ran under the merge lock')
}

test('merge', 'holds the merge lock through the record and the landing',
     withRepo(mergeHoldsLockThroughLand))

// The one test that runs the CLI the way the loop does, because the two bugs
// the scratch run found were wiring, not logic: `round` never passed its lanes
// to the merge, and a bare `--no-suite` was read as missing its argument.
function cliRound
(dir) {
  let q, wt, out, tip, rec

  Fs.mkdirSync(Path.join(dir, 'doc', 'loop'), { recursive: true })
  Fs.writeFileSync(Path.join(dir, '.gitignore'), 'node_modules\next/*/lib\n')
  q = { schema: 1, items: [] }
  q.items.push({ id: 'p1', lane: 'a1', status: 'ready', title: 'smoke', files: [ 'allowed.js', 'test/allowed.mjs' ], proof: 'test -f allowed.js' })
  Fs.writeFileSync(Path.join(dir, 'doc', 'loop', 'queue.json'), JSON.stringify(q))
  git(dir, [ 'add', '-A' ])
  git(dir, [ 'commit', '-qm', 'queue' ])

  loop(dir, [ 'lanes-up' ])
  wt = Path.join(dir, 'wt', 'bred-a1')
  Fs.mkdirSync(Path.join(wt, 'test'), { recursive: true })
  Fs.writeFileSync(Path.join(wt, 'allowed.js'), 'x\n')
  Fs.writeFileSync(Path.join(wt, 'test', 'allowed.mjs'), 'x\n')
  git(wt, [ 'add', '-A' ])
  git(wt, [ 'commit', '-qm', 'lane work' ])

  out = loop(dir, [ 'round', '1', '--items', 'p1', '--no-suite' ])
  equal(out.includes('merged   p1'), true)
  tip = git(dir, [ 'rev-parse', 'loop/r1' ])
  equal(tip, git(dir, [ 'rev-parse', 'agent/bred-test1234-a1' ]))

  rec = Path.join(dir, 'rec')
  git(dir, [ 'worktree', 'add', '-q', rec, 'loop/r1' ])
  Fs.writeFileSync(Path.join(rec, 'round-1.md'), '# smoke\n')
  git(rec, [ 'add', '-A' ])
  git(rec, [ 'commit', '-qm', 'doc: round 1\n\nLoop-round: 1\nLoop-verify: ' + tip ])
  git(dir, [ 'worktree', 'remove', rec ])

  out = loop(dir, [ 'land', '1' ])
  equal(out.includes('landed'), true)
  equal(git(dir, [ 'rev-parse', 'main' ]), git(dir, [ 'rev-parse', 'loop/r1' ]))
}

test('round', 'merges, gates, records and lands one item through the CLI', withRepo(cliRound))

// The record lands after the tip it verified, so `land` must check both that
// the tip is this branch's ancestor and that nothing but docs came after it.
function landWrongTrailer
(dir) {
  let res, wt, other

  git(dir, [ 'branch', 'work', 'main' ])
  wt = Path.join(dir, 'wt', 'bred-a9')
  git(dir, [ 'worktree', 'add', '-b', 'other', wt, 'main' ])
  other = commit(wt, 'elsewhere', 'e.txt')
  res = land(dir, { work: 'work', verify: other })

  equal(res.ok, 0)
  equal(res.why.includes('not an ancestor'), true)
}

test('land', 'refuses a trailer whose tip the branch does not descend from', withRepo(landWrongTrailer))

function landCodeAfter
(dir) {
  let res, wt, verified

  verified = git(dir, [ 'rev-parse', 'main' ])
  wt = Path.join(dir, 'wt', 'bred-a8')
  git(dir, [ 'worktree', 'add', '-b', 'work', wt, 'main' ])
  commit(wt, 'code after the measurement', 'code.js')
  res = land(dir, { work: 'work', verify: verified })

  equal(res.ok, 0)
  equal(res.why.includes('more than doc/'), true)
}

test('land', 'refuses when code was committed after the verified tip', withRepo(landCodeAfter))

function roundWithPark
(dir) {
  let good, bad, res, opts

  good = laneSetup(dir, 'a1', [ 'allowed.js', 'test/allowed.mjs' ])
  bad = laneSetup(dir, 'a2', [ 'other.js' ])
  bad.files = [ 'allowed.js' ]
  opts = mergeOpts(dir)
  opts.lanes = [ good, bad ]
  opts.work = 'work'
  opts.suite = 0
  res = mergeRound(dir, opts)

  equal(res.merged.length, 1)
  equal(res.parked.length, 1)
  equal(res.ok, 1, res.problems.join('; '))
}

test('round', 'one parked lane does not make the round unlandable', withRepo(roundWithPark))

// A red suite at the integrated tip used to be a printed problem only:
// `mergeRound` pushed "suite failed at <tip>" into problems and still returned
// ok 1, so `merge <id>` printed the problem and fast-forwarded main in the same
// run (th40, seen landing ch127 on a tip with 15 failing). The tip is the gate,
// exactly as a failed proof is: a suite that fails there leaves the merge
// unlandable, the lane commit on its branch and the row open.
function suiteRedRefuses
(dir) {
  let row, res, opts

  // `suiteAt` provisions its verify worktree from the primary checkout, and a
  // missing node_modules is a provisioning failure rather than a red suite.
  Fs.mkdirSync(Path.join(dir, 'node_modules'))
  git(dir, [ 'branch', 'work', 'main' ])
  row = laneSetup(dir, 'a1', [ 'allowed.js', 'test/allowed.mjs' ])
  opts = mergeOpts(dir)
  opts.lanes = [ row ]
  opts.work = 'work'
  opts.suite = 'false'
  opts.check = 'true'
  res = mergeRound(dir, opts)

  equal(res.merged.length, 1, 'the lane itself passed its gate')
  equal(res.suite.ok, 0, 'the fake suite failed')
  equal(res.ok, 0, 'a red suite must not leave a landable merge')
  equal(res.problems.join('; ').includes('suite failed at'), true,
        'and the problem names the tip: ' + res.problems.join('; '))
}

// The override is a decision, so it has to be asked for and it has to be said
// in the record: `--allow-red-suite` is the only way a red tip lands.
function suiteRedAllowed
(dir) {
  let row, res, opts

  Fs.mkdirSync(Path.join(dir, 'node_modules'))
  git(dir, [ 'branch', 'work', 'main' ])
  row = laneSetup(dir, 'a1', [ 'allowed.js', 'test/allowed.mjs' ])
  opts = mergeOpts(dir)
  opts.lanes = [ row ]
  opts.work = 'work'
  opts.suite = 'false'
  opts.check = 'true'
  opts.allowRedSuite = 1
  res = mergeRound(dir, opts)

  equal(res.suite.ok, 0)
  equal(res.ok, 1, 'the operator override is the only way a red suite lands')
  equal(res.problems.join('; ').includes('allowed'), true,
        'and the override is printed with the failure: ' + res.problems.join('; '))
}

// th40's shape end to end: the lane's own proof is green, the suite at the tip
// is red, and `merge` must not print "landed" or move main. The fakes make the
// suite red without a real mocha: `npm test` fails, `npm run check` passes.
function mergeRedSuiteRefuses
(dir) {
  let fake, before, out, laneTip, path

  Fs.writeFileSync(Path.join(dir, '.gitignore'), 'node_modules\next/*/lib\n')
  Fs.mkdirSync(Path.join(dir, 'node_modules'))
  fake = Path.join(dir, 'fakebin')
  Fs.mkdirSync(fake)
  scriptFile(fake, 'npx', 'exit 1')
  scriptFile(fake, 'npm', 'case "$*" in *test*) exit 1 ;; esac; exit 0')
  path = fake + ':' + process.env.PATH

  writeRowsCommitted(dir, [ queueRow('p1', { status: 'ready',
                                             files: [ 'allowed.js', 'test/allowed.mjs' ],
                                             proof: 'test -f allowed.js' }) ])
  loop(dir, [ 'lanes-up' ])
  Fs.mkdirSync(Path.join(lane(dir, 1), 'test'), { recursive: true })
  Fs.writeFileSync(Path.join(lane(dir, 1), 'allowed.js'), 'x\n')
  Fs.writeFileSync(Path.join(lane(dir, 1), 'test', 'allowed.mjs'), 'x\n')
  git(lane(dir, 1), [ 'add', '-A' ])
  git(lane(dir, 1), [ 'commit', '-qm', 'lane work\n\nLoop-item: p1' ])
  laneTip = git(lane(dir, 1), [ 'rev-parse', 'HEAD' ])

  loop(dir, [ 'pick', '--claim', '--n', '1' ])
  before = git(dir, [ 'rev-parse', 'main' ])
  out = loopRaw(dir, [ 'merge', 'p1' ], { PATH: path })

  equal(out.status, 1, 'a red suite refuses the merge: ' + out.out)
  equal(out.out.includes('suite failed at'), true, 'and names the tip: ' + out.out)
  equal(out.out.includes('landed'), false, 'nothing is printed as landed')
  equal(git(dir, [ 'rev-parse', 'main' ]), before, 'main did not move')
  equal(queueOf(dir).items.filter(i => i.id == 'p1')[ 0 ].status, 'ready',
        'the row stays open for the next worker')
  equal(Claims.list(Path.join(dir, 'wt', 'bred-loop')).length, 0,
        'the claim is released on the refusal')

  // The override is explicit, and it is the only way this tip lands.
  loop(dir, [ 'pick', '--claim', '--n', '1' ])
  out = loopRaw(dir, [ 'merge', 'p1', '--allow-red-suite' ], { PATH: path })
  equal(out.status, 0, 'the operator override lands: ' + out.out)
  equal(out.out.includes('landed'), true, out.out)
  equal((git(dir, [ 'rev-parse', 'main' ]) == before) == 0, true, 'main moved')
  equal(git(dir, [ 'merge-base', '--is-ancestor', laneTip, 'main' ]) == '',
        true,
        'the lane tip is on main')
}

test('merge', 'a suite that fails at the integrated tip is not landable',
     withRepo(suiteRedRefuses))
test('merge', '--allow-red-suite is the operator override for a red tip',
     withRepo(suiteRedAllowed))
test('merge', 'a red suite at the integrated tip does not land',
     withRepo(mergeRedSuiteRefuses))

// A merge or round killed mid-flight leaves `round.lock` behind. `acquireRound`
// used `wx` and never asked whether the holder was alive, so every later merge
// refused with "a merge is already running" naming a pid nobody could act on.
// On the ten-hour run that wedged the whole rig, because unattended means nobody
// deletes the file by hand.
function runWithLock
(dir, pid) {
  let lock, res

  lock = Path.join(dir, 'wt', 'bred-loop', 'round.lock')
  Fs.mkdirSync(Path.dirname(lock), { recursive: true })
  Fs.writeFileSync(lock, JSON.stringify({ pid,
                                          host: Os.hostname(),
                                          round: 0,
                                          started: '2026-11-29T07:53:25.972Z' }))
  res = spawnSync('node', [ Path.join(dir, 'bin', 'loop.mjs'), 'round', '1' ],
                  { cwd: dir,
                    encoding: 'utf8',
                    env: { ...gitEnv(),
                           BRED_WORKTREE_ROOT: Path.join(dir, 'wt'),
                           BRED_WORKSPACE: 'test1234' } })
  return res
}

function roundTakesStaleLock
(dir) {
  let res

  // A pid that cannot exist: the lock records its holder, and liveness is the
  // only question that matters.
  res = runWithLock(dir, 999999)
  equal(res.stderr.includes('took over a stale lock'), true,
        'a dead holder is taken over, not waited on: ' + res.stderr)
  equal(res.stderr.includes('a round is already running'), false,
        'and the round is not refused for it')
}

test('round', 'a lock held by a dead pid is taken over', withRepo(roundTakesStaleLock))

// The other half: a live holder must still refuse, or two rounds run at once.
function roundRefusesLiveLock
(dir) {
  let res

  res = runWithLock(dir, process.pid)
  equal(res.stderr.includes('a round is already running'), true,
        'a live holder still blocks: ' + res.stderr)
}

test('round', 'a lock held by a live pid still refuses', withRepo(roundRefusesLiveLock))

function provisionsLib
(dir) {
  Fs.mkdirSync(Path.join(dir, 'lib'), { recursive: true })
  Fs.writeFileSync(Path.join(dir, 'lib', 'gen.mjs'), 'x\n')
  Fs.mkdirSync(Path.join(dir, 'scratch'), { recursive: true })
  provision(dir, Path.join(dir, 'scratch'))

  equal(Fs.existsSync(Path.join(dir, 'scratch', 'lib', 'gen.mjs')), true)
}

test('provision', 'copies the generated lib a fresh worktree lacks', withRepo(provisionsLib))

// lib/svg is the README's optional icon tree: a symlink the user makes by hand,
// pointing at all-the-icons.el. provision walked lib/ with copyFileSync, so a
// link to a directory died with EISDIR and a dangling one with ENOENT, and
// lanes-up stopped at the first lane -- leaving pick --claim no lane at all. A
// link is recreated as the same link, not copied through.
function provisionsLibLinks
(dir) {
  let scratch

  scratch = Path.join(dir, 'scratch')
  Fs.mkdirSync(Path.join(dir, 'lib', 'icons'), { recursive: true })
  Fs.writeFileSync(Path.join(dir, 'lib', 'icons', 'man.svg'), 'svg\n')
  Fs.symlinkSync('icons', Path.join(dir, 'lib', 'svg'))
  Fs.symlinkSync('nowhere', Path.join(dir, 'lib', 'gone'))
  Fs.mkdirSync(scratch, { recursive: true })
  provision(dir, scratch)

  equal(Fs.lstatSync(Path.join(scratch, 'lib', 'svg')).isSymbolicLink(), true,
        'a link to a directory is recreated as a link')
  equal(Fs.readlinkSync(Path.join(scratch, 'lib', 'svg')), Path.join(dir, 'lib', 'icons'),
        'pointing at the same target from the copy, not a relative path that dangles')
  equal(Fs.lstatSync(Path.join(scratch, 'lib', 'gone')).isSymbolicLink(), true,
        'a dangling link is reproduced, not followed')
  equal(Fs.readlinkSync(Path.join(scratch, 'lib', 'gone')), Path.join(dir, 'lib', 'nowhere'))
}

test('provision', 'recreates a lib symlink instead of copying through it',
     withRepo(provisionsLibLinks))

// The other half of th24: a path provision cannot write stopped `lanes-up` at
// the first lane, because provision threw and lanesUp has no catch. The lanes
// after it were never created, `pick` reported them as "no worktree", and the
// reason existed only in a stack trace. A part that cannot be provisioned is
// named and skipped; the parts after it still run, and the callers that run a
// suite refuse on the returned list.
function provisionReportsWithoutThrowing
(dir) {
  let problems, scratch

  // A directory in the primary that the lane already has as a plain file: the
  // copy cannot write inside it, and it cannot be swallowed into the next part.
  Fs.mkdirSync(Path.join(dir, 'lib', 'zd'), { recursive: true })
  Fs.writeFileSync(Path.join(dir, 'lib', 'zd', 'gen.mjs'), 'x\n')
  Fs.mkdirSync(Path.join(dir, 'ext', 'ex', 'lib'), { recursive: true })
  Fs.writeFileSync(Path.join(dir, 'ext', 'ex', 'lib', 'api.mjs'), 'y\n')
  scratch = Path.join(dir, 'scratch')
  Fs.mkdirSync(Path.join(scratch, 'lib'), { recursive: true })
  Fs.writeFileSync(Path.join(scratch, 'lib', 'zd'), 'not a directory\n')

  problems = provision(dir, scratch)

  equal(Array.isArray(problems), true, 'provision returns what it could not do')
  equal(problems.length, 1, 'one path failed, and it is reported once: ' +
        JSON.stringify(problems))
  equal(problems[ 0 ].includes(Path.join('lib', 'zd')), true,
        'the report names the path: ' + problems[ 0 ])
  equal(Fs.existsSync(Path.join(scratch, 'ext', 'ex', 'lib', 'api.mjs')), true,
        'the part after the failed one is still provisioned')
}

test('provision', 'reports a path it cannot write and provisions the rest',
     withRepo(provisionReportsWithoutThrowing))

// `git commit` runs the pre-commit hook, and bred's hook runs the suite, whose
// debug output is ~1.3 MB. execFileSync's 1 MB default killed the commit with
// ENOBUFS *after* the row was written, leaving doc/loop/queue.json staged: in
// the container the rig runs in, `file` could not commit at all.
function fileSurvivesAHugeHook
(dir) {
  let hook

  Fs.writeFileSync(Path.join(dir, '.git', 'payload.txt'), 'x'.repeat(2 * 1024 * 1024))
  hook = Path.join(dir, '.git', 'hooks', 'pre-commit')
  Fs.writeFileSync(hook, '#!/bin/sh\ncat ' + Path.join(dir, '.git', 'payload.txt') + '\n')
  Fs.chmodSync(hook, 0o755)
  loop(dir, [ 'file', '--title', 'a hook that prints the suite', '--files', 'a.txt' ])

  equal(git(dir, [ 'log', '-1', '--format=%s' ]).startsWith('loop: file '), true,
        'the row is committed, not left behind by a full pipe')
  equal(git(dir, [ 'diff', '--cached', '--name-only' ]), '',
        'nothing is left staged for the next worker to inherit')
}

test('file', 'survives a pre-commit hook that prints more than 1 MB',
     withRepo(fileSurvivesAHugeHook))

// th23 named `note` and `apply` as well as `file`, and only `file` was pinned.
// All three write the queue and then commit it through the same git() helper,
// so all three are the same defect: a 1 MB capture bound kills the commit with
// ENOBUFS after the edit is written, leaving doc/loop/queue.json staged. The
// pin is per command because each one used to open its own failing path, and
// the assertion is the observable one: the commit exists and the queue on disk
// carries the write.
function noteAndApplySurviveAHugeHook
(dir) {
  let hook

  writeRowsCommitted(dir, [ queueRow('p1', { status: 'ready', files: [ 'a.js' ], proof: 'test -f a.js' }) ])
  Fs.writeFileSync(Path.join(dir, '.git', 'payload.txt'), 'x'.repeat(2 * 1024 * 1024))
  hook = Path.join(dir, '.git', 'hooks', 'pre-commit')
  Fs.writeFileSync(hook, '#!/bin/sh\ncat ' + Path.join(dir, '.git', 'payload.txt') + '\n')
  Fs.chmodSync(hook, 0o755)

  loop(dir, [ 'note', 'p1', 'the paragraph the hook must not swallow' ])
  equal(git(dir, [ 'log', '-1', '--format=%s' ]), 'loop: note p1',
        'note commits the queue instead of dying in the hook')
  equal(queueOf(dir).items[ 0 ].note, 'the paragraph the hook must not swallow')
  equal(git(dir, [ 'diff', '--cached', '--name-only' ]), '',
        'note leaves nothing staged for the next worker')

  loop(dir, [ 'apply', proposals(dir, [ { id: 'p1', notes: 'applied under the hook' } ]) ])
  equal(git(dir, [ 'log', '-1', '--format=%s' ]), 'loop: apply 1 row',
        'apply commits the queue instead of dying in the hook')
  equal(queueOf(dir).items[ 0 ].notes, 'applied under the hook')
  equal(git(dir, [ 'diff', '--cached', '--name-only' ]), '',
        'apply leaves nothing staged for the next worker')
}

test('note', 'note and apply survive a hook that prints more than 1 MB',
     withRepo(noteAndApplySurviveAHugeHook))

// The hook can also *fail*. Bred's own hook runs `npm run check` and the fast
// suite, and either is red for reasons a queue write did not cause: a peer
// worker's merge in flight, or a container out of inotify instances (the five
// watch tests then fail while the queue is fine). The queue commit is doc only
// and cannot break code, so a red hook must not stop it. It did: the row stayed
// staged, and the next commit that swept the index put it on main inside
// somebody else's change -- live, the th31 row landed inside a peer's
// `loop: settle 1 merge` (37d6a3b8), and th30's note records the same failure
// for the watch rows.
function fileSurvivesAFailingHook
(dir) {
  let hook

  hook = Path.join(dir, '.git', 'hooks', 'pre-commit')
  Fs.writeFileSync(hook, '#!/bin/sh\nexit 1\n')
  Fs.chmodSync(hook, 0o755)
  loop(dir, [ 'file', '--title', 'a row the red hook must not strand', '--files', 'a.txt' ])

  equal(git(dir, [ 'log', '-1', '--format=%s' ]).startsWith('loop: file '), true,
        'the row is committed even when the hook fails')
  equal(git(dir, [ 'diff', '--cached', '--name-only' ]), '',
        'nothing is left staged for the next worker to inherit')
  equal(queueOf(dir).items.length, 1, 'the queue on disk carries the write')
  equal(queueOf(dir).items[ 0 ].title, 'a row the red hook must not strand')
}

test('file', 'a failing pre-commit hook does not strand the queue write',
     withRepo(fileSurvivesAFailingHook))

// A worker that times out leaves its commit on the lane, unmerged. Nothing then
// used it: the next worker's `pick` refused the lane as dirty, and its `merge`
// diffed `main..lane` -- including the stranded commit -- and parked its own item
// as "outside its file set". Eighteen turns of the ten-hour run went that way.
function carryRecordsACommit
(dir) {
  let carry

  loop(dir, [ 'lanes-up' ])
  Fs.writeFileSync(Path.join(lane(dir, 1), 'a.txt'), 'work a timed-out worker left\n')
  git(lane(dir, 1), [ 'add', 'a.txt' ])
  git(lane(dir, 1), [ 'commit', '-qm', 'the stranded fix' ])

  loop(dir, [ 'carry', '--worker', '7' ])
  carry = JSON.parse(Fs.readFileSync(Path.join(dir, 'out', 'loop', 'carry.json'), 'utf8'))
  equal(Boolean(carry.a1), true, 'the lane with a stranded commit is recorded: ' +
        JSON.stringify(carry))
  equal(carry.a1.kind, 'commit', 'as a commit, not a stash')
  equal(carry.a1.ref, 'agent/bred-test1234-a1', 'naming the branch it is on')
  equal(carry.a1.worker, '7', 'and which worker left it')
  // The commit must still be there: a carry records, it does not reset.
  equal(git(lane(dir, 1), [ 'log', '-1', '--format=%s' ]), 'the stranded fix')
}

test('carry', 'a stranded commit is recorded, not discarded', withRepo(carryRecordsACommit))

// The other shape: uncommitted work. `pick` refuses a dirty lane, so the carry has
// to make it clean without throwing the work away.
function carryStashesUncommitted
(dir) {
  let carry, dirt

  loop(dir, [ 'lanes-up' ])
  Fs.writeFileSync(Path.join(lane(dir, 2), 'a.txt'), 'half-written work\n')
  loop(dir, [ 'carry', '--worker', '9' ])
  carry = JSON.parse(Fs.readFileSync(Path.join(dir, 'out', 'loop', 'carry.json'), 'utf8'))
  equal(carry.a2.kind, 'stashed', 'uncommitted work is stashed: ' + JSON.stringify(carry.a2))
  dirt = git(lane(dir, 2), [ 'status', '--porcelain' ])
  equal(dirt, '', 'and the lane is clean, so pick can hand it out again')
  // Reachable, not merely deleted. The carry is a commit whose tree is the
  // stashed work, so it is read as a tree rather than as a stash entry (which
  // carries stash metadata a `commit-tree` does not).
  equal(git(lane(dir, 2), [ 'show', carry.a2.ref + ':a.txt' ]), 'half-written work',
        'the work is still recoverable from the carry branch')
}

test('carry', 'uncommitted work is stashed so the lane is usable again',
     withRepo(carryStashesUncommitted))

// And the point of recording it: the next worker is told, because a worker that is
// not told either redoes the work or parks its own merge for a diff it did not
// write.
function pickAnnouncesCarry
(dir) {
  let out

  // A row for a1, ready, so `pick --claim` has something to hand out.
  Fs.writeFileSync(Path.join(dir, '.gitignore'), 'node_modules\next/*/lib\nout/\n')
  writeRowsCommitted(dir, [ queueRow('p1', { status: 'ready',
                                             files: [ 'a.txt' ],
                                             proof: 'true' }) ])
  loop(dir, [ 'lanes-up' ])
  Fs.writeFileSync(Path.join(lane(dir, 1), 'a.txt'), 'stranded\n')
  git(lane(dir, 1), [ 'add', 'a.txt' ])
  git(lane(dir, 1), [ 'commit', '-qm', 'stranded' ])
  loop(dir, [ 'carry', '--worker', '3' ])
  out = loop(dir, [ 'pick', '--claim', '--n', '1' ])
  equal(out.includes('carry'), true, 'pick announces the carry: ' + out)
  equal(out.includes('Do not ignore it'), true, 'and says what to do about it')
}

test('carry', 'a worker is told what its lane inherited', withRepo(pickAnnouncesCarry))

// The lane's first open row is a guess; the commit's own `Loop-item:` trailer is
// the worker's statement of which item it was doing. When they disagree the
// trailer wins, or the next worker is told it inherited one item's commit while
// the row it is actually for says another -- and its own merge then parks for a
// diff it did not write.
function carryNamesTheTrailersItem
(dir) {
  let carry, out

  Fs.writeFileSync(Path.join(dir, '.gitignore'), 'node_modules\next/*/lib\nout/\n')
  writeRowsCommitted(dir, [ queueRow('p1', { status: 'ready',
                                             files: [ 'a.txt' ],
                                             proof: 'true' }),
                            queueRow('p2', { status: 'ready',
                                             files: [ 'a.txt' ],
                                             proof: 'true' }) ])
  loop(dir, [ 'lanes-up' ])
  Fs.writeFileSync(Path.join(lane(dir, 1), 'a.txt'), 'work for p2\n')
  git(lane(dir, 1), [ 'add', 'a.txt' ])
  git(lane(dir, 1), [ 'commit', '-qm', 'the fix\n\nLoop-item: p2' ])
  loop(dir, [ 'carry', '--worker', '5' ])
  carry = JSON.parse(Fs.readFileSync(Path.join(dir, 'out', 'loop', 'carry.json'), 'utf8'))
  equal(carry.a1.item, 'p2', 'the carry names the trailer, not the first open row: ' +
        JSON.stringify(carry.a1))
  out = loop(dir, [ 'pick', '--claim', '--n', '1' ])
  equal(out.includes('for p2 on this branch'), true,
        'and the worker is told the commit is for p2: ' + out)
}

test('carry', 'the commit\'s Loop-item trailer names the carry, not the first open row',
     withRepo(carryNamesTheTrailersItem))

// A carry describes a moment. Nothing used to clear the record, so an entry
// survived its work landing and the next worker was told to verify a commit that
// no longer existed -- worse than silence, because it sends them looking.
function carryIsConsumedOnce
(dir) {
  let carry, first, second, text

  Fs.writeFileSync(Path.join(dir, '.gitignore'), 'node_modules\next/*/lib\nout/\n')
  writeRowsCommitted(dir, [ queueRow('p1', { status: 'ready',
                                             files: [ 'a.txt' ],
                                             proof: 'true' }) ])
  loop(dir, [ 'lanes-up' ])
  Fs.writeFileSync(Path.join(lane(dir, 1), 'a.txt'), 'stranded\n')
  git(lane(dir, 1), [ 'add', 'a.txt' ])
  git(lane(dir, 1), [ 'commit', '-qm', 'stranded' ])
  loop(dir, [ 'carry', '--worker', '4' ])

  first = loop(dir, [ 'pick', '--claim', '--n', '1' ])
  equal(first.includes('a previous attempt left commit'), true,
        'the worker that inherits the lane is told: ' + first)
  carry = JSON.parse(Fs.readFileSync(Path.join(dir, 'out', 'loop', 'carry.json'), 'utf8'))
  equal(carry.a1, undefined, 'and the record is consumed by being announced')

  loop(dir, [ 'release', 'p1' ])
  second = spawnSync('node', [ Path.join(dir, 'bin', 'loop.mjs'), 'pick', '--claim', '--n', '1' ],
                     { cwd: dir,
                       encoding: 'utf8',
                       env: { ...gitEnv(),
                              BRED_WORKTREE_ROOT: Path.join(dir, 'wt'),
                              BRED_WORKSPACE: 'test1234' } })
  text = (second.stdout || '') + (second.stderr || '')
  equal(text.includes('a previous attempt left commit'), false,
        'the lane is not announced again: ' + text)
}

test('carry', 'a carry is consumed by the worker that inherits it',
     withRepo(carryIsConsumedOnce))

// The scary direction: a carry must recover *its own* worker's lane and never
// sweep. A bare sweep stashes every dirty lane, which includes a peer that is
// mid-write -- turning a recovery into data loss for a worker that was fine.
function carryOneLaneOnly
(dir) {
  let carry

  loop(dir, [ 'lanes-up' ])
  Fs.writeFileSync(Path.join(lane(dir, 1), 'a.txt'), 'worker 1 stranded this\n')
  Fs.writeFileSync(Path.join(lane(dir, 2), 'a.txt'), 'worker 2 is still writing this\n')
  loop(dir, [ 'carry', '--worker', '1', '--lane', 'a1' ])
  carry = JSON.parse(Fs.readFileSync(Path.join(dir, 'out', 'loop', 'carry.json'), 'utf8'))
  equal(Boolean(carry.a1), true, 'the named lane is recovered: ' + JSON.stringify(carry))
  equal(carry.a2, undefined, 'the other lane is not touched')
  equal(Fs.readFileSync(Path.join(lane(dir, 2), 'a.txt'), 'utf8'),
        'worker 2 is still writing this\n',
        'a peer mid-write keeps its edits')
}

test('carry', 'a carry is scoped to one lane, never a sweep', withRepo(carryOneLaneOnly))

// An expiry past due kills a lease whose pid is still alive; a fresh one keeps
// it. A dead pid is reaped regardless (see the dead-pid test below).
function leaseTtl
() {
  let dir

  dir = Fs.mkdtempSync(Path.join(Os.tmpdir(), 'bred-lease-'))
  try {
    let past, future

    past = new Date(Date.now() - 60000).toISOString()
    future = new Date(Date.now() + 3600000).toISOString()
    Claims.claim(dir, 'p1', { lane: 'a1', expires: past })
    equal(Claims.reap(dir, {}).removed.length, 1)
    Claims.claim(dir, 'p2', { lane: 'a1', expires: future })
    equal(Claims.reap(dir, {}).removed.length, 0)
    equal(Claims.list(dir).length, 1)
  }
  finally {
    Fs.rmSync(dir, { recursive: true, force: true })
  }
}

test('claim', 'an explicit expiry outranks a pid that has already exited', leaseTtl)

// The bug this test exists for, in its real shape: `bin/loop.mjs claim` writes
// a lease and exits. It used to record its own pid, so `live()` read that dead
// pid and `reap` destroyed a lease whose worker was still working.
//
// A claim made by a process that has exited must stay live for its ttl. The
// holder is the expiry, not a pid, so `claim` must not invent one.
function cliClaimSurvives
() {
  let dir

  dir = Fs.mkdtempSync(Path.join(Os.tmpdir(), 'bred-lease-'))
  try {
    let child, future, record

    // A child that claims and exits: exactly what the CLI is.
    future = new Date(Date.now() + 3600000).toISOString()
    child = spawnSync(process.execPath, [ '--input-type=module', '-e',
                                          'const C = await import(' +
                                          JSON.stringify(Path.join(dirname(loopPath), 'loop-claims.mjs')) +
                                          '); C.claim(' + JSON.stringify(dir) +
                                          ', "p1", { lane: "a1", expires: ' +
                                          JSON.stringify(future) + ' })' ]).pid
    record = Claims.list(dir)[ 0 ]
    equal(record.pid, undefined, 'a lease with no pid names its expiry')
    equal(Claims.live(record), 1, 'a lease whose claimer exited is still live')
    equal(Claims.reap(dir, {}).removed.length, 0, 'reap keeps it')
    equal(Claims.list(dir).length, 1)
    // A pid the caller really supplies still decides liveness.
    equal(Claims.live({ ...record, pid: child }), 0, 'an explicit dead pid is still dead')
  }
  finally {
    Fs.rmSync(dir, { recursive: true, force: true })
  }
}

test('claim', 'a lease whose claimer exited is live until its expiry', cliClaimSurvives)

// A dead lane's lease used to survive reap whenever its expiry was still in the
// future, so the item stayed blocked until the lane released it by hand. A pid
// that is really supplied is still the authority on this host; only another
// host's pid cannot be checked.
function deadPidReaped
() {
  let dir

  dir = Fs.mkdtempSync(Path.join(Os.tmpdir(), 'bred-lease-'))
  try {
    let child, future, record

    child = spawnSync('true')
    future = new Date(Date.now() + 3600000).toISOString()
    Claims.claim(dir, 'p1', { lane: 'a1',
                              pid: child.pid,
                              host: Os.hostname(),
                              expires: future })
    record = Claims.list(dir)[ 0 ]
    equal(Claims.live(record), 0, 'a dead pid is not live')
    equal(Claims.reap(dir, {}).removed.length, 1)
    equal(Claims.list(dir).length, 0)
  }
  finally {
    Fs.rmSync(dir, { recursive: true, force: true })
  }
}

test('claim', 'a dead pid is reaped even with a fresh expiry', deadPidReaped)

// The aggregate docs belong in the record commit; a dirty doc tree is refused
// rather than remembered. Seventeen rounds once sat uncommitted behind that.
function landDirtyDocs
(dir) {
  let res

  git(dir, [ 'branch', 'work', 'main' ])
  Fs.mkdirSync(Path.join(dir, 'doc'), { recursive: true })
  Fs.writeFileSync(Path.join(dir, 'doc', 'note.md'), 'x\n')
  res = land(dir, { work: 'work' })

  equal(res.ok, 0)
  equal(res.why.includes('doc/ is dirty'), true)
}

test('land', 'refuses while doc/ is dirty', withRepo(landDirtyDocs))

// A worker's prototype in the shared checkout is the other way a fast-forward
// is blocked: no lane owns it, and the ff either collides with it or sweeps it
// into somebody else's commit. The refusal names the file, because "somebody's
// work" is not actionable. Untracked scratch is not in the way, so it passes.
function landDirtyCode
(dir) {
  let res

  git(dir, [ 'branch', 'work', 'main' ])
  Fs.writeFileSync(Path.join(dir, 'a.txt'), 'prototype\n')
  res = land(dir, { work: 'work' })
  equal(res.ok, 0)
  equal(res.why.includes('uncommitted tracked changes'), true, res.why)
  equal(res.why.includes('a.txt'), true, res.why)

  git(dir, [ 'checkout', '--', 'a.txt' ])
  Fs.writeFileSync(Path.join(dir, 'scratch.txt'), 'x\n')
  res = land(dir, { work: 'work' })
  equal(res.ok, 1, 'an untracked file is not in the way: ' + res.why)
  Fs.rmSync(Path.join(dir, 'scratch.txt'))
}

test('land', 'refuses an uncommitted tracked change, but not untracked scratch', withRepo(landDirtyCode))

function checkFields
() {
  let q, problems

  q = { schema: 1, measures: { man: { budget: 300 } }, items: [] }
  q.items.push({ id: 'p1', status: 'ready', files: [ 'a' ], type: 'nonsense', area: 'man' })
  problems = Queue.check(q).join('; ')

  equal(problems.includes('unknown type nonsense'), true)
  equal(problems.includes('needs a budget and a population'), true)
}

test('check', 'a bad type and a measure without a population are problems', checkFields)

function checkNoArea
() {
  let q, problems

  q = { schema: 1, items: [] }
  q.items.push({ id: 'p1', status: 'ready', files: [ 'a' ] })
  problems = Queue.check(q).join('; ')

  equal(problems.includes('no area'), true)
}

test('check', 'an open item without an area is a problem', checkNoArea)

function historyPerArea
() {
  let dir

  dir = Fs.mkdtempSync(Path.join(Os.tmpdir(), 'bred-hist-'))
  try {
    let file

    file = Path.join(dir, 'history.jsonl')
    Measure.append(file, { area: 'man', tip: 'abc1234', corpus: { parsed: 1 } })
    Measure.append(file, { area: 'core', tip: 'abc1234', laws: 3 })

    equal(Measure.load(file).length, 2)
  }
  finally {
    Fs.rmSync(dir, { recursive: true, force: true })
  }
}

test('measure', 'one record per tip and area, not per tip', historyPerArea)

// The cadence: every area measured, and one area failing does not hide the
// others. The commands are scripts committed at the tip, because the measure
// runs in a worktree of that tip, not in the checkout.
function loopRaw
(dir, args, extra) {
  let res, env

  env = { ...gitEnv(), BRED_WORKTREE_ROOT: Path.join(dir, 'wt'), BRED_WORKSPACE: 'test1234' }
  Object.assign(env, extra || {})
  res = spawnSync('node', [ Path.join(dir, 'bin', 'loop.mjs') ].concat(args),
                  { cwd: dir, encoding: 'utf8', env })
  return { status: res.status, out: (res.stdout || '') + (res.stderr || '') }
}

function scriptFile
(dir, name, body) {
  Fs.writeFileSync(Path.join(dir, name), '#!/bin/sh\n' + body + '\n')
  Fs.chmodSync(Path.join(dir, name), 0o755)
}

function queueWithMeasures
(dir, measures) {
  let q

  Fs.mkdirSync(Path.join(dir, 'doc', 'loop'), { recursive: true })
  q = { schema: 1, measures, items: [] }
  Fs.writeFileSync(Path.join(dir, 'doc', 'loop', 'queue.json'), JSON.stringify(q, null, 2) + '\n')
  scriptFile(dir, 'good.sh', 'echo \'{"n": 1}\'')
  scriptFile(dir, 'slow.sh', 'sleep 5')
  git(dir, [ 'add', '-A' ])
  git(dir, [ 'commit', '-qm', 'measures' ])
}

function allAreas
(dir) {
  let out, history

  queueWithMeasures(dir, { good: { budget: 60, command: './good.sh' },
                           slow: { budget: 1, command: './slow.sh' } })
  out = loopRaw(dir, [ 'measure', '--area', 'all', '--tip', 'main' ])

  equal(out.status, 1)
  equal(out.out.includes('some areas failed'), true)
  history = Fs.readFileSync(Path.join(dir, 'doc', 'loop', 'history.jsonl'), 'utf8').trim()
  equal(history.split('\n').length, 1)
  equal(JSON.parse(history).area, 'good')
  equal(JSON.parse(history).tip, git(dir, [ 'rev-parse', 'HEAD' ]))
}

test('measure', 'every area runs, and one failing does not hide another', withRepo(allAreas))

// The clock is not a reminder: a run that starts a round after stopNew is
// lying about its deadline, and the 2026-11-25 run did exactly that.
function writeRun
(dir, run) {
  armClock(dir, run)
}

function pastRun
() {
  return { start: '2020-01-01T00:00:00Z',
           deadline: '2020-01-01T05:00:00Z',
           stopNew: '2020-01-01T04:00:00Z',
           state: 'active' }
}

function clockRefuses
(dir) {
  let res

  writeRun(dir, pastRun())
  res = loopRaw(dir, [ 'clock', '--can-start' ])
  equal(res.status, 1)
  equal(res.out.includes('can-start  0'), true)
  equal(res.out.includes('stopNew passed'), true)
}

function roundRefuses
(dir) {
  let res

  writeRun(dir, pastRun())
  res = loopRaw(dir, [ 'round', '9' ])
  equal(res.status, 1)
  equal(res.out.includes('round not started'), true)
}

function missingRefuses
(dir) {
  let res

  writeRun(dir, {})
  res = loopRaw(dir, [ 'round', '9' ])
  equal(res.status, 1)
  equal(res.out.includes('no run clock'), true)
}

// l2: a done hash must be the commit that did the work. Round 57 used a peer's
// grooming commit, which was on main while the fix sat on a lane branch that
// never merged; ancestry alone was happy. The commit's own diff must touch a
// file the row owns.
function doneQueue
(dir, touched) {
  let hash, q, row

  if (touched) {
    Fs.writeFileSync(Path.join(dir, 'work.txt'), 'x\n')
    git(dir, [ 'add', 'work.txt' ])
    git(dir, [ 'commit', '-qm', 'work\n\nLoop-item: p1' ])
  }
  hash = touched ? git(dir, [ 'rev-parse', 'HEAD' ]) : git(dir, [ 'rev-list', '--max-parents=0', 'HEAD' ])
  writeRun(dir, pastRun())
  row = { id: 'p1', area: 'man', lane: 'a1', type: 'fix', status: 'done', title: 'x', files: [ 'work.txt' ], proof: 'true', doneHash: hash }
  q = { schema: 1, run: pastRun(), items: [ row ] }
  Fs.writeFileSync(Path.join(dir, 'doc', 'loop', 'queue.json'), JSON.stringify(q, null, 2) + '\n')
}

function doneElsewhere
(dir) {
  let res

  doneQueue(dir, 0)
  res = loopRaw(dir, [ 'check' ])
  equal(res.status, 1)
  equal(res.out.includes('does not touch the item files'), true)
}

function doneTouches
(dir) {
  let res

  doneQueue(dir, 1)
  res = loopRaw(dir, [ 'check' ])
  equal(res.status, 0)
}

test('check', 'a done hash that touches none of the item files is a problem', withRepo(doneElsewhere))
test('check', 'a done hash that touches an item file is accepted', withRepo(doneTouches))

test('clock', 'clock --can-start exits 1 after stopNew', withRepo(clockRefuses))
test('clock', 'round refuses after stopNew instead of starting', withRepo(roundRefuses))
test('clock', 'round refuses when the run has no clock', withRepo(missingRefuses))

// `apply` is how a helper's proposals reach the queue: one validated write, so
// the scheduler never edits the JSON and a bad proposal leaves the file alone.

// Lanes are created from main, so the test's `.gitignore` and queue must be
// committed before `lanes-up` or every lane starts with uncommitted changes —
// which `lanes-up` correctly refuses to reset, and `pick --claim` refuses to
// hand over.
function writeRowsCommitted
(dir, items) {
  writeRows(dir, items)
  git(dir, [ 'add', '-A' ])
  git(dir, [ 'commit', '-qm', 'rows' ])
}

function writeRows
(dir, items) {
  let q

  q = { schema: 1,
        run: { start: '2020-01-01T00:00:00Z',
               deadline: '2099-01-01T00:00:00Z',
               stopNew: '2099-01-01T00:00:00Z',
               state: 'active' },
        items }
  Fs.mkdirSync(Path.join(dir, 'doc', 'loop'), { recursive: true })
  Fs.writeFileSync(Path.join(dir, 'doc', 'loop', 'queue.json'), JSON.stringify(q, null, 2) + '\n')
}

function queueRow
(id, patch) {
  let base

  base = { id, area: 'man', lane: 'a1', type: 'fix', status: 'next', title: 't', files: [ 'js/man-parse.mjs' ] }
  return Object.assign(base, patch)
}

function proposals
(dir, items) {
  Fs.writeFileSync(Path.join(dir, 'proposals.json'), JSON.stringify({ items }, null, 2) + '\n')
  return 'proposals.json'
}

function queueOf
(dir) {
  return JSON.parse(Fs.readFileSync(Path.join(dir, 'doc', 'loop', 'queue.json'), 'utf8'))
}

function appliesReady
(dir) {
  let one, q, res

  writeRows(dir, [ queueRow('p1') ])
  one = { id: 'p1', status: 'ready', files: [ 'js/man-parse.mjs', 'test/man-parse.mjs' ], proof: 'npx mocha --exit test/man-parse.mjs', notes: 'evidence' }
  res = loop(dir, [ 'apply', proposals(dir, [ one ]) ])
  equal(res.includes('applied  p1  ready'), true)
  q = queueOf(dir)
  equal(q.items[ 0 ].status, 'ready')
  equal(q.items[ 0 ].notes, 'evidence')
  equal(q.items[ 0 ].files.length, 2)
  equal(loop(dir, [ 'check' ]).includes('0 problem(s)'), true)
}

function applyRefusals
(dir) {
  let before, res

  writeRows(dir, [ queueRow('p1'), queueRow('d1', { status: 'done', doneHash: '1234567' }) ])
  before = Fs.readFileSync(Path.join(dir, 'doc', 'loop', 'queue.json'), 'utf8')

  res = loopRaw(dir, [ 'apply', proposals(dir, [ { id: 'nope', status: 'ready', proof: 'x' } ]) ])
  equal(res.status, 1)
  equal(res.out.includes('no such row'), true)

  res = loopRaw(dir, [ 'apply', proposals(dir, [ { id: 'd1', notes: 'x' } ]) ])
  equal(res.status, 1)
  equal(res.out.includes('done rows stay closed'), true)

  res = loopRaw(dir, [ 'apply', proposals(dir, [ { id: 'p1', status: 'ready' } ]) ])
  equal(res.status, 1)
  equal(res.out.includes('ready without a proof'), true)

  res = loopRaw(dir, [ 'apply', proposals(dir, [ { id: 'p1', files: [ '/abs' ] } ]) ])
  equal(res.status, 1)
  equal(res.out.includes('absolute file'), true)

  // A batch with one bad proposal writes none of them.
  res = loopRaw(dir, [ 'apply', proposals(dir, [ { id: 'p1', status: 'ready', proof: 'p' }, { id: 'p2', status: 'ready' } ]) ])
  equal(res.status, 1)
  equal(res.out.includes('nothing written'), true)

  equal(Fs.readFileSync(Path.join(dir, 'doc', 'loop', 'queue.json'), 'utf8'), before)
}

function appliesNew
(dir) {
  let one, q, res

  writeRows(dir, [])
  one = { id: 'p9', new: 1, area: 'man', lane: 'a1', type: 'fix', status: 'ready', title: 'new', files: [ 'js/man-parse.mjs' ], proof: 'npx mocha --exit test/man-parse.mjs' }
  res = loop(dir, [ 'apply', proposals(dir, [ one ]) ])
  q = queueOf(dir)
  equal(q.items.length, 1)
  equal(q.items[ 0 ].id, 'p9')
  equal(res.includes('applied  p9  ready'), true)

  res = loopRaw(dir, [ 'apply', proposals(dir, [ { id: 'p9', new: 1, title: 'again' } ]) ])
  equal(res.status, 1)
  equal(res.out.includes('row exists'), true)

  res = loopRaw(dir, [ 'apply', proposals(dir, [ { id: 'p10', title: 'no flag' } ]) ])
  equal(res.status, 1)
  equal(res.out.includes('no such row'), true)
}

function appliesView
(dir) {
  let file, one, text

  writeRows(dir, [ queueRow('p1') ])
  file = Path.join(dir, 'doc', 'Loop-queue.md')
  Fs.writeFileSync(file, '# Queue\n\n<!-- loop:queue -->\nold\n<!-- /loop:queue -->\n')
  one = { id: 'p1', status: 'ready', proof: 'npx mocha --exit test/man-parse.mjs' }
  loop(dir, [ 'apply', proposals(dir, [ one ]) ])
  text = Fs.readFileSync(file, 'utf8')
  equal(text.includes('old'), false)
  equal(text.includes('| p1 | man | a1 | ready |'), true)
}

test('apply', 'updates a row and keeps check clean', withRepo(appliesReady))
test('apply', 'refuses a bad proposal and writes nothing', withRepo(applyRefusals))
test('apply', 'creates a row only with new: 1 and a free id', withRepo(appliesNew))

// A worker's first step: pick one item and lease its lane. The rig's only
// atomic operation, because two workers must never share an item or a worktree.
function pickClaims
(dir) {
  let out, again

  Fs.writeFileSync(Path.join(dir, '.gitignore'), 'node_modules\next/*/lib\n')
  writeRowsCommitted(dir, [ queueRow('p1', { lane: 'a1', status: 'ready', files: [ 'one.js' ], proof: 'test -f one.js' }),
                            queueRow('p2', { lane: 'a2', status: 'ready', files: [ 'two.js' ], proof: 'test -f two.js' }) ])
  loop(dir, [ 'lanes-up' ])

  out = loop(dir, [ 'pick', '--claim', '--n', '1' ])
  equal(out.includes('claimed  '), true, out)
  equal(out.includes('lane a1'), true, out)
  equal(out.includes(Path.join(dir, 'wt', 'bred-a1')), true, 'names the worktree')
  equal(Claims.list(Path.join(dir, 'wt', 'bred-loop')).length, 1,
        'the claim is the lock, so the item cannot be taken twice')

  // The first item is leased, so a second pick must take the *other* one.
  again = loopRaw(dir, [ 'pick', '--claim', '--n', '2' ])
  equal(again.out.includes('claimed  p2'), true, 'the other item is free: ' + again.out)
  equal(again.out.includes('claimed  p1'), false, 'the leased item is not handed out again')
  equal(again.out.includes('lane a2'), true, again.out)
}

function pickClaimsTtl
(dir) {
  let claim, rec

  Fs.writeFileSync(Path.join(dir, '.gitignore'), 'node_modules\next/*/lib\n')
  writeRowsCommitted(dir, [ queueRow('p1', { lane: 'a1', status: 'ready' }) ])
  loop(dir, [ 'lanes-up' ])
  loop(dir, [ 'pick', '--claim', '--ttl', '17' ])
  claim = Claims.list(Path.join(dir, 'wt', 'bred-loop'))[ 0 ]
  equal(claim.pid, undefined, 'an agent has no pid to lease')
  rec = Date.parse(claim.expires) - Date.now()
  equal((rec > (16 * 60000)) && (rec <= (17 * 60000)), true, 'the ttl is what holds it')
}

function pickNothing
(dir) {
  let res

  Fs.writeFileSync(Path.join(dir, '.gitignore'), 'node_modules\next/*/lib\n')
  writeRowsCommitted(dir, [ queueRow('p1', { lane: 'a1', status: 'ready' }) ])
  loop(dir, [ 'lanes-up' ])
  loop(dir, [ 'pick', '--claim', '--n', '1' ])
  res = loopRaw(dir, [ 'pick', '--claim', '--n', '1' ])
  equal(res.status, 2, 'nothing available is exit 2, not a failure')
  equal(res.out.includes('nothing available'), true, res.out)
}

// A row the pick itself refused -- hot, dirty, overlap, landed -- vanished from
// the claim path: it printed the lane refusals and then "no ready item", so a
// worker read a queue with a candidate in it as empty and went looking for
// supply while the row sat on a free lane (th54). The reason must be named.
function pickClaimSaysWhyNothing
(dir) {
  let res

  Fs.writeFileSync(Path.join(dir, '.gitignore'), 'node_modules\next/*/lib\n')
  writeRowsCommitted(dir, [ queueRow('p1', { lane: 'a1', status: 'ready', files: [ 'one.js' ], proof: 'test -f one.js' }) ])
  // The hot rule is off when the window holds no loop commit at all: everything
  // recent then looks like somebody else's work. One loop commit makes the rule
  // honest, so the outside commit below is what makes one.js hot.
  Fs.writeFileSync(Path.join(dir, 'loop.txt'), 'a landing\n')
  git(dir, [ 'add', 'loop.txt' ])
  git(dir, [ 'commit', '-qm', 'loop: a landing\n\nLoop-item: p0' ])
  // A recent commit on the row's file with no loop trailer: by the hot rule this
  // is somebody else's work in flight, so the pick refuses the row.
  commit(dir, 'outside work', 'one.js')
  loop(dir, [ 'lanes-up' ])
  res = loopRaw(dir, [ 'pick', '--claim', '--n', '1' ])
  equal(res.status, 2, 'nothing available is exit 2, not a failure')
  equal(res.out.includes('skip  p1  hot'), true, 'the refused row and its reason are named: ' + res.out)
  equal(res.out.includes('no ready item'), false,
        'the queue held a candidate, so it is not an empty queue: ' + res.out)
}

test('pick --claim', 'names the reason a row was refused', withRepo(pickClaimSaysWhyNothing))

// The other half of the same answer: a queue with no open row at all is not a
// queue of refused rows. The claim path printed "every candidate was skipped"
// with no skip line above it, so a worker read the empty queue as a pick that
// had dropped something and went looking for the row it "skipped" (th55).
function pickClaimSaysEmpty
(dir) {
  let res

  Fs.writeFileSync(Path.join(dir, '.gitignore'), 'node_modules\next/*/lib\n')
  writeRowsCommitted(dir, [])
  loop(dir, [ 'lanes-up' ])
  res = loopRaw(dir, [ 'pick', '--claim', '--n', '1', '--ttl', '720', '--triage' ])
  equal(res.status, 2, 'nothing available is exit 2, not a failure')
  equal(res.out.includes('every candidate was skipped'), false,
        'nothing was skipped, so nothing may claim there was: ' + res.out)
  equal(res.out.includes('no open row'), true, 'names the empty queue: ' + res.out)
}

test('pick --claim', 'an empty queue is not a queue of skipped rows', withRepo(pickClaimSaysEmpty))

// `pick` without --claim is the operator's look at the queue, and a bare
// "nothing dispatchable" read the same whether the queue was empty or every row
// was one step short of ready. It names the counts it scanned now, scoped to
// --area like the pick itself.
function pickSaysWhyNothing
(dir) {
  let out

  writeRowsCommitted(dir, [ queueRow('p1', { status: 'next' }),
                            queueRow('p2', { status: 'triage', area: 'code' }),
                            queueRow('p3', { status: 'next', retracted: 'superseded' }) ])
  out = loop(dir, [ 'pick' ])
  equal(out.includes('nothing dispatchable: ready 0, next 1, triage 1'), true, out)
  equal(out.includes('--triage hands out'), true, 'it names what opens the next rows: ' + out)

  out = loop(dir, [ 'pick', '--area', 'man' ])
  equal(out.includes('ready 0, next 1, triage 0'), true, 'the counts follow --area: ' + out)

  writeRowsCommitted(dir, [ queueRow('p1', { status: 'ready', files: [ 'one.js' ], proof: 'test -f one.js' }) ])
  out = loop(dir, [ 'pick' ])
  equal(out.includes('nothing dispatchable'), false, 'a ready row is dispatched: ' + out)
}

// A lease whose holder is gone is dry rot: `live()` says dead, `laneFree` says
// the lane is free, and then `Claims.claim` refuses on the file the dead lease
// left behind, so `pick --claim` exits 2 and the row is unreachable forever.
// Nothing reaped it -- `reap` is a command, and `pick --claim`, the supervisor
// and the prompt rig never run it -- so the fix is for the admission path to
// reap its own lane's dead leases before it asks whether the lane is free.
//
// The lease must really die here, so the ttl is a fraction of a minute and the
// test waits it out. A stale pid is not used: the bug is the *expiry* path,
// which is the holder an agent has.
function pickReapsExpiredLease
(dir) {
  let claim, out

  Fs.writeFileSync(Path.join(dir, '.gitignore'), 'node_modules\next/*/lib\n')
  writeRowsCommitted(dir, [ queueRow('p1', { lane: 'a1', status: 'ready' }) ])
  loop(dir, [ 'lanes-up' ])
  // A lease that expires almost at once, and is not released: exactly what a
  // timed-out worker leaves. The ttl is minutes, so 0.01 is 600ms.
  loop(dir, [ 'claim', 'p1', '--lane', 'a1', '--ttl', '0.01' ])
  spawnSync('sleep', [ '1' ])
  claim = Claims.list(Path.join(dir, 'wt', 'bred-loop'))[ 0 ]
  equal(Claims.live(claim), 0, 'the lease is dead before the pick, so this is the expiry path')
  out = loopRaw(dir, [ 'pick', '--claim', '--n', '1' ])
  equal(out.status, 0, 'a dead lease does not hide its row: ' + out.out)
  equal(out.out.includes('claimed  p1'), true, out.out)
  equal(Claims.list(Path.join(dir, 'wt', 'bred-loop')).length, 1, 'one claim, not two')
  equal(Claims.list(Path.join(dir, 'wt', 'bred-loop'))[ 0 ].lane, 'a1')
}

// A crashed worker leaves edits behind. Handing that worktree to a new worker
// would make the new one commit them or fight them, so the lane is not free.
function pickSkipsDirty
(dir) {
  let res

  Fs.writeFileSync(Path.join(dir, '.gitignore'), 'node_modules\next/*/lib\n')
  writeRowsCommitted(dir, [ queueRow('p1', { lane: 'a1', status: 'ready' }) ])
  loop(dir, [ 'lanes-up' ])
  Fs.writeFileSync(Path.join(lane(dir, 1), 'left-behind.txt'), 'x\n')
  res = loopRaw(dir, [ 'pick', '--claim', '--n', '1' ])
  equal(res.status, 2, 'a dirty lane is not offered')
  equal(res.out.includes('dirty'), true, res.out)
  equal(res.out.includes('left-behind.txt'), true, 'it names the path')
}

// The provisioning links are not work, so a lane that only has those is clean.
// `provision` creates them as links, so the test writes *inside* the linked
// paths rather than creating them: a file under node_modules is provisioned, a
// file beside it is real work.
function pickIgnoresProvisioned
(dir) {
  let out, wt

  Fs.writeFileSync(Path.join(dir, '.gitignore'), 'node_modules\next/*/lib\n')
  writeRowsCommitted(dir, [ queueRow('p1', { lane: 'a1', status: 'ready' }) ])
  // `provision` needs the primary checkout to have node_modules to link to.
  Fs.mkdirSync(Path.join(dir, 'node_modules'), { recursive: true })
  loop(dir, [ 'lanes-up' ])
  wt = lane(dir, 1)
  Fs.writeFileSync(Path.join(wt, 'node_modules', 'junk.txt'), 'x\n')
  out = loopRaw(dir, [ 'pick', '--claim', '--n', '1' ])
  equal(out.out.includes('claimed  '), true, 'a file under node_modules is not dirt: ' + out.out)
}

test('pick --claim', 'ignores provisioned paths', withRepo(pickIgnoresProvisioned))

// And the other half of that rule: a file outside the provisioned paths in the
// same worktree is dirt, which is what makes the exclusion meaningful.
function pickSeesRealDirt
(dir) {
  let out

  Fs.writeFileSync(Path.join(dir, '.gitignore'), 'node_modules\next/*/lib\n')
  writeRowsCommitted(dir, [ queueRow('p1', { lane: 'a1', status: 'ready' }) ])
  loop(dir, [ 'lanes-up' ])
  Fs.writeFileSync(Path.join(lane(dir, 1), 'node_modules-mark.txt'), 'x\n')
  out = loopRaw(dir, [ 'pick', '--claim', '--n', '1' ])
  equal(out.status, 2, 'a file beside node_modules is dirt')
  equal(out.out.includes('dirty'), true, out.out)
}

test('pick --claim', 'a file outside the provisioned paths is still dirt', withRepo(pickSeesRealDirt))

// A triage row is work, but only when asked for: `--triage` lets a worker take
// a symptom and write its red test. Without it the same row is skipped, so an
// unattended run with nothing `ready` does not sit on a queue full of triage.
function pickTriage
(dir) {
  let out, res

  Fs.writeFileSync(Path.join(dir, '.gitignore'), 'node_modules\next/*/lib\n')
  writeRowsCommitted(dir, [ queueRow('p1', { lane: 'a1', status: 'triage', files: [ 'one.js' ] }) ])
  loop(dir, [ 'lanes-up' ])

  res = loopRaw(dir, [ 'pick', '--claim', '--n', '1' ])
  equal(res.status, 2, 'a triage row is not ready work: ' + res.out)
  out = loop(dir, [ 'pick', '--claim', '--n', '1', '--triage' ])
  equal(out.includes('claimed  p1'), true, out)
}

test('pick --claim', 'takes a triage row only with --triage', withRepo(pickTriage))

// A worker does not run in the container the run started in. `bin/codesh` mints
// a fresh workspace per container, so a worker's worktree root is empty until
// someone provisions it -- and nobody in the worker rig does: the supervisor
// spawns workers and settles, the prompt only points at `pick`, and `lanes-up`
// is a command a scheduler used to run. Every `pick --claim` in such a container
// therefore skipped a1-a3 as "no worktree at" and exited 2 while the queue held
// ready work, which reads as an empty queue for the whole run. The pick
// provisions the lane it is about to hand out, because it is the one command
// every worker runs.
function pickProvisionsLane
(dir) {
  let out

  Fs.writeFileSync(Path.join(dir, '.gitignore'), 'node_modules\next/*/lib\n')
  writeRowsCommitted(dir, [ queueRow('p1', { lane: 'a1', status: 'ready', files: [ 'a.txt' ], proof: 'true' }) ])
  equal(Fs.existsSync(lane(dir, 1)), false, 'the fixture starts with no lane worktree')

  out = loop(dir, [ 'pick', '--claim', '--n', '1' ])
  equal(out.includes('claimed  p1'), true, 'a worker with no lane is handed its work: ' + out)
  equal(Fs.existsSync(lane(dir, 1)), true, 'and the lane it was handed exists')
  equal(git(lane(dir, 1), [ 'rev-parse', 'HEAD' ]), git(dir, [ 'rev-parse', 'main' ]),
        'provisioned at main, like lanes-up leaves it')
  equal(Fs.existsSync(Path.join(lane(dir, 1), 'a.txt')), true, 'with the checkout there')
}

test('pick --claim', 'provisions the lane worktree no one created', withRepo(pickProvisionsLane))

// `--n` binds what is *taken*, not what is *looked at*. A worker on a queue whose
// first row sits on a lane another worker already leased must be handed the next
// row on a free lane, not told there is nothing: stopping the scan at `--n 1`
// made `pick` choose p1 on the leased lane, skip it, and exit 2 with p2 ready on
// a free lane. That is an idle rig with work queued, the failure this rig exists
// to remove.
function pickSkipsAHead
(dir) {
  let out, res

  Fs.writeFileSync(Path.join(dir, '.gitignore'), 'node_modules\next/*/lib\n')
  writeRowsCommitted(dir, [ queueRow('p1', { lane: 'a1', status: 'ready', files: [ 'one.js' ] }),
                            queueRow('p2', { lane: 'a2', status: 'ready', files: [ 'two.js' ] }) ])
  loop(dir, [ 'lanes-up' ])
  // a1 is busy with somebody else's work, a2 is free.
  loop(dir, [ 'claim', 'p1', '--lane', 'a1', '--ttl', '30' ])

  res = loopRaw(dir, [ 'pick', '--claim', '--n', '1' ])
  equal(res.status, 0, 'the free lane is offered: ' + res.out)
  equal(res.out.includes('claimed  p2'), true, 'p2 on the free lane, not "nothing available": ' + res.out)
  equal(res.out.includes('lane a2'), true, res.out)
  out = Claims.list(Path.join(dir, 'wt', 'bred-loop')).map(c => c.id).sort()
  equal(out.join(','), 'p1,p2', 'the busy lane keeps its own claim')
}

// And it must not turn `--n 1` into "take whatever is free": it takes one item
// and leaves the rest for the next worker.
function pickTakesOne
(dir) {
  let out

  Fs.writeFileSync(Path.join(dir, '.gitignore'), 'node_modules\next/*/lib\n')
  writeRowsCommitted(dir, [ queueRow('p1', { lane: 'a1', status: 'ready', files: [ 'one.js' ] }),
                            queueRow('p2', { lane: 'a2', status: 'ready', files: [ 'two.js' ] }) ])
  loop(dir, [ 'lanes-up' ])
  out = loop(dir, [ 'pick', '--claim', '--n', '1' ])
  equal(out.includes('claimed  p1'), true, out)
  equal(out.includes('claimed  p2'), false, 'one item, not one per free lane: ' + out)
  equal(Claims.list(Path.join(dir, 'wt', 'bred-loop')).length, 1, out)
}

// A crashed worker's dirt hides only its own lane; the rest of the queue is
// still work and the dirty lane is still named in the skip line.
function pickSkipsDirtySearch
(dir) {
  let res

  Fs.writeFileSync(Path.join(dir, '.gitignore'), 'node_modules\next/*/lib\n')
  writeRowsCommitted(dir, [ queueRow('p1', { lane: 'a1', status: 'ready', files: [ 'one.js' ] }),
                            queueRow('p2', { lane: 'a2', status: 'ready', files: [ 'two.js' ] }) ])
  loop(dir, [ 'lanes-up' ])
  Fs.writeFileSync(Path.join(lane(dir, 1), 'left-behind.txt'), 'x\n')
  res = loopRaw(dir, [ 'pick', '--claim', '--n', '1' ])
  equal(res.status, 0, 'a dirty a1 does not hide ready work on a2: ' + res.out)
  equal(res.out.includes('claimed  p2'), true, res.out)
  equal(res.out.includes('left-behind.txt'), true, 'the dirty lane is still named: ' + res.out)
}

// The same starvation one step harder: the busy lane's row and the free lane's
// row share a file. A row that cannot be dispatched must not reserve its files,
// or the free lane's ready work is dropped as an "overlap" and `pick --claim`
// exits 2 with work queued -- which is how this rig actually starved.
function pickSkipsAHeadOverlap
(dir) {
  let res

  Fs.writeFileSync(Path.join(dir, '.gitignore'), 'node_modules\next/*/lib\n')
  writeRowsCommitted(dir, [ queueRow('p1', { lane: 'a1', status: 'ready', files: [ 'shared.js' ] }),
                            queueRow('p2', { lane: 'a2', status: 'ready', files: [ 'shared.js' ] }) ])
  loop(dir, [ 'lanes-up' ])
  loop(dir, [ 'claim', 'p1', '--lane', 'a1', '--ttl', '30' ])

  res = loopRaw(dir, [ 'pick', '--claim', '--n', '1' ])
  equal(res.status, 0, 'the free lane is offered: ' + res.out)
  equal(res.out.includes('claimed  p2'), true,
        'p2 on the free lane, not an overlap with a row that cannot be taken: ' + res.out)
}

test('pick --claim', 'finds work on a free lane behind a taken row that shares its files',
     withRepo(pickSkipsAHeadOverlap))
test('pick --claim', 'finds work on a free lane behind a taken one', withRepo(pickSkipsAHead))
test('pick --claim', 'still takes only one item', withRepo(pickTakesOne))
test('pick --claim', 'finds work on a free lane behind a dirty one', withRepo(pickSkipsDirtySearch))
test('pick --claim', 'takes one item, leases its lane and prints the worktree', withRepo(pickClaims))
test('pick --claim', 'leases by ttl, because an agent has no pid', withRepo(pickClaimsTtl))
test('pick --claim', 'exits 2 when nothing is available', withRepo(pickNothing))
test('pick', 'says which counts left it nothing to dispatch', withRepo(pickSaysWhyNothing))
test('pick --claim', 'reaps an expired lease on its lane', withRepo(pickReapsExpiredLease))
// A worker the supervisor started can name its pid, and that is what makes its
// lease end when it does. Without it a killed worker holds its lane and its item
// out of `pick` for the whole ttl -- an hour of a third of the rig, read as
// "busy", which is how a supervisor ends up idle with work queued.
function pickClaimsPid
(dir) {
  let claim, env, out, pidFile

  Fs.writeFileSync(Path.join(dir, '.gitignore'), 'node_modules\next/*/lib\n')
  writeRowsCommitted(dir, [ queueRow('p1', { lane: 'a1', status: 'ready' }) ])
  loop(dir, [ 'lanes-up' ])

  // The supervisor writes the pid before the worker picks; `LOOP_WORKER` is how
  // the worker knows which file is its own.
  pidFile = Path.join(dir, 'out', 'loop', 'worker-1.pid')
  Fs.mkdirSync(Path.dirname(pidFile), { recursive: true })
  Fs.writeFileSync(pidFile, String(process.pid) + '\n')
  env = Object.assign({}, process.env,
                      { BRED_WORKTREE_ROOT: Path.join(dir, 'wt'),
                        BRED_WORKSPACE: 'test1234',
                        LOOP_WORKER: '1' })
  out = spawnSync('node', [ Path.join(dir, 'bin', 'loop.mjs'), 'pick', '--claim', '--n', '1' ],
                  { cwd: dir, encoding: 'utf8', env })
  equal(out.status, 0, out.stdout + out.stderr)

  claim = Claims.list(Path.join(dir, 'wt', 'bred-loop'))[ 0 ]
  equal(claim.pid, process.pid, 'the lease names the worker, so a dead worker dies with its lease')
  equal(Claims.live(claim), 1, 'a live pid holds it')

  // The other half of the rule: no pid file, no pid, and the ttl is the holder.
  Claims.release(Path.join(dir, 'wt', 'bred-loop'), 'p1')
  env = Object.assign({}, env, { LOOP_WORKER: '2' })
  out = spawnSync('node', [ Path.join(dir, 'bin', 'loop.mjs'), 'pick', '--claim', '--n', '1' ],
                  { cwd: dir, encoding: 'utf8', env })
  equal(out.status, 0, out.stdout + out.stderr)
  equal(Claims.list(Path.join(dir, 'wt', 'bred-loop'))[ 0 ].pid, undefined,
        'a worker without a recorded pid keeps the ttl, not a guessed pid')
}

test('pick --claim', 'names the worker\'s pid when the supervisor recorded one',
     withRepo(pickClaimsPid))

// The supervisor's records, in the shape `bin/loop-run.mjs` writes them: the
// heartbeat for a slot names the session running in it, and the slot's pid file
// names the process.
function supervisorWorker
(dir, n, sessionID, pid) {
  let run

  run = Path.join(dir, 'out', 'loop')
  Fs.mkdirSync(run, { recursive: true })
  Fs.writeFileSync(Path.join(run, 'worker-' + n + '.json'),
                   JSON.stringify({ job: 'worker-' + n, sessionID, step: 'working' }) + '\n')
  Fs.writeFileSync(Path.join(run, 'worker-' + n + '.pid'), String(pid) + '\n')
}

function waitDead
(pid) {
  let i

  i = 0
  while ((Claims.alive(pid) == 1) && (i < 200)) {
    spawnSync('sleep', [ '0.02' ])
    i += 1
  }
  return Claims.alive(pid) == 0
}

// A worker the supervisor started has no pid of its own to offer `pick`: the
// server runs every agent in one process, so the tool call's pid is the server's
// and `LOOP_WORKER` is not in the agent's environment. Its session id is, and
// the supervisor is the one party that knows which process runs that session.
// Without this, every worker the process rig started wrote a lease naming no
// holder, and a worker that exited kept its lane for the whole ttl -- twelve
// hours in the prompt rig -- while `pick` said the lane was busy and the run sat
// idle with work queued (th39: th31's finished commit on a3).
function pickNamesSessionPid
(dir) {
  let child

  Fs.writeFileSync(Path.join(dir, '.gitignore'), 'node_modules\next/*/lib\nout/\n')
  writeRowsCommitted(dir, [ queueRow('p1', { lane: 'a1', status: 'ready', files: [ 'a.txt' ], proof: 'true' }) ])
  loop(dir, [ 'lanes-up' ])
  // A process that outlives this pick, as the supervisor's `opencode run` does.
  child = spawn('sleep', [ '60' ])
  try {
    let claim, out

    supervisorWorker(dir, 1, 'ses_worker', child.pid)
    // A lease written the way a worker could write it before this fix: the
    // session is the only holder it names.
    Claims.claim(Path.join(dir, 'wt', 'bred-loop'), 'p1',
                 { lane: 'a1',
                   sessionID: 'ses_worker',
                   expires: new Date(Date.now() + (12 * 3600000)).toISOString() })

    out = loopRaw(dir, [ 'pick', '--claim', '--n', '1' ], { OPENCODE_SESSION_ID: 'ses_worker' })
    equal(out.status, 2, 'a live session still holds its lane: ' + out.out)

    child.kill('SIGKILL')
    equal(waitDead(child.pid), true, 'the worker process is gone')

    out = loopRaw(dir, [ 'pick', '--claim', '--n', '1' ], { OPENCODE_SESSION_ID: 'ses_worker' })
    equal(out.status, 0, 'a dead session does not hide its row: ' + out.out)
    equal(out.out.includes('reaped   p1'), true, 'and the reap names what it freed: ' + out.out)
    claim = Claims.list(Path.join(dir, 'wt', 'bred-loop'))[ 0 ]
    equal(claim.pid, child.pid, 'the lease names the dead worker, so it cannot read as live')
  }
  finally {
    child.kill('SIGKILL')
  }
}

test('pick --claim', 'names the pid of the session the supervisor runs',
     withRepo(pickNamesSessionPid))

// The other shape the supervisor publishes: its `sh -c` wrapper exports the
// worker's pid as `LOOP_WORKER_PID`. A pick that ignored it wrote a lease with
// no holder, which is the same dry rot by a different road.
function pickNamesExportedPid
(dir) {
  let claim, out, pid

  Fs.writeFileSync(Path.join(dir, '.gitignore'), 'node_modules\next/*/lib\nout/\n')
  writeRowsCommitted(dir, [ queueRow('p1', { lane: 'a1', status: 'ready', files: [ 'a.txt' ], proof: 'true' }) ])
  loop(dir, [ 'lanes-up' ])
  pid = spawnSync('true').pid
  out = loopRaw(dir, [ 'pick', '--claim', '--n', '1' ], { LOOP_WORKER_PID: String(pid) })
  equal(out.status, 0, out.out)
  claim = Claims.list(Path.join(dir, 'wt', 'bred-loop'))[ 0 ]
  equal(claim.pid, pid, 'the pid the supervisor exported is the holder the lease names')
}

test('pick --claim', 'names the pid the supervisor exported', withRepo(pickNamesExportedPid))

test('pick --claim', 'skips a lane a crashed worker left dirty', withRepo(pickSkipsDirty))

// A lane can be clean and unleased and still unusable, because a previous worker
// committed on it and timed out before its merge. `laneFree` asked the lease and
// the tree, not the branch, so the lane was handed to the next row -- whose merge
// then diffed `main..lane`, saw the stranded commit's files, and parked it as
// "outside its file set": a second item lost for work it never touched.
//
// The stranded commit names its item in `Loop-item:`, so the lane is usable for
// that row and no other. p2 is first in the queue, so a picker that ignores the
// branch hands out p2; the fix hands out p1, whose work is on the branch.
function pickReservesAheadLane
(dir) {
  let out

  Fs.writeFileSync(Path.join(dir, '.gitignore'), 'node_modules\next/*/lib\n')
  writeRowsCommitted(dir, [ queueRow('p2', { lane: 'a1',
                                             status: 'ready',
                                             files: [ 'js/other.mjs' ],
                                             proof: 'test -f js/other.mjs' }),
                            queueRow('p1', { lane: 'a1',
                                             status: 'ready',
                                             files: [ 'css/buffers.css' ],
                                             proof: 'test -f css/buffers.css' }) ])
  loop(dir, [ 'lanes-up' ])
  Fs.mkdirSync(Path.join(lane(dir, 1), 'css'), { recursive: true })
  Fs.writeFileSync(Path.join(lane(dir, 1), 'css', 'buffers.css'), 'x\n')
  git(lane(dir, 1), [ 'add', 'css/buffers.css' ])
  git(lane(dir, 1), [ 'commit', '-qm', 'stranded\n\nLoop-item: p1' ])

  out = loop(dir, [ 'pick', '--claim', '--n', '1' ])
  equal(out.includes('claimed  p1'), true,
        'the lane goes to the item whose commit is on it: ' + out)
  equal(out.includes('claimed  p2'), false,
        'the next row is not handed a diff it did not write: ' + out)
  equal(out.includes('unmerged commit'), true, 'and the reason names the branch: ' + out)
}

test('pick --claim', 'hands a lane ahead of main only to the item its commit names',
     withRepo(pickReservesAheadLane))

// The other shape: the stranded commit's row is finished (or was never in this
// queue). Nothing may take the lane, because any merge would be gated against a
// diff that item does not own.
function pickRefusesOrphanLane
(dir) {
  let res

  Fs.writeFileSync(Path.join(dir, '.gitignore'), 'node_modules\next/*/lib\n')
  writeRowsCommitted(dir, [ queueRow('p2', { lane: 'a1',
                                             status: 'ready',
                                             files: [ 'js/other.mjs' ],
                                             proof: 'test -f js/other.mjs' }) ])
  loop(dir, [ 'lanes-up' ])
  Fs.mkdirSync(Path.join(lane(dir, 1), 'css'), { recursive: true })
  Fs.writeFileSync(Path.join(lane(dir, 1), 'css', 'buffers.css'), 'x\n')
  git(lane(dir, 1), [ 'add', 'css/buffers.css' ])
  git(lane(dir, 1), [ 'commit', '-qm', 'orphan\n\nLoop-item: pz' ])

  res = loopRaw(dir, [ 'pick', '--claim', '--n', '1' ])
  equal(res.status, 2, 'a lane with an orphan commit is not work for p2: ' + res.out)
  equal(res.out.includes('unmerged commit for pz'), true, 'the reason names the item: ' + res.out)
}

test('pick --claim', 'refuses a lane whose stranded commit belongs to no open row',
     withRepo(pickRefusesOrphanLane))

// The same reservation, one step further on: the stranded commit's row was open
// when the worker started, then landed by another path, and the worker left a
// follow-up commit on the lane. The row is now `done`, so no pick can ever hand
// it out again -- and the branch is kept for it, so the lane is out for the rest
// of the run. `carry` records it and `lanes-up` keeps it; nothing clears it.
//
// The lane must become usable again without losing the commit: it is real work.
// `lanes-up` parks it on an aborted branch when its owner row can no longer be
// picked (the same park-not-reset rule every other stranded branch gets), so the
// next worker is handed the lane at main and the commit is reachable by name.
function lanesUpParksLaneDoneOwner
(dir) {
  let out, tip, parked

  Fs.writeFileSync(Path.join(dir, '.gitignore'), 'node_modules\next/*/lib\n')
  writeRowsCommitted(dir, [ queueRow('p2', { lane: 'a1',
                                             status: 'ready',
                                             files: [ 'js/other.mjs' ],
                                             proof: 'test -f js/other.mjs' }),
                            queueRow('p1', { lane: 'a1',
                                             status: 'done',
                                             doneHash: 'deadbeef',
                                             files: [ 'css/buffers.css' ],
                                             proof: 'test -f css/buffers.css' }) ])
  loop(dir, [ 'lanes-up' ])
  Fs.mkdirSync(Path.join(lane(dir, 1), 'css'), { recursive: true })
  Fs.writeFileSync(Path.join(lane(dir, 1), 'css', 'buffers.css'), 'x\n')
  git(lane(dir, 1), [ 'add', 'css/buffers.css' ])
  git(lane(dir, 1), [ 'commit', '-qm', 'stranded\n\nLoop-item: p1' ])
  tip = git(lane(dir, 1), [ 'rev-parse', 'HEAD' ])

  out = loop(dir, [ 'lanes-up' ])

  // The branch is parked, not deleted: the commit must still be reachable by name.
  parked = git(dir, [ 'branch', '--list', '*-aborted', '--format=%(refname:short)' ])
  equal(parked.length > 0, true, 'the lane with the stranded commit is parked: ' + out)
  equal(git(dir, [ 'rev-parse', parked.split('\n')[ 0 ] ]), tip,
        'the parked branch keeps the commit: ' + out)
  // And the lane is at main again, so the next worker can use it.
  equal(git(lane(dir, 1), [ 'rev-parse', 'HEAD' ]), git(dir, [ 'rev-parse', 'main' ]),
        'the lane is reset to main: ' + out)

  out = loop(dir, [ 'pick', '--claim', '--n', '1' ])
  equal(out.includes('claimed  p2'), true, 'and the lane is handed out again: ' + out)
}

test('lanes-up', 'parks a lane whose stranded commit names a row that is already done',
     withRepo(lanesUpParksLaneDoneOwner))

// The same shape with a row that is not `done`: a worker read its own row, found
// the note saying "superseded, do not merge this" or "already fixed, close it",
// and had no verb to retire it. The row stayed `triage`, so `pick --triage` kept
// handing it out, and the stranded commit kept its lane reserved to a row that
// could never take the commit off the branch.
//
// `retract` is the missing verb: status `retired` (a pick never opens it, and the
// row stays for the record) plus the reason, and a lane whose unmerged commit
// names a retired row is parked like one whose owner is done -- so the lane comes
// back into service and the commit stays reachable by name.
function retractRetires
(dir) {
  let out, parked, q, tip

  Fs.writeFileSync(Path.join(dir, '.gitignore'), 'node_modules\next/*/lib\n')
  writeRowsCommitted(dir, [ queueRow('p1', { lane: 'a1',
                                             status: 'triage',
                                             files: [ 'css/buffers.css' ] }),
                            queueRow('p2', { lane: 'a1',
                                             status: 'ready',
                                             files: [ 'js/other.mjs' ],
                                             proof: 'test -f js/other.mjs' }) ])
  loop(dir, [ 'lanes-up' ])
  Fs.mkdirSync(Path.join(lane(dir, 1), 'css'), { recursive: true })
  Fs.writeFileSync(Path.join(lane(dir, 1), 'css', 'buffers.css'), 'x\n')
  git(lane(dir, 1), [ 'add', 'css/buffers.css' ])
  git(lane(dir, 1), [ 'commit', '-qm', 'stranded\n\nLoop-item: p1' ])
  tip = git(lane(dir, 1), [ 'rev-parse', 'HEAD' ])

  out = loop(dir, [ 'retract', 'p1', '--why', 'fixed by p9' ])
  equal(out.includes('retracted p1'), true, 'the row is retired: ' + out)

  q = queueOf(dir)
  equal(q.items[ 0 ].status, 'retired', 'a retired row is not offered by any pick')
  equal(q.items[ 0 ].retracted, 'fixed by p9', 'the reason travels with the row')
  equal(q.items[ 0 ].notes.includes('RETRACTED: fixed by p9'), true,
        'and it is in the notes, where the next reader looks: ' + q.items[ 0 ].notes)
  equal(git(dir, [ 'status', '--porcelain', '--',
                   'doc/loop/queue.json', 'doc/Loop-queue.md' ]), '',
        'the queue write is committed, so the next merge does not die on it')

  out = loop(dir, [ 'pick', '--claim', '--n', '1' ])
  equal(out.includes('claimed  p2'), true, 'the lane comes back for the next row: ' + out)
  equal(out.includes('claimed  p1'), false, 'and the retired row is not offered: ' + out)
  parked = git(dir, [ 'branch', '--list', '*-aborted', '--format=%(refname:short)' ])
  equal(parked.length > 0, true, 'its stranded commit is parked, not lost: ' + out)
  equal(git(dir, [ 'rev-parse', parked.split('\n')[ 0 ] ]), tip,
        'the parked branch keeps the commit: ' + out)
  equal(git(lane(dir, 1), [ 'rev-parse', 'HEAD' ]), git(dir, [ 'rev-parse', 'main' ]),
        'the lane is at main again')
}

test('retract', 'retires a worker\'s own obsolete row and parks the lane it stranded',
     withRepo(retractRetires))

// Retiring a row is deciding that work must not land, so it is never a stranger's
// call: a live lease on the row makes it its holder's, unless the operator says
// `--force`.
function retractRefusesALiveClaim
(dir) {
  let res

  Fs.writeFileSync(Path.join(dir, '.gitignore'), 'node_modules\next/*/lib\n')
  writeRowsCommitted(dir, [ queueRow('p1', { lane: 'a1',
                                             status: 'triage',
                                             files: [ 'css/buffers.css' ] }) ])
  Claims.claim(Path.join(dir, 'wt', 'bred-loop'), 'p1',
               { lane: 'a1',
                 branch: 'agent/bred-test1234-a1',
                 sessionID: 'ses_someone_else',
                 host: Os.hostname(),
                 expires: new Date(Date.now() + 3600000).toISOString() })

  res = loopRaw(dir, [ 'retract', 'p1', '--why', 'superseded' ])
  equal(res.status, 1, 'a row another worker holds is not ours to retire: ' + res.out)
  equal(res.out.includes('is held'), true, 'the refusal names the holder: ' + res.out)
  equal(queueOf(dir).items[ 0 ].status, 'triage', 'and the row is untouched')

  res = loopRaw(dir, [ 'retract', 'p1', '--why', 'superseded', '--force' ])
  equal(res.status, 0, 'force is the operator\'s override: ' + res.out)
  equal(queueOf(dir).items[ 0 ].status, 'retired', 'and then the row is retired')
}

test('retract', 'refuses a row a live claim holds, unless forced',
     withRepo(retractRefusesALiveClaim))

// Three refusals that each cost the next reader something: a done row already has
// its record and cannot be "retired" again, an unknown id is a typo that would
// otherwise write a commit about nothing, and a retraction with no reason reads as
// "somebody decided" -- which the next worker cannot check.
function retractRefusals
(dir) {
  let res

  Fs.writeFileSync(Path.join(dir, '.gitignore'), 'node_modules\next/*/lib\n')
  writeRowsCommitted(dir, [ queueRow('p1', { lane: 'a1',
                                             status: 'done',
                                             doneHash: 'deadbeef' }),
                            queueRow('p2', { lane: 'a1', status: 'triage' }) ])

  res = loopRaw(dir, [ 'retract', 'p1', '--why', 'x' ])
  equal(res.status, 1, 'a done row is not retired: ' + res.out)
  equal(res.out.includes('is done'), true, 'the refusal says why: ' + res.out)

  res = loopRaw(dir, [ 'retract', 'px', '--why', 'x' ])
  equal(res.status, 1, 'an unknown id is refused: ' + res.out)
  equal(res.out.includes('no queue item'), true, 'and says what it did not find: ' + res.out)

  res = loopRaw(dir, [ 'retract', 'p2' ])
  equal(res.status, 1, 'a retraction wants a reason: ' + res.out)
  res = loopRaw(dir, [ 'retract', 'p2', '--why', '   ' ])
  equal(res.status, 1, 'a blank reason is no reason: ' + res.out)
  equal(queueOf(dir).items[ 1 ].status, 'triage', 'and none of the refusals touched the row')
}

test('retract', 'refuses a done row, an unknown id and a reasonless retraction',
     withRepo(retractRefusals))

// `merge <id>` is `round` for one lane: the same gate, one fast-forward, and the
// row marked with the lane's own hash.
function mergeOneItem
(dir) {
  let out, laneTip, hash, before

  Fs.writeFileSync(Path.join(dir, '.gitignore'), 'node_modules\next/*/lib\n')
  // A generated view, so a landed item must keep `check` from reporting drift.
  Fs.writeFileSync(Path.join(dir, 'doc', 'Loop-queue.md'),
                   '# Queue\n\n<!-- loop:queue -->\nold\n<!-- /loop:queue -->\n')
  writeRowsCommitted(dir, [ queueRow('p1', { status: 'ready', files: [ 'allowed.js', 'test/allowed.mjs' ], proof: 'test -f allowed.js' }) ])
  loop(dir, [ 'lanes-up' ])

  Fs.mkdirSync(Path.join(lane(dir, 1), 'test'), { recursive: true })
  Fs.writeFileSync(Path.join(lane(dir, 1), 'allowed.js'), 'x\n')
  Fs.writeFileSync(Path.join(lane(dir, 1), 'test', 'allowed.mjs'), 'x\n')
  git(lane(dir, 1), [ 'add', '-A' ])
  git(lane(dir, 1), [ 'commit', '-qm', 'lane work\n\nLoop-item: p1' ])
  laneTip = git(lane(dir, 1), [ 'rev-parse', 'HEAD' ])

  loop(dir, [ 'pick', '--claim', '--n', '1' ])
  before = git(dir, [ 'rev-parse', 'main' ])
  out = loop(dir, [ 'merge', 'p1', '--no-suite' ])
  equal(out.includes('merged   p1'), true, out)
  equal(out.includes('landed'), true, out)
  // main carries the lane's work plus the doc-only mark commit, so the lane tip
  // is an ancestor of main rather than main itself.
  equal(git(dir, [ 'merge-base', '--is-ancestor', laneTip, 'main' ]) == '', true,
        'the lane tip is on main')
  equal(git(dir, [ 'log', '--format=%s', laneTip + '..main' ]),
        'loop: record p1',
        'only the log commit follows: one fast-forward and a doc-only commit')

  // The landing is recorded in the log, not written to the queue: that is what
  // makes concurrent workers harmless, and what settle derives the queue from.
  equal(Fs.readFileSync(Path.join(dir, 'doc', 'loop', 'merges.jsonl'), 'utf8').includes('"id":"p1"'),
        true,
        'the merge is logged')
  equal(queueOf(dir).items.filter(i => i.id == 'p1')[ 0 ].status, 'ready',
        'the queue is untouched by a merge; settle owns it')
  equal(Claims.list(Path.join(dir, 'wt', 'bred-loop')).length, 0, 'the claim is released')

  // The assertion whose absence let a real bug through: main must actually move.
  equal((git(dir, [ 'rev-parse', 'main' ]) == before) == 0, true, 'main moved')

  // settle derives the queue, and the row must carry the lane's own commit —
  // a done hash has to be the commit that did the work, not main's.
  loop(dir, [ 'settle' ])
  hash = queueOf(dir).items.filter(i => i.id == 'p1')[ 0 ].doneHash
  equal(hash, laneTip.slice(0, 8), 'the row is marked with the lane hash, not main')

  // And check must be green, so a landed item does not leave the rig reporting
  // drift on the thing it just landed.
  equal(loop(dir, [ 'check' ]).includes('0 problem(s)'), true,
        'check is clean after settle: ' + loopRaw(dir, [ 'check' ]).out)
}

// th44: `land` folds a doc-only advance of main into the integration branch, and
// that rebase rewrites the lane's commit. `logMerge` read the hash off the lane
// branch before `land` ran, so a peer's `loop: note` -- or a `loop: file` --
// landing while the gate runs left a done hash that main does not contain, and
// `check` reported five landed rows as missing. The fold has to happen before the
// record is written, so the hash the row derives is the commit that landed.
//
// The proof is the move itself: red at base because the lane's file is absent,
// and on its green run it commits one doc-only file to main, the way a peer does
// while a two-minute suite runs.
function mergeRecordsTheLandedHash
(dir) {
  let out, laneTip, recorded, proof

  Fs.writeFileSync(Path.join(dir, '.gitignore'), 'node_modules\next/*/lib\n')
  Fs.writeFileSync(Path.join(dir, 'doc', 'Loop-queue.md'),
                   '# Queue\n\n<!-- loop:queue -->\nold\n<!-- /loop:queue -->\n')
  proof = 'test -f allowed.js && git -C ' + JSON.stringify(dir) + ' add doc/loop/peer.md && ' +
          'git -C ' + JSON.stringify(dir) + ' commit -qm "loop: file p9"'
  writeRowsCommitted(dir, [ queueRow('p1', { status: 'ready',
                                             files: [ 'allowed.js', 'test/allowed.mjs' ],
                                             proof }) ])
  // Untracked until the proof commits it, so the green gate is what moves main.
  Fs.writeFileSync(Path.join(dir, 'doc', 'loop', 'peer.md'), 'x\n')
  loop(dir, [ 'lanes-up' ])

  Fs.mkdirSync(Path.join(lane(dir, 1), 'test'), { recursive: true })
  Fs.writeFileSync(Path.join(lane(dir, 1), 'allowed.js'), 'x\n')
  Fs.writeFileSync(Path.join(lane(dir, 1), 'test', 'allowed.mjs'), 'x\n')
  git(lane(dir, 1), [ 'add', '-A' ])
  git(lane(dir, 1), [ 'commit', '-qm', 'lane work\n\nLoop-item: p1' ])
  laneTip = git(lane(dir, 1), [ 'rev-parse', 'HEAD' ])

  loop(dir, [ 'pick', '--claim', '--n', '1' ])
  out = loop(dir, [ 'merge', 'p1', '--no-suite' ])
  equal(out.includes('landed'), true, out)

  loop(dir, [ 'settle' ])
  recorded = queueOf(dir).items.filter(i => i.id == 'p1')[ 0 ].doneHash
  equal(loopRaw(dir, [ 'check' ]).out.includes('is not on main'), false,
        'check does not report the landed work as missing: ' + loopRaw(dir, [ 'check' ]).out)
  equal(git(dir, [ 'merge-base', '--is-ancestor', recorded, 'main' ]) == '', true,
        'the recorded hash is the commit that landed: ' + recorded)
  equal(recorded == laneTip.slice(0, 8), false,
        'the rebase rewrote the lane commit, so the row cannot name it')
  equal(loopRaw(dir, [ 'check' ]).out.includes('0 problem(s)'), true,
        'check is clean after settle: ' + loopRaw(dir, [ 'check' ]).out)
}

// The rows a fold cannot help -- a hash a merge recorded before the fold existed
// -- are still in merges.jsonl and on the row. Settle maps a recorded hash that
// is not on main to the commit whose patch it is: a rebase preserves the author
// date and the patch, so together they name the landing. This is the state main
// was in when th44 was filed (th42, ch211, ch213, ch215, ch216).
function settleMapsARebasedHash
(dir) {
  let side, twin, hash, rec

  Fs.writeFileSync(Path.join(dir, '.gitignore'), 'node_modules\next/*/lib\n')
  Fs.writeFileSync(Path.join(dir, 'doc', 'Loop-queue.md'),
                   '# Queue\n\n<!-- loop:queue -->\nold\n<!-- /loop:queue -->\n')
  // main gains one doc-only commit after the lane is cut -- the advance a land
  // folds in. The twin therefore has the same patch and author date as the lane
  // commit but a different parent, which is exactly what a rebase produces.
  commit(dir, 'loop: file p9', 'doc/loop/peer.md')
  git(dir, [ 'checkout', '-q', '-b', 'side', 'main~1' ])
  Fs.writeFileSync(Path.join(dir, 'work.js'), 'x\n')
  git(dir, [ 'add', 'work.js' ])
  git(dir, [ 'commit', '-qm', 'the lane work', '--date', '2020-01-01T00:00:00Z' ])
  side = git(dir, [ 'rev-parse', 'HEAD' ])
  git(dir, [ 'checkout', '-q', 'main' ])
  Fs.writeFileSync(Path.join(dir, 'work.js'), 'x\n')
  git(dir, [ 'add', 'work.js' ])
  git(dir, [ 'commit', '-qm', 'the lane work', '--date', '2020-01-01T00:00:00Z' ])
  twin = git(dir, [ 'rev-parse', 'HEAD' ])

  writeRowsCommitted(dir, [ queueRow('p1', { status: 'done',
                                             doneHash: side.slice(0, 8),
                                             files: [ 'work.js' ] }) ])
  rec = { id: 'p1', lane: 'a1', hash: side.slice(0, 8), tip: side }
  Fs.appendFileSync(Path.join(dir, 'doc', 'loop', 'merges.jsonl'),
                    JSON.stringify(rec) + '\n')
  git(dir, [ 'add', '-A' ])
  git(dir, [ 'commit', '-qm', 'the record' ])

  loop(dir, [ 'settle' ])
  hash = queueOf(dir).items.filter(i => i.id == 'p1')[ 0 ].doneHash
  equal(hash, twin.slice(0, 8), 'settle maps the recorded hash to the commit that landed')
  equal(loopRaw(dir, [ 'check' ]).out.includes('0 problem(s)'), true,
        'check is clean: ' + loopRaw(dir, [ 'check' ]).out)
}

// A triage row is a symptom filed before anyone knows how to prove it, so it has
// no `proof`; `pick --claim --triage` hands one out anyway, because writing the
// red test is the job that turns a symptom into an item. But the worker cannot
// promote the row afterwards: the queue is written by `settle` and `apply` in the
// canonical checkout, and both are closed to a worker sitting in a lane. So the
// row reached `merge` with no proof command, `merge` parked it, and every row
// `--triage` produced was a guaranteed park -- which the supervisor counts until
// it stops the run.
//
// The proof the worker wrote travels on the worker's own commit, as a trailer,
// because that is the durable thing the rig already trusts (`Loop-item:` names
// the row, and the done hash is that commit). It is deliberately narrow: it is
// read only when the row has no proof of its own, so a lane can never widen the
// gate it has to pass.
function mergeTriagesFromTrailer
(dir) {
  let out, laneTip, row, res

  Fs.writeFileSync(Path.join(dir, '.gitignore'), 'node_modules\next/*/lib\n')
  Fs.writeFileSync(Path.join(dir, 'doc', 'Loop-queue.md'),
                   '# Queue\n\n<!-- loop:queue -->\nold\n<!-- /loop:queue -->\n')
  writeRowsCommitted(dir, [ queueRow('t1', { status: 'triage',
                                             type: 'triage',
                                             files: [ 'allowed.js', 'test/allowed.mjs' ] }) ])
  equal(queueOf(dir).items[ 0 ].proof, undefined, 'a triage row starts with no proof')
  loop(dir, [ 'lanes-up' ])

  Fs.mkdirSync(Path.join(lane(dir, 1), 'test'), { recursive: true })
  Fs.writeFileSync(Path.join(lane(dir, 1), 'allowed.js'), 'x\n')
  Fs.writeFileSync(Path.join(lane(dir, 1), 'test', 'allowed.mjs'), 'x\n')
  git(lane(dir, 1), [ 'add', '-A' ])
  git(lane(dir, 1), [ 'commit', '-qm', 'the red test and the fix\n\nLoop-item: t1\nLoop-proof: test -f allowed.js' ])
  laneTip = git(lane(dir, 1), [ 'rev-parse', 'HEAD' ])

  // The picker hands out a triage row with no proof, and must say what to do
  // about it rather than print nothing where every other row prints a command.
  out = loop(dir, [ 'pick', '--claim', '--n', '1', '--triage' ])
  equal(out.includes('claimed  t1'), true, out)
  equal(out.includes('Loop-proof:'), true, 'the picker says how the proof is supplied: ' + out)

  out = loop(dir, [ 'merge', 't1', '--no-suite' ])
  equal(out.includes('merged   t1'), true, 'a triage row with a proof trailer merges: ' + out)
  equal(out.includes('landed'), true, out)
  equal(git(dir, [ 'merge-base', '--is-ancestor', laneTip, 'main' ]) == '', true,
        'the lane tip is on main')

  // The proof is the reason it merged, so the row must carry it afterwards: a
  // done row with no proof would leave the record unable to say how it was gated.
  loop(dir, [ 'settle' ])
  row = queueOf(dir).items.filter(i => i.id == 't1')[ 0 ]
  equal(row.status, 'done')
  equal(row.doneHash, laneTip.slice(0, 8), 'marked with the lane commit, not main')
  equal(row.proof, 'test -f allowed.js', 'the row keeps the proof the trailer named')

  // Without the trailer the same row still parks, and the message names what is
  // missing: the gate is the trailer, not a no-proof lane quietly passing. A
  // second lane, because a1's worktree has its own branch checked out.
  writeRowsCommitted(dir, [ queueRow('t1', { status: 'done', doneHash: laneTip.slice(0, 8) }),
                            queueRow('t2', { status: 'triage',
                                             lane: 'a2',
                                             type: 'triage',
                                             files: [ 'other.js', 'test/other.mjs' ] }) ])
  Fs.mkdirSync(Path.join(lane(dir, 2), 'test'), { recursive: true })
  Fs.writeFileSync(Path.join(lane(dir, 2), 'other.js'), 'y\n')
  Fs.writeFileSync(Path.join(lane(dir, 2), 'test', 'other.mjs'), 'y\n')
  git(lane(dir, 2), [ 'add', '-A' ])
  git(lane(dir, 2), [ 'commit', '-qm', 'no trailer\n\nLoop-item: t2' ])
  out = loop(dir, [ 'pick', '--claim', '--n', '1', '--triage' ])
  equal(out.includes('claimed  t2'), true, out)
  res = loopRaw(dir, [ 'merge', 't2', '--no-suite' ])
  equal(res.status, 1, res.out)
  equal(res.out.includes('parked'), true, 'a no-proof row with no trailer still parks: ' + res.out)
  equal(res.out.includes('Loop-proof:'), true, 'and says how to supply one: ' + res.out)
}

// And the other half of "narrow": a row that already has a proof keeps it. A
// lane must not be able to replace the gate it has to pass with one that passes
// at base, which the red gate would then park anyway -- so the assertion is that
// the row's own proof is what ran.
function mergeIgnoresTrailerOnReadyRow
(dir) {
  let row, res

  Fs.writeFileSync(Path.join(dir, '.gitignore'), 'node_modules\next/*/lib\n')
  writeRowsCommitted(dir, [ queueRow('p1', { status: 'ready',
                                             files: [ 'allowed.js', 'test/allowed.mjs' ],
                                             proof: 'test -f allowed.js' }) ])
  loop(dir, [ 'lanes-up' ])
  Fs.mkdirSync(Path.join(lane(dir, 1), 'test'), { recursive: true })
  Fs.writeFileSync(Path.join(lane(dir, 1), 'allowed.js'), 'x\n')
  Fs.writeFileSync(Path.join(lane(dir, 1), 'test', 'allowed.mjs'), 'x\n')
  git(lane(dir, 1), [ 'add', '-A' ])
  // `true` names a proof that passes at base. If the trailer were honoured on a
  // ready row, this lane would merge; the row's own proof is red at base, so it
  // must merge on that instead.
  git(lane(dir, 1), [ 'commit', '-qm', 'lane work\n\nLoop-item: p1\nLoop-proof: true' ])
  loop(dir, [ 'pick', '--claim', '--n', '1' ])
  res = loopRaw(dir, [ 'merge', 'p1', '--no-suite' ])
  equal(res.out.includes('merged   p1'), true, 'the row\'s own proof is used: ' + res.out)
  equal(res.out.includes('red: red'), true, 'which is red at base, not the trailer\'s `true`: ' + res.out)
  row = queueOf(dir).items.filter(i => i.id == 'p1')[ 0 ]
  equal(row.proof, 'test -f allowed.js', 'and the row keeps the proof it had')
}

test('merge', 'a triage row merges on the proof its commit names', withRepo(mergeTriagesFromTrailer))
test('merge', 'a ready row keeps its own proof, whatever its commit says',
     withRepo(mergeIgnoresTrailerOnReadyRow))

// A merge without a lease would touch a worktree nobody holds — the exact thing
// the claim exists to make impossible.
function mergeNeedsClaim
(dir) {
  let res

  writeRows(dir, [ queueRow('p1', { lane: 'a1', status: 'ready' }) ])
  loop(dir, [ 'lanes-up' ])
  res = loopRaw(dir, [ 'merge', 'p1', '--no-suite' ])
  equal(res.status, 1)
  equal(res.out.includes('no live claim'), true, res.out)
}

function mergeWrongLane
(dir) {
  let res

  writeRows(dir, [ queueRow('p1', { lane: 'a1', status: 'ready' }) ])
  loop(dir, [ 'lanes-up' ])
  loop(dir, [ 'claim', 'p1', '--lane', 'a2', '--ttl', '10' ])
  res = loopRaw(dir, [ 'merge', 'p1', '--no-suite' ])
  equal(res.status, 1)
  equal(res.out.includes('claims on lane a2') || res.out.includes('claimed on lane a2'), true, res.out)
}

// `root` is resolved from the script, so a worker running merge from its lane
// would fast-forward the LANE branch while printing "landed": main keeps no
// work, the row stays ready, and the worker cannot tell. This is the guard.
function mergeFromLane
(dir) {
  let before, env, res

  Fs.writeFileSync(Path.join(dir, '.gitignore'), 'node_modules\next/*/lib\n')
  writeRowsCommitted(dir, [ queueRow('p1', { status: 'ready', files: [ 'allowed.js' ], proof: 'test -f allowed.js' }) ])
  loop(dir, [ 'lanes-up' ])
  Fs.writeFileSync(Path.join(lane(dir, 1), 'allowed.js'), 'x\n')
  git(lane(dir, 1), [ 'add', '-A' ])
  git(lane(dir, 1), [ 'commit', '-qm', 'lane work\n\nLoop-item: p1' ])
  loop(dir, [ 'pick', '--claim', '--n', '1' ])
  before = git(dir, [ 'rev-parse', 'main' ])

  // Run the tool from the lane worktree, the way a worker would.
  env = { ...gitEnv(), BRED_WORKTREE_ROOT: Path.join(dir, 'wt'), BRED_WORKSPACE: 'test1234' }
  res = spawnSync('./bin/loop.mjs', [ 'merge', 'p1', '--no-suite' ],
                  { cwd: lane(dir, 1), encoding: 'utf8', env })
  equal(res.status, 1, 'a merge from a lane is refused: ' + res.stdout + res.stderr)
  equal((res.stdout + res.stderr).includes('main checkout'), true, 'and says why')
  equal(git(dir, [ 'rev-parse', 'main' ]), before, 'main did not move')
  equal(queueOf(dir).items.filter(i => i.id == 'p1')[ 0 ].status, 'ready', 'the row is untouched')
}

// settle is the only thing that writes the queue from a merge, so it must be
// safe to run any number of times and after a crash: that is what lets workers
// append to a log instead of contending for one JSON file.
function settleIdempotent
(dir) {
  let first, second, rows

  Fs.writeFileSync(Path.join(dir, '.gitignore'), 'node_modules\next/*/lib\n')
  writeRowsCommitted(dir, [ queueRow('p1', { status: 'ready', files: [ 'a.js' ] }),
                            queueRow('p2', { status: 'ready', lane: 'a2', files: [ 'b.js' ] }) ])
  Fs.writeFileSync(Path.join(dir, 'doc', 'loop', 'merges.jsonl'),
                   JSON.stringify({ id: 'p1', lane: 'a1', hash: 'abc1234' }) + '\n' +
                   JSON.stringify({ id: 'p2', lane: 'a2', hash: 'def5678', already: 1 }) + '\n')
  git(dir, [ 'add', '-A' ])
  git(dir, [ 'commit', '-qm', 'log' ])

  first = loop(dir, [ 'settle' ])
  equal(first.includes('applied 2 of 2'), true, first)
  rows = queueOf(dir).items
  equal(rows.filter(i => i.id == 'p1')[ 0 ].doneHash, 'abc1234')
  equal(rows.filter(i => i.id == 'p2')[ 0 ].note.includes('already integrated'), true,
        'an already-integrated merge says so in the row')

  // Twice is a no-op, which is what makes a crash between merge and settle safe.
  second = loop(dir, [ 'settle' ])
  equal(second.includes('0 to apply'), true, second)
  equal(queueOf(dir).items.filter(i => i.id == 'p1')[ 0 ].doneHash, 'abc1234')
}

// A half-written line (a worker killed mid-append) must not stop settle: the
// records are appended without coordination, so a torn line is expected.
function settleTornLine
(dir) {
  let out

  writeRowsCommitted(dir, [ queueRow('p1', { status: 'ready', files: [ 'a.js' ] }) ])
  Fs.writeFileSync(Path.join(dir, 'doc', 'loop', 'merges.jsonl'),
                   '{"id":"p1","lane":"a1","hash":"abc1234"}\n{"id":"p2","la')
  git(dir, [ 'add', '-A' ])
  git(dir, [ 'commit', '-qm', 'log' ])
  out = loop(dir, [ 'settle' ])
  equal(out.includes('applied 1 of 1'), true, 'the good line is applied: ' + out)
  equal(queueOf(dir).items.filter(i => i.id == 'p1')[ 0 ].doneHash, 'abc1234')
}

function noteWrites
(dir) {
  let out

  writeRowsCommitted(dir, [ queueRow('p1', { status: 'ready', files: [ 'a.js' ] }) ])
  out = loop(dir, [ 'note', 'p1', 'the task line was slanted; the mark now has its own span' ])
  equal(out.includes('noted'), true, out)
  equal(queueOf(dir).items.filter(i => i.id == 'p1')[ 0 ].note,
        'the task line was slanted; the mark now has its own span')
}

// The test whose absence let the second blocker through: a worker that does a
// whole item leaves the tree clean, so the NEXT worker's merge can land. Every
// single-item test passes even when this is broken, because one worker never
// meets the dirt it left.
function twoWorkers
(dir) {
  let out, wt

  // `wt/` is the lane root, so the workspace layout does not look like dirt.
  Fs.writeFileSync(Path.join(dir, '.gitignore'), 'node_modules\next/*/lib\nwt/\n')
  // A generated view, so a queue edit has something to keep in step.
  Fs.writeFileSync(Path.join(dir, 'doc', 'Loop-queue.md'),
                   '# Queue\n\n<!-- loop:queue -->\nold\n<!-- /loop:queue -->\n')
  writeRowsCommitted(dir, [ queueRow('p1', { status: 'ready', files: [ 'a.js' ], proof: 'test -f a.js' }),
                            queueRow('p2', { lane: 'a2', status: 'ready', files: [ 'b.js' ], proof: 'test -f b.js' }) ])
  loop(dir, [ 'lanes-up' ])
  for (let n = 1; n <= 2; n += 1) {
    let file

    file = (n == 1) ? 'a.js' : 'b.js'
    Fs.writeFileSync(Path.join(lane(dir, n), file), 'fix\n')
    git(lane(dir, n), [ 'add', '-A' ])
    git(lane(dir, n), [ 'commit', '-qm', 'work\n\nLoop-item: p' + n ])
  }

  // Worker 1: the minimal loop, without `note` on purpose. `note` also writes
  // the queue, so including it would let note's commit hide a settle that does
  // not commit its own write -- and "settle commits its own write" is the
  // invariant under test.
  loop(dir, [ 'pick', '--claim', '--n', '1' ])
  out = loop(dir, [ 'merge', 'p1', '--no-suite' ])
  equal(out.includes('landed'), true, 'worker 1 lands: ' + out)
  loop(dir, [ 'settle' ])

  equal(git(dir, [ 'status', '--porcelain' ]).replace(/\n/g, ''),
        '',
        'settle leaves the tree clean, so the next worker can land')

  // Worker 2: if worker 1 left dirt, this merge dies at the last step.
  loop(dir, [ 'pick', '--claim', '--n', '1' ])
  out = loop(dir, [ 'merge', 'p2', '--no-suite' ])
  equal(out.includes('landed'), true, 'worker 2 lands after worker 1: ' + out)
  wt = 'agent/bred-test1234-a2'
  equal(git(dir, [ 'merge-base', '--is-ancestor', wt, 'main' ]) == '', true,
        'worker 2\'s commit is on main')
}

test('settle', 'derives the queue from the log, twice', withRepo(settleIdempotent))
test('settle', 'a finished worker leaves the tree clean for the next one', withRepo(twoWorkers))
test('settle', 'survives a torn line', withRepo(settleTornLine))

function waitForFile
(file, ms) {
  let deadline

  deadline = Date.now() + ms
  while (Fs.existsSync(file) == 0) {
    if (Date.now() > deadline)
      return 0
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20)
  }
  return 1
}

function collectChild
(child) {
  let text

  text = ''
  child.stdout.on('data', d => {
                            text += d
                          })
  child.stderr.on('data', d => {
                            text += d
                          })
  return new Promise(resolve => {
                       child.on('exit', code => resolve({ code, out: text }))
                     })
}

// Every queue writer loads the whole file, changes a row, saves the snapshot and
// commits it. A settle that loaded before a `file` committed then overwrote the
// new row -- ch446 was filed at 31a94212 and deleted by the settle 00a301e0.
// A shim git pauses settle inside landedCommit, after its load and before its
// save, while a `file` runs over the same queue.
function checkConcurrentFile
(dir, results) {
  let rows

  equal(results[ 0 ].code, 0, 'settle exits 0: ' + results[ 0 ].out)
  equal(results[ 1 ].code, 0, 'file exits 0: ' + results[ 1 ].out)
  rows = queueOf(dir).items
  equal(rows.filter(i => i.id == 'p1')[ 0 ].status, 'done',
        'settle marked its merge: ' + JSON.stringify(rows))
  equal(rows.some(i => i.title == 'filed during settle'), true,
        'the row filed while settle worked is kept: ' + JSON.stringify(rows))
}

function queueWriteKeepsConcurrentFile
(dir) {
  let hash, shim, marker, release, settleEnv, settle, settleP, fileP, locked, gitPath

  gitPath = spawnSync('sh', [ '-c', 'command -v git' ], { encoding: 'utf8' }).stdout.trim()
  Fs.writeFileSync(Path.join(dir, '.gitignore'), 'node_modules\next/*/lib\nwt/\n')
  writeRowsCommitted(dir, [ queueRow('p1', { status: 'ready', files: [ 'a.js' ] }) ])
  hash = git(dir, [ 'rev-parse', '--short=8', 'HEAD' ])
  Fs.writeFileSync(Path.join(dir, 'doc', 'loop', 'merges.jsonl'),
                   JSON.stringify({ id: 'p1', lane: 'a1', hash }) + '\n')
  git(dir, [ 'add', '-A' ])
  git(dir, [ 'commit', '-qm', 'log' ])

  shim = Path.join(dir, 'shim')
  marker = Path.join(shim, 'marker')
  release = Path.join(shim, 'release')
  Fs.mkdirSync(shim)
  Fs.writeFileSync(Path.join(shim, 'git'),
                   '#!/bin/sh\n' +
                   'if [ "$1" = merge-base ] && [ "$2" = --is-ancestor ]; then\n' +
                   '  echo delayed > "$LOOP_DELAY_MARKER"\n' +
                   '  while [ ! -f "$LOOP_DELAY_RELEASE" ]; do sleep 0.02; done\n' +
                   'fi\n' +
                   'exec "$REAL_GIT" "$@"\n')
  Fs.chmodSync(Path.join(shim, 'git'), 0o755)
  settleEnv = { ...gitEnv(),
                BRED_WORKTREE_ROOT: Path.join(dir, 'wt'),
                BRED_WORKSPACE: 'test1234',
                PATH: shim + ':' + process.env.PATH,
                REAL_GIT: gitPath,
                LOOP_DELAY_MARKER: marker,
                LOOP_DELAY_RELEASE: release }
  settle = spawn('node', [ Path.join(dir, 'bin', 'loop.mjs'), 'settle' ], { cwd: dir, env: settleEnv })
  settleP = collectChild(settle)
  equal(waitForFile(marker, 10000), 1, 'settle reached its git call')
  locked = Fs.existsSync(Path.join(dir, '.git', 'loop-queue.lock'))
  try {
    if (locked)
      fileP = collectChild(spawn('node', [ Path.join(dir, 'bin', 'loop.mjs'), 'file',
                                           '--title', 'filed during settle', '--files', 'b.js' ],
                                 { cwd: dir,
                                   env: { ...gitEnv(),
                                          BRED_WORKTREE_ROOT: Path.join(dir, 'wt'),
                                          BRED_WORKSPACE: 'test1234' } }))
    else
      fileP = Promise.resolve({ code: 0,
                                out: loop(dir, [ 'file', '--title', 'filed during settle',
                                                 '--files', 'b.js' ]) })
  }
  finally {
    Fs.writeFileSync(release, 'go\n')
  }
  return Promise.all([ settleP, fileP ]).then(results => checkConcurrentFile(dir, results))
}

test('queue writes', 'a queue write keeps a row filed while it worked from a stale queue',
     withRepo(queueWriteKeepsConcurrentFile))
// The door the rig never had: a symptom somebody noticed becomes a row, and the
// defaults come from the files so filing one is cheap enough to do every time.
function filesSymptom
(dir) {
  let out, rows

  out = loop(dir, [ 'file', '--title', 'the Task line mark is slanted',
                    '--files', 'ext/code/code.css,ext/code/ui.mjs',
                    '--repro', 'a running subagent shows an oblique hourglass' ])
  equal(out.includes('filed'), true, out)
  rows = queueOf(dir).items
  equal(rows.length, 1)
  equal(rows[ 0 ].status, 'triage', 'a symptom is triage, not ready')
  equal(rows[ 0 ].type, 'triage')
  equal(rows[ 0 ].source, 'human')
  equal(rows[ 0 ].area, 'code', 'the area follows the files')
  equal(rows[ 0 ].id, 'ch1', 'a short id in the area, not colliding with generated ids')
  equal(rows[ 0 ].repro.includes('oblique hourglass'), true)
  // `bin/` is the tool copied in and untracked in these fixtures, so only it may
  // read as dirt beside the row the command committed.
  equal(git(dir, [ 'status', '--porcelain' ]).replace(/^\?\? bin\/$/mg, '').replace(/\n/g, ''), '',
        'filing a row commits it')
  equal(loopRaw(dir, [ 'check' ]).out.includes('0 problem(s)'), true, loopRaw(dir, [ 'check' ]).out)
}

function fileRefusals
(dir) {
  let res

  res = loopRaw(dir, [ 'file', '--files', 'a.js' ])
  equal(res.status, 1, 'a row needs a title')
  res = loopRaw(dir, [ 'file', '--title', 'x', '--files', 'a.js', '--repro', '  ' ])
  equal(res.status, 2, 'an empty repro is refused: ' + res.out)
  res = loopRaw(dir, [ 'file', '--title', 'x' ])
  equal(res.status, 2, 'a row with no files cannot be gated')
  equal(queueOf(dir).items.length, 0, 'nothing was written')
}

// Two reports in one area get different ids.
function filesTwo
(dir) {
  loop(dir, [ 'file', '--title', 'one', '--files', 'a.js' ])
  loop(dir, [ 'file', '--title', 'two', '--files', 'b.js' ])
  equal(queueOf(dir).items.map(i => i.id).join(','), 'ch1,ch2')
}

test('file', 'turns a symptom into a triage row with its area from the files', withRepo(filesSymptom))
test('file', 'refuses a missing title, an empty repro and no files', withRepo(fileRefusals))
// A hand landing is the loop's own commit too. The operator fixed the gate
// mid-run with commits that carry no `Loop-*` trailer, so `hotInfo` read them as
// somebody else's edits and `pick` skipped every row on bin/loop.mjs and
// test/loop.mjs for the whole two-hour window. The subject every loop commit
// already uses is the signal that was there.
function loopSubjectIsOurs
(dir) {
  let out

  writeRowsCommitted(dir, [ queueRow('p1', { status: 'ready',
                                             files: [ 'js/hot.mjs' ],
                                             proof: 'test -f js/hot.mjs' }) ])
  Fs.mkdirSync(Path.join(dir, 'js'), { recursive: true })
  Fs.writeFileSync(Path.join(dir, 'js', 'hot.mjs'), 'x\n')
  git(dir, [ 'add', 'js/hot.mjs' ])
  git(dir, [ 'commit', '-qm', 'loop: a hand landing that touches a row\'s file' ])
  out = loop(dir, [ 'pick', '--n', '1' ])
  equal(out.includes('p1'), true, 'the loop\'s own landing does not make its files hot: ' + out)

  Fs.writeFileSync(Path.join(dir, 'js', 'hot.mjs'), 'y\n')
  git(dir, [ 'add', 'js/hot.mjs' ])
  git(dir, [ 'commit', '-qm', 'core: somebody else\'s edit' ])
  out = loop(dir, [ 'pick', '--n', '1' ])
  equal(out.includes('skip  p1  hot'), true, 'a stranger\'s edit still makes them hot: ' + out)
}

test('pick', 'a hand-landed loop commit is the loop\'s own, not somebody else\'s hot work',
     withRepo(loopSubjectIsOurs))
// A filing is the loop's own commit, so it must not count as somebody else's
// work in the hot window. In practice a filing touches only the queue and its
// view -- never the files it names -- so it could not make those files hot even
// if it were miscategorised. Asserting that is what keeps the next reader from
// "fixing" isOurs for a reason that does not exist, and the trailer assertion
// keeps the categorisation right for the files it *does* touch.
function fileIsOurs
(dir) {
  let show

  loop(dir, [ 'file', '--title', 'a symptom', '--files', 'js/buf.mjs' ])
  show = git(dir, [ 'show', '--name-only', '--format=', 'HEAD' ])
  equal(show.includes('doc/loop/queue.json'), true, 'the filing commits the queue')
  equal(show.includes('js/buf.mjs'), false,
        'a filing names files but does not touch them, so it cannot make them hot')
  equal(git(dir, [ 'log', '-1', '--format=%B' ]).includes('Loop-file: ch1'), true,
        'and it is recognisable as the loop\'s own commit')
}

// `doc/Loop-workers.md` says `file` derives the area *and* the lane from the
// files named. Only the area was derived, and every filing took a1: all 20
// human/hunt rows sat on a1 while the only triage rows on a2/a3 had been moved
// by hand, so a filing reserved a1 and left the other two lanes idle with work
// queued on them. The lane is the worktree the row will be done in, so deriving
// it is what makes a report land where a worker can take it.
//
// The rule: a lane that already holds an open row naming one of these files owns
// them and takes the filing; otherwise the least loaded lane takes it, so a
// report cannot pile onto a busy one. An explicit `--lane` still wins.
function filesLane
(dir) {
  let at, rows

  writeRowsCommitted(dir, [ queueRow('p1', { lane: 'a3', status: 'ready', proof: 'true' }) ])
  loop(dir, [ 'file', '--title', 'owned', '--files', 'js/man-parse.mjs' ])
  rows = queueOf(dir).items
  at = id => rows.filter(i => i.title == id)[ 0 ]
  equal(at('owned').lane, 'a3',
        'a filing on a file a lane already owns lands on that lane: ' + at('owned').lane)

  // A cold file names no lane, so the least loaded one takes it. a3 holds the
  // row above, so a1 is the least loaded -- and a4 does not exist.
  loop(dir, [ 'file', '--title', 'cold', '--files', 'nobody/owns-this.js' ])
  rows = queueOf(dir).items
  equal(at('cold').lane, 'a1', 'a cold filing goes to the least loaded lane: ' + at('cold').lane)

  // Fill a1 and the next cold filing must not reserve it again.
  writeRowsCommitted(dir, [ queueRow('p1', { lane: 'a3', status: 'ready', proof: 'true' }),
                            queueRow('p2', { lane: 'a1', status: 'ready', proof: 'true' }),
                            queueRow('p3', { lane: 'a1', status: 'next' }) ])
  loop(dir, [ 'file', '--title', 'colder', '--files', 'nobody/owns-that.js' ])
  rows = queueOf(dir).items
  equal(at('colder').lane, 'a2', 'a filing skips a lane that is already busy: ' + at('colder').lane)

  loop(dir, [ 'file', '--title', 'asked', '--files', 'nobody/owns-this.js', '--lane', 'a3' ])
  rows = queueOf(dir).items
  equal(at('asked').lane, 'a3', 'an explicit --lane still wins: ' + at('asked').lane)
}

test('file', 'derives the lane from the files, so a filing does not always take a1',
     withRepo(filesLane))
// A retired row is a record, not work. `retract` leaves it `next` so no pick
// opens it, and its files and lane are free again -- but `suggestLane` asked
// only "is this row done?", so a retired row still owned its files and still
// counted as load. A refile of the same symptom then went back to the lane the
// retired row was on: ch183's verified fix was refiled as ch185 onto a3, which
// another worker held, and the two commits shared one branch until that lane
// reset and stranded it; ch189 did the same to a2 as ch190.
//
// The rule: a row with a `retracted` reason is neither an owner nor load.
function filesLaneRetracted
(dir) {
  let at, out, rows

  writeRowsCommitted(dir, [ queueRow('p1', { lane: 'a3',
                                             retracted: 'wrong file set; refiled',
                                             files: [ 'js/thing.mjs' ] }) ])
  loop(dir, [ 'file', '--title', 'the same symptom', '--files', 'js/thing.mjs' ])
  rows = queueOf(dir).items
  at = id => rows.filter(i => i.title == id)[ 0 ]
  equal(at('the same symptom').lane, 'a1',
        'a retired row does not own its files: ' + at('the same symptom').lane)

  // Nor is it load: a1 and a3 each hold one real row, so two retired rows on a2
  // must not make the only free lane look busy.
  writeRowsCommitted(dir, [ queueRow('p1', { lane: 'a1' }),
                            queueRow('p2', { lane: 'a3' }),
                            queueRow('p3', { lane: 'a2',
                                             retracted: 'r',
                                             files: [ 'x.js' ] }),
                            queueRow('p4', { lane: 'a2',
                                             retracted: 'r',
                                             files: [ 'y.js' ] }) ])
  loop(dir, [ 'file', '--title', 'a cold symptom', '--files', 'nobody/owns-this.js' ])
  rows = queueOf(dir).items
  equal(at('a cold symptom').lane, 'a2',
        'a retired row is not load: ' + at('a cold symptom').lane)

  // And it is not `open` in the area line: one live row beside a retired one
  // reads as one open, not two.
  writeRowsCommitted(dir, [ queueRow('p1', { area: 'core' }),
                            queueRow('p2', { area: 'core',
                                             retracted: 'r',
                                             files: [ 'x.js' ] }) ])
  out = loop(dir, [ 'status' ])
  equal(out.includes('core: 1 open'), true, 'a retired row is not open work: ' + out)
}

test('file', 'a retracted row owns no lane and is no load', withRepo(filesLaneRetracted))
// th35: `file` derived the lane from open rows alone and never asked whether a
// worker could be handed the lane it chose. `pick --claim` refuses a lane with a
// live lease, so a report filed while that lane was being worked on could not be
// taken until the lease ended -- and a report is filed most of all while a lane
// is busy, which made the new row invisible exactly when it was needed. A filing
// still has to happen when every lane is leased, so the least loaded lane is the
// fallback rather than an error.
function filesLaneLeased
(dir) {
  let at, claims, future, rows

  future = new Date(Date.now() + (60 * 60 * 1000)).toISOString()
  claims = Path.join(dir, 'wt', 'bred-loop')
  // Every lane is provisioned, so a lease is the only thing that makes one
  // unusable; with nothing leased the cold filing takes a1 (the test above).
  loop(dir, [ 'lanes-up' ])
  Claims.claim(claims, 'p9', { lane: 'a1', expires: future })
  loop(dir, [ 'file', '--title', 'while a1 works', '--files', 'nobody/owns-this.js' ])
  rows = queueOf(dir).items
  at = id => rows.filter(i => i.title == id)[ 0 ]
  equal(at('while a1 works').lane, 'a2',
        'a filing avoids the lane a worker is in: ' + at('while a1 works').lane)

  // Its own row does not stop a2 being free, but the free lanes are still load
  // balanced, so the next report goes to the other one.
  loop(dir, [ 'file', '--title', 'and a1 still works', '--files', 'nobody/owns-that.js' ])
  rows = queueOf(dir).items
  equal(at('and a1 still works').lane, 'a3',
        'the free lanes are still load balanced: ' + at('and a1 still works').lane)

  // Every lane leased: the report cannot be lost, so the least loaded one takes
  // it even though no worker can be handed it yet.
  Claims.claim(claims, 'p10', { lane: 'a2', expires: future })
  Claims.claim(claims, 'p11', { lane: 'a3', expires: future })
  loop(dir, [ 'file', '--title', 'every lane works', '--files', 'nobody/owns-more.js' ])
  rows = queueOf(dir).items
  equal(at('every lane works').lane, 'a1',
        'with every lane leased the least loaded still takes it: ' +
        at('every lane works').lane)
}

test('file', 'does not file onto a lane a worker is in', withRepo(filesLaneLeased))

// th52: a filing is how supply arrives, and it is filed most often when the
// queue is empty. Then every lane reads load 0, and `leastLoaded` took lanes[0],
// so the report went to a1 -- every time, because a filing that has landed is
// no load. Two reports filed an hour apart each took a1, and `pick --claim` fell
// through to the supply step for the second one while a2 and a3 held nothing:
// reported as ch367 then ch368, and th51 behind ch368.
//
// The rule: a load tie goes to the first lane after the one the newest row in
// the queue sits on, wrapping round. Rows are appended, so that is a
// round-robin over filings and it does not need an open row to work from: the
// last landed row's lane is the one before the next, and behind it.
function filesSpread
(dir) {
  let claimed, id, lanes, out

  id = loop(dir, [ 'file', '--title', 'one', '--files', 'nobody/one.js' ]).match(/^filed {4}(\S+)/m)[ 1 ]
  equal(queueOf(dir).items.map(i => i.lane).join(','), 'a1',
        'the first filing has no lane to follow, so it takes the first')
  // Landed, so it is a record: no open row and no lane loaded, which is the
  // state the queue is in when the next report arrives.
  loop(dir, [ 'retract', id, '--why', 'reproduced and fixed; kept as the record' ])

  loop(dir, [ 'file', '--title', 'two', '--files', 'nobody/two.js' ])
  loop(dir, [ 'file', '--title', 'three', '--files', 'nobody/three.js' ])
  lanes = queueOf(dir).items.map(i => i.lane).join(',')
  equal(lanes, 'a1,a2,a3', 'filings after a drain take the next lane, not a1 again: ' + lanes)

  // The consequence the row names: the two open reports are dispatchable at
  // once, so two workers each get one instead of the second reading "nothing
  // available".
  loop(dir, [ 'lanes-up' ])
  claimed = loop(dir, [ 'pick', '--claim', '--n', '1', '--ttl', '30', '--triage' ]).match(/^claimed {2}(\S+) {2}lane (\S+)/m)
  out = loop(dir, [ 'pick', '--claim', '--n', '1', '--ttl', '30', '--triage' ]).match(/^claimed {2}(\S+) {2}lane (\S+)/m)
  equal(claimed == null, false, 'the first pick claims a report')
  equal(out == null, false, 'and so does the second')
  equal(claimed[ 1 ] == out[ 1 ], false,
        'the two claims are different rows: ' + claimed[ 1 ] + ' and ' + out[ 1 ])
  equal(claimed[ 2 ] == out[ 2 ], false,
        'and they are on different lanes: ' + claimed[ 2 ] + ' and ' + out[ 2 ])
}

test('file', 'consecutive filings on an empty queue spread across the lanes',
     withRepo(filesSpread))
test('file', 'gives each report a fresh id', withRepo(filesTwo))
test('css hunt', 'the rule: no rule and no hook is dead', cssHuntRule)
test('css hunt', 'a class a test reads back is not dead', cssHuntReadsTests)
test('css hunt', 'does not file rows for classes the tests read', cssHuntRealTree)
test('file', 'a filing is the loop\'s own commit and touches only the queue', withRepo(fileIsOurs))

// TRY.md is the user's own list of things noticed while using bred, and the row
// is the record: `file --try` puts the entry's own words on the row's repro,
// `try` reads them back, and a verdict is the existing retract. Nothing writes
// the file, so a re-worded entry reads as new -- correctly, it is a new report.
function tryLists
(dir) {
  let out

  Fs.writeFileSync(Path.join(dir, 'TRY.md'),
                   '# noticed\n\nwhen i click the sha of a commit it takes two clicks\nthe Make Dir prompt should be nested\n')
  out = loop(dir, [ 'try' ])
  equal(out.includes('1  new'), true, out)
  equal(out.includes('2  new'), true, out)
  equal(out.includes('when i click the sha'), true, 'the entry prints, so it can be taken by number')
  equal(out.includes('the Make Dir prompt'), true)
  equal(out.includes('# noticed'), false, 'a heading is not an entry')
}

test('try', 'lists TRY.md entries with what the queue says about them', withRepo(tryLists))

function tryFiles
(dir) {
  let out, q, res, text

  text = 'the Make Dir prompt should be nested'
  Fs.writeFileSync(Path.join(dir, 'TRY.md'), text + '\n')
  out = loop(dir, [ 'file', '--try', '1', '--files', 'js/open.mjs',
                    '--notes', 'it opens a frame prompt while every other prompt nests' ])
  equal(out.includes('filed'), true, out)
  q = queueOf(dir)
  equal(q.items.length, 1)
  equal(q.items[ 0 ].status, 'triage')
  equal(q.items[ 0 ].source, 'try')
  equal(q.items[ 0 ].title, text, 'the entry is the title when none is given')
  equal(q.items[ 0 ].repro, 'try: ' + text, 'the entry is the repro, which is the link try reads back')
  equal(q.items[ 0 ].notes, 'it opens a frame prompt while every other prompt nests')
  out = loop(dir, [ 'try' ])
  equal(out.includes('filed ' + q.items[ 0 ].id), true, out)
  // Filing the same entry twice gives the next idle worker the same question.
  res = loopRaw(dir, [ 'file', '--try', '1', '--files', 'js/open.mjs' ])
  equal(res.status, 2)
  equal(res.out.includes('already  ' + q.items[ 0 ].id), true, res.out)
  equal(queueOf(dir).items.length, 1, 'the refusal files nothing')
}

test('try', 'files an entry once, with the entry itself as the repro', withRepo(tryFiles))

function tryVerdict
(dir) {
  let id, out

  Fs.writeFileSync(Path.join(dir, 'TRY.md'), 'the Make Dir prompt should be nested\n')
  loop(dir, [ 'file', '--try', '1', '--files', 'js/open.mjs' ])
  id = queueOf(dir).items[ 0 ].id
  loop(dir, [ 'retract', id, '--why', 'the frame prompt is deliberate here', '--force' ])
  out = loop(dir, [ 'try' ])
  equal(out.includes('verdict ' + id + ': the frame prompt is deliberate here'), true, out)
}

test('try', 'a retracted row is the verdict on its entry', withRepo(tryVerdict))

function tryRefusals
(dir) {
  let res

  Fs.writeFileSync(Path.join(dir, 'TRY.md'), 'one entry\n')
  res = loopRaw(dir, [ 'file', '--try', '2', '--files', 'js/open.mjs' ])
  equal(res.status, 2)
  equal(res.out.includes('1 to 1'), true, res.out)
  res = loopRaw(dir, [ 'file', '--try', '1', '--files', 'js/open.mjs', '--repro', 'mine' ])
  equal(res.status, 2)
  equal(res.out.includes('carries the entry as the repro'), true, res.out)
  Fs.rmSync(Path.join(dir, 'TRY.md'))
  res = loopRaw(dir, [ 'try' ])
  equal(res.status, 1)
  equal(res.out.includes('no TRY.md'), true, res.out)
}

test('try', 'refuses an entry that is absent, out of range, or given its own repro', withRepo(tryRefusals))

// A worker runs from the main checkout, but a lane is where a person stands when
// they ask what is left. `try` is read-only, so it answers from the main
// checkout's TRY.md and queue rather than reading a lane's stale copies.
function tryFromLane
(dir) {
  let env, out, res

  Fs.writeFileSync(Path.join(dir, 'TRY.md'), 'a symptom seen from a lane\n')
  // The tool has to be in the lane for it to run there; the fixture keeps its
  // bin/ untracked until a test needs a worktree of it.
  git(dir, [ 'add', '-A' ])
  git(dir, [ 'commit', '-qm', 'the tool and the list' ])
  loop(dir, [ 'lanes-up' ])
  // An entry added after the lane was cut exists only in the main checkout, so
  // finding it is what says `try` answered from there.
  Fs.writeFileSync(Path.join(dir, 'TRY.md'), 'a symptom seen from a lane\nand one added after the lane was cut\n')
  env = { ...gitEnv(), BRED_WORKTREE_ROOT: Path.join(dir, 'wt'), BRED_WORKSPACE: 'test1234' }
  res = spawnSync('node', [ Path.join(lane(dir, 1), 'bin', 'loop.mjs'), 'try' ],
                  { cwd: lane(dir, 1), encoding: 'utf8', env })
  out = (res.stdout || '') + (res.stderr || '')
  equal(res.status, 0, out)
  equal(out.includes('and one added after the lane was cut'), true, out)
}

test('try', 'answers from the main checkout when run in a lane', withRepo(tryFromLane))

// A hunt that finds nothing files no row, so the queue cannot say it was tried.
// The ledger can, and `status` counts it -- the nil line is the one that stops
// the next session re-diffing the surface somebody already diffed. A line that
// will not parse is counted, never thrown: `status` is what a session runs
// first, and an unreadable ledger must not be why it cannot answer.
function huntsLedger
(dir) {
  let out

  Fs.writeFileSync(Path.join(dir, 'doc', 'loop', 'hunts.jsonl'),
                   [ '{"when":"2026-11-25","surface":"the event union",' +
                     '"oracle":"types.d.ts against translate()","population":"94 types",' +
                     '"rows":["c10","c11"],"verdict":"paid","note":"three rows"}',
                     '{"when":null,"surface":"Cmd names","oracle":"Cmd.add",' +
                     '"population":"26 uses","rows":[],"verdict":"nil"}',
                     'not json at all' ].join('\n') + '\n')

  out = loop(dir, [ 'hunts' ])
  equal(out.includes('the event union'), true, out)
  equal(out.includes('Cmd.add'), true, 'the oracle is printed: ' + out)
  equal(out.includes('c10 c11'), true, 'the rows a hunt filed: ' + out)
  equal(out.includes('2 recorded (1 nil, 1 paid); 1 unreadable line(s)'), true, out)

  out = loop(dir, [ 'status' ])
  equal(out.includes('hunts      2 recorded (1 nil, 1 paid); 1 unreadable line(s)'), true, out)

  out = loop(dir, [ 'hunts', '--json' ])
  equal(out.includes('"bad": 1'), true, 'the machine-readable form counts it too: ' + out)
}

test('hunts', 'records every attempt, nil included, and counts a bad line',
     withRepo(huntsLedger))

// The ledger is only worth what is written into it, and a worker that ran a
// surface and filed nothing has every reason to skip the bookkeeping. `--add`
// is the writer: one line, committed, with the rows checked against the queue so
// a typo cannot become a claim nobody can follow.
function huntsAddRecords
(dir) {
  let out, text, rows, last

  writeRowsCommitted(dir, [ queueRow('p1', { status: 'retired', retracted: 'a test row' }) ])
  out = loop(dir, [ 'hunts', '--add',
                    '--surface', 'the option registry',
                    '--oracle', 'Opt.get keys against the declared options',
                    '--population', 'every module that reads an option',
                    '--rows', 'p1',
                    '--note', 'one row, on a partial pass' ])
  equal(out.includes('recorded the option registry'), true, out)
  text = Fs.readFileSync(Path.join(dir, 'doc', 'loop', 'hunts.jsonl'), 'utf8')
  rows = text.trim().split('\n').map(l => JSON.parse(l))
  last = rows[ rows.length - 1 ]
  equal(last.surface, 'the option registry')
  equal(last.verdict, 'paid', 'rows default to paid')
  deepEqual(last.rows, [ 'p1' ])
  equal(last.when, new Date().toISOString().slice(0, 10), 'the date defaults to today')
  equal(git(dir, [ 'status', '--porcelain', '--', 'doc/loop/hunts.jsonl' ]), '',
        'the record is committed')

  loop(dir, [ 'hunts', '--add', '--surface', 'a surface that found nothing',
              '--oracle', 'a written contract', '--when', 'none' ])
  text = Fs.readFileSync(Path.join(dir, 'doc', 'loop', 'hunts.jsonl'), 'utf8')
  rows = text.trim().split('\n').map(l => JSON.parse(l))
  equal(rows[ rows.length - 1 ].verdict, 'nil', 'no rows is a nil, and it is recorded')
  equal(rows[ rows.length - 1 ].when, null, 'an unrecorded date is null, not a guess')

  out = loopRaw(dir, [ 'hunts', '--add', '--surface', 'x', '--rows', 'nope' ])
  equal(out.status, 1, 'a row the queue does not hold is refused: ' + out.out)
  out = loopRaw(dir, [ 'hunts', '--add', '--surface', 'x', '--verdict', 'maybe' ])
  equal(out.status, 1, 'an unknown verdict is refused: ' + out.out)
  out = loopRaw(dir, [ 'hunts', '--add', '--oracle', 'x' ])
  equal(out.status, 1, 'a surface is required: ' + out.out)

  out = loop(dir, [ 'hunts' ])
  equal(out.includes('2 recorded (1 nil, 1 paid)'), true, 'and the reader counts them: ' + out)
}

test('hunts', 'adds one attempt and commits it, nil or paid', withRepo(huntsAddRecords))

test('note', 'writes one paragraph onto the row', withRepo(noteWrites))

test('merge', 'gates one item, lands one fast-forward and marks the row', withRepo(mergeOneItem))
test('merge', 'records the hash that landed when main gains a doc-only commit during the gate',
     withRepo(mergeRecordsTheLandedHash))
test('settle', 'maps a recorded hash a rebase rewrote to the commit that landed',
     withRepo(settleMapsARebasedHash))
test('merge', 'a merge settles', withRepo(mergeSettles))

// `mergeOne`'s "already on <work>" branch returns before the files gate, so a
// row could be closed by a commit that touches none of its files: the lane tip
// is recorded as the done hash, and `check` then reports "done:<hash> does not
// touch the item files" -- correct, but nothing in the merge path had asked.
// A row handed a lane that is already integrated must be refused rather than
// marked with a hash it does not own.
function mergeAlreadyOutsideFiles
(dir) {
  let hash, out, rows

  Fs.writeFileSync(Path.join(dir, '.gitignore'), 'node_modules\next/*/lib\nwt/\n')
  writeRowsCommitted(dir, [ queueRow('p1', { status: 'ready',
                                             files: [ 'js/other.mjs' ],
                                             proof: 'test -f js/other.mjs' }) ])
  loop(dir, [ 'lanes-up' ])
  // The lane's tip is a commit already on main that touches nothing the row
  // owns. Its `Loop-item:` trailer names the row, so `pick --claim` hands the
  // lane to it, and `mergeOne` sees it as already integrated.
  Fs.mkdirSync(Path.join(dir, 'css'), { recursive: true })
  Fs.writeFileSync(Path.join(dir, 'css', 'x.css'), 'x\n')
  git(dir, [ 'add', 'css/x.css' ])
  git(dir, [ 'commit', '-qm', 'a commit the row does not own\n\nLoop-item: p1' ])
  hash = git(dir, [ 'rev-parse', 'HEAD' ])
  git(lane(dir, 1), [ 'reset', '--hard', '--quiet', hash ])

  loop(dir, [ 'pick', '--claim', '--n', '1' ])
  out = loopRaw(dir, [ 'merge', 'p1', '--no-suite' ])
  equal(out.status, 1, 'a hash that touches none of the row\'s files is refused: ' + out.out)
  equal(out.out.includes('does not touch'), true, 'and says which rule it broke: ' + out.out)
  rows = queueOf(dir).items
  equal(rows.filter(i => i.id == 'p1')[ 0 ].status, 'ready', 'the row is not closed')
  equal(out.out.includes('done:'), false, 'no done hash was recorded for it')
  equal(loopRaw(dir, [ 'check' ]).out.includes('does not touch'), false,
        'check sees no hash it would reject: ' + loopRaw(dir, [ 'check' ]).out)
}

test('merge', 'refuses to close a row with a hash that touches none of its files',
     withRepo(mergeAlreadyOutsideFiles))

// A worker never settles: `settle` writes the queue, and a worker sits in a lane
// worktree, which `canonical()` refuses. `bin/loop-run.mjs` settles after every
// worker it spawns, but the rig in use is `bin/loop-prompt.mjs`, which has no
// settle at all -- so the queue fell behind `merges.jsonl` and `check` reported
// every landed row as drift. The fix is the one `doc/Loop-workers.md` already
// claims: whoever merges next pays, because `merge` settles at its start.
function mergeSettles
(dir) {
  let hash, out, rows, specs

  Fs.writeFileSync(Path.join(dir, '.gitignore'), 'node_modules\next/*/lib\nwt/\n')
  // A generated view, so a settle has something to keep in step.
  Fs.writeFileSync(Path.join(dir, 'doc', 'Loop-queue.md'),
                   '# Queue\n\n<!-- loop:queue -->\nold\n<!-- /loop:queue -->\n')
  writeRowsCommitted(dir, [ queueRow('p1', { status: 'ready', files: [ 'allowed.js', 'test/allowed.mjs' ], proof: 'test -f allowed.js' }),
                            queueRow('p2', { lane: 'a2', status: 'ready', files: [ 'b.js', 'test/b.mjs' ], proof: 'test -f b.js' }) ])
  loop(dir, [ 'lanes-up' ])

  specs = [ [ 1, 'allowed.js', 'test/allowed.mjs', 'p1' ],
            [ 2, 'b.js', 'test/b.mjs', 'p2' ] ]
  for (let spec of specs) {
    Fs.mkdirSync(Path.join(lane(dir, spec[ 0 ]), 'test'), { recursive: true })
    Fs.writeFileSync(Path.join(lane(dir, spec[ 0 ]), spec[ 1 ]), 'x\n')
    Fs.writeFileSync(Path.join(lane(dir, spec[ 0 ]), spec[ 2 ]), 'x\n')
    git(lane(dir, spec[ 0 ]), [ 'add', '-A' ])
    git(lane(dir, spec[ 0 ]), [ 'commit', '-qm', 'work\n\nLoop-item: ' + spec[ 3 ] ])
  }
  hash = git(lane(dir, 1), [ 'rev-parse', '--short=8', 'HEAD' ])

  loop(dir, [ 'pick', '--claim', '--n', '1' ])
  out = loop(dir, [ 'merge', 'p1', '--no-suite' ])
  equal(out.includes('landed'), true, 'worker 1 lands: ' + out)
  equal(queueOf(dir).items.filter(i => i.id == 'p1')[ 0 ].status, 'ready',
        'the merge itself leaves the row for a settle, by design')

  // The next merge pays for the last one: its own start settles the pending row,
  // so the queue is never more than the last merge behind and `check` reports
  // the one expected window rather than every landed row.
  loop(dir, [ 'pick', '--claim', '--n', '1' ])
  out = loop(dir, [ 'merge', 'p2', '--no-suite' ])
  equal(out.includes('landed'), true, 'worker 2 lands: ' + out)
  rows = queueOf(dir).items
  equal(rows.filter(i => i.id == 'p1')[ 0 ].status, 'done',
        'the previous merge is settled by this one: ' + out)
  equal(rows.filter(i => i.id == 'p1')[ 0 ].doneHash, hash,
        'and carries the lane hash, not main\'s')
}
// Every command that writes the queue has to run in the canonical checkout.
// `root` resolves from the script, so from a lane it would edit the LANE's
// queue: a done row committed to a branch that is about to be discarded, and
// main's queue left behind. Silent, which is why it is a guard and not a note.
function queueWritesRefuseLane
(dir) {
  let env, n

  writeRowsCommitted(dir, [ queueRow('p1', { status: 'ready', files: [ 'a.js' ] }) ])
  loop(dir, [ 'lanes-up' ])
  env = { ...gitEnv(), BRED_WORKTREE_ROOT: Path.join(dir, 'wt'), BRED_WORKSPACE: 'test1234' }
  Fs.writeFileSync(Path.join(dir, 'rows.json'), JSON.stringify({ items: [ { id: 'p1', notes: 'x' } ] }))

  for (let argv of [ [ 'note', 'p1', 'a note' ],
                     [ 'file', '--title', 'a symptom', '--files', 'a.js' ],
                     [ 'retract', 'p1', '--why', 'superseded' ],
                     [ 'settle' ],
                     [ 'apply', Path.join(dir, 'rows.json') ] ]) {
    let out

    out = spawnSync('./bin/loop.mjs', argv, { cwd: lane(dir, 1), encoding: 'utf8', env })
    equal(out.status, 1, argv[ 0 ] + ' refuses from a lane: ' + out.stdout + out.stderr)
    equal((out.stdout + out.stderr).includes('main checkout'), true,
          argv[ 0 ] + ' says why: ' + out.stdout + out.stderr)
  }

  // And it did not touch the lane's queue on the way out.
  equal(Fs.readFileSync(Path.join(lane(dir, 1), 'doc', 'loop', 'queue.json'), 'utf8')
    .includes('"status": "done"'),
        false,
        'the lane queue is untouched')
  n = queueOf(dir).items.filter(i => i.status == 'done').length
  equal(n, 0, 'and main\'s queue is untouched too')
}

// The run's state has to be in the repository, not the session's worktree root,
// because `bin/codesh` mints a fresh root per container: a heartbeat written
// there is invisible to an agent in another container, so "how is the run doing"
// could not be answered from a Code buffer. These tests pin the location and the
// liveness rule, not the printing.
function runStateLivesInRepo
(dir) {
  let rec

  RunState.beat(dir, 'worker-1', { item: 'p1', step: 'working' })
  equal(Fs.existsSync(Path.join(dir, 'out', 'loop', 'worker-1.json')), true,
        'the record is under the repo, not a worktree root')
  rec = RunState.all(dir)[ 0 ]
  equal(rec.item, 'p1')
  equal(RunState.live(rec), 1, 'a fresh beat is live')
  equal(RunState.live(rec, Date.now() + 600000), 0, 'a ten-minute-old beat is not')
}

function runStateIgnoresTorn
(dir) {
  Fs.mkdirSync(Path.join(dir, 'out', 'loop'), { recursive: true })
  Fs.writeFileSync(Path.join(dir, 'out', 'loop', 'worker-2.json'), '{"job":"worker-2","it')
  RunState.beat(dir, 'worker-1', {})
  equal(RunState.all(dir).length, 1, 'a torn record is skipped, not thrown at the reader')
}

// A worker that dies leaves its record behind. The supervisor reads age, not a
// pid: a pid is meaningless across containers.
function runStateStaleness
(dir) {
  let rec

  RunState.beat(dir, 'worker-3', { item: 'p2' })
  rec = RunState.all(dir)[ 0 ]
  equal(RunState.live(rec, Date.now(), 120000), 1, 'within the window')
  equal(RunState.live(rec, Date.now() + 121000, 120000), 0, 'past the window')
  equal(RunState.age(rec, Date.now()) < 10000, true, 'age is reported so a reader can judge')
}

// The one beat that is not a liveness signal however fresh it is. The supervisor
// writes it as its last act, so an age rule reads a finished run as a working one
// for the whole window -- and `status` prints a worker table under it.
function runStateStoppedIsNotLive
(dir) {
  RunState.beat(dir, 'supervisor', { step: 'stopped', workers: 3 })
  equal(RunState.live(RunState.all(dir)[ 0 ]), 0, 'a fresh stop beat is not live')
  RunState.beat(dir, 'supervisor', { step: 'running', workers: 3 })
  equal(RunState.live(RunState.all(dir)[ 0 ]), 1, 'the same age with no stop is live')
}

function runStateLog
(dir) {
  RunState.log(dir, { event: 'claim', item: 'p1' })
  RunState.log(dir, { event: 'merge', item: 'p1' })
  equal(RunState.lines(dir, 10).map(e => e.event).join(','), 'claim,merge')
  equal(RunState.lines(dir, 1).map(e => e.event).join(','), 'merge', 'the tail is the newest')
}

// `out/loop/` is shared by two kinds of file: job records, written by `beat` and
// read back as "every job record", and `carry.json`, which is a lane-keyed map
// (`{ a1: { kind, ref, tip } }`) with no `job` field at all. `all()` parsed every
// `*.json`, so the carry map came back as a job with `job == undefined` -- a
// phantom worker in `status` and one extra in `status --json`'s count. Returns
// only records that name their job.
function runStateSkipsCarry
(dir) {
  let jobs

  RunState.beat(dir, 'worker-1', { item: 'p1', step: 'working' })
  Fs.writeFileSync(Path.join(dir, 'out', 'loop', 'carry.json'),
                   JSON.stringify({ a1: { kind: 'commit', ref: 'lane', tip: 'deadbeef' } }) + '\n')
  jobs = RunState.all(dir)
  equal(jobs.length, 1, 'carry.json is not a job record')
  equal(jobs.filter(j => j.job == undefined).length, 0, 'every record names its job')
}

// A title is how a person finds a worker again -- in a tab strip, in the sidebar
// -- and the supervisor reuses a slot for a whole run, so a title that is just
// the slot number repeats: every turn in slot 1 was "Loop worker 1". The count
// must advance per slot, survive a rig restart (`out/loop/` outlives one, and
// yesterday's sessions are still listed), and never make two workers share a
// name, which is the only thing the title has to guarantee.
function runStateLabelsAreUnique
(dir) {
  let slots

  equal(RunState.label(dir, 1), 'Loop worker 1.1', 'the first turn in a slot is .1')
  equal(RunState.label(dir, 1), 'Loop worker 1.2', 'and the next turn advances it')
  equal(RunState.label(dir, 2), 'Loop worker 2.1', 'slots count separately')
  equal(RunState.label(dir, 1), 'Loop worker 1.3')
  // A restart does not reset it: the sessions from the run before are still in
  // the sidebar, so re-minting 1.1 would put two tabs under one name.
  slots = Fs.readFileSync(Path.join(dir, 'out', 'loop', 'labels.json'), 'utf8')
  equal(JSON.parse(slots)[ 1 ], 3, 'the count is on disk, not in the process')
  equal(RunState.label(dir, 1), 'Loop worker 1.4')
  // It lives beside the job records, so it must not read back as one: `all()` is
  // what `status` counts, and a phantom worker is exactly the bug `carry.json`
  // caused before it was excluded.
  equal(RunState.all(dir).length, 0, 'the count file is not a job record')
}

// A count file that cannot be read is not a reason to refuse to start a worker:
// the title repeats, which is cosmetic, and the run continues.
function runStateLabelSurvivesTornCount
(dir) {
  Fs.mkdirSync(Path.join(dir, 'out', 'loop'), { recursive: true })
  Fs.writeFileSync(Path.join(dir, 'out', 'loop', 'labels.json'), '{"1": ')
  equal(RunState.label(dir, 1), 'Loop worker 1.1', 'a torn count starts over')
  equal(RunState.label(dir, 1), 'Loop worker 1.2', 'and is usable again at once')
}

test('run state', 'lives in the repo so another container can read it', withRepo(runStateLivesInRepo))
test('run state', 'skips a torn record', withRepo(runStateIgnoresTorn))
test('run state', 'skips a lane-keyed map such as carry.json', withRepo(runStateSkipsCarry))
test('run state', 'a worker is live by heartbeat age, not by pid', withRepo(runStateStaleness))
test('run state', 'a stopped supervisor beat is not a live one',
     withRepo(runStateStoppedIsNotLive))
test('run state', 'gives each turn in a slot a distinct title', withRepo(runStateLabelsAreUnique))
test('run state', 'a torn label count starts over rather than refusing to start',
     withRepo(runStateLabelSurvivesTornCount))
test('run state', 'the log appends and reads back oldest first', withRepo(runStateLog))
test('queue writes', 'refuse to run from a lane worktree', withRepo(queueWritesRefuseLane))
test('merge', 'refuses to run from a lane worktree', withRepo(mergeFromLane))
// A park is a final answer for that worker, and merge already owns the release
// on the success path. Leaving the claim held keeps a lane nobody is in out of
// `pick` for the whole ttl, and it does so silently: the worker has exited.
function mergeParkReleases
(dir) {
  let out

  Fs.writeFileSync(Path.join(dir, '.gitignore'), 'node_modules\next/*/lib\nwt/\n')
  writeRowsCommitted(dir, [ queueRow('p1', { status: 'ready', files: [ 'allowed.js' ], proof: 'test -f allowed.js' }) ])
  loop(dir, [ 'lanes-up' ])
  // A file outside the row, so the files gate parks the lane.
  Fs.writeFileSync(Path.join(lane(dir, 1), 'outside.js'), 'x\n')
  git(lane(dir, 1), [ 'add', '-A' ])
  git(lane(dir, 1), [ 'commit', '-qm', 'work\n\nLoop-item: p1' ])
  loop(dir, [ 'pick', '--claim', '--n', '1' ])

  out = loopRaw(dir, [ 'merge', 'p1', '--no-suite' ])
  equal(out.status, 1, 'a park is exit 1')
  equal(out.out.includes('parked'), true, out.out)
  equal(Claims.list(Path.join(dir, 'wt', 'bred-loop')).length, 0,
        'the claim is released, so the lane is free again: ' + out.out)
  // The parked work is kept, so releasing costs nothing.
  equal(Fs.existsSync(Path.join(dir, 'wt', 'bred-loop', 'p1.patch')), true, 'the patch stays')
}

test('merge', 'a park releases the claim but keeps the work', withRepo(mergeParkReleases))
test('merge', 'refuses an item nobody has claimed', withRepo(mergeNeedsClaim))
test('merge', 'refuses a claim that names another lane', withRepo(mergeWrongLane))

test('apply', 'updates a row and keeps check clean', withRepo(appliesReady))
test('apply', 'refuses a bad proposal and writes nothing', withRepo(applyRefusals))
test('apply', 'creates a row only with new: 1 and a free id', withRepo(appliesNew))
test('apply', 'regenerates the generated view', withRepo(appliesView))

// The supervisor. It is driven as a module against a scratch repository, with a
// stand-in worker as `--cmd`: the policy (respawn, settle, back off, stop) is the
// part worth testing, and a test that needed a model would test the model.
let loopRunPath

loopRunPath = join(dirname(loopPath), 'loop-run.mjs')

function supervisor
(dir, argv, env) {
  let res

  res = spawnSync('node', [ loopRunPath ].concat(argv),
                  { cwd: dir,
                    encoding: 'utf8',
                    timeout: 120000,
                    // An undefine is deliberate: a test that passes `env` is
                    // testing what the supervisor does with a parent session, and
                    // the caller's own OPENCODE_SESSION_ID must not leak into it.
                    //
                    // `BRED_WORKTREE_ROOT` is the fixture's too: the clock is
                    // `out/loop/clock.json` written by `repo()`, and the real
                    // checkout's value must not leak in beside `LOOP_ROOT`.
                    env: Object.assign({}, process.env,
                                       { LOOP_ROOT: dir, BRED_WORKTREE_ROOT: Path.join(dir, 'wt') },
                                       env || {}) })
  return { code: res.status, out: (res.stdout || '') + (res.stderr || '') }
}

function supervisorLog
(dir) {
  return RunState.lines(dir, 200)
}

// A drain must let a running worker finish, not kill it: a worker is mid-item with
// a lease on a lane, and killing it strands both (the lease holds the lane for the
// full ttl and the patch sits in a worktree nobody will look at). Every other stop
// path calls `killAll`, so the drain path has to be distinguishable from them --
// that is what this pins.
//
// The worker sleeps and then writes a file, so a supervisor that killed it would
// leave that file missing. The drain is requested while it is running, which is the
// only moment that tells the two behaviours apart.
function spawnSupervisor
(argv, dir) {
  let child, text

  text = ''
  child = spawn(process.execPath, [ loopRunPath ].concat(argv),
                { cwd: dir, env: Object.assign({}, process.env, { LOOP_ROOT: dir }) })
  child.stdout.on('data', d => {
                            text += d
                          })
  child.stderr.on('data', d => {
                            text += d
                          })
  child.out = () => text
  return child
}

function supervisorDrainTest
(dir) {
  return new Promise(resolve => {
                       let child

                       child = spawnSupervisor([ '--workers', '1',
                                                 '--cmd', 'sleep 2; echo finished > out/finished' ],
                                               dir)
                       setTimeout(() => {
                                    Fs.mkdirSync(Path.join(dir, 'out', 'loop'), { recursive: true })
                                    Fs.writeFileSync(Path.join(dir, 'out', 'loop', 'drain'), 'asked\n')
                                  },
                                  1200)
                       child.on('exit', code => {
                                          resolve({ code,
                                                    out: child.out(),
                                                    finished: Fs.existsSync(Path.join(dir, 'out', 'finished')),
                                                    drainFile: Fs.existsSync(Path.join(dir, 'out', 'loop', 'drain')),
                                                    events: supervisorLog(dir).map(e => e.event) })
                                        })
                     }).then(res => {
                               equal(res.code, 0, res.out)
                               equal(res.finished, true,
                                     'the running worker finished its item: ' + res.out)
                               equal(res.drainFile, false, 'and the request was consumed: ' + res.out)
                               equal(res.events.includes('drain'), true, 'the drain was recorded')
                               equal(res.events[ res.events.length - 1 ], 'stopped',
                                     'and the run ended as stopped: ' + res.out)
                             })
}

test('loop-run', 'drains: lets a running worker finish instead of killing it',
     withRepo(supervisorDrainTest))

// A drain that arrives while the rig is backing off must not wait the backoff out
// and then start the worker it just declined to start. The backoff is the idle
// exit path, which is a normal thing for a drain to interrupt.
function supervisorDrainsDuringBackoff
(dir) {
  return new Promise(resolve => {
                       let child

                       child = spawnSupervisor([ '--workers', '1', '--backoff', '60',
                                                 '--idle-limit', '5', '--cmd', 'exit 2' ],
                                               dir)
                       // Long enough for the first idle exit and the start of the
                       // 60-second backoff; a rig that slept it out would take a
                       // minute and spawn again.
                       setTimeout(() => {
                                    Fs.mkdirSync(Path.join(dir, 'out', 'loop'), { recursive: true })
                                    Fs.writeFileSync(Path.join(dir, 'out', 'loop', 'drain'), 'asked\n')
                                  },
                                  600)
                       child.on('exit', code => {
                                          resolve({ code,
                                                    out: child.out(),
                                                    spawns: supervisorLog(dir)
                                                           .filter(e => e.event == 'spawn').length })
                                        })
                     }).then(res => {
                               equal(res.code, 0, res.out)
                               equal(res.spawns, 1, 'no worker started after the drain: ' + res.out)
                               equal(res.out.includes('drained'), true,
                                     'and it says it drained: ' + res.out)
                             })
}

test('loop-run', 'drains: a request during the backoff stops at once',
     withRepo(supervisorDrainsDuringBackoff))

// `run.out` is the rig's stdout and nothing else is disciplined about it: a
// worker's suite prints through the same descriptor, so on the first unattended
// night the rig's own 102 lines were 71796. `run.log` is the rig's lines only,
// and it has to exist from the first line of a run -- a mirror that starts late is
// missing the start, which is the line a reader looks for.
function supervisorMirrorsItsLines
(dir) {
  let res, text

  Fs.writeFileSync(Path.join(dir, '.gitignore'), 'node_modules\next/*/lib\nout/\n')
  Fs.writeFileSync(Path.join(dir, 'out', 'loop', 'run.log'), 'a previous run\n')
  res = supervisor(dir, [ '--once', '--cmd', 'exit 0' ])
  equal(res.code, 0, res.out)
  text = Fs.readFileSync(Path.join(dir, 'out', 'loop', 'run.log'), 'utf8')
  equal(text.includes('a previous run'), false, 'the mirror is this run, not every run')
  equal(text.includes('start'), true, 'the first line is there: ' + text)
  equal(text.includes('exit 0'), true, 'and the worker\'s: ' + text)
}

test('loop-run', 'the rig lines are mirrored to out/loop/run.log',
     withRepo(supervisorMirrorsItsLines))

// A worker that exits 0 means "did work", so the supervisor settles. The queue
// write is the proof it ran the command rather than just logging the exit.
function supervisorSettles
(dir) {
  let res

  Fs.writeFileSync(Path.join(dir, '.gitignore'), 'node_modules\next/*/lib\nout/\n')
  res = supervisor(dir, [ '--once', '--cmd', 'exit 0' ])
  equal(res.code, 0, res.out)
  equal(res.out.includes('exit 0'), true, 'it says what the worker returned: ' + res.out)
  equal(RunState.all(dir).filter(j => j.job == 'supervisor')[ 0 ].step, 'stopped',
        'the supervisor records that it stopped')
}

// Arming the clock was four decisions and a commit, so an agent handed "run the
// loop for 8 hours" spent its time on them. `bin/hours N` is those decisions, and
// the properties that matter are: it writes a clock the tool accepts, it touches
// nothing else in the tree, and it refuses where writing would be wrong.
//
// It used to write the queue's `run` block, which meant a commit -- arming dirtied
// `doc/`, and `bin/loop-merge.mjs` refuses every settle on a dirty doc tree. That
// commit ran the pre-commit hook's whole suite, which is flaky under load, and a
// rejected commit left `doc/` dirty: a red test in the editor could stop the rig
// landing work. The clock is now `out/loop/clock.json`, untracked, so arming has
// no commit to fail.
function hoursArms
(dir) {
  let after, before, clock, file

  loop(dir, [ 'lanes-up' ])
  before = Fs.readFileSync(Path.join(dir, 'doc', 'loop', 'queue.json'), 'utf8')
  git(dir, [ 'add', '-A' ])
  git(dir, [ 'commit', '-qm', 'queue' ])
  file = clockFile(dir)

  equal(hours(dir, [ '8' ]).code, 0, 'arming succeeds')
  equal(Fs.existsSync(file), true, 'the clock is a file of its own: ' + file)
  clock = readClock(dir)
  equal((clock == 0) == 0, true, 'the tool can read the clock it wrote')
  equal(Clock.budget(clock, Date.now(), 0).canStart, 1, 'and a round may start')
  // Eight hours of run, with the last 30 minutes reserved for finishing.
  equal(Math.round((clock.deadline - clock.start) / 3600000), 8, 'the run is eight hours')
  equal(Math.round((clock.deadline - clock.stopnew) / 60000), 30,
        'new work stops 30 minutes before the deadline')
  // The queue is 330KB of rows: arming a clock must not touch it at all.
  after = Fs.readFileSync(Path.join(dir, 'doc', 'loop', 'queue.json'), 'utf8')
  equal(after, before, 'the queue is byte-for-byte unchanged')
  equal(git(dir, [ 'status', '--porcelain', '--', 'doc/' ]), '',
        'doc/ is clean, so a settle is not refused by arming')
}

function hours
(dir, argv, env) {
  let res

  res = spawnSync('node', [ Path.join(dir, 'bin', 'hours') ].concat(argv),
                  { cwd: dir,
                    encoding: 'utf8',
                    env: { ...gitEnv(),
                           ...(env || {}),
                           BRED_WORKTREE_ROOT: Path.join(dir, 'wt'),
                           BRED_WORKSPACE: 'test1234' } })
  return { code: res.status, out: (res.stdout || '') + (res.stderr || '') }
}

test('hours', 'arms a readable clock and touches nothing in the tree', withRepo(hoursArms))

// Arming must not be hostage to the test suite. The commit that used to carry the
// clock ran `/bin/pre-commit` (the check and the whole fast suite), and that is
// where the real incident came from: the suite was red on four flaky tests, so
// `git commit` refused, left doc/loop/queue.json staged, and every settle was
// refused until somebody noticed. There is no commit any more, so a red hook
// cannot even be asked.
function hoursIgnoresTheHook
(dir) {
  let marker, res

  loop(dir, [ 'lanes-up' ])
  marker = Path.join(dir, 'hook-ran.txt')
  Fs.writeFileSync(Path.join(dir, '.git', 'hooks', 'pre-commit'),
                   '#!/bin/sh\ntouch "' + marker + '"\nexit 1\n', { mode: 0o755 })

  res = hours(dir, [ '8' ])
  equal(res.code, 0, 'a red hook does not stop arming: ' + res.out)
  equal(Fs.existsSync(marker), false, 'and git was not asked to commit anything')
  equal(git(dir, [ 'status', '--porcelain', '--', 'doc/' ]), '', 'doc/ is clean')
}

test('hours', 'arms even when a pre-commit hook would fail', withRepo(hoursIgnoresTheHook))

// It may fail -- a read-only state directory, a full disk -- but then it must say
// so and exit non-zero. A silent failure would leave the previous run's deadline
// in place while the person believed they had armed a fresh one.
function hoursSaysWhyItCouldNotWrite
(dir) {
  let res

  loop(dir, [ 'lanes-up' ])
  Fs.mkdirSync(Path.join(dir, 'out', 'loop'), { recursive: true })
  Fs.chmodSync(Path.join(dir, 'out', 'loop'), 0o500)

  res = hours(dir, [ '8' ])
  Fs.chmodSync(Path.join(dir, 'out', 'loop'), 0o700)
  equal((res.code == 0) == 0, true, 'a clock that cannot be written fails: ' + res.out)
  equal(res.out.includes('could not write'), true, 'and names what failed: ' + res.out)
  equal(res.out.includes('clock.json'), true, 'and the file: ' + res.out)
}

test('hours', 'fails loudly when the clock cannot be written',
     withRepo(hoursSaysWhyItCouldNotWrite))

// `--dry` is how a person checks the arithmetic without moving the deadline they
// are already running on.
function hoursDryWritesNothing
(dir) {
  let before, res

  loop(dir, [ 'lanes-up' ])
  before = Fs.readFileSync(clockFile(dir), 'utf8')
  res = hours(dir, [ '8', '--dry' ])

  equal(res.code, 0, res.out)
  equal(res.out.includes('dry run'), true, 'it says nothing was written')
  equal(Fs.readFileSync(clockFile(dir), 'utf8'), before, 'and the clock is unchanged')
}

test('hours', '--dry prints the clock without writing it', withRepo(hoursDryWritesNothing))

// The two places arming is wrong. A lane cannot see the canonical supervisor, so
// it could re-arm a live run; and arming a NEW run under a live supervisor
// rewrites the start and deadline of a run already underway. Stopping a live run
// is the exception -- see `hoursStops`.
function hoursRefuses
(dir) {
  let res

  loop(dir, [ 'lanes-up' ])
  res = spawnSync('node', [ Path.join(dir, 'bin', 'hours'), '8' ],
                  { cwd: lane(dir, 1),
                    encoding: 'utf8',
                    env: { ...gitEnv(),
                           BRED_WORKTREE_ROOT: Path.join(dir, 'wt'),
                           BRED_WORKSPACE: 'test1234' } })
  equal((res.status == 0) == 0, true, 'a lane refuses: ' + res.stderr)
  equal((res.stderr || '').includes('main checkout'), true, 'and says where to run it')

  Fs.mkdirSync(Path.join(dir, 'out', 'loop'), { recursive: true })
  Fs.writeFileSync(Path.join(dir, 'out', 'loop', 'supervisor.json'),
                   JSON.stringify({ job: 'supervisor',
                                    at: new Date().toISOString(),
                                    step: 'running' }))
  equal((hours(dir, [ '8' ]).code == 0) == 0, true, 'a live supervisor refuses to be re-armed')
}

test('hours', 'refuses from a lane and while a supervisor runs', withRepo(hoursRefuses))

// `bin/hours 0` is the graceful stop: it writes stopNew as now, so a running
// supervisor stops starting workers on its next pass and drains the ones in
// flight. Two things must hold for that to be a wind-down rather than a reset:
// the run's own start is kept (this is a stop, not a new run), and the clock the
// tool writes is one its own budget reads as "may not start".
function hoursStops
(dir) {
  let after, before, out

  loop(dir, [ 'lanes-up' ])
  equal(hours(dir, [ '8' ]).code, 0, 'arm first, so there is a run to stop')
  before = readClock(dir)

  // A live supervisor: the one case where 0 is allowed and 8 is not.
  Fs.mkdirSync(Path.join(dir, 'out', 'loop'), { recursive: true })
  Fs.writeFileSync(Path.join(dir, 'out', 'loop', 'supervisor.json'),
                   JSON.stringify({ job: 'supervisor',
                                    at: new Date().toISOString(),
                                    step: 'running',
                                    workers: 3,
                                    running: 2 }))
  out = hours(dir, [ '0' ])
  equal(out.code, 0, 'a live run can be stopped: ' + out.out)
  equal(out.out.includes('(now: no new worker starts)'), true, 'it says stopNew is now: ' + out.out)

  after = readClock(dir)
  equal(after.stopnew <= Date.now(), true, 'stopNew is in the past, so nothing new starts')
  equal(Clock.budget(after, Date.now(), 0).canStart, 0, 'and the budget refuses a round')
  equal(after.start, before.start, 'the run being stopped keeps its own start')
  equal(after.deadline > after.stopnew, true, 'with time after it for the workers to finish')
}

test('hours', 'hours 0 stops a running run instead of arming one', withRepo(hoursStops))

// A queue written by the old tool carries the clock in its `run` block. Left
// there, it is a second clock that contradicts the real one -- and `status` reads
// the file, so the stale block would be invisible until somebody read the json.
// `Queue.load` drops it, which means the next save rewrites it away.
function queueDropsTheOldRunBlock
(dir) {
  let file, loaded, text

  file = Path.join(dir, 'doc', 'loop', 'queue.json')
  text = JSON.parse(Fs.readFileSync(file, 'utf8'))
  text.run = { start: '2020-01-01T00:00:00Z',
               deadline: '2020-01-01T00:00:00Z',
               stopNew: '2020-01-01T00:00:00Z',
               state: 'active' }
  Fs.writeFileSync(file, JSON.stringify(text, null, 2) + '\n')

  loaded = Queue.load(file)
  equal(loaded.run, undefined, 'the stale run block does not survive the load')
  equal(Array.isArray(loaded.items), true, 'and the rows do')
}

test('queue', 'a stale run block in the queue is dropped on load',
     withRepo(queueDropsTheOldRunBlock))

test('loop-run', 'runs a worker, records it, and stops at --once', withRepo(supervisorSettles))

// Exit 2 is "nothing available", and a supervisor that kept spawning on it would
// burn a run on an empty queue. The bound is consecutive idle exits.
function supervisorStopsOnIdle
(dir) {
  let res, stops

  res = supervisor(dir, [ '--workers', '3', '--idle-limit', '2', '--backoff', '0', '--cmd', 'exit 2' ])
  stops = supervisorLog(dir).filter(e => e.event == 'stop')

  equal(res.code, 0, res.out)
  equal(stops.length, 1, 'it stopped exactly once')
  equal(stops[ 0 ].why.includes('stayed empty'), true, stops[ 0 ].why)
  equal(res.out.includes('nothing available'), true, 'it names the worker\'s answer')
}

test('loop-run', 'stops after --idle-limit empty workers', withRepo(supervisorStopsOnIdle))

// A `--cmd` worker is a stand-in: it cannot join a session, so the supervisor
// must not create one for it. It used to, and because the suite inherits
// OPENCODE_SESSION_ID from the shell that runs it, every `supervisor(...)` call
// created child chats of the caller's own Code buffer -- 68 empty "Loop worker"
// sessions appeared in the UI when the post-merge hook ran the suite.
//
// The parent id is set and the server is unreachable, so a supervisor that tried
// to create a session would say so on the "no child session" line. That line
// being absent is the difference between asking the server and not asking it.
function supervisorCmdCreatesNoSession
(dir) {
  let res, spawns

  res = supervisor(dir, [ '--once', '--workers', '2', '--backoff', '0', '--cmd', 'exit 2' ],
                   { OPENCODE_SESSION_ID: 'ses_parent_for_this_test',
                     OPENCODE_URL: 'http://127.0.0.1:1' })
  spawns = supervisorLog(dir).filter(e => e.event == 'spawn')

  equal(res.code, 0, res.out)
  equal(spawns.length, 2, 'both slots spawned a worker: ' + res.out)
  spawns.forEach(s => equal(s.sessionID, undefined, 'and neither carries a session'))
  equal(res.out.includes('no child session'), false,
        'a stand-in is never offered a session: ' + res.out)
}

test('loop-run', 'a --cmd worker is never given a child session',
     withRepo(supervisorCmdCreatesNoSession))

// A failure is the one an unattended rig must not hide: the log carries the
// worker's own last lines, so "it kept stopping" has an answer without the
// worker's transcript surviving.
function supervisorStopsOnFailure
(dir) {
  let res, fails

  res = supervisor(dir, [ '--workers', '2', '--fail-limit', '2', '--backoff', '0',
                          '--cmd', 'echo the-build-is-broken; exit 1' ])
  fails = supervisorLog(dir).filter(e => e.event == 'fail')

  equal(res.code, 0, res.out)
  equal(fails[ 0 ].text.includes('the-build-is-broken'), true,
        'the worker\'s own output is in the log: ' + JSON.stringify(fails[ 0 ]))
  equal(res.out.includes('2 failures in a row'), true, res.out)
}

test('loop-run', 'stops after --fail-limit failures and logs the tail', withRepo(supervisorStopsOnFailure))

// The clock is the stop that survives a restart, so the supervisor refuses to
// start at all when it says so -- rather than running one worker first.
function supervisorHonoursClock
(dir) {
  let res

  // The clock is untracked run state, so expiring it is a file write and not a
  // commit: it has to survive a plain restart without any git step at all.
  armClock(dir, { ...liveRun(), stopNew: '2020-01-02T00:00:00Z' })

  res = supervisor(dir, [ '--once', '--cmd', 'exit 0' ])
  equal(res.code, 1, res.out)
  equal(res.out.includes('stopNew passed'), true, res.out)
}

test('loop-run', 'refuses to start when the clock says stop', withRepo(supervisorHonoursClock))

// A clock whose stopNew has passed while workers are running is a wind-down, not
// a kill: the same thing `bin/hours 0` writes. A supervisor that stopped the round
// here would kill a worker mid-item, leaving its lease holding the lane for the
// full ttl and its patch in a worktree nobody will look at -- which is the
// opposite of what "stop when the current workers finish" means.
//
// The clock is expired while the worker runs, and the file it writes proves it was
// allowed to finish.
function supervisorClockDrains
(dir) {
  return new Promise(resolve => {
                       let child

                       armClock(dir, { start: new Date().toISOString(),
                                       deadline: new Date(Date.now() + 3600000).toISOString(),
                                       stopNew: new Date(Date.now() + 600000).toISOString(),
                                       state: 'active' })

                       // Two slots: the first exits almost at once, which is the
                       // moment the supervisor re-reads the clock, and the second
                       // is still running then. That is the only moment the drain
                       // path can be reached -- the loop blocks on the next exit,
                       // so a single worker is gone before the clock is looked at.
                       child = spawnSupervisor([ '--workers', '2',
                                                 '--cmd',
                                                 'sleep 1; touch out/short-$$; sleep 3; echo done > out/long-$$' ],
                                               dir)
                       // Expire the clock while both workers are still running: this
                       // is what `bin/hours 0` does to a live rig.
                       setTimeout(() => {
                                    armClock(dir, { ...liveRun(),
                                                    start: new Date().toISOString(),
                                                    stopNew: new Date(Date.now() - 1000).toISOString() })
                                  },
                                  300)
                       child.on('exit', code => {
                                          resolve({ code,
                                                    out: child.out(),
                                                    longs: Fs.readdirSync(Path.join(dir, 'out'))
                                                           .filter(f => f.startsWith('long-')).length,
                                                    events: supervisorLog(dir).map(e => e.event) })
                                        })
                     }).then(res => {
                               equal(res.code, 0, res.out)
                               equal(res.longs, 2,
                                     'both running workers finished their items before the rig left: ' +
                                      res.out)
                               equal(res.events.includes('drain'), true,
                                     'the passed clock drained rather than stopped: ' + res.out)
                             })
}

test('loop-run', 'a clock that passes while workers run drains them',
     withRepo(supervisorClockDrains))

// `--once` fills the pool and waits, so a run of one round does not kill the
// other workers mid-item and leave their claims and lane edits behind.
function supervisorOnceIsOneRound
(dir) {
  let res, exits

  res = supervisor(dir, [ '--workers', '3', '--once', '--cmd', 'sleep 0.2; exit 0' ])
  exits = supervisorLog(dir).filter(e => e.event == 'exit')

  equal(res.code, 0, res.out)
  equal(exits.length, 3, 'all three slots ran: ' + res.out)
}

test('loop-run', '--once runs the whole pool once, then stops', withRepo(supervisorOnceIsOneRound))

// Two servers over one session store, and a worker that joins the wrong one is
// invisible where it matters. `opencode run` defaults to the background service;
// the child session is created on this process's server, so bred adopts a lane
// whose events never arrive, and `session.active` there does not list it either.
// The tab stays empty and the lane reconciles to finished while the worker works.
//
// A stand-in `opencode` on PATH is the only way to read the real argv without a
// model in the loop: the supervisor spawns `opencode` by name, so a stub script
// that prints its arguments is exactly what the worker would have been handed.
function supervisorStubPrintsArgv
(dir, argv, env) {
  let stub

  stub = Path.join(dir, 'stub')
  Fs.mkdirSync(stub, { recursive: true })
  Fs.writeFileSync(Path.join(stub, 'opencode'), '#!/bin/sh\necho "$@"\n', { mode: 0o755 })
  return supervisor(dir, [ '--once', '--workers', '1', '--backoff', '0' ].concat(argv || []),
                    Object.assign({ PATH: stub + ':' + process.env.PATH,
                                    OPENCODE_SESSION_ID: undefined,
                                    OPENCODE_URL: undefined,
                                    LOOP_MODEL: undefined },
                                  env || {}))
}

function supervisorTellsTheWorkerTheServer
(dir) {
  let log, res

  res = supervisorStubPrintsArgv(dir, [ '--model', 'test/model',
                                        '--server', 'http://127.0.0.1:4999' ])
  log = Fs.readFileSync(Path.join(dir, 'out', 'loop', 'worker-1.log'), 'utf8')

  equal(res.code, 0, res.out)
  equal(log.includes('run --auto'), true, 'the worker ran: ' + log)
  equal(log.includes('--server http://127.0.0.1:4999'), true,
        'and was told the server its session lives on: ' + log)
}

test('loop-run', 'a worker is told which server to join', withRepo(supervisorTellsTheWorkerTheServer))

// The prompt has to reach the worker verbatim. `opencode run` re-quotes a message
// argument that contains a space (`formatMessage` in the CLI's run command), so
// the one-line prompt handed over as an argument arrived wrapped in literal double
// quotes: every worker's transcript opened with `"You are one worker...`. The
// supervisor writes it to stdin instead, which the CLI takes unquoted when there
// is no message argument, and a stub that keeps stdin is what a worker receives.
function supervisorSendsThePromptUnquoted
(dir) {
  let argv, file, res, prompt, stub

  stub = Path.join(dir, 'stub')
  Fs.mkdirSync(stub, { recursive: true })
  Fs.writeFileSync(Path.join(stub, 'opencode'),
                   '#!/bin/sh\necho "$@" > out/argv\ncat > out/prompt\n', { mode: 0o755 })
  res = supervisor(dir, [ '--once', '--workers', '1', '--backoff', '0',
                          '--model', 'test/model' ],
                   { PATH: stub + ':' + process.env.PATH,
                     OPENCODE_SESSION_ID: undefined,
                     OPENCODE_URL: undefined,
                     LOOP_MODEL: undefined })
  file = Path.join(dir, 'out', 'prompt')
  if (Fs.existsSync(file) == false)
    return equal(1, 0, 'the worker never ran: ' + res.out)
  argv = Fs.readFileSync(Path.join(dir, 'out', 'argv'), 'utf8').trim()
  prompt = Fs.readFileSync(file, 'utf8').trim()

  equal(res.code, 0, res.out)
  equal(argv.includes('You are one worker'), false, 'the prompt is not an argument: ' + argv)
  equal(prompt.startsWith('You are one worker on the Bred loop.'), true,
        'it is written to stdin, with no quotes: ' + prompt)
  equal(prompt.endsWith('Do not start a second item.'), true, 'and it arrives whole: ' + prompt)
}

test('loop-run', 'a worker prompt arrives without quotes', withRepo(supervisorSendsThePromptUnquoted))

// The title is how the session is found again in the tab strip and the sidebar,
// and a slot outlives the turn in it: every respawn in slot 1 used to be called
// "Loop worker 1", so a two-hour run produced a dozen identical tabs. The count
// has to advance per spawn, including when the turn in that slot failed or the
// rig restarted, because the sessions from the run before are still listed.
//
// The server is unreachable on purpose: the title is chosen before the session is
// created, so the count is the observable effect of a real spawn without a server
// in the loop. The model is explicit so the worker still spawns without a parent.
function supervisorTitlesAdvance
(dir) {
  let labels, res, stub

  stub = Path.join(dir, 'stub')
  Fs.mkdirSync(stub, { recursive: true })
  Fs.writeFileSync(Path.join(stub, 'opencode'), '#!/bin/sh\nexit 2\n', { mode: 0o755 })
  res = supervisor(dir, [ '--workers', '1', '--idle-limit', '2', '--backoff', '0',
                          '--model', 'test/model' ],
                   { PATH: stub + ':' + process.env.PATH,
                     OPENCODE_SESSION_ID: 'ses_test_parent',
                     OPENCODE_URL: 'http://127.0.0.1:1',
                     LOOP_MODEL: undefined })
  labels = JSON.parse(Fs.readFileSync(Path.join(dir, 'out', 'loop', 'labels.json'), 'utf8'))

  equal(res.code, 0, res.out)
  equal(labels[ 1 ], 2, 'both turns in slot 1 took a distinct title: ' + res.out)
}

test('loop-run', 'each turn in a slot gets its own title', withRepo(supervisorTitlesAdvance))

// The default is the server `bin/loop-subagent.mjs` creates the child on, so the
// two halves agree out of the box rather than only when a flag is passed.
function supervisorDefaultsToBredsServer
(dir) {
  let log, res

  res = supervisorStubPrintsArgv(dir, [ '--model', 'test/model' ])
  log = Fs.readFileSync(Path.join(dir, 'out', 'loop', 'worker-1.log'), 'utf8')

  equal(res.code, 0, res.out)
  equal(log.includes('--server http://127.0.0.1:4096'), true,
        'with no flag it is the one bred talks to: ' + log)
}

test('loop-run', 'with no flag a worker joins the server bred watches',
     withRepo(supervisorDefaultsToBredsServer))

// There is no built-in model and no ambient fallback: a plain-shell run left to
// opencode would use whichever model its server happened to pick (the old Goat
// default went stale, and ambient once chose a provider whose key had expired).
// Refuse instead of guessing, and say what to pass.
function supervisorRefusesWithoutModel
(dir) {
  let res

  res = supervisor(dir, [ '--once' ],
                   { LOOP_MODEL: undefined,
                     OPENCODE_SESSION_ID: undefined,
                     OPENCODE_URL: undefined })

  equal(res.code, 1, res.out)
  equal(res.out.includes('no model'), true, res.out)
  equal(res.out.includes('--model'), true, res.out)
  equal(res.out.includes('LOOP_MODEL'), true, res.out)
  equal(Fs.existsSync(Path.join(dir, 'out', 'loop', 'worker-1.log')), false,
        'and no worker is spawned: ' + res.out)
}

test('loop-run', 'without a parent or a model it refuses and says to specify one',
     withRepo(supervisorRefusesWithoutModel))

function supervisorPassesExplicitModel
(dir) {
  let log, res

  res = supervisorStubPrintsArgv(dir, [ '--model', 'flag/model' ])
  log = Fs.readFileSync(Path.join(dir, 'out', 'loop', 'worker-1.log'), 'utf8')

  equal(res.code, 0, res.out)
  equal(log.includes('--model flag/model'), true, 'the flag reaches the worker: ' + log)
}

test('loop-run', 'passes the explicit model to the worker',
     withRepo(supervisorPassesExplicitModel))

function supervisorUsesLoopModel
(dir) {
  let log, res

  res = supervisorStubPrintsArgv(dir, [], { LOOP_MODEL: 'env/model' })
  log = Fs.readFileSync(Path.join(dir, 'out', 'loop', 'worker-1.log'), 'utf8')

  equal(res.code, 0, res.out)
  equal(log.includes('--model env/model'), true, 'LOOP_MODEL reaches the worker: ' + log)
}

test('loop-run', 'LOOP_MODEL supplies the worker model',
     withRepo(supervisorUsesLoopModel))

// A parented run without an explicit model inherits the parent's model through
// the child session. If the child cannot be created, the worker must not drop to
// a top-level opencode run where it would use an ambient model instead.
function supervisorRefusesWhenParentModelIsUnavailable
(dir) {
  let marker, res, stub

  stub = Path.join(dir, 'stub')
  Fs.mkdirSync(stub, { recursive: true })
  marker = Path.join(dir, 'out', 'spawned')
  Fs.writeFileSync(Path.join(stub, 'opencode'),
                   '#!/bin/sh\ntouch "' + marker + '"\nexit 2\n', { mode: 0o755 })
  res = supervisor(dir, [ '--once', '--workers', '1', '--backoff', '0' ],
                   { PATH: stub + ':' + process.env.PATH,
                     LOOP_MODEL: undefined,
                     OPENCODE_SESSION_ID: 'ses_test_parent',
                     OPENCODE_URL: 'http://127.0.0.1:1' })

  equal(res.code, 0, res.out)
  equal(res.out.includes('no model'), true, res.out)
  equal(Fs.existsSync(marker), false, 'the worker is not spawned without a model: ' + res.out)
}

test('loop-run', 'a failed parent session does not fall back to an ambient model',
     withRepo(supervisorRefusesWhenParentModelIsUnavailable))

// The subsession rig has no pid to put in a lease (every agent shares one server
// process), so its leases are kept alive by renewal on a timer. Two ways that
// went wrong, both found by running it:
//
//  - the renewal built `claims/<lane>.json`, but `Claims.claim` names the file
//    after the *item*, so it read nothing and renewed nothing;
//  - it renewed every claim it found, so a worker that timed out left its claim
//    behind and the next worker's timer pushed it forward -- the lane stayed
//    leased for the whole run.
test('loop-prompt', 'renews the leases that exist, and only the ones its worker holds',
     () => {
       let dir, mine, other

       dir = Path.join(Fs.mkdtempSync(Path.join(Os.tmpdir(), 'loop-prompt-')), 'bred-loop')
       Fs.mkdirSync(Path.join(dir, 'claims'), { recursive: true })
       mine = Path.join(dir, 'claims', 'p124.json')
       other = Path.join(dir, 'claims', 'p136.json')
       Fs.writeFileSync(mine, JSON.stringify({ id: 'p124',
                                               lane: 'a1',
                                               sessionID: 'ses_worker1',
                                               expires: '2020-01-01T00:00:00.000Z' },
                                             null, 2) + '\n')
       Fs.writeFileSync(other, JSON.stringify({ id: 'p136',
                                                lane: 'a2',
                                                sessionID: 'ses_gone',
                                                expires: '2020-01-01T00:00:00.000Z' },
                                              null, 2) + '\n')

       Prompt.renewLeasesForTest(dir, 60, 'ses_worker1')
       equal(Date.parse(JSON.parse(Fs.readFileSync(mine, 'utf8')).expires) > Date.now() + (50 * 60000),
             true, 'the item-named lease this worker holds is pushed forward')
       equal(JSON.parse(Fs.readFileSync(other, 'utf8')).expires, '2020-01-01T00:00:00.000Z',
             'a lease naming another session is left to expire, so a dead worker frees its lane')
       Fs.rmSync(Path.dirname(dir), { recursive: true, force: true })
     })

test('loop-run', '--once runs the whole pool once, then stops', withRepo(supervisorOnceIsOneRound))

// The subsession rig has no pid to put in a lease (every agent shares one server
// process), so its leases are kept alive by renewal on a timer. The renewal built
// its path as `claims/<lane>.json`, but `Claims.claim` names the file after the
// *item*, so it read nothing, renewed nothing, and a worker's lease expired under
// it after the ttl -- letting a second worker take the same item's lane.
test('loop-prompt', 'renews the leases that exist, which are named after items',
     () => {
       let dir, file, rec

       dir = Path.join(Fs.mkdtempSync(Path.join(Os.tmpdir(), 'loop-prompt-')), 'bred-loop')
       Fs.mkdirSync(Path.join(dir, 'claims'), { recursive: true })
       file = Path.join(dir, 'claims', 'p124.json')
       Fs.writeFileSync(file, JSON.stringify({ id: 'p124',
                                               lane: 'a1',
                                               expires: '2020-01-01T00:00:00.000Z' },
                                             null, 2) + '\n')

       Prompt.renewLeasesForTest(dir, 60)
       rec = JSON.parse(Fs.readFileSync(file, 'utf8'))
       equal(Date.parse(rec.expires) > Date.now() + (50 * 60000), true,
             'an item-named lease is pushed forward: ' + rec.expires)
       equal(rec.id, 'p124', 'and it is still the same claim')
       Fs.rmSync(Path.dirname(dir), { recursive: true, force: true })
     })

// A lane must never run the supervisor: `settle` would write the lane's queue
// and main would never see it. The guard is at startup so the failure is one
// line rather than one per worker.
function supervisorRefusesLane
(dir) {
  let res

  loop(dir, [ 'lanes-up' ])
  res = spawnSync('node', [ loopRunPath, '--once', '--cmd', 'exit 0' ],
                  { cwd: lane(dir, 1),
                    encoding: 'utf8',
                    timeout: 60000,
                    env: Object.assign(gitEnv(), { LOOP_ROOT: lane(dir, 1) }) })
  equal(res.status, 1, 'a lane refuses: ' + res.stdout + res.stderr)
  equal(((res.stdout || '') + (res.stderr || '')).includes('main checkout'), true,
        'and says why')
}

// A successful worker clears the failure streak, or an early failure plus a
// later one would stop a rig that is doing fine in between -- which is the shape
// of a long run, not an edge case.
function supervisorResetsOnSuccess
(dir) {
  let cmd, out

  Fs.mkdirSync(Path.join(dir, 'doc'), { recursive: true })
  cmd = 'echo x >> ' + Path.join(dir, 'calls.txt') + '; ' +
        'if [ $(wc -l < ' + Path.join(dir, 'calls.txt') + ') -lt 2 ]; then exit 1; fi; exit 2'
  out = supervisor(dir, [ '--workers', '1', '--fail-limit', '2', '--idle-limit', '2',
                          '--backoff', '0', '--cmd', cmd ])
  equal(out.code, 0, out.out)
  equal(supervisorLog(dir).filter(e => e.event == 'stop')[ 0 ].why.includes('stayed empty'), true,
        'the second exit was idle, so the failure streak had been cleared: ' + out.out)
}

test('loop-run', 'a successful worker clears the failure streak', withRepo(supervisorResetsOnSuccess))

// The supervisor's own record is what another container reads. After a normal
// stop it must say "stopped", or an agent would report a finished rig as alive
// for the whole stale window.
function supervisorStoppedRecord
(dir) {
  let rec

  supervisor(dir, [ '--once', '--workers', '1', '--cmd', 'exit 0', '--backoff', '0' ])
  rec = RunState.all(dir).filter(j => j.job == 'supervisor')[ 0 ]
  equal(rec.step, 'stopped')
  equal(rec.running, 0)
  equal(rec.rounds, 1)
  // Age, not `live`: the record has to be recent enough for `status` to show
  // when the run ended, and that is the question `age` answers. `live` answers
  // whether a rig is up, and this one has stopped -- asking it for freshness is
  // how a finished run read as alive for the whole stale window (th53).
  equal(RunState.age(rec) < 10000, true, 'and it is still recent, so `status` can show when it ended')
  equal(RunState.live(rec), 0, 'a stopped record is not a live rig')
}

// A park is recorded work, not a failure: the worker keeps its commit and its
// patch and exits 1, and the next worker can land it. Counting parks against
// `--fail-limit` stopped the first real run after two honest parks, with 38
// minutes left in the clock.
function supervisorParkIsNotAFailure
(dir) {
  let cmd, out, stops

  cmd = 'echo "parked   p1"; echo "the row is too narrow"; exit 1'
  out = supervisor(dir, [ '--workers', '3', '--fail-limit', '1', '--park-limit', '4',
                          '--backoff', '0', '--cmd', cmd ])
  stops = supervisorLog(dir).filter(e => e.event == 'stop')

  equal(out.code, 0, out.out)
  equal(out.out.includes('parked'), true, 'the supervisor names the park: ' + out.out)
  equal(stops[ 0 ].why.includes('parks in a row'), true,
        'it stopped on the park bound, not the failure bound: ' + stops[ 0 ].why)
  equal(supervisorLog(dir).filter(e => e.event == 'fail').length, 0,
        'and it recorded no failure')
}

test('loop-run', 'counts a park as a park, not as a failure',
     withRepo(supervisorParkIsNotAFailure))

// The bound is "N parks in a row", so any exit that is not a park breaks the
// streak. `state.parks` was incremented on a park and never cleared, unlike
// `state.fails` (cleared by a success) and `state.idle` -- so a worker that
// alternates park and success stopped the supervisor with "3 parks in a row"
// while every streak had been broken by the success between them. The shape is a
// long run where an item occasionally parks, not an edge case.
function supervisorParkStreakResets
(dir) {
  let cmd, file, out, parks, stops

  file = Path.join(dir, 'calls.txt')
  cmd = 'echo x >> ' + file + '; n=$(wc -l < ' + file + '); ' +
        'if [ "$n" -gt 8 ]; then exit 2; fi; ' +
        'if [ $((n % 2)) -eq 1 ]; then echo "parked   p1"; exit 1; fi; ' +
        'exit 0'
  out = supervisor(dir, [ '--workers', '1', '--park-limit', '3', '--idle-limit', '2',
                          '--fail-limit', '1', '--backoff', '0', '--cmd', cmd ])
  parks = supervisorLog(dir).filter(e => e.event == 'park')
  stops = supervisorLog(dir).filter(e => e.event == 'stop')

  equal(out.code, 0, out.out)
  equal(parks.length, 4, 'four parks, each after a success: ' + out.out)
  equal(parks.map(e => e.consecutive).join(','), '1,1,1,1',
        'a success clears the park streak: ' + JSON.stringify(parks))
  equal(stops[ 0 ].why.includes('stayed empty'), true,
        'the stop is the empty queue, not a park bound: ' + stops[ 0 ].why)
}

test('loop-run', 'a successful worker clears the park streak',
     withRepo(supervisorParkStreakResets))

test('loop-run', 'leaves a stopped record, not a stale alive one',
     withRepo(supervisorStoppedRecord))

test('loop-run', 'refuses to run from a lane worktree', withRepo(supervisorRefusesLane))

// A rig that cannot write its own run state has to say which file and stop, the
// way `hours` does: an unattended run reaches a full disk or a read-only state
// directory through no fault of the queue, and the supervisor's own line is the
// only account anyone gets. It used to die in a raw stack from inside
// `RunState.log`, which reads as a Node crash and names no rig, no file and no
// reason -- and `status` would keep showing the last heartbeat as if the rig
// were still alive until the stale window passed.
function supervisorSaysWhatItCouldNotWrite
(dir) {
  let res, state

  state = Path.join(dir, 'out', 'loop')
  Fs.chmodSync(state, 0o500)
  try {
    res = supervisor(dir, [ '--workers', '1', '--once', '--cmd', 'true' ])
  }
  finally {
    Fs.chmodSync(state, 0o700)
  }

  equal((res.code == 0) == 0, true, 'a state directory that cannot be written fails: ' + res.out)
  equal(res.out.includes('could not write'), true,
        'and says so, rather than printing a raw stack: ' + res.out)
  equal(res.out.includes('log.jsonl'), true, 'naming the file it could not write: ' + res.out)
  equal(/^\s+at /m.test(res.out), false,
        'with no stack frame standing in for a message: ' + res.out)
}

test('loop-run', 'names the file it could not write instead of dying in a stack',
     withRepo(supervisorSaysWhatItCouldNotWrite))

// The CSS hunt's rule, tested on a planted case rather than the real tree:
// hunt whose rule is wrong files false rows, and that is the failure mode we
// killed laws over. This pins the three parts of the rule.
function cssHuntRule
() {
  let src

  src = [ [ "divCl('has-rule styled', 'content')",
            "divCl('no-rule', 'content')",
            "divCl('hook', 'a label is not a class')",
            "div('div content is not a class', 'has-rule')",
            "w.querySelector('.hook')" ].join('\n') ]
  // has-rule/styled: a stylesheet rule -> not dead.
  // no-rule: nothing -> DEAD.
  // span(content, classes): the label is content, so it is not counted; its
  // classes argument contributes nothing dead.
  // hook: written but only read back as a selector -> not dead.
  // div(content, classes): the *first* argument is content, so the label must not
  // be counted; its second argument is the class list, so `has-rule` there is
  // fine. This is the case that pins the per-helper argument positions.
  equal(Hunt.deadClasses(src, { selectors: new Set([ 'has-rule', 'styled' ]) }).join(','),
        'no-rule',
        'only a class with no rule and no hook is dead')
}

// A class whose only reader is a test is read, not dead: the suite asserts on
// `querySelector('.man-unknown')` and `('.assist-subagent-name')`, so a hunt
// that scans js/ and ext/ only reports both as rows. Filing one costs a worker
// a turn and teaches the queue to distrust hunt rows -- the failure mode this
// hunt was already corrected for once (231 -> 48 with rule 3).
function cssHuntReadsTests
() {
  let src, reads

  src = [ "divCl('read-by-test', 'content')",
          "divCl('nobody-reads', 'content')" ]
  reads = [ "w.querySelector('.read-by-test')" ]
  equal(Hunt.deadClasses(src, { selectors: new Set(), tests: reads }).join(','),
        'nobody-reads',
        'a class the tests read back is not dead')
}

// And the same rule against the real deliverable: `node bin/css-hunt.mjs`
// prints the rows a worker is asked to act on, and today three of them are
// classes test/ reads back. Assert the *output*, because the output is what the
// row is about.
function cssHuntRealTree
() {
  let out

  out = spawnSync(process.execPath, [ Path.join(dirname(loopPath), 'css-hunt.mjs') ],
                  { cwd: join(dirname(loopPath), '..'), encoding: 'utf8' }).stdout
  equal([ 'man-unknown', 'manpage-msg', 'assist-subagent-name' ].filter(c => out.includes('row  ' + c)).join(','),
        '',
        'no class a test reads back is reported:\n' + out)
}

// The rule gitEnv() states, applied to every spawn in this file: a test that
// builds its own repository must not inherit the outer one's GIT_DIR and
// GIT_INDEX_FILE. 572c1d20 fixed the two helpers and missed these, so the
// pre-commit hook failed a commit that was fine -- the exact failure the fix
// was written for.
//
// The environment here points GIT_DIR at a directory that is not a repository,
// which is what an outer repo's values do to a temp one: anything that honours
// them fails with "index file open failed" instead of quietly reading the
// wrong tree. A count, not a path, because the path is the outer checkout's.
function hookEnv
(dir) {
  return Object.assign(gitEnv(),
                       { GIT_DIR: Path.join(dir, 'not-a-repo'),
                         GIT_INDEX_FILE: Path.join(dir, 'not-a-repo', 'index'),
                         GIT_WORK_TREE: dir })
}

function spawnsUnderHook
(dir) {
  let out, pidFile, claim

  Fs.writeFileSync(Path.join(dir, '.gitignore'), 'node_modules\next/*/lib\n')
  writeRowsCommitted(dir, [ queueRow('p1', { lane: 'a1', status: 'ready' }) ])
  loop(dir, [ 'lanes-up' ])

  pidFile = Path.join(dir, 'out', 'loop', 'worker-1.pid')
  Fs.mkdirSync(Path.dirname(pidFile), { recursive: true })
  Fs.writeFileSync(pidFile, String(process.pid) + '\n')

  out = spawnSync('node', [ Path.join(dir, 'bin', 'loop.mjs'), 'pick', '--claim', '--n', '1' ],
                  { cwd: dir,
                    encoding: 'utf8',
                    env: Object.assign(hookEnv(dir),
                                       { BRED_WORKTREE_ROOT: Path.join(dir, 'wt'),
                                         BRED_WORKSPACE: 'test1234',
                                         LOOP_WORKER: '1' }) })
  equal(out.status, 0, out.stdout + out.stderr)
  claim = Claims.list(Path.join(dir, 'wt', 'bred-loop'))[ 0 ]
  equal(claim.pid, process.pid, 'the lease still names the worker under a hook environment')
}

test('hook environment', 'a spawned pick ignores the outer GIT_DIR',
     withRepo(spawnsUnderHook))

// Two lanes that finish together both call `merge`, and the loser used to end its
// round with the commit unlanded -- a carry for the next worker, or a bash retry
// loop of its own for up to six minutes. `--wait` waits for the lock instead, and
// these pin both halves: a live holder is waited on and then refused, a dead one
// is taken over without waiting at all.

// A claimed, ready row whose proof is red at base and green after, with the fake
// `npx`/`npm` the gate calls, so a merge reaches the lock without a suite. Returns
// the PATH to pass.
function claimableRow
(dir) {
  let fake, path

  Fs.writeFileSync(Path.join(dir, '.gitignore'), 'node_modules\next/*/lib\n')
  Fs.mkdirSync(Path.join(dir, 'node_modules'))
  fake = Path.join(dir, 'fakebin')
  Fs.mkdirSync(fake)
  scriptFile(fake, 'npx', 'exit 0')
  scriptFile(fake, 'npm', 'exit 0')
  path = fake + ':' + process.env.PATH

  writeRowsCommitted(dir, [ queueRow('p1', { status: 'ready',
                                             files: [ 'allowed.js' ],
                                             proof: 'test -f allowed.js' }) ])
  loop(dir, [ 'lanes-up' ])
  Fs.writeFileSync(Path.join(lane(dir, 1), 'allowed.js'), 'x\n')
  git(lane(dir, 1), [ 'add', '-A' ])
  git(lane(dir, 1), [ 'commit', '-qm', 'lane work\n\nLoop-item: p1' ])
  loop(dir, [ 'pick', '--claim', '--n', '1' ])
  return path
}

function mergeLock
(dir, pid) {
  let lock

  lock = Path.join(dir, 'wt', 'bred-loop', 'round.lock')
  Fs.mkdirSync(Path.dirname(lock), { recursive: true })
  Fs.writeFileSync(lock, JSON.stringify({ pid,
                                          host: Os.hostname(),
                                          round: 0,
                                          started: '2026-12-02T00:00:00.000Z' }))
  return lock
}

function mergeWaitsForLiveLock
(dir) {
  let path, sleeper, lock, out

  path = claimableRow(dir)
  sleeper = spawn('sleep', [ '30' ])
  lock = mergeLock(dir, sleeper.pid)
  try {
    out = loopRaw(dir, [ 'merge', 'p1', '--wait', '--wait-timeout', '1' ], { PATH: path })
  }
  finally {
    sleeper.kill('SIGKILL')
  }
  equal(out.status, 1, 'a lock held by a live pid still refuses: ' + out.out)
  equal(out.out.includes('waiting for the lock held by pid ' + sleeper.pid), true,
        'it says what it is waiting for: ' + out.out)
  equal(out.out.includes('landed'), false, 'nothing lands while the lock is held')
  equal(Fs.existsSync(lock), true, 'and a live holder\'s lock is left alone')
}

function mergeWaitsPastDeadLock
(dir) {
  let path, out

  path = claimableRow(dir)
  mergeLock(dir, 999999)
  out = loopRaw(dir, [ 'merge', 'p1', '--wait' ], { PATH: path })
  equal(out.status, 0, 'a dead holder is taken over rather than waited out: ' + out.out)
  equal(out.out.includes('took over a stale lock'), true, out.out)
  equal(out.out.includes('waiting for the lock'), false,
        'no waiting when there is nobody to wait for')
}

test('merge', '--wait waits for a live lock holder and then refuses',
     withRepo(mergeWaitsForLiveLock))
test('merge', '--wait takes over a dead holder\'s lock without waiting',
     withRepo(mergeWaitsPastDeadLock))

// A stale registration is stale because its directory is gone from *this*
// namespace, and only the operator can say whether that root is gone or is another
// container's -- so `status` names the path and `lanes-up --prune` is the action,
// never the default.
function staleRegistration
(dir) {
  let wt

  loop(dir, [ 'lanes-up' ])
  wt = Path.join(dir, 'wt', 'bred-gone')
  git(dir, [ 'worktree', 'add', '-q', '-b', 'gone', wt, 'main' ])
  Fs.rmSync(wt, { recursive: true, force: true })
  return wt
}

function statusNamesStalePath
(dir) {
  let out, wt

  wt = staleRegistration(dir)
  out = loop(dir, [ 'status' ])
  equal(out.includes(wt), true, 'the stale path is named: ' + out)
  equal(out.includes('lanes-up --prune'), true, 'and so is the way to clear it: ' + out)
}

function lanesUpPrunes
(dir) {
  let out, wt

  wt = staleRegistration(dir)
  out = loop(dir, [ 'lanes-up', '--prune' ])
  equal(out.includes('prune    ' + wt), true, 'it says what it dropped: ' + out)
  equal(git(dir, [ 'worktree', 'list', '--porcelain' ]).includes(wt), false,
        'the registration is gone')
}

test('lanes-up', 'status names a stale registration\'s path, and --prune drops it',
     withRepo(statusNamesStalePath))
test('lanes-up', '--prune drops the registration whose directory is gone',
     withRepo(lanesUpPrunes))

// A supervisor run sits at `ready 0` because triage has not written the next
// proof, and that is indistinguishable from triage having stopped. One unattended
// night spent nine hours in that shape, so `status` says it rather than leaving the
// reader to reconcile two counts.
function statusSaysNoReadyRow
(dir) {
  let out

  writeRowsCommitted(dir, [ queueRow('p1', { status: 'next' }) ])
  out = loop(dir, [ 'status' ])
  equal(out.includes('no ready row'), true, 'a dry ready list is said: ' + out)

  writeRowsCommitted(dir, [ queueRow('p1', { status: 'ready' }) ])
  out = loop(dir, [ 'status' ])
  equal(out.includes('no ready row'), false, 'and a ready row is not: ' + out)
}

test('status', 'says when no row is ready and rows are waiting', withRepo(statusSaysNoReadyRow))

// No open row at all is a different state from a starved triage: the rig will
// idle, and the supply has to come from outside the queue. `status` said
// neither, so a dry queue read as a rig about to work.
function statusSaysQueueDry
(dir) {
  let out

  writeRowsCommitted(dir, [ queueRow('p1', { status: 'done' }),
                            queueRow('p2', { status: 'next', retracted: 'superseded' }) ])
  out = loop(dir, [ 'status' ])
  equal(out.includes('no open row'), true, 'a dry queue is said: ' + out)
  equal(out.includes('bin/loop.mjs try'), true, 'and it names the supply: ' + out)
  equal(out.includes('no ready row'), false, 'it is not a starved triage: ' + out)

  writeRowsCommitted(dir, [ queueRow('p1', { status: 'ready' }) ])
  out = loop(dir, [ 'status' ])
  equal(out.includes('no open row'), false, 'and a ready row is not dry: ' + out)
}

test('status', 'says when the queue has no open row at all', withRepo(statusSaysQueueDry))

// A retired row is a record, not work -- `areaSummary` already counts it that
// way (`filesLaneRetracted`). The queue line and the dry line beside it tallied
// `item.status`, and `retract` leaves the row `next` so no pick opens it: an
// all-retired queue read as `next 22` with the line that exists to warn triage
// has stopped, while `pick --triage` refused every row. That was the state main
// was in after the d() sweep, and it told a worker looking for supply that the
// supply was there.
//
// Both spellings of a retirement count: the `retracted` field `retract` writes,
// and the `RETRACTED` notes prefix rows retired before the field existed carry.
function statusRetiredIsNotWork
(dir) {
  let json, out

  writeRowsCommitted(dir, [ queueRow('p1', { status: 'next',
                                             retracted: 'superseded; refiled' }) ])
  out = loop(dir, [ 'status' ])
  equal(/^queue .*next 0\b/m.test(out), true, 'a retired row is not dispatchable: ' + out)
  equal(/^queue .*retired 1\b/m.test(out), true, 'and the line says it is retired: ' + out)
  equal(out.includes('no ready row'), false,
        'so the starved-queue line is not printed for a queue with no work: ' + out)

  json = JSON.parse(loop(dir, [ 'status', '--json' ]))
  equal((json.counts.next || 0), 0, 'the machine-readable count agrees: ' + json.counts.next)
  equal(json.counts.retired, 1, 'the row is counted under retired: ' + json.counts.retired)

  writeRowsCommitted(dir, [ queueRow('p1', { status: 'next',
                                             area: 'core',
                                             notes: 'RETRACTED: superseded by p2' }) ])
  out = loop(dir, [ 'status' ])
  equal(/^queue .*retired 1\b/m.test(out), true, 'a notes-marked retirement counts too: ' + out)
  equal(out.includes('core: 1 open'), false, 'and it is no open work for its area: ' + out)
}

test('status', 'counts a retired row as retired, not as dispatchable work',
     withRepo(statusRetiredIsNotWork))

// A turn's report lives where the supervisor reads it, not where the worker's
// shell happens to stand: `LOOP_STATE` is the supervisor's answer at spawn, and
// without it a lane worker's `bin/loop.mjs` resolves its own checkout.
function outcomeWritesTheRunState
(dir) {
  let file, out

  Fs.mkdirSync(Path.join(dir, 'out', 'loop'), { recursive: true })
  Fs.writeFileSync(Path.join(dir, 'out', 'loop', 'worker-1.json'),
                   JSON.stringify({ job: 'worker-1', sessionID: 'ses_x' }) + '\n')
  out = loopRaw(dir, [ 'outcome', '2', '--why', 'no row' ],
                { LOOP_WORKER: '1', LOOP_STATE: Path.join(dir, 'out', 'loop') })
  equal(out.status, 0, out.out)
  equal(out.out.includes('nothing available'), true, out.out)
  file = Path.join(dir, 'out', 'loop', 'worker-1.outcome.json')
  equal(JSON.parse(Fs.readFileSync(file, 'utf8')).code, 2)
  equal(JSON.parse(Fs.readFileSync(file, 'utf8')).why, 'no row')
  // Anything that is not one of the three answers must not be recorded as
  // "did work" by accident -- `Number('')` is 0, so presence is part of the test.
  out = loopRaw(dir, [ 'outcome', '7' ],
                { LOOP_WORKER: '1', LOOP_STATE: Path.join(dir, 'out', 'loop') })
  equal(out.status, 2, 'a code that is not an outcome is refused: ' + out.out)
  out = loopRaw(dir, [ 'outcome' ],
                { LOOP_WORKER: '1', LOOP_STATE: Path.join(dir, 'out', 'loop') })
  equal(out.status, 2, 'a missing code is refused too: ' + out.out)
}

test('outcome', 'writes the answer where the supervisor reads it', withRepo(outcomeWritesTheRunState))

// `opencode run` exits 0 whenever a turn finished, so the process status cannot
// say "nothing available". Before the worker's own report every empty turn
// counted as work, `--idle-limit` never fired, and settle ran on empty turns.
function supervisorHearsTheOutcome
(dir) {
  let res

  res = supervisor(dir, [ '--workers', '1', '--idle-limit', '2', '--backoff', '0',
                          '--cmd', 'node ' + loopPath + ' outcome 2; exit 0' ])
  equal(res.code, 0, res.out)
  equal(res.out.includes('nothing available'), true, 'the turn\'s own answer: ' + res.out)
  equal(res.out.includes('the queue stayed empty for 2 workers in a row'), true,
        'so the idle limit applies despite the 0 exit: ' + res.out)
}

test('loop-run', 'a worker\'s reported outcome outranks a 0 process exit',
     withRepo(supervisorHearsTheOutcome))

// A live lane is somebody's item. `carry` stashes a dirty tree, and a worker's
// tree is dirty by definition while it writes its failing test; running it once
// took two live peers' edits, dropping an untracked test file.
function carryLeavesALiveLaneAlone
(dir) {
  let out

  Fs.writeFileSync(Path.join(dir, '.gitignore'), 'node_modules\next/*/lib\nwt/\n')
  writeRowsCommitted(dir, [ queueRow('p1', { status: 'ready', files: [ 'a.js' ] }) ])
  loop(dir, [ 'lanes-up' ])
  Fs.writeFileSync(Path.join(lane(dir, 1), 'wip.js'), 'work in progress\n')
  Claims.claim(Path.join(dir, 'wt', 'bred-loop'), 'p1',
               { lane: 'a1',
                 pid: process.pid,
                 host: Os.hostname(),
                 expires: new Date(Date.now() + 600000).toISOString() })
  out = loop(dir, [ 'carry' ])
  equal(Fs.existsSync(Path.join(lane(dir, 1), 'wip.js')), true,
        'the lane kept its work: ' + out)
  equal(out.includes('live claim on p1'), true, 'and carry says which claim kept it: ' + out)
}

test('carry', 'leaves a lane with a live claim alone', withRepo(carryLeavesALiveLaneAlone))

// The same rule for the operator's reset. A clean lane is clean only for an
// instant: a worker between `pick` and its first write is reset out from under
// itself, which loses the edit or leaves it behind the commit it is about to make.
function lanesUpLeavesALiveLaneAlone
(dir) {
  let before, out

  Fs.writeFileSync(Path.join(dir, '.gitignore'), 'node_modules\next/*/lib\nwt/\n')
  loop(dir, [ 'lanes-up' ])
  before = git(lane(dir, 1), [ 'rev-parse', 'HEAD' ])
  git(dir, [ 'commit', '-qm', 'advance', '--allow-empty' ])
  Claims.claim(Path.join(dir, 'wt', 'bred-loop'), 'p1',
               { lane: 'a1',
                 pid: process.pid,
                 host: Os.hostname(),
                 expires: new Date(Date.now() + 600000).toISOString() })
  out = loop(dir, [ 'lanes-up' ])
  equal(out.includes('live claim on p1'), true, 'it says why the lane was kept: ' + out)
  equal(git(lane(dir, 1), [ 'rev-parse', 'HEAD' ]), before,
        'the lane is still where its worker left it')
}

test('lanes-up', 'leaves a lane with a live claim alone', withRepo(lanesUpLeavesALiveLaneAlone))

// A lane handed out behind main measures an old tree: ch342's first red run
// reported five dead names because the lane predated the rule fix that found two
// more. The pick brings a free lane to main before the worker writes anything.
function pickBringsALaneToMain
(dir) {
  let tip

  Fs.writeFileSync(Path.join(dir, '.gitignore'), 'node_modules\next/*/lib\nwt/\n')
  writeRowsCommitted(dir, [ queueRow('p1', { status: 'ready', files: [ 'a.js' ] }) ])
  loop(dir, [ 'lanes-up' ])
  git(dir, [ 'commit', '-qm', 'advance', '--allow-empty' ])
  tip = git(dir, [ 'rev-parse', 'main' ])
  loop(dir, [ 'pick', '--claim', '--n', '1' ])
  equal(git(lane(dir, 1), [ 'rev-parse', 'HEAD' ]), tip,
        'the lane is at main before the worker starts')
}

test('pick', 'brings a free lane to main before handing it out', withRepo(pickBringsALaneToMain))

// Working a row twice is how ch346 got two landings and two notes: one worker's
// merge parked on a doc/ conflict, a peer carried and landed it, and the first
// worker then landed its replay. Once main has the trailer, the work is there.
function mergeSaysAlreadyLanded
(dir) {
  let out, tip

  Fs.writeFileSync(Path.join(dir, '.gitignore'), 'node_modules\next/*/lib\nwt/\n')
  writeRowsCommitted(dir, [ queueRow('p1', { status: 'ready', files: [ 'a.js' ], proof: 'true' }) ])
  loop(dir, [ 'lanes-up' ])
  Fs.writeFileSync(Path.join(dir, 'a.js'), 'x\n')
  git(dir, [ 'add', 'a.js' ])
  git(dir, [ 'commit', '-qm', 'work\n\nLoop-item: p1' ])
  loop(dir, [ 'pick', '--claim', '--n', '1' ])
  // A peer lands it while this worker still holds the claim -- the ch346 shape.
  // What a real landing leaves is the item commit and its line in the log; a
  // commit with the trailer and no log entry is a stray, and the gate must still
  // refuse it, which is a different test.
  Fs.writeFileSync(Path.join(dir, 'doc', 'loop', 'merges.jsonl'),
                   JSON.stringify({ id: 'p1', lane: 'a1', hash: git(dir, [ 'rev-parse', 'HEAD' ]) }) + '\n')
  git(dir, [ 'add', 'doc/loop/merges.jsonl' ])
  git(dir, [ 'commit', '-qm', 'log' ])
  tip = git(dir, [ 'rev-parse', 'HEAD' ])
  out = loopRaw(dir, [ 'merge', 'p1', '--no-suite' ])
  equal(out.status, 0, 'it succeeds: the worker did what it could: ' + out.out)
  equal(out.out.includes('already on main'), true, 'and says so: ' + out.out)
  equal(git(dir, [ 'rev-parse', 'HEAD' ]), tip, 'nothing landed twice')
}

test('merge', 'says a row is already on main instead of landing it twice',
     withRepo(mergeSaysAlreadyLanded))

// Two settle processes race by construction: the supervisor settles after a
// worker, and the worker's own merge settles before rebasing. Both may write the
// same queue, and the loser's `git commit` used to exit 1 and take the whole
// settle down with an uncaught exception. A write that changed nothing is not a
// failure -- `note` twice with the same words is the deterministic shape of it.
function aQuietWriteIsNotAnError
(dir) {
  let out

  Fs.writeFileSync(Path.join(dir, '.gitignore'), 'node_modules\next/*/lib\nwt/\n')
  writeRowsCommitted(dir, [ queueRow('p1', { status: 'ready' }) ])
  loop(dir, [ 'note', 'p1', 'the same words' ])
  out = loopRaw(dir, [ 'note', 'p1', 'the same words' ])
  equal(out.status, 0, 'a second identical note does not crash: ' + out.out)
  equal(out.out.includes('noted    p1'), true, out.out)
}

test('queue writes', 'a write that changes nothing is not an error',
     withRepo(aQuietWriteIsNotAnError))

// These tests build real repositories and spawn the tool, which takes seconds
// and is slower still while the pre-commit hook runs `check` beside the suite.
// Mocha's 2s default turned that load into a flaky failure.
let timeout

timeout = 30000

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     function
                                                                                                     () {
                                                                                                       this.timeout(timeout)
                                                                                                       return t.cb()
                                                                                                     }))))
