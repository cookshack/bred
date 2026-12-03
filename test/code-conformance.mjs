import { equal } from 'node:assert/strict'
import Fs from 'node:fs'

import * as Conf from '../bin/oc-conformance.mjs'
import * as Ev from '../ext/code/event.mjs'

let tests, fixture, live, toolInput

tests = {}
fixture = Conf.readEvents(Fs.readFileSync(new URL('./fixtures/oc-events/minimal.jsonl',
                                                  import.meta.url),
                                          'utf8'))
live = Conf.readEvents(Fs.readFileSync(new URL('./fixtures/oc-events/live.jsonl',
                                               import.meta.url),
                                       'utf8'))
toolInput = Conf.readEvents(Fs.readFileSync(new URL('./fixtures/oc-events/tool-input.jsonl',
                                                    import.meta.url),
                                            'utf8'))

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// The real translate() over one buffer's state, so text.delta finds the part
// id text.started set and the tool events keep their name.
function translator
() {
  let buf, state

  state = {}
  buf = { vars: () => state }
  return ev => Ev.translate(buf, ev)
}

function boom
() {
  throw new Error('boom')
}

// The event types the vendored client can send, out of its generated types: a
// declaration whose body has `id: EventID` is an event. Read here rather than
// through bin/check-oc-events.mjs so the assertion fails on the undecided types
// at a base that has no such module -- a proof that dies on a missing import
// says nothing about the defect.
function sessionTypes
() {
  let text, types

  text = Fs.readFileSync(new URL('../ext/code/lib/opencode/promise/generated/types.d.ts',
                                 import.meta.url),
                         'utf8')
  types = []
  text.split('\nexport type ').forEach(chunk => {
                                         let m

                                         if (chunk.includes('id: EventID') == 0)
                                           return
                                         m = chunk.match(/type: "([a-z0-9.\-]+)";/)
                                         if (m && m[ 1 ].startsWith('session.'))
                                           types.push(m[ 1 ])
                                       })
  return types
}

