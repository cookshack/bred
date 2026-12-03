import { equal } from 'node:assert/strict'
import Fs from 'node:fs'
import Path from 'node:path'
import Url from 'node:url'

import * as Query from '../ext/query/query.mjs'

// `divMl` builds a query buffer's header, and its Browse/External controls are
// links to a web search for the message that started the buffer. The message is
// a prompt, so the search URL wants it to read as a question, and the code
// appended a '?' -- but it first checked whether the message already ended in
// one and then overwrote that answer on the very next line:
//
//     query = query.trim()
//     if (query.endsWith('?'))
//       question = query
//     question = query + '?'
//
// The `if` could never matter, because the last line runs whatever it decided.
// So a message that was already a question, `what is bred?`, asked the search
// engine for `what is bred??` -- the doubled mark is in the URL the Browse and
// External controls open, and every query buffer's header is built here.
//
// The fix is the predicate the dead `if` was reaching for, in one place:
// `searchQuestion` returns the trimmed message, with a '?' added only when it
// does not already end in one. The pins below drive that function, and the scan
// is the other half -- a fix that adds the function but leaves `divMl` appending
// its own '?' passes the behaviour half and changes nothing on screen.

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

// Comments blanked, so the rule is read off code and a comment that quotes the
// old line does not count as the old line still being there.
function stripComments
(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
}

// Whether any line still appends a '?' to `query` directly. That is the line
// that overwrote the guard, and it has to be gone for the fix to be real.
function appendsDirectly
(text) {
  return /question\s*=\s*query\s*\+\s*'\?'/.test(stripComments(text))
}

// The first pin is the function's existence, and it names the defect rather
// than only the name: without it there is nowhere that keeps a single mark.
test('searchQuestion', 'a question helper exists to keep one mark',
     () => {
       equal(typeof Query.searchQuestion, 'function',
             'ext/query/query.mjs exports searchQuestion, the one place that decides ' +
             'whether a message already ends in a question mark')
     })

test('searchQuestion', 'a message that is already a question keeps one mark',
     () => {
       equal(Query.searchQuestion('what is bred?'), 'what is bred?')
     })

test('searchQuestion', 'a message that is not a question gets one mark',
     () => {
       equal(Query.searchQuestion('what is bred'), 'what is bred?')
     })

// The message is trimmed before the mark is decided, so a trailing space does
// not hide the '?' and the URL does not carry the whitespace.
test('searchQuestion', 'surrounding whitespace is trimmed before the mark',
     () => {
       equal(Query.searchQuestion('  what is bred?  '), 'what is bred?')
       equal(Query.searchQuestion('  what is bred  '), 'what is bred?')
     })

// A '?' in the middle is not an ending: the mark still goes on the end.
test('searchQuestion', 'a mark in the middle is not an ending',
     () => {
       equal(Query.searchQuestion('why? because'), 'why? because?')
     })

test('guards', 'divMl takes its question from searchQuestion',
     () => {
       let src

       src = querySource()
       equal(appendsDirectly(src), false,
             'divMl still appends a question mark itself, so searchQuestion decides nothing')
     })

test('guards', 'the scan can see the line that overwrote the guard',
     () => {
       equal(appendsDirectly("question = query + '?'"), true)
       equal(appendsDirectly("// question = query + '?'"), false)
     })

Object.entries(tests).forEach(group => globalThis.describe(group[ 0 ],
                                                           () => group[ 1 ].forEach(t => globalThis.it(t.name,
                                                                                                       t.cb))))
