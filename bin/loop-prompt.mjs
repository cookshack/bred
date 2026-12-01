#!/usr/bin/env node

// A rig whose workers are subagents of this chat, not separate processes.
//
// `bin/loop-run.mjs` starts `opencode run` per worker: a private server, a
// private session, output in `out/loop/worker-<n>.log` that nobody reads until
// something breaks. This does the same work with the same queue and the same
// clock, but each worker is a session created on the *running* server with
// `parentID` set to this chat, so bred puts it in a tab and lists it in the
// Assist sidebar (see `Subagent.adopt` in ext/code/subagent.mjs).
//
// What it does NOT do: call a tool. A script cannot -- `tools.subagent` is not
// reachable from Code Mode, and the server has no tool-invocation route. So the
// worker is an ordinary session that gets prompted, and the prompt is the same
// contract file the process rig uses:
//
//   bin/loop-prompt.mjs                  # watch three workers until stopNew
//   bin/loop-prompt.mjs --workers 1      # one lane
//   bin/loop-prompt.mjs --once           # one round, then stop
//   bin/loop-prompt.mjs --dry            # print what it would create
//
// Determinism: `pick --claim` is the lock, so items and lanes never cross. Only
// ONE worker is prompted at a time, because every agent shares one server
// process and the lease names a pid -- with one outstanding, the ttl is a
// backstop rather than the thing holding the lane.
//
// Interface (for tests):
//   main(argv) -> exit code

import { spawnSync } from 'node:child_process'
import Fs from 'node:fs'
import Path from 'node:path'
import { fileURLToPath } from 'node:url'

import * as Child from './loop-subagent.mjs'
import * as Clock from './loop-clock.mjs'
import * as RunState from './loop-run-state.mjs'

let root, args, state

root = Path.join(Path.dirname(fileURLToPath(import.meta.url)), '..')

// The prompt a worker gets. It defers to `doc/Loop-prompt.md` rather than
// copying it, so the rules cannot drift into two versions -- the difference
// from the process rig is that this agent is already in a visible session.
let message

message = 'You are one worker on the Bred loop, running as a subagent of the chat that started you. ' +
          'Read doc/Loop-prompt.md and follow it exactly: take one item with ' +
          '`bin/loop.mjs pick --claim --n 1 --triage`, do it, merge it, note it, then exit. ' +
          'Do not start a second item.'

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

function say
(text) {
  console.log(text)
}

function parentID
() {
  let id

  id = option('--parent') || process.env.OPENCODE_SESSION_ID
  return (id == undefined || id.length == 0) ? 0 : id
}

function queueFile
() {
  return Path.join(root, 'doc', 'loop', 'queue.json')
}

