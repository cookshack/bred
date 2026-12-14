import { deepEqual, equal } from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import Fs from 'node:fs'
import Os from 'node:os'
import Path from 'node:path'

import * as Claims from '../bin/loop-claims.mjs'
import * as Queue from '../bin/loop-queue.mjs'

let tests

tests = {}

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

function tempDir
() {
  return Fs.mkdtempSync(Path.join(Os.tmpdir(), 'bred-loop-state-'))
}

function item
(id, files, extra) {
  let out

  out = { id, area: 'man', lane: 'a1', status: 'ready', type: 'fix', title: id, files }
  Object.keys(extra || {}).forEach(key => out[key] = extra[key])
  return out
}

// Claims

// A lease must name its holder: a pid that outlives the call, or an expiry.
// It must not default to `process.pid`, because that process is the CLI and it
// exits — see test/loop.mjs's `cliClaimSurvives` for the bug that caused.
// A worker whose supervisor exits first becomes a zombie: `kill(pid, 0)`
// succeeds, so the lease looked live for the whole ttl and held its lane and
// item out of `pick`. This is the state the first supervised run left behind.
test('claims', 'a zombie pid does not hold a lease',
     () => {
       let dead, sleep

       // A child that exits is a zombie for as long as nobody waits on it, which
       // is exactly the state a worker is in when its supervisor exits first.
       // `spawnSync` would reap it, so this uses `spawn` and never waits.
       dead = spawn('sh', [ '-c', 'exit 0' ])
       sleep = spawnSync('sh', [ '-c', 'sleep 0.3' ])
       equal(sleep.status, 0)
       equal(Fs.readFileSync('/proc/' + dead.pid + '/stat', 'utf8').split(') ')[ 1 ][ 0 ], 'Z',
             'the probe really is a zombie')
       equal(Claims.live({ id: 'p1', host: Os.hostname(), pid: dead.pid }), 0,
             'a zombie holds nothing, however kill(pid, 0) answers')
       dead.kill('SIGKILL')
     })

test('claims', 'a second claim fails until the first is released',
     () => {
       let root, first, second, third

       root = tempDir()
       first = Claims.claim(root, 'p1', { lane: 'a1',
                                          branch: 'b1',
                                          expires: new Date(Date.now() + 600000).toISOString() })
       equal(first.ok, 1)
       equal(first.claim.pid, undefined)
       equal(Claims.live(first.claim), 1)
       second = Claims.claim(root, 'p1', { lane: 'a2', branch: 'b2' })
       equal(second.ok, 0)
       equal(second.err, 'claimed')
       equal(second.live, 1)
       Claims.release(root, 'p1')
       third = Claims.claim(root, 'p1', { lane: 'a2', branch: 'b2' })
       equal(third.ok, 1)
       equal(third.claim.lane, 'a2')
       Fs.rmSync(root, { recursive: true, force: true })
     })

test('claims', 'reap removes a dead pid and keeps a live one',
     () => {
       let root, dead, live, out

       root = tempDir()
       dead = { id: 'p-dead', pid: 2147483647, host: Os.hostname(), started: new Date().toISOString() }
       live = { id: 'p-live', pid: process.pid, host: Os.hostname(), started: new Date().toISOString() }
       Fs.mkdirSync(Path.join(root, 'claims'))
       Fs.writeFileSync(Path.join(root, 'claims', 'p-dead.json'), JSON.stringify(dead))
       Fs.writeFileSync(Path.join(root, 'claims', 'p-live.json'), JSON.stringify(live))
       out = Claims.reap(root)
       deepEqual(out.removed.map(record => record.id), [ 'p-dead' ])
       deepEqual(out.kept.map(record => record.id), [ 'p-live' ])
       equal(Claims.list(root).length, 1)
       Fs.rmSync(root, { recursive: true, force: true })
     })

