import { equal, throws } from 'node:assert/strict'
import * as Cmd from '../js/cmd.mjs'
import * as Mess from '../js/mess.mjs'
import * as Mode from '../js/mode.mjs'

let tests, _shared

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

globalThis.document = { dispatchEvent: () => {},
                        documentElement: { style: {} } }
globalThis.Element = class Element {}
globalThis.HTMLDocument = class HTMLDocument {}
_shared = globalThis.bred?._shared?.() || {}
_shared.opt = _shared.opt || { values: {}, types: {} }
globalThis.bred = { _shared: () => _shared }

Cmd.init()

tests = {}

test('add', 'lowercases key',
     () => {
       let m

       m = Mode.add('UpperKey', {})
       equal(m.key, 'upperkey')
     })

test('add', 'names from key capitalized',
     () => {
       let m

       m = Mode.add('pretty key', {})
       equal(m.name, 'Pretty key')
     })

test('add', 'minor flag set',
     () => {
       let m

       m = Mode.add('minorkey', { minor: 1 })
       equal(m.minor, 1)
     })

test('add', 'non-minor flag clear',
     () => {
       let m

       m = Mode.add('majorkey', {})
       equal(m.minor, 0)
     })

test('add', 'parentsForEm string to array',
     () => {
       let m

       m = Mode.add('parentkey', { parentsForEm: 'ed' })
       equal(m.parentsForEm.join(','), 'ed')
     })

test('add', 'update returns same mode',
     () => {
       let a, b

       a = Mode.add('updatekey', {})
       b = Mode.add('updatekey', {})
       equal(a, b)
     })

test('get', 'is case insensitive',
     () => {
       let m

       m = Mode.add('casekey', {})
       equal(Mode.get('CASEKEY'), m)
       equal(Mode.get('casekey'), m)
     })

test('get', 'missing key returns undefined',
     () => {
       equal(Mode.get('no-such-mode'), undefined)
     })

test('getOrAdd', 'existing mode returned',
     () => {
       let m, got

       m = Mode.add('getoraddkey', {})
       got = Mode.getOrAdd('getoraddkey')
       equal(got, m)
     })

test('getOrAdd', 'missing mode created',
     () => {
       let m

       m = Mode.getOrAdd('brandnew')
       equal(m.key, 'brandnew')
     })

test('forEach', 'visits all modes',
     () => {
       let count

       Mode.add('eachadd1', {})
       Mode.add('eachadd2', {})
       count = 0
       Mode.forEach(() => {
                      count++
                    })
       equal(count > 0, true)
     })

test('find', 'returns matching mode',
     () => {
       let m, found

       m = Mode.add('findmatch', {})
       found = Mode.find(mm => mm == m)
       equal(found, m)
     })

test('find', 'no match returns undefined',
     () => {
       let found

       found = Mode.find(mm => mm.key == 'never-registered')
       equal(found, undefined)
     })

test('map', 'returns array of results',
     () => {
       let got

       Mode.add('mapkey', {})
       got = Mode.map(mm => mm.key)
       equal(got.includes('mapkey'), true)
     })

test('start', 'calls onStart with buf',
     () => {
       let buf, called, m, spec

       spec = { onStart: buf2 => {
         called = buf2
       } }
       m = Mode.add('startkey', spec)
       buf = { x: 1 }
       m.start(buf)
       equal(called, buf)
     })

test('stop', 'calls onStop with buf',
     () => {
       let buf, called, m, spec

       spec = { onStop: buf2 => {
         called = buf2
       } }
       m = Mode.add('stopkey', spec)
       buf = { x: 1 }
       m.stop(buf)
       equal(called, buf)
     })

test('remove', 'removes from registry',
     () => {
       Mode.add('removekey', {})
       Mode.remove('removekey')
       equal(Mode.get('removekey'), undefined)
     })

test('get', 'no key returns 0',
     () => {
       equal(Mode.get(), 0)
       equal(Mode.get(0), 0)
     })

test('viewCopy', 'short length logs',
     () => {
       Mode.add('mode-vc', { viewCopy: () => {} })
     })

test('viewInit', 'short length logs',
     () => {
       Mode.add('mode-vi', { viewInit: () => {} })
     })

test('viewReopen', 'short length logs',
     () => {
       Mode.add('mode-vr', { viewReopen: () => {} })
     })

// `add` answers the mode whether or not the spec is one it can honour, so the
// log is the only observable a contract check has. Read it rather than call the
// command and pass whatever it does -- the tests above are that shape and would
// still pass if the message were the wrong one.
function logged
(cb) {
  let before

  before = Mess.messages().length
  cb()
  return Mess.messages().slice(before).map(m => m.text)
}

