import { equal } from 'node:assert/strict'
import Fs from 'node:fs'
import Path from 'node:path'
import * as InitArgs from '../js/common-init-args.mjs'

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

test('params', 'lists the wrapper parameters in order',
     () => {
       let expected

       expected = 'Cmd,Dom,Ed,Em,Hist,Loc,Opt,Pane,Mess,Mode,Dir,Place,Win'
       equal(InitArgs.params(), expected)
     })

test('call', 'reads each name from window.bred',
     () => {
       let parts

       parts = InitArgs.call().split(',')
       equal(parts.length, InitArgs.args.length)
       equal(parts[0], 'window.bred.Cmd')
       equal(parts.at(-1), 'window.bred.Win')
     })

test('globals', 'marks every name readonly',
     () => {
       let g

       g = InitArgs.globals()
       equal(Object.keys(g).length, InitArgs.args.length)
       InitArgs.args.forEach(a => equal(g[a], 'readonly'))
     })

// The list is the contract with two callers that cannot check it themselves:
// js/main.mjs splices it into the wrapper around the user's init.js and reads
// each name off `window.bred`, and ext/core/lint.mjs declares the same names as
// globals so init.js lints. A name nobody puts on `window.bred` is therefore
// worse than a typo: the wrapper binds it to `undefined` and the linter still
// says a reference to it is fine, so `C` in an init.js read as a real object
// and was undefined at run time. Check the list against the literal itself.
//
// The literal's closing brace is found by counting, not by a regexp: `Win }` on
// the last entry is followed by `}` on its own line, and a lazy `[\s\S]*?\n\s*}`
// reads past it to the next block and matches a key as `Win }`.
test('args', 'every name is one js/bred.mjs puts on globalThis.bred',
     () => {
       let root, text, at, end, depth, keys

       root = Path.resolve(Path.dirname(new URL(import.meta.url).pathname), '..')
       text = Fs.readFileSync(Path.join(root, 'js', 'bred.mjs'), 'utf8')
       at = text.indexOf('globalThis.bred = {')
       if (at < 0)
         throw new Error('js/bred.mjs no longer assigns globalThis.bred at all')
       at = text.indexOf('{', at)
       depth = 0
       end = at
       while (end < text.length) {
         if (text[ end ] == '{')
           depth++
         else if (text[ end ] == '}') {
           depth--
           if (depth == 0)
             break
         }
         end++
       }
       keys = text.slice(at + 1, end).split(',').map(s => s.trim()).filter(s => s.length)

       InitArgs.args.forEach(name => equal(keys.includes(name), true,
                                           'init.js is handed ' + name + ' but nothing puts it on window.bred'))
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
