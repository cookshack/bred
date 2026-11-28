import { equal } from 'node:assert/strict'

import * as Child from '../bin/loop-subagent.mjs'
import * as Fake from './fake-oc.mjs'

// `bin/loop-child.mjs` is what an agent is told to run, and it used to create the
// child in the shell's cwd. Launched from /tmp, that made the child a /tmp
// project: it searched /tmp for the repo, for the file it had been asked about,
// for everything. The child must land in the parent chat's project instead.

let tests

tests = {}

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// A client that answers the three calls a spawn makes and then ends the child's
// turn, so the test finishes on its own events rather than on the timeout.
function fakeClient
() {
  let fake

  fake = Fake.make({ responses: { 'session.get': { id: 'ses-parent',
                                                   model: { id: 'test-model', providerID: 'goat' },
                                                   location: { directory: '/home/matt/src/bred' } },
                                  'session.create': { id: 'ses-child' },
                                  'session.prompt': input => {
                                                       fake.push(Fake.event('session.text.delta',
                                                                            { sessionID: input.sessionID, delta: 'ten animals' }))
                                                       fake.push(Fake.event('session.execution.succeeded',
                                                                            { sessionID: input.sessionID }))
                                                       return {}
                                                     } } })
  return fake
}

test('loop-subagent', 'a child is created in the parent\'s project, not the shell\'s cwd',
     async () => {
       let call, fake
       let cwd

       fake = fakeClient()
       cwd = process.cwd()
       process.chdir('/tmp')
       try {
         await Child.spawn({ client: fake,
                             parent: 'ses-parent',
                             prompt: 'list the animals',
                             timeoutMs: 2000,
                             onText: () => {} })
       }
       finally {
         process.chdir(cwd)
       }

       call = fake._calls.find(c => c.name == 'session.create')
       equal(Boolean(call), true, 'the child was created')
       equal(call.input.location.directory, '/home/matt/src/bred',
             'the child landed in the parent\'s project')
       equal(call.input.parentID, 'ses-parent', 'and it is a child of this chat')
     })

test('loop-subagent', 'an explicit --dir still wins over the parent\'s project',
     async () => {
       let call, fake

       fake = fakeClient()
       await Child.spawn({ client: fake,
                           parent: 'ses-parent',
                           prompt: 'work there',
                           dir: '/home/matt/sessions',
                           timeoutMs: 2000,
                           onText: () => {} })

       call = fake._calls.find(c => c.name == 'session.create')
       equal(call.input.location.directory, '/home/matt/sessions',
             '--dir is not overridden by the parent')
     })

// A timeout used to abort only the event subscription, leaving the turn running:
// the agent kept editing its lane while its lease expired, so the next worker was
// handed the same worktree and two agents wrote one tree.
test('loop-subagent', 'a timeout stops the child instead of leaving it running',
     async () => {
       let fake, interrupts, res

       fake = Fake.make({ responses: { 'session.get': { id: 'ses-parent',
                                                        model: { id: 'test-model', providerID: 'goat' },
                                                        location: { directory: '/home/matt/src/bred' } },
                                       'session.create': { id: 'ses-child' },
                                       'session.prompt': {},
                                       'session.interrupt': {} } })
       res = await Child.spawn({ client: fake,
                                 parent: 'ses-parent',
                                 prompt: 'work forever',
                                 dir: '/home/matt/src/bred',
                                 timeoutMs: 60,
                                 onText: () => {} })
       interrupts = fake._calls.filter(c => c.name == 'session.interrupt')

       equal(res.ended, 'timeout', 'it reports the timeout')
       equal(interrupts.length, 1, 'and asks the server to stop the turn')
       equal(interrupts[ 0 ].input.sessionID, 'ses-child', 'naming the child it watched')
     })

test('loop-subagent', 'a child with no parent is refused rather than created',
     async () => {
       let fake, res

       fake = Fake.make({ responses: {} })
       res = await Child.spawn({ client: fake, parent: 0, prompt: 'hi' })
       equal(res.sessionID, 0, 'no session')
       equal(res.ended, 'no parent', 'and it says why')
       equal(fake._calls.length, 0, 'nothing was sent to the server')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
