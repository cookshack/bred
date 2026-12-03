import { equal } from 'node:assert/strict'

import * as Buf from '../js/Buf.mjs'
import * as Cmd from '../js/cmd.mjs'
import * as Mode from '../js/mode.mjs'
import * as Pane from '../js/Pane.mjs'
import * as Vc from '../js/vc.mjs'
import { setupPanes, waitFor } from './pane-helpers.mjs'

// `vc annotate` (C-x v g) keeps its buffer in a module-level `buf` so a second
// run on the same file reuses it, the way `vc log` and `vc log one-line` already
// do (`bufListed`, in this same module). The command declared its own
// `let ... buf ...`, so the reference the reuse check read was a fresh undefined
// on every call: `if (buf)` could never be true, and each run added another
// `Annotate: <path>` buffer while the one before it stayed in the list.
//
// The rule this pins: running the command twice on one file leaves one annotate
// buffer, not a new one each time. It goes back to the file between runs, which
// is what pressing C-x v g twice from the file does -- the first run replaces
// the pane with the annotation, so the second press needs the file on screen
// again.

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

function annotateBufs
() {
  return Buf.shared().buffers.filter(b => b.name.startsWith('Annotate: '))
}

async function annotate
(from) {
  let p

  p = Pane.current()
  await new Promise(res => p.setBuf(from, {}, res))
  Cmd.run('vc annotate')
  await waitFor(() => p.buf?.mode?.key == 'vc annotate')
  return p
}

test('annotate', 'running it twice on one file reuses the annotate buffer',
     async () => {
       let file, first, p

       if (Mode.get('vc annotate') == undefined)
         Vc.init()
       setupPanes()
       // a buffer with a path: what C-x v g annotates
       file = Buf.add('x.txt', 'div', 0, '/tmp')
       file.file = 'x.txt'

       p = await annotate(file)
       first = p.buf
       equal(annotateBufs().length, 1, 'the first run makes one annotate buffer')

       p = await annotate(file)
       equal(p.buf == first ? 1 : 0, 1, 'the second run keeps the same annotate buffer')
       equal(annotateBufs().length, 1, 'the second run adds no buffer')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
