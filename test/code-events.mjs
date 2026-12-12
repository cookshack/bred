import { equal } from 'node:assert/strict'
import Fs from 'node:fs'
import Path from 'node:path'
import Url from 'node:url'
import * as Code from '../ext/code/code.mjs'
import * as Comm from '../ext/code/comm.mjs'
import * as Mess from '../js/mess.mjs'
import * as Ev from '../ext/code/event.mjs'
import * as Sessions from '../ext/code/sessions.mjs'
import * as Subagent from '../ext/code/subagent.mjs'
import * as Ui from '../ext/code/ui.mjs'
import * as Util from '../ext/code/util.mjs'
import * as Fake from './fake-oc.mjs'
import { setupDom } from './dom-help.mjs'

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// Some assertions read the label a reader would see, which is elements, so those
// tests build a DOM; the rest translate events and need none.
function testDom
(group, name, cb) {
  test(group, name, () => {
                      let dom, prev

                      prev = globalThis.document
                      dom = setupDom()
                      try {
                        cb()
                      }
                      finally {
                        globalThis.document = prev
                        dom?.happyDOM?.cancelAsync()
                      }
                    })
}

function makeBuf
() {
  let state

  state = {}
  return { vars: () => state, views: [], state }
}

// The lane map a code buffer holds. `Subagent.all` used to be the export the
// cases below read through, which made a test hook out of surface the app never
// named (ch335). The map is still the observable the assertions are about -- a
// `vars` slot -- so they read that directly and the module keeps `all` private.
function lanes
(buf) {
  return buf.vars('code').subagents
}

function until
(cb, ms) {
  let start

  start = Date.now()
  return new Promise((resolve, reject) => {
                       function poll
                       () {
                         if (cb())
                           return resolve()
                         if ((Date.now() - start) > (ms || 1000))
                           return reject(new Error('until timeout'))
                         setTimeout(poll, 5)
                       }
                       poll()
                     })
}

async function* scripted
(n) {
  if (n == 1) {
    yield { type: 'server.connected', data: {} }
    throw new Error('boom')
  }
  yield { type: 'server.connected', data: {} }
  yield { type: 'session.idle', data: { sessionID: 's1' } }
  await new Promise(() => {})
}

tests = {}

test('translate', 'execution lifecycle maps to status',
     () => {
       let buf, done, interrupted, started

       buf = makeBuf()
       started = Ev.translate(buf, Fake.event('session.execution.started', { sessionID: 's1' }))
       equal(started[0].type, 'session.status')
       equal(started[0].properties.status.type, 'busy')
       done = Ev.translate(buf, Fake.event('session.execution.succeeded', { sessionID: 's1' }))
       equal(done[0].properties.status.type, 'idle')
       equal(done[0].properties.interrupted, undefined, 'a finish is not a stop')
       interrupted = Ev.translate(buf, Fake.event('session.execution.interrupted', { sessionID: 's1' }))
       equal(interrupted[0].properties.status.type, 'idle')
       equal(interrupted[0].properties.interrupted, 1, 'an interrupt says why it is idle')
     })

test('translate', 'session.idle and status map through',
     () => {
       let buf, leg

       buf = makeBuf()
       leg = Ev.translate(buf, Fake.event('session.idle', { sessionID: 's1' }))
       equal(leg.length, 1)
       equal(leg[0].type, 'session.idle')
       equal(leg[0].properties.sessionID, 's1')
       leg = Ev.translate(buf, Fake.event('session.status', { sessionID: 's1', status: { type: 'busy' } }))
       equal(leg[0].type, 'session.status')
       equal(leg[0].properties.status.type, 'busy')
     })

// A session created outside a tool call, parented to this one, is a lane: that
// is how a script's workers can get a tab and a sidebar entry instead of being
// invisible. A top-level session is somebody else's chat and must not be drawn
// in this buffer.
test('translate', 'session.created becomes a lane only when it has a parent',
     () => {
       let buf, child, top

       buf = makeBuf()
       child = Ev.translate(buf, Fake.event('session.created',
                                            { sessionID: 'c1', parentID: 'p1', title: 'worker' }))
       equal(child.length, 1)
       equal(child[ 0 ].type, 'session.spawned')
       equal(child[ 0 ].properties.sessionID, 'c1')
       equal(child[ 0 ].properties.parentID, 'p1')

       top = Ev.translate(buf, Fake.event('session.created', { sessionID: 'c2' }))
       equal(top.length, 0, 'a top-level session is not a lane')
     })

// The other half: adoption puts it in the map, which is the gate every event
// and every tab goes through. Without it the tab would exist and the output
// would still land in the main transcript.
testDom('subagent', 'adopt registers a child and refuses anything else',
        () => {
          let buf, lane

          buf = makeBuf()
          buf.vars('code').sessionID = 'main'

          lane = Subagent.adopt(buf, 'c1', 'main', { title: 'worker', agent: 'build' })
          equal(lane.sessionID, 'c1')
          equal(lane.adopted, 1)
          equal(lane.status, 'running')
          equal(lanes(buf).has('c1'), true, 'the lane is in the map')
          equal(lane.head.includes('worker'), true, 'the tab names its title: ' + lane.head)

          equal(Subagent.adopt(buf, 'x', 'someone-else'), 0, 'not a child of this session')
          equal(Subagent.adopt(buf, 'main', 'main'), 0, 'a session is not its own child')
          equal(Subagent.adopt(buf, 'c1', 'main'), lane, 'adopting twice returns the same lane')

          // The line it leaves in the main transcript, keyed by session because
          // there is no call id. A called lane is keyed by its call id, which is
          // how `updateToolLabel` can rewrite this one's mark when it ends.
          equal((buf.vars('code').callLabels?.[ 'c1' ] == undefined) == 0, true,
                'adopting draws a line')
          equal(buf.vars('code').callLabels[ 'c1' ][ 0 ].textContent, 'Subsession',
                'and the line says it was not called')
        })

// The two kinds of lane, which the sidebar and the transcript both key on. A
// `callID` can only come from a tool part, so it is the tell -- and it is the
// real difference: a call belongs to this turn, an adopted session does not.
test('lane kind', 'a tool part makes a call, a parent alone makes a subsession',
     () => {
       equal(Util.laneKind({ sessionID: 's1', callID: 'c1' }), 'call')
       equal(Util.laneKind({ sessionID: 's2', adopted: 1 }), 'adopt')
       equal(Util.laneKind({ sessionID: 's3' }), 'adopt', 'no call id means no call')
       equal(Util.laneKind(undefined), 'call', 'the Main row is not a subagent')

       // A lane built from a tool part must carry its call id, or a real
       // subagent call is misread as an adopted subsession. This is the bug the
       // e2e caught.
       equal(Util.laneKind(Util.subagentLane({ id: 'call-x', state: { input: {} } })), 'call')
     })

test('lane kind', 'the transcript word distinguishes them',
     () => {
       equal(Util.laneWord({ callID: 'c1' }), 'Task')
       equal(Util.laneWord({ adopted: 1 }), 'Subsession',
             'a session that was not called is not a task')
     })

test('lane kind', 'the sidebar splits on the same fact',
     () => {
       let subs

       subs = new Map([ [ 'a', { sessionID: 'a', callID: 'c1', status: 'running' } ],
                        [ 'b', { sessionID: 'b', adopted: 1, status: 'running' } ] ])
       equal(Util.subagentsShown(subs, 1, 'call').map(s => s.sessionID).join(), 'a')
       equal(Util.subagentsShown(subs, 1, 'adopt').map(s => s.sessionID).join(), 'b')
       equal(Util.subagentsShown(subs, 1).map(s => s.sessionID).join(), 'a,b',
             'no kind lists both')
     })

// The two labels are what a reader actually sees, so they are pinned rather than
// inferred from the kind: a called lane says Task, an adopted one says
// Subsession, and both carry the same title and mark.
testDom('lane label', 'an adopted lane does not claim to be a task',
        () => {
          let called, adopted

          called = Ui.subagentLaneLabel({ desc: 'a thing', agent: 'build', status: 'done', callID: 'c1' })
          adopted = Ui.subagentLaneLabel({ desc: 'a thing', agent: 'build', status: 'done', adopted: 1 })
          equal(called[ 0 ].textContent, 'Task')
          equal(adopted[ 0 ].textContent, 'Subsession')
          equal(called[ 1 ], adopted[ 1 ], 'the rest of the line is the same')
          equal(called[ 2 ].textContent, adopted[ 2 ].textContent, 'and so is the mark')
        })

// Every heading is drawn whether or not it has rows: an empty section is when a
// reader most wants to know it exists, and a heading that hid itself took the way
// back to the list with it.
testDom('lane label', 'a kind with no rows still has its heading',
        () => {
          let view

          view = { buf: { vars: () => ({ subagents: new Map() }), id: 1 },
                   vars: () => ({ tab: 0 }),
                   vid: 1 }
          equal(Ui.subagentsList(view, 'call').childNodes.length, 0, 'no rows of this kind')
          equal(Ui.subagentsList(view, 'main').childNodes.length, 1, 'Main is still listed')
        })

// The filter is the only way to list finished lanes, so it has to be reachable
// in the state that hides them: a buffer whose every subsession has finished. It
// used to live in the Subagents heading, which hides itself when there are no
// calls, so that buffer had no control at all.
testDom('lane label', 'the filter is on Main, which never hides',
        () => {
          let el, view

          view = { buf: { vars: () => ({ subagents: new Map() }), id: 1 },
                   vars: () => ({ tab: 0 }),
                   vid: 1 }
          el = Ui.subagentsList(view, 'main')
          equal(el.querySelectorAll('.assist-mode-subagents-filter').length, 1,
                'Main carries the filter even with no lanes at all')
          equal(el.querySelector('.assist-mode-subagents-filter').dataset.run,
                'code subagents filter', 'and it dispatches the filter command')
          equal(el.querySelector('.assist-mode-subagents-filter').dataset.bufid, '1',
                'with the buffer it belongs to')
        })

