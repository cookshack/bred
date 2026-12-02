import { equal } from 'node:assert/strict'
import * as Menu from '../js/menu.mjs'
import * as Mess from '../js/mess.mjs'
import * as Place from '../js/place.mjs'
import { setupDom } from './dom-help.mjs'

// The message log is what the user reads when something goes wrong, so building
// the window menu must add nothing to it. `d()` is not silent: it pushes a
// 'debug' message that js/about.mjs draws like any other. Menu.make ends with
// `places.update()`, which logged the Places menu element before filling it, so
// every start -- Win.add calls Menu.make for each window -- left a line reading
// '<div>' in the user's Messages log. The same shape as the prompt, dir, shell,
// ed and wode logs (ch150-ch199).

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

// The debug messages js/menu.mjs added since `before`, as text, so a failure
// names the line rather than only its count.
function menuDebris
(before) {
  return Mess.messages()
    .slice(before)
    .filter(m => m.type == 'debug' && String(m.file).endsWith('js/menu.mjs'))
    .map(m => m.text)
}

test('log', 'building the window menu writes no MENU debug lines',
     () => {
       let before, debris, menu

       setupDom()
       Place.init()

       before = Mess.messages().length
       menu = Menu.make({})
       debris = menuDebris(before)

       // Menu.make built the bar, so the only reason for debris is the logging.
       equal(menu.el.children.length > 0, true, 'the menu did not build')
       equal(debris.length, 0, 'building the menu wrote: ' + debris.join(' | '))
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
