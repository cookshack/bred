#!/usr/bin/env node

// The supervisor: keep N workers running until the run's clock says stop.
//
// Why a supervisor rather than one long agent: the previous rig was a single
// scheduler that died of context exhaustion after a few hours, taking the run
// with it. A worker here is short-lived -- it takes one item, lands it, exits --
// so a worker dying costs one item, and the supervisor's job is only the part
// that has to survive: spawn, notice, settle, respawn, stop.
//
// What it does on each worker exit, in this order:
//   1. record the exit in out/loop/log.jsonl, with the code and, for a failure,
//      the tail of the worker's own output (out/loop/worker-<n>.log),
//   2. `bin/loop.mjs settle` after a worker that did work -- a worker never
//      settles, by design, so the queue it leaves behind is derived here,
//   3. decide: exit 0 respawns at once; exit 2 means the queue is empty, so back
//      off and try again; exit 1 is a failure, so back off longer and stop after
//      too many in a row.
//
// The stop conditions are the clock's `stopNew`/`deadline` and two counters that
// stop a rig that would otherwise spin: consecutive idle exits and consecutive
// failures. A stopped rig says why, in the log and on stdout, so "it stopped" is
// never a mystery.
//
//   bin/loop-run.mjs                       the real thing, three workers
//   bin/loop-run.mjs --workers 2 --once    two workers, then stop
//   bin/loop-run.mjs --cmd 'node fake.mjs' a stand-in worker instead of opencode
//
// Interface (for tests, and for a script that wants to drive it):
//   main(argv) -> exit code

import { spawn, spawnSync } from 'node:child_process'
import Fs from 'node:fs'
import Path from 'node:path'
import { fileURLToPath } from 'node:url'

import * as Clock from './loop-clock.mjs'
import * as RunState from './loop-run-state.mjs'
import * as Child from './loop-subagent.mjs'

let root, args, state, message

// `LOOP_ROOT` lets a test run the supervisor against a scratch repository: the
// canonical-checkout guard and the settle it drives both operate on `root`, so
// pointing it elsewhere is the only way to exercise them off the real queue.
root = process.env.LOOP_ROOT || Path.join(Path.dirname(fileURLToPath(import.meta.url)), '..')

// The prompt a worker gets. Deliberately one line: `doc/Loop-prompt.md` is the
// contract and it is in the repository, so this points at it rather than
// becoming a second, staler copy.
message = 'You are one worker on the Bred loop. Read doc/Loop-prompt.md and follow it exactly: ' +
          'take one item with `bin/loop.mjs pick --claim --n 1 --ttl 720 --triage`, do it, merge it, ' +
          'note it, then exit 0. Do not start a second item.'

function flag
(name) {
  return args.includes(name) ? 1 : 0
}

function option
(name, fallback) {
  let i

  i = args.indexOf(name)
  if ((i < 0) || (args[ i + 1 ] == undefined))
    return fallback
  return args[ i + 1 ]
}

function num
(name, fallback) {
  let v

  v = option(name)
  return (v == undefined) ? fallback : Number(v)
}

// A rig line, also appended to `out/loop/run.log`.
//
// `run.out` is where the rig's stdout is usually sent, and it is not readable: a
// worker's suite prints its debug through the same descriptor, so the rig's own
// 102 lines came out of 71796 on the first unattended night (checked). The mirror
// holds the rig lines only, which is what a reader wants to tail; `run.out` stays
// as the raw firehose for a crash nobody predicted.
function say
(text) {
  let file

  console.log(text)
  file = Path.join(RunState.dir(root), 'run.log')
  try {
    Fs.appendFileSync(file, text + '\n')
  }
  catch {
    // The log is a convenience, not the run: a rig that cannot write it still
    // runs, and the same line is on stdout.
  }
}

// A write of the rig's own state failing is a failure to run: `RunState.log` and
// `RunState.beat` name the file they could not write, and this prints that one
// line and stops. Without it the throw came out of a logger as a raw Node stack,
// which names no rig, no file and no reason -- and an unattended run's own line
// is the only account anyone gets. `bin/hours` reports the same failure the same
// way (test/loop.mjs's hoursSaysWhyItCouldNotWrite).
function fail
(err) {
  console.error('loop-run: ' + (err?.message || err))
  return 1
}