// A real subagent call also creates its child session, so `session.created`
// adopts it before the tool part arrives. Adopting it must not survive as a
// second identity: the reader would see a Subsession line and a Task line for
// one child, and the sidebar would list it under both headings.
// Main is the buffer's own transcript, so it must be listed even when there is
// no subagent and no subsession -- it used to be drawn inside the subagents
// section and vanished with it.
testDom('lane label', 'Main is listed on its own, not with the lanes',
        () => {
          let frag, ids, view

          view = { buf: { vars: () => ({ subagents: new Map() }), id: 1 },
                   vars: () => ({ tab: 0 }),
                   vid: 1 }
          frag = Ui.subagentsList(view, 'main')
          ids = [ ...frag.childNodes ].map(el => el.textContent)
          equal(ids.length, 1, 'exactly the Main row: ' + JSON.stringify(ids))
          equal([ ...frag.childNodes ][ 0 ].querySelector('.assist-subagent-name').textContent, 'Main',
                'the row is Main; it also carries the filter, which is why the whole text is longer')
          equal([ ...frag.childNodes ][ 0 ].dataset.sessionid, '')
        })

// A lane's row is redrawn by `repaint` alone, so it has to be asked for where the
// lane ends. Routing is not the same thing as liveness: ending a lane must keep
// it routed, or a child prompted again after it went idle is dropped at
// `isSessionMatch` and can never say it is working again.
testDom('subagent', 'an ended lane is still routed to, so it can run again',
        () => {
          let buf, lane

          buf = makeBuf()
          buf.vars('code').sessionID = 'main'
          buf.vars('code').subagentIds = new Map([ [ 'c1', 1 ] ])
          lane = Subagent.adopt(buf, 'c1', 'main', { title: 'x' })
          equal(Util.isSessionMatch(buf, 'c1'), true, 'routed while it runs')

          equal(Subagent.childStatus(buf, 'c1', 'idle'), 1, 'this call is the end')
          equal(Util.subagentMark(lane.status), '✔', 'the mark is the finished one')
          equal(Util.isSessionMatch(buf, 'c1'), true,
                'and its events still reach it, which is what lets a busy reopen it')

          // A lane swept or finished and then prompted again is running again.
          Subagent.childStatus(buf, 'c1', 'busy')
          equal(lane.status, 'running', 'busy reopens the lane')
          equal(lane.idle, 0, 'and clears the terminal idle flag')
          equal(Util.subagentMark(lane.status), '◌', 'the mark says working again')
          equal(Util.isSubagentActive(lane), 1, 'the filter lists it again')
          equal(lanes(buf).size, 1, 'the row itself stays in the list')
        })

// The lane's own status events are not guaranteed: a reconnecting stream drops
// them, and an adopted subsession never had a call result to end it. Then the
// mark stayed on ◌ for ever. `session.active` is the ground truth.
testDom('subagent', 'a lane the server is not running is ended, and one it is is not',
        () => {
          let buf, done, running

          buf = makeBuf()
          buf.vars('code').sessionID = 'main'
          done = Subagent.adopt(buf, 'gone', 'main', { title: 'finished while we looked away' })
          running = Subagent.adopt(buf, 'live', 'main', { title: 'still working' })
          // Both lanes spoke through this stream, which is what makes their
          // silence evidence: see the test below for the ones that did not.
          Subagent.childStatus(buf, 'gone', 'busy')
          Subagent.childStatus(buf, 'live', 'busy')

          equal(Subagent.reconcile(buf, { live: { type: 'running' } }, 0), 1,
                'only the lane the server is not draining is ended')
          equal(done.status, 'done', 'a lane that went quiet ended')
          equal(Util.subagentMark(done.status), '✔', 'with the finished mark')
          equal(running.status, 'running', 'a lane the server still runs keeps working')
          equal(Util.subagentMark(running.status), '◌', 'and keeps its running mark')
          equal(Util.isSubagentActive(running), 1, 'the filter still lists it')
        })

// The failure this test exists for, in its real shape. The rig creates its
// workers' sessions on bred's server and then runs them through `opencode run`,
// which talks to the background service unless told otherwise -- a second server
// with its own event bus over one store. The child is real, running, and absent
// from `active()` here, and it has never sent this app a single event. Ending it
// put a ✔ over three working lanes for the whole run, and their tabs stayed
// empty while it happened.
testDom('subagent', 'a lane this stream has never heard from is not ended by silence',
        () => {
          let buf, lane

          buf = makeBuf()
          buf.vars('code').sessionID = 'main'
          lane = Subagent.adopt(buf, 'elsewhere', 'main', { title: 'working on another server' })

          equal(Subagent.reconcile(buf, {}, 0), 0, 'silence is not an ending: nothing was ended')
          equal(lane.status, 'running', 'it keeps working')
          equal(Util.subagentMark(lane.status), '◌', 'and keeps its running mark')
          equal(Util.isSubagentActive(lane), 1, 'the filter still lists it')

          // Once it does speak, the answer is evidence again and the sweep works.
          Subagent.childStatus(buf, 'elsewhere', 'busy')
          equal(Subagent.reconcile(buf, {}, 0), 1, 'a lane that has spoken is swept')
          equal(lane.status, 'done', 'and ends as it always did')
        })

// The other half of "silence is not evidence": an idle is a statement, not a
// silence, so a child that goes idle still ends its lane even if this app missed
// everything else it did. `session.execution.succeeded` arrives on the server the
// child runs on -- the whole source of these events -- so the idle is exactly as
// trustworthy as a busy, and a lane that died before its first part (a failed
// turn, a crash) would otherwise sit on ◌ for ever.
testDom('subagent', 'a child\'s idle ends a lane that never reported anything else',
        () => {
          let buf, lane

          buf = makeBuf()
          buf.vars('code').sessionID = 'main'
          lane = Subagent.adopt(buf, 'quiet', 'main', { title: 'died before it spoke' })

          equal(Subagent.childStatus(buf, 'quiet', 'idle'), 1, 'the idle is the end')
          equal(lane.status, 'done', 'and the lane ends')
          equal(Util.subagentMark(lane.status), '✔', 'with the finished mark')
        })

// But a stop is an act on this buffer, not an inference from silence, so it ends
// the lanes of its turn whether or not they ever spoke here.
testDom('subagent', 'a stopped turn ends a lane that never spoke',
        () => {
          let buf, lane

          buf = makeBuf()
          buf.vars('code').sessionID = 'main'
          lane = Subagent.adopt(buf, 'elsewhere', 'main', { title: 'working on another server' })

          equal(Subagent.reconcile(buf, {}, 1), 1, 'the stop ends it')
          equal(lane.status, 'stopped', 'as stopped, not as a finish')
          equal(Util.subagentMark(lane.status), '▪', 'the small square')
        })

// A stop is not a finish: nothing recorded that the lane completed, and it is
// not a failure either -- the same distinction `...stopped` makes in the main
// transcript.
testDom('subagent', 'a stopped turn stops the lanes it owns, as stopped',
        () => {
          let buf, lane

          buf = makeBuf()
          buf.vars('code').sessionID = 'main'
          lane = Subagent.adopt(buf, 'c1', 'main', { title: 'work in progress' })

          equal(Subagent.reconcile(buf, {}, 1), 1, 'the quiet lane is ended')
          equal(lane.status, 'stopped', 'and it ended as stopped')
          equal(Util.subagentMark(lane.status), '▪', 'not as a tick and not as a cross')
          equal(Util.isSubagentActive(lane), 0, 'the filter stops listing it')

          // The failing call that followed the stop must not turn it into a cross:
          // that glyph means the subagent broke.
          Subagent.finish(buf, { callID: 'x', state: { metadata: { sessionID: 'c1' }, error: 'aborted' } }, 'error')
          equal(lane.status, 'stopped', 'the stop stays a stop')
        })

testDom('subagent', 'a tool call takes over a lane that was adopted first',
        () => {
          let buf, lane, part, subs

          buf = makeBuf()
          buf.vars('code').sessionID = 'main'
          lane = Subagent.adopt(buf, 'c1', 'main', { title: 'Explore minimap' })
          equal(lane.adopted, 1)
          equal(Util.laneKind(lane), 'adopt')

          part = { id: 'call-1',
                   callID: 'call-1',
                   state: { input: { description: 'Explore minimap', agent: 'explore' },
                            status: 'running' } }
          Subagent.ensure(buf, 'c1', part)

          subs = lanes(buf)
          equal(subs.size, 1, 'still one lane, not two')
          equal(subs.get('c1').adopted, undefined, 'it is no longer a subsession')
          equal(Util.laneKind(subs.get('c1')), 'call', 'the tool owns it now')
          equal((buf.vars('code').callLabels?.[ 'c1' ] == undefined) == 0, false,
                'and the record of the subsession line is gone')
        })

// A part that names neither a child nor a call is not evidence about any lane.
// The fallback compared `part.callID`, which is undefined on a stored part, and
// `undefined == undefined` matched every adopted lane -- so a stranger's result
// ended one and rewrote its mark.
testDom('subagent', 'a part with no child and no call id finishes no lane',
        () => {
          let buf, part

          buf = makeBuf()
          buf.vars('code').sessionID = 'main'
          Subagent.adopt(buf, 'c1', 'main', { title: 'worker' })

          part = { id: 'p9', state: { input: {} } }
          equal(Subagent.finish(buf, part, 'done'), undefined,
                'nothing names a lane, so nothing is finished')
          equal(lanes(buf).get('c1').status, 'running',
                'the adopted lane is still running')
        })

// `ensure` stores a lane's call id as `part.callID || part.id`, because a stored
// part carries only `id`. The fallback read `part.callID` alone, so the stored
// part it was written for could not find its own lane and left it running for
// ever.
testDom('subagent', 'a stored part finishes its own lane by id',
        () => {
          let buf, done, part

          buf = makeBuf()
          buf.vars('code').sessionID = 'main'
          part = { id: 'call-7',
                   state: { input: { description: 'Explore',
                                     agent: 'explore' },
                            status: 'running' } }
          Subagent.ensure(buf, 'c7', part)

          done = { id: 'call-7', state: { input: {}, status: 'done' } }
          equal(Subagent.finish(buf, done, 'done')?.sessionID, 'c7',
                'the call id it stored is the id the completed part carries')
          equal(lanes(buf).get('c7').status, 'done')
        })