test('claims', 'a foreign claim ages out, a fresh one does not',
     () => {
       let root, old, fresh, out

       root = tempDir()
       old = { id: 'p-old', pid: 1, host: 'elsewhere', started: new Date(Date.now() - (7 * 60 * 60 * 1000)).toISOString() }
       fresh = { id: 'p-fresh', pid: 1, host: 'elsewhere', started: new Date(Date.now() - (60 * 1000)).toISOString() }
       Fs.mkdirSync(Path.join(root, 'claims'))
       Fs.writeFileSync(Path.join(root, 'claims', 'p-old.json'), JSON.stringify(old))
       Fs.writeFileSync(Path.join(root, 'claims', 'p-fresh.json'), JSON.stringify(fresh))
       equal(Claims.live(old), 0)
       equal(Claims.live(fresh), 1)
       out = Claims.reap(root)
       deepEqual(out.removed.map(record => record.id), [ 'p-old' ])
       deepEqual(out.kept.map(record => record.id), [ 'p-fresh' ])
       Fs.rmSync(root, { recursive: true, force: true })
     })

// Queue

test('queue', 'save and load round-trip',
     () => {
       let root, file, queue, back

       root = tempDir()
       file = Path.join(root, 'doc', 'loop', 'queue.json')
       queue = Queue.empty()
       queue.items.push(item('p1', [ 'js/a.mjs' ]))
       Queue.save(file, queue)
       back = Queue.load(file)
       deepEqual(back.items, queue.items)
       equal(back.schema, 1)
       Fs.rmSync(root, { recursive: true, force: true })
     })

test('queue', 'pick skips dirty, hot, overlap and non-ready items',
     () => {
       let queue, out

       queue = Queue.empty()
       queue.items = [ item('p1', [ 'a.mjs' ]), item('p2', [ 'a.mjs' ]), item('p3', [ 'c.mjs' ]),
                       item('p4', [ 'd.mjs', 'e.mjs' ]), item('p5', [ 'f.mjs' ]),
                       item('p6', [ 'g.mjs' ], { status: 'done', doneHash: 'abc' }) ]
       out = Queue.pick(queue, { n: 2, dirty: [ 'c.mjs' ], hot: [ 'e.mjs' ] })
       deepEqual(out.picked.map(entry => entry.id), [ 'p1', 'p5' ])
       deepEqual(out.skipped.map(entry => entry.id), [ 'p2', 'p3', 'p4' ])
       deepEqual(out.skipped.map(entry => entry.why), [ 'overlap', 'dirty', 'hot' ])
     })

test('queue', 'two items that share an exclusive path are not both picked',
     () => {
       let queue, out

       queue = Queue.empty()
       queue.items = [ item('p1', [ 'a.mjs' ], { exclusive: [ 'central.mjs' ] }),
                       item('p2', [ 'b.mjs' ], { exclusive: [ 'central.mjs' ] }) ]
       out = Queue.pick(queue, { n: 3 })
       deepEqual(out.picked.map(entry => entry.id), [ 'p1' ])
       deepEqual(out.skipped.map(entry => entry.id), [ 'p2' ])
     })

// A triage row is a known symptom without a red test. Leaving it untakeable
// makes a queue of triage rows a queue of blockers -- which is what turned a
// worker into "pick one row, then exit 2". `triage` is opt-in so `pick` without
// it still means "there is finished work".
//
// `next` is two things: a row a worker retired, which carries `retracted` (or,
// for rows retired before that field existed, the marker at the front of its
// notes), and a genuine backlog row blocked on a proof. The second is what
// `--triage` is for; the first must stay out, or the picker re-offers a row its
// own note says is false. th43 measured 21 `next` rows and called them 17 open
// backlog rows; 20 were withdrawals, which the pick then could not tell from
// work.
test('queue', 'pick takes ready rows only, unless triage is asked for',
     () => {
       let queue, out

       queue = Queue.empty()
       queue.items = [ item('p1', [ 'a.mjs' ]),
                       item('p2', [ 'b.mjs' ], { status: 'triage' }),
                       item('p3', [ 'c.mjs' ], { status: 'next' }),
                       item('p4', [ 'd.mjs' ], { status: 'next', retracted: 'superseded' }),
                       item('p5', [ 'e.mjs' ], { status: 'next', notes: 'RETRACTED: not a defect' }),
                       item('p6', [ 'f.mjs' ], { status: 'next', notes: 'blocked on a proof' }) ]
       out = Queue.pick(queue, { n: 6 })
       deepEqual(out.picked.map(entry => entry.id), [ 'p1' ],
                 'a triage or backlog row is not picked by default')
       out = Queue.pick(queue, { n: 6, triage: 1 })
       deepEqual(out.picked.map(entry => entry.id), [ 'p1', 'p2', 'p3', 'p6' ],
                 'triage: 1 takes triage and genuine backlog rows')
       deepEqual(out.skipped.map(entry => entry.id), [ 'p4', 'p5' ],
                 'a withdrawal is not work')
       deepEqual(out.skipped.map(entry => entry.why), [ 'retracted', 'retracted' ],
                 'and the skip names the withdrawal')
     })

