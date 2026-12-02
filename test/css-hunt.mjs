import { equal } from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import Path from 'node:path'
import { fileURLToPath } from 'node:url'

import * as Hunt from '../bin/css-hunt.mjs'

// `css-hunt`'s rule 3 is "nothing reads it back as a hook", and a selector is
// often held in an argument rather than written at the `querySelector` call.
// ch98's `repaint('.bred-welcome-recent-files', rfs)` passes the selector to a
// helper that queries with a variable, so a scan that reads only literal
// `querySelector('.x')` calls reports a live hook as dead. A false row costs a
// worker a turn and teaches the queue to distrust hunt rows, which is the
// failure mode rule 3 was added for.
//
// The planted case pins the rule; the real-tree case pins the row that
// regressed.

let tests, root

tests = {}
root = Path.join(Path.dirname(fileURLToPath(import.meta.url)), '..')

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

function selectorInArgument
() {
  let src

  src = [ [ "divCl('read-by-helper', 'content')",
            "divCl('nobody-reads', 'content')",
            "paint('.read-by-helper', ele)" ].join('\n') ]
  equal(Hunt.deadClasses(src, { selectors: new Set() }).join(','), 'nobody-reads',
        'a class named by a selector in an argument is read, not dead')
}

// `Css.add(el, 'x')` writes the class; it does not read it. Counting it as a
// hook is how `search` on `#mini` (js/about.mjs) and `bred-blur` on the editor
// cursors (js/wode-view.mjs) stayed invisible: both are removed/added by Css,
// neither has a rule in any stylesheet, and nothing reads either back -- dead
// by the same rule as a class written by `divCl`, and the hunt said live.
function cssAddIsAWriter
() {
  let src

  src = [ [ "Css.add(el, 'nobody-styles-this')",
            "Css.add(el, 'styled')" ].join('\n') ]
  equal(Hunt.deadClasses(src, { selectors: new Set([ 'styled' ]) }).join(','), 'nobody-styles-this',
        'a class written by Css.add and defined by nothing is dead')
}

function cssHasIsAReader
() {
  let src

  src = [ [ "Css.add(el, 'toggled')",
            "if (Css.has(el, 'toggled'))" ].join('\n') ]
  equal(Hunt.deadClasses(src, { selectors: new Set() }).join(','), '',
        'a class written by Css.add and read back by Css.has is a hook')
}

function realTree
() {
  let out

  out = spawnSync(process.execPath, [ Path.join(root, 'bin', 'css-hunt.mjs') ],
                  { cwd: root, encoding: 'utf8' }).stdout
  equal(out.includes('row  bred-welcome-recent-files'), false,
        'a class read back through a selector argument is not reported:\n' + out)
  equal(/^dead +0$/m.test(out), true,
        'the tree has no dead class left after the Css-written ones went:\n' + out)
}

test('rule', 'a selector held in an argument is a hook', selectorInArgument)
test('rule', 'a class Css.add writes and no rule defines is dead', cssAddIsAWriter)
test('rule', 'a class Css.has reads back is a hook', cssHasIsAReader)
test('real tree', 'classes read through repaint(selector) are not rows', realTree)

Object.entries(tests).forEach(group => globalThis.describe(group[ 0 ],
                                                           () => group[ 1 ].forEach(t => globalThis.it(t.name,
                                                                                                       t.cb))))
