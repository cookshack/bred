import { equal } from 'node:assert/strict'
import * as Buf from '../js/Buf.mjs'
import * as Cmd from '../js/cmd.mjs'
import { fileBuf, setBuf, setupPanes, waitFor } from './pane-helpers.mjs'

// Query replace starts with an empty From buffer and no history, so its
// placeholder is undefined. Submitting the empty To field used to read
// `st.from.length` off that undefined placeholder and throw a TypeError; the
// intended answer is the plain 'Empty' refusal on the line below it.

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

test('qr', 'submitting an empty From with no history reports Empty, not a TypeError',
     async () => {
       let panes, p, a, toBuf, caught

       panes = setupPanes()
       p = panes.pA
       a = fileBuf('a.txt')
       await setBuf(p, a)
       await waitFor(() => a.views.some(v => v.ready && v.ed), 2000)
       p.focus()
       Cmd.run('query replace', p.buf, 1)
       await waitFor(() => Buf.find(b => b.name == 'QR From'), 2000)
       await waitFor(() => {
                       let b

                       b = Buf.find(b2 => b2.name == 'QR From')
                       return b?.views.some(v => v.ready && v.ed)
                     }, 2000)
       toBuf = Buf.find(b => b.name == 'QR To')
       caught = 0
       try {
         Cmd.run('qr submit to', toBuf, 1)
       }
       catch (err) {
         caught = err
       }
       equal(caught?.message, 'Empty',
             'the empty From is refused by Mess.toss, not by a TypeError: ' + caught?.message)
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
