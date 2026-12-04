import { equal } from 'node:assert/strict'
import * as Menu from '../js/menu.mjs'
import * as Place from '../js/place.mjs'
import { setupDom } from './dom-help.mjs'

// `Place` is part of the init.js API: it is one of the names js/bred.mjs hands
// the user's init file (js/common-init-args.mjs), so `Place.add('mark', path)`
// is how the user adds an entry to the window's Places menu. That file runs in
// `start3`, while `Menu.make` -- which calls `places.update()` once -- runs
// earlier, in `start2`, when `Win.add` builds the window. `Menu.open` and
// `open0` only toggle classes and never refresh the list, so a place added
// from init.js was stored and drawn nowhere: the menu showed only the built-in
// Home, Bred, / and /tmp rows.
//
// The test reads the built markup rather than a rendered menu: what the user
// loses is the row, and the row is a node.

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

// The Places menu's list, from a menu built the way Win.add builds one.
function placesW
(menu) {
  return menu.places.el.firstElementChild
}

function names
(w) {
  return [ ...w.querySelectorAll('.bred-menu1-item') ]
    .map(item => item.firstElementChild.innerText)
}

test('places', 'a place added after the menu is built appears when it opens',
     () => {
       let menu, w

       setupDom()
       Place.init()
       menu = Menu.make({})

       // init.js adds the place: after Menu.make, which is when start3 runs.
       Place.add('mark', '/tmp/mark')

       // Opening the menu is what the user does next.
       menu.open()

       w = placesW(menu)
       equal(names(w).includes('mark'), true,
             'the place added from init.js is not in the Places menu: ' + names(w).join(', '))
     })

test('places', 'the built-in rows are still there after a refresh',
     () => {
       let menu, w

       setupDom()
       Place.init()
       menu = Menu.make({})

       Place.add('mark', '/tmp/mark')
       menu.open()

       w = placesW(menu)
       equal(names(w).includes('Home'), true, 'Home went missing')
       equal(names(w).includes('Bred'), true, 'Bred went missing')
       equal(names(w).includes('/tmp'), true, '/tmp went missing')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
