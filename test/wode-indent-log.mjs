import { deepEqual, equal } from 'node:assert/strict'

import { EditorState } from '../lib/@codemirror/state.js'
import { delimitedIndent, ensureSyntaxTree, indentNodeProp, syntaxTree } from '../lib/@codemirror/language.js'
import { javascriptLanguage } from '../lib/@codemirror/lang-javascript.js'
import { makeJsIndents } from '../js/wode-lang-js.mjs'
import * as Mess from '../js/mess.mjs'
import * as Wode from '../js/wode.mjs'

// The message log is what the user reads when something goes wrong, so Tab
// must not add to it. `d()` is not silent: it pushes a 'debug' message that
// js/about.mjs draws like any other. `indentLine()`'s change callback wrote
// `d({ inserted })`, so every reindent -- every Tab in an editor buffer whose
// line CodeMirror re-indents -- left a '{ inserted: <object> }' line naming
// js/wode.mjs. The callback only reads `inserted.text`, so the log was
// instrument debris. The same shape as the ed, view, buf, style, wode and
// prompt logs (ch151-ch203).
//
// The pin also asserts the reindent itself: a test that only counts messages
// would pass if indentLine stopped doing anything at all.

let customIndent, lang, tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name,
                      cb: () => {
                        let saved

                        // Mess.isElement and View.current need these; there is no
                        // real window in this file.
                        saved = [ globalThis.bredWin, globalThis.Element, globalThis.HTMLDocument ]
                        globalThis.Element = globalThis.Element || class {}
                        globalThis.HTMLDocument = globalThis.HTMLDocument || class {}
                        try {
                          cb()
                        }
                        finally {
                          [ globalThis.bredWin, globalThis.Element, globalThis.HTMLDocument ] = saved
                        }
                      } })
}

// EditorState.create parses with a 20ms wall clock budget and keeps whatever
// prefix it managed to parse. Under load that can be the empty tree, and
// indentRange then leaves every line past the tree untouched, so the pin would
// read a half-indented document. Finish the parse and publish it, as
// forceParsing does for a view, before asking for indentation.
function settle
(state) {
  let after

  after = state
  for (;;) {
    let before

    before = syntaxTree(after).length
    if (before == after.doc.length)
      return after
    ensureSyntaxTree(after, after.doc.length, 10000)
    after = after.update({}).state
    if (syntaxTree(after).length <= before)
      // no progress, give up so the caller reports it
      return after
  }
}

// A view good enough for indentLine: it reads and dispatches editor state
// through view.ed, and View.current() finds it through the stub window.
function fakeView
(state) {
  let ed, hasCurrent, view

  hasCurrent = { classList: { contains: () => 1 } }
  ed = { state }
  ed.dispatch = spec => ed.state = ed.state.update(spec).state
  view = { ed, markActive: 0 }
  globalThis.bredWin = { currentArea: { tabs: [ { el: hasCurrent,
                                                  elBar: hasCurrent,
                                                  frames: [ { el: hasCurrent,
                                                              panes: [ { w: hasCurrent,
                                                                         view } ] } ] } ] } }
  return view
}

// Indent the line the point is on, and report the document and any debug
// message js/wode.mjs added.
function indent
(doc, at) {
  let before, debris, state, view

  state = settle(EditorState.create({ doc,
                                      extensions: [ lang ] }).update({ selection: { anchor: at } }).state)
  equal(syntaxTree(state).length, state.doc.length,
        'the parse covers the whole document')
  view = fakeView(state)
  before = Mess.messages().length
  Wode.indentLine()
  debris = Mess.messages()
    .slice(before)
    .filter(m => m.type == 'debug' && String(m.file).endsWith('js/wode.mjs'))
    .map(m => m.text)
  return { debris, doc: view.ed.state.doc.toString() }
}

tests = {}

customIndent = makeJsIndents({ delimitedIndent, flatIndent: delimitedIndent })
lang = javascriptLanguage.configure({ props: [ indentNodeProp.add(customIndent) ] })

test('log', 'indenting a line reindents it and writes no WODE debug line',
     () => {
       let got

       got = indent('if (x) {\nconsole.log(1)\n}', 9)
       equal(got.doc, 'if (x) {\n  console.log(1)\n}', 'the line was reindented')
       deepEqual(got.debris, [])
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
