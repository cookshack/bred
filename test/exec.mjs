import { equal } from 'node:assert/strict'
import { matches, rank } from '../js/exec.mjs'

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

test('matches', 'empty needle matches everything',
     () => {
       equal(matches('Common Lisp Mode', ''), 1)
       equal(matches('Common Lisp Mode', '   '), 1)
     })

// The reason the matcher changed: `lisp` had to find the mode whose first word
// is `common`.
test('matches', 'a word matches later in the name',
     () => {
       equal(matches('Common Lisp Mode', 'lisp'), 1)
     })

test('matches', 'leading letters still match',
     () => {
       equal(matches('List Matching Lines', 'l m'), 1)
     })

test('matches', 'words match in order',
     () => {
       equal(matches('Common Lisp Mode', 'lisp m'), 1)
       equal(matches('Common Lisp Mode', 'm lisp'), 0, 'out of order does not match')
     })

// Prefix only: a needle word has to start a command word, not appear inside it.
test('matches', 'a word inside another does not match',
     () => {
       equal(matches('Common Lisp Mode', 'isp'), 0)
       equal(matches('Common Lisp Mode', 'ommon'), 0)
     })

test('matches', 'every needle word must be found',
     () => {
       equal(matches('Common Lisp Mode', 'lisp zzz'), 0)
     })

test('matches', 'case does not matter',
     () => {
       equal(matches('Common Lisp Mode', 'LISP'), 1)
     })

test('matches', 'a command word is used once',
     () => {
       equal(matches('Mode Mode', 'mode mode'), 1)
       equal(matches('Mode Mode', 'mode mode mode'), 0, 'there is no third Mode')
     })

// Rank decides the sort, so a leading match has to be distinguishable from one
// found later in the name.
test('rank', 'a leading match ranks first',
     () => {
       equal(rank('List Matching Lines', 'l m'), 0)
       equal(rank('Lisp Mode', 'lisp'), 0)
     })

test('rank', 'a later match ranks after',
     () => {
       equal(rank('Common Lisp Mode', 'lisp'), 1)
     })

// The ordering the user asked for: an initial match sorts ahead, not merely
// beside, the later one.
test('rank', 'sorts a leading match ahead of a later one',
     () => {
       let all

       all = [ 'Common Lisp Mode', 'Lisp Mode', 'Elisp Mode', 'Lisp To Lisp' ]
       all = all.filter(n => matches(n, 'lisp'))
       all.sort((a, b) => {
                  let ra, rb

                  ra = rank(a, 'lisp')
                  rb = rank(b, 'lisp')
                  if (ra == rb) {
                    if (a == b)
                      return 0
                    return a < b ? -1 : 1
                  }
                  return ra - rb
                })
       // `Elisp Mode` is not a match: prefix only, and `elisp` does not start
       // with `lisp`. That is the rule, so it must not appear at all.
       equal(all.includes('Elisp Mode'), false, 'a word inside another does not match')
       equal(all[0], 'Lisp Mode', 'a leading match comes first')
       equal(all[1], 'Lisp To Lisp', 'leading matches are alphabetical')
       equal(all[2], 'Common Lisp Mode', 'the later match comes after')
       equal(all.length, 3)
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
