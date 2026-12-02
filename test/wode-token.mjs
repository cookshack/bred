import { equal } from 'node:assert/strict'
import * as CMLang from '../lib/@codemirror/language.js'
import * as CMState from '../lib/@codemirror/state.js'
import { lr } from '../lib/codemirror-lang-git-log.js'
import * as Wode from '../js/wode.mjs'

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// A buffer in the shape `git log` writes: the sha line, then the author/date
// header, a blank line and the indented message. Long enough that CodeMirror's
// initial parse (the first 3000 characters) stops well before the end, which is
// the state a log buffer is in when the first frame is drawn.
function logText
(entries) {
  let i, text

  text = ''
  for (i = 0; i < entries; i++)
    text += ('commit ' + String(i).padStart(40, '0') + '\n'
             + 'Author: A B <a@b>\n'
             + 'Date:   Mon Dec 1 10:00:00 2026 +0100\n'
             + '\n'
             + '    message ' + i + '\n'
             + '\n')
  return text
}

// vtokenAt only needs the editor state and a point lookup, so the view is a stub
// and the test stays clear of the DOM.
function viewAt
(state, pos) {
  return { ed: { state,
                 posAtCoords: () => pos } }
}

tests = {}

test('token', 'a sha past the initial parse is a Hash',
     () => {
       let doc, pos, sha, state, tok, view

       doc = logText(300)
       sha = String(200).padStart(40, '0')
       pos = doc.indexOf(sha) + 20
       state = CMState.EditorState.create({ doc,
                                            extensions: [ new CMLang.LanguageSupport(lr) ] })
       equal(CMLang.syntaxTree(state).length < doc.length,
             true,
             'the initial parse must stop short of the sha, or this proves nothing')
       view = viewAt(state, pos)
       tok = Wode.vtokenAt(view, 1, 1)
       equal(tok?.name, 'Hash', 'a click on the sha must see the Hash node')
       equal(tok?.text, sha, 'the Hash node must be the sha, not the whole document')
     })

test('token', 'a sha inside the initial parse is still a Hash',
     () => {
       let doc, pos, sha, state, tok, view

       doc = logText(300)
       sha = String(20).padStart(40, '0')
       pos = doc.indexOf(sha) + 20
       state = CMState.EditorState.create({ doc,
                                            extensions: [ new CMLang.LanguageSupport(lr) ] })
       equal(pos < CMLang.syntaxTree(state).length, true, 'this sha is in the first parse')
       view = viewAt(state, pos)
       tok = Wode.vtokenAt(view, 1, 1)
       equal(tok?.name, 'Hash')
       equal(tok?.text, sha)
     })

test('token', 'a click past the initial parse names its own node',
     () => {
       let doc, pos, state, tok, view

       doc = logText(300)
       pos = doc.indexOf('    message 250') + 6
       state = CMState.EditorState.create({ doc,
                                            extensions: [ new CMLang.LanguageSupport(lr) ] })
       equal(CMLang.syntaxTree(state).length < pos, true, 'the point must be past the initial parse')
       view = viewAt(state, pos)
       tok = Wode.vtokenAt(view, 1, 1)
       equal(tok?.name, 'Line', 'the message line is its own node past the initial parse')
       equal(tok?.text.length < 200, true, 'a node is not the whole document')
     })

test('token', 'the last sha in the document is a Hash',
     () => {
       let doc, pos, sha, state, tok, view

       // The end of the tree is where a parse is most likely to be left
       // unfinished, so the last commit is the one to ask about.
       doc = logText(300)
       sha = String(299).padStart(40, '0')
       pos = doc.indexOf(sha) + 20
       state = CMState.EditorState.create({ doc,
                                            extensions: [ new CMLang.LanguageSupport(lr) ] })
       view = viewAt(state, pos)
       tok = Wode.vtokenAt(view, 1, 1)
       equal(tok?.name, 'Hash')
       equal(tok?.text, sha)
     })

test('token', 'a short document still reads its sha',
     () => {
       let doc, pos, sha, state, tok, view

       // Under 3000 characters CodeMirror parses the whole thing up front, so
       // this is the path the fix must not slow down or change.
       doc = logText(20)
       sha = String(10).padStart(40, '0')
       pos = doc.indexOf(sha) + 20
       state = CMState.EditorState.create({ doc,
                                            extensions: [ new CMLang.LanguageSupport(lr) ] })
       equal(CMLang.syntaxTree(state).length, doc.length, 'the whole document is parsed')
       view = viewAt(state, pos)
       tok = Wode.vtokenAt(view, 1, 1)
       equal(tok?.name, 'Hash')
       equal(tok?.text, sha)
     })

test('token', 'a document with no language does not throw',
     () => {
       let pos, state, tok, view

       // vtokenAt is asked for every clickable mode, and only some have a
       // grammar. A plain text buffer answers from the empty tree, so it names
       // nothing rather than throwing or claiming the whole document.
       state = CMState.EditorState.create({ doc: 'plain text, no language' })
       pos = 5
       view = viewAt(state, pos)
       tok = Wode.vtokenAt(view, 1, 1)
       equal(tok?.name, '')
       equal(tok?.text, '')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name, t.cb))))