test('queue', 'pick takes at most n',
     () => {
       let queue, out

       queue = Queue.empty()
       queue.items = [ item('p1', [ 'a.mjs' ]), item('p2', [ 'b.mjs' ]), item('p3', [ 'c.mjs' ]) ]
       out = Queue.pick(queue, { n: 2 })
       equal(out.picked.length, 2)
     })

// A row with no file set cannot be gated: `file` refuses to create one for that
// reason, `check` reports it, and `merge` can only park it as "outside its file
// set". So it is not work, and the picker must not hand it out. It reported the
// row as skipped and then picked it anyway, because the skip was pushed without
// ending the iteration -- the same shape that once let `landed` rows through.
test('queue', 'a row with no files is skipped, not picked',
     () => {
       let queue, out

       queue = Queue.empty()
       queue.items = [ item('p1', []), item('p2', [ 'b.mjs' ]) ]
       out = Queue.pick(queue, { n: 3 })
       deepEqual(out.picked.map(entry => entry.id), [ 'p2' ],
                 'an ungateable row is not handed to a worker')
       equal(out.skipped.some(s => (s.id == 'p1') && s.why == 'no files'), true,
             'and the skip says why, instead of the row silently vanishing')
     })

// The same guard has to survive a row that omits `files` altogether. A helper's
// proposal or a hand-edited queue can leave the field off, and the picker runs
// before `check` does -- so it must skip the row, not throw and take the whole
// pick down with it.
test('queue', 'a row with no files field is skipped, not a crash',
     () => {
       let queue, out

       queue = Queue.empty()
       queue.items = [ { id: 'p1', area: 'man', lane: 'a1', status: 'ready', type: 'fix', title: 'p1' },
                       item('p2', [ 'b.mjs' ]) ]
       out = Queue.pick(queue, { n: 3 })
       deepEqual(out.picked.map(entry => entry.id), [ 'p2' ], 'the usable row is still offered')
       equal(out.skipped.some(s => (s.id == 'p1') && s.why == 'no files'), true,
             'a missing file list reads as no files, not as a TypeError')
     })

// Only a row that can really be dispatched may reserve its files. A row on a
// lane that is already claimed or dirty cannot be taken, so letting it hold its
// files hides the same file's work on a free lane and the rig starves with work
// queued -- `pick --claim` then exits 2 while a ready row sits on an idle lane.
test('queue', 'a row on an unavailable lane does not reserve its files',
     () => {
       let queue, out

       queue = Queue.empty()
       queue.items = [ item('p1', [ 'shared.mjs' ], { lane: 'a1' }),
                       item('p2', [ 'shared.mjs' ], { lane: 'a2' }) ]
       out = Queue.pick(queue, { n: 3, lanes: [ 'a2' ], laneWhy: { a1: 'claimed by p9' } })
       deepEqual(out.picked.map(entry => entry.id), [ 'p2' ],
                 'the free lane gets the shared file the busy lane cannot take')
       equal(out.skipped.some(s => (s.id == 'p1') && s.why.includes('a1')), true,
             'the busy lane is named')
     })

// The same rule for one lane holding two rows. `pick --claim` takes one item per
// lane, so the second row on that lane cannot be dispatched either; if it still
// reserves its files, a later row on a free lane is skipped as an overlap.
test('queue', 'a lane-aware pick reserves the lane, not just the item',
     () => {
       let queue, out

       queue = Queue.empty()
       queue.items = [ item('p1', [ 'x.mjs' ], { lane: 'a1' }),
                       item('p2', [ 'shared.mjs' ], { lane: 'a1' }),
                       item('p3', [ 'shared.mjs' ], { lane: 'a2' }) ]
       out = Queue.pick(queue, { n: 3, lanes: [ 'a1', 'a2' ] })
       deepEqual(out.picked.map(entry => entry.id), [ 'p1', 'p3' ],
                 'one item on a1, and the free lane keeps its shared file')
     })

