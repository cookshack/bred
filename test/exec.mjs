import { equal } from 'node:assert/strict'
import * as Buf from '../js/Buf.mjs'
import * as Cmd from '../js/cmd.mjs'
import * as Css from '../js/css.mjs'
import * as Exec from '../js/exec.mjs'
import { matches, order, overlay, rank } from '../js/exec.mjs'
import * as Pane from '../js/Pane.mjs'
import { setupPanes, setBuf } from './pane-helpers.mjs'

let execInited, tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

execInited = 0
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

// History floats recent commands to the top of the list. It must not lift one
// over a rank boundary: selecting `Common Lisp Mode` once must not push it above
// `List Matching Lines` for a needle that starts the latter. This was the bug.
test('order', 'a recent command does not jump ahead of a leading match',
     () => {
       let all, names

       names = [ 'List Matching Lines', 'Common Lisp Mode' ]
       // `l` starts the first and sits inside the second's first word
       equal(rank('List Matching Lines', 'l'), 0, 'the leading match')
       equal(rank('Common Lisp Mode', 'l'), 1, 'the later match')

       all = order(names, 'l', [ 'Common Lisp Mode' ])
       equal(all[0], 'List Matching Lines', 'the leading match stays first')
       equal(all[1], 'Common Lisp Mode', 'the recent later match cannot jump it')
     })

test('order', 'history still floats within a rank group',
     () => {
       let all

       all = order([ 'Buffer End', 'Begin End', 'Bury' ], 'b', [ 'Bury' ])
       equal(all[0], 'Bury', 'the recent leading match comes first')
       equal(all.slice(1).join('|'), 'Begin End|Buffer End', 'the rest stay alphabetical')
     })

// Two later matches, the recent one second: history orders them within their
// own group without dragging either above the leading match.
test('order', 'a recent later match stays below the leading match',
     () => {
       let all

       all = order([ 'List Matching Lines', 'Common Lisp Mode', 'Clone Mode' ], 'l',
                   [ 'Clone Mode' ])
       equal(all[0], 'List Matching Lines', 'the leading match is still first')
       equal(all.slice(1).join('|'), 'Clone Mode|Common Lisp Mode',
             'the recent one leads the later group')
     })

// The overlay has to sit over the words that actually matched, not over the
// first N words: `add to` matching `Add Char To Search` is words 1 and 3.
test('overlay', 'puts each needle word over the word it matched',
     () => {
       let out, name

       name = 'Add Char To Search'
       out = overlay(name, 'add to')
       equal(out.indexOf('Add'), 0, 'add is over the first word')
       equal(out.indexOf('To'), name.indexOf('To'), 'to is over the third word, not the second')
       equal(out.length, name.length + 1, 'as wide as the name plus the final gap')
     })

test('overlay', 'a mid-name match is drawn where it matched',
     () => {
       let out

       out = overlay('Common Lisp Mode', 'lisp')
       equal(out.indexOf('Lisp'), 'Common Lisp Mode'.indexOf('Lisp'), 'over its own word')
       equal(out.slice(0, 7).trim(), '', 'nothing is drawn over common')
     })

test('overlay', 'keeps the columns of the words it draws',
     () => {
       let out

       out = overlay('List Matching Lines', 'l m')
       equal(out.indexOf('L'), 0)
       equal(out.indexOf('M'), 'List Matching Lines'.indexOf('Matching'))
     })

test('overlay', 'no needle draws nothing',
     () => {
       equal(overlay('Add Char To Search', ''), '')
       equal(overlay('Add Char To Search', '   '), '')
     })

// The list the Execute prompt draws is the needle line first, then one element
// per command result. Only the command elements can be picked, so the needle
// line is not a sibling the highlight may land on even though it precedes the
// first result.
async function executeView
() {
  let buf, p

  // pane-helpers has already done Cmd.init() at load, and calling it here
  // would wipe the commands later test files registered at load (scib's 'run
  // this line' among them).
  setupPanes()
  p = Pane.current()
  if (execInited == 0) {
    Exec.init()
    execInited = 1
  }
  buf = Buf.add('Execute', 'execute', Exec.divW(), '/tmp')
  await setBuf(p, buf)
  return { p, buf }
}

function listOf
(p) {
  return p.view.ele.querySelector('.execute-w')
}

function currentOf
(p) {
  return listOf(p).querySelector('.execute-cmd-current')
}

test('prompt list', 'C-p at the first result never highlights the needle line',
     async () => {
       let buf, current, p

       ({ p, buf } = await executeView())
       equal(Css.has(currentOf(p), 'execute-cmd'), true, 'the first result starts current')
       Cmd.run('previous line', buf, 1)
       current = currentOf(p)
       equal(Css.has(current, 'execute-cmd'), true,
             'a highlighted line is a command result, not the needle line above it')
     })

test('prompt list', 'C-p on the second result comes back to the first',
     async () => {
       let buf, current, p

       ({ p, buf } = await executeView())
       Cmd.run('next line', buf, 1)
       equal(currentOf(p) == listOf(p).querySelectorAll('.execute-cmd')[ 1 ], true,
             'C-n moved to the second result')
       Cmd.run('previous line', buf, 1)
       current = currentOf(p)
       equal(current == listOf(p).querySelector('.execute-cmd'), true,
             'C-p came back to the first result')
     })

// A click names the row it landed on in `we`, which `Em.originalHandle` passes
// to `Cmd.run`. The prompt's `select` used to be `() => select()`, so that
// argument was dropped and the click fell through to the highlighted row: a
// click on any result but the first ran the first. Clicking the first result
// hid it, because the clicked row and the highlight agreed.
test('prompt list', 'clicking a result runs the command clicked, not the highlighted one',
     async () => {
       let buf, clicked, ran, p, rows

       ({ p, buf } = await executeView())
       rows = listOf(p).querySelectorAll('.execute-cmd')
       equal(rows.length > 1, true, 'the list has more than the first result')

       ran = []
       buf.vars('execute').cb = name => ran.push(name)

       clicked = rows[ 1 ]
       equal(clicked == currentOf(p), false, 'the clicked row is not the highlighted one')

       Cmd.run('select', buf, 1, { e: { button: 0, target: clicked } })

       equal(ran.length, 1)
       equal(ran[ 0 ], clicked.dataset.name,
             'the command clicked ran, not ' + currentOf(p)?.dataset.name)
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
