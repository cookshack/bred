import { equal } from 'node:assert/strict'
import Fs from 'node:fs'
import Path from 'node:path'
import Url from 'node:url'

import { pathOk } from '../ext/query/query.mjs'

// Every query subtool that takes a path states the same contract in its own
// schema: the path "must be in the current directory or a subdirectory of the
// current directory, so absolute paths are forbidden, as are the files '.' and
// '..'". The guard that enforces it tested the first character --
// `path.startsWith('.') || path.startsWith('/')` -- so a dotname in the
// buffer's own directory was refused while an escape was accepted:
//
//   - `.gitignore`, `.github/workflows/ci.yml` and `./src/a.js` are all in the
//     directory or below it, and the old guard refused every one of them, with
//     the message "path must be in the current directory or a subdirectory";
//   - `sub/../../etc/passwd` and `a/..` were joined onto the buffer's dir and
//     handed to `file.stat`, `file.save` and friends, which is the escape the
//     contract forbids.
//
// So the rule is about components, and only `..` can leave the directory: a
// leading `./` is another spelling of the directory and `.gitignore` is an
// ordinary name. `pathOk` is the one place that decides, and the scan below is
// the other half of the pin -- a fix that adds the predicate but leaves a guard
// on the old test would pass the first half and change nothing.

let tests

tests = {}

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

function querySource
() {
  return Fs.readFileSync(Path.resolve(Path.dirname(Url.fileURLToPath(import.meta.url)),
                                      '..',
                                      'ext/query/query.mjs'),
                         'utf8')
}

// A comment may name the old test (the predicate's own comment explains why it
// was wrong), so the scan reads code: block comments gone, and line comments
// that start a line gone. A URL's `//` is after other text and survives.
function stripComments
(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
}

function hasOldGuard
(text) {
  return stripComments(text).includes("startsWith('.')")
}

test('pathOk', 'a dotname and a leading ./ are in the directory',
     () => {
       ;[ '.gitignore',
          '.env.local',
          '.github/workflows/ci.yml',
          'src/a.js',
          './src/a.js',
          'a/./b.js',
          '' ].forEach(path => equal(pathOk(path), 1, 'in the directory: ' + JSON.stringify(path)))
     })

test('pathOk', 'an absolute path is out',
     () => {
       ;[ '/etc/passwd', '/', '/tmp/x' ].forEach(path => equal(pathOk(path), 0,
                                                               'absolute: ' + JSON.stringify(path)))
     })

test('pathOk', 'a .. component is out, wherever it appears',
     () => {
       ;[ '..',
          '../x',
          'a/..',
          'sub/../../etc/passwd',
          'src/../../..' ].forEach(path => equal(pathOk(path), 0, 'leaves the directory: ' + JSON.stringify(path)))
     })

// `..x` is a file named `..x`, not a `..` component, so it is in the directory.
test('pathOk', 'a .. prefix is a name, not a component',
     () => equal(pathOk('..x'), 1))

test('guards', 'every subtool path guard asks pathOk',
     () => {
       let src, calls

       src = querySource()
       calls = [ ...src.matchAll(/pathOk\(/g) ]
       equal(calls.length >= 14, true,
             'the subtools ask pathOk, not the first character; found ' + calls.length + ' call(s)')
       equal(hasOldGuard(src), false, 'a guard still tests the path\'s first character')
     })

test('guards', 'the scan can see a guard left on the old test',
     () => {
       equal(hasOldGuard("if (path.startsWith('.'))"), true)
       equal(hasOldGuard('// path.startsWith(\'.\')'), false)
     })

Object.entries(tests).forEach(group => globalThis.describe(group[ 0 ],
                                                           () => group[ 1 ].forEach(t => globalThis.it(t.name,
                                                                                                       t.cb))))
