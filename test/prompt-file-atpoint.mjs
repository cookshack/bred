import { equal } from 'node:assert/strict'

import * as Pane from '../js/Pane.mjs'
import * as Prompt from '../js/prompt.mjs'
import * as View from '../js/view.mjs'
import { fileBuf, setBuf, setupPanes, waitFor } from './pane-helpers.mjs'

// The Open prompt opened at point takes the file URL under the point as its
// placeholder. `U.urlAt` answers a URL whose pathname is still percent-encoded,
// so using `url.pathname` raw suggested a literal `a%20b.txt` instead of
// `a b.txt`: the user who accepted the placeholder opened a file with the
// percent escapes in its name.

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

test('at point', 'the Open prompt decodes a percent-encoded file URL placeholder',
     async () => {
       let p, panes, f

       panes = setupPanes()
       f = fileBuf('a.txt')
       await setBuf(panes.pA, f)
       await waitFor(() => f.text() == 'the file content\n', 3000)
       f.clear()
       f.insert('file:///tmp/a%20b.txt\n')
       View.current(panes.pA).ed.dispatch({ selection: { anchor: 10 } })
       panes.pA.focus()

       {
         let base, data

         base = globalThis.tron
         data = [ { name: 'a.txt', stat: { mode: 0o100644, size: 1, mtimeMs: 1 }, hidden: 0, bak: 0 } ]
         globalThis.tron = { ...base,
                             cmd: async (name, args) => (name == 'dir.get' ? 'dir-get-ch' : base.cmd(name, args)),
                             receive: (ch, cb) => (ch == 'dir-get-ch' ? cb({ err: 0, data }) : base.receive(ch, cb)) }
       }

       Prompt.file({ atPoint: 1,
                     create: () => {},
                     open: () => {} })
       await waitFor(() => Pane.current()?.buf?.name == 'Open', 2000)
       p = Pane.current()
       equal(p.buf.placeholder, '/tmp/a b.txt',
             'the placeholder kept the percent escapes')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