// The server both halves of a worker use: the one `openSession` creates the
// child on, and the one `opencode run` joins it through.
//
// They must be the same one, and by default they are not. `opencode run` talks to
// the *background service* unless told otherwise, which is a second server with
// its own event bus over the same session store: the child is created on bred's
// server, so bred adopts it and draws a tab, and then every part of its turn is
// published on a stream bred never subscribes to. The tab stays empty for the
// whole run and `session.active` on bred's server does not list the child, so the
// lane reconciles to "finished" while its worker is still working -- which is
// exactly what made three live workers read as empty, ticked tabs.
function serverUrl
() {
  return option('--server', process.env.OPENCODE_URL || 'http://127.0.0.1:4096')
}

// The session the workers are children of. `--parent` wins, then this process's
// own `OPENCODE_SESSION_ID`, which is set when the supervisor is started from a
// Code buffer -- that is what makes a worker a lane in that buffer's UI. Zero
// means none: the rig still runs, the workers are just top-level sessions.
function parentSession
() {
  let id

  id = option('--parent', process.env.OPENCODE_SESSION_ID)
  return ((id == undefined) || (id == 0) || (String(id).length == 0)) ? 0 : id
}

// Create the child session a worker will join, or 0 when there is no parent (or
// no server to talk to). Never throws: a rig that cannot reach the server should
// run its workers as top-level sessions rather than not run at all.
async function openSession
(n) {
  let parent, cmd, res

  // A `--cmd` worker is a stand-in, not `opencode run`: it cannot join a session,
  // and creating one would leave an empty child chat behind for every spawn. The
  // tests drive the supervisor this way on purpose, so this is also what keeps a
  // suite run from filling the project's session store.
  cmd = option('--cmd')
  if (typeof cmd == 'string')
    return { sessionID: 0, why: 'a --cmd worker has no session', quiet: 1 }
  parent = parentSession()
  if (parent == 0)
    return { sessionID: 0, why: 'no parent session' }
  try {
    res = await Child.start({ parent,
                              title: RunState.label(root, n),
                              agent: option('--agent', 'build'),
                              model: model(),
                              url: serverUrl(),
                              dir: root })
  }
  catch (err) {
    return { sessionID: 0, why: err.message }
  }
  if (res.sessionID == 0)
    return { sessionID: 0, why: res.why || 'no session' }
  return { sessionID: res.sessionID, model: res.model }
}

// The supervisor runs `settle` after every worker, and `settle` refuses outside
// the canonical checkout -- `root` resolves from the script, so from a lane it
// would write that lane's queue and lose it. Refusing at startup says so once,
// instead of failing every worker's settle with the same line.
function canonical
() {
  let res, dirs

  res = spawnSync('git', [ 'rev-parse', '--git-dir', '--git-common-dir' ],
                  { cwd: root, encoding: 'utf8' })
  if (res.status)
    return 0
  dirs = (res.stdout || '').trim().split('\n')
  return (dirs.length == 2) && (dirs[ 0 ] == dirs[ 1 ]) ? 1 : 0
}

// The clock, read the same way `bin/loop.mjs clock` reads it, so the supervisor
// and the command disagree only if the file changed under them. It is the loop's
// own untracked state, not the queue: a clock write must not dirty `doc/`.
function budget
() {
  let clock

  clock = Clock.load()
  if (clock == 0)
    return { why: 'no run clock; arm one with `bin/hours N` (' + Clock.path() + ')' }
  return Clock.budget(clock, Date.now(), 0)
}

function stopWhy
(b) {
  if (b.clock == undefined)
    return b.why
  if ((b.clock.state == 'active') == 0)
    return 'the run is ' + b.clock.state
  if (b.stopNewInMs <= 0)
    return 'stopNew passed ' + Clock.duration(-b.stopNewInMs) + ' ago'
  return ''
}

// One worker's output goes to its own file: three interleaved transcripts on one
// tty is unreadable, and the tail of a failed worker's file is the first thing
// anyone looks at.
function workerLog
(n) {
  return Path.join(RunState.dir(root), 'worker-' + n + '.log')
}

function tail
(file, n) {
  let text

  try {
    text = Fs.readFileSync(file, 'utf8')
  }
  catch {
    return []
  }
  return text.split('\n').filter(l => l.length > 0).slice(-n)
}

// Each run starts with a fresh transcript, so a tail after a failure is this
// worker's failure and not the one before it.
function truncate
(file) {
  try {
    Fs.writeFileSync(file, '')
  }
  catch {
    // A log that cannot be reset is still a log.
  }
}

