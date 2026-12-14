import { equal } from 'node:assert/strict'
import Fs from 'node:fs'

import * as About from '../js/about.mjs'
import * as Area from '../js/Area.mjs'
import * as Buf from '../js/Buf.mjs'
import * as Cmd from '../js/cmd.mjs'
import * as DirCommon from '../js/dir-common.mjs'
import * as DirOps from '../js/dir-ops.mjs'
import * as Ed from '../js/ed.mjs'
import * as Mode from '../js/mode.mjs'
import * as Open from '../js/open.mjs'
import * as Pane from '../js/Pane.mjs'
import * as Prompt from '../js/prompt.mjs'
import * as Vc from '../js/vc.mjs'
import * as Win from '../js/win.mjs'
import { divCl } from '../js/dom.mjs'
import { setupPanes, setBuf, waitFor, wait } from './pane-helpers.mjs'

// Make Dir asked for a name the way every other prompt used to: a float in the
// `bred-float` area that took the pane's buffer, so the directory you were
// looking at disappeared behind the question. A prompt nests in the pane and
// leaves the buffer alone whether or not it has something to show under the
// line; a list (`under`) travels with it, below the row, and is why the marked
// dir-ops prompts used to float. Make Dir and the single-entry Copy, Rename and
// Link have nothing to show, and the marked Copy, Move, Chmod and Delete show
// the files they act on, so all of them nest. The rule is not a Dir one: any
// prompt that asks a question belongs in the pane, wherever it is opened from.

// vc.mjs adds the log modes and their search commands on init, and a suite that
// runs this file alone has not initialised them.
if (Mode.get('VC Log') == undefined)
  Vc.init()

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