// Adoption is not a second-class lane: a child's idle must end it, which is the
// lifecycle a called lane has.
testDom('subagent', 'an adopted lane ends on the child\'s idle',
        () => {
          let buf

          buf = makeBuf()
          buf.vars('code').sessionID = 'main'
          Subagent.adopt(buf, 'c1', 'main', {})
          equal(Subagent.childStatus(buf, 'c1', 'idle'), 1, 'idle ends the lane')
          equal(lanes(buf).get('c1').status, 'done')
        })

test('translate', 'a scheduled retry is a retry status',
     () => {
       let buf, leg

       buf = makeBuf()
       leg = Ev.translate(buf, Fake.event('session.retry.scheduled',
                                          { sessionID: 's1',
                                            assistantMessageID: 'm1',
                                            attempt: 1,
                                            at: 1730000000011,
                                            error: { type: 'api', message: 'rate limited' } }))
       equal(leg.length, 1)
       equal(leg[0].type, 'session.status')
       equal(leg[0].properties.sessionID, 's1')
       equal(leg[0].properties.status.type, 'retry')
       equal(leg[0].properties.status.message, 'rate limited')
       // The attempt is carried because it is the only thing that tells one
       // retry from the next: a repeat writes the same message otherwise.
       equal(leg[0].properties.status.attempt, 1)
     })

test('translate', 'a scheduled retry with no error message has no message',
     () => {
       let leg

       leg = Ev.translate(makeBuf(), Fake.event('session.retry.scheduled',
                                                { sessionID: 's1', attempt: 2, at: 1 }))
       equal(leg[0].type, 'session.status')
       equal(leg[0].properties.status.type, 'retry')
       equal(leg[0].properties.status.message, undefined)
       equal(leg[0].properties.status.attempt, 2)
     })

test('translate', 'a synthetic note keeps its text and description',
     () => {
       let leg

       leg = Ev.translate(makeBuf(), Fake.event('session.synthetic',
                                                { sessionID: 's1', text: 'Hello.', description: 'why' }))
       equal(leg.length, 1)
       equal(leg[0].type, 'session.synthetic')
       equal(leg[0].properties.sessionID, 's1')
       equal(leg[0].properties.text, 'Hello.')
       equal(leg[0].properties.description, 'why')
     })

test('translate', 'compaction is a log line with a phase',
     () => {
       let buf, leg

       buf = makeBuf()
       leg = Ev.translate(buf, Fake.event('session.compaction.started',
                                          { sessionID: 's1', reason: 'auto', recent: '' }))
       equal(leg.length, 1)
       equal(leg[0].type, 'session.compaction')
       equal(leg[0].properties.phase, 'started')
       equal(leg[0].properties.reason, 'auto')
     })

test('translate', 'compaction end carries its summary and failure its error',
     () => {
       let buf, leg

       buf = makeBuf()
       leg = Ev.translate(buf, Fake.event('session.compaction.ended',
                                          { sessionID: 's1', reason: 'manual', text: 'Summary.' }))
       equal(leg[0].properties.phase, 'ended')
       equal(leg[0].properties.text, 'Summary.')
       leg = Ev.translate(buf, Fake.event('session.compaction.failed',
                                          { sessionID: 's1', reason: 'auto', error: { message: 'boom' } }))
       equal(leg[0].properties.phase, 'failed')
       equal(leg[0].properties.error.message, 'boom')
     })

test('translate', 'compaction deltas are not drawn',
     () => {
       let leg

       leg = Ev.translate(makeBuf(), Fake.event('session.compaction.delta', { sessionID: 's1', text: 'x' }))
       equal(leg.length, 0)
     })

// The reference client inserts a system transcript item when an instruction
// file changes, naming the files whose hash moved. bred had no case at all, so
// the transcript jumped with no explanation the moment instructions changed.
test('translate', 'an instructions change keeps its text and the files that moved',
     () => {
       let leg

       leg = Ev.translate(makeBuf(), Fake.event('session.instructions.updated',
                                                { sessionID: 's1',
                                                  delta: { 'AGENTS.md': 'abc', 'x.md': 0 },
                                                  text: 'New instructions.' }))
       equal(leg.length, 1)
       equal(leg[0].type, 'session.instructions')
       equal(leg[0].properties.sessionID, 's1')
       equal(leg[0].properties.text, 'New instructions.')
       equal(leg[0].properties.files.join(','), 'AGENTS.md,x.md')
     })

test('translate', 'an instructions change with no file names still translates',
     () => {
       let leg

       leg = Ev.translate(makeBuf(), Fake.event('session.instructions.updated',
                                                { sessionID: 's1', delta: {}, text: 'Updated.' }))
       equal(leg.length, 1)
       equal(leg[0].type, 'session.instructions')
       equal(leg[0].properties.files.length, 0)
     })

test('translate', 'an instructions change with no text is silent',
     () => {
       let leg

       leg = Ev.translate(makeBuf(), Fake.event('session.instructions.updated',
                                                { sessionID: 's1', delta: { 'AGENTS.md': 'abc' } }))
       equal(leg.length, 0, 'nothing to show, like the reference')
     })

// The measure counts every event with no legacy output as dropped, and a drop
// is what files a triage row -- so a decision not to translate has to be
// distinguishable from a type nobody handled. The table is that distinction,
// and the pin keeps a named type translating to nothing: adding a translation
// means removing the name first.
test('translate', 'a decided drop is named, not silent',
     () => {
       let leg

       equal(typeof Ev.ignoredReason('session.step.streamed'), 'string',
             'the event has a recorded reason')
       equal(Ev.ignoredReason('session.text.delta'), undefined,
             'an ordinary event has no ignore reason')
       leg = Ev.translate(makeBuf(), Fake.event('session.step.streamed',
                                                { sessionID: 's1', assistantMessageID: 'm1' }))
       equal(leg.length, 0, 'a named ignore still translates to nothing')
     })

// The table above is only as good as its coverage: a case that exists to be a
// no-op, and a type that falls through because the event is state rather than
// transcript, are both "decided, no legacy event" -- and an unnamed one reads
// as an unhandled drop to the measure. Each of these translates to nothing on
// purpose, so each must say why.
test('translate', 'every zero-output case is a named drop',
     () => {
       let names

       names = [ 'session.reasoning.started',
                 'session.compaction.delta',
                 'session.inbox.enqueued' ]
       names.forEach(name => {
                       equal(typeof Ev.ignoredReason(name), 'string', name + ' has a recorded reason')
                       equal(Ev.translate(makeBuf(), Fake.event(name, { sessionID: 's1' })).length, 0,
                             name + ' still translates to nothing')
                     })
     })

// provider.updated and model.updated are session-less: their data is empty and
// the only thing they carry is a location. The reference client acts on them by
// invalidating a provider/model store and re-syncing it, and bred has no such
// store -- every consumer calls provider.list/model.list fresh -- so there is no
// legacy event and no handler that could consume one. Name the decision so the
// measure can tell it from an unhandled type, and keep the drop pinned.
test('translate', 'session-less provider/model updates are named drops',
     () => {
       let leg

       equal(typeof Ev.ignoredReason('provider.updated'), 'string',
             'the event has a recorded reason')
       equal(typeof Ev.ignoredReason('model.updated'), 'string',
             'the event has a recorded reason')
       leg = Ev.translate(makeBuf(), Fake.event('provider.updated', {}, '/tmp'))
       equal(leg.length, 0, 'a session-less provider update translates to nothing')
       leg = Ev.translate(makeBuf(), Fake.event('model.updated', {}, '/tmp'))
       equal(leg.length, 0, 'a session-less model update translates to nothing')
     })

