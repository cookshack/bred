import { equal } from 'node:assert/strict'
import * as Mess from '../js/mess.mjs'
import * as Opt from '../js/opt.mjs'

// `secrets.json` is applied through `Opt.apply`, not `Opt.set`. The difference is
// the whole reason the file exists: `set` writes through to the profile, so a
// token loaded that way would be copied into a plain JSON file the user may sync
// or share, and the point of keeping the secrets outside the repository is that
// this file is the only place they live.
//
// The stub is the profile channel: `set` always calls it, `apply` must not.

let tests, _shared, writes

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

// `Opt`'s state lives on the shared `globalThis.bred`, which every other test
// file that touches options sets up the same way: one mocha process loads them
// all, so this file must not assume it is alone.
_shared = globalThis.bred?._shared?.() || {}
_shared.opt = { values: {},
                types: {},
                onSets: {},
                onSetAlls: [],
                onSetBufs: {},
                onSetBufAlls: [] }
globalThis.bred = { _shared: () => _shared }

function withOpts
(cb) {
  let saved

  writes = []
  saved = globalThis.tron
  // `Tron.cmd1` is `globalThis.tron.cmd(name, args).then(...)`: every bridge call,
  // write or not, arrives here. Only `profile.set` is a write.
  globalThis.tron = { cmd: (channel, args) => {
                        if (channel == 'profile.set')
                          writes.push({ channel, args })
                        return Promise.resolve({ err: 0, ch: 0 })
                      },
                      receive: (ch, cb2) => cb2({}),
                      acmd: () => Promise.resolve({}) }
  Opt.init()
  Opt.declare('secrets.test.str', 'str', '')
  Opt.declare('secrets.test.flag', 'bool', false)
  try {
    return cb()
  }
  finally {
    globalThis.tron = saved
  }
}

test('apply', 'applies a declared option',
     () => withOpts(() => {
                      equal(Opt.apply({ 'secrets.test.str': 'a-token' }).join(','), 'secrets.test.str')
                      equal(Opt.get('secrets.test.str'), 'a-token')
                    }))

test('apply', 'does not write the value to the profile',
     () => withOpts(() => {
                      Opt.apply({ 'secrets.test.str': 'a-token' })
                      equal(writes.length, 0, 'the profile channel was not used: ' + JSON.stringify(writes))
                    }))

test('apply', 'set does write it, which is what makes the difference matter',
     () => withOpts(() => {
                      Opt.set('secrets.test.str', 'from-the-ui')
                      // `cmd1` defers its callback through the bridge, so the write is on the
                      // recorded call, not on its answer.
                      equal(writes.length, 1, 'the control case')
                      equal(writes[0].args.join(' '), 'opt secrets.test.str from-the-ui', JSON.stringify(writes))
                    }))

test('apply', 'ignores a name nobody declared, and says so without the value',
     () => withOpts(() => {
                      let before, warned

                      before = Mess.messages().length
                      equal(Opt.apply({ 'secrets.typo': 'do-not-print-me' }).length, 0)
                      equal(Opt.get('secrets.typo'), undefined, 'it was not stored')
                      warned = Mess.messages().slice(before).map(m => m.text).join(' ')
                      equal(warned.includes('secrets.typo'), true, 'the message names the option')
                      equal(warned.includes('do-not-print-me'), false, 'and never the value: ' + warned)
                    }))

test('apply', 'an empty value is not applied, so a skeleton file behaves like no file',
     () => withOpts(() => {
                      Opt.set('secrets.test.str', 'from-the-ui')
                      equal(Opt.apply({ 'secrets.test.str': '',
                                        'secrets.test.flag': '' }).length, 0, 'nothing was applied')
                      equal(Opt.get('secrets.test.str'), 'from-the-ui', 'the existing value is untouched')
                    }))

test('apply', 'an undefined value is not applied either',
     () => withOpts(() => {
                      Opt.set('secrets.test.str', 'from-the-ui')
                      equal(Opt.apply({ 'secrets.test.str': undefined }).length, 0)
                      equal(Opt.get('secrets.test.str'), 'from-the-ui')
                    }))

test('apply', 'cleans a typed value the way set does',
     () => withOpts(() => {
                      Opt.apply({ 'secrets.test.flag': 1 })
                      equal(Opt.get('secrets.test.flag'), true, 'a bool option stores a boolean')
                    }))

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
