import { deepEqual, equal } from 'node:assert/strict'
import Fs from 'node:fs'
import Path from 'node:path'
import Url from 'node:url'

import * as Cmd from '../js/cmd.mjs'
import * as Mode from '../js/mode.mjs'
import { setupPanes } from './pane-helpers.mjs'

// `js/prompt.mjs` used to register a major mode `Prompt` that no buffer could
// enter: the in-pane prompt is `Buf.make({ modeKey: 'prompt2' })` and the nested
// one `'nested prompt'`, and nothing anywhere sets a buffer's mode to `prompt`.
// So the mode, its `run` command and its Enter/C-c/C-g/Escape bindings were dead
// weight -- and `run` read `buf.vars('Prompt')`, where `buf` was the `let` in
// `init()` that nothing ever assigned, so even a hand-set mode threw on
// `undefined` instead of running.
//
// A dead mode is invisible from the mode list, so the rule has to be structural:
// a major mode `js/prompt.mjs` registers must be named as a `modeKey` by a
// `Buf.make` in that same module. Minor modes are exempt -- they are added onto
// an existing buffer with `addMode`, so they never appear as a `modeKey`.

let tests

tests = {}

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

function source
() {
  let path

  path = Path.resolve(Path.dirname(Url.fileURLToPath(import.meta.url)), '../js/prompt.mjs')
  return Fs.readFileSync(path, 'utf8')
}

// The mode keys `prompt.mjs` itself registers, in the order it registers them.
function registeredKeys
(text) {
  let keys, m, re

  keys = []
  re = /Mode\.add\(\s*'([^']+)'/g
  m = re.exec(text)
  while (m) {
    keys.push(m[ 1 ])
    m = re.exec(text)
  }
  return keys
}

// The mode keys some `Buf.make` in the module enters.
function enteredKeys
(text) {
  let keys, m, re

  keys = []
  re = /modeKey:\s*'([^']+)'/g
  m = re.exec(text)
  while (m) {
    keys.push(m[ 1 ].toLowerCase())
    m = re.exec(text)
  }
  return keys
}

test('prompt modes', 'every major mode the module registers is one a buffer enters',
     () => {
       let text, entered, dead

       setupPanes()
       text = source()
       entered = enteredKeys(text)
       dead = registeredKeys(text).filter(key => {
                                            let mo

                                            mo = Mode.get(key)
                                            // a minor mode is addMode'd onto a buffer
                                            if (mo?.minor)
                                              return 0
                                            return entered.includes(key.toLowerCase()) ? 0 : 1
                                          })
       deepEqual(dead, [], 'no buffer enters ' + dead.map(k => '"' + k + '"').join(', '))
     })

test('prompt modes', 'no unreachable Prompt mode is registered',
     () => {
       setupPanes()
       equal(Mode.get('prompt'), undefined, 'nothing sets a buffer mode to prompt')
     })

test('prompt modes', 'the dead run command is not registered',
     () => {
       setupPanes()
       equal(Cmd.get('run'), undefined, 'its only dispatcher was the dead mode')
     })

test('prompt modes', 'the modes a buffer does enter are still registered',
     () => {
       let prompt2, nested

       setupPanes()
       prompt2 = Mode.get('prompt2')
       nested = Mode.get('nested prompt')
       equal(prompt2?.key, 'prompt2', 'the in-pane prompt')
       equal(nested?.key, 'nested prompt', 'the nested prompt')
       equal(prompt2?.cmds[ 'Ok' ]?.name, 'Ok', 'the prompt2 submit command')
       equal(nested?.cmds[ 'Submit' ]?.name, 'Submit', 'the nested submit command')
     })

function oneGroup
(group) {
  globalThis.describe(group[ 0 ], () => group[ 1 ].forEach(oneTest))
}

function oneTest
(t) {
  globalThis.it(t.name, t.cb)
}

Object.entries(tests).forEach(oneGroup)