// A merge is landed and logged before the queue is derived from it, so between
// the two the row is still `ready`. `pick` reads the queue, not the log, so it
// hands that item out again -- a worker takes work that is already on main, and
// because the row still owns its files it shadows every other row that shares
// them. That is not theoretical: p59 landed at 0f1668e6, its worker exited 1
// before the supervisor could settle, and its `js/man-parse.mjs` hid every other
// a1 man row for the rest of the run.
test('queue', 'pick does not offer an item already recorded as merged',
     () => {
       let queue, out

       queue = Queue.empty()
       queue.items = [ item('p1', [ 'a.mjs' ]), item('p2', [ 'b.mjs' ]) ]
       out = Queue.pick(queue, { n: 3, landed: [ 'p1' ] })
       deepEqual(out.picked.map(entry => entry.id), [ 'p2' ],
                 'the logged row is not work, so it must not be offered')
       equal(out.skipped.some(s => (s.id == 'p1') && s.why == 'landed'), true,
             'and the skip says why, instead of the row silently vanishing')
     })

// The file set matters as much as the row: a landed row that still reserves its
// files starves a ready row that shares them, which is the starvation above.
test('queue', 'a landed row does not reserve the files it still owns',
     () => {
       let queue, out

       queue = Queue.empty()
       queue.items = [ item('p1', [ 'shared.mjs' ]), item('p2', [ 'shared.mjs' ]) ]
       out = Queue.pick(queue, { n: 3, landed: [ 'p1' ] })
       deepEqual(out.picked.map(entry => entry.id), [ 'p2' ],
                 'the landed row is out, so its files are free')
     })

test('queue', 'finish marks done and records the hash',
     () => {
       let queue, entry, out

       queue = Queue.empty()
       queue.items = [ item('p1', [ 'a.mjs' ]) ]
       entry = Queue.finish(queue, 'p1', 'deadbee')
       equal(entry.status, 'done')
       equal(entry.doneHash, 'deadbee')
       out = Queue.pick(queue, {})
       equal(out.picked.length, 0)
     })

test('queue', 'check names the stale-queue mistakes',
     () => {
       let queue, problems

       queue = Queue.empty()
       queue.items = [ item('p1', [ 'a.mjs' ]), item('p1', [ 'b.mjs' ]), item('p2', []),
                       item('p3', [ 'c.mjs' ], { status: 'done' }), item('p4', [ '/abs.mjs' ]) ]
       problems = Queue.check(queue)
       deepEqual(problems, [ 'p1: duplicate id', 'p2: no files', 'p3: done without a hash',
                             'p4: absolute file /abs.mjs' ])
     })

// `check` is the command whose whole job is to report a broken queue, so it must
// never be the thing that dies on one. It guards "files is not an array" and
// then fell straight through to `item.files.forEach` in the same iteration, so a
// row with `files` missing, null or a string threw TypeError out of the scan:
// `bin/loop.mjs check` printed a stack trace and reported *nothing* else in the
// queue, which is the worst possible answer from a validator.
//
// A hand-edited queue and a helper's proposal are both able to leave the field
// off, and `pick` was already made defensive about exactly that shape (th5). The
// row is reported once and the scan moves on.
test('queue', 'check reports a row whose files is not a list instead of throwing',
     () => {
       let queue, problems

       queue = Queue.empty()
       queue.items = [ { id: 'p1', area: 'man', lane: 'a1', status: 'ready', title: 'p1' },
                       { id: 'p2', area: 'man', lane: 'a1', status: 'ready', title: 'p2', files: null },
                       { id: 'p3', area: 'man', lane: 'a1', status: 'ready', title: 'p3', files: 'a.mjs' },
                       item('p4', [ '/abs.mjs' ]) ]
       problems = Queue.check(queue)
       deepEqual(problems, [ 'p1: no files', 'p2: no files', 'p3: no files',
                             'p4: absolute file /abs.mjs' ])
     })