function budget
() {
  let clock, q

  try {
    q = JSON.parse(Fs.readFileSync(queueFile(), 'utf8'))
  }
  catch (e) {
    return { why: 'cannot read ' + Path.relative(root, queueFile()) + ': ' + e.message }
  }
  clock = Clock.read(q)
  if (clock == 0)
    return { why: 'no run clock; add run.start, run.deadline and run.stopNew to ' +
                  Path.relative(root, queueFile()) }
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

// One worker's transcript, in the same place the process rig puts one, so
// `status` and the log formats do not depend on which rig ran.
// Its own file: the process rig writes `worker-<n>.log` and the two would
// interleave into one unreadable transcript if both ever ran on this checkout.
function workerLog
(n) {
  return Path.join(RunState.dir(root), 'prompt-' + n + '.log')
}

function append
(n, text) {
  try {
    Fs.appendFileSync(workerLog(n), text + '\n')
  }
  catch {
    // A worker whose log cannot be written is still a worker.
  }
}

function beat
(extra) {
  RunState.beat(root, 'supervisor',
                Object.assign({ workers: state.workers, running: state.running, mode: 'subagent' },
                              extra))
}

// Keep a worker's own lease alive while it runs, without a pid.
//
// A worker here has no pid to name: the server runs every agent in one process,
// so the only pid a claim could record is one this script does not own, and
// `LOOP_WORKER` names a file written by the *process* rig's supervisor. An
// expiry is the honest holder, and this script knows the worker's real lifetime
// in a way the worker cannot: it knows the session id it created.
//
// A lease records that id, and this renews the leases that name it. Two mistakes
// this fixes, both found by running it:
//
//  - It built `claims/<lane>.json`, but a claim is written as `claims/<item>.json`
//    (`Claims.claim` names the file after the item), so it read nothing and every
//    renewal was a silent no-op.
//  - Renewing *every* claim meant a worker that timed out left its claim behind
//    and the next worker's timer pushed it forward, so the lane stayed leased
//    forever and the run wedged. Renewal belongs to the worker that owns it, and
//    the owner is `claim.sessionID` -- verified: a child's shell sees its own id
//    in `OPENCODE_SESSION_ID`.
//
// A worker that has not picked yet, or that answered "nothing available", holds
// nothing and so renews nothing.
function renewLeases
(loopDir, ttl, sessionID) {
  let dir, names

  dir = Path.join(loopDir == undefined ? state.loopDir : loopDir, 'claims')
  try {
    names = Fs.readdirSync(dir)
  }
  catch {
    // No claims directory yet: nothing has picked.
    return
  }
  names.filter(name => name.endsWith('.json')).forEach(name => renewOne(Path.join(dir, name), ttl,
                                                                        sessionID))
}

// Push one claim's expiry forward, if it is this worker's. A claim that names
// another session is not ours to keep alive: renewing it would let a worker that
// timed out hold its lane for the whole run.
function renewOne
(file, ttl, sessionID) {
  let minutes, rec

  try {
    rec = JSON.parse(Fs.readFileSync(file, 'utf8'))
  }
  catch {
    // Released between the readdir and the read, or half written.
    return
  }
  if ((sessionID == undefined) == 0 && (rec.sessionID == sessionID) == 0)
    return
  minutes = (ttl == undefined) ? state.ttl : ttl
  rec.expires = new Date(Date.now() + (minutes * 60000)).toISOString()
  Fs.writeFileSync(file, JSON.stringify(rec, null, 2) + '\n')
}

// Exported for the test that pins the naming and the ownership: the renewal used
// to build `claims/a1.json`, a path nothing wrote, and to renew every claim.
export
function renewLeasesForTest
(loopDir, ttl, sessionID) {
  return renewLeases(loopDir, ttl, sessionID)
}

// One timer per running worker, for that worker's session id.
function holdLeases
(sessionID) {
  let timer

  if (flag('--no-lease') || (sessionID == undefined))
    return () => {}
  timer = setInterval(() => renewLeases(undefined, undefined, sessionID), 5000)
  timer.unref()
  return () => clearInterval(timer)
}

// The lane this worker leased, by its session id, from the claim files.
//
// A claim is released when the item is merged, so this is read *after* the turn:
// a worker that timed out still holds one (nothing released it), and one that
// finished cleanly holds none and needs no carry.
function heldLane
(sessionID) {
  let dir

  if (sessionID == undefined)
    return 0
  dir = Path.join(state.loopDir, 'claims')
  try {
    return Fs.readdirSync(dir).filter(name => name.endsWith('.json')).reduce((found, name) => {
                                                                               let rec

                                                                               try {
                                                                                 rec = JSON.parse(Fs.readFileSync(Path.join(dir, name), 'utf8'))
                                                                               }
                                                                               catch {
                                                                                 return found
                                                                               }
                                                                               return (rec.sessionID == sessionID) ? rec.lane : found
                                                                             }, 0)
  }
  catch {
    return 0
  }
}

// Hand a lane's leftover work to the next attempt. `bin/loop.mjs carry` decides
// what to keep and where; this only says which worker left it, so the note it
// records comes from the right log.
function carry
(n, lane) {
  let res

  res = spawnSync(process.execPath, [ 'bin/loop.mjs', 'carry', '--worker', String(n) ]
    .concat(lane ? [ '--lane', lane ] : []),
                  { cwd: root, encoding: 'utf8', timeout: 60000 })
  String(res.stdout || '').split('\n').filter(l => l.length > 0).forEach(l => say(l))
  if (res.status)
    append(n, '== carry failed: ' + String(res.stderr || '').trim().slice(0, 300))
}

// A turn that did not finish has left its lane carrying work -- a commit, or a
// dirty tree. Recover it now, while we still know which worker it was: otherwise
// the next worker is refused the lane, or parks its own merge for a diff it did
// not write.
//
// Scoped to the lane this worker actually leased, never a sweep: a bare `carry`
// walks every lane and would stash a *peer's* live edits, which is the opposite of
// recovering work. A `done` turn released its claim and left the lane clean.
function recover
(n, res) {
  let lane

  if (res.ended == 'done')
    return
  lane = heldLane(res.sessionID)
  if (lane)
    carry(n, lane)
  else
    append(n, '== carried: nothing (no lane lease found)')
}

// Prompt one worker and wait for its turn to end. The event stream is the
// server's, so it also carries other chats' events; only this child's idle or
// error ends the turn, and the timeout is the backstop.
// What the `subagent` tool would give this child: the named agent, or the
// parent's own, which is the fallback that keeps the provider and variant right.
async function runOne
(client, n, parent) {
  let release

  // The lease outlives the pick and never outlives the turn: this worker's timer
  // renews only the claims that name its session, and it stops when it returns.
  release = () => {}
  try {
    let res

    // The lane this worker actually held, read from its own lease while it still
    // existed. `carry` must be scoped to it: a bare `carry` sweeps every lane and
    // would stash a *peer's* live edits, which is the opposite of recovering work.
    res = await Child.spawn({ client,
                              parent,
                              dir: root,
                              title: RunState.label(root, n),
                              agent: option('--agent', 'build'),
                              model: option('--model'),
                              // 45 minutes killed work that was close: the run's own
                              // `done` median was 24 minutes with a p90 of 36, and the
                              // timeouts were mostly workers *waiting* for a lane rather
                              // than working, which a longer turn only indulges. 70 gives
                              // the near-misses room without 3x-ing the cost of a stuck
                              // worker.
                              timeoutMs: num('--timeout', 70 * 60) * 1000,
                              prompt: message,
                              onText: chunk => append(n, chunk),
                              onSession: id => {
                                           release()
                                           release = holdLeases(id)
                                           append(n, '== session ' + id)
                                         } })
    append(n, '== ' + res.ended)
    RunState.beat(root, 'worker-' + n, { step: res.ended, sessionID: res.sessionID })
    recover(n, res)
    return { n, sessionID: res.sessionID, ended: res.ended }
  }
  finally {
    release()
  }
}

// Keep `--workers` of them going at once, and start a new one as each finishes.
//
// This used to `await runOne(...)` inside the loop: the options said three
// workers and the body ran one, forever, because the await meant the next
// worker could not start until the previous turn ended. A turn is ten minutes of
// real work, so three lanes were never used and a ten-hour run got one lane's
// worth of throughput.
//
// One at a time was not a platform limit -- three children of one server run
// concurrently and interleave fine (checked). It was a decision that the lanes
// must not cross, and `pick --claim` is what enforces that: it leases a lane and
// refuses one that is taken, so concurrency here cannot put two workers in one
// worktree. What it does cost is that a claim can be refused for a lane that was
// free a moment ago, which is exactly the `pick` exit 2 the loop already
// handles.
//
// `--once` still means one round of the pool: fill the free slots, wait for all
// of them, then stop. That is the same shape as `bin/loop-run.mjs --once`, and
// returning on the first exit would kill workers mid-item.
async function runLoop
(client, parent) {
  let once, started, running

  // Starts are serialised but turns are not: `state.running` is read by `beat`,
  // so it is a count, and the map holds the promise that has to be awaited.
  function startOne
  () {
    let n, p

    n = started + 1
    started += 1
    state.running = running.size + 1
    beat({ step: 'running' })
    RunState.log(root, { event: 'spawn', worker: n, mode: 'subagent' })
    p = runOne(client, n, parent).catch(err => {
                                          append(n, '== error ' + (err.message || String(err)))
                                          RunState.beat(root, 'worker-' + n,
                                                        { step: 'error' })
                                          return { n, sessionID: 0, ended: 'error' }
                                        })
    running.set(n, p)
    return p
  }

  once = flag('--once')
  started = 0
  running = new Map()

  while (state.stopping == 0) {
    let b, filled, why, done

    b = budget()
    why = stopWhy(b)
    if (why.length > 0) {
      say('stop       ' + why)
      RunState.log(root, { event: 'stop', why })
      break
    }

    // Fill every free slot. Starting does not await the turn, so the workers
    // run against each other rather than in a queue.
    filled = 0
    while ((running.size < state.workers) && ((once == 0) || (started < state.workers))) {
      startOne()
      filled += 1
      if (once && (started >= state.workers))
        break
    }
    if (filled > 0)
      say('running    ' + running.size + '/' + state.workers + ' worker(s)')

    if (running.size == 0)
      break

    // Wait for whichever finishes first, never for a named one.
    done = await Promise.race(running.values())
    running.delete(done.n)
    state.running = running.size
    RunState.log(root, { event: 'exit', worker: done.n, mode: 'subagent', ended: done.ended })
    say('worker ' + done.n + '  ' + done.ended + '  (running ' + running.size + ')')
    beat({ step: 'between' })
    if (once && (started >= state.workers) && (running.size == 0))
      break
  }

  // A stop condition ends the round, not the workers: leave them to finish their
  // items rather than killing a turn mid-edit, which would strand a lane and a
  // claim. The clock refuses the *next* start, and that is enough.
  if (running.size > 0) {
    say('waiting    ' + running.size + ' worker(s) still running')
    await Promise.all(running.values())
  }

  return 0
}

export
async function main
(argv) {
  let b, client, parent, why

  args = argv || process.argv.slice(2)
  if (flag('--help')) {
    console.log('usage: bin/loop-prompt.mjs [--workers N] [--once] [--parent ID] [--model ID] ' +
                '[--agent NAME] [--model ID] [--timeout SEC] [--ttl MIN] [--url URL] [--dry]')
    return 0
  }

  parent = parentID()
  if (parent == 0) {
    console.error('loop-prompt: no parent session. Run this from inside a Code chat, or pass ' +
                  '--parent <sessionID>; a worker with no parent is a top-level chat nobody sees.')
    return 1
  }

  b = budget()
  why = stopWhy(b)
  if (why.length > 0 && (flag('--dry') == 0)) {
    console.error('loop-prompt: not starting: ' + why)
    return 1
  }

  state = { workers: num('--workers', 3),
            running: 0,
            stopping: 0,
            ttl: num('--ttl', 30),
            loopDir: Path.join(process.env.BRED_WORKTREE_ROOT || Path.join(root, '..'), 'bred-loop') }

  if (flag('--dry')) {
    say('parent     ' + parent)
    say('workers    ' + state.workers)
    say('clock      ' + (b.clock == undefined ? b.why
                                             : 'stopNew in ' + Clock.duration(b.stopNewInMs)))
    say('would create ' + state.workers + ' session(s) parented to ' + parent)
    return 0
  }

  client = Child.client({ url: option('--url') })

  Fs.mkdirSync(RunState.dir(root), { recursive: true })
  RunState.log(root, { event: 'start', workers: state.workers, mode: 'subagent', parent })
  say('start      ' + state.workers + ' subagent worker(s), stopNew in ' +
      Clock.duration(b.stopNewInMs))
  beat({ step: 'running' })

  try {
    await runLoop(client, parent)
  }
  finally {
    RunState.beat(root, 'supervisor',
                  { workers: state.workers, running: 0, step: 'stopped', mode: 'subagent' })
  }

  say('stopped')
  return 0
}

function runCli
() {
  main(process.argv.slice(2)).then(code => process.exit(code), err => {
                                                                 console.error(err.stack || String(err))
                                                                 process.exit(1)
                                                               })
}

if (process.argv[ 1 ] == fileURLToPath(import.meta.url))
  runCli()
