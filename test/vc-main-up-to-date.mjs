import { equal } from 'node:assert/strict'

import * as Vc from '../js/vc.mjs'

// `vc review` brings the branch's main up to date before it starts the review
// agent. The four git reads are nested Shell.runToString callbacks, so each
// answer belongs to its own callback parameter. Reading the outer `out` -- the
// `git fetch origin` output -- instead makes the branch name the fetch text,
// so `git rev-parse <branch>` is asked for the wrong name and answers 'Local
// missing'; even if that passed, the local and remote revisions would both be
// the fetch output and compare equal, so a stale main would never be updated.
// The symptom is a review that never starts.

let tests, _shared

_shared = globalThis.bred?._shared?.() || {}
_shared.opt = _shared.opt || { values: {},
                               types: {},
                               onSets: {},
                               onSetAlls: [],
                               onSetBufs: {},
                               onSetBufAlls: [] }
globalThis.bred = { _shared: () => _shared }

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

function delay
(ms) {
  return new Promise(r => setTimeout(r, ms))
}

// The answers a repository gives while `main` is one commit behind origin/main.
// An empty revision is the command the bug actually sends, so the fake refuses
// it the way git does.
function answer
(sc, args) {
  let a

  a = args || []
  if (sc == 'git') {
    if (a[0] == 'symbolic-ref')
      return { stdout: 'refs/remotes/origin/main\n', close: 1, code: 0 }
    if ((a[0] == 'rev-parse') && (a[1] == 'main'))
      return { stdout: '111\n', close: 1, code: 0 }
    if ((a[0] == 'rev-parse') && (a[1] == 'origin/main'))
      return { stdout: '222\n', close: 1, code: 0 }
    if (a[0] == 'rev-parse')
      return { stdout: '',
               stderr: 'fatal: ambiguous argument: unknown revision\n',
               close: 1,
               code: 128 }
  }
  return { stdout: '', close: 1, code: 0 }
}

// The renderer side of the bridge for shell commands: `cmd` makes a channel,
// `on` collects the listener, and the answer to each command is emitted to that
// channel's listener.
function fakeGit
(reply) {
  let f

  f = { cmds: [], ons: new Map(), reply: reply || answer }
  f.tron = { cmd: async (name, args) => {
                     f.cmds.push({ name, args })
                     if ((name == 'shell') || (name == 'shell.run')) {
                       let ch

                       ch = args[0]
                       setTimeout(() => {
                         let h

                         h = f.ons.get(ch)
                         if (h)
                           h(f.reply(args[2], args[3]))
                       }, 0)
                       return ch
                     }
                     return { err: 0, ch: 0 }
                   },
             on: (ch, cb) => {
                   f.ons.set(ch, cb)
                   return () => f.ons.delete(ch)
                 },
             receive: () => {},
             send: () => {},
             acmd: async () => ({}) }
  return f
}

function gitCmds
(f) {
  return f.cmds.filter(c => (c.name == 'shell') || (c.name == 'shell.run'))
    .map(c => ('git ' + (c.args[3] || []).join(' ')).trim())
}

// Install the fake, run one review setup, and report whether it called back.
async function run
(f) {
  let prev, done

  prev = globalThis.tron
  globalThis.tron = f.tron
  done = 0
  try {
    Vc.ensureMainUpToDate('/repo', () => done = 1)
    await delay(100)
  }
  finally {
    globalThis.tron = prev
  }
  return done
}

tests = {}

test('main', 'a review updates a stale main before it starts the agent',
     async () => {
       let f, done

       f = fakeGit()
       done = await run(f)
       equal(done, 1, 'the review never started: ' + gitCmds(f).join(' | '))
       equal(gitCmds(f).includes('git rev-parse main') ? 1 : 0, 1,
             'the branch name was not read from symbolic-ref: ' + gitCmds(f).join(' | '))
       equal(gitCmds(f).includes('git rev-parse origin/main') ? 1 : 0, 1,
             'the remote revision was not read: ' + gitCmds(f).join(' | '))
       equal(gitCmds(f).includes('git fetch origin main:main') ? 1 : 0, 1,
             'stale main was not updated: ' + gitCmds(f).join(' | '))
     })

test('main', 'a review starts without a fetch when main is current',
     async () => {
       let f, done

       // Same repository, but origin/main is already at main's revision.
       f = fakeGit((sc, args) => {
                     let r

                     r = answer(sc, args)
                     if (r.stdout == '222\n')
                       r = { stdout: '111\n', close: 1, code: 0 }
                     return r
                   })
       done = await run(f)
       equal(done, 1, 'the review never started: ' + gitCmds(f).join(' | '))
       equal(gitCmds(f).includes('git fetch origin main:main') ? 1 : 0, 0,
             'main was fetched although it was current: ' + gitCmds(f).join(' | '))
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