// The worker's model: --model, or LOOP_MODEL, or -- when the rig is started from
// a Code chat -- the parent session's model. There is no built-in default and no
// ambient fallback: a top-level worker left to opencode would use whichever model
// that server happened to pick, and the old hardcoded default went stale when the
// TUI moved off Goat. Startup refuses a top-level run that names no model.
function model
() {
  let ref

  ref = option('--model', process.env.LOOP_MODEL)
  return (ref == undefined || ref.length == 0) ? undefined : ref
}

// The worker command. `--cmd` exists so a test can drive the supervisor without
// a model in the loop; the default is the real thing.
//
// Every worker goes through one `sh -c` whose only job is to publish its own pid
// as `LOOP_WORKER_PID` and `exec` the real command, so the pid it publishes is
// the pid that lives for the worker's whole life. That matters because `pick
// --claim` puts the pid in the lease: a lease naming the worker ends the moment
// the worker does. Without it a killed worker holds its lane and its item for
// the full ttl, and an unattended rig reads that as "busy" for an hour.
//
// The prompt goes on stdin, never in argv. `opencode run` re-quotes a message
// argument that contains a space (`formatMessage` in the CLI's run command), so
// passing the one-line prompt as an argument delivered it wrapped in literal
// double quotes -- every worker's transcript opened with `"You are one worker
// ...`. With no message argument the CLI reads stdin instead, verbatim.
function spawnWorker
(n, session) {
  let file, out, env, cmd, argv, child

  file = workerLog(n)
  truncate(file)
  // A slot outlives the turn in it: last turn's report must not answer for this
  // one if this worker crashes before it can write its own.
  Fs.rmSync(Path.join(RunState.dir(root), 'worker-' + n + '.outcome.json'), { force: true })
  out = Fs.openSync(file, 'a')
  env = Object.assign({}, process.env,
                      { LOOP_WORKER: String(n),
                        // Where `bin/loop.mjs outcome` writes the turn's answer.
                        // The worker's shell resolves it from the checkout too,
                        // but a `--cmd` fixture runs from a scratch repo and must
                        // not write into the real run's state.
                        LOOP_STATE: RunState.dir(root) })
  cmd = option('--cmd')
  argv = (cmd == undefined)
           ? [ 'opencode',
               'run',
               '--auto',
               '--agent', option('--agent', 'build') ]
             // Omitted when a child session was created: the session already carries
             // the parent's model, and `opencode run` uses that rather than falling
             // back to whatever the ambient server default is.
             .concat(model() == undefined ? [] : [ '--model', model() ])
             // Named explicitly, because the default is the background service
             // rather than this server: see `serverUrl`.
             .concat([ '--server', serverUrl() ], session ? [ '--session', session ] : [])
           : [ 'sh', '-c', cmd ]

  child = spawn('sh',
                [ '-c', 'LOOP_WORKER_PID=$$; export LOOP_WORKER_PID; exec "$@"', 'sh' ].concat(argv),
                { cwd: root, env, stdio: [ cmd == undefined ? 'pipe' : 'ignore', out, out ] })
  if (cmd == undefined) {
    // A worker that dies before this write lands gives EPIPE on this stream; the
    // child's own 'error' is what reports that, so the stream's is swallowed.
    child.stdin.on('error', () => 0)
    child.stdin.end(message + '\n')
  }
  return child
}

function loopCmd
(...argv) {
  let res

  res = spawnSync(process.execPath, [ 'bin/loop.mjs' ].concat(argv),
                  { cwd: root, encoding: 'utf8', timeout: 120000 })
  return { code: res.status == undefined ? 1 : res.status,
           text: ((res.stdout || '') + (res.stderr || '')).trim() }
}

// `settle` is the supervisor's, not the worker's: a worker that settled would
// write the queue from a lane and lose it (see `canonical()` in bin/loop.mjs).
function settle
() {
  let res

  res = loopCmd('settle')
  if (res.code == 0)
    return 1
  say('settle     failed: ' + (res.text || 'exit ' + res.code))
  return 0
}

function beat
() {
  let jobs

  jobs = Object.keys(state.running).sort()
  RunState.beat(root, 'supervisor',
                { workers: state.workers,
                  running: jobs.length,
                  items: jobs.map(n => 'worker-' + n) })
  // The slot's heartbeat names the session running in it. That pairing is what
  // lets `pick --claim`, which runs inside the agent and can see only
  // `OPENCODE_SESSION_ID`, name the process that will outlive the call -- see
  // `pidForSession` in bin/loop.mjs. Without it a worker's lease named no
  // holder and outlived the worker for the whole ttl (th39).
  jobs.forEach(n => RunState.beat(root, 'worker-' + n,
                                  { step: 'working',
                                    sessionID: state.running[ n ].sessionID || undefined,
                                    since: new Date(state.running[ n ].started).toISOString() }))
}

