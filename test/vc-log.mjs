import { equal } from 'node:assert/strict'

import * as Buf from '../js/Buf.mjs'
import * as Cmd from '../js/cmd.mjs'
import * as Ed from '../js/ed.mjs'
import * as Mess from '../js/mess.mjs'
import * as Mode from '../js/mode.mjs'
import * as View from '../js/view.mjs'
import * as Vc from '../js/vc.mjs'
import { setBuf, setupPanes, wait } from './pane-helpers.mjs'

// The message log is what the user reads when something goes wrong, so looking
// at a diff must add nothing to it. `d()` is not silent: it pushes a 'debug'
// message that js/about.mjs draws like any other, and js/vc.mjs imported it
// live from mess.mjs without the local stub every other module in this campaign
// got. `nextH` logged each line it stepped over, so pressing n on a hunk wrote
// the diff the user is reading back into Messages -- and `applyH` wrote the
// whole parsed patch. The calls are kept for hand debugging; only the live
// import is the debris.
//
// The pin builds the buffer the way `compare buffers` does: a patch view with
// the `equal` minor mode, which is where next hunk lives. It asserts the jump
// landed on the next hunk header first, so a broken command cannot pass by
// writing nothing.

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

// The debug messages js/vc.mjs added since `before`, as text, so a failure
// names the line rather than only its count.
function vcDebris
(before) {
  return Mess.messages()
    .slice(before)
    .filter(m => m.type == 'debug' && String(m.file).endsWith('js/vc.mjs'))
    .map(m => m.text)
}

function pointLine
(v) {
  return v.ed.state.doc.lineAt(v.ed.state.selection.main.head).text
}

async function diffBuffer
() {
  let b, panes, v, diff

  if (Mode.get('equal') == undefined)
    Vc.init()
  panes = setupPanes()
  b = Buf.add('vc-log diff', 'ed', Ed.divW('/tmp', 'diff'), '/tmp')
  await setBuf(panes.pB, b)
  v = View.current(panes.pB)
  diff = [ '--- a/file',
           '+++ b/file',
           '@@ -1,3 +1,3 @@',
           ' one',
           ' two',
           '-three',
           '+THREE',
           '@@ -10,3 +10,3 @@',
           ' ten',
           ' eleven',
           '-twelve',
           '+TWELVE' ].join('\n') + '\n'
  v.ed.dispatch({ changes: { from: 0, to: v.ed.state.doc.length, insert: diff },
                  selection: { anchor: 0 } })
  b.addMode('equal')
  await wait(20)
  return { b, v }
}

test('log', 'jumping to the next hunk writes no VC debug lines',
     async () => {
       let before, debris, b, v

       ({ b, v } = await diffBuffer())
       Cmd.run('next hunk', b)
       equal(pointLine(v).startsWith('@@'), true,
             'the first jump did not reach a hunk header: ' + pointLine(v))

       before = Mess.messages().length
       Cmd.run('next hunk', b)
       debris = vcDebris(before)

       equal(pointLine(v), '@@ -10,3 +10,3 @@', 'the second jump did not reach the next hunk')
       equal(debris.length, 0, 'next hunk wrote: ' + debris.join(' | '))
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