test('queue', 'ready lists ready items only',
     () => {
       let queue, out

       queue = Queue.empty()
       queue.items = [ item('p1', [ 'a.mjs' ]), item('p2', [ 'b.mjs' ], { status: 'next' }),
                       item('p3', [ 'c.mjs' ], { status: 'done', doneHash: 'abc' }) ]
       out = Queue.ready(queue)
       deepEqual(out.map(entry => entry.id), [ 'p1' ])
     })

test('queue', 'report renders a table that matches the json',
     () => {
       let queue, text, again

       queue = Queue.empty()
       queue.items = [ item('p1', [ 'a.mjs' ], { title: 'one | two' }),
                       item('p2', [ 'b.mjs' ], { status: 'done', doneHash: 'deadbee' }) ]
       text = Queue.report(queue)
       equal(text.includes('| p1 | man | a1 | ready | one \\| two | a.mjs |'), true)
       equal(text.includes('| p2 | man | a1 | done:deadbee | p2 | b.mjs |'), true)
       again = Queue.report(queue)
       equal(text, again)
     })

// The view and `status` have to agree about what a row is. A withdrawal is
// `retired` however it was spelled, and a row that landed is `done` even if a
// later withdrawal note sits on it -- grouping by the stored status put 40 dead
// rows under `## Backlog`, which reads as supply.
test('queue', 'report groups a withdrawal as retired and a landed row as done',
     () => {
       let queue, text, rows

       queue = Queue.empty()
       queue.items = [ item('p1', [ 'a.mjs' ], { status: 'retired', retracted: 'superseded' }),
                       item('p2', [ 'b.mjs' ], { status: 'next', retracted: 'superseded' }),
                       item('p3', [ 'c.mjs' ], { status: 'next', notes: 'RETRACTED: a test probe' }),
                       item('p4', [ 'd.mjs' ], { status: 'done', doneHash: 'abc12345', retracted: 'taken by a peer' }) ]
       text = Queue.report(queue)
       equal(text.includes('## Backlog'), false, 'no dead row is backlog: ' + text)
       equal(text.includes('| p4 | man | a1 | done:abc12345 | p4 | d.mjs |'), true)
       rows = text.split('\n').filter(l => /^\| p[123] /.test(l))
       equal(rows.length, 3)
       rows.forEach(line => equal(line.includes('| retired |'), true, 'a withdrawal reads as retired: ' + line))
       equal(text.indexOf('## Retired') > 0, true)
     })

// The reason is the whole record of a retirement, and `retract` is the only
// thing that writes the status, so a row that lost it is a row nobody can judge.
test('queue', 'check reports a retired row with no reason',
     () => {
       let queue, problems

       queue = Queue.empty()
       queue.items = [ item('p1', [ 'a.mjs' ], { status: 'retired' }),
                       item('p2', [ 'b.mjs' ], { status: 'retired', retracted: 'superseded' }),
                       item('p3', [ 'c.mjs' ], { status: 'next', retracted: 'superseded' }) ]
       problems = Queue.check(queue)
       deepEqual(problems, [ 'p1: retired without a reason' ])
     })

test('queue', 'check names a missing area, an unknown type and a bad source',
     () => {
       let queue, problems

       queue = Queue.empty()
       queue.items = [ { id: 'p1', lane: 'a1', status: 'ready', type: 'nope', source: 'made-up', files: [ 'a.mjs' ] } ]
       problems = Queue.check(queue)
       deepEqual(problems, [ 'p1: no area', 'p1: unknown type nope',
                             'p1: unknown source made-up' ])
     })

// A try row's repro is the link back to its TRY.md entry, and `try` answers
// "filed already" by comparing it. A row that lost the text -- a hand edit, or a
// proposal through `apply` -- is a duplicate waiting for the next idle worker.
test('queue', 'check requires a try row to name its entry on the repro',
     () => {
       let queue, problems

       queue = Queue.empty()
       queue.items = [ item('p1', [ 'a.mjs' ], { source: 'try', repro: 'the button is dead' }),
                       item('p2', [ 'b.mjs' ], { source: 'try', repro: 'try: the button is dead' }) ]
       problems = Queue.check(queue)
       deepEqual(problems, [ 'p1: a try row\'s repro must name its entry as "try: ..."' ])
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
