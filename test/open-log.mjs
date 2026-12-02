import { deepEqual, equal } from 'node:assert/strict'

import * as Mess from '../js/mess.mjs'
import * as Open from '../js/open.mjs'
import { setupPanes, wait } from './pane-helpers.mjs'

// The message log is what the user reads when something goes wrong, so opening
// a link must add nothing to it. `d()` is not silent: it pushes a 'debug'
// message that js/about.mjs draws like any other. js/open.mjs's link() wrote
// `d({ real })` and `d({ ext })` on every file link, and the external branch
// added `d('open externally: <path>')` and `d('opened OK')`, so a plain click
// on a link in the dir pane, the browse page or a help buffer put the resolved
// `file://` path and its extension in the log before anything was wrong.
//
// The external open already reports a failure through Mess.yell, so the lines
// were instrument debris. Same shape as the style, lsp, view, ed, dir, shell,
// prompt, buf and wode logs (ch151-ch192).

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// The OPEN debug messages added since `before`, as text.
function openDebris
(before) {
  return Mess.messages()
    .slice(before)
    .filter(m => m.type == 'debug' && String(m.file).endsWith('js/open.mjs'))
    .map(m => m.text)
}

tests = {}

test('log', 'opening a file link writes no OPEN debug line',
     () => {
       let before

       setupPanes()
       Open.init()
       before = Mess.messages().length
       Open.link('file:///tmp/open-log.js', 0)
       deepEqual(openDebris(before), [])
     })

// The external branch is a different path: it hands the link to the desktop
// through Tron.cmd('shell.open') and used to mark both ends of that call. The
// fake tron answers the call, so this is the success path -- the one that had
// no reason to speak.
test('log', 'opening an external link writes no OPEN debug line',
     async () => {
       let before

       setupPanes()
       Open.init()
       before = Mess.messages().length
       Open.link('mailto:someone@example.com', 0)
       await wait(50)
       deepEqual(openDebris(before), [])
     })

// The removed lines sat either side of the call whose error is worth reading,
// so that error must still reach the log: a rejected shell.open is a yell that
// names it.
test('log', 'an external open that fails is still reported',
     async () => {
       let before, saved, yells

       setupPanes()
       Open.init()
       saved = globalThis.tron.cmd
       globalThis.tron.cmd = (name, args) => (name == 'shell.open')
         ? Promise.reject(new Error('no browser'))
         : saved(name, args)
       before = Mess.messages().length
       Open.link('mailto:someone@example.com', 0)
       await wait(50)
       globalThis.tron.cmd = saved
       yells = Mess.messages()
         .slice(before)
         .filter(m => m.type == 'yell')
         .map(m => m.text)
       equal(yells.length, 1, 'the failure is reported once')
       equal(yells[ 0 ].includes('shell.open'), true, yells[ 0 ])
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
