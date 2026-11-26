import { equal } from 'node:assert/strict'
import * as Cmd from '../js/cmd.mjs'
import * as Ed from '../js/ed.mjs'
import * as Em from '../js/Em.mjs'
import * as EmMake from '../js/em.mjs'

// doc/Em.md, lookup algorithm: "4. If no match, try otherwise. 5. If still no
// match, return failure." p143 made a modified key with no Control/Alt submap a
// miss like any other. What that left open (p155) is whose otherwise applies
// after a descent: the innermost map that has one, so a submap can override the
// map containing it and a submap with none still falls outward. js/ed.mjs's
// query-replace submaps rely on this: they set their own fallback, and they must
// also keep the C-o/C-g/A-p keys Em.on bound into them.

let tests, _shared

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

function press
(key, code, ctrl, alt) {
  return { e: { key,
                code,
                ctrlKey: ctrl,
                altKey: alt,
                preventDefault: () => {} },
           mouse: 0 }
}

function lookTo
(em, wes) {
  let found

  em.look(wes,
          to => {
            found = to
          })
  return found
}

globalThis.document = { dispatchEvent: () => {},
                        documentElement: { style: {} } }
globalThis.Element = class Element {}
globalThis.HTMLDocument = class HTMLDocument {}
_shared = globalThis.bred?._shared?.() || {}
_shared.opt = _shared.opt || { values: {}, types: {} }
globalThis.bred = { _shared: () => _shared }

Em.init()
Cmd.init()

tests = {}

test('otherwise', 'covers a control key with no control map',
     () => {
       let em

       em = EmMake.make('HuntFbCtl')
       em.otherwise = 'fallback'
       equal(lookTo(em, [ press('z', 'KeyZ', 1, 0) ]), 'fallback')
     })

test('otherwise', 'covers an alt key with no alt map',
     () => {
       let em

       em = EmMake.make('HuntFbAlt')
       em.otherwise = 'fallback'
       equal(lookTo(em, [ press('z', 'KeyZ', 0, 1) ]), 'fallback')
     })

test('otherwise', 'a control submap without the key still falls back',
     () => {
       let em, sub

       em = EmMake.make('HuntFbSub')
       sub = EmMake.make('HuntFbSubCtl')
       em.on('Control', sub)
       sub.on('a', 'control a')
       em.otherwise = 'fallback'
       equal(lookTo(em, [ press('z', 'KeyZ', 1, 0) ]), 'fallback')
     })

// doc/Em.md step 4: the fallback belongs to the map whose key table missed.
// After a Control/Alt descent that is the submap, so its own `otherwise` wins
// over the outer map's -- and if it has none, the map above it is tried, which
// is what keeps a submap with no fallback (the case above) falling outward.
test('otherwise', 'a control submap supplies its own otherwise',
     () => {
       let em, sub

       em = EmMake.make('HuntFbOwnCtl')
       sub = EmMake.make('HuntFbOwnCtlSub')
       em.on('Control', sub)
       sub.on('a', 'control a')
       em.otherwise = 'outer'
       sub.otherwise = 'inner'
       equal(lookTo(em, [ press('z', 'KeyZ', 1, 0) ]), 'inner')
     })

test('otherwise', 'an alt submap supplies its own otherwise',
     () => {
       let em, sub

       em = EmMake.make('HuntFbOwnAlt')
       sub = EmMake.make('HuntFbOwnAltSub')
       em.on('Alt', sub)
       sub.on('a', 'alt a')
       em.otherwise = 'outer'
       sub.otherwise = 'inner'
       equal(lookTo(em, [ press('z', 'KeyZ', 0, 1) ]), 'inner')
     })

test('otherwise', 'the innermost submap of a ctrl-alt descent wins',
     () => {
       let em, ctl, alt

       em = EmMake.make('HuntFbDeep')
       ctl = EmMake.make('HuntFbDeepCtl')
       alt = EmMake.make('HuntFbDeepAlt')
       em.on('Control', ctl)
       ctl.on('Alt', alt)
       alt.on('a', 'deep a')
       em.otherwise = 'outer'
       ctl.otherwise = 'middle'
       alt.otherwise = 'deep'
       equal(lookTo(em, [ press('z', 'KeyZ', 1, 1) ]), 'deep')
     })

test('otherwise', 'a plain unbound key still falls back',
     () => {
       let em

       em = EmMake.make('HuntFbPlain')
       em.on('f', 'find')
       em.otherwise = 'fallback'
       equal(lookTo(em, [ press('z', 'KeyZ', 0, 0) ]), 'fallback')
     })

// The real query-replace map from js/ed.mjs, not a stand-in: its Control and Alt
// submaps must carry the fallback *and* the modifier keys already bound into
// them. Assigning a fresh submap over them (what the code did before p155)
// dropped C-o, C-g and A-p.
test('otherwise', 'the query-replace submaps keep their keys and their fallback',
     () => {
       let moQr

       moQr = Ed.makeQrEm()
       equal(lookTo(moQr, [ press('o', 'KeyO', 1, 0) ]), 'qr toggle field')
       equal(lookTo(moQr, [ press('g', 'KeyG', 1, 0) ]), 'close qr')
       equal(lookTo(moQr, [ press('p', 'KeyP', 0, 1) ]), 'qr previous history item')
       equal(lookTo(moQr, [ press('z', 'KeyZ', 1, 0) ]), 'close qr and pass through')
       equal(lookTo(moQr, [ press('z', 'KeyZ', 0, 1) ]), 'close qr and pass through')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
