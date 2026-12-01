import { deepEqual, equal } from 'node:assert/strict'
import * as Welcome from '../js/welcome.mjs'

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// `Cmd.get`, for the names in a fake history: a name a buffer cannot run has no
// command, and the welcome page skips it.
function command
(missing) {
  return name => {
           if (name == missing)
             return 0
           return { name }
         }
}

tests = {}

// Cmd.hist is a Hist, and Hist.add unshifts: items[0] is the command used most
// recently. The welcome page's list has to read that array from the front; the
// loop it had walked `at(-i)`, which starts at the far end and makes the page's
// "Recent commands" the ten OLDEST ones.
test('recentCommands', 'the newest command is first',
     () => {
       let hist

       hist = [ 'Open Listings', 'Bury', 'Open File' ]
       deepEqual(Welcome.recentCommands(hist, command()),
                 [ 'Open Listings', 'Bury', 'Open File' ])
     })

test('recentCommands', 'keeps the newest of a name used twice',
     () => {
       let hist

       hist = [ 'Bury', 'Open File', 'Bury', 'Open File' ]
       deepEqual(Welcome.recentCommands(hist, command()),
                 [ 'Bury', 'Open File' ])
     })

test('recentCommands', 'leaves out a name no command answers to',
     () => {
       let hist

       hist = [ 'Bury', 'Gone', 'Open File' ]
       deepEqual(Welcome.recentCommands(hist, command('Gone')),
                 [ 'Bury', 'Open File' ])
     })

test('recentCommands', 'leaves out the universal argument',
     () => {
       let hist

       hist = [ 'Universal Argument', 'Bury' ]
       deepEqual(Welcome.recentCommands(hist, command()),
                 [ 'Bury' ])
     })

test('recentCommands', 'ten entries, counted from the newest',
     () => {
       let hist, got

       hist = []
       for (let i = 0; i < 12; i++)
         hist.push('Command ' + i)
       got = Welcome.recentCommands(hist, command())
       equal(got.length, 10)
       equal(got[ 0 ], 'Command 0')
       equal(got[ 9 ], 'Command 9')
     })

test('recentCommands', 'an empty history gives nothing',
     () => {
       deepEqual(Welcome.recentCommands([], command()), [])
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
