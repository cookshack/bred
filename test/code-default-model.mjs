import { equal } from 'node:assert/strict'

import * as Code from '../ext/code/code.mjs'
import * as Opt from '../js/opt.mjs'
import { setupPanes } from './pane-helpers.mjs'

// `bin/code` moved the TUI to Synthetic's 12/14 build (cc186965), but the
// opt defaults a new Code buffer reads were left naming Goat's model. A fresh
// buffer with no stored `code.provider.agent` / `code.model.agent` therefore
// started on the old provider instead of the same 12/14 build.

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

test('code defaults', 'a fresh Code buffer uses Synthetic 12/14',
     () => {
       setupPanes()
       Code.init()
       equal(Opt.get('code.provider.agent'), 'synthetic')
       equal(Opt.get('code.model.agent'), 'hf:deepseek-ai/DeepSeek-V4.1-Flash-1214')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