// What event.mjs translates, read from its switch. The ignored table is asked
// through the real `Ev.ignoredReason`, so a reason is a decision rather than a
// name this test keeps a second copy of.
function undecidedTypes
() {
  let names, out

  names = new Set()
  Fs.readFileSync(new URL('../ext/code/event.mjs', import.meta.url), 'utf8')
    .replace(/\/\/.*$/gm, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .match(/case '([a-z0-9.\-]+)':/g)
    .forEach(c => names.add(c.slice(6, -2)))
  out = []
  sessionTypes().forEach(type => {
                           if (names.has(type) == 0 && Ev.ignoredReason(type) == undefined)
                             out.push(type)
                         })
  return out
}

test('measure', 'the minimal fixture translates every input',
     () => {
       let record

       record = Conf.classify(fixture, translator())
       equal(record.total, 11)
       equal(record.translated, 11)
       equal(record.dropped, 0)
       equal(record.malformed, 0)
       equal(record.types[ 'session.execution.started' ].translated, 1)
       equal(record.types[ 'session.step.started' ].translated, 1)
       equal(record.types[ 'session.text.started' ].translated, 1)
       equal(record.types[ 'session.text.delta' ].translated, 1)
       equal(record.types[ 'session.tool.called' ].translated, 1)
       equal(record.types[ 'session.tool.success' ].translated, 1)
       equal(record.types[ 'session.idle' ].translated, 1)
       equal(record.types[ 'session.text.ended' ].translated, 1)
       equal(record.types[ 'session.reasoning.ended' ].translated, 1)
       equal(record.types[ 'session.retry.scheduled' ].translated, 1)
     })

test('measure', 'the fixture covers every event the measure must see',
     () => {
       let wanted

       wanted = [ 'session.execution.started',
                  'session.step.started',
                  'session.text.started',
                  'session.text.delta',
                  'session.text.ended',
                  'session.reasoning.ended',
                  'session.tool.called',
                  'session.tool.success',
                  'session.idle',
                  'session.retry.scheduled' ]
       wanted.forEach(name => equal(fixture.some(ev => ev.type == name), true, name))
     })

test('measure', 'the tool input fixture has a streaming delta the measure must see',
     () => {
       let record

       record = Conf.classify(toolInput, translator())
       equal(record.total, 4)
       equal(record.translated, 4)
       equal(record.dropped, 0)
       equal(record.malformed, 0)
       equal(record.types[ 'session.tool.input.started' ].translated, 1)
       equal(record.types[ 'session.tool.input.delta' ].translated, 2,
             'a streaming delta is not dropped by translate')
       equal(record.types[ 'session.tool.input.ended' ].translated, 1)
     })

test('measure', 'a sanitized live recording classifies from the recorder shape',
     () => {
       let record

       record = Conf.classify(live, translator())
       equal(record.total, 9)
       equal(record.translated, 8)
       equal(record.ignored, 1)
       equal(record.dropped, 0)
       equal(record.malformed, 0)
       equal(record.types[ 'session.step.streamed' ].ignored, 1)
     })

// A drop is what files a code-area row, so the report has to tell a named
// decision from a type nobody handled: `session.step.streamed` and
// `session.reasoning.started` both translate to nothing on purpose, and an
// unknown type translates to nothing by omission. Counting the first two as
// dropped is the defect the ignore table exists to prevent.
test('measure', 'a decided drop is counted apart from an unhandled one',
     () => {
       let events, record

       events = [ { type: 'session.step.streamed', data: { sessionID: 's1' } },
                  { type: 'session.reasoning.started', data: { sessionID: 's1' } },
                  { type: 'session.nobody.handles.this', data: { sessionID: 's1' } } ]
       record = Conf.classify(events, translator())
       equal(record.total, 3)
       equal(record.translated, 0)
       equal(record.ignored, 2, 'the two named decisions are not drops')
       equal(record.dropped, 1, 'the unknown type is still a drop')
       equal(record.types[ 'session.step.streamed' ].ignored, 1)
       equal(record.types[ 'session.reasoning.started' ].ignored, 1)
       equal(record.types[ 'session.nobody.handles.this' ].dropped, 1)
       equal(Conf.format(record).split('\n')[ 0 ],
             'total 3  translated 0  ignored 2  dropped 1  malformed 0')
     })

test('measure', 'a legacy event without properties is malformed',
     () => {
       let record

       record = Conf.classify(fixture, () => [ { type: 'message.part.updated' } ])
       equal(record.malformed, 11)
       equal(record.translated, 0)
     })

test('measure', 'a translator that throws or returns a non-array is malformed',
     () => {
       let bad

       bad = Conf.classify(fixture, () => 'not an array')
       equal(bad.malformed, 11)
       bad = Conf.classify(fixture, boom)
       equal(bad.malformed, 11)
     })

test('measure', 'format prints the totals and a line per input type',
     () => {
       let lines

       lines = Conf.format(Conf.classify(fixture, translator())).split('\n')
       equal(lines[ 0 ], 'total 11  translated 11  ignored 0  dropped 0  malformed 0')
       equal(lines.some(line => line.startsWith('session.tool.success  total 1')), true)
     })

// A session event the client can send and bred neither translates nor names is
// one nobody decided: bin/oc-conformance.mjs counts it as dropped, exactly like
// an unknown type, and the next client upgrade can add one without a single
// test noticing. The rule is one sentence, and it is the comparison the
// event-union hunt had to do by hand and write down in a note.
test('union', 'every session event the client can send is translated or named as ignored',
     () => {
       let types, undone

       types = sessionTypes()
       equal(types.length > 40, true, 'the generated types are readable')
       equal(types.includes('session.text.delta'), true, 'a type the UI translates is in the union')
       undone = undecidedTypes()
       equal(undone.length, 0, 'undecided session events: ' + undone.join(' '))
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
