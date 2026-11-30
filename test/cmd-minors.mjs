import { equal } from 'node:assert/strict'
import * as Cmd from '../js/cmd.mjs'
import * as Em from '../js/Em.mjs'
import * as Mode from '../js/mode.mjs'

// Doc/Em.md: the active map stack is
//   [ targetEm?, minor1.em, ..., mode.em, parents..., root ]
// and Em.mainGetActive builds it with the last added minor first. Cmd.getAll
// agrees: it prepends each minor in turn, so the last added minor's commands come
// out first. Cmd.get walks `buf.minors` from 0 upward and takes the first hit, so
// when two minors define the same command name it returns the OLDER minor's, while
// the key that ran the command (and the entry Cmd.getAll lists first) belongs to
// the newer one. So the key shown for a command and the command it runs disagree.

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

Em.init()
Cmd.init()

tests = {}

test('Cmd.get', 'picks the same minor mode command that Cmd.getAll lists first',
     () => {
       let buf, m1, m2, first

       m1 = Mode.add('hunt-minor-a', { minor: 1 })
       m2 = Mode.add('hunt-minor-b', { minor: 1 })
       Cmd.add('hunt shared cmd', () => 'a', m1)
       Cmd.add('hunt shared cmd', () => 'b', m2)
       Em.on('C-c b', 'hunt shared cmd', m2)
       buf = { mode: Mode.add('hunt-major-c', {}), minors: [ m1, m2 ] }

       first = Cmd.getAll(buf).find(c => c.name == 'Hunt Shared Cmd')
       equal(Em.mainGetActive(buf)[0] == m2.em, true, 'the last added minor is first on the stack')
       equal(first.cb(), 'b', 'so its command is the one listed first')
       equal(Cmd.get('hunt shared cmd', buf).cb(), 'b', 'and the one Cmd.get must return')
     })

// Doc/Em.md: a mode inherits its bindings through `parentsForEm`, and
// `Mode.getParentEms` builds that list last-listed-first. Cmd.get walks the
// parents; Cmd.getMo -- the lookup `Cmd.runMo` uses -- did not: its parent walk
// was commented out, so a command bound only on a parent mode was found by
// `Cmd.get` (and listed by `getAll`) and missed by `runMo`. The commented block
// could not have worked as written either: it read `mo.parentsForEm` while the
// local is `mode`.
test('Cmd.getMo', 'finds a command bound only in a parent mode',
     () => {
       let parent

       parent = Mode.add('hunt-gmo-parent', {})
       Cmd.add('hunt gmo parent cmd', () => 'parent', parent)
       Mode.add('hunt-gmo-child', { parentsForEm: 'hunt-gmo-parent' })

       equal(Cmd.getMo('hunt gmo parent cmd', 'hunt-gmo-child')?.name, 'Hunt Gmo Parent Cmd',
             'a parent mode command is reachable through the child')
     })

// And the order is the same one `Cmd.get`/`Cmd.getAll` use, so the command a key
// runs and the command `runMo` looks up cannot disagree: the last listed parent
// is searched first.
test('Cmd.getMo', 'searches the last listed parent first, like Cmd.get',
     () => {
       let buf, child, pa, pb

       pa = Mode.add('hunt-gmo-two-a', {})
       pb = Mode.add('hunt-gmo-two-b', {})
       Cmd.add('hunt gmo two cmd', () => 'a', pa)
       Cmd.add('hunt gmo two cmd', () => 'b', pb)
       child = Mode.add('hunt-gmo-two-child',
                        { parentsForEm: [ 'hunt-gmo-two-a', 'hunt-gmo-two-b' ] })
       buf = { mode: child, minors: [] }

       equal(Cmd.getMo('hunt gmo two cmd', 'hunt-gmo-two-child').cb(), 'b',
             'the same command Cmd.get returns')
       equal(Cmd.get('hunt gmo two cmd', buf).cb(), 'b', 'which is what Cmd.get returns')
     })

// The title's claim, at the level it is observable: runMo runs the parent's
// command.
test('Cmd.runMo', 'runs a command inherited from a parent mode',
     () => {
       let got, parent

       parent = Mode.add('hunt-gmo-run-parent', {})
       Cmd.add('hunt gmo run cmd', arg => got = arg, parent)
       Mode.add('hunt-gmo-run-child', { parentsForEm: 'hunt-gmo-run-parent' })

       Cmd.runMo('hunt gmo run cmd', 'hunt-gmo-run-child', 'ran')
       equal(got, 'ran', 'runMo runs the parent mode command')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
