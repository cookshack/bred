import { equal } from 'node:assert/strict'

import * as Buf from '../js/Buf.mjs'
import * as Icon from '../js/icon.mjs'
import * as Loc from '../js/loc.mjs'
import { setupDom } from './dom-help.mjs'

// The Buffers list used to draw the mode's name and nothing else, while the
// switch prompt drew the shell/code marker and the mode's file icon beside it.
// These pin the two icon cells the list now copies, and the order the open
// command reads them in.

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

function mbuf
(id, name, modeKey, vars) {
  let vals

  vals = vars || {}
  return { id,
           name,
           mode: { key: modeKey, name: modeKey },
           path: '/tmp/' + name,
           vars: key => (vals[ key ] = vals[ key ] || {}) }
}

function cells
(b) {
  setupDom()
  Loc.appDirSet(process.cwd())
  Icon.setHave(0)
  return Buf.row(b)
}

tests = {}

test('row', 'a shell buffer shows the wave and its mode icon',
     () => {
       let c, i

       c = cells(mbuf(1, 'shell', 'shell', { Shell: { ch: 1 } }))
       equal(c.length, 6)
       equal(c[ 0 ].className, 'buffers-icon')
       equal(c[ 0 ].textContent, '🌊')
       equal(c[ 1 ].className, 'buffers-id')
       equal(c[ 2 ].className, 'buffers-mode-icon')
       i = c[ 2 ].querySelector('img')
       equal(i.getAttribute('src'), 'img/shell.svg')
       equal(i.getAttribute('alt'), 'shell')
     })

test('row', 'a code buffer shows the robot and the robot mode icon',
     () => {
       let c, i

       c = cells(mbuf(2, 'code', 'code'))
       equal(c[ 0 ].textContent, '🤖')
       i = c[ 2 ].querySelector('img')
       equal(i.getAttribute('src'), 'img/robot.svg')
     })

test('row', 'an ordinary buffer has no marker but keeps the mode icon',
     () => {
       let c, i

       c = cells(mbuf(3, 'a.js', 'javascript'))
       equal(c[ 0 ].textContent, '')
       i = c[ 2 ].querySelector('img')
       equal(i.getAttribute('src'), 'img/javascript.svg')
     })

test('row', 'the name and path cells stay where open reads them',
     () => {
       let c

       c = cells(mbuf(4, 'a.js', 'javascript'))
       equal(c[ 3 ].className, 'buffers-mode')
       equal(c[ 4 ].className, 'buffers-name')
       equal(c[ 4 ].dataset.id, '4')
       equal(c[ 5 ].className, 'buffers-path')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[ 0 ],
                                                           () => group[ 1 ].forEach(t => globalThis.it(t.name,
                                                                                                       t.cb))))
