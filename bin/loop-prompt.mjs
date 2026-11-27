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

// Keep a lane free-able while a worker runs on it, without a pid.
//
// A worker here has no pid to name: the server runs every agent in one process,
// so the only pid a claim could record is one this script does not own, and
// `LOOP_WORKER` names a file written by the *process* rig's supervisor. An
// expiry is the honest holder, and this script knows the worker's real lifetime
// in a way the worker cannot. So the expiry is pushed forward on a timer, and
// the moment this script dies the pushes stop and the lane frees itself --
// instead of a killed worker holding a lane for the whole hour, which is what
// the first real run left behind.
//
// It does not claim the item: the worker's own `pick --claim` is the authority
// and the lock. This only stops that lease going stale early.
function holdLanes
(lanes) {
  let stop

  if (flag('--no-lease'))
    return () => {}
  stop = 0
  setInterval(() => {
                if (stop)
                  return
                lanes.forEach(lane => {
                                let file

                                file = Path.join(state.loopDir, 'claims', lane + '.json')
                                try {
                                  let rec

                                  rec = JSON.parse(Fs.readFileSync(file, 'utf8'))
                                  rec.expires = new Date(Date.now() + (state.ttl * 60000)).toISOString()
                                  Fs.writeFileSync(file, JSON.stringify(rec, null, 2) + '\n')
                                }
                                catch {
                                  // No lease yet (the worker has not picked), or one it
                                  // already released: nothing to renew.
                                }
                              })
              }, 5000).unref()
  return () => {
           stop = 1
         }
}

// Prompt one worker and wait for its turn to end. The event stream is the
// server's, so it also carries other chats' events; only this child's idle or
// error ends the turn, and the timeout is the backstop.
// What the `subagent` tool would give this child: the named agent, or the
// parent's own, which is the fallback that keeps the provider and variant right.
async function runOne
(client, n, parent) {
  let res

  res = await Child.spawn({ client,
                            parent,
                            dir: root,
                            title: 'Loop worker ' + n,
                            agent: option('--agent', 'build'),
                            model: option('--model'),
                            timeoutMs: num('--timeout', 3600) * 1000,
                            prompt: message,
                            onText: chunk => append(n, chunk) })
  append(n, '== ' + res.ended)
  RunState.beat(root, 'worker-' + n, { step: res.ended, sessionID: res.sessionID })
  say('worker ' + n + '  session ' + res.sessionID)
  return { n, sessionID: res.sessionID, ended: res.ended }
}

async function runLoop
(client, parent) {
  let once, started

  once = flag('--once')
  started = 0

  while (state.stopping == 0) {
    let b, why

    b = budget()
    why = stopWhy(b)
    if (why.length > 0) {
      say('stop       ' + why)
      RunState.log(root, { event: 'stop', why })
      break
    }

    if ((once == 0) || (started < state.workers)) {
      let n, release, res

      n = started + 1
      started += 1
      state.running = n
      beat({ step: 'running' })
      RunState.log(root, { event: 'spawn', worker: n, mode: 'subagent' })
      release = holdLanes([ 'a1', 'a2', 'a3' ])
      try {
        res = await runOne(client, n, parent)
      }
      finally {
        release()
      }
      state.running = 0
      RunState.log(root, { event: 'exit', worker: n, mode: 'subagent', ended: res.ended })
      say('worker ' + n + '  ' + res.ended)
      beat({ step: 'between' })
      if (once)
        break
      continue
    }
    break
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
