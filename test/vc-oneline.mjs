import { deepEqual, equal } from 'node:assert/strict'

import * as Buf from '../js/Buf.mjs'
import * as Cmd from '../js/cmd.mjs'
import * as Mess from '../js/mess.mjs'
import * as Mode from '../js/mode.mjs'
import * as Pane from '../js/Pane.mjs'
import * as Vc from '../js/vc.mjs'
import { setupPanes, waitFor } from './pane-helpers.mjs'

// Picking a commit in the one-line log opens the patch in the same pane. That is
// the behaviour this log had before ch232, and the one the user asked for: the
// commit is what they picked, and the log is an index they come back to. Opening
// it beside the log (Pane.nextOrSplit) was tried in ch232 and rejected -- `o` is
// the command for that, not the pick.
//
// The rest is the part ch232 was actually about: the log must not be lost. It
// stays a buffer, it stays in the buffers list (`Buf.shared().ring`, what C-x
// A-b draws), and switching back restores its commits. A log that is drawn in a
// pane but in no list is the "gone entirely" state: closing it leaves the
// reference in js/vc.mjs, and reusing that reference draws a buffer nobody can
// reach again.

let panes, tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// The pane a buffer is drawn in, or 0 when no pane holds one of its views.
function shownPane
(buf) {
  let i

  i = 0
  while (i < buf.views.length) {
    let p

    p = Pane.holdingView(buf.views[ i ])
    if (p)
      return p
    i += 1
  }
  return 0
}

function commitBuf
() {
  return Buf.find(b => (b.name.startsWith('SC: ') && b.name.includes('git-show')) ? 1 : 0)
}

// A one-line log in the current pane, with hashes in it and point at the first.
async function oneLine
() {
  let p

  if (Mode.get('vc log one-line') == undefined)
    Vc.init()
  panes = setupPanes()
  p = Pane.current()
  Cmd.run('vc log one-line')
  await waitFor(() => (p.buf?.mode?.key == 'vc log one-line') && p.view?.ed)
  p.buf.append('abc1234 the subject\ndef5678 another subject\n')
  p.view.bufStart()
  return p
}

// The commit abc1234 of that log, opened the way Enter opens it, in the pane.
async function shownCommit
() {
  let p

  p = await oneLine()
  Cmd.runMo('show commit', 'vc log one-line')
  await waitFor(() => (commitBuf() ? 1 : 0) && (p.buf == commitBuf()))
  return p
}

// Answer `git log --format=%H` (the list `<` and `>` ask for) with `hashes`, or
// with `fail` for a git that refused, while every other command keeps going
// through the harness. The shell channel the run listens on is the one
// `setupPanes` collects, so the answer is emitted to it the way
// test/pane-shell.mjs emits a command's output.
function fakeLog
(hashes, fail) {
  let f, prev

  f = { ran: [] }
  prev = globalThis.tron
  globalThis.tron = { ...prev,
                      cmd: async (name, args) => {
                             f.ran.push(args)
                             if (name == 'shell') {
                               let ch

                               ch = args[0]
                               setTimeout(() => {
                                 let h

                                 h = panes.shellChans[ch]
                                 // CRLF, as the pty a command runs on delivers it.
                                 if (h)
                                   h(fail || { stdout: hashes.join('\r\n') + '\r\n', close: 1, code: 0 })
                               }, 0)
                               return ch
                             }
                             return prev.cmd(name, args)
                           } }
  f.restore = () => globalThis.tron = prev
  return f
}

// The git command the step ran, as the argument list it passed.
function gitArgs
(f) {
  let c

  c = f.ran.find(a => a[2] == 'git')
  return c ? c[3] : 0
}

// The git-show the app spawned, as the argument list it passed.
function shownArgs
(f) {
  let c

  c = f.ran.find(a => String(a[2]).endsWith('/bin/git-show'))
  return c ? c[3] : 0
}

tests = {}

test('one-line', 'picking a commit opens it in the same pane',
     async () => {
       let item, log, p

       p = await oneLine()
       log = p.buf
       equal(shownPane(log) == p ? 1 : 0, 1, 'the log starts in the pane')

       Cmd.runMo('show commit', 'vc log one-line')
       await waitFor(() => (commitBuf() ? 1 : 0) && (p.buf == commitBuf()))

       item = commitBuf()
       equal(p.buf == item ? 1 : 0, 1, 'the commit opens in the pane the log was in')
       equal(shownPane(log) ? 1 : 0, 0, 'the log is no longer the pane\'s buffer')
     })

