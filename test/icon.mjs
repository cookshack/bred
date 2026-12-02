import { equal } from 'node:assert/strict'
import Fs from 'node:fs'
import Path from 'node:path'
import Url from 'node:url'

import * as Icon from '../js/icon.mjs'

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

let imgNames

tests = {}

imgNames = [ 'arrow-down', 'arrow-left', 'arrow-right', 'arrow-up',
             'binary', 'browse', 'c_cpp', 'chat', 'clipboard', 'close',
             'config', 'css', 'dark', 'diagnostic', 'dir', 'docker',
             'dom', 'elisp', 'external', 'handwave', 'help', 'html',
             'javascript', 'json', 'light', 'lisp', 'list', 'log',
             'manpage', 'markdown', 'patch', 'perl', 'python', 'refresh',
             'robot', 'rust', 'save', 'save_edit', 'search', 'sh', 'stop',
             'tex', 'text', 'trash', 'tree', 'x', 'zig' ]

// README.md's "Optional: Install Icons" symlinks lib/svg to all-the-icons.el, a
// richer set that js/bred.mjs's `start1` probes for at startup. The probe sets
// `have`, and Icon.path prefers lib/svg/* while it is set, falling through to the
// img/* icons this repository ships when it is not.
//
// 8eb5bcd9 moved the img/* returns above the `if (have)` block, which made the
// block unreachable and the probe stat img/javascript.svg -- a file the repo
// always ships -- so the probe could only ever print "found". 38c5371e read that
// as dead code and removed both halves, which took the symlinked icons away from
// anyone who had followed the README. These pin the contract instead.
test('setHave', '0 falls back to the img icons that are shipped',
     () => {
       Icon.setHave(0)
       equal(Icon.path('javascript'), 'img/javascript.svg')
     })

test('setHave', '1 prefers the all-the-icons tree the README symlinks',
     () => {
       Icon.setHave(1)
       equal(Icon.path('javascript'), 'lib/svg/devopicons/js.svg')
       Icon.setHave(0)
     })

test('setHave', 'leaves the special icons alone',
     () => {
       Icon.setHave(1)
       equal(Icon.path('bred'), 'img/bred.svg')
       equal(Icon.path('thinking.active'), 'img/thinking-active.svg')
       equal(Icon.path('blank'), 'img/blank.svg')
       Icon.setHave(0)
     })

test('path', 'img for every icon without the symlink',
     () => {
       let ok

       Icon.setHave(0)
       ok = imgNames.filter(name => Icon.path(name) == 'img/' + name + '.svg')
       equal(ok.length, imgNames.length)
     })

// Every icon the module answers has to name a file that exists -- that is the
// property the 8eb5bcd9 regression violated. Checked for the shipped tree, and
// for the symlinked one only when it is actually present.
test('path', 'every named icon is a file that exists',
     () => {
       let missing, root

       root = Path.resolve(Path.dirname(Url.fileURLToPath(import.meta.url)), '..')
       Icon.setHave(0)
       missing = imgNames.filter(name => Fs.existsSync(Path.join(root, Icon.path(name))) == 0)
       equal(missing.length, 0, 'these answer a path that does not exist: ' + missing.join(', '))

       Icon.setHave(1)
       if (Fs.existsSync(Path.join(root, 'lib/svg')))
         missing = imgNames.filter(name => Fs.existsSync(Path.join(root, Icon.path(name))) == 0)
       Icon.setHave(0)
       equal(missing.length, 0, 'these answer a lib/svg path that does not exist: ' +
                                missing.join(', '))
     })

test('path', 'preferred img names',
     () => {
       equal(Icon.path('menu'), 'img/menu.svg')
       equal(Icon.path('shell'), 'img/shell.svg')
       equal(Icon.path('welcome'), 'img/welcome.svg')
       equal(Icon.path('assist'), 'img/assist.svg')
     })

test('path', 'special names',
     () => {
       equal(Icon.path('bred'), 'img/bred.svg')
       equal(Icon.path('csv'), 'img/csv.svg')
       equal(Icon.path('prompt'), 'img/prompt-square.svg')
       equal(Icon.path('warning'), 'img/warning.svg')
       equal(Icon.path('thinking.active'), 'img/thinking-active.svg')
       equal(Icon.path('thinking.zen'), 'img/thinking-zen.svg')
     })

test('path', 'letter name',
     () => equal(Icon.path('letter-x'), 'img/letter/letter-x.svg'))

test('path', 'unknown falls back to first letter',
     () => equal(Icon.path('pythonish'), 'img/letter/letter-p.svg'))

// The letter fallback answers `img/letter/letter-<c>.svg` for any name it does
// not know, but `img/letter/` only holds a-z, and the file shipped for exactly
// this case, `letter-question.svg`, was never returned. So a name whose first
// character is not an ascii letter answered a file that is not there, and the
// icon was the browser's missing-image indicator: `Icon.mode('2048')` is
// `letter-2`, and `ext/2048/2048.mjs` makes a buffer in mode `2048`.
test('path', 'a name with no letter is the question icon, not a missing file',
     () => {
       let root, missing

       root = Path.resolve(Path.dirname(Url.fileURLToPath(import.meta.url)), '..')
       Icon.setHave(0)
       equal(Icon.path('2048'), 'img/letter/letter-question.svg')
       equal(Icon.path('?'), 'img/letter/letter-question.svg')
       equal(Icon.path('.hidden'), 'img/letter/letter-question.svg')
       missing = [ '2048', '?', '.hidden' ].filter(n => Fs.existsSync(Path.join(root, Icon.path(n))) == 0)
       equal(missing.length, 0, 'these answer a path that does not exist: ' + missing.join(', '))
     })

test('mode', 'a key with no letter is the question icon',
     () => {
       equal(Icon.mode('2048').name, 'letter-question')
       equal(Icon.mode('?').name, 'letter-question')
     })

test('path', 'blank',
     () => equal(Icon.path('blank'), 'img/blank.svg'))

test('path', 'empty returns blank',
     () => equal(Icon.path(''), 'img/blank.svg'))

test('alt', 'returns name',
     () => equal(Icon.alt('python'), 'python'))

test('mode', 'maps key to name',
     () => {
       equal(Icon.mode('code').name, 'robot')
       equal(Icon.mode('css').name, 'css')
       equal(Icon.mode('plaintext').name, 'text')
       equal(Icon.mode('properties files').name, 'config')
       equal(Icon.mode('latex').name, 'tex')
     })

test('mode', 'unknown falls back to letter',
     () => equal(Icon.mode('ruby').name, 'letter-r'))

test('mode', 'empty returns 0',
     () => equal(Icon.mode(''), 0))

test('mode', 'undefined returns 0',
     () => equal(Icon.mode(), 0))

test('modePath', 'maps mode name to icon',
     () => equal(Icon.modePath('python'), 'img/python.svg'))

test('modePath', 'letter mode with blank gives blank',
     () => equal(Icon.modePath('ruby', 1), 'img/blank.svg'))

test('modePath', 'letter mode gives letter',
     () => equal(Icon.modePath('ruby'), 'img/letter/letter-r.svg'))

test('modePath', 'empty returns blank',
     () => equal(Icon.modePath(''), 'img/blank.svg'))

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
