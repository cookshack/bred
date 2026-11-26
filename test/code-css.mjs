// A CSS class the code writes and no stylesheet defines is a style that silently
// does nothing. These tests assert a rule exists for the classes a component
// writes, using the stylesheet text rather than a browser: the suite has no
// style engine, so "the rule exists and says the right thing" is what is
// checkable.
//
// They are structural pins, not the css hunt: bin/css-hunt.mjs finds classes
// nobody styles anywhere, and this file pins the ones that matter enough to
// assert individually.

import { equal } from 'node:assert/strict'
import Fs from 'node:fs'

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

function css
() {
  return Fs.readFileSync(new URL('../ext/code/code.css', import.meta.url), 'utf8')
}

// The declarations of the first rule whose selector is exactly `.name`.
function rule
(name) {
  let m

  m = css().match(new RegExp('(^|\\n)\\.' + name + '\\s*\\{([^}]*)\\}'))
  return m ? m[ 2 ] : 0
}

// The delete button on a session row. Its siblings in the same row -- the id,
// the agent tag, the snippet -- are all styled; the delete button had no rule at
// all, so it drew as an unstyled glyph at text size between two monospace
// columns.
test('code-sessions-del', 'has a rule, like its siblings in the row',
     () => {
       equal(rule('code-sessions-id') == 0, false, 'the sibling id column is styled')
       equal(rule('code-sessions-del') == 0, false, 'the delete button is not')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