test('one-line', 'the log stays in the buffers list and reopens with its commits',
     async () => {
       let log, p

       p = await oneLine()
       log = p.buf

       Cmd.runMo('show commit', 'vc log one-line')
       await waitFor(() => (commitBuf() ? 1 : 0) && (p.buf == commitBuf()))

       equal(Buf.shared().buffers.includes(log) ? 1 : 0, 1, 'the log is still a buffer')
       equal(Buf.shared().ring.includes(log) ? 1 : 0, 1, 'the log is still in the buffers list')

       p.setBuf(log)
       await waitFor(() => (p.buf == log) && p.view?.ed)
       equal(p.buf == log ? 1 : 0, 1, 'the log can be switched back to')
       equal(p.view.ed.state.doc.toString().includes('abc1234') ? 1 : 0, 1,
             'the log still has its commits')
     })

test('one-line', 'show commit in other pane opens beside the log',
     async () => {
       let log, p

       p = await oneLine()
       log = p.buf

       Cmd.runMo('show commit in other pane', 'vc log one-line')
       await waitFor(() => (commitBuf() ? 1 : 0) && shownPane(commitBuf()))

       equal(shownPane(log) ? 1 : 0, 1, 'the log keeps its pane')
       equal(shownPane(commitBuf()) == p ? 1 : 0, 0, 'the commit opens in a different pane')
     })

test('one-line', 'closing the log and running the command again makes a listed buffer',
     async () => {
       let log, p

       p = await oneLine()
       log = p.buf
       log.remove()

       Cmd.run('vc log one-line')
       await waitFor(() => (p.buf?.mode?.key == 'vc log one-line') && p.view?.ed)
       equal(p.buf == log ? 1 : 0, 0, 'a closed log is not reused')
       equal(Buf.shared().buffers.includes(p.buf) ? 1 : 0, 1, 'the new log is a buffer')
       equal(Buf.shared().ring.includes(p.buf) ? 1 : 0, 1, 'the new log is in the buffers list')
     })

// `<` and `>` in a picked commit step through the log it was picked from. The
// buffer used to carry no commit number (`showHash` sets one only for a bare
// `git show`, whose diff is HEAD's), so both keys read undefined, turned it into
// NaN and killed the command with the whole `SC: <path> --no-prefix <hash>` line
// in the top bar. The neighbours come from that same log, asked for as full
// hashes: `HEAD~n` follows first parents, so a distance from HEAD stops agreeing
// with the list once a merge is in it.
test('commit step', 'next commit shows the newer commit above it in the log',
     async () => {
       let f

       await shownCommit()
       f = fakeLog([ 'def5678', 'abc1234' ])
       try {
         Cmd.runMo('next commit', 'Equal')
         await waitFor(() => Buf.find(b => b.name == 'SC: git-show --no-prefix def5678') ? 1 : 0)
       }
       finally {
         f.restore()
       }
       deepEqual(shownArgs(f), [ '--no-prefix', 'def5678' ],
                 'the commit above abc1234 was not shown')
       deepEqual(gitArgs(f), [ '--no-pager', 'log', '--format=%H' ],
                 'the log was not asked for its commits without the pager')
     })

test('commit step', 'previous commit shows the older commit below it in the log',
     async () => {
       let f

       await shownCommit()
       f = fakeLog([ 'def5678', 'abc1234', '9999999' ])
       try {
         Cmd.runMo('previous commit', 'Equal')
         await waitFor(() => Buf.find(b => b.name == 'SC: git-show --no-prefix 9999999') ? 1 : 0)
       }
       finally {
         f.restore()
       }
       deepEqual(shownArgs(f), [ '--no-prefix', '9999999' ],
                 'the commit below abc1234 was not shown')
     })

test('commit step', 'there is nothing above the first commit of the log',
     async () => {
       let f

       await shownCommit()
       // The log is asked for the commit on screen first, so the step finds it
       // at the top of the list.
       f = fakeLog([ 'abc1234', 'def5678' ])
       try {
         Cmd.runMo('next commit', 'Equal')
         await waitFor(() => Mess.messages().at(-1)?.text == 'Start of log' ? 1 : 0)
       }
       finally {
         f.restore()
       }
       equal(shownArgs(f), 0, 'a commit was shown past the top of the log')
     })

test('commit step', 'a commit with no log behind it says so instead of throwing',
     async () => {
       let p

       p = await shownCommit()
       p.buf.vars('vc equal').args = undefined
       Cmd.runMo('next commit', 'Equal')
       equal(Mess.messages().at(-1)?.text, 'No log to find the next commit in')
     })

// When git itself refuses, the bar says why instead of only that it failed: the
// run concatenates stdout and stderr, so the reason is in the text the callback
// got and was being thrown away with the bad code.
test('commit step', 'a refused git log is reported with git\'s own message',
     async () => {
       let f

       await shownCommit()
       f = fakeLog([], { stdout: 'fatal: not a git repository\r\n', close: 1, code: 128 })
       try {
         Cmd.runMo('next commit', 'Equal')
         await waitFor(() => String(Mess.messages().at(-1)?.text).startsWith('git log failed') ? 1 : 0)
       }
       finally {
         f.restore()
       }
       equal(Mess.messages().at(-1)?.text, 'git log failed: fatal: not a git repository')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
