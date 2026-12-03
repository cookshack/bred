import { equal } from 'node:assert/strict'
import Fs from 'node:fs'
import Path from 'node:path'

let tests, root

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

root = Path.resolve(Path.dirname(new URL(import.meta.url).pathname), '..')

function source
() {
  return Fs.readFileSync(Path.join(root, 'js/main-ext.mjs'), 'utf8')
}

// A comment may name the old wrong shape while explaining why it was wrong (the
// fix's own comment does), so the assertions read the code, not the prose.
function code
() {
  return source().replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '')
}

// js/main-ext.mjs imports `app` from electron at load, which node cannot do
// (electron's CJS export has no named `app`), so the module cannot be imported
// and its functions cannot be called in a test. The two defects pinned here are
// therefore read out of the source, the way test/check-tron-promises.mjs pins a
// call site's rejection handler: the shape is the thing that has to be right,
// and the shape is all a node test can see.
//
// Both are real bugs a plain directory cannot show:
//
//   - `stat.mode & (1 << 15)` is S_IFREG's own bit, not "not a directory".
//     js/common-util.mjs's modeType documents this exact mistake: a fifo
//     (0o010000), char device (0o020000) and block device (0o060000) all lack
//     the bit and were listed as extensions, while a regular file has it and
//     was skipped. `U.modeType(mode) == 'd'` is the predicate to use, and
//     js/main-dir.mjs already asks the same question that way.
//   - `spawn` reports a failed launch (no npm, EACCES, EMFILE) by emitting
//     'error'; it has no `.error` property. So `if (res.error) throw res.error`
//     could never fire, and with no 'error' listener the emit was uncaught --
//     the main process threw asynchronously when Add Extension ran without npm.
//     js/main-dir.mjs's onGet carries the same note for the same reason.

test('mode', 'asks for a directory through the shared S_IFMT mask',
     () => {
       let src

       src = code()
       equal(src.includes('1 << 15'), false,
             'js/main-ext.mjs tests a directory with S_IFREG\'s own bit; use U.modeType')
       equal(src.includes('modeType'), true,
             'js/main-ext.mjs must ask js/common-util.mjs\'s modeType whether an entry is a directory')
     })

test('spawn', 'a failed extension install is reported, not thrown out of an emitter',
     () => {
       let src

       src = code()
       equal(src.includes('.error') && src.includes('res.error'), false,
             'spawn has no .error; a launch failure arrives as the \'error\' event')
       equal((/\.on\(\s*'error'/.test(src)),
             true,
             'the child spawn must listen for \'error\', or a missing npm is an uncaught emit')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