function runOne
(n) {
  let started, finish

  finish = (code, how) => {
             let reported, sessionID

             if (state.running[ n ] == undefined)
               return
             // The exited record keeps its session: `pick` resolves a lease that
             // names only a session through this pairing, so dropping it at the
             // worker's exit would leave that lease looking like an expiry with
             // nothing to check it against until the slot is reused.
             sessionID = state.running[ n ].sessionID
             delete state.running[ n ]
             // The worker's own account outranks its process status: a turn that
             // took nothing exits 0, same as a turn that landed an item.
             reported = reportedOutcome(n)
             RunState.beat(root, 'worker-' + n,
                           { step: 'exited ' + how,
                             exit: (reported == undefined ? code : reported.code),
                             process: code,
                             reported: (reported == undefined ? 0 : 1),
                             ms: Date.now() - started,
                             sessionID: sessionID || undefined })
             state.exits.push({ n,
                                code: (reported == undefined ? code : reported.code),
                                process: code,
                                reported: (reported == undefined ? 0 : 1),
                                why: (reported == undefined ? undefined : reported.why),
                                ms: Date.now() - started })
             drainWaiters()
           }

  started = Date.now()
  // The slot is taken NOW, before the session exists, because `state.running` is
  // what `freeSlot` and the loop's "is anything running" test read. Leaving it
  // empty until the child spawns made `runLoop` hand the same slot out again on
  // every pass and then break out with nothing running, so the rig started and
  // stopped without spawning a worker.
  state.running[ n ] = { child: 0, started }
  // The session is created before the worker so it can join it instead of
  // making a top-level one. `openSession` answers 0 when there is no parent to
  // attach to, and then the worker runs exactly as it did before.
  openSession(n).then(open => begin(n, open, started, finish))
}

// Start worker `n`'s subprocess now that its session exists. Split out of
// `runOne` because creating the session is asynchronous and this codebase
// indents a `.then` callback's body to the arrow rather than the statement.
function begin
(n, open, started, finish) {
  let child

  if (state.running[ n ] == undefined)
    return
  // A stop can land while the session is being created -- a signal, the clock, or
  // a failed settle. On main the slot was never reserved, so this function always
  // returned early and could not spawn after a stop; now it can, and a worker
  // started here would be one `killAll` has already passed by.
  if (state.stopping) {
    delete state.running[ n ]
    drainWaiters()
    return
  }
  // A top-level worker with no model would let opencode choose any ambient model.
  // `main` refuses that at startup for a plain-shell run; this also covers a
  // parented run whose child session could not be created or whose parent has no
  // model, where dropping to a top-level worker would lose the inherited model.
  if ((option('--cmd') == undefined) && (model() == undefined) &&
      ((open.sessionID == 0) || (open.model == undefined))) {
    Fs.rmSync(Path.join(RunState.dir(root), 'worker-' + n + '.outcome.json'), { force: true })
    say('worker ' + n + '  no model (' + (open.why || 'the parent session has no model') +
        '); pass --model or set LOOP_MODEL')
    finish(1, 'no model')
    return
  }
  child = spawnWorker(n, open.sessionID)
  // The slot was reserved before the session existed; fill in the child rather
  // than replacing the record, so `started` stays what `runOne` recorded.
  state.running[ n ].child = child
  // Kept on the slot so every `beat()` pairs the session with the process, and
  // so `pick --claim` can name the worker's pid from the session it sees.
  state.running[ n ].sessionID = open.sessionID
  RunState.beat(root, 'worker-' + n,
                { step: open.sessionID ? 'working' : 'working (no session)',
                  sessionID: open.sessionID || undefined,
                  since: new Date(started).toISOString() })
  RunState.log(root, { event: 'spawn', worker: n, sessionID: open.sessionID || undefined })
  // `quiet` is for a `--cmd` stand-in, which has no session by design; the real
  // rig saying it has no parent is worth a line, and saying that once per worker
  // for a worker that never had a session is just noise in every test run.
  if ((open.sessionID == 0) && (open.quiet == undefined))
    say('worker ' + n + '  no child session (' + open.why + '); running top-level')
  // The worker's pid, where `pick` can find it. The pid only exists after the
  // fork, so it cannot be in the environment the fork was given. `pick` finds it
  // by the session id it can see (`worker-<n>.json` names it) or by `LOOP_WORKER`,
  // and puts it in its claim, which is what makes a killed worker's lease die
  // with it rather than holding its lane.
  if (child.pid) {
    let pidFile

    pidFile = Path.join(RunState.dir(root), 'worker-' + n + '.pid')
    Fs.writeFileSync(pidFile, String(child.pid) + '\n')
  }
  beat()
  child.on('error', err => {
                      say('worker ' + n + '  cannot start: ' + err.message)
                      finish(1, 'error')
                    })
  child.on('exit', (code, signal) => {
                     if (code == undefined)
                       return finish(1, String(signal))
                     return finish(code, String(code))
                   })
}

