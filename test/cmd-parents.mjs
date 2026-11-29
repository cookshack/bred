import { equal } from 'node:assert/strict'
import * as Cmd from '../js/cmd.mjs'
import * as Em from '../js/Em.mjs'
import * as Mode from '../js/mode.mjs'

// Doc/Em.md: a mode's bindings are inherited through `parentsForEm`, and the
// active map stack puts the parents after the mode's own em. `Mode.getParentEms`
// builds that list with `unshift`, so the LAST listed parent is the first one
// searched -- the same "last wins" order the minors already follow (p142). Cmd.get
// walked `parentsForEm` from 0 upward, so when two parents define one command name
// it returned the FIRST listed parent's, while Em.mainGetActive and Cmd.getAll
// both searched the last listed parent's first. So the command a key resolves to
// and the entry the execute prompt lists first disagreed, exactly the split p142
// fixed one level down between the minors.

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

test('Cmd.get', 'picks the same parent command that the em stack searches first',
     () => {
       let buf, child, first, pa, pb

       pa = Mode.add('hunt-parent-a', {})
       pb = Mode.add('hunt-parent-b', {})
       Cmd.add('hunt shared parent cmd', () => 'a', pa)
       Cmd.add('hunt shared parent cmd', () => 'b', pb)
       // Last listed is what Mode.getParentEms and Em.mainGetActive search first.
       child = Mode.add('hunt-parent-child', { parentsForEm: [ 'hunt-parent-a', 'hunt-parent-b' ] })
       buf = { mode: child, minors: [] }

       equal(child.getParentEms()[ 0 ] == pb.em, true, 'the last listed parent is first in Em\'s order')
       first = Cmd.getAll(buf).find(c => c.name == 'Hunt Shared Parent Cmd')
       equal(first.cb(), 'b', 'so its command is the one Cmd.getAll lists first')
       equal(Cmd.get('hunt shared parent cmd', buf).cb(),
             'b',
             'and the one Cmd.get must return')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