// A legacy event exists only because `translate` pushes one, so a handler in
// code.mjs's events table whose type no `legacy('...')` call produces can never
// fire. That is what `permission.updated` and `command.executed` were: v1 event
// types left behind when the UI moved to the v2 stream, so their handlers read
// as live code that nothing could reach. The rule is one sentence: **every type
// with an `onArrive` handler must be produced by a `legacy(...)` call in
// event.mjs.** It is also the guard for the other slip, a rename of a legacy
// type on the producing side, which would silence a handler without breaking a
// single existing test. An entry with an empty body is an explicit no-op
// (`server.heartbeat`, `sync`), has no handler, and is not this rule's.
function handlerTypes
(text) {
  let out, re, m

  out = []
  re = /'([a-z0-9_.]+)': \{ onArrive/g
  while ((m = re.exec(text)))
    out.push(m[1])
  return out
}

function producedTypes
(text) {
  let out, re, m

  out = new Set()
  re = /legacy\('([a-z0-9_.]+)'/g
  while ((m = re.exec(text)))
    out.add(m[1])
  return out
}

test('handlers', 'every handler has a producer in event.mjs',
     () => {
       let code, ev, handlers, orphans, produced, root

       root = Path.resolve(Path.dirname(Url.fileURLToPath(import.meta.url)), '..')
       code = Fs.readFileSync(Path.join(root, 'ext/code/code.mjs'), 'utf8')
       ev = Fs.readFileSync(Path.join(root, 'ext/code/event.mjs'), 'utf8')
       handlers = handlerTypes(code)
       produced = producedTypes(ev)
       // A floor, not a count: a scan that stopped matching would otherwise
       // report no orphans and pass whatever the code did.
       equal(handlers.length > 10, true, 'the handler table is read, got ' + handlers.length)
       equal(produced.size > 10, true, 'the producers are read, got ' + produced.size)
       equal(handlers.includes('permission.asked'), true, 'a known handler is found')
       orphans = handlers.filter(type => produced.has(type) == 0)
       equal(orphans.length, 0, 'these handlers can never fire: ' + orphans.join(', '))
     })

test('translate', 'session.model.selected maps ModelRef to modelID',
     () => {
       let buf, leg

       buf = makeBuf()
       leg = Ev.translate(buf, Fake.event('session.model.selected', { sessionID: 's1',
                                                                      model: { id: 'deepseek/deepseek-v4.1-flash',
                                                                               providerID: 'goat',
                                                                               variant: 'max' } }))
       equal(leg[0].type, 'message.updated')
       equal(leg[0].properties.info.model.providerID, 'goat')
       equal(leg[0].properties.info.model.modelID, 'deepseek/deepseek-v4.1-flash')
       equal(leg[0].properties.info.model.variant, 'max')
     })

test('translate', 'step end carries the step usage for the context percentage',
     () => {
       let buf, leg

       buf = makeBuf()
       leg = Ev.translate(buf, Fake.event('session.step.ended',
                                          { sessionID: 's1',
                                            cost: 1,
                                            tokens: { input: 10,
                                                      output: 20,
                                                      reasoning: 30,
                                                      cache: { read: 40, write: 50 } } }))
       equal(leg[0].type, 'message.part.updated')
       equal(leg[0].properties.part.type, 'step-finish')
       equal(leg[0].properties.part.sessionID, 's1')
       equal(leg[0].properties.part.tokens.cache.read, 40)
     })

test('translate', 'usage.updated carries the session cost but not its cumulative tokens',
     () => {
       let buf, leg

       buf = makeBuf()
       leg = Ev.translate(buf, Fake.event('session.usage.updated',
                                          { sessionID: 's1',
                                            cost: 2,
                                            tokens: { input: 1000000,
                                                      output: 0,
                                                      reasoning: 0,
                                                      cache: { read: 0, write: 0 } } }))
       equal(leg[0].type, 'message.updated')
       equal(leg[0].properties.info.cost, 2)
       equal(leg[0].properties.info.tokens, undefined)
     })

test('translate', 'permission.asked carries the action as permission',
     () => {
       let buf, leg

       buf = makeBuf()
       leg = Ev.translate(buf, Fake.event('permission.asked', { id: 'per1', sessionID: 's1', action: 'edit', resources: [ 'a.txt' ] }))
       equal(leg[0].type, 'permission.asked')
       equal(leg[0].properties.id, 'per1')
       equal(leg[0].properties.permission, 'edit')
     })

// The server settles requests bred did not answer: a reject settles every
// other pending ask in the session, an always-allow the ones that become
// allowed, and a close rejects them all. The reference client removes the
// request on this event, so bred must too or its queue keeps a request the
// server no longer has.
test('translate', 'permission.replied carries the request id, not the event id',
     () => {
       let buf, leg

       buf = makeBuf()
       leg = Ev.translate(buf, Fake.event('permission.replied', { sessionID: 's1',
                                                                  requestID: 'per1',
                                                                  reply: 'reject' }))
       equal(leg.length, 1)
       equal(leg[0].type, 'permission.replied')
       equal(leg[0].properties.id, 'per1')
       equal(leg[0].properties.sessionID, 's1')
       equal(leg[0].properties.reply, 'reject')
     })

test('permissions', 'a request the server settles is dropped and the prompt unblocks',
     () => {
       let buf, state

       buf = makeBuf()
       state = buf.vars('code')
       state.sessionID = 's1'
       state.provider = 'prov'
       state.model = 'mod'
       state.permissions = [ { id: 'per1', sessionID: 's1', req: { id: 'per1' } },
                             { id: 'per2', sessionID: 's1', req: { id: 'per2' } } ]
       equal(Util.promptBlocked(buf), 'Permission check pending')

       Code.permissionReplied(buf, 'per1')
       equal(state.permissions.length, 1, 'the settled request is gone')
       equal(state.permissions[0].id, 'per2', 'the queue keeps its order')
       equal(Util.promptBlocked(buf), 'Permission check pending', 'the other ask still blocks')

       Code.permissionReplied(buf, 'per2')
       equal(state.permissions.length, 0)
       equal(Util.promptBlocked(buf), undefined, 'nothing is left blocking the prompt')
     })

test('permissions', 'a reply for a request that is already gone changes nothing',
     () => {
       let buf, state

       buf = makeBuf()
       state = buf.vars('code')
       state.permissions = [ { id: 'per1', sessionID: 's1', req: { id: 'per1' } } ]
       Code.permissionReplied(buf, 'other')
       equal(state.permissions.length, 1, 'an unknown id removes nothing')
       equal(state.permissions[0].id, 'per1')
     })

test('translate', 'form.created maps fields to questions',
     () => {
       let buf, leg

       buf = makeBuf()
       leg = Ev.translate(buf, Fake.event('form.created', { form: { id: 'f1', sessionID: 's1', title: 'Pick', fields: [ { key: 'k', title: 'Color', type: 'string', options: [ { value: 'r', label: 'Red' } ] } ] } }))
       equal(leg[0].type, 'question.asked')
       equal(leg[0].properties.id, 'f1')
       equal(leg[0].properties.questions[0].header, 'Color')
       equal(leg[0].properties.questions[0].options[0].label, 'Red')
     })

test('translate', 'form.cancelled clears the question',
     () => {
       let buf, leg

       buf = makeBuf()
       leg = Ev.translate(buf, Fake.event('form.cancelled', { id: 'f1', sessionID: 's1' }))
       equal(leg[0].type, 'question.cancelled')
       equal(leg[0].properties.id, 'f1')
     })

// The reference removes a form on form.replied exactly as on form.cancelled
// (ext/code/lib/opencode/chunks/shared-events-m77rqa4a.js). A reply bred did not
// send still settles the question, and a dropped event leaves it queued.
test('translate', 'form.replied settles the question, by the form id',
     () => {
       let buf, leg

       buf = makeBuf()
       leg = Ev.translate(buf, Fake.event('form.replied', { id: 'f1', sessionID: 's1', answer: {} }))
       equal(leg.length, 1)
       equal(leg[0].type, 'question.replied')
       equal(leg[0].properties.id, 'f1')
       equal(leg[0].properties.sessionID, 's1')
     })

test('questions', 'a question answered elsewhere is dropped and the prompt unblocks',
     () => {
       let buf, state

       buf = makeBuf()
       state = buf.vars('code')
       state.sessionID = 's1'
       state.provider = 'prov'
       state.model = 'mod'
       state.questions = [ { id: 'f1', sessionID: 's1', questions: [] },
                           { id: 'f2', sessionID: 's1', questions: [] } ]
       equal(Util.promptBlocked(buf), 'Question pending')

       Code.questionReplied(buf, 'f1')
       equal(state.questions.length, 1, 'the answered question is gone')
       equal(state.questions[0].id, 'f2')

       Code.questionReplied(buf, 'f2')
       equal(state.questions.length, 0)
       equal(Util.promptBlocked(buf), undefined, 'no question left to block the prompt')
     })

test('translate', 'text started then delta',
     () => {
       let buf, leg, started

       buf = makeBuf()
       started = Ev.translate(buf, Fake.event('session.text.started', { sessionID: 's1', assistantMessageID: 'm1', ordinal: 0 }))
       equal(started[0].properties.part.type, 'text')
       equal(typeof started[0].properties.part.time, 'number', 'part knows when it was sent')
       leg = Ev.translate(buf, Fake.event('session.text.delta', { sessionID: 's1', assistantMessageID: 'm1', ordinal: 0, delta: 'hi' }))
       equal(leg[0].type, 'message.part.delta')
       equal(leg[0].properties.delta, 'hi')
       equal(leg[0].properties.field, 'text')
     })

test('translate', 'text ended sets the part to its complete text',
     () => {
       let buf, leg, started

       buf = makeBuf()
       started = Ev.translate(buf, Fake.event('session.text.started', { sessionID: 's1', assistantMessageID: 'm1', ordinal: 0 }))
       leg = Ev.translate(buf, Fake.event('session.text.ended', { sessionID: 's1', assistantMessageID: 'm1', ordinal: 0, text: 'hi there' }))
       equal(leg.length, 1)
       equal(leg[0].type, 'message.part.updated')
       equal(leg[0].properties.part.type, 'text')
       equal(leg[0].properties.part.id, started[0].properties.part.id)
       equal(leg[0].properties.part.text, 'hi there')
       equal(leg[0].properties.part.sessionID, 's1')

       // A part whose started event a reconnect dropped can still land whole.
       buf = makeBuf()
       leg = Ev.translate(buf, Fake.event('session.text.ended', { sessionID: 's2', assistantMessageID: 'm2', ordinal: 1, text: 'late' }))
       equal(leg[0].properties.part.id, 'm2:text:1')
       equal(leg[0].properties.part.text, 'late')
     })

test('translate', 'reasoning delta carries the text field',
     () => {
       let buf, leg

       buf = makeBuf()
       Ev.translate(buf, Fake.event('session.reasoning.started', { sessionID: 's1', assistantMessageID: 'm1', ordinal: 0 }))
       leg = Ev.translate(buf, Fake.event('session.reasoning.delta', { sessionID: 's1', assistantMessageID: 'm1', ordinal: 0, delta: 'think' }))
       equal(leg[0].properties.part.type, 'reasoning')
       equal(leg[0].properties.delta, 'think')
       equal(typeof leg[0].properties.part.time, 'number', 'thinking knows when it was sent')
     })

test('translate', 'reasoning ended sets the part to its complete text',
     () => {
       let buf, leg

       // The part lands on the id session.reasoning.started uses for its
       // deltas, so handlePart can reconcile the streamed thinking.
       buf = makeBuf()
       Ev.translate(buf, Fake.event('session.reasoning.started', { sessionID: 's1', assistantMessageID: 'm1', ordinal: 0 }))
       leg = Ev.translate(buf, Fake.event('session.reasoning.ended', { sessionID: 's1', assistantMessageID: 'm1', ordinal: 0, text: 'think it through' }))
       equal(leg.length, 1)
       equal(leg[0].type, 'message.part.updated')
       equal(leg[0].properties.part.type, 'reasoning')
       equal(leg[0].properties.part.id, 'm1:reason:0')
       equal(leg[0].properties.part.text, 'think it through')
       equal(leg[0].properties.part.sessionID, 's1')

       // A part whose started event a reconnect dropped can still land whole.
       buf = makeBuf()
       leg = Ev.translate(buf, Fake.event('session.reasoning.ended', { sessionID: 's2', assistantMessageID: 'm2', ordinal: 1, text: 'late' }))
       equal(leg[0].properties.part.id, 'm2:reason:1')
       equal(leg[0].properties.part.text, 'late')
     })

test('translate', 'tool lifecycle maps to states',
     () => {
       let buf, called, started, success

       buf = makeBuf()
       started = Ev.translate(buf, Fake.event('session.tool.input.started', { sessionID: 's1', assistantMessageID: 'm1', id: 't1', name: 'read' }))
       equal(started[0].properties.part.state.status, 'pending')
       called = Ev.translate(buf, Fake.event('session.tool.called', { sessionID: 's1', assistantMessageID: 'm1', id: 't1', input: { filePath: '/tmp/a' } }))
       equal(called[0].properties.part.state.status, 'running')
       equal(called[0].properties.part.state.input.filePath, '/tmp/a')
       success = Ev.translate(buf, Fake.event('session.tool.success', { sessionID: 's1', assistantMessageID: 'm1', id: 't1', content: [ { type: 'text', text: 'done' } ] }))
       equal(success[0].properties.part.state.status, 'completed')
       equal(success[0].properties.part.state.output, 'done')
     })

test('translate', 'tool input deltas stream the preview before the whole input arrives',
     () => {
       let buf, ended, first, second, started

       buf = makeBuf()
       started = Ev.translate(buf, Fake.event('session.tool.input.started', { sessionID: 's1', assistantMessageID: 'm1', id: 't1', name: 'write' }))
       equal(started[0].properties.part.state.input.path, undefined, 'nothing has streamed yet')

       // The reference client keeps a streaming tool's input as a string and
       // appends each delta to it (session.tool.input.delta, status
       // "streaming"); the ended text replaces the string. A JSON fragment on
       // its own does not parse, so the fragment must not be parsed here: it
       // rides the same message.part.delta carrier text uses, keyed by the
       // call id, and the view appends it.
       first = Ev.translate(buf, Fake.event('session.tool.input.delta', { sessionID: 's1', assistantMessageID: 'm1', id: 't1', delta: '{"path":"/tmp/a' }))
       equal(first.length, 1, 'a delta is not dropped')
       equal(first[0].type, 'message.part.delta')
       equal(first[0].properties.sessionID, 's1')
       equal(first[0].properties.partID, 't1', 'the part is the tool call')
       equal(first[0].properties.field, 'input')
       equal(first[0].properties.delta, '{"path":"/tmp/a')

       second = Ev.translate(buf, Fake.event('session.tool.input.delta', { sessionID: 's1', assistantMessageID: 'm1', id: 't1', delta: '.txt","content":"one' }))
       equal(second[0].properties.partID, 't1')
       equal(second[0].properties.delta, '.txt","content":"one', 'each legacy delta carries its fragment; the view accumulates')

       // The ended text is authoritative: it parses, and the part re-renders
       // whole, so a preview that a reconnect left short is replaced.
       ended = Ev.translate(buf, Fake.event('session.tool.input.ended', { sessionID: 's1', assistantMessageID: 'm1', id: 't1', text: '{"path":"/tmp/a.txt","content":"one two"}' }))
       equal(ended[0].type, 'message.part.updated')
       equal(ended[0].properties.part.state.status, 'pending')
       equal(ended[0].properties.part.state.input.path, '/tmp/a.txt')

       // The reference applies a delta only while the tool is streaming; a
       // delta whose started event a reconnect dropped has no part to draw
       // under, and the ended text is authoritative, so it stays dropped.
       buf = makeBuf()
       equal(Ev.translate(buf, Fake.event('session.tool.input.delta', { sessionID: 's2', assistantMessageID: 'm2', id: 't9', delta: 'x' })).length, 0)
     })

test('translate', 'tool calls keep metadata, so subagents register early',
     () => {
       let buf, called

       buf = makeBuf()
       called = Ev.translate(buf, Fake.event('session.tool.called', { sessionID: 's1',
                                                                      assistantMessageID: 'm1',
                                                                      id: 't1',
                                                                      name: 'subagent',
                                                                      input: { description: 'x' },
                                                                      metadata: { sessionID: 'child1' } }))
       equal(called[0].properties.part.state.metadata.sessionID, 'child1')
     })

// A reconnect can drop the started event for a text or reasoning part, and
// session.step.started resets the state ids the started case would have set.
// The delta still names its own part (`assistantMessageID` and `ordinal` are on
// the delta event), so it has to land on the id the started and ended cases
// derive, not on the stale state id.
test('reconnect', 'a delta after a dropped started keeps its part id',
     () => {
       let buf, ended, text, think

       buf = makeBuf()
       Ev.translate(buf, Fake.event('session.step.started', { sessionID: 's1', assistantMessageID: 'm1' }))
       text = Ev.translate(buf, Fake.event('session.text.delta', { sessionID: 's1', assistantMessageID: 'm1', ordinal: 2, delta: 'dropped' }))
       equal(text[0].type, 'message.part.delta')
       equal(text[0].properties.partID, 'm1:text:2',
             'the delta part id is the message and ordinal, not the reset state id')
       ended = Ev.translate(buf, Fake.event('session.text.ended', { sessionID: 's1', assistantMessageID: 'm1', ordinal: 2, text: 'dropped' }))
       equal(text[0].properties.partID, ended[0].properties.part.id,
             'the delta and the ended part name the same part')

       think = Ev.translate(buf, Fake.event('session.reasoning.delta', { sessionID: 's1', assistantMessageID: 'm1', ordinal: 3, delta: 'lost' }))
       equal(think[0].properties.part.id, 'm1:reason:3',
             'thinking derives its part id the same way')
       ended = Ev.translate(buf, Fake.event('session.reasoning.ended', { sessionID: 's1', assistantMessageID: 'm1', ordinal: 3, text: 'lost' }))
       equal(think[0].properties.part.id, ended[0].properties.part.id,
             'the thinking delta and the ended part name the same part')
     })

test('pipeline', 'startSub dispatches translated events',
     async () => {
       let buf, events, fake, got, state

       fake = Fake.make()
       state = { client: fake }
       got = []
       buf = { vars: () => state, views: [] }
       events = { 'session.idle': { onArrive: (b, ev) => got.push(ev) },
                  'message.part.updated': { onArrive: (b, ev) => got.push(ev) } }
       Ev.startSub(buf, events)
       fake.push(Fake.event('session.idle', { sessionID: 's1' }))
       fake.push(Fake.event('session.step.started', { sessionID: 's1' }))
       await until(() => got.length >= 2)
       state.streamActive = 0
       fake.end()
       equal(got[0].type, 'session.idle')
       equal(got[0].properties.sessionID, 's1')
       equal(got[1].properties.part.type, 'step-start')
     })

// Every buffer shares one event stream, so handle() compares the event's
// location directory with the buffer's before dispatching. It logged
// "CO skip, for dir ..." when they differed and then translated and dispatched
// anyway, so another directory's session events reached this buffer's handlers:
// a session.idle for a different project ended this buffer's turn.
test('pipeline', 'an event for another directory is not dispatched',
     async () => {
       let buf, events, fake, got, state

       fake = Fake.make()
       state = { client: fake }
       got = []
       buf = { vars: () => state, views: [], dir: '/tmp/here/' }
       events = { 'session.idle': { onArrive: (b, ev) => got.push(ev) } }
       Ev.startSub(buf, events)
       fake.push(Fake.event('session.idle', { sessionID: 'there' }, '/tmp/there'))
       fake.push(Fake.event('session.idle', { sessionID: 'here' }, '/tmp/here'))
       await until(() => got.some(ev => ev.properties.sessionID == 'here'))
       state.streamActive = 0
       fake.end()
       equal(got.length, 1, 'only the event for this buffer directory is dispatched')
       equal(got[0].properties.sessionID, 'here', 'the other directory never became the first event')
     })

// The skip is ordinary: one stream feeds every buffer, so a second project's
// session sends each of its events past every buffer that is not looking at it.
// `d()` is not silent -- it pushes a 'debug' message the message log draws like
// any other -- so the skip left a 'CO skip, for dir <path>' line for every such
// event, and the count grew for as long as the other project streamed. Skipping
// is not this buffer's news and must add nothing to the log.
test('pipeline', 'an event for another directory adds no debug line to the message log',
     async () => {
       let buf, events, fake, got, state, before, debris

       fake = Fake.make()
       state = { client: fake }
       got = []
       buf = { vars: () => state, views: [], dir: '/tmp/here/' }
       events = { 'session.idle': { onArrive: (b, ev) => got.push(ev) } }
       Ev.startSub(buf, events)
       before = Mess.messages().length
       fake.push(Fake.event('session.idle', { sessionID: 'there' }, '/tmp/there'))
       fake.push(Fake.event('session.idle', { sessionID: 'here' }, '/tmp/here'))
       await until(() => got.length > 0)
       state.streamActive = 0
       fake.end()
       debris = Mess.messages()
         .slice(before)
         .filter(m => m.type == 'debug')
         .map(m => String(m.file).replace(/^.*\/ext\//, 'ext/') + ': ' + m.text)
       equal(debris.length, 0, 'the foreign event wrote debug lines: ' + debris.join(' | '))
     })

// DeepInfra credits never appeared: the guard that decides whether to fetch was
// `providers.data?.some(p => p.id == 'deepinfra')`, whose boolean was computed
// and thrown away, and `key` was declared and never assigned on any path, so
// `if (key)` could not fire. ProviderInfo carries no key in the v2 client -- the
// v1 one had it inline -- so the key has to come from the credential list, which
// is where v2 keeps it (integrationID + value.key).
test('credits', 'a deepinfra credential key fetches the balance and draws it',
     async () => {
       let buf, client, creds, el, fetched, prevFetch

       el = { innerText: '' }
       fetched = []
       prevFetch = globalThis.fetch
       globalThis.fetch = async url => {
                            fetched.push(String(url))
                            return { ok: 1,
                                     json: async () => ({ checklist: { stripe_balance: -12.34, recent: 0 } }) }
                          }
       creds = [ { id: 'cr1', integrationID: 'deepinfra', label: 'di', active: 1, value: { type: 'key', key: 'sk-di-1' } } ]
       client = { credential: { list: async () => creds } }
       buf = { vars: () => ({ client }),
               dir: '/tmp',
               views: [ { eleOrReserved: { querySelector: sel => (sel == '.code-under-credits' ? el : null) } } ] }
       try {
         Code.updateCredits(buf, 'deepinfra')
         await until(() => (el.innerText.length > 0) || (fetched.length > 0), 500)
         equal(fetched.length, 1, 'the credential produced a request')
         equal(fetched[0], 'https://api.deepinfra.com/v1/me?checklist=true')
         await until(() => el.innerText.length > 0, 500)
         equal(el.innerText, 'DI:$12.34', 'the balance is drawn')
       }
       finally {
         globalThis.fetch = prevFetch
       }
     })

test('credits', 'no deepinfra credential means no request',
     async () => {
       let buf, client, creds, fetched, prevFetch

       fetched = []
       prevFetch = globalThis.fetch
       globalThis.fetch = async url => {
                            fetched.push(String(url))
                            return { ok: 1, json: async () => ({}) }
                          }
       creds = [ { id: 'cr2', integrationID: 'openrouter', label: 'or', active: 1, value: { type: 'key', key: 'sk-or-1' } } ]
       client = { credential: { list: async () => creds } }
       buf = { vars: () => ({ client }), dir: '/tmp', views: [] }
       try {
         Code.updateCredits(buf, 'deepinfra')
         await until(() => 1, 100)
         await new Promise(r => setTimeout(r, 50))
         equal(fetched.length, 0, 'another provider\'s key is not DeepInfra\'s')
       }
       finally {
         globalThis.fetch = prevFetch
       }
     })

test('forms', 'multiselect answers are always string arrays',
     () => {
       let a, req

       req = { questions: [ { key: 'q0' }, { key: 'q1', multiple: 1 } ] }
       a = Code.formAnswer(req, [ [ 'yes' ], [ 'one' ] ])
       equal(a.q0, 'yes')
       equal(Array.isArray(a.q1), true)
       equal(a.q1.length, 1)
       equal(a.q1[0], 'one')
       a = Code.formAnswer(req, [ [], [] ])
       equal(a.q0, '')
       equal(Array.isArray(a.q1), true)
       equal(a.q1.length, 0)
     })

// The walk asks for the newest pages and stops once it has the cap, then hands
// them back oldest-first, which is the order the transcript renders in.
test('messages', 'fetchMessages walks newest-first and returns oldest-first',
     async () => {
       let calls, c, res

       calls = []
       c = { message: { list: async input => {
         calls.push(input)
         if (input.cursor == undefined)
           return { data: [ { id: 'm3' }, { id: 'm2' } ], cursor: { next: 'c1' } }
         if (input.cursor == 'c1')
           return { data: [ { id: 'm1' } ], cursor: null }
         return { data: [], cursor: null }
       } } }
       res = await Sessions.fetchMessages(c, 's1')
       equal(res.data.length, 3)
       equal(res.data[0].id, 'm1', 'oldest first')
       equal(res.data.at(-1).id, 'm3', 'newest last')
       equal(calls[0].order, 'desc', 'asks for the newest page first')
       equal(calls[0].cursor, undefined)
       equal(calls[1].cursor, 'c1')
       equal(res.dropped, 0, 'the whole session fitted')
     })

test('subagents', 'child sessions are collected from stored task parts',
     () => {
       let calls, messages

       messages = []
       messages.push({ type: 'user', text: 'hello' })
       messages.push({ type: 'assistant',
                       content: [ { type: 'tool', id: 'c1', name: 'task', state: { metadata: { sessionId: 'kid1' } } },
                                  { type: 'text', text: 'x' } ] })
       messages.push({ type: 'assistant',
                       content: [ { type: 'tool', id: 'c2', name: 'subagent', state: { metadata: { sessionID: 'kid2' } } },
                                  { type: 'tool', id: 'c3', name: 'task', state: { metadata: { sessionId: 'kid1' } } },
                                  { type: 'tool', id: 'c4', name: 'read', state: { input: { path: 'a' } } } ] })

       calls = Sessions.subagentCalls(messages)
       equal(calls.length, 2, 'one call per child session')
       equal(calls[0].callID, 'c1')
       equal(calls[0].sessionID, 'kid1')
       equal(calls[1].callID, 'c2')
       equal(calls[1].sessionID, 'kid2')
     })

test('subagents', 'fetchSubagentMessages loads each child transcript',
     async () => {
       let c, children, infos, lists, loaded

       lists = []
       c = { message: { list: async input => {
         lists.push(input.sessionID)
         if (input.sessionID == 'kid1')
           return { data: [ { id: 'c1' } ], cursor: { next: null } }
         return { data: [], cursor: {} }
       } } }
       loaded = await Sessions.fetchSubagentMessages(c,
                                                     [ { type: 'assistant',
                                                         content: [ { type: 'tool',
                                                                      name: 'task',
                                                                      state: { metadata: { sessionId: 'kid1' } } } ] } ])
       children = loaded.children
       infos = loaded.infos
       equal(children.get('kid1')[0].id, 'c1')
       equal(lists[0], 'kid1')
       equal(infos.size, 0, 'a call is not an adopted child')
     })

// The other half, and the one a reopened loop session needs: a subsession leaves
// no call in the parent's transcript, so the only record of it is the parent id
// on the child. Without asking for the children, a reopened session dropped the
// rig's workers entirely -- their tabs came back empty because nothing had
// replayed them, and nothing could: there was no call to find them by.
test('subagents', 'fetchSubagentMessages finds the children a call did not name',
     async () => {
       let c, lists, loaded

       lists = []
       c = { message: { list: async input => {
         lists.push('msg:' + input.sessionID)
         return { data: [], cursor: {} }
       } },
             session: { list: async input => {
               lists.push('sess:' + input.parentID)
               if (input.cursor)
                 return { data: [], cursor: {} }
               return { data: [ { id: 'kid1', title: 'Loop worker 1', agent: 'build' },
                                { id: 'main', title: 'the parent' } ],
                        cursor: { next: 'page2' } }
             } } }
       loaded = await Sessions.fetchSubagentMessages(c, [], { sessionID: 'main', dir: '/repo' })

       equal(loaded.infos.size, 1, 'the child is an adopted lane')
       equal(loaded.infos.get('kid1').title, 'Loop worker 1', 'and carries its own title')
       equal(loaded.children.has('kid1'), true, 'and its transcript was fetched')
       equal(lists.includes('sess:main'), true, 'the children were asked for by parent')
       equal(lists.includes('msg:kid1'), true, 'and their messages read')
       equal(lists.includes('msg:main'), false, 'the parent is not replayed as a child')
       equal(lists.filter(l => l.startsWith('sess:')).length, 2, 'both pages were walked')
     })

test('subagents', 'a child a call named is not adopted a second time',
     async () => {
       let c, kids, messages, loaded, part

       part = { type: 'tool', name: 'task', id: 'c1', state: { metadata: { sessionId: 'kid1' } } }

       messages = [ { type: 'assistant', content: [ part ] } ]
       kids = [ { id: 'kid1', title: 'Explore' } ]
       c = { message: { list: async () => ({ data: [ { id: 'c1' } ], cursor: {} }) },
             session: { list: async () => ({ data: kids, cursor: {} }) } }
       loaded = await Sessions.fetchSubagentMessages(c, messages, { sessionID: 'main' })

       equal(loaded.infos.size, 0, 'the call already owns that lane')
       equal(loaded.children.get('kid1')[0].id, 'c1', 'and its transcript is loaded once')
     })

test('pipeline', 'reconnects in place after a stream drop',
     async () => {
       let buf, fake, state, subs

       subs = 0
       fake = { event: { subscribe: () => {
         subs++
         return scripted(subs)
       } } }
       state = { client: fake }
       buf = { vars: () => state, views: [] }
       Ev.startSub(buf, { 'session.idle': { onArrive: () => state.idle = 1 } })
       await until(() => subs >= 2 && state.idle, 3000)
       state.streamActive = 0
       equal(state.reconnectFails, 0)
       equal(buf.vars('code').client, fake)
     })

test('fake', 'records calls and returns canned responses',
     async () => {
       let fake, res

       fake = Fake.make({ responses: { 'session.create': { id: 'ses1' } } })
       res = await fake.session.create({ location: { directory: '/tmp' } })
       equal(res.id, 'ses1')
       equal(fake._calls.length, 1)
       equal(fake._calls[0].name, 'session.create')
       equal(fake._calls[0].input.location.directory, '/tmp')
     })

test('fake', 'streams pushed events with data and location',
     async () => {
       let fake, got, iter

       fake = Fake.make()
       iter = fake.event.subscribe()[Symbol.asyncIterator]()
       fake.push(Fake.event('session.idle', { sessionID: 's1' }, '/tmp'))
       got = await iter.next()
       equal(got.value.type, 'session.idle')
       equal(got.value.data.sessionID, 's1')
       equal(got.value.location.directory, '/tmp')
     })

test('fake', 'replays events pushed before subscribe',
     async () => {
       let fake, got, iter

       fake = Fake.make()
       fake.push(Fake.event('server.connected', {}, '/tmp'))
       iter = fake.event.subscribe()[Symbol.asyncIterator]()
       got = await iter.next()
       equal(got.value.type, 'server.connected')
     })

// A prompt reaches the transcript as a message, and only once the server has
// delivered the queue entry it was held in.
//
// `enqueued` is not "this session has a message": a cancellation, a revert or a
// delivery that ends elsewhere would leave a prompt drawn that the session never
// received. So it is held in state, and `delivered` is the fact that draws it.
test('translate', 'a queued prompt becomes a user message when it is delivered',
     () => {
       let buf, out

       buf = makeBuf()
       out = Ev.translate(buf, { type: 'session.inbox.enqueued',
                                 data: { sessionID: 'ses-child',
                                         inboxID: 'u1',
                                         item: { type: 'user', payload: { text: 'do the thing' } } } })
       equal(out.length, 0, 'enqueuing draws nothing')
       equal(buf.vars('code').prompts.u1.text, 'do the thing', 'but the text is held')

       out = Ev.translate(buf, { type: 'session.inbox.delivered', data: { sessionID: 'ses-child', inboxID: 'u1' } })
       equal(out.length, 1, 'delivery draws it')
       equal(out[ 0 ].type, 'message.user', 'as a user message')
       equal(out[ 0 ].properties.text, 'do the thing')
       equal(out[ 0 ].properties.sessionID, 'ses-child', 'for the session that received it')
       equal(out[ 0 ].properties.id, 'u1', 'keyed by the inbox entry, so a redraw cannot duplicate it')
       equal(buf.vars('code').prompts.u1, undefined, 'and the held copy is dropped')
     })

// The other half: an entry that never becomes a message must not leave one drawn,
// and must not leak into the next delivery that reuses nothing. The cancellation
// itself is an event, because a prompt this app steered is drawn while it waits
// in the inbox and has to be taken back.
test('translate', 'a cancelled prompt takes its drawn message with it',
     () => {
       let buf, out

       buf = makeBuf()
       Ev.translate(buf, { type: 'session.inbox.enqueued',
                           data: { sessionID: 'ses-child', inboxID: 'u2', item: { type: 'user', payload: { text: 'never mind' } } } })
       out = Ev.translate(buf, { type: 'session.inbox.cancelled', data: { sessionID: 'ses-child', inboxID: 'u2' } })
       equal(out.length, 1, 'the cancellation is an event')
       equal(out[ 0 ].type, 'inbox.cancelled', 'named for the entry, not the transcript')
       equal(out[ 0 ].properties.id, 'u2', 'keyed by the entry the drawn prompt was keyed by')
       equal(out[ 0 ].properties.sessionID, 'ses-child', 'and it says which session it belonged to')
       equal(buf.vars('code').prompts.u2, undefined, 'the held prompt is forgotten')

       out = Ev.translate(buf, { type: 'session.inbox.delivered', data: { sessionID: 'ses-child', inboxID: 'u2' } })
       equal(out.length, 0, 'a delivery for it draws nothing')
     })

// Only a prompt with text is a message; a synthetic or compaction entry is not a
// prompt and must not reach the transcript as one.
test('translate', 'a non-user queue entry is not a prompt',
     () => {
       let buf, out

       buf = makeBuf()
       Ev.translate(buf, { type: 'session.inbox.enqueued',
                           data: { sessionID: 'ses-child', inboxID: 'u3', item: { type: 'compaction', payload: {} } } })
       out = Ev.translate(buf, { type: 'session.inbox.delivered', data: { sessionID: 'ses-child', inboxID: 'u3' } })
       equal(out.length, 0)
     })

test('fake', 'rejects when the response is an Error',
     async () => {
       let fake, err

       fake = Fake.make({ responses: { 'session.prompt': new Error('nope') } })
       err = 0
       try {
         await fake.session.prompt({ sessionID: 's1' })
       }
       catch (e) {
         err = e
       }
       equal(err?.message, 'nope')
     })

test('fake', 'stops the stream after end',
     async () => {
       let done, fake, iter

       fake = Fake.make()
       iter = fake.event.subscribe()[Symbol.asyncIterator]()
       fake.end()
       done = await iter.next()
       equal(done.done, true)
     })

// What the reader is told when a startup fails, decided by what the container
// said about itself. One sentence used to cover an exited container, a dead port
// forward and a blocked server, and it sent all three readers to the same place.
test('startup', 'the closing line names the fault the container reported',
     () => {
       let buf, text

       buf = makeBuf()
       buf.state.containerName = 'bred-code-1-13'

       buf.state.diagVerdict = 'exited'
       text = Code.startupClosedText(buf)
       equal(text.includes('container exited during startup'), true, text)
       equal(text.includes('bin/code-diag bred-code-1-13'), true, 'the evidence is named: ' + text)

       buf.state.diagVerdict = 'port'
       text = Code.startupClosedText(buf)
       equal(text.includes('published port stopped answering'), true, text)
       equal(text.includes('restart docker'), true, 'a dead forward is docker\'s, and it says so: ' + text)

       buf.state.diagVerdict = 'server'
       text = Code.startupClosedText(buf)
       equal(text.includes('server inside the container stopped answering'), true, text)
       equal(text.includes('published port'), false, 'a blocked server is not blamed on the port: ' + text)

       // A silent server on a host out of inotify instances is not a blocked
       // server, and the fix is a sysctl rather than a retry.
       buf.state.diagVerdict = 'inotify'
       text = Code.startupClosedText(buf)
       equal(text.includes('out of inotify instances'), true, text)
       equal(text.includes('max_user_instances'), true, 'the setting to raise is named: ' + text)
       equal(text.includes('stopped answering'), false, 'and it is not called a silent server: ' + text)

       buf.state.diagVerdict = 'unknown'
       text = Code.startupClosedText(buf)
       equal(text.includes('The server stopped answering during startup'), true, text)
     })

test('startup', 'with no container name the closing line still reads',
     () => {
       let buf, text

       buf = makeBuf()
       text = Code.startupClosedText(buf)
       equal(text.includes('('), false, 'no empty parenthesis: ' + text)
       equal(text.includes('so the container was closed'), true, text)
     })

// A transcript scroller with the metrics and the one behaviour the code uses to
// follow the end: `scrollIntoView` on the anchor moves the scroller to it.
// happy-dom's is a no-op, so this one does the moving -- the assertion is then on
// `scrollTop`, the state the reader sees, rather than on whether a helper ran.
function scrollableW
() {
  let underW, w

  w = globalThis.document.createElement('div')
  w.className = 'code-w'
  w.innerHTML = '<div class="code-out code-out-main"></div>'
              + '<div class="code-out" data-sessionid="c1"></div>'
              + '<div class="code-under-w"></div>'
  Object.defineProperty(w, 'scrollHeight', { value: 1000, configurable: 1 })
  Object.defineProperty(w, 'clientHeight', { value: 200, configurable: 1 })
  w.scrollTop = 800
  underW = w.querySelector('.code-under-w')
  underW.scrollIntoView = () => {
                            w.scrollTop = w.scrollHeight - w.clientHeight
                          }
  return w
}

// A buffer whose one view draws into w, with the adopted lane c1 already
// registered and its tab already built, which is the order `session.spawned`
// makes: the lane exists before the child's prompt arrives.
function readableBuf
(w) {
  let buf, state, view

  state = { sessionID: 'main',
            subagents: new Map([ [ 'c1', { sessionID: 'c1', adopted: 1, status: 'running' } ] ]) }
  view = { buf: 0,
           vid: 1,
           vars: () => ({}),
           eleOrReserved: { querySelector: sel => (sel == '.code-w') ? w : null } }
  buf = { id: 1, views: [ view ], vars: () => state }
  view.buf = buf
  return buf
}

// The reported symptom: scrolled up reading, and a new `Subsession:` line
// arrives, and the transcript jumps to the bottom. The line itself is appended
// through `withScroll`, which respects the reader's position -- but the child's
// prompt follows it as a user message, and `appendMsg` scrolled on *any* user
// message. A child's prompt is drawn in its own (hidden) tab, so the only thing
// that path could do on screen was yank the main pane, which is what it did.
testDom('scroll', 'a child\'s prompt leaves a scrolled-up transcript alone',
        () => {
          let buf, el, w

          w = scrollableW()
          buf = readableBuf(w)
          // The reader's own prompt is drawn first, which is what creates the
          // end tracker while the transcript is at the end.
          Ui.appendMsg(buf, 'user', 'what does this do?', 'u1')
          // Then they scroll up to read.
          w.scrollTop = 100
          w.dispatchEvent(new globalThis.Event('scroll'))
          // Then the subsession's task arrives.
          Subagent.notePrompt(buf, 'c1', 'the task it was given', 'u2')
          equal(w.scrollTop, 100, 'the lane\'s prompt does not move the reader')
          el = w.querySelector('.code-out[data-sessionid="c1"]')
          equal(el.textContent.includes('the task it was given'), true,
                'and it is still drawn in the lane')
        })

// The other half, so the fix cannot be "never scroll on a user message": the
// prompt the reader sends is the one case where following the end is wanted.
testDom('scroll', 'the prompt the reader sends still brings itself into view',
        () => {
          let buf, w

          w = scrollableW()
          buf = readableBuf(w)
          Ui.appendMsg(buf, 'user', 'first', 'u1')
          w.scrollTop = 100
          w.dispatchEvent(new globalThis.Event('scroll'))
          Ui.appendMsg(buf, 'user', 'second', 'u2')
          equal(w.scrollTop, 800, 'a sent prompt follows to the end')
        })

// A sleep is the one tool whose line changes while it runs: the countdown and
// the bar are read from the progress metadata, and a view gets them updated in
// place rather than having the call redrawn every second.
testDom('sleep', 'a running call shows the time left and a draining bar',
        () => {
          let buf, el, fill, label, part, stop, w

          w = scrollableW()
          buf = readableBuf(w)
          part = { callID: 'sl1',
                   state: { status: 'running',
                            input: { seconds: 120, reason: 'gvmd unit suite' },
                            metadata: { totalMs: 120000, remainingMs: 90000 } } }
          label = Ui.sleepLabel(part, 1, 1)
          Ui.appendToolMsg(buf, 'sl1', label)
          equal(Ui.updateSleep(buf, part, label), 1, 'the line is found')
          el = w.querySelector('.code-msg-tool[data-callid="sl1"]')
          equal(el.querySelector('.code-msg-label').textContent, 'Sleep 2m — gvmd unit suite · 1:30 left')
          stop = el.querySelector('.code-msg-sleep-stop')
          equal(stop?.dataset.run, 'stop sleep', 'the icon dispatches the stop command')
          equal(stop?.dataset.callid, 'sl1', 'and names the call it ends')
          equal(stop?.querySelector('img')?.alt, 'Stop sleep', 'it is an icon, not a glyph')
          equal(stop?.querySelector('img')?.getAttribute('src'), 'img/stop-square.svg',
                'and it is the square stop icon')
          equal(el.querySelector('.code-msg-sleep-left').nextElementSibling, stop, 'it follows the time')
          fill = el.querySelector('.code-msg-sleep-fill')
          equal(fill == null, false, 'the bar is drawn')
          equal(parseFloat(fill.style.width), 75, 'the fill is what is left, not what has passed')

          part.state.status = 'completed'
          part.state.metadata.remainingMs = 0
          Ui.updateSleep(buf, part, [ Ui.sleepLabel(part, 0), Ui.toolMarkSpan('completed') ])
          equal(el.querySelector('.code-msg-sleep-bar'), null, 'the bar is dropped when the wait ends')
          equal(el.querySelector('.code-msg-sleep-stop'), null, 'and so is the stop glyph')
          equal(el.querySelector('.code-msg-label').textContent, 'Sleep 2m — gvmd unit suite ✔')
        })

// A stored line states only what the call was, not a countdown that is no
// longer running: reopening a transcript must not show a stale time left.
testDom('sleep', 'a finished call states the wait without a countdown',
        () => {
          let part

          part = { callID: 'sl2',
                   state: { status: 'completed',
                            input: { seconds: 90, reason: 'rerun' },
                            metadata: { totalMs: 90000, elapsedMs: 90000 } } }
          equal(Ui.sleepLabel(part, 0), 'Sleep 1m 30s — rerun')
          // The client's stop control ends the wait early, and says so plainly:
          // the call settled, but it did not wait the time it was asked for.
          part.state.metadata.stopped = true
          equal(Ui.sleepLabel(part, 0), 'Sleep 1m 30s — rerun (stopped by user)')
          // A wait the reader stopped is neither a tick nor a cross.
          part.state.metadata.stopped = false
          part.state.metadata.interrupted = true
          equal(Ui.sleepLabel(part, 0), 'Sleep 1m 30s — rerun (stopped)')
          equal(Ui.toolMarkSpan('stopped'), '', 'a stopped call carries no end mark')
        })

// A tool line's leading word is also its handle: it runs the arrow's own
// command, so the details open from where the eye already is. The phrase a colon
// ends is the word when the label states one, because "Web" on its own names
// half the line and "Tool" names none of it.
testDom('tool line', 'the leading word opens the details, as the arrow does',
        () => {
          let buf, el, label, w

          w = scrollableW()
          buf = readableBuf(w)
          label = 'shell: $ cd /home/matt/fresh/main/gvmd && ls -la build'
          Ui.appendToolMsg(buf, 'sh1', label, 'total 0')
          el = w.querySelector('.code-msg-tool[data-callid="sh1"]')
          equal(el.querySelector('.code-msg-word')?.textContent, 'shell:',
                'the word is the phrase its colon ends, not just "shell"')
          equal(el.querySelector('.code-msg-word')?.dataset.run, 'toggle details',
                'and it runs the arrow\'s command')
          equal(el.querySelector('.code-msg-arrow')?.dataset.run, 'toggle details',
                'the arrow still runs it too')
          equal(el.querySelector('.code-msg-label').textContent, label,
                'while the line still reads as a whole')
          equal(buf.vars('code').callLabels.sh1, label,
                'and the label a permission prompt replays stays plain text')
        })

testDom('tool line', 'a two-word phrase ending in a colon is one word',
        () => {
          let buf, el, w

          w = scrollableW()
          buf = readableBuf(w)
          Ui.appendToolMsg(buf, 'ws1', 'Web search: gvmd 22.04', 'a result')
          Ui.appendToolMsg(buf, 'tc1', 'Tool call: read (pending)', 'output')
          el = w.querySelector('.code-msg-tool[data-callid="ws1"] .code-msg-word')
          equal(el?.textContent, 'Web search:', 'both words, not "Web"')
          el = w.querySelector('.code-msg-tool[data-callid="tc1"] .code-msg-word')
          equal(el?.textContent, 'Tool call:', 'and the fallback line names the call it opens')
        })

// The arrow is drawn only when the line has something under it, and the word is
// the same offer: a line with no details must not look clickable.
testDom('tool line', 'a line with nothing under it has no handle',
        () => {
          let buf, el, w

          w = scrollableW()
          buf = readableBuf(w)
          Ui.appendToolMsg(buf, 'sh2', 'shell: $ ls')
          el = w.querySelector('.code-msg-tool[data-callid="sh2"]')
          equal(el.querySelector('.code-msg-word'), null, 'no word link')
          equal(el.querySelector('.code-msg-arrow')?.dataset.run, undefined, 'and no toggle arrow')
          equal(el.querySelector('.code-msg-rail'), null, 'and no strip to put it away with')
        })

// A long output is put away from its own bar: the strip down the left of the
// block runs the toggle, so the reader does not have to scroll back to the top.
testDom('tool line', 'the strip down a details block closes it',
        () => {
          let buf, el, rail, w

          w = scrollableW()
          buf = readableBuf(w)
          Ui.appendToolMsg(buf, 'sh4', 'shell: $ long', 'line one\nline two')
          el = w.querySelector('.code-msg-tool[data-callid="sh4"]')
          rail = el.querySelector('.code-msg-rail')
          equal(rail?.dataset.run, 'toggle details', 'the strip runs the arrow\'s command')
          equal(rail?.parentElement.classList.contains('code-msg-under'), true,
                'and it sits in the details block it puts away')
          equal(rail?.parentElement.parentElement, el, 'which is the line\'s own block')
        })

testDom('tool line', 'a result block has its own strip',
        () => {
          let buf, el, w

          w = scrollableW()
          buf = readableBuf(w)
          Ui.appendToolMsg(buf, 'ex2', 'Execute', 'the code')
          Ui.appendToolResult(buf, 'ex2', 'the output')
          el = w.querySelector('.code-msg-tool[data-callid="ex2"]')
          equal(el.querySelector('.code-msg-result .code-msg-rail')?.dataset.run, 'toggle details',
                'the result is put away from its own strip too')
        })

// A word drawn before the filename must not swallow its link: the path keeps its
// own command, which opens the file.
testDom('tool line', 'the word leaves a link further along the label alone',
        () => {
          let buf, el, pathEl, w

          w = scrollableW()
          buf = readableBuf(w)
          pathEl = globalThis.document.createElement('span')
          pathEl.dataset.run = 'open link'
          pathEl.textContent = 'js/x.mjs'
          Ui.appendToolMsg(buf, 'ed1', [ 'Edit file ', pathEl ], 'diff')
          el = w.querySelector('.code-msg-tool[data-callid="ed1"]')
          equal(el.querySelector('.code-msg-word')?.textContent, 'Edit', 'the word is the tool')
          equal(el.querySelector('[data-run="open link"]')?.textContent, 'js/x.mjs',
                'the filename still dispatches its own command')
        })

// Execute's nested call count streams, so its line is redrawn; the handle has to
// survive that, or the word works until the first update and then stops.
testDom('tool line', 'a redrawn label keeps the handle',
        () => {
          let buf, el, w

          w = scrollableW()
          buf = readableBuf(w)
          Ui.appendToolMsg(buf, 'ex1', 'Execute', 'one call')
          Ui.updateToolLabel(buf, 'ex1', 'Execute (3 calls)')
          el = w.querySelector('.code-msg-tool[data-callid="ex1"]')
          equal(el.querySelector('.code-msg-label').textContent, 'Execute (3 calls)', 'the count grew')
          equal(el.querySelector('.code-msg-word')?.textContent, 'Execute', 'and the word is still the handle')
          equal(el.querySelector('.code-msg-word')?.dataset.run, 'toggle details', 'with the arrow\'s command')
        })

// A lane's line already has a link on its first node: the word opens the lane's
// tab. Wrapping the text after it would hand the toggle a word that is not the
// line's name, so that shape is left untouched.
testDom('tool line', 'a lane\'s word keeps opening its tab',
        () => {
          let buf, el, lane, w

          w = scrollableW()
          buf = readableBuf(w)
          lane = { sessionID: 'c1', desc: 'the task', agent: 'build', status: 'running' }
          Ui.appendToolMsg(buf, 'c1', Ui.subagentLaneLabel(lane, buf), 'output')
          Ui.updateToolLabel(buf, 'c1', Ui.subagentLaneLabel(lane, buf))
          el = w.querySelector('.code-msg-tool[data-callid="c1"]')
          equal(el.querySelector('.code-msg-word'), null, 'the title is not turned into a handle')
          equal(el.querySelector('.code-msg-tab-link')?.dataset.run, 'code lane tab',
                'the lane word still opens its tab')
        })

// The glyph and the RPC are one contract: the command names the call, and the
// request goes to the buffer's own location, where the sleep plugin registered.
test('sleep', 'stopping a wait asks the plugin for that call',
     async () => {
       let buf, calls, fake, out

       buf = makeBuf()
       buf.dir = '/tmp/repo/'
       fake = Fake.make({ responses: { 'rpc.call': { output: { stopped: true } } } })
       buf.vars('code').client = fake
       out = await Comm.stopSleep(buf, 'sl1')
       calls = fake._calls
       equal(out.stopped, true, 'the plugin reports the call it ended')
       equal(calls.length, 1, 'one RPC, not a session interrupt')
       equal(calls[ 0 ].name, 'rpc.call')
       equal(calls[ 0 ].input.rpcID, 'sleep', 'the sleep plugin')
       equal(calls[ 0 ].input.method, 'stop', 'its stop method')
       equal(calls[ 0 ].input.input.callID, 'sl1', 'for the clicked call')
       equal(calls[ 0 ].input.location.directory, '/tmp/repo', 'at the buffer\'s location')
     })

// A skill the model loads is a transcript event, not state: the reference
// client inserts a skill item naming it, because that is how the reader knows
// why the turn suddenly behaves differently. v2 names it
// `session.skill.activated`, and translate() had no case for it, so it fell
// through the `default` and the transcript said nothing -- while the ignore
// table said nothing either, so the conformance measure counted it as an
// unhandled drop rather than a decision. It is a drop with a reason or a
// translation; this pins the translation.
test('translate', 'a loaded skill is named in the transcript',
     () => {
       let leg

       leg = Ev.translate(makeBuf(),
                          Fake.event('session.skill.activated',
                                     { sessionID: 's1', id: 'sk_1', name: 'pdf', text: 'loaded the pdf skill' }))
       equal(leg.length, 1, 'the event translates to one legacy event')
       equal(leg[ 0 ].type, 'session.skill', 'a skill line, not a drop')
       equal(leg[ 0 ].properties.sessionID, 's1')
       equal(leg[ 0 ].properties.name, 'pdf', 'it names the skill')
       equal(leg[ 0 ].properties.text, 'loaded the pdf skill', 'and carries its text')
       equal(Ev.ignoredReason('session.skill.activated'), undefined,
             'a translated type is not also a named drop')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