function drainWaiters
() {
  while ((state.waiters.length > 0) && (state.exits.length > 0))
    state.waiters.shift()()
}

// The policy, in one place and in the order a reader asks the questions. Returns
// how long to wait before the next spawn, or 0 to spawn at once.
function afterExit
(r) {
  state.rounds += 1
  RunState.log(root, { event: 'exit', worker: r.n, code: r.code, process: r.process, ms: r.ms })
  say('worker ' + r.n + '  exit ' + r.code + '  ' + Clock.duration(r.ms) + '  (' +
      (r.code == 0 ? 'did work' : (r.code == 2 ? 'nothing available' : 'failed')) + ')' +
      (r.reported ? '  [reported; process ' + r.process + ']' : ''))

  if (r.code == 0) {
    state.idle = 0
    state.fails = 0
    state.parks = 0
    if (settle() == 0)
      state.fails += 1
    return 0
  }

  if (r.code == 2) {
    state.idle += 1
    state.fails = 0
    state.parks = 0
    RunState.log(root, { event: 'idle', worker: r.n, consecutive: state.idle })
    if (state.idle >= num('--idle-limit', 5)) {
      let b, why

      b = budget()
      why = 'the queue stayed empty for ' + state.idle + ' workers in a row'
      if (b.clock == undefined)
        why += '; ' + b.why
      else
        why += '; stopNew in ' + Clock.duration(b.stopNewInMs)
      return stop(why)
    }
    return backoffMs()
  }

  // A park is not a failure. The worker contract says to park honestly when an
  // item cannot be finished -- leave the commit, keep the patch, release the
  // claim, exit 1 -- and that is recorded work: the branch and patch are there
  // for the next attempt. Counting it against `--fail-limit` means two honest
  // parks stop a run that is doing fine, which is what happened on the first
  // real run: two parks in a row out of three, with 38 minutes still to run.
  //
  // It is not a success either: nothing landed, so it must not clear the failure
  // streak or trigger a settle that would find no merge. It gets its own counter
  // and its own higher bound, and the backoff is the same as a failure's because
  // whatever blocked it is usually still there. The bound is "parks in a row", so
  // every other exit (a success, an empty queue, a failure) clears it -- it was
  // never cleared, and a run that parked occasionally stopped with "3 parks in a
  // row" while a success had broken every streak.
  if (parked(r.n) == 1) {
    state.parks += 1
    state.idle = 0
    tail(workerLog(r.n), 3).forEach(l => say('           ' + l))
    RunState.log(root, { event: 'park',
                         worker: r.n,
                         consecutive: state.parks,
                         text: tail(workerLog(r.n), 3).join(' / ') })
    if (state.parks >= num('--park-limit', 6))
      return stop(state.parks + ' parks in a row; see out/loop/worker-' + r.n + '.log')
    return backoffMs()
  }

  state.fails += 1
  state.idle = 0
  state.parks = 0
  tail(workerLog(r.n), 3).forEach(l => say('           ' + l))
  RunState.log(root, { event: 'fail',
                       worker: r.n,
                       consecutive: state.fails,
                       text: tail(workerLog(r.n), 3).join(' / ') })
  if (state.fails >= num('--fail-limit', 3))
    return stop(state.fails + ' failures in a row; see out/loop/worker-' + r.n + '.log')
  return backoffMs()
}