// `add` checks a spec function by its arity -- viewInit takes a whenReady, and
// viewCopy takes one after its line number -- so a fake has to declare it. None
// of these is called here; the last argument is returned so the declaration
// reads as the contract and not as an unused parameter list.
function viewInit3
(view, spec, cb) {
  return cb
}

function viewCopy4
(view, spec, num, cb) {
  return cb
}

// `viewInit` alone is the ordinary shape: 27 of the app's own `Mode.add` specs
// are init-only (Options, Cuts, Dir, Clock, ...), and a mode that does not copy
// its view needs nothing else. The guard asked for both, so every one of those
// modes logged a `🚨 ERR` at start, and 27 false errors are what makes a real
// one invisible.
test('viewInit', 'a mode with only viewInit is not a contract break',
     () => {
       let texts

       texts = logged(() => Mode.add('mode-vi-only', { viewInit: viewInit3 }))
       equal(texts.join('; '), '')
     })

// The shape that does break is the other one: `genericViewReopen` answers a view
// with no element by calling `mode.viewInit`, so a mode that gives `viewCopy`
// and no `viewInit` throws `mode.viewInit is not a function` the first time its
// view is reopened. That is the error the guard is for, and it has to name it.
test('viewCopy', 'viewCopy without viewInit is reported, and named',
     () => {
       let texts

       texts = logged(() => Mode.add('mode-vc-only', { viewCopy: viewCopy4 }))
       equal(texts.some(t => /viewCopy without viewInit/.test(t)), true,
             'the log names the break: ' + texts.join('; '))
     })

test('viewCopy', 'a mode that gives both logs nothing',
     () => {
       let texts

       texts = logged(() => Mode.add('mode-both', { viewInit: viewInit3,
                                                    viewCopy: viewCopy4 }))
       equal(texts.join('; '), '')
     })

test('getParentEms', 'missing em warns',
     () => {
       let child, pm

       pm = Mode.add('mode-pe', {})
       pm.em = 0
       child = Mode.add('mode-pe-c', { parentsForEm: [ 'mode-pe' ] })
       equal(child.getParentEms().length, 0)
     })

test('viewReopen', 'with ele calls whenReady',
     async () => {
       let got, mo, view

       mo = Mode.add('mode-rw', { viewInit: () => {}, viewCopy: () => {} })
       got = 0
       view = { ele: {} }
       mo.viewReopen(view, 5, v => got = v)
       await new Promise(r => setTimeout(r, 10))
       equal(got, view)
     })

// Reopening a view is the ordinary way back into a buffer, so it must add
// nothing to the message log -- that log is what the user reads when something
// goes wrong. `genericViewReopen` had a live `d()` marker on it, so every
// reopen wrote `================== generic viewReopen` as a debug entry.
test('viewReopen', 'writes nothing to the message log',
     () => {
       let mo, texts

       mo = Mode.add('mode-rw-log', { viewInit: () => {}, viewCopy: () => {} })
       texts = logged(() => mo.viewReopen({ ele: {} }, 5, () => {}))
       equal(texts.join('; '), '', 'reopening a view wrote: ' + texts.join('; '))
     })

test('viewReopen', 'without ele calls viewInit',
     () => {
       let calls, mo

       calls = []
       mo = Mode.add('mode-ri', { viewInit: (view, s) => calls.push(s),
                                  viewCopy: () => {} })
       mo.viewReopen({}, 7, () => {})
       equal(calls.length, 1)
       equal(calls[0].lineNum, 7)
     })

test('onSeize', 'set and call',
     () => {
       let got

       Mode.setOnSeize(b => got = b)
       Mode.onSeize({ x: 2 })
       equal(got.x, 2)
     })

// `add('')` stores the mode under the empty key, and `get('')`/`remove('')` both
// test the key for truthiness and report not-found -- so the mode exists, sits in
// the map for `forEach`/`map` to hand out, and can never be reached or removed.
// Refuse the empty key at add() time instead of storing something no other
// function in the module will agree is there.
test('add', 'refuses an empty key rather than storing an unreachable mode',
     () => {
       let before

       before = Mode.map(m => m).length
       throws(() => Mode.add('', {}), /empty/)
       equal(Mode.get(''), 0)
       equal(Mode.map(m => m).length, before, 'nothing was stored')
     })

// A non-string key is the same defect one step out: a number reaches
// `key.toLowerCase()` and throws a TypeError from inside add(), and `undefined`
// is truthy-checked away and stored as a mode keyed `undefined`. Both should be
// refused with a message that says what is wrong with the key.
test('add', 'refuses a non-string key with a message, not a TypeError',
     () => {
       throws(() => Mode.add(7, {}), /key must be a non-empty string/)
       throws(() => Mode.add(undefined, {}), /key must be a non-empty string/)
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
