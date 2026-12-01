import { equal } from 'node:assert/strict'
import * as Cmd from '../js/cmd.mjs'
import * as Mode from '../js/mode.mjs'

// An extension's `free()` is its own list of what its `init()` added, and the
// list drifts: spell removes two of its three commands, query three of its
// seventeen, and search-files leaves both of its global ones live. So unloading
// an extension is the registry's job: whatever `init` added is owned by the
// extension and goes when it goes, whether `free` remembered it or not.

let tests, _shared

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

globalThis.document = { dispatchEvent: () => {},
                        documentElement: { style: {} } }
globalThis.Element = class Element {}
globalThis.HTMLDocument = class HTMLDocument {}
_shared = globalThis.bred?._shared?.() || {}
_shared.opt = _shared.opt || { values: {}, types: {} }
globalThis.bred = { _shared: () => _shared }

Cmd.init()

tests = {}

test('Cmd.removeOwned', 'drops the commands an extension added, including ones its free forgot',
     () => {
       let mo

       mo = Mode.add('ext-owner-test', {})
       Cmd.setOwner('ext-owner-test')
       Cmd.add('ext owner global', () => {})
       Cmd.add('ext owner mode', () => {}, mo)
       Cmd.setOwner(0)

       equal(Boolean(Cmd.get('ext owner global')), true,
             'the global command is in the registry before the unload')
       equal(Boolean(Cmd.getMo('ext owner mode', 'ext-owner-test')), true,
             'and so is the mode command')

       Cmd.removeOwned('ext-owner-test')

       equal(Cmd.get('ext owner global'), undefined,
             'the global command the owner added is gone')
       equal(Cmd.getMo('ext owner mode', 'ext-owner-test'), 0,
             'and the mode command is gone with it')

       Mode.remove('ext-owner-test')
     })

// The reason it is per entry and not per name: hex and rich both add 'edit' and
// 'save' on their own modes, so a name-based sweep would take the other
// extension's command with it. That is what `Cmd.remove` does when it walks the
// modes, and it is why unloading cannot just call it for each name it remembers.
test('Cmd.removeOwned', 'leaves another owner\'s command of the same name alone',
     () => {
       let mine, theirs

       mine = Mode.add('ext-owner-a', {})
       theirs = Mode.add('ext-owner-b', {})
       Cmd.setOwner('ext-owner-a')
       Cmd.add('ext owner edit', () => {}, mine)
       Cmd.setOwner('ext-owner-b')
       Cmd.add('ext owner edit', () => {}, theirs)
       Cmd.setOwner(0)
       Cmd.add('ext owner app', () => {})

       Cmd.removeOwned('ext-owner-a')

       equal(Cmd.getMo('ext owner edit', 'ext-owner-a'), 0,
             'the unloaded owner\'s command is gone')
       equal(Boolean(Cmd.getMo('ext owner edit', 'ext-owner-b')), true,
             'an extension that uses the same name on its own mode keeps it')
       equal(Boolean(Cmd.get('ext owner app')), true,
             'a command no extension owns is untouched')

       Mode.remove('ext-owner-a')
       Mode.remove('ext-owner-b')
       Cmd.remove('ext owner app')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