// A worker that parked says so with `merge`'s own word, and its log is the only
// place that survives the exit. The exit code alone cannot carry this: a worker
// that lands an item and then runs `check` may exit 1 for a reason that has
// nothing to do with failing, and a park and a crash are both 1.
// What the worker said it did, before it exited.
//
// The supervisor used to classify a turn by the exit status of the command it
// spawned, and that cannot carry the answer: the command is `opencode run`,
// which exits 0 whenever the turn finished, so a turn that took no item and a
// turn that landed one looked identical. Across `out/loop/log.jsonl` there were
// 322 zeros and no twos, `--idle-limit` never tripped, and `settle` ran after
// turns with nothing to settle. The worker writes `bin/loop.mjs outcome
// <0|1|2>` before it exits; a turn that crashed before reporting has no file,
// and that is the case the process status does report correctly.
//
// The file is read once and deleted, so a slot reused by the next turn starts
// clean even if the previous worker wrote it and then hung.
function reportedOutcome
(n) {
  let file, rec

  file = Path.join(RunState.dir(root), 'worker-' + n + '.outcome.json')
  try {
    rec = JSON.parse(Fs.readFileSync(file, 'utf8'))
  }
  catch {
    return undefined
  }
  Fs.rmSync(file, { force: true })
  if ([ 0, 1, 2 ].includes(rec.code) == 0)
    return undefined
  return { code: rec.code, why: rec.why || '' }
}

function parked
(n) {
  let text

  try {
    text = Fs.readFileSync(workerLog(n), 'utf8')
  }
  catch {
    return 0
  }
  return (text.includes('parked') || text.includes('park honestly')) ? 1 : 0
}

function stop
(why) {
  say('stop       ' + why)
  RunState.log(root, { event: 'stop', why })
  state.why = why
  state.stopping = 1
  return 0
}

// Stop starting new work, and let the workers that are running finish the item
// they are on. Unlike `stop`, this is a request and not a kill: a worker is
// mid-item, has a lease on its lane, and killing it strands both (the lease
// holds the lane for the full ttl and the patch is left in a worktree nobody
// will look at). Every other stop path ends the *round*, by design; this ends the
// *rig* without costing the work in flight.
//
// It is a file request rather than a signal because a signal has to be delivered
// to this process specifically, and the common case is a person who started the
// rig from a shell they have since closed. `bin/loop.mjs drain` writes the file,
// and the supervisor's own loop notices it after the next worker exit.
function drainPath
() {
  return Path.join(RunState.dir(root), 'drain')
}

function drainRequested
() {
  try {
    return Fs.existsSync(drainPath()) ? 1 : 0
  }
  catch {
    return 0
  }
}

function drain
() {
  if (state.stopping)
    return 0
  say('drain      no new work; waiting for ' + Object.keys(state.running).length +
      ' worker(s) to finish')
  RunState.log(root, { event: 'drain', workers: Object.keys(state.running).length })
  state.draining = 1
  state.drainingSince = Date.now()
  return 0
}

// A drain that outlives its workers is a rig that will never be seen to stop. A
// turn is bounded by the model and by `opencode run`, but the bound is loose --
// the longest turn seen on a real run was 1h39m -- so the backstop has to be
// longer than a turn, not shorter than it. When it fires the rig says so instead
// of exiting quietly, and it does not kill the workers: the `finally` in `main`
// skips `killAll` while draining, so a productive one is left to finish.
function drainExpired
() {
  let limit

  limit = num('--drain-limit', 180 * 60) * 1000
  return (state.draining == 1) && ((Date.now() - state.drainingSince) > limit)
}

// Longer after a failure than after an empty queue: an empty queue may fill from
// a worker's own `file`, whereas a failure is usually the model or a broken
// build, and hammering either burns the run.
function backoffMs
() {
  return num('--backoff', 120) * 1000
}

