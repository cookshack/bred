import { equal } from 'node:assert/strict'

import * as Dir from '../js/dir.mjs'
import * as Pane from '../js/Pane.mjs'
import * as Scroll from '../js/scroll.mjs'
import { setupPanes, wait, waitFor } from './pane-helpers.mjs'

// A dir listing is the one place in the app that used the browser's own
// `title=` bubble instead of Bred's hover view. The two sites are the entry's
// name -- which is `text-overflow: ellipsis`, so the bubble was how a clipped
// name could be read at all -- and the destination of a symlink, which is only
// shown there. Bred's rule (`AGENTS.md`, "Hover text") is `data-hover` or the
// command's name from `data-run`; a `title` draws a bubble that does not match
// the app and cannot be styled with the theme.
//
// So the assertion is the attribute, not a screenshot: the name carries its
// full text as `data-hover` and no `title`, and the symlink destination does
// the same. `data-run` stays on the name, because it is still the click.

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

// The Dir mode and the option watcher are initialised at module load, before
// any test runs, the way test/dir-up.mjs does it: `Dir.init` declares the
// `dir.*` options, and a shared process whose option table gains them in the
// middle of a run sorts them ahead of another file's own names.
Scroll.init()
Dir.init()

function mockTron
() {
  let entries

  entries = [ { name: 'a-name-long-enough-to-be-clipped-by-the-column.txt',
                stat: { mode: 0o100644, size: 1, mtimeMs: 1 },
                hidden: 0,
                bak: 0 },
              { name: 'link',
                stat: { mode: 0o120777,
                        size: 2,
                        mtimeMs: 2,
                        link: 1,
                        target: '/some/other/place/with/a/long/path.txt',
                        linkDest: '/some/other/place/with/a/long/path.txt' },
                hidden: 0,
                bak: 0 } ]

  globalThis.tron.cmd = async name => (name == 'dir.get' ? 'dir-get-ch' : { err: 0, ch: 0 })
  globalThis.tron.receive = (ch, cb) => (ch == 'dir-get-ch' ? cb({ err: 0, data: entries }) : cb({ err: 0 }))
  globalThis.tron.on = () => () => {}
  globalThis.tron.acmd = async () => ({})
  globalThis.tron.cmd1 = () => {}
}

// Open `path` as a real Dir buffer in the current pane, the way the UI does, so
// the listing under test is the one `fill` built and not a fake.
async function openDir
(path) {
  let p

  setupPanes()
  mockTron()
  p = Pane.current()
  Dir.add(p, path)
  await waitFor(() => (p.buf?.mode?.key == 'dir') ? 1 : 0, 3000)
  await wait(50)
  return p
}

test('hover', 'a dir entry name hovers with its full text, not a title bubble',
     async () => {
       let el, p

       p = await openDir('/tmp/probe')
       el = p.view.ele.querySelector('.dir-name[data-name="a-name-long-enough-to-be-clipped-by-the-column.txt"]')
       equal(el ? 1 : 0, 1, 'the listing did not render the entry, so there is nothing to hover')
       equal(el.hasAttribute('title') ? 1 : 0, 0,
             'the name carries title=, so the browser draws its own bubble')
       equal(el.getAttribute('data-hover'),
             'a-name-long-enough-to-be-clipped-by-the-column.txt',
             'the name does not carry its full text as data-hover')
       equal(el.getAttribute('data-run'), 'open link',
             'the name stopped being the click that opens the entry')
     })

test('hover', 'a symlink destination hovers with the target, not a title bubble',
     async () => {
       let el, p

       p = await openDir('/tmp/probe')
       el = p.view.ele.querySelector('.dir-link-dest')
       equal(el ? 1 : 0, 1, 'the listing did not render the symlink destination')
       equal(el.hasAttribute('title') ? 1 : 0, 0,
             'the symlink destination carries title=, so the browser draws its own bubble')
       equal(el.getAttribute('data-hover'), '/some/other/place/with/a/long/path.txt',
             'the symlink destination does not carry its target as data-hover')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[ 0 ],
                                                           () => group[ 1 ].forEach(t => globalThis.it(t.name, t.cb))))