// The declaration blocks of `selector`, in source order, so a later rule
// overrides an earlier one exactly as the browser would.
function blocks
(source, selector) {
  let found, re, m

  found = []
  re = /([^{}]+)\{([^{}]*)\}/g
  while ((m = re.exec(source.replace(/\/\*[\s\S]*?\*\//g, ''))))
    if (m[ 1 ].split(',').map(s => s.replace(/\s+/g, ' ').trim()).includes(selector))
      found.push(m[ 2 ])
  return found
}

// The value of `prop` for `selector`, last declaration winning.
function value
(source, selector, prop) {
  let decls, i

  decls = blocks(source, selector).join(';')
  i = decls.split(';').length - 1
  while (i >= 0) {
    let one, colon

    one = decls.split(';')[ i ].trim()
    colon = one.indexOf(':')
    if ((colon > 0) && (one.slice(0, colon).trim() == prop))
      return one.slice(colon + 1).trim()
    i -= 1
  }
  return undefined
}

function nestOf
(p) {
  let nest, v

  nest = p.buf.vars('prompt').nest
  v = p.view
  return { nest,
           container: v?.ele?.querySelector('.bred-prompt-ask-nest-w'),
           promptView: nest ? v?.nestedViews?.find(nv => nv.buf == nest.promptBuf) : 0 }
}

function prompted
() {
  let p, vars

  p = Pane.current()
  vars = p.buf.vars('prompt')
  return (vars.nest && vars.nest.promptBuf) ? 1 : (vars.run ? 1 : 0)
}

// Either shape counts as "the prompt opened": the fixed one nests the prompt in
// the pane, the base one replaces the buffer with the float.
async function expectNested
(before) {
  let after, float, p, w

  await waitFor(prompted, 3000)
  await wait(100)

  p = Pane.current()
  after = nestOf(p)
  float = Area.getByName(Win.current(), 'bred-float')
  w = after.container

  equal(p.buf == before, true,
        'the pane kept its buffer: the prompt was ' + p.buf.name)
  equal(float ? 1 : 0, 0, 'the prompt went to a float area')
  equal(w ? 1 : 0, 1, 'the prompt has no nested container')
  equal(w && w.classList.contains('retracted') ? 1 : 0, 0,
        'the nested container is still retracted')
  equal(after.promptView?.ed ? 1 : 0, 1,
        'the prompt buffer is not a view nested in the pane')
  return after
}

// The Dir pane the single-entry prompts act on: a real pane with a dir, and
// the elementFromPoint mock DirCommon.current reads.
function dirPane
() {
  let panes

  panes = setupPanes()
  Object.defineProperty(panes.pB, 'dir', { value: '/here', configurable: 1 })
  globalThis.document.elementFromPoint = () => ({ dataset: { path: '/here/a.txt', name: 'a.txt', type: 'f' } })
  return panes
}

test('nest', 'make dir asks in the pane instead of replacing its buffer',
     async () => {
       let after, before, float, p, w

       setupPanes()
       Open.init()
       before = Pane.current().buf
       Cmd.run('make dir')
       // Either shape counts as "the prompt opened": the fixed one nests the
       // prompt in the pane, the base one replaces the buffer with the float.
       await waitFor(prompted, 3000)
       await wait(100)

       p = Pane.current()
       after = nestOf(p)
       float = Area.getByName(Win.current(), 'bred-float')
       w = after.container

       equal(p.buf == before, true,
             'the pane kept its buffer: the prompt was ' + p.buf.name)
       equal(float ? 1 : 0, 0, 'the prompt went to a float area')
       equal(w ? 1 : 0, 1, 'the prompt has no nested container')
       equal(w && w.classList.contains('retracted') ? 1 : 0, 0,
             'the nested container is still retracted')
       equal(after.promptView?.ed ? 1 : 0, 1,
             'the prompt buffer is not a view nested in the pane')

       Cmd.run('cancel', after.nest.promptBuf)
     })

// Chmod asks for a mode the same way Make Dir asked for a name: one string, so
// it belongs in the pane and must leave the directory listing in place. The
// marked-file variant lists the files it will change through `under`, which is
// carried into the nested prompt the same way.
test('nest', 'chmod asks in the pane instead of replacing its buffer',
     async () => {
       let after, before, float, p, panes, w

       panes = setupPanes()
       Object.defineProperty(panes.pB, 'dir', { value: '/here', configurable: 1 })
       // DirCommon.current reads the entry under point; this is the mock the
       // dir-ops tests use.
       globalThis.document.elementFromPoint = () => ({ dataset: { path: '/here/mydir/',
                                                                  name: 'mydir',
                                                                  type: 'd' } })
       before = Pane.current().buf
       DirOps.chmod()
       // Either shape counts as "the prompt opened": the fixed one nests the
       // prompt in the pane, the base one replaces the buffer with the float.
       await waitFor(prompted, 3000)
       await wait(100)

       p = Pane.current()
       after = nestOf(p)
       float = Area.getByName(Win.current(), 'bred-float')
       w = after.container

       equal(p.buf == before, true,
             'the pane kept its buffer: the prompt was ' + p.buf.name)
       equal(float ? 1 : 0, 0, 'the prompt went to a float area')
       equal(w ? 1 : 0, 1, 'the prompt has no nested container')
       equal(w && w.classList.contains('retracted') ? 1 : 0, 0,
             'the nested container is still retracted')
       equal(after.promptView?.ed ? 1 : 0, 1,
             'the prompt buffer is not a view nested in the pane')

       Cmd.run('cancel', after.nest.promptBuf)
     })

// Delete asks a yes/no question about the entry under point, so it belongs in
// the pane for the reason Chmod does: its float replaced the listing with the
// question. The marked-files variant questions the files you marked in that same
// listing and lists them through `under`, so it nests too, and so does the
// ENOTEMPTY confirm it raises (that one names the dirs in the same list).
test('nest', 'delete asks in the pane instead of replacing its buffer',
     async () => {
       let before, confirm, float, p

       dirPane()
       before = Pane.current().buf
       DirOps.del()

       // Either shape counts as "the question opened": the fixed one puts a
       // confirm row in the pane, the base one a float in `bred-float`.
       await waitFor(() => {
                       let cur

                       cur = Pane.current()
                       return ((cur?.view?.ele?.querySelector('.bred-confirm-w') ? 1 : 0)
                               || (Area.getByName(Win.current(), 'bred-float') ? 1 : 0))
                     }, 3000)
       await wait(100)

       p = Pane.current()
       float = Area.getByName(Win.current(), 'bred-float')
       confirm = before.views.find(v => v.ele)?.ele?.querySelector('.bred-confirm-w')

       equal(float ? 1 : 0, 0, 'the prompt went to a float area')
       equal(p.buf == before, true, 'the pane kept its buffer: the prompt was ' + p.buf?.name)
       equal(confirm ? 1 : 0, 1, 'the prompt has no confirm row in the pane')

       if (p.buf?.vars('prompt')?.confirm)
         Cmd.run('nested cancel', p.buf)
       else
         Cmd.run('close demand')
     })

// The same shape as Chmod: one string, nothing to show under the line. Copy,
// Rename and Link each try to show a file list only through their marked-file
// variant, so their single-entry prompts must not hide the listing either.
test('nest', 'copy file asks in the pane instead of replacing its buffer',
     async () => {
       let after, before

       dirPane()
       before = Pane.current().buf
       DirOps.copy()
       after = await expectNested(before)

       Cmd.run('cancel', after.nest.promptBuf)
     })

test('nest', 'rename asks in the pane instead of replacing its buffer',
     async () => {
       let after, before

       dirPane()
       before = Pane.current().buf
       DirOps.rename()
       after = await expectNested(before)

       Cmd.run('cancel', after.nest.promptBuf)
     })

test('nest', 'link asks in the pane instead of replacing its buffer',
     async () => {
       let after, before

       dirPane()
       before = Pane.current().buf
       DirOps.link()
       after = await expectNested(before)

       Cmd.run('cancel', after.nest.promptBuf)
     })

// The same rule outside Dir: JS Expr asks for one string and has nothing to show
// under it, so it belongs in the pane and must leave the buffer you were reading
// in place. Its prompt used to open as a float, replacing that buffer.
test('nest', 'js expr asks in the pane instead of replacing its buffer',
     async () => {
       let after, before

       setupPanes()
       before = Pane.current().buf
       Cmd.run('js')
       after = await expectNested(before)

       Cmd.run('cancel', after.nest.promptBuf)
     })

// C-h w is that shape too: one word, nothing under the line. It is pressed while
// reading a file, and its float prompt used to replace the file with the
// question.
test('nest', 'describe word asks in the pane instead of replacing its buffer',
     async () => {
       let after, before

       setupPanes()
       About.initDescribeWord()
       before = Pane.current().buf
       Cmd.run('describe word')
       after = await expectNested(before)

       Cmd.run('cancel', after.nest.promptBuf)
     })

// VC Log Search asks for one string and has nothing to show under it, so it
// belongs in the pane too. It is opened with C-x v S while reading a log, and
// the float used to replace that log with the question.
test('nest', 'vc log search asks in the pane instead of replacing the log',
     async () => {
       let after, before

       setupPanes()
       before = Pane.current().buf
       Cmd.run('vc log search')
       after = await expectNested(before)

       Cmd.run('cancel', after.nest.promptBuf)
     })

test('nest', 'vc log one-line search asks in the pane instead of replacing the log',
     async () => {
       let after, before

       setupPanes()
       before = Pane.current().buf
       Cmd.run('vc log search one-line')
       after = await expectNested(before)

       Cmd.run('cancel', after.nest.promptBuf)
     })

// A yes/no with nothing under the line belongs in the pane like a one-string
// prompt does. The float form takes the whole pane, so the assertions read the
// buffer that was there before the question, not Pane.current().
async function expectConfirmInPane
(before) {
  let confirm, float, p

  await waitFor(() => {
                  let cur

                  cur = Pane.current()
                  return ((cur?.view?.ele?.querySelector('.bred-confirm-w') ? 1 : 0)
                          || (Area.getByName(Win.current(), 'bred-float') ? 1 : 0))
                }, 3000)
  await wait(100)

  p = Pane.current()
  float = Area.getByName(Win.current(), 'bred-float')
  confirm = before.views.find(v => v.ele)?.ele?.querySelector('.bred-confirm-w')

  equal(float ? 1 : 0, 0, 'the prompt went to a float area')
  equal(p?.buf == before, true, 'the pane kept its buffer: the prompt was ' + p?.buf?.name)
  equal(confirm ? 1 : 0, 1, 'the prompt has no confirm row in the pane')

  return p
}

function cancelConfirm
(p) {
  if (p?.buf?.vars('prompt')?.confirm)
    Cmd.run('nested cancel', p.buf)
  else
    Cmd.run('close demand')
}

// C-x v r resets the git dir after a yes/no with nothing to show under it, so
// it nests; its float used to replace the log with the question.
test('nest', 'vc reset asks in the pane instead of replacing the log',
     async () => {
       let before, p

       setupPanes()
       before = Pane.current().buf
       Cmd.run('vc reset')
       p = await expectConfirmInPane(before)
       cancelConfirm(p)
     })

// The hub's d (mark done) is the same shape: a question about the notification
// under point, with nothing to list under it, so the list stays visible.
test('nest', 'vc hub mark done asks in the pane instead of replacing the list',
     async () => {
       let before, hub, p

       setupPanes()
       hub = Buf.add('Vc Hub', 'Vc Hub', Ed.divW('/tmp', 'vc-hub'), '/tmp',
                     { vars: { hub: { threadIds: [ 1 ],
                                      rows: [ { type: 'PullRequest', url: 'u' } ] } } })
       await setBuf(Pane.current(), hub)
       before = hub
       Cmd.run('mark done', hub)
       p = await expectConfirmInPane(before)
       cancelConfirm(p)
     })

// The confirm's `under` was appended as another child of `.bred-confirm-w`,
// which is a single-line flex row (`display: flex`, no wrap). So the mounts grid
// in the session-open dialog drew as a fourth item *beside* the yes/no/cancel
// buttons, a grid's width away from the question it answers, instead of below
// the row the way the float prompt's `under` sits below its line.
//
// Measured in Chromium with this sheet, the real `.bred-confirm-w` markup and
// `ext/code/code.css` at 900x400: the grid's left edge was 480px and its top
// 8px, level with the buttons. A happy-dom element resolves no flex layout, so
// the pin is the two declarations that produce it -- the bar wraps, and the
// `under` wrapper claims the full line -- plus the wrapper's presence, since a
// rule for a class nothing writes would dress nothing.
test('nest', 'a confirm with an under list puts it below the row, not beside it',
     async () => {
       let buf, css, under, w

       css = Fs.readFileSync(new URL('../css/bred.css', import.meta.url), 'utf8')
       setupPanes()
       buf = Buf.add('a.txt', 'ed', Ed.divW('/tmp', 'a.txt'), '/tmp', { file: 'a.txt' })
       await setBuf(Pane.current(), buf)

       Prompt.yn('Open session in /tmp?',
                 { nest: 1,
                   under: () => divCl('the-under') },
                 () => {})
       await wait(20)

       w = buf.views.find(v => v.ele)?.ele?.querySelector('.bred-confirm-w')
       under = w?.querySelector(':scope > .bred-confirm-under')

       equal(under ? 1 : 0, 1, 'the under list is not wrapped in its own line')
       equal(under?.querySelector('.the-under') ? 1 : 0, 1, 'the under list went missing')
       equal(value(css, '.bred-confirm-w', 'flex-wrap'),
             'wrap',
             'the bar is one nowrap flex row, so `under` is laid out beside the buttons')
       equal(value(css, '.bred-confirm-under', 'width'),
             '100%',
             'the under wrapper does not claim a line of its own, so wrapping alone ' +
             'would leave it sharing the row')
       equal(under?.parentElement == w, true, 'the under wrapper is not in the confirm row')

       Cmd.run('nested cancel', buf)
     })

// `spec.under` is the list a prompt has to show below its line: the float path
// appends it under the row, and the confirm path appends it under the buttons.
// The nested ask filled `.bred-prompt-under` only for `spec.suggest` and cleared
// it otherwise, so a caller that nested and passed `under` showed nothing -- the
// prompt asked its question over a list nobody could see. `yn` and `ask` take
// the same spec; this is the half `ask` never did.
test('nest', 'a nested ask shows the under list it was given',
     async () => {
       let buf, under

       setupPanes()
       buf = Buf.add('a.txt', 'ed', Ed.divW('/tmp', 'a.txt'), '/tmp', { file: 'a.txt' })
       await setBuf(Pane.current(), buf)

       Prompt.ask({ text: 'Update mode of these files',
                    nest: 1,
                    under: () => divCl('the-under', 'a.txt') },
                  () => {})
       await wait(20)

       under = buf.views.find(v => v.ele)?.ele?.querySelector('.bred-prompt-under')

       equal(under?.querySelector('.the-under') ? 1 : 0, 1,
             'the under list did not reach the nested prompt')
       equal(under?.textContent, 'a.txt', 'the under list is not the one given')

       Cmd.run('cancel', buf)
     })

// Chmod on marked files is the same question as Chmod on one entry, with the
// files it will change listed under it. The listing is why its prompt stayed a
// float: it had something to show, and a nested ask dropped it. With the list
// carried, marking files and asking for a mode must leave the directory listing
// you marked them in on screen, like every other Dir prompt that asks one string.
function markOn
(p, names) {
  let marked

  marked = DirCommon.getMarked(p.buf)
  names.forEach(name => marked.add(name, 'f'))
}

test('nest', 'marked-file chmod asks in the pane with the files it will change',
     async () => {
       let after, before, float, p, panes, under

       panes = dirPane()
       markOn(panes.pB, [ 'a.txt', 'b.txt' ])
       before = Pane.current().buf
       DirOps.chmod()

       await waitFor(prompted, 3000)
       await wait(100)

       p = Pane.current()
       after = nestOf(p)
       float = Area.getByName(Win.current(), 'bred-float')
       under = after.promptView?.ele?.querySelector('.bred-prompt-under')

       equal(p.buf == before, true,
             'the pane kept its buffer: the prompt was ' + p.buf?.name)
       equal(float ? 1 : 0, 0, 'the prompt went to a float area, replacing the listing')
       equal(after.promptView?.ed ? 1 : 0, 1,
             'the prompt buffer is not a view nested in the pane')
       equal(under?.querySelector('.float-files') ? 1 : 0, 1,
             'the files it will change are not under the prompt')
       equal(under?.textContent.includes('b.txt'), true,
             'the file list under the prompt does not name the marked file')

       Cmd.run('cancel', after.nest.promptBuf)
     })

// Copy and Move on marked files are the same question as Chmod's marked
// variant: the listing you marked them in is the thing the prompt is about, and
// the files it will copy or move are what it shows under the line.
test('nest', 'marked-file copy asks in the pane with the files it will copy',
     async () => {
       let after, before, float, p, panes, under

       panes = dirPane()
       markOn(panes.pB, [ 'a.txt', 'b.txt' ])
       before = Pane.current().buf
       DirOps.copy()

       await waitFor(prompted, 3000)
       await wait(100)

       p = Pane.current()
       after = nestOf(p)
       float = Area.getByName(Win.current(), 'bred-float')
       under = after.promptView?.ele?.querySelector('.bred-prompt-under')

       equal(p.buf == before, true,
             'the pane kept its buffer: the prompt was ' + p.buf?.name)
       equal(float ? 1 : 0, 0, 'the prompt went to a float area, replacing the listing')
       equal(after.promptView?.ed ? 1 : 0, 1,
             'the prompt buffer is not a view nested in the pane')
       equal(under?.querySelector('.float-files') ? 1 : 0, 1,
             'the files it will copy are not under the prompt')
       equal(under?.textContent.includes('b.txt'), true,
             'the file list under the prompt does not name the marked file')

       Cmd.run('cancel', after.nest.promptBuf)
     })

test('nest', 'marked-file move asks in the pane with the files it will move',
     async () => {
       let after, before, float, p, panes, under

       panes = dirPane()
       markOn(panes.pB, [ 'a.txt', 'b.txt' ])
       before = Pane.current().buf
       DirOps.rename()

       await waitFor(prompted, 3000)
       await wait(100)

       p = Pane.current()
       after = nestOf(p)
       float = Area.getByName(Win.current(), 'bred-float')
       under = after.promptView?.ele?.querySelector('.bred-prompt-under')

       equal(p.buf == before, true,
             'the pane kept its buffer: the prompt was ' + p.buf?.name)
       equal(float ? 1 : 0, 0, 'the prompt went to a float area, replacing the listing')
       equal(after.promptView?.ed ? 1 : 0, 1,
             'the prompt buffer is not a view nested in the pane')
       equal(under?.querySelector('.float-files') ? 1 : 0, 1,
             'the files it will move are not under the prompt')
       equal(under?.textContent.includes('b.txt'), true,
             'the file list under the prompt does not name the marked file')

       Cmd.run('cancel', after.nest.promptBuf)
     })

// A delete is the question that must not hide its own evidence: the files it
// will remove are the ones marked in the listing the confirm used to replace.
test('nest', 'marked-file delete asks in the pane with the files it will delete',
     async () => {
       let before, confirm, float, p, panes, under

       panes = dirPane()
       markOn(panes.pB, [ 'a.txt', 'b.txt' ])
       before = Pane.current().buf
       DirOps.del()

       await waitFor(() => {
                       let cur

                       cur = Pane.current()
                       return ((cur?.view?.ele?.querySelector('.bred-confirm-w') ? 1 : 0)
                               || (Area.getByName(Win.current(), 'bred-float') ? 1 : 0))
                     }, 3000)
       await wait(100)

       p = Pane.current()
       float = Area.getByName(Win.current(), 'bred-float')
       confirm = before.views.find(v => v.ele)?.ele?.querySelector('.bred-confirm-w')
       under = confirm?.querySelector('.bred-confirm-under')

       equal(float ? 1 : 0, 0, 'the confirm went to a float area, replacing the listing')
       equal(p.buf == before, true,
             'the pane kept its buffer: the confirm was ' + p.buf?.name)
       equal(confirm ? 1 : 0, 1, 'the confirm row is not in the pane')
       equal(under?.querySelector('.float-files') ? 1 : 0, 1,
             'the files it will delete are not under the confirm')
       equal(under?.textContent.includes('b.txt'), true,
             'the file list under the confirm does not name the marked file')

       if (p.buf?.vars('prompt')?.confirm)
         Cmd.run('nested cancel', p.buf)
       else
         Cmd.run('close demand')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
