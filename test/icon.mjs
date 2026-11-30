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

// `have` used to be a feature test: js/bred.mjs's `start1` set it to 1, stat'ed
// Icon.path('javascript'), and set it to 0 when the stat failed, so the icons
// could fall back to letters. 8eb5bcd9 moved every name the `if (have)` block
// answered to an `img/*.svg` return above the block, and the block then named a
// subset of names already answered: it could never be reached, so `setHave`
// changed no path and the probe stat'ed img/javascript.svg, which this
// repository always ships -- it could only ever print "found".
//
// So both halves were removed. This pins the removal: a setter that changes
// nothing is not a feature test, and a startup check that cannot fail is not a
// check. `test/icon.mjs` used to assert the dead behaviour ("does not flip icon
// paths", "no lib paths when have") because the bug was mistaken for the design,
// so a `setHave` coming back is the thing to catch here.
test('setHave', 'is gone, because it changed no path',
     () => {
       equal(Icon.setHave, undefined,
             '`have` answered nothing once 8eb5bcd9 moved its names above the block; ' +
             'a setter that changes no path reads as a feature test and is not one')
     })

test('path', 'img for every icon',
     () => {
       let ok

       ok = imgNames.filter(name => Icon.path(name) == 'img/' + name + '.svg')
       equal(ok.length, imgNames.length)
     })

// Every icon the module answers has to name a file that exists. The `have` block
// answered lib/svg/*, a tree this repository does not ship, so those paths
// resolved to nothing and 8eb5bcd9 replaced them; this keeps the next one from
// being written and shipped.
test('path', 'every named icon is a file that exists',
     () => {
       let missing, root

       root = Path.resolve(Path.dirname(Url.fileURLToPath(import.meta.url)), '..')
       missing = imgNames.filter(name => Fs.existsSync(Path.join(root, Icon.path(name))) == 0)
       equal(missing.length, 0, 'these answer a path that does not exist: ' + missing.join(', '))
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
