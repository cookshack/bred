import { equal } from 'node:assert/strict'

import * as Open from '../js/open.mjs'
import { setupPanes } from './pane-helpers.mjs'

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

// A dir entry's data-path is the literal path, not a URL: a file actually named
// `/tmp/a%20b` carries that name. Prepending `file://` and letting Loc decode
// the URL turned the literal `%20` into a space, so the click stat'ed and
// opened `/tmp/a b` -- a different file that does not exist.
test('link', 'a literal path with a percent escape keeps its percent',
     async () => {
       let calls, saved

       setupPanes()
       Open.init()
       saved = globalThis.tron.cmd
       calls = []
       globalThis.tron.cmd = (name, args) => {
                               calls.push([ name, args ])
                               return new Promise(() => {})
                             }
       try {
         Open.link('/tmp/a%20b', 0)
         await new Promise(r => setTimeout(r, 20))
       }
       finally {
         globalThis.tron.cmd = saved
       }
       equal(calls[0]?.[0], 'file.stat')
       equal(calls[0]?.[1], '/tmp/a%20b')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
