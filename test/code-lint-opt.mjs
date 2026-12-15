import { equal } from 'node:assert/strict'
import * as Buf from '../js/Buf.mjs'
import * as Cmd from '../js/cmd.mjs'
import * as Code from '../ext/code/code.mjs'
import * as Mode from '../js/mode.mjs'
import * as Opt from '../js/opt.mjs'
import { setupPanes, wait, waitFor } from './pane-helpers.mjs'

// A Code buffer wants lint on for itself even when the global option is off.
// The call used to be `buf.opt('core.lint.enabled', 1)`, but buf.opt reads an
// option and ignores any second argument, so the buffer kept the global off.

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

async function setup
() {
  let mo, panes

  panes = setupPanes()
  if (Mode.get('code') == null)
    Code.init()
  mo = Mode.getOrAdd('markdown')
  mo.setPlaceholder = mo.setPlaceholder || (() => {})
  await waitFor(() => panes.pA.view?.ready && panes.pB.view?.ready)
  if (Opt.type('core.lint.enabled') == undefined)
    Opt.declare('core.lint.enabled', 'bool', 1)
  Opt.set('core.lint.enabled', 0)
  return panes
}

tests = {}

test('lint opt', 'a new Code buffer enables lint even when the global opt is off',
     async () => {
       let buf

       await setup()
       Cmd.run('code')
       buf = Buf.find(b => b.mode.key == 'code')
       equal(buf?.opt('core.lint.enabled'), true)
     })

test('lint opt', 'a Code init buffer enables lint even when the global opt is off',
     async () => {
       let buf

       await setup()
       Cmd.run('code init')
       buf = Buf.find(b => b.mode.key == 'code')
       equal(buf?.opt('core.lint.enabled'), true)
     })

test('lint opt', 'opening a stored session enables lint even when the global opt is off',
     async () => {
       let acmd, target

       await setup()
       target = globalThis.document.createElement('div')
       target.dataset.sessionId = 'ses_stored'
       target.dataset.sessionDir = '/tmp'
       target.dataset.sessionWorkspace = ''
       target.dataset.sessionAgent = 'build'
       target.dataset.sessionTime = '1'
       acmd = globalThis.tron.acmd
       globalThis.tron.acmd = async name => (name == 'code.mounts') ? [] : {}
       try {
         let buf

         Cmd.runMo('open code session', 'Code Sessions', 0, { e: { target } })
         await waitFor(() => Buf.find(b => b.mode.key == 'code'))
         await wait(10)
         buf = Buf.find(b => b.mode.key == 'code')
         equal(buf?.opt('core.lint.enabled'), true)
       }
       finally {
         globalThis.tron.acmd = acmd
       }
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
