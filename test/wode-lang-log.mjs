import { equal } from 'node:assert/strict'

import * as Mess from '../js/mess.mjs'
import * as WodeLang from '../js/wode-lang.mjs'
import { setupPanes, wait } from './pane-helpers.mjs'

// The message log is what the user reads when something goes wrong, so loading
// the languages at startup must add nothing to it. `d()` is not silent: it
// pushes a 'debug' message that js/about.mjs draws like any other. js/wode-lang.mjs's
// init logged `d('Loading lang: ' + file)` once for each of the fifteen
// languages it names, `d({ langs })` with the whole array, and (inside the
// loader) `d('WODE LANG initialised: ' + file)` for each one that loaded, so
// every ordinary start put sixteen entries from this module in the log before
// anything was wrong. A language that fails to load is already reported through
// `Mess.warn` (a missing file), and its loader's catch now warns too, so the
// trail was instrument debris.
//
// Same shape as the style, ed and open startup logs (ch183, ch185, ch198).

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// The WODE LANG debug messages added since `before`, as text.
function langDebris
(before) {
  return Mess.messages()
    .slice(before)
    .filter(m => m.type == 'debug' && String(m.file).endsWith('js/wode-lang.mjs'))
    .map(m => m.text)
}

tests = {}

// The init still has to do its job -- the languages are what a text buffer's
// mode is chosen from -- so the same test asks for both the silence and the
// list, and a fix that removes the lines by removing the work fails here too.
test('log', 'initialising the languages writes no WODE LANG debug line',
     async () => {
       let before, debris

       setupPanes()
       before = Mess.messages().length
       WodeLang.init()
       // the loaders register in a promise callback, so give them a turn
       await wait(50)
       debris = langDebris(before)
       equal(debris.length, 0, 'init wrote: ' + debris.join(' | '))
       equal(WodeLang.langs.length > 0, true, 'no languages were registered')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
