import { equal } from 'node:assert/strict'

import * as Bred from '../js/bred.mjs'
import * as Cmd from '../js/cmd.mjs'
import * as Rich from '../ext/rich/rich.mjs'
import { fileBuf, setBuf, setupPanes } from './pane-helpers.mjs'

// A Rich heading gets `data-target` from its text, and an internal markdown link
// to it carries that same text in its `#...` href. The `open externally` command
// built `[data-target="..."]` by interpolating the fragment raw, so a heading
// with a double quote (or a backslash) made the selector invalid and
// querySelector threw a DOMException instead of scrolling to the heading.

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

async function setup
(md) {
  let panes, w

  panes = setupPanes()
  Bred.initCmds()
  await setBuf(panes.pA, fileBuf('rich-anchor.md'))
  panes.pA.focus()
  w = globalThis.document.createElement('div')
  w.append(...Rich._internals.parse(md).map(Rich._internals.render))
  panes.pA.view.ele.append(w)
  return { pane: panes.pA,
           w,
           heading: w.querySelector('.rich-h'),
           link: w.querySelector('.rich-a') }
}

test('rich anchor', 'an internal link to a quoted heading scrolls instead of throwing',
     async () => {
       let err, scrolled, s

       s = await setup('# Section "x\n\n[go](#section-"x)\n')
       equal(s.link?.dataset?.url, '#section-"x', 'the link keeps the quoted fragment')
       equal(s.heading?.dataset?.target, 'section-"x', 'the heading carries the quoted target')
       scrolled = 0
       s.heading.scrollIntoView = () => scrolled += 1
       err = undefined
       try {
         Cmd.run('open externally', s.pane.buf, 1,
                 { e: { target: s.link, preventDefault: () => {} } })
       }
       catch (e) {
         err = e
       }
       equal(err, undefined, 'open externally threw: ' + (err?.message || ''))
       equal(scrolled, 1, 'the heading was scrolled into view')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
