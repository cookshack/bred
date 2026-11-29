import { equal } from 'node:assert/strict'
import * as Cmd from '../js/cmd.mjs'
import * as Em from '../js/Em.mjs'
import * as Mode from '../js/mode.mjs'

// doc/Em.md: the active map stack is
//   [ targetEm?, minor1.em, ..., mode.em, parents..., root ]
// and `Mode.getParentEms` builds the parent list with `unshift`, so the LAST
// listed parent is searched FIRST. `Em.seq` is the reverse lookup, "the key
// sequence for a command", so it has to walk the parents in the same order: the
// key it reports must be the one `Em.look` runs.
//
// `seqMode` walked `parentsForEm` from 0 upward, so for a child with two parents
// that both bind a key it reported the FIRST listed parent's key -- the parent
// the stack searches last. ch38 fixed exactly this for Cmd.get's forward lookup;
// this is the reverse lookup, one level up.

let tests, _shared

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

function key
(seq) {
  return { key: seq.replace(/^(C-|A-)+/, ''),
           code: seq == 'Escape' ? 'Escape' : 'Key' + seq.slice(-1).toUpperCase(),
           ctrlKey: seq.startsWith('C-') ? 1 : 0,
           altKey: seq.startsWith('A-') ? 1 : 0,
           preventDefault: () => {} }
}

// The command Em.look runs for the first key of a sequence, in `press.buf`.
function press
(sequence) {
  let hit

  Em.look([ { e: key(sequence.split(' ')[ 0 ]), mouse: 0 } ],
          undefined,
          press.buf,
          (_map, to) => {
            hit = to
          })
  return hit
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

// The shape of the real `qr from` / `qr to`: `parentsForEm: [ 'qr', 'ed' ]`,
// where both parents define `close buffer`. Bind them to different keys so the
// wrong answer is visible rather than merely equivalent.
test('Em.seq', 'reports the key of the parent the em stack searches first',
     () => {
       let child, first, last

       first = Mode.add('hunt-seq-parent-first', {})
       last = Mode.add('hunt-seq-parent-last', {})
       Cmd.add('hunt seq close buffer', () => 0, first)
       Cmd.add('hunt seq close buffer', () => 0, last)
       Em.on('C-g', 'hunt seq close buffer', first)
       Em.on('Escape', 'hunt seq close buffer', last)

       // Last listed is what Mode.getParentEms puts first, so Escape is the
       // binding Em.look finds and the one Em.seq must report.
       child = Mode.add('hunt-seq-child', { parentsForEm: [ 'hunt-seq-parent-first',
                                                           'hunt-seq-parent-last' ] })
       press.buf = { mode: child, minors: [] }

       equal(child.getParentEms()[ 0 ].name, last.name, 'the last listed parent is first in Em\'s order')
       equal(press('Escape'), 'hunt seq close buffer', 'Escape is the binding that runs the command')
       equal(press('C-g'), 'hunt seq close buffer', 'C-g is bound too, but on the shadowed parent')
       equal(Em.seq('hunt seq close buffer', press.buf),
             'Escape',
             'so the key Em.seq reports is Escape, the one Em.look runs')
     })

// The same rule one parent deep: a mode's own binding shadows its parent's, so
// the answer is the mode's own key, not the parent's.
test('Em.seq', 'still prefers the mode\'s own binding over a parent\'s',
     () => {
       let child, parent

       parent = Mode.add('hunt-seq-parent-own', {})
       child = Mode.add('hunt-seq-child-own', { parentsForEm: 'hunt-seq-parent-own' })
       Em.on('C-g', 'hunt seq own cmd', parent)
       Em.on('Escape', 'hunt seq own cmd', child)
       press.buf = { mode: child, minors: [] }

       equal(Em.seq('hunt seq own cmd', press.buf), 'Escape', 'the mode\'s own key wins')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