function sleep
(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

// Sleep in slices so a stop request is honoured quickly rather than after a
// two-minute backoff, and so the heartbeat keeps flowing while it waits. A drain
// ends the sleep too: it means "start nothing new", and the point of honouring it
// here is that the loop reaches its drain branch and exits instead of waiting out
// a backoff for a worker it is not going to start.
async function sleepBeating
(ms) {
  let end

  end = Date.now() + ms
  while ((Date.now() < end) && (state.stopping == 0) && (drainRequested() == 0)) {
    beat()
    await sleep(Math.max(200, Math.min(5000, end - Date.now())))
  }
}

// Kill every running worker. Called from the signal handler, where the user
// asked for the rig to stop now, and from the failure paths. NOT called when a
// drain ends the run: letting the in-flight workers finish is the whole point of
// a drain, and killing them there would be the stranding this exists to avoid.
function killAll
() {
  Object.keys(state.running).forEach(n => {
                                       try {
                                         // A slot reserved while its session is
                                         // being created has no child yet.
                                         state.running[ n ].child?.kill('SIGTERM')
                                       }
                                       catch {
                                         // Already gone.
                                       }
                                     })
}

function installSignal
() {
  let onSignal

  // A signal is "stop now", not "drain": the caller is a person at a terminal or
  // a service manager, and they can see the workers. The graceful path is
  // `bin/loop.mjs drain`, which is a file request and survives a closed shell.
  onSignal = sig => {
               say('signal     ' + sig + '; stopping workers')
               state.stopping = 1
               killAll()
             }
  process.on('SIGINT', () => onSignal('SIGINT'))
  process.on('SIGTERM', () => onSignal('SIGTERM'))
}

function freeSlot
() {
  let n

  n = 1
  while (n <= state.workers) {
    if (state.running[ n ] == undefined)
      return n
    n += 1
  }
  return 0
}

// The next finished worker, as a promise. Completions queue in `state.exits` and
// waiters are served oldest first, so a burst of exits is handled in the order
// they happened rather than in whatever order a race resolves.
function nextExit
() {
  return new Promise(resolve => {
                       state.waiters.push(() => resolve(state.exits.shift()))
                       drainWaiters()
                     })
}

// How often the drain branch stops waiting to re-read the backstop. An exit used
// to be the only thing that woke it, so a worker that never exits -- the one
// case the backstop exists for -- was never seen as overdue. A second is short
// enough that an exit is still noticed at once, and the poll costs nothing; the
// heartbeat has its own timer in `main`.
let drainTickMs

drainTickMs = 1000

// Fill every free slot, then handle one exit at a time. Serialising the queue
// work is deliberate: a worker's `settle` must not land while another's merge is
// mid-flight, and while the integration lock already refuses a second merge, a
// supervisor that fights the lock spends its time on retries instead of items.
// Whether the clock has passed its stopNew on a run that is otherwise active --
// the one stop that drains instead of killing. Split out of the loop so the rule
// reads as one thing rather than a chain of negations.
function passingClock
(b) {
  if (b.clock == undefined)
    return 0
  if ((b.clock.state == 'active') == 0)
    return 0
  return (b.stopNewInMs <= 0) ? 1 : 0
}

async function runLoop
() {
  let once, started

  once = flag('--once')
  started = 0

  while (state.stopping == 0) {
    let b, why, done

    // A drain is noticed here rather than in a separate watcher: the loop already
    // re-enters this test after every exit, and a request that arrives while a
    // worker is running is honoured on the next pass.
    if ((drainRequested() == 1) && (state.draining == 0))
      drain()
    if (drainExpired()) {
      stop('drain did not finish in ' + Clock.duration(Date.now() - state.drainingSince) +
           '; gave up waiting for ' + Object.keys(state.running).length + ' worker(s)')
      break
    }
    // While draining, no new worker is started, the clock no longer refuses a
    // finish, and the loop leaves as soon as the last one exits. It polls rather
    // than waiting on `nextExit` so the backstop above is re-read while a worker
    // is still running: an abandoned waiter would also consume the next exit
    // when one did arrive.
    if (state.draining == 1) {
      if (Object.keys(state.running).length == 0)
        break
      if (state.exits.length > 0) {
        afterExit(state.exits.shift())
        continue
      }
      await sleep(drainTickMs)
      continue
    }

    b = budget()
    why = stopWhy(b)
    if (why.length > 0) {
      // `stopNew` is a drain, not a kill: it is the clock's own way of saying "no
      // more new work", and `bin/hours 0` writes it while workers are running and
      // expects them to finish. A run that also had to be killed here would make
      // the documented graceful stop (`bin/hours 0`, `doc/Loop-workers.md`) strand
      // every in-flight item instead of landing it.
      //
      // Every other reason to stop is still a stop: a stopped run (`state`), an
      // unreadable clock, and the idle/park/fail limits below end the round, and
      // the workers go with it. Those are refusals to continue, not an instruction
      // to finish what is started.
      if (passingClock(b) && (Object.keys(state.running).length > 0)) {
        drain()
        continue
      }
      stop(why)
      break
    }

    // `--once` means one round of the pool, not one worker: every slot that was
    // free at the start is filled, and then it waits for all of them. Returning
    // on the first exit killed two workers mid-item and left their claims and
    // their lane edits behind, which is a failure mode the rig exists to avoid.
    if ((once == 0) || (started < state.workers)) {
      let n

      n = freeSlot()
      if (n > 0) {
        runOne(n)
        started += 1
        beat()
        if (Object.keys(state.running).length < state.workers)
          continue
      }
    }

    if (Object.keys(state.running).length == 0)
      break

    done = await nextExit()
    if (afterExit(done) > 0)
      await sleepBeating(backoffMs())
  }

  // A drain ends the run with the workers it waited for, so the supervisor must
  // not kill them on the way out: `main`'s `finally` calls `killAll`, and it has
  // to know the difference between leaving after a drain and being killed.
  return 0
}

export
async function main
(argv) {
  let b, why, timer

  args = argv || process.argv.slice(2)
  if (flag('--help')) {
    console.log('usage: bin/loop-run.mjs [--workers N] [--once] [--model ID] [--cmd CMD] ' +
                '[--parent SESSION] [--agent NAME] [--server URL] [--backoff SEC] ' +
                '[--idle-limit N] [--fail-limit N] [--park-limit N] [--drain-limit MIN]')
    return 0
  }

  state = { running: {},
            exits: [],
            waiters: [],
            stopping: 0,
            draining: 0,
            drainingSince: 0,
            why: '',
            workers: num('--workers', 3),
            idle: 0,
            fails: 0,
            parks: 0,
            rounds: 0 }
  try {
    Fs.mkdirSync(RunState.dir(root), { recursive: true })
  }
  catch (err) {
    return fail(err)
  }

  if (canonical() == 0) {
    console.error('loop-run: runs from the main checkout; a lane has its own queue, so every ' +
                  'settle it did would be lost')
    return 1
  }

  if (canonical() == 0) {
    console.error('loop-run: runs from the main checkout; a lane has its own queue, so nothing ' +
                  'it settled would be main\'s')
    return 1
  }

  if ((option('--cmd') == undefined) && (model() == undefined) && (parentSession() == 0)) {
    console.error('loop-run: no model: pass --model provider/model or set LOOP_MODEL ' +
                  '(or start from a Code chat to inherit its model)')
    return 1
  }

  b = budget()
  why = stopWhy(b)
  if (why.length > 0) {
    console.error('loop-run: not starting: ' + why)
    return 1
  }

  installSignal()
  // One run's lines, not every run's: `log.jsonl` is the history, and this is the
  // file to tail while one run is going.
  try {
    Fs.writeFileSync(Path.join(RunState.dir(root), 'run.log'), '')
  }
  catch {
    // Same rule as the append: a missing mirror does not stop a run.
  }
  try {
    RunState.log(root, { event: 'start',
                         workers: state.workers,
                         stopNew: new Date(b.clock.stopnew).toISOString() })
  }
  catch (err) {
    return fail(err)
  }
  say('start      ' + state.workers + ' worker(s), stopNew in ' + Clock.duration(b.stopNewInMs) +
      ', deadline in ' + Clock.duration(b.deadlineInMs))
  try {
    beat()
  }
  catch (err) {
    return fail(err)
  }

  // The heartbeat is what makes the rig visible from another container while it
  // works: a record whose `at` stops advancing is a rig that is gone.
  timer = setInterval(beat, 20000)
  timer.unref()

  try {
    await runLoop()
  }
  catch (err) {
    // A run-state write that fails mid-run -- a full disk, a state directory made
    // read-only under a run -- stops the rig here rather than crashing it out of
    // a heartbeat. The `finally` below still kills the workers and consumes a
    // drain request, which is what every other stop path does.
    return fail(err)
  }
  finally {
    clearInterval(timer)
    // A drained run has already waited for its workers, so killing here would
    // hit either nothing or a worker it deliberately let finish. Every other way
    // out of `runLoop` is a stop, where the workers must go.
    if (state.draining == 0)
      killAll()
    // The request is spent once it is honoured, or the next rig on this checkout
    // would drain on its first pass.
    if (drainRequested() == 1)
      try {
        Fs.unlinkSync(drainPath())
      }
      catch {
        // Nothing to remove.
      }
  }

  say('stopped    ' + state.rounds + ' worker(s) run' +
      (state.draining ? ' (drained)' : ''))
  RunState.log(root, { event: 'stopped',
                       rounds: state.rounds,
                       why: state.why || (state.draining ? 'drained' : '(end of run)') })
  RunState.beat(root, 'supervisor',
                { workers: state.workers, running: 0, step: 'stopped', rounds: state.rounds })
  return 0
}

function runCli
() {
  main(process.argv.slice(2)).then(code => process.exit(code), err => {
                                                                 console.error(err.stack || String(err))
                                                                 process.exit(1)
                                                               })
}

// Importable: a test drives `main` with a `--cmd` worker, so the supervisor's
// policy is testable without a model. Only a direct run starts one.
if (process.argv[ 1 ] == fileURLToPath(import.meta.url))
  runCli()
