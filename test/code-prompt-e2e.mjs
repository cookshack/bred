import { equal } from 'node:assert/strict'
import Fs from 'node:fs'
import * as Assist from '../ext/assist/assist.mjs'
import * as Buf from '../js/Buf.mjs'
import * as Area from '../js/Area.mjs'
import * as Cmd from '../js/cmd.mjs'
import * as Tab from '../js/tab.mjs'
import * as Code from '../ext/code/code.mjs'
import * as CodePrompt from '../ext/code/prompt.mjs'
import * as Bred from '../js/bred.mjs'
import * as Css from '../js/css.mjs'
import * as Cut from '../js/cut.mjs'
import * as Em from '../js/Em.mjs'
import * as Mess from '../js/mess.mjs'
import * as Mode from '../js/mode.mjs'
import * as Pane from '../js/Pane.mjs'
import * as Scib from '../js/scib.mjs'
import * as Sessions from '../ext/code/sessions.mjs'
import * as Prompt from '../js/prompt.mjs'
import * as Ui from '../ext/code/ui.mjs'
import * as View from '../js/view.mjs'
import * as Fake from './fake-oc.mjs'
import { setupDom } from './dom-help.mjs'
import { fileBuf, setBuf, setupPanes, wait, waitFor } from './pane-helpers.mjs'

let inited, saved, tests, assistInited

// The assist extension is only loaded in the real app, so the tests that need
// it bring it up themselves. View.init has to run first: it creates the focus
// listener set that Assist.init subscribes to.
function assistInit
() {
  View.init()
  Assist.init()
  assistInited = 1
}

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// bred.mjs registers this, and the harness does not load it. Choosing a row
// runs `close demand` before the callback, so a test that picks needs it.
Cmd.add('close demand', () => Prompt.close())

// setupPanes swaps in happy-dom and a fake tron; save the globals so other
// test files that run later keep the ones they installed at load time
let codeOpts, globalKeys

codeOpts = 'code.agent code.model.agent code.provider.agent code.variant.agent code.key'.split(' ')
globalKeys = 'bred bredWin tron document window navigator Element HTMLElement HTMLDocument Node NodeFilter Text DocumentFragment Comment Event CustomEvent DOMRect getComputedStyle requestAnimationFrame cancelAnimationFrame ResizeObserver MutationObserver IntersectionObserver getSelection FileReader Blob URL'.split(' ')

function saveGlobals
() {
  saved = {}
  globalKeys.forEach(k => saved[k] = globalThis[k])
}

function restoreGlobal
(k) {
  try {
    globalThis[k] = saved[k]
  }
  catch {
  }
}

function rmCodeOpt
(opt, k) {
  delete opt.values[k]
  delete opt.types[k]
}

function restoreGlobals
() {
  let opt

  // the assist extension is only brought up by the tests that need it, and its
  // listeners and timers read the shared state these tests replace, so take it
  // down before the globals go back
  if (assistInited) {
    Assist.free()
    assistInited = 0
  }

  globalKeys.forEach(restoreGlobal)

  // Code.init declares these on the shared opt; undo so later files see defaults
  opt = globalThis.bred?._shared?.()?.opt
  if (opt)
    codeOpts.forEach(k => rmCodeOpt(opt, k))
}

async function setup
() {
  let buf, panes

  panes = setupPanes()
  if (inited == 0) {
    Code.init()
    inited = 1
  }
  buf = Buf.add('CO /tmp', 'code', Ui.divW('/tmp', 'build'), '/tmp')
  await setBuf(panes.pB, buf)
  CodePrompt.nestBuf(buf)
  return { panes, buf }
}

async function setupStart
() {
  let mo, panes

  panes = setupPanes()
  if (inited == 0) {
    Code.init()
    inited = 1
  }
  // the markdown lang loads async via tron, which the harness doesn't provide,
  // so the mode here is a stub. openPrompt sets a placeholder, which needs it.
  mo = Mode.getOrAdd('markdown')
  mo.setPlaceholder = mo.setPlaceholder || (() => {})
  // boot views must finish before code startup, else a late callback re-points
  // the pane's view and the bury below closes the wrong view
  await waitFor(() => panes.pA.view?.ready && panes.pB.view?.ready)
  return { panes }
}

// A code buf whose prompt can be opened: the boot views must be ready first,
// else their late callbacks re-point the pane and the prompt lands elsewhere.
async function setupPrompt
() {
  let buf, mo, panes

  panes = setupPanes()
  if (inited == 0) {
    Code.init()
    inited = 1
  }
  await waitFor(() => panes.pA.view?.ready && panes.pB.view?.ready)
  // the markdown lang loads async via tron, which the harness doesn't provide,
  // so the mode here is a stub. openPrompt sets a placeholder, which needs it.
  mo = Mode.getOrAdd('markdown')
  mo.setPlaceholder = mo.setPlaceholder || (() => {})
  buf = Buf.add('CO /tmp', 'code', Ui.divW('/tmp', 'build'), '/tmp')
  // a started session with a model, so the prompt can be opened without a client
  buf.vars('code').sessionID = 'ses-highlight'
  buf.vars('code').provider = 'goat'
  buf.vars('code').model = 'test-model'
  await setBuf(panes.pB, buf)
  CodePrompt.nestBuf(buf)
  return { panes, buf }
}

// A fresh tab with support frames beside frame1, where a sidebar lives. The
// boot pane setupPanes built is a single frame tab, so this one has to be made
// here, with the same main area.
function sidebarTab
() {
  let area, boot, tab

  boot = Buf.add('sideboot', 'div', globalThis.document.createElement('div'), '/tmp')
  area = Area.getByName(globalThis.bredWin, 'bred-main')
  tab = Tab.add(area, { buf: boot })
  tab.frameRight.expand()
  // the harness win stub has no frame1; the app's is the main area's current
  // tab, which is what a sidebar's viewInit reads
  Object.defineProperty(globalThis.bredWin, 'frame1',
                        { configurable: 1,
                          get: () => Tab.current(area)?.frame1 })
  return tab
}

function nestIds
(view) {
  return [ ...view.ele.querySelectorAll('[data-bred-nested-buf-id]') ]
    .map(e => e.dataset.bredNestedBufId)
}

function yellsSince
(n) {
  return Mess.messages().slice(n).filter(m => m.type == 'yell').map(m => m.text)
}

// The agent colour is one css rule, and these tests have no style engine, so
// take that rule's selector and check it against the app's own dom.
function agentColourSelector
() {
  let blocks, css, rule

  css = Fs.readFileSync(new URL('../ext/code/code.css', import.meta.url), 'utf8')
  blocks = css.match(/\.[^{}]*\.code-agent[^{}]*\{[^}]*\}/g) || []
  rule = blocks.find(b => b.includes('var(--clr-nb3)'))
  return rule ? rule.slice(0, rule.indexOf('{')).trim() : 0
}

// One view's transcript, so the create-vs-append decision can be checked
// against two views that disagree about what they already hold.
function fakeOut
(dom, blockText) {
  let box, w, wrapper

  wrapper = dom.createElement('div')
  w = dom.createElement('div')
  w.className = 'code-w'
  box = dom.createElement('div')
  box.className = 'code-out code-out-main'
  w.appendChild(box)
  wrapper.appendChild(w)
  if (blockText) {
    let el, textEl

    el = dom.createElement('div')
    el.className = 'code-msg code-msg-thinking'
    el.setAttribute('data-partid', 'p1')
    textEl = dom.createElement('div')
    textEl.className = 'code-msg-text'
    textEl.textContent = blockText
    el.appendChild(textEl)
    box.appendChild(el)
  }
  return { w, box, view: { eleOrReserved: wrapper } }
}

function fakeThinkBuf
(views) {
  let state

  state = { code: { curMessageID: 'm1' } }
  return { views: views.map(v => v.view),
           anyView: () => views[0].view,
           vars: () => state }
}

// A thinking block for `partID` in one live view's transcript, with no
// assistant element to go with it: the shape a re-render leaves.
function plantThinking
(view, partID, text) {
  let doc, el, textEl

  doc = globalThis.document
  el = doc.createElement('div')
  el.className = 'code-msg code-msg-thinking'
  el.setAttribute('data-partid', partID)
  textEl = doc.createElement('div')
  textEl.className = 'code-msg-text'
  textEl.textContent = text
  el.appendChild(textEl)
  view.ele.querySelector('.code-out-main').appendChild(el)
}

// Put the buf in the other pane from a different window: a view there starts
// empty, because content is only copied within one window.
async function openElsewhere
(panes, buf) {
  let win

  win = globalThis.bredWin
  globalThis.bredWin = { other: 1 }
  try {
    await setBuf(panes.pA, buf)
  }
  finally {
    globalThis.bredWin = win
  }
}

tests = {}
inited = 0

test('viewCopy', 'transient prompt is not copied into the code prompt',
     async () => {
       let buf, codeId, panes, scibId, vA

       ({ panes, buf } = await setup())
       Scib.scib()
       await waitFor(() => buf.vars('prompt')?.nest?.promptBuf?.views[0]?.ed)
       codeId = String(buf.vars('code').promptBuf.id)
       scibId = String(buf.vars('prompt').nest.promptBuf.id)

       await setBuf(panes.pA, buf)
       await wait(50)
       vA = panes.pA.view

       equal(nestIds(vA).includes(codeId), true, 'code prompt must be nested in the copied view')
       equal(nestIds(vA).includes(scibId), false, 'transient prompt must not be copied')
       equal(vA.ele.querySelector('.code-prompt-w [data-bred-nested-buf-id="' + scibId + '"]') == null,
             true,
             'transient prompt must not be inside the code prompt')
     })

test('viewCopy', 'expanding the copied prompt shows no leftover',
     async () => {
       let buf, codeId, cw, nested, panes, vA

       ({ panes, buf } = await setup())
       Scib.scib()
       await waitFor(() => buf.vars('prompt')?.nest?.promptBuf?.views[0]?.ed)
       codeId = String(buf.vars('code').promptBuf.id)

       await setBuf(panes.pA, buf)
       await wait(50)
       vA = panes.pA.view
       cw = vA.ele.querySelector('.code-prompt-w')
       Css.expand(cw)

       nested = cw.querySelectorAll('[data-bred-nested-buf-id]')
       equal(nested.length, 1, 'only the code prompt is nested')
       equal(nested[0].dataset.bredNestedBufId, codeId)
       equal(cw.textContent.includes('Shell Command in'), false, 'no stale shell prompt text')
     })

test('startup', 'burying before the prompt appears still yields a usable prompt',
     async () => {
       let orig, panes, started

       function patchedSetBuf
       (b, spec, cb) {
         if (b?.mode?.key == 'code')
           started = b
         return orig(b, spec, cb)
       }

       ({ panes } = await setupStart())

       orig = panes.pB.setBuf.bind(panes.pB)
       panes.pB.setBuf = patchedSetBuf
       try {
         Cmd.run('code')
         await waitFor(() => started && started.views[0]?.ele)

         // bury before the prompt has been answered
         await setBuf(panes.pB, fileBuf('x.txt'))
         equal(started.views[0].ele, undefined, 'code view must be closed while buried')

         // returning to the buffer must show a usable prompt
         await setBuf(panes.pB, started)
         await wait(50)

         equal(started.vars('code').deferSpawn, 1, 'the spawn waits for the first prompt')
         equal(started.vars('code').sessionID, undefined, 'no session before the first prompt')
         equal(started.vars('code').promptBuf?.views.length >= 1,
               true,
               'prompt view must be nested after reopening')
         equal(nestIds(panes.pB.view).includes(String(started.vars('code').promptBuf.id)),
               true,
               'prompt must be nested in the reopened view')
         equal(Css.has(panes.pB.view.ele.querySelector('.code-prompt-w'), 'retracted'),
               false,
               'prompt must be expanded after reopening')
       }
       finally {
         panes.pB.setBuf = orig
       }
     })

// A deferred start keeps startupPending until the first send, and that is what
// reopens the prompt when the buffer is shown again. Hiding it with C-g is a
// decision, so it clears the auto-open rather than being undone by the next
// bury or split.
test('startup', 'a hidden prompt stays hidden after the buffer is reopened',
     async () => {
       let orig, panes, started

       function patchedSetBuf
       (b, spec, cb) {
         if (b?.mode?.key == 'code')
           started = b
         return orig(b, spec, cb)
       }

       ({ panes } = await setupStart())
       orig = panes.pB.setBuf.bind(panes.pB)
       panes.pB.setBuf = patchedSetBuf
       try {
         Cmd.run('code')
         await waitFor(() => started && started.views[0]?.ele)
         equal(Css.has(panes.pB.view.ele.querySelector('.code-prompt-w'), 'retracted'), false,
               'a promptless start opens the prompt')

         Cmd.runMo('cancel prompt', 'Code Prompt')
         await wait(20)
         equal(Css.has(panes.pB.view.ele.querySelector('.code-prompt-w'), 'retracted'), true,
               'C-g hides it')
         equal(started.vars('code').startupPending.open, 0,
               'the deferred start will not open it again')

         await setBuf(panes.pB, fileBuf('x.txt'))
         await setBuf(panes.pB, started)
         await wait(50)
         equal(Css.has(panes.pB.view.ele.querySelector('.code-prompt-w'), 'retracted'), true,
               'reopening the buffer leaves it hidden')
         equal(nestIds(panes.pB.view).includes(String(started.vars('code').promptBuf.id)),
               true,
               'the prompt is still nested in the reopened view')
       }
       finally {
         panes.pB.setBuf = orig
       }
     })

test('startup', 'the startup report names the step and probes the server',
     async () => {
       let buf, lines, panes

       // The report is drawn into the buffer as log rows, not pushed to the
       // message log: it is a diagnostic for the person reading the pane, and
       // `d()` (which used to mirror it into Messages) is not an instrument
       // this build keeps on.
       function report
       () {
         let w

         w = buf.views.find(v => v.ele)?.ele
         return [ ...(w?.querySelectorAll('.code-msg-log .code-msg-text') || []) ]
           .map(el => el.textContent)
           .filter(t => t.startsWith('startup: '))
       }

       ({ panes, buf } = await setupPrompt())
       panes.pB.focus()
       buf.vars('code').client = Fake.make({ responses: { 'server.info': { pid: 4242, version: '2.0.32' },
                                                          'debug.location.list': [ { directory: '/tmp' } ],
                                                          'session.get': { id: 'ses-highlight' } } })
       Cmd.run('code startup report', buf)
       await waitFor(() => report().some(t => t.startsWith('startup: session ok')))

       lines = report()

       equal(lines[0],
             'startup: step=manual busy=0 session=ses-highlight server=none gen=0 container=none',
             'the report names the step and the buffer state')
       equal(lines.includes('startup: server ok: pid=4242 version=2.0.32'), true, 'the server answered')
       equal(lines.includes('startup: locations ok: 1 loaded, ours=yes (/tmp)'), true, 'the location is loaded')
       equal(lines.includes('startup: session ok: readable'), true, 'the session is readable')
     })

// The startup lines explain a wait before the session exists. They are not
// parts of the turn, so a normal turn must not leave them above its first
// message (where a part-id-0 delta could even be appended into the placeholder).
function startupLines
(buf) {
  let w

  w = buf?.views[0]?.ele?.querySelector('.code-w')
  return [ ...(w?.querySelectorAll('.code-msg') || []) ]
    .map(el => el.textContent.trim())
    .filter(text => text.includes('Spawning docker') || text.includes('Creating session'))
}

// A prompt that stays in flight for a moment, so the startup lines it follows
// can be seen before the turn is accepted.
function heldPrompt
(state) {
  return () => new Promise(resolve => {
                             setTimeout(() => {
                                          state.prompted = 1
                                          resolve({ id: 'msg_holder' })
                                        }, 50)
                           })
}

test('placeholder', 'the creating-session message is removed when the first turn starts',
     async () => {
       let fake, panes, state, turn

       ({ panes } = await setupStart())
       state = { prompted: 0 }
       fake = Fake.make({ responses: { 'session.create': { id: 'ses-holder', time: { created: 1 } },
                                       'session.get': {},
                                       'session.switchAgent': {},
                                       'session.switchModel': {},
                                       'session.prompt': heldPrompt(state) } })
       turn = startTurn(panes, fake, 0)
       try {
         await waitFor(() => startupLines(turn.buf()).length)
         equal(startupLines(turn.buf()).join('\n').includes('Creating session'),
               true,
               'the startup line shows while the session is created')

         await waitFor(() => state.prompted)
         equal(startupLines(turn.buf()).length,
               0,
               'no startup line is left once the turn starts')
         equal(turn.buf().views[0].ele.querySelector('.code-msg-user') == null,
               false,
               'the user message stays')
       }
       finally {
         panes.pB.setBuf = turn.orig
       }
     })

test('mounts', 'clicking a mount toggles it without native checkbox state',
     async () => {
       let buf, el, inputs, panes

       ({ panes, buf } = await setup())
       buf.vars('code').deferSpawn = 1
       buf.vars('code').mounts = [ '/a', '/b' ]
       Ui.updateMounts(buf,
                       [ { path: '/a', label: '~/a', ro: 0 },
                         { path: '/b', label: '~/b', ro: 1 } ])
       el = panes.pB.view.ele.querySelector('.code-prompt-mounts')
       inputs = el.querySelectorAll('input')
       equal(inputs.length, 2, 'one checkbox per mount')
       equal([ ...inputs ].map(i => i.checked ? 1 : 0).join(','), '1,1', 'all mounts start checked')

       // bred prevents click defaults, so the label handler does the toggle
       el.querySelectorAll('label')[0].onclick({ preventDefault: () => {} })
       equal(buf.vars('code').mounts.join(','), '/b', 'clicking removes the mount')
       inputs = el.querySelectorAll('input')
       equal([ ...inputs ].map(i => i.checked ? 1 : 0).join(','), '0,1', 'the box is redrawn unchecked')

       el.querySelectorAll('label')[0].onclick({ preventDefault: () => {} })
       equal(buf.vars('code').mounts.join(','), '/b,/a', 'clicking adds it back')
     })

test('mounts', 'a candidate whose start value is 0 renders unchecked on the first prompt',
     async () => {
       let buf, els

       ({ buf } = await setup())
       await waitFor(() => buf.views.find(v => v.ele)?.ele)
       Ui.updateMounts(buf, [ { path: '/a', label: '~/a', ro: 0, value: 1 },
                              { path: '/4', label: '~/4', ro: 0, value: 0 } ])

       els = buf.views.find(v => v.ele).ele.querySelectorAll('.code-prompt-mounts input')
       equal([ ...els ].map(i => i.checked ? 1 : 0).join(','), '1,0', 'only the ticked default is checked')
       equal(buf.vars('code').mounts.join(','), '/a', '~/4 is not mounted by default')
     })

test('mounts', 'renderMounts mutates a standalone state for the session demand',
     async () => {
       let candidates, el, state

       await setup()
       candidates = [ { path: '/a', label: '~/a', ro: 0 },
                      { path: '/b', label: '~/b', ro: 1 } ]
       el = globalThis.document.createElement('div')
       state = { candidates,
                 mounts: candidates.map(c => c.path),
                 locked: 0 }
       Ui.renderMounts(el, state, () => {})
       equal(el.querySelectorAll('input').length, 2, 'one checkbox per candidate')
       equal([ ...el.querySelectorAll('input') ].map(i => i.checked ? 1 : 0).join(','),
             '1,1',
             'all candidates start selected')
       el.querySelector('label').onclick({ preventDefault: () => {} })
       equal(state.mounts.join(','), '/b', 'the caller-owned state is updated')
     })

test('yn', 'y/n is refused while the prompt is open',
     async () => {
       let before, buf, fake, panes, yells

       ({ panes, buf } = await setup())
       fake = Fake.make({ responses: { 'session.prompt': {} } })
       buf.vars('code').client = fake
       buf.vars('code').sessionID = 'ses-yn'
       buf.vars('code').provider = 'goat'
       buf.vars('code').model = 'test-model'

       Css.expand(panes.pB.view.ele.querySelector('.code-prompt-w'))
       before = Mess.messages().length

       Cmd.run('yes', buf)
       Cmd.run('no', buf)

       yells = yellsSince(before)
       equal(yells.filter(t => t == 'Close the prompt first').length,
             2,
             'both keys are refused: ' + yells.join(' | '))
       equal(fake._calls.length, 0, 'nothing is sent to the agent')
     })

test('yn', 'a pending permission is still answered with the prompt open',
     async () => {
       let buf, fake, panes, reply

       ({ panes, buf } = await setup())
       fake = Fake.make({ responses: { 'permission.reply': {} } })
       buf.vars('code').client = fake
       buf.vars('code').sessionID = 'ses-yn'
       buf.vars('code').permissions = [ { id: 'p1', sessionID: 'ses-yn', req: { permission: 'edit' } } ]

       Css.expand(panes.pB.view.ele.querySelector('.code-prompt-w'))
       Cmd.run('yes', buf)
       await waitFor(() => fake._calls.some(c => c.name == 'permission.reply'))

       reply = fake._calls.find(c => c.name == 'permission.reply')
       equal(reply.input.decision, 'once', 'permission is allowed')
       equal(fake._calls.some(c => c.name == 'session.prompt'), false, 'no chat prompt is sent')
     })

test('message menu', 'remove from here reverts to the message and reloads the transcript',
     async () => {
       let buf, fake, rows, stage

       ({ buf } = await setup())

       fake = Fake.make({ responses: { 'session.revert.stage': { messageID: 'm2' },
                                       'session.revert.commit': {},
                                       'message.list': { data: [ { id: 'u1',
                                                                   type: 'user',
                                                                   text: 'kept',
                                                                   time: { created: 1 } } ],
                                                         cursor: {} } } })
       buf.vars('code').client = fake
       buf.vars('code').sessionID = 'ses-del'

       Ui.appendMsg(buf, 'user', 'kept', 'u1', 1, { messageID: 'u1' })
       Ui.appendMsg(buf, 0, 'gone', 'm2:text:0', 1, { messageID: 'm2' })

       await Code.removeFromMessage(buf, 'm2')
       await waitFor(() => buf.views[0].ele.querySelectorAll('.code-msg-assistant').length == 0)

       stage = fake._calls.find(c => c.name == 'session.revert.stage')
       equal(stage.input.sessionID, 'ses-del')
       equal(stage.input.messageID, 'm2', 'reverts to the message that was clicked')
       equal(stage.input.files, false, 'file changes are kept')
       equal(fake._calls.findIndex(c => c.name == 'session.revert.stage')
             < fake._calls.findIndex(c => c.name == 'session.revert.commit'),
             true,
             'commit comes after stage')

       rows = [ ...buf.views[0].ele.querySelectorAll('.code-msg-user') ]
       equal(rows.length, 1, 'the transcript is rendered again from the server')
       equal(rows[0].innerText.trim(), 'kept')
       equal(buf.vars('code').busy, 0, 'the buffer is usable again')
     })

test('message menu', 'the context menu offers remove from here on a user message',
     async () => {
       let buf, items

       ({ buf } = await setup())
       Ui.appendMsg(buf, 'user', 'hi', 'u1', 1, { messageID: 'u1' })

       items = buf.mode.context(buf, buf.views[0].ele.querySelector('.code-msg-user .code-msg-text'))
       equal(items.map(i => i.name).includes('Remove From Here'), true)
       equal(items.map(i => i.name).includes('Copy As Markdown'), true)
       equal(items.map(i => i.name).includes('View JSON'), true)
       equal(items.find(i => i.name == 'Remove From Here').enable, 1, 'enabled while idle')
     })

test('message menu', 'remove from here is not offered on an assistant message',
     async () => {
       let buf, items

       ({ buf } = await setup())
       Ui.appendMsg(buf, 0, 'reply', 'm2:text:0', 1, { messageID: 'm2' })

       items = buf.mode.context(buf, buf.views[0].ele.querySelector('.code-msg-assistant .code-markdown-ed'))
       equal(items.map(i => i.name).includes('Remove From Here'), false)
       equal(items.map(i => i.name).includes('Copy As Markdown'), true)
       equal(items.map(i => i.name).includes('View JSON'), true)
     })

test('message menu', 'remove from here is disabled while the agent is busy',
     async () => {
       let buf, items

       ({ buf } = await setup())
       Ui.appendMsg(buf, 'user', 'hi', 'u1', 1, { messageID: 'u1' })
       buf.vars('code').busy = 1

       items = buf.mode.context(buf, buf.views[0].ele.querySelector('.code-msg-user .code-msg-text'))
       equal(items.find(i => i.name == 'Remove From Here').enable, 0, 'disabled while busy')
     })

test('message menu', 'a click that is not on a message gets no message items',
     async () => {
       let buf, items

       ({ buf } = await setup())
       Ui.appendMsg(buf, 'user', 'hi', 'u1', 1, { messageID: 'u1' })

       items = buf.mode.context(buf, buf.views[0].ele.querySelector('.code-w'))
       equal(items.length, 0, 'nothing offered off a message')
     })

test('message menu', 'a markdown link offers to open externally',
     async () => {
       let buf, item, items, link

       ({ buf } = await setup())
       Ui.appendMsg(buf, 0, 'see [docs](https://example.com/x) now', 'm2:text:0', 1, { messageID: 'm2' })
       link = buf.views[0].ele.querySelector('.code-md-link')
       equal(link?.dataset.url, 'https://example.com/x', 'the link is drawn')

       items = buf.mode.context(buf, link)
       item = items.find(i => i.name == 'Open Externally')
       equal(item?.cmd, 'open link externally', 'the item runs the code mode command')
       equal(items.indexOf(item), 0, 'the link item comes before the message items')
     })

test('message menu', 'open externally is offered only for a web link',
     async () => {
       let buf, items, links

       ({ buf } = await setup())
       Ui.appendMsg(buf, 0, '[a](js/x.mjs) and [b](https://example.com/y)', 'm2:text:0', 1, { messageID: 'm2' })
       links = [ ...buf.views[0].ele.querySelectorAll('.code-md-link') ]
       equal(links.length, 2, 'both links are drawn')

       items = buf.mode.context(buf, links.find(el => (el.dataset.url == 'js/x.mjs')))
       equal(items.some(i => i.name == 'Open Externally'), false, 'a file link has no browser to go to')

       items = buf.mode.context(buf, links.find(el => (el.dataset.url == 'https://example.com/y')))
       equal(items.some(i => i.name == 'Open Externally'), true, 'the web link does')
     })

test('message menu', 'open externally opens the url the link names',
     async () => {
       let buf, calls, link, prev

       ({ buf } = await setup())
       Ui.appendMsg(buf, 0, '[a](https://example.com/z)', 'm2:text:0', 1, { messageID: 'm2' })
       link = buf.views[0].ele.querySelector('.code-md-link')
       equal(buf.mode.context(buf, link).some(i => i.name == 'Open Externally'), true)

       // what context.open leaves behind for an item to read
       globalThis.bredWin.context = { pane: Pane.holding(link), target: link }
       prev = globalThis.tron.cmd
       calls = []
       globalThis.tron.cmd = (name, args) => {
                               calls.push({ name, args })
                               return Promise.resolve({ err: 0 })
                             }
       try {
         Cmd.run('open link externally', buf)
         equal(calls[0]?.name, 'shell.open', 'the desktop gets the request')
         equal(calls[0]?.args[0], 'https://example.com/z', 'for the url the link names')
       }
       finally {
         globalThis.tron.cmd = prev
       }
     })

test('message menu', 'cancel steer is offered only while an entry waits in an inbox',
     async () => {
       let buf, items, target

       ({ buf } = await setup())
       Ui.appendMsg(buf, 'user', 'hi', 'u9', 1, { messageID: 'u9', pending: 1 })
       buf.vars('code').steers = new Map([ [ 'u9', { sessionID: 'ses-child' } ] ])
       equal(buf.views[0].ele.querySelector('.code-msg-ts-user .code-msg-steer-pending').textContent,
             '⏳', 'the hourglass sits before the agent name in the date line')

       target = buf.views[0].ele.querySelector('.code-msg-user .code-msg-text')
       items = buf.mode.context(buf, target)
       equal(items.map(i => i.name).includes('Cancel Steer'), true, 'a waiting steer can be cancelled')

       // A delivered steer is a message, and a message cannot be recalled: there
       // is no entry left in the inbox to drop.
       buf.vars('code').steers.delete('u9')
       items = buf.mode.context(buf, target)
       equal(items.map(i => i.name).includes('Cancel Steer'), false,
             'once delivered there is nothing to cancel')
     })

test('message menu', 'cancel steer asks the inbox to drop the entry the message was drawn from',
     async () => {
       let buf, call, fake, target

       ({ buf } = await setup())
       fake = Fake.make({ responses: { 'session.inbox.cancel': {} } })
       buf.vars('code').client = fake
       buf.vars('code').sessionID = 'ses-ctx'
       Ui.appendMsg(buf, 'user', 'hi', 'u9', 1, { messageID: 'u9', pending: 1 })
       buf.vars('code').steers = new Map([ [ 'u9', { sessionID: 'ses-child' } ] ])

       target = buf.views[0].ele.querySelector('.code-msg-user .code-msg-text')
       globalThis.bredWin.context = { pane: Pane.holding(target), target }

       Cmd.run('cancel steer', buf)
       await waitFor(() => fake._calls.some(c => c.name == 'session.inbox.cancel'))

       call = fake._calls.find(c => c.name == 'session.inbox.cancel')
       equal(call.input.sessionID, 'ses-child', 'the session that owns the entry')
       equal(call.input.inboxID, 'u9', 'and the entry itself')
     })

test('message menu', 'remove from here uses the message the menu was opened on',
     async () => {
       let buf, fake, target, stage

       ({ buf } = await setup())

       fake = Fake.make({ responses: { 'session.revert.stage': { messageID: 'u1' },
                                       'session.revert.commit': {},
                                       'message.list': { data: [], cursor: {} } } })
       buf.vars('code').client = fake
       buf.vars('code').sessionID = 'ses-ctx'

       Ui.appendMsg(buf, 'user', 'hi', 'u1', 1, { messageID: 'u1' })

       target = buf.views[0].ele.querySelector('.code-msg-user .code-msg-text')
       // what context.open leaves behind for an item to read
       globalThis.bredWin.context = { pane: Pane.holding(target), target }

       Cmd.run('remove from here', buf)
       Cmd.run('nested yes', buf)
       await waitFor(() => fake._calls.some(c => c.name == 'session.revert.stage'))

       stage = fake._calls.find(c => c.name == 'session.revert.stage')
       equal(stage.input.messageID, 'u1', 'reverts to the clicked message')
     })

test('message menu', 'copy message puts the raw markdown on the cut ring',
     async () => {
       let buf, target

       ({ buf } = await setup())
       Ui.appendMsg(buf, 'user', 'a **b**', 'u1', 1, { messageID: 'u1' })

       target = buf.views[0].ele.querySelector('.code-msg-user .code-msg-text')
       globalThis.bredWin.context = { pane: Pane.holding(target), target }

       Cmd.run('copy message', buf)
       equal(Cut.nth(0), 'a **b**')
     })

test('timestamps', 'labels hover with the full local date',
     async () => {
       let at, buf, els, panes

       ({ panes, buf } = await setup())
       at = new Date(2026, 10, 4, 14, 32, 5).getTime()
       Ui.appendMsg(buf, 'user', 'hi', 'u1', at)
       Ui.appendMsg(buf, 0, 'reply', 'm2:text:0', at)
       Ui.appendModel(buf, 'test-model', '0', at)

       els = [ ...panes.pB.view.ele.querySelectorAll('.code-msg-timestamp') ]
       equal(els.length, 3, 'every timestamp is hoverable')
       els.forEach(el => equal(el.dataset.hover, '2026-11-04 14:32:05'))
     })

test('log', 'server logs keep only the newest twenty',
     async () => {
       let buf, els, i, panes

       ({ panes, buf } = await setup())
       for (i = 0; i < 25; i++)
         Ui.appendServerLog(buf, 'log ' + i)

       els = panes.pB.view.ele.querySelectorAll('.code-msg-log')
       equal(els.length, 20, 'only the newest logs are kept')
       equal(els[0].textContent.includes('log 5'), true, 'oldest logs are removed')
       equal(els[19].textContent.includes('log 24'), true, 'newest log is kept')
       equal(panes.pB.view.ele.querySelector('.code-msg-log .code-markdown-ed'), null,
             'logs do not build a markdown editor each')
     })

test('log', 'normal messages are not capped or marked',
     async () => {
       let buf, i, panes

       ({ panes, buf } = await setup())
       for (i = 0; i < 25; i++)
         Ui.appendMsg(buf, 'user', 'msg ' + i)

       equal(panes.pB.view.ele.querySelectorAll('.code-msg-user').length, 25, 'all user messages are kept')
       equal(panes.pB.view.ele.querySelectorAll('.code-msg-log').length, 0, 'plain messages are not log messages')
     })

test('nav', 'header has one message nav pair and no inline arrows',
     async () => {
       let buf, down, nav, panes, up

       ({ panes, buf } = await setup())
       Ui.appendMsg(buf, 'user', 'first')
       Ui.appendModel(buf, 'test-model', '0')
       Ui.appendMsg(buf, 'user', 'second')

       nav = panes.pB.view.ele.querySelectorAll('.code-nav')
       equal(nav.length, 1, 'one nav pair in the header')
       up = nav[0].querySelector('.code-nav-up')
       down = nav[0].querySelector('.code-nav-down')
       equal(up?.dataset.run, 'message prev', 'up arrow runs message prev')
       equal(down?.dataset.run, 'message next', 'down arrow runs message next')
       equal(panes.pB.view.ele.querySelectorAll('.code-msg-scroll-up, .code-msg-scroll-down').length,
             0,
             'no inline message arrows')
       // running the commands must not throw (happy-dom has no layout, but the
       // scroll math still runs)
       Cmd.run('message prev', buf, 0, { e: { target: up } })
       Cmd.run('message next', buf, 0, { e: { target: down } })
     })

test('nav', 'the header control is stop while working and a plus when idle',
     async () => {
       let buf, panes, right, stop, thought, view

       ({ panes, buf } = await setup())
       view = panes.pB.view
       right = view.ele.querySelector('.code-h-right')
       stop = right.querySelector('.code-stop')
       thought = right.querySelector('.code-thought')
       equal(stop.nextElementSibling == thought, true,
             'the control is immediately left of the thinking control')
       equal(Css.has(stop, 'code-stop-hidden'), true,
             'a blank buffer hides the control')
       buf.vars('code').firstPromptSent = 1
       Ui.updateStop(view)
       equal(Css.has(stop, 'code-stop-hidden'), false,
             'a used buffer shows the control')
       equal(stop?.dataset.run, 'respond', 'an idle tab offers the plus')
       equal(stop.querySelector('img')?.getAttribute('src').includes('plus.svg'), true,
             'the idle control is the plus icon')

       buf.vars('code').turnActive = 1
       Ui.updateStop(view)
       equal(stop.dataset.run, 'skip question or stop',
             'a live main turn turns it into the stop control')
       equal(stop.querySelector('img')?.getAttribute('src').includes('stop-square.svg'), true,
             'the stop control is the square image, like the plus')

       buf.vars('code').turnActive = 0
       view.vars('code').tab = 'ses-live'
       buf.vars('code').subagents = new Map([ [ 'ses-live', { sessionID: 'ses-live', status: 'running', idle: 0 } ] ])
       Ui.updateStop(view)
       equal(stop.dataset.run, 'skip question or stop',
             'a running lane tab keeps the stop control')
       buf.vars('code').subagents.get('ses-live').status = 'stopped'
       Ui.updateStop(view)
       equal(stop.dataset.run, 'respond',
             'a stopped lane tab goes back to the plus')
       equal(stop.querySelector('img')?.getAttribute('src').includes('plus.svg'), true,
             'and the plus is an image again')

       // A stopped lane does not borrow Main's live turn: the control describes
       // the tab that is showing.
       buf.vars('code').turnActive = 1
       Ui.updateStop(view)
       equal(stop.dataset.run, 'respond',
             'the stopped lane stays on the plus while Main runs')
     })

test('nav', 'the header control returns to the plus when the turn ends',
     async () => {
       let created, fake, orig, panes

       ({ panes } = await setupStart())
       fake = Fake.make({ responses: { 'session.create': { id: 'ses-stop-icon', time: { created: 1 } },
                                       'session.switchAgent': {},
                                       'session.switchModel': {},
                                       'session.prompt': {} } })
       orig = panes.pB.setBuf.bind(panes.pB)
       panes.pB.setBuf = (b, spec, cb) => {
                           if (b?.mode?.key == 'code') {
                             b.vars('code').client = fake
                             created = b
                           }
                           return orig(b, spec, cb)
                         }

       try {
         let stop

         Cmd.run('code', panes.pB.buf, 0, 0, 'hi')
         await waitFor(() => created?.views[0]?.ele)
         await waitFor(() => created.vars('code').turnActive)
         await waitFor(() => created.vars('code').streamActive)
         stop = created.views[0].ele.querySelector('.code-stop')
         equal(stop.dataset.run, 'skip question or stop',
               'a sent prompt turns the control into stop')

         fake.push(Fake.event('session.execution.succeeded', { sessionID: created.vars('code').sessionID }))
         await waitFor(() => created.vars('code').turnActive == 0)
         equal(stop.dataset.run, 'respond',
               'the finished turn returns the control to the plus')
       }
       finally {
         panes.pB.setBuf = orig
       }
     })

// The under-bar is the turn's now-ness: the wave while it streams, the reason
// while the server waits to retry it. A retry is scheduled inside an execution
// that never ended, so no `session.execution.started` follows it and the server
// publishes no busy status for the attempt it begins -- the line stayed on
// screen through the thinking and the tool calls of the retried attempt, and
// read as a turn that never resumed. The first part of the retried attempt is
// the only proof the wait is over.
test('retry', 'a retry line clears when the retried attempt arrives, and a repeat names its attempt',
     async () => {
       let created, fake, orig, panes

       ({ panes } = await setupStart())
       fake = Fake.make({ responses: { 'session.create': { id: 'ses-retry', time: { created: 1 } },
                                       'session.switchAgent': {},
                                       'session.switchModel': {},
                                       'session.prompt': {} } })
       orig = panes.pB.setBuf.bind(panes.pB)
       panes.pB.setBuf = (b, spec, cb) => {
                           if (b?.mode?.key == 'code') {
                             b.vars('code').client = fake
                             created = b
                           }
                           return orig(b, spec, cb)
                         }

       try {
         let el

         Cmd.run('code', panes.pB.buf, 0, 0, 'hi')
         await waitFor(() => created?.views[0]?.ele)
         await waitFor(() => created.vars('code').streamActive)
         el = created.views[0].ele.querySelector('.code-under-status')

         fake.push(Fake.event('session.retry.scheduled',
                              { sessionID: 'ses-retry',
                                assistantMessageID: 'm1',
                                attempt: 1,
                                at: Date.now() + 1000,
                                error: { type: 'api',
                                         message: 'Error from inference backend: 524 {"type":' +
                                                  '"https://developers.cloudflare.com/support/troubleshooting/' +
                                                  'http-status-codes/cloudflare-5xx-errors/error-524/",' +
                                                  '"title":"Error 524: A timeout occurred"' } }))
         await waitFor(() => el.innerText.startsWith('🔁 retry 1:'))
         equal(el.innerText.includes('Error 524: A timeout occurred'),
               true,
               'the bar keeps the whole reason the turn is waiting')
         equal(Css.has(el, 'code-under-retry'),
               true,
               'the reason is left in the strip\'s own cell, where the facts\' ' +
               'min-content leaves it only a sliver to wrap in')

         // A lane's output runs through the same handler while the main turn is
         // the one waiting, so it must not take the main bar's line away.
         created.vars('code').subagentIds = new Map([ [ 'ses-child', 1 ] ])
         fake.push(Fake.event('session.text.delta', { sessionID: 'ses-child',
                                                      assistantMessageID: 'm2',
                                                      ordinal: 0,
                                                      delta: 'lane text' }))
         await wait(50)
         equal(el.innerText.startsWith('🔁 retry 1:'),
               true,
               'a child lane streaming cleared the main turn\'s retry line')

         fake.push(Fake.event('session.step.started', { sessionID: 'ses-retry',
                                                        assistantMessageID: 'm1',
                                                        agent: 'build',
                                                        model: { id: 'test-model', providerID: 'goat' } }))
         await waitFor(() => el.innerText == '🌊')
         equal(el.innerText, '🌊',
               'the retry line stayed after the retried attempt started arriving')
         equal(Css.has(el, 'code-under-retry'),
               false,
               'the strip keeps the retry\'s extra row after the line has gone')

         fake.push(Fake.event('session.retry.scheduled',
                              { sessionID: 'ses-retry',
                                assistantMessageID: 'm1',
                                attempt: 2,
                                at: Date.now() + 1000,
                                error: { type: 'api', message: 'rate limited' } }))
         await waitFor(() => el.innerText.startsWith('🔁 retry 2:'))
         equal(el.innerText, '🔁 retry 2: rate limited',
               'a second retry of the same kind of error wrote the same line as the first')
       }
       finally {
         panes.pB.setBuf = orig
       }
     })

test('order', 'model line comes after the assistant response',
     async () => {
       let created, fake, orig, panes

       ({ panes } = await setupStart())

       fake = Fake.make({ responses: { 'session.create': { id: 'ses-order', time: { created: 1 } },
                                       'session.update': {},
                                       'session.switchAgent': {},
                                       'session.switchModel': {},
                                       'session.prompt': {} } })

       orig = panes.pB.setBuf.bind(panes.pB)
       panes.pB.setBuf = (b, spec, cb) => {
                           if (b?.mode?.key == 'code') {
                             b.vars('code').client = fake
                             created = b
                           }
                           return orig(b, spec, cb)
                         }

       try {
         let order, w

         Cmd.run('code', panes.pB.buf, 0, 0, 'hi')
         await waitFor(() => created?.views[0]?.ele)
         // v2 streams the turn; the model footer lands at execution end, after content.
         fake.push(Fake.event('session.execution.started', { sessionID: 'ses-order' }))
         fake.push(Fake.event('session.step.started', { sessionID: 'ses-order', assistantMessageID: 'm1', agent: 'plan', model: { id: 'test-model', providerID: 'goat' } }))
         fake.push(Fake.event('session.text.started', { sessionID: 'ses-order', assistantMessageID: 'm1', ordinal: 0 }))
         fake.push(Fake.event('session.text.delta', { sessionID: 'ses-order', assistantMessageID: 'm1', ordinal: 0, delta: 'the agent response' }))
         fake.push(Fake.event('session.execution.succeeded', { sessionID: 'ses-order' }))
         await waitFor(() => created.views[0].ele.querySelector('.code-msg-model'))

         w = created.views[0].ele.querySelector('.code-w')
         order = [ ...w.querySelectorAll('.code-msg') ].map(el => {
                                                              if (el.querySelector('.code-msg-model'))
                                                                return 'model'
                                                              if (Css.has(el, 'code-msg-assistant'))
                                                                return 'assistant'
                                                              if (Css.has(el, 'code-msg-user'))
                                                                return 'user'
                                                              return 'other'
                                                            })
         equal(order.indexOf('model') > order.lastIndexOf('assistant'),
               true,
               'model must come after the assistant response: ' + order.join(','))
       }
       finally {
         panes.pB.setBuf = orig
       }
     })

// The ended reasoning part carries the complete thinking text. A reconnect can
// drop the middle of the delta stream, so the block the deltas built is short;
// the ended update has to replace it, the way the ended text part does.
test('reasoning', 'an ended update replaces a truncated thinking block',
     async () => {
       let complete, created, fake, orig, panes

       ({ panes } = await setupStart())

       fake = Fake.make({ responses: { 'session.create': { id: 'ses-think', time: { created: 1 } },
                                       'session.update': {},
                                       'session.switchAgent': {},
                                       'session.switchModel': {},
                                       'session.prompt': {} } })

       orig = panes.pB.setBuf.bind(panes.pB)
       panes.pB.setBuf = (b, spec, cb) => {
                           if (b?.mode?.key == 'code') {
                             b.vars('code').client = fake
                             created = b
                           }
                           return orig(b, spec, cb)
                         }

       complete = 'The first half, the dropped middle, and the end.'
       try {
         let textEl

         Cmd.run('code', panes.pB.buf, 0, 0, 'hi')
         await waitFor(() => created?.views[0]?.ele)
         fake.push(Fake.event('session.execution.started', { sessionID: 'ses-think' }))
         fake.push(Fake.event('session.step.started', { sessionID: 'ses-think', assistantMessageID: 'm1', agent: 'build', model: { id: 'test-model', providerID: 'goat' } }))
         fake.push(Fake.event('session.reasoning.started', { sessionID: 'ses-think', assistantMessageID: 'm1', ordinal: 0 }))
         fake.push(Fake.event('session.reasoning.delta', { sessionID: 'ses-think', assistantMessageID: 'm1', ordinal: 0, delta: 'The first half,' }))
         await waitFor(() => created.views[0].ele.querySelector('.code-msg-thinking .code-msg-text'))
         textEl = created.views[0].ele.querySelector('.code-msg-thinking .code-msg-text')
         equal(textEl.textContent, 'The first half,', 'a delta still appends to the block')

         fake.push(Fake.event('session.reasoning.ended', { sessionID: 'ses-think', assistantMessageID: 'm1', ordinal: 0, text: complete }))
         await waitFor(() => (textEl.textContent == complete) ? 1 : 0)
         equal(textEl.textContent, complete,
               'the ended update replaces the truncated thinking block')
       }
       finally {
         panes.pB.setBuf = orig
       }
     })

// The ended text part carries the whole part. A stopped turn draws its text
// plain, with no markdown editor, so the ended update has to rewrite that node
// instead of returning early because there is no editor to reconcile.
test('finished', 'a finished part rewrites a plain text element',
     async () => {
       let created, fake, orig, panes, partID

       ({ panes } = await setupStart())

       fake = Fake.make({ responses: { 'session.create': { id: 'ses-plain', time: { created: 1 } },
                                       'session.update': {},
                                       'session.switchAgent': {},
                                       'session.switchModel': {},
                                       'session.prompt': {} } })

       orig = panes.pB.setBuf.bind(panes.pB)
       panes.pB.setBuf = (b, spec, cb) => {
                           if (b?.mode?.key == 'code') {
                             b.vars('code').client = fake
                             created = b
                           }
                           return orig(b, spec, cb)
                         }

       partID = 'm1:text:0'
       try {
         let textEl

         Cmd.run('code', panes.pB.buf, 0, 0, 'hi')
         await waitFor(() => created?.views[0]?.ele)
         fake.push(Fake.event('session.execution.started', { sessionID: 'ses-plain' }))
         fake.push(Fake.event('session.step.started', { sessionID: 'ses-plain', assistantMessageID: 'm1', agent: 'build', model: { id: 'test-model', providerID: 'goat' } }))
         // an interrupted turn draws its part plain: no markdown editor
         Ui.appendMsg(created, 0, 'truncated', partID, 0, { stopped: 1 })
         await waitFor(() => created.views[0].ele.querySelector('.code-msg-assistant[data-partid="' + partID + '"] .code-msg-text'))
         textEl = created.views[0].ele.querySelector('.code-msg-assistant[data-partid="' + partID + '"] .code-msg-text')
         equal(textEl.textContent, 'truncated', 'the plain node starts truncated')

         fake.push(Fake.event('session.text.ended', { sessionID: 'ses-plain', assistantMessageID: 'm1', ordinal: 0, text: 'the whole answer' }))
         await waitFor(() => (textEl.textContent == 'the whole answer') ? 1 : 0)
         equal(textEl.textContent, 'the whole answer',
               'the ended part rewrites the plain node')
       }
       finally {
         panes.pB.setBuf = orig
       }
     })

// A step can end before its text part lands, eg step-finish and the ended part
// arrive out of order on a reconnect. A delta still needs its step, but the
// ended part has the authoritative text, so it has to render.
test('finished', 'a text part seen after its step ended still renders',
     async () => {
       let created, fake, orig, panes

       ({ panes } = await setupStart())

       fake = Fake.make({ responses: { 'session.create': { id: 'ses-late', time: { created: 1 } },
                                       'session.update': {},
                                       'session.switchAgent': {},
                                       'session.switchModel': {},
                                       'session.prompt': {} } })

       orig = panes.pB.setBuf.bind(panes.pB)
       panes.pB.setBuf = (b, spec, cb) => {
                           if (b?.mode?.key == 'code') {
                             b.vars('code').client = fake
                             created = b
                           }
                           return orig(b, spec, cb)
                         }

       try {
         let msgEl

         Cmd.run('code', panes.pB.buf, 0, 0, 'hi')
         await waitFor(() => created?.views[0]?.ele)
         fake.push(Fake.event('session.execution.started', { sessionID: 'ses-late' }))
         fake.push(Fake.event('session.step.started', { sessionID: 'ses-late', assistantMessageID: 'm1', agent: 'build', model: { id: 'test-model', providerID: 'goat' } }))
         fake.push(Fake.event('session.step.ended', { sessionID: 'ses-late', assistantMessageID: 'm1', tokens: {} }))
         fake.push(Fake.event('session.text.ended', { sessionID: 'ses-late', assistantMessageID: 'm1', ordinal: 0, text: 'a late answer' }))
         await waitFor(() => created.views[0].ele.querySelector('.code-msg-assistant[data-partid="m1:text:0"]'))
         msgEl = created.views[0].ele.querySelector('.code-msg-assistant[data-partid="m1:text:0"]')
         equal(msgEl.textContent.includes('a late answer'),
               true,
               'the finished part renders after its step ended')
       }
       finally {
         panes.pB.setBuf = orig
       }
     })

// Drop anything startup drew so the transcript holds only the part under test;
// the send chain has finished its own drawing by the time the prompt is sent.
async function clearStartup
(created) {
  await waitFor(() => created.vars('code').promptSent)
  Ui.clearMsgs(created)
}

// A reconnect can drop a text part's started event, so the first thing seen
// for it is a delta. The delta names its own part (assistantMessageID and
// ordinal), so it streams into that part's assistant box; the ended part
// carries the whole text and finishes the same message. Drawing the delta as a
// thinking block instead would leave a stray block and a second message.
test('reconnect', 'a text delta with no started part streams into its own message',
     async () => {
       let created, fake, orig, panes

       ({ panes } = await setupStart())

       fake = Fake.make({ responses: { 'session.create': { id: 'ses-reconnect', time: { created: 1 } },
                                       'session.update': {},
                                       'session.switchAgent': {},
                                       'session.switchModel': {},
                                       'session.prompt': {} } })

       orig = panes.pB.setBuf.bind(panes.pB)
       panes.pB.setBuf = (b, spec, cb) => {
                           if (b?.mode?.key == 'code') {
                             b.vars('code').client = fake
                             created = b
                           }
                           return orig(b, spec, cb)
                         }

       try {
         let msgs, partEl

         Cmd.run('code', panes.pB.buf, 0, 0, 'hi')
         await waitFor(() => created?.views[0]?.ele)
         await clearStartup(created)
         fake.push(Fake.event('session.execution.started', { sessionID: 'ses-reconnect' }))
         fake.push(Fake.event('session.step.started', { sessionID: 'ses-reconnect', assistantMessageID: 'm1', agent: 'build', model: { id: 'test-model', providerID: 'goat' } }))
         // the started event for this part is what the reconnect dropped
         fake.push(Fake.event('session.text.delta', { sessionID: 'ses-reconnect', assistantMessageID: 'm1', ordinal: 0, delta: 'the dropped start' }))
         await waitFor(() => created.views[0].ele.querySelector('.code-msg-assistant[data-partid="m1:text:0"]'))
         partEl = created.views[0].ele.querySelector('.code-msg-assistant[data-partid="m1:text:0"]')
         equal(created.views[0].ele.querySelectorAll('.code-msg-thinking').length,
               0,
               'a text delta with no started event does not draw a thinking block')
         equal(partEl.textContent.includes('the dropped start'),
               true,
               'the delta streams into the part its own id names')

         fake.push(Fake.event('session.text.ended', { sessionID: 'ses-reconnect', assistantMessageID: 'm1', ordinal: 0, text: 'the whole answer' }))
         await waitFor(() => [ ...created.views[0].ele.querySelectorAll('.code-msg-assistant') ].some(el => el.textContent.includes('the whole answer')) ? 1 : 0)

         msgs = [ ...created.views[0].ele.querySelectorAll('.code-msg-assistant') ]
         equal(msgs.length, 1, 'the ended part finishes the message the delta opened')
         equal(msgs[0].textContent.includes('the whole answer'),
               true,
               'the assistant message holds the whole answer')
         equal(msgs[0].dataset.partid, 'm1:text:0',
               'the delta and the ended part share the derived part id')
       }
       finally {
         panes.pB.setBuf = orig
       }
     })

// A re-render can take away the element a text part's started event drew, so
// its next delta has no message to append to. The delta has to open the
// assistant box itself, and the ended part has to finish that same message.
test('reconnect', 'a text delta with no element opens the assistant box',
     async () => {
       let created, fake, orig, panes

       ({ panes } = await setupStart())

       fake = Fake.make({ responses: { 'session.create': { id: 'ses-reconnect-el', time: { created: 1 } },
                                       'session.update': {},
                                       'session.switchAgent': {},
                                       'session.switchModel': {},
                                       'session.prompt': {} } })

       orig = panes.pB.setBuf.bind(panes.pB)
       panes.pB.setBuf = (b, spec, cb) => {
                           if (b?.mode?.key == 'code') {
                             b.vars('code').client = fake
                             created = b
                           }
                           return orig(b, spec, cb)
                         }

       try {
         let msgs

         Cmd.run('code', panes.pB.buf, 0, 0, 'hi')
         await waitFor(() => created?.views[0]?.ele)
         await clearStartup(created)
         fake.push(Fake.event('session.execution.started', { sessionID: 'ses-reconnect-el' }))
         fake.push(Fake.event('session.step.started', { sessionID: 'ses-reconnect-el', assistantMessageID: 'm1', agent: 'build', model: { id: 'test-model', providerID: 'goat' } }))
         fake.push(Fake.event('session.text.started', { sessionID: 'ses-reconnect-el', assistantMessageID: 'm1', ordinal: 0 }))
         await waitFor(() => created.views[0].ele.querySelector('.code-msg-assistant[data-partid="m1:text:0"]'))
         // the re-render drops the element but the stream keeps the part id
         Ui.clearMsgs(created)
         equal(created.views[0].ele.querySelector('.code-msg-assistant[data-partid="m1:text:0"]'),
               null,
               'the element is gone before the delta')

         fake.push(Fake.event('session.text.delta', { sessionID: 'ses-reconnect-el', assistantMessageID: 'm1', ordinal: 0, delta: 'the first half' }))
         await wait(50)
         equal(created.views[0].ele.querySelectorAll('.code-msg-thinking').length,
               0,
               'the delta does not draw a thinking block')
         equal(created.views[0].ele.querySelectorAll('.code-msg-assistant[data-partid="m1:text:0"]').length,
               1,
               'the delta opens the assistant box')

         fake.push(Fake.event('session.text.ended', { sessionID: 'ses-reconnect-el', assistantMessageID: 'm1', ordinal: 0, text: 'the whole answer' }))
         await waitFor(() => [ ...created.views[0].ele.querySelectorAll('.code-msg-assistant') ].some(el => el.textContent.includes('the whole answer')) ? 1 : 0)

         msgs = [ ...created.views[0].ele.querySelectorAll('.code-msg-assistant') ]
         equal(msgs.length, 1, 'the ended part finishes the box the delta opened')
         equal(msgs[0].textContent.includes('the whole answer'),
               true,
               'the assistant message holds the whole answer')
       }
       finally {
         panes.pB.setBuf = orig
       }
     })

test('thinking', 'a delta does not duplicate a block in the tab that has one',
     () => {
       let buf, dom, one, two

       setupPanes()
       dom = globalThis.document
       one = fakeOut(dom, 0)
       two = fakeOut(dom, 'abc')
       buf = fakeThinkBuf([ one, two ])
       // The first view lacks the block; the second has it. Today the decision
       // is made from the first view and applied to both, so the second gets a
       // second block with the same part id.
       Ui.appendThinking(buf, 'delta', 'p1', 0, 0)
       Ui.flushThink(buf)
       equal(two.box.querySelectorAll('.code-msg-thinking[data-partid="p1"]').length, 1)
       equal(two.box.querySelector('.code-msg-thinking[data-partid="p1"] .code-msg-text').textContent,
             'abcdelta')
     })

test('thinking', 'a delta creates the block in the tab that lacks one',
     () => {
       let buf, dom, one, two

       setupPanes()
       dom = globalThis.document
       one = fakeOut(dom, 'x')
       two = fakeOut(dom, 0)
       buf = fakeThinkBuf([ one, two ])
       // The first view has the block, so today the delta is only buffered and
       // flushed into boxes that already have the element: the second view
       // never gets the block at all.
       Ui.appendThinking(buf, 'delta', 'p1', 0, 0)
       Ui.flushThink(buf)
       equal(two.box.querySelectorAll('.code-msg-thinking[data-partid="p1"]').length, 1)
       equal(two.box.querySelector('.code-msg-thinking[data-partid="p1"] .code-msg-text').textContent,
             'delta')
       equal(one.box.querySelector('.code-msg-thinking[data-partid="p1"] .code-msg-text').textContent,
             'xdelta')
     })

// A second view of the same buf starts empty when it is opened in another
// window: content is only copied within one window. The delta has to reach
// that box, but handlePartDelta asked the one view anyView returned and
// returned before the per-box draw, so the box without the block never got it.
test('thinking box', 'a box that lacks the block gets it from the next delta',
     async () => {
       let fake, panes, turn

       ({ panes } = await setupStart())
       fake = Fake.make({ responses: { 'session.create': { id: 'ses-thinkbox', time: { created: 1 } },
                                       'session.update': {},
                                       'session.switchAgent': {},
                                       'session.switchModel': {},
                                       'session.prompt': {} } })
       turn = startTurn(panes, fake, 0)
       try {
         let buf, v0, v1

         await waitFor(() => turn.buf()?.views[0]?.ele)
         buf = turn.buf()
         fake.push(Fake.event('session.execution.started', { sessionID: 'ses-thinkbox' }))
         fake.push(Fake.event('session.step.started', { sessionID: 'ses-thinkbox', assistantMessageID: 'm1', agent: 'build', model: { id: 'test-model', providerID: 'goat' } }))
         fake.push(Fake.event('session.text.started', { sessionID: 'ses-thinkbox', assistantMessageID: 'm1', ordinal: 0 }))
         await waitFor(() => buf.views[0].ele.querySelector('.code-msg-assistant[data-partid="m1:text:0"]'))

         // a thinking block for the part in this view only
         v0 = buf.views[0]
         plantThinking(v0, 'm1:text:0', 'first')
         v0.ele.querySelectorAll('.code-msg-assistant').forEach(el => el.remove())

         // the second window's view holds none of the transcript
         await openElsewhere(panes, buf)
         v1 = buf.views[1]
         equal(buf.views.length, 2, 'the buf has two views')
         equal(v1.ele.querySelector('.code-msg-thinking[data-partid="m1:text:0"]') == null,
               true,
               'the second view starts without the block')

         fake.push(Fake.event('session.text.delta', { sessionID: 'ses-thinkbox', assistantMessageID: 'm1', ordinal: 0, delta: 'second' }))
         // the box that has the block takes the delta in both worlds, so it is
         // the state to wait on; the other box is what the assertions judge
         await waitFor(() => v0.ele.querySelector('.code-msg-thinking[data-partid="m1:text:0"] .code-msg-text')?.textContent == 'firstsecond', 2000)

         equal(v0.ele.querySelector('.code-msg-thinking[data-partid="m1:text:0"] .code-msg-text').textContent,
               'firstsecond',
               'the view that held the block takes the delta')
         equal(v1.ele.querySelectorAll('.code-msg-thinking[data-partid="m1:text:0"]').length,
               1,
               'the next delta creates the block in the view that lacks it')
         equal(v1.ele.querySelector('.code-msg-thinking[data-partid="m1:text:0"] .code-msg-text')?.textContent,
               'second',
               'the box that lacked the block carries the delta')
       }
       finally {
         panes.pB.setBuf = turn.orig
       }
     })

// A split copies the transcript into the new view, but its editors belong to
// the view that owns them. chunkText fans out to every view on the buffer, so
// calling it once per box appended the delta once per view; the copied box had
// no editor of its own, so it stayed empty.
test('thinking box', 'a split view gets each delta once',
     async () => {
       let fake, panes, turn

       ({ panes } = await setupStart())
       fake = Fake.make({ responses: { 'session.create': { id: 'ses-splitbox', time: { created: 1 } },
                                       'session.update': {},
                                       'session.switchAgent': {},
                                       'session.switchModel': {},
                                       'session.prompt': {} } })
       turn = startTurn(panes, fake, 0)
       try {
         let buf, v0, v1

         await waitFor(() => turn.buf()?.views[0]?.ele)
         buf = turn.buf()
         fake.push(Fake.event('session.execution.started', { sessionID: 'ses-splitbox' }))
         fake.push(Fake.event('session.step.started', { sessionID: 'ses-splitbox', assistantMessageID: 'm1', agent: 'build', model: { id: 'test-model', providerID: 'goat' } }))
         fake.push(Fake.event('session.text.started', { sessionID: 'ses-splitbox', assistantMessageID: 'm1', ordinal: 0 }))
         await waitFor(() => buf.views[0].ele.querySelector('.code-msg-assistant[data-partid="m1:text:0"]'))

         Pane.split()
         await waitFor(() => buf.views.length == 2 && buf.views[1].ele)
         await wait(100)
         v0 = buf.views[0]
         v1 = buf.views[1]
         equal(Boolean(v0.vars('code').partEds?.['m1:text:0']), true, 'the first view owns the editor')
         equal(Boolean(v1.vars('code').partEds?.['m1:text:0']), false, 'the copied view has no editor of its own')

         fake.push(Fake.event('session.text.delta', { sessionID: 'ses-splitbox', assistantMessageID: 'm1', ordinal: 0, delta: 'ab' }))
         // the view that owns the editor takes the delta in both worlds; the
         // copied box is what the assertions judge
         await waitFor(() => v0.ele.querySelector('.code-msg-assistant[data-partid="m1:text:0"] .cm-content')?.textContent, 2000)
         Ui.flushText(buf)
         await wait(50)

         equal(v0.ele.querySelector('.code-msg-assistant[data-partid="m1:text:0"] .cm-content').textContent,
               'ab',
               'the view with the editor takes the delta once')
         equal(v1.ele.querySelector('.code-msg-assistant[data-partid="m1:text:0"] .cm-content').textContent,
               'ab',
               'the copied view shows the same text')
       }
       finally {
         panes.pB.setBuf = turn.orig
       }
     })

test('order', 'stop marker comes before the model footer',
     async () => {
       let created, fake, orig, panes

       ({ panes } = await setupStart())

       fake = Fake.make({ responses: { 'session.create': { id: 'ses-stop', time: { created: 1 } },
                                       'session.update': {},
                                       'session.switchAgent': {},
                                       'session.switchModel': {},
                                       'session.prompt': {} } })

       orig = panes.pB.setBuf.bind(panes.pB)
       panes.pB.setBuf = (b, spec, cb) => {
                           if (b?.mode?.key == 'code') {
                             b.vars('code').client = fake
                             created = b
                           }
                           return orig(b, spec, cb)
                         }

       try {
         let order, w

         Cmd.run('code', panes.pB.buf, 0, 0, 'hi')
         await waitFor(() => created?.views[0]?.ele)
         await waitFor(() => created.vars('code').busy)

         // Stopping marks the buffer, then the interrupt resolves the turn.
         created.vars('code').agentStopped = 1
         fake.push(Fake.event('session.execution.interrupted', { sessionID: 'ses-stop' }))
         await waitFor(() => created.views[0].ele.querySelector('.code-msg-stopped'))

         w = created.views[0].ele.querySelector('.code-w')
         order = [ ...w.querySelectorAll('.code-msg') ].map(el => {
                                                              if (el.querySelector('.code-msg-model'))
                                                                return 'model'
                                                              if (Css.has(el, 'code-msg-stopped'))
                                                                return 'stopped'
                                                              if (Css.has(el, 'code-msg-assistant'))
                                                                return 'assistant'
                                                              if (Css.has(el, 'code-msg-user'))
                                                                return 'user'
                                                              return 'other'
                                                            })
         equal(order.includes('stopped'), true, 'the stop marker is rendered: ' + order.join(','))
         equal(order.indexOf('model') > order.indexOf('stopped'),
               true,
               'stop marker must come before the model footer: ' + order.join(','))
         equal(w.querySelector('.code-msg-stopped .code-markdown-ed'), null,
               'the stop marker does not build a markdown editor')
       }
       finally {
         panes.pB.setBuf = orig
       }
     })

test('send', 'the user message takes the message id the server gives it',
     async () => {
       let created, fake, orig, panes

       ({ panes } = await setupStart())

       fake = Fake.make({ responses: { 'session.create': { id: 'ses-id', time: { created: 1 } },
                                       'session.update': {},
                                       'session.switchAgent': {},
                                       'session.switchModel': {},
                                       'session.prompt': { id: 'msg_real1' } } })

       orig = panes.pB.setBuf.bind(panes.pB)
       panes.pB.setBuf = (b, spec, cb) => {
                           if (b?.mode?.key == 'code') {
                             b.vars('code').client = fake
                             created = b
                           }
                           return orig(b, spec, cb)
                         }

       try {
         let w

         Cmd.run('code', panes.pB.buf, 0, 0, 'hi')
         await waitFor(() => created?.views[0]?.ele?.querySelector('[data-messageid="msg_real1"]'))

         w = created.views[0].ele.querySelector('.code-w')
         equal(w.querySelectorAll('[data-messageid^="tmp_"]').length, 0, 'no placeholder ids are left')
         equal(w.querySelector('.code-msg-user').dataset.messageid, 'msg_real1')
       }
       finally {
         panes.pB.setBuf = orig
       }
     })

function startTurn
(panes, fake, buf) {
  let orig

  orig = panes.pB.setBuf.bind(panes.pB)
  panes.pB.setBuf = (b, spec, cb) => {
                      if (b?.mode?.key == 'code') {
                        b.vars('code').client = fake
                        buf = b
                      }
                      return orig(b, spec, cb)
                    }
  Cmd.run('code', panes.pB.buf, 0, 0, 'hi')
  return { orig, buf: () => buf }
}

test('net', 'stops a turn that has produced nothing',
     async () => {
       let fake, panes, turn

       ({ panes } = await setupStart())
       fake = Fake.make({ responses: { 'session.create': { id: 'ses-net', time: { created: 1 } },
                                       'session.update': {},
                                       'session.switchAgent': {},
                                       'session.switchModel': {},
                                       'session.prompt': {},
                                       'session.interrupt': { interrupted: true } } })
       turn = startTurn(panes, fake, 0)
       try {
         await waitFor(() => turn.buf()?.vars('code').turnActive)
         await waitFor(() => turn.buf().vars('code').streamActive)

         Code.onNetworkChange({ hasNetwork: 0 })
         await waitFor(() => fake._calls.some(c => c.name == 'session.interrupt'))

         fake.push(Fake.event('session.execution.interrupted', { sessionID: 'ses-net' }))
         await waitFor(() => turn.buf().vars('code').busy == 0)

         equal(turn.buf().views[0].ele.querySelectorAll('.code-msg-stopped').length,
               1,
               'the stopped turn is marked')
         equal(turn.buf().views[0].ele.querySelector('.code-msg-stopped').textContent.includes('network went away'),
               true,
               'the marker says the network went away')
         equal(turn.buf().vars('code').turnActive, 0, 'the turn is no longer active')
       }
       finally {
         panes.pB.setBuf = turn.orig
       }
     })

test('net', 'clears when the turn settled before the interrupt landed',
     async () => {
       let fake, panes, turn

       ({ panes } = await setupStart())
       fake = Fake.make({ responses: { 'session.create': { id: 'ses-net', time: { created: 1 } },
                                       'session.update': {},
                                       'session.switchAgent': {},
                                       'session.switchModel': {},
                                       'session.prompt': {},
                                       'session.interrupt': { interrupted: false } } })
       turn = startTurn(panes, fake, 0)
       try {
         await waitFor(() => turn.buf()?.vars('code').turnActive)
         await waitFor(() => turn.buf().vars('code').streamActive)

         Code.onNetworkChange({ hasNetwork: 0 })
         await waitFor(() => fake._calls.some(c => c.name == 'session.interrupt'))
         await waitFor(() => turn.buf().vars('code').busy == 0)

         equal(turn.buf().vars('code').recovering, 0, 'the buffer is usable again')
         equal(turn.buf().views[0].ele.querySelector('.code-under-status').innerText,
               'OK',
               'the status is restored')
       }
       finally {
         panes.pB.setBuf = turn.orig
       }
     })

test('net', 'warns without stopping a turn that has output',
     async () => {
       let fake, panes, turn

       ({ panes } = await setupStart())
       fake = Fake.make({ responses: { 'session.create': { id: 'ses-net', time: { created: 1 } },
                                       'session.update': {},
                                       'session.switchAgent': {},
                                       'session.switchModel': {},
                                       'session.prompt': {},
                                       'session.interrupt': { interrupted: true } } })
       turn = startTurn(panes, fake, 0)
       try {
         await waitFor(() => turn.buf()?.vars('code').turnActive)
         await waitFor(() => turn.buf().vars('code').streamActive)

         fake.push(Fake.event('session.execution.started', { sessionID: 'ses-net' }))
         fake.push(Fake.event('session.step.started', { sessionID: 'ses-net', assistantMessageID: 'm1', agent: 'build', model: { id: 'test-model', providerID: 'goat' } }))
         fake.push(Fake.event('session.text.started', { sessionID: 'ses-net', assistantMessageID: 'm1', ordinal: 0 }))
         fake.push(Fake.event('session.text.delta', { sessionID: 'ses-net', assistantMessageID: 'm1', ordinal: 0, delta: 'working' }))
         await waitFor(() => turn.buf().vars('code').gotContent)

         Code.onNetworkChange({ hasNetwork: 1 })
         await wait(50)

         equal(fake._calls.some(c => c.name == 'session.interrupt'), false, 'the turn is left running')
         equal(turn.buf().vars('code').turnActive, 1, 'the turn is still active')
         await waitFor(() => turn.buf().views[0].ele.querySelector('.code-msg-log'))
         equal(turn.buf().views[0].ele.querySelector('.code-msg-log').textContent.includes('Network changed'),
               true,
               'the warning is visible')
       }
       finally {
         panes.pB.setBuf = turn.orig
       }
     })

test('net', 'ignores a change when no turn is active',
     async () => {
       let buf, fake

       ({ buf } = await setup())
       fake = Fake.make({ responses: { 'session.interrupt': { interrupted: true } } })
       buf.vars('code').client = fake
       buf.vars('code').busy = 1
       buf.vars('code').turnActive = 0

       Code.onNetworkChange({ hasNetwork: 0 })
       await wait(50)

       equal(fake._calls.some(c => c.name == 'session.interrupt'), false, 'loading is not a turn')
     })

test('net', 'reports a failed stop and leaves the turn busy',
     async () => {
       let fake, panes, turn

       ({ panes } = await setupStart())
       fake = Fake.make({ responses: { 'session.create': { id: 'ses-net', time: { created: 1 } },
                                       'session.update': {},
                                       'session.switchAgent': {},
                                       'session.switchModel': {},
                                       'session.prompt': {},
                                       'session.interrupt': new Error('nope') } })
       turn = startTurn(panes, fake, 0)
       try {
         let before, yells

         await waitFor(() => turn.buf()?.vars('code').turnActive)
         await waitFor(() => turn.buf().vars('code').streamActive)
         before = Mess.messages().length

         Code.onNetworkChange({ hasNetwork: 0 })
         await waitFor(() => fake._calls.some(c => c.name == 'session.interrupt'))
         await waitFor(() => yellsSince(before).some(t => t.includes('Stop failed')))

         yells = yellsSince(before)
         equal(yells.some(t => t.includes('Stop failed: nope')), true, 'the error is reported')
         equal(turn.buf().vars('code').busy, 1, 'the turn is still marked busy')
         equal(turn.buf().vars('code').recovering, 0, 'a later change can try again')
         equal(turn.buf().views[0].ele.querySelectorAll('.code-msg-stopped').length, 0,
               'no stop marker is added')
       }
       finally {
         panes.pB.setBuf = turn.orig
       }
     })

test('execute', 'shows the code and nested call count',
     async () => {
       let created, fake, orig, panes

       ({ panes } = await setupStart())

       fake = Fake.make({ responses: { 'session.create': { id: 'ses-exec', time: { created: 1 } },
                                       'session.update': {},
                                       'session.switchAgent': {},
                                       'session.switchModel': {},
                                       'session.prompt': {} } })

       orig = panes.pB.setBuf.bind(panes.pB)
       panes.pB.setBuf = (b, spec, cb) => {
                           if (b?.mode?.key == 'code') {
                             b.vars('code').client = fake
                             created = b
                           }
                           return orig(b, spec, cb)
                         }

       try {
         let el, label

         Cmd.run('code', panes.pB.buf, 0, 0, 'hi')
         await waitFor(() => created?.views[0]?.ele)
         await waitFor(() => created.vars('code').sessionID)

         fake.push(Fake.event('session.tool.called', { id: 'call-exec',
                                                       sessionID: 'ses-exec',
                                                       assistantMessageID: 'm1',
                                                       name: 'execute',
                                                       input: { code: 'return 1' },
                                                       metadata: {} }))
         await waitFor(() => created.views[0].ele.querySelector('.code-msg-tool[data-callid="call-exec"] .code-code-ed'))
         el = created.views[0].ele.querySelector('.code-msg-tool[data-callid="call-exec"]')
         label = el.querySelector('.code-msg-label')
         equal(label.innerText, 'Execute')

         fake.push(Fake.event('session.tool.progress', { id: 'call-exec',
                                                         sessionID: 'ses-exec',
                                                         assistantMessageID: 'm1',
                                                         name: 'execute',
                                                         metadata: { toolCalls: [ { tool: 'read', status: 'completed' } ] } }))
         await waitFor(() => label.innerText == 'Execute (1 call)')

         fake.push(Fake.event('session.tool.success', { id: 'call-exec',
                                                        sessionID: 'ses-exec',
                                                        assistantMessageID: 'm1',
                                                        name: 'execute',
                                                        content: [ { type: 'text', text: '1' } ],
                                                        metadata: { toolCalls: [ { tool: 'read', status: 'completed' } ] } }))
         await waitFor(() => label.innerText == 'Execute (1 call) ✔')
         equal(el.querySelector('.code-msg-mark').textContent, '✔', 'the end mark is the mono tick')
         await waitFor(() => el.querySelector('.code-msg-result'))
         equal(el.querySelector('.code-msg-result').innerText, '1', 'the tool output is shown')
         equal(Boolean(el.querySelector('.code-code-ed')), true, 'the code is still shown')
       }
       finally {
         panes.pB.setBuf = orig
       }
     })

test('execute', 'the end marks are mono ticks in their own upright span',
     async () => {
       let created, fake, orig, panes

       ({ panes } = await setupStart())

       fake = Fake.make({ responses: { 'session.create': { id: 'ses-mark', time: { created: 1 } },
                                       'session.update': {},
                                       'session.switchAgent': {},
                                       'session.switchModel': {},
                                       'session.prompt': {} } })

       orig = panes.pB.setBuf.bind(panes.pB)
       panes.pB.setBuf = (b, spec, cb) => {
                           if (b?.mode?.key == 'code') {
                             b.vars('code').client = fake
                             created = b
                           }
                           return orig(b, spec, cb)
                         }

       try {
         let el, label

         Cmd.run('code', panes.pB.buf, 0, 0, 'hi')
         await waitFor(() => created?.views[0]?.ele)
         await waitFor(() => created.vars('code').sessionID)
         fake.push(Fake.event('session.execution.started', { sessionID: 'ses-mark' }))
         fake.push(Fake.event('session.step.started', { sessionID: 'ses-mark', assistantMessageID: 'm1', agent: 'build', model: { id: 'test-model', providerID: 'goat' } }))

         // A file read: no mark while it runs, the mono tick when it ends.
         fake.push(Fake.event('session.tool.called', { id: 'call-read',
                                                       sessionID: 'ses-mark',
                                                       assistantMessageID: 'm1',
                                                       name: 'read',
                                                       input: { path: '/tmp/x.mjs' } }))
         await waitFor(() => created.views[0].ele.querySelector('.code-msg-tool[data-callid="call-read"] .code-file'))
         el = created.views[0].ele.querySelector('.code-msg-tool[data-callid="call-read"]')
         equal(Boolean(el.querySelector('.code-msg-mark')), false, 'a running read has no end mark')

         fake.push(Fake.event('session.tool.success', { id: 'call-read',
                                                        sessionID: 'ses-mark',
                                                        assistantMessageID: 'm1',
                                                        name: 'read',
                                                        content: [ { type: 'text', text: 'contents' } ] }))
         await waitFor(() => created.views[0].ele.querySelector('.code-msg-tool[data-callid="call-read"] .code-msg-mark'))
         el = created.views[0].ele.querySelector('.code-msg-tool[data-callid="call-read"]')
         label = el.querySelector('.code-msg-label')
         equal(el.querySelector('.code-msg-mark').textContent, '✔', 'a finished read ticks')
         equal(label.innerText.endsWith('✔'), true, 'the tick is at the end of the label')
         equal(label.innerText.includes('✔️'), false, 'the emoji tick is gone')
         equal(label.querySelector('.code-msg-mark').classList.contains('code-msg-mark'), true,
               'the tick is in the upright mark span')
       }
       finally {
         panes.pB.setBuf = orig
       }
     })

// A search's output is a record stream and a fetched page is already markdown,
// so both are drawn as markdown under the line: the labels become a result list,
// its links open, and its tables are tables. The line's own word is still the
// handle that opens the block.
test('web', 'a search is drawn as results, not as its record stream',
     async () => {
       let created, fake, orig, panes

       ({ panes } = await setupStart())

       fake = Fake.make({ responses: { 'session.create': { id: 'ses-web', time: { created: 1 } },
                                       'session.update': {},
                                       'session.switchAgent': {},
                                       'session.switchModel': {},
                                       'session.prompt': {} } })

       orig = panes.pB.setBuf.bind(panes.pB)
       panes.pB.setBuf = (b, spec, cb) => {
                           if (b?.mode?.key == 'code') {
                             b.vars('code').client = fake
                             created = b
                           }
                           return orig(b, spec, cb)
                         }

       try {
         let el, out

         out = [ 'Title: GVM 22.04 release notes',
                 'URL: https://greenbone.github.io/docs/latest/22.04/',
                 'Published: 2025-01-02T00:00:00.000Z',
                 'Author: N/A',
                 'Highlights:',
                 '## GVM 22.04 release notes',
                 '',
                 '| Package | Version |',
                 '| --- | --- |',
                 '| gvmd | 22.4 |' ].join('\n')
         Cmd.run('code', panes.pB.buf, 0, 0, 'hi')
         await waitFor(() => created?.views[0]?.ele)
         await waitFor(() => created.vars('code').sessionID)
         fake.push(Fake.event('session.execution.started', { sessionID: 'ses-web' }))
         fake.push(Fake.event('session.tool.called', { id: 'call-web',
                                                       sessionID: 'ses-web',
                                                       assistantMessageID: 'm1',
                                                       name: 'websearch',
                                                       input: { query: 'gvmd 22.04' } }))
         fake.push(Fake.event('session.tool.success', { id: 'call-web',
                                                        sessionID: 'ses-web',
                                                        assistantMessageID: 'm1',
                                                        name: 'websearch',
                                                        content: [ { type: 'text', text: out } ],
                                                        metadata: { results: 1 } }))
         await waitFor(() => created.views[0].ele.querySelector('.code-msg-tool[data-callid="call-web"] .code-markdown-ed'))
         el = created.views[0].ele.querySelector('.code-msg-tool[data-callid="call-web"]')
         equal(el.querySelector('.code-msg-under'), null, 'the record stream is not drawn as plain text')
         equal(el.querySelector('.code-msg-label').innerText.includes('(1 results)'), true,
               'the label still says how many hits came back')
         equal(el.querySelector('.code-msg-word')?.dataset.run, 'toggle details',
               'and its word still opens the block')
         equal(el.querySelector('.code-md-link')?.dataset.path, 'https://greenbone.github.io/docs/latest/22.04/',
               'the hit URL is a link')
         equal(el.querySelector('.code-md-table th')?.textContent, 'Package',
               'the hits table is a table widget')
         equal(el.querySelector('.cm-content').textContent.includes('Highlights:'), false,
               'the record labels do not survive the render')
         equal(el.querySelector('.cm-content').textContent.includes('**GVM'), false,
               'and neither does the markdown punctuation')
         equal(el.querySelector('.code-markdown-ed > .code-msg-rail')?.dataset.run, 'toggle details',
               'the strip down the long result puts it away')
       }
       finally {
         panes.pB.setBuf = orig
       }
     })

test('web', 'a fetched page is drawn as markdown, and an error stays plain',
     async () => {
       let created, fake, orig, panes

       ({ panes } = await setupStart())

       fake = Fake.make({ responses: { 'session.create': { id: 'ses-fetch', time: { created: 1 } },
                                       'session.update': {},
                                       'session.switchAgent': {},
                                       'session.switchModel': {},
                                       'session.prompt': {} } })

       orig = panes.pB.setBuf.bind(panes.pB)
       panes.pB.setBuf = (b, spec, cb) => {
                           if (b?.mode?.key == 'code') {
                             b.vars('code').client = fake
                             created = b
                           }
                           return orig(b, spec, cb)
                         }

       try {
         let el

         Cmd.run('code', panes.pB.buf, 0, 0, 'hi')
         await waitFor(() => created?.views[0]?.ele)
         await waitFor(() => created.vars('code').sessionID)
         fake.push(Fake.event('session.execution.started', { sessionID: 'ses-fetch' }))
         fake.push(Fake.event('session.tool.called', { id: 'call-fetch',
                                                       sessionID: 'ses-fetch',
                                                       assistantMessageID: 'm1',
                                                       name: 'webfetch',
                                                       input: { url: 'https://example.com/docs' } }))
         fake.push(Fake.event('session.tool.success', { id: 'call-fetch',
                                                        sessionID: 'ses-fetch',
                                                        assistantMessageID: 'm1',
                                                        name: 'webfetch',
                                                        content: [ { type: 'text', text: '# A page\n\nsee [the docs](https://example.com/docs)' } ] }))
         await waitFor(() => created.views[0].ele.querySelector('.code-msg-tool[data-callid="call-fetch"] .code-markdown-ed'))
         el = created.views[0].ele.querySelector('.code-msg-tool[data-callid="call-fetch"]')
         equal(el.querySelector('.code-md-link')?.dataset.path, 'https://example.com/docs',
               'a link in the page opens')
         equal(el.querySelector('.cm-content').textContent.includes('# A page'), false,
               'the heading mark is hidden')
         // An error is a message, not markdown, so it keeps the plain block.
         fake.push(Fake.event('session.tool.called', { id: 'call-fetcherr',
                                                       sessionID: 'ses-fetch',
                                                       assistantMessageID: 'm1',
                                                       name: 'webfetch',
                                                       input: { url: 'https://example.com/gone' } }))
         fake.push(Fake.event('session.tool.failed', { id: 'call-fetcherr',
                                                       sessionID: 'ses-fetch',
                                                       assistantMessageID: 'm1',
                                                       name: 'webfetch',
                                                       content: [],
                                                       error: 'fetch failed' }))
         await waitFor(() => created.views[0].ele.querySelector('.code-msg-tool[data-callid="call-fetcherr"] .code-msg-under'))
         el = created.views[0].ele.querySelector('.code-msg-tool[data-callid="call-fetcherr"]')
         equal(el.querySelector('.code-markdown-ed'), null, 'the failure is not rendered as markdown')
         equal(el.querySelector('.code-msg-under').textContent, 'fetch failed', 'it is the plain block')
       }
       finally {
         panes.pB.setBuf = orig
       }
     })

test('subagent', 'task prompt stays in main, child output goes to its tab',
     async () => {
       let created, fake, orig, panes, prompt

       ({ panes } = await setupStart())

       prompt = 'Find where the minimap is configured'
       fake = Fake.make({ responses: { 'session.create': { id: 'ses-sub', time: { created: 1 } },
                                       'session.update': {},
                                       'session.switchAgent': {},
                                       'session.switchModel': {},
                                       'session.prompt': {} } })

       orig = panes.pB.setBuf.bind(panes.pB)
       panes.pB.setBuf = (b, spec, cb) => {
                           if (b?.mode?.key == 'code') {
                             b.vars('code').client = fake
                             created = b
                           }
                           return orig(b, spec, cb)
                         }

       try {
         let box, el, input, main, w

         Cmd.run('code', panes.pB.buf, 0, 0, 'hi')
         await waitFor(() => created?.views[0]?.ele)
         await waitFor(() => created.vars('code').sessionID)
         input = { description: 'Explore minimap', agent: 'explore', prompt }
         fake.push(Fake.event('session.execution.started', { sessionID: 'ses-sub' }))
         fake.push(Fake.event('session.step.started', { sessionID: 'ses-sub', assistantMessageID: 'm1', agent: 'build', model: { id: 'test-model', providerID: 'goat' } }))
         fake.push(Fake.event('session.tool.called', { id: 'call-sub',
                                                       sessionID: 'ses-sub',
                                                       assistantMessageID: 'm1',
                                                       name: 'subagent',
                                                       metadata: { sessionID: 'ses-child' },
                                                       input }))
         await waitFor(() => created.views[0].ele.querySelector('.code-msg-tool[data-callid="call-sub"]'))
         w = created.views[0].ele.querySelector('.code-w')
         main = w.querySelector('.code-out-main')
         el = w.querySelector('.code-msg-tool[data-callid="call-sub"]')
         equal(el.closest('.code-out') == main, true, 'the task line stays in the main transcript')
         equal(el.querySelector('.code-msg-prompt'), null,
               'the task prompt is not in the main transcript')
         equal(el.querySelector('.code-msg-subagent-task').textContent, 'Task',
               'the Task marker is tinted for subagents')
         equal(el.querySelector('.code-msg-under'), null,
               'no result while the subagent runs')

         box = w.querySelector('.code-out[data-sessionid="ses-child"]')
         equal(Boolean(box), true, 'the child session gets its own tab')
         equal(box.querySelector('.code-out-prompt'), null,
               'no header block: a prompt is a message now')
         equal(box.querySelectorAll('.code-msg-user').length, 0,
               'and it is not drawn until the server delivers it')
         equal(Css.has(box, 'code-out-shown'), false, 'the tab is hidden while main is shown')
         equal(box.querySelectorAll('.code-msg-assistant').length, 0, 'the tab starts empty')

         // The prompt the lane was given, as the server reports it: queued, then
         // delivered as a message. A tool-called lane goes through the same
         // `session.prompt` the buffer's own turn does, so this is the real flow
         // and not a special case for subsessions.
         fake.push(Fake.event('session.inbox.enqueued', { sessionID: 'ses-child', inboxID: 'u-child', item: { type: 'user', payload: { text: prompt }, delivery: 'steer' } }))
         equal(box.querySelectorAll('.code-msg-user').length, 0,
               'a queued prompt is not a message yet')
         fake.push(Fake.event('session.inbox.delivered', { sessionID: 'ses-child', inboxID: 'u-child' }))
         await waitFor(() => box.querySelector('.code-msg-user'))
         equal(box.querySelector('.code-msg-user .code-msg-text').textContent, prompt,
               'the prompt is in the tab as a user message')
         equal(box.querySelectorAll('.code-out-prompt').length, 0,
               'and not twice, as a header and a message')

         // the child session's output goes to its own tab
         fake.push(Fake.event('session.step.started', { sessionID: 'ses-child', assistantMessageID: 'c1', agent: 'explore', model: { id: 'test-model', providerID: 'goat' } }))
         fake.push(Fake.event('session.text.started', { sessionID: 'ses-child', assistantMessageID: 'c1', ordinal: 0 }))
         await waitFor(() => box.querySelector('.code-msg-assistant'))
         equal(main.querySelectorAll('.code-msg-assistant.code-msg-subagent').length, 0,
               'none of the child output reaches the main transcript')
         equal(box.querySelector('.code-msg-assistant').dataset.messageid, 'c1',
               'the message belongs to the child session')

         fake.push(Fake.event('session.tool.success', { id: 'call-sub',
                                                        sessionID: 'ses-sub',
                                                        assistantMessageID: 'm1',
                                                        name: 'subagent',
                                                        metadata: {},
                                                        content: [ { type: 'text', text: 'found it' } ] }))
         await waitFor(() => box.textContent.includes('found it'))
         el = w.querySelector('.code-msg-tool[data-callid="call-sub"]')
         equal(box.querySelector('.code-msg-user .code-msg-text').textContent, prompt,
               'the prompt stays in the tab after completion')
         equal(el.querySelector('.code-msg-under'), null,
               'the result is not repeated under the task line')
         equal(box.textContent.includes('found it'), true, 'the result goes into the tab')
         equal(box.querySelector('.code-out-head').textContent.includes('✔'), true,
               'the tab marks completion')
       }
       finally {
         panes.pB.setBuf = orig
       }
     })

// A prompt typed while a lane is showing steers that child session instead of
// starting Main's turn. The server holds it in the child's inbox and delivers it
// at the next step boundary, which is the only way to correct a sub that is
// already working -- and Main is busy for as long as the task call waits on it,
// so the prompt has to be allowed while it is.
//
// A finished lane takes a prompt too: the child is prompted again and the lane
// reopens (`handleSubagentIdle` keeps it routed for exactly that).
async function setupLane
(done) {
  let buf, created, fake, orig, panes, view

  ({ panes } = await setupStart())
  fake = Fake.make({ responses: { 'session.create': { id: 'ses-main', time: { created: 1 } },
                                  'session.update': {},
                                  'session.switchAgent': {},
                                  'session.switchModel': {},
                                  'session.prompt': input => ({ id: (input.sessionID == 'ses-child') ? 'u-lane' : 'u-main' }) } })
  orig = panes.pB.setBuf.bind(panes.pB)
  panes.pB.setBuf = (b, spec, cb) => {
                      if (b?.mode?.key == 'code') {
                        b.vars('code').client = fake
                        created = b
                      }
                      return orig(b, spec, cb)
                    }
  Cmd.run('code', panes.pB.buf, 0, 0, 'hi')
  await waitFor(() => created?.views[0]?.ele)
  await waitFor(() => created.vars('code').sessionID)
  buf = created
  view = buf.views[0]
  // `Code.init` runs once for the file and every test takes its options back, so
  // a buffer made after the first one has no model of its own to inherit.
  buf.vars('code').provider = 'goat'
  buf.vars('code').model = 'test-model'
  fake.push(Fake.event('session.tool.called', { id: 'call-sub',
                                                sessionID: 'ses-main',
                                                assistantMessageID: 'm1',
                                                name: 'subagent',
                                                metadata: { sessionID: 'ses-child' },
                                                input: { description: 'Explore', agent: 'explore', prompt: 'look' } }))
  await waitFor(() => buf.vars('code').subagents?.get('ses-child'))
  if (done) {
    fake.push(Fake.event('session.tool.success', { id: 'call-sub',
                                                   sessionID: 'ses-main',
                                                   assistantMessageID: 'm1',
                                                   name: 'subagent',
                                                   metadata: {},
                                                   content: [ { type: 'text', text: 'looked' } ] }))
    fake.push(Fake.event('session.idle', { sessionID: 'ses-child' }))
    await waitFor(() => (buf.vars('code').subagents.get('ses-child').status == 'running') == 0)
  }
  Ui.setTab(buf, view, 'ses-child')
  panes.pB.focus()
  return { buf, fake, panes, view, restore: () => panes.pB.setBuf = orig }
}

function lanePromptCall
(fake) {
  return fake._calls.find(c => (c.name == 'session.prompt') && (c.input.sessionID == 'ses-child'))
}

// The harness's markdown mode is a stub -- its codemirror language loads async
// through tron -- so a code prompt has no editor to type into. The send path is
// what these cases are about, so give the buffer the text the widget would hold.
function promptWithText
(buf, text) {
  let pb

  pb = buf.vars('code').promptBuf
  pb.text = () => text
  pb.clear = () => {}
  return pb
}

async function submitLane
(rest, text) {
  let box, pb

  Cmd.run('respond', rest.buf)
  await wait(20)
  equal(Css.has(rest.view.ele.querySelector('.code-prompt-w'), 'retracted'), false,
        'the prompt opens in a lane tab')
  equal(Boolean(rest.buf.vars('code').promptBuf), true,
        'Enter made the prompt a buffer opened with its first prompt never had')
  pb = promptWithText(rest.buf, text)
  Cmd.run('submit prompt', pb)
  await waitFor(() => lanePromptCall(rest.fake))
  box = rest.view.ele.querySelector('.code-out[data-sessionid="ses-child"]')
  return box
}

test('lane prompt', 'a prompt in a lane steers that child, not Main',
     async () => {
       let rest, text

       text = 'use the parser, not the regex'
       rest = await setupLane(0)
       try {
         let box, call

         // Main is waiting on the task call, which is why the prompt could not
         // open before this change.
         equal(rest.buf.vars('code').busy, 1, 'Main is busy while the child runs')

         box = await submitLane(rest, text)
         call = lanePromptCall(rest.fake)

         equal(call.input.text, text, 'the text goes to the child')
         equal(call.input.delivery, 'steer', 'as a steer, so it lands in the running turn')
         equal(rest.fake._calls.filter(c => /switch/.test(c.name)).every(c => c.input.sessionID == 'ses-main'),
               true,
               'the child\'s agent and model are not switched')
         equal(rest.view.vars('code').tab, 'ses-child', 'the view stays on the lane')
         equal(box.querySelectorAll('.code-msg-user').length, 1, 'the prompt is drawn in the lane')
         equal(box.querySelector('.code-msg-user .code-msg-text').textContent, text, 'with the text')

         // The inbox reports the same prompt when it is delivered, and the
         // message must not be drawn a second time.
         rest.fake.push(Fake.event('session.inbox.enqueued', { sessionID: 'ses-child',
                                                               inboxID: 'u-lane',
                                                               item: { type: 'user', payload: { text }, delivery: 'steer' } }))
         rest.fake.push(Fake.event('session.inbox.delivered', { sessionID: 'ses-child', inboxID: 'u-lane' }))
         await wait(20)
         equal(box.querySelectorAll('.code-msg-user').length, 1, 'the delivery updates it, it is not drawn twice')
       }
       finally {
         rest.restore()
       }
     })

test('lane prompt', 'a finished lane takes a prompt again',
     async () => {
       let rest, text

       text = 'one more thing'
       rest = await setupLane(1)
       try {
         let box, call

         equal(rest.buf.vars('code').subagents.get('ses-child').status == 'running', false,
               'the lane has finished')

         box = await submitLane(rest, text)
         call = lanePromptCall(rest.fake)

         equal(call.input.sessionID, 'ses-child', 'the prompt goes to the finished child')
         equal(box.querySelectorAll('.code-msg-user').length >= 1, true, 'and is drawn in the lane')

         // The child running again reopens the lane.
         rest.fake.push(Fake.event('session.status', { sessionID: 'ses-child', status: { type: 'busy' } }))
         await waitFor(() => rest.buf.vars('code').subagents.get('ses-child').status == 'running')
         equal(rest.buf.vars('code').subagents.get('ses-child').status, 'running',
               'the lane says it is working again')
       }
       finally {
         rest.restore()
       }
     })

// A steer is drawn before the agent has seen it: the inbox holds it until the
// session's next step boundary, which can be the far side of a long tool call.
// The hourglass in the date line is the whole signal, and delivery takes it away.
test('steer pending', 'a lane steer shows an hourglass until the inbox delivers it',
     async () => {
       let rest, text

       text = 'use the other parser'
       rest = await setupLane(0)
       try {
         let box

         box = await submitLane(rest, text)
         equal(box.querySelector('.code-msg-ts-user .code-msg-steer-pending')?.textContent, '⏳',
               'the prompt says the child has not seen it yet')
         equal(box.querySelectorAll('.code-msg-user').length, 1, 'and is drawn once')

         // The inbox repeats the entry when it delivers it, which is the fact
         // that the child has read the prompt.
         rest.fake.push(Fake.event('session.inbox.enqueued', { sessionID: 'ses-child',
                                                               inboxID: 'u-lane',
                                                               item: { type: 'user', payload: { text }, delivery: 'steer' } }))
         rest.fake.push(Fake.event('session.inbox.delivered', { sessionID: 'ses-child',
                                                                inboxID: 'u-lane' }))
         await waitFor(() => box.querySelectorAll('.code-msg-steer-pending').length == 0)
         equal(box.querySelectorAll('.code-msg-user').length, 1,
               'the delivery leaves the message where it was drawn')
         equal(rest.buf.vars('code').steers.has('u-lane'), false,
               'and the buffer stops tracking it')
       }
       finally {
         rest.restore()
       }
     })

// A cancelled entry never became a message, so a prompt drawn while it waited has
// to go with it. The server owns the queue; the event is what removes the
// message, which keeps a cancel that lost a race to delivery truthful.
test('steer pending', 'a cancellation takes a drawn prompt away',
     async () => {
       let rest, text

       text = 'never mind'
       rest = await setupLane(0)
       try {
         let box

         box = await submitLane(rest, text)
         equal(box.querySelectorAll('.code-msg-user').length, 1, 'drawn while it waits')

         rest.fake.push(Fake.event('session.inbox.enqueued', { sessionID: 'ses-child',
                                                               inboxID: 'u-lane',
                                                               item: { type: 'user', payload: { text }, delivery: 'steer' } }))
         rest.fake.push(Fake.event('session.inbox.cancelled', { sessionID: 'ses-child',
                                                                inboxID: 'u-lane' }))
         await waitFor(() => box.querySelectorAll('.code-msg-user').length == 0)
         equal(rest.buf.vars('code').steers.has('u-lane'), false,
               'and the buffer stops tracking it')
       }
       finally {
         rest.restore()
       }
     })

// A steer lives in the inbox, not the transcript, until it is delivered, so a
// reconnect can miss its whole life -- and a prompt another client sent was never
// drawn at all. The inbox is the truth for what is still waiting, so a connect
// lists it and draws what is not drawn already.
test('steer pending', 'a reconnect draws the prompts the inbox still holds',
     async () => {
       let rest

       rest = await setupLane(0)
       try {
         let box, childItems, mainItems

         // An ordinary prompt is in the inbox too while its turn starts, and
         // `send` has drawn it already. Restoring it would show the prompt twice.
         Ui.appendMsg(rest.buf, 'user', 'already sent', undefined, undefined, { messageID: 'u-sent' })
         childItems = [ { id: 'u-script', sessionID: 'ses-child', type: 'user', payload: { text: 'from another client' }, delivery: 'steer', time: { created: 1 } } ]
         mainItems = [ { id: 'u-sent', sessionID: 'ses-main', type: 'user', payload: { text: 'already sent' }, delivery: 'steer', time: { created: 1 } } ]
         rest.fake._responses['session.inbox.list'] = input => (input.sessionID == 'ses-child') ? childItems : mainItems
         rest.fake.push(Fake.event('server.connected', {}))
         box = rest.view.ele.querySelector('.code-out[data-sessionid="ses-child"]')
         await waitFor(() => box.querySelector('.code-msg-user[data-partid="u-script"]'))

         equal(box.querySelector('.code-msg-user[data-partid="u-script"] .code-msg-text').textContent,
               'from another client', 'the text the inbox held is drawn')
         equal(box.querySelectorAll('.code-msg-steer-pending').length, 1,
               'and it is pending, because the child has not seen it')
         equal(rest.buf.vars('code').steers.get('u-script')?.sessionID, 'ses-child',
               'so it can be cancelled from its message')
         equal(rest.view.ele.querySelectorAll('.code-out-main .code-msg-user[data-messageid="u-sent"]').length, 1,
               'a prompt that is already drawn is not restored a second time')

         // A second connect is the same inbox, and drawing it again would double
         // the prompt.
         rest.fake.push(Fake.event('server.connected', {}))
         await wait(20)
         equal(box.querySelectorAll('.code-msg-user[data-partid="u-script"]').length, 1,
               'the entry is drawn once, however often the stream reconnects')
       }
       finally {
         rest.restore()
       }
     })

test('prompt', 'Enter makes the prompt a prompted buffer never had',
     async () => {
       let rest

       rest = await setupLane(0)
       try {
         rest.buf.vars('code').busy = 0
         Ui.setTab(rest.buf, rest.view, 0)
         equal(rest.buf.vars('code').promptBuf, undefined,
               'a buffer opened with its first prompt has no prompt buffer')

         Cmd.run('respond', rest.buf)
         await wait(20)
         equal(Boolean(rest.buf.vars('code').promptBuf), true, 'Enter makes one')
         equal(Css.has(rest.view.ele.querySelector('.code-prompt-w'), 'retracted'), false,
               'and opens it')
       }
       finally {
         rest.restore()
       }
     })

test('lane prompt', 'a prompt on Main still starts Main\'s turn',
     async () => {
       let buf, call, panes, pb

       ({ panes, buf } = await setupPrompt())
       await waitFor(() => buf.views.find(v => v.ele)?.ele)
       buf.vars('code').client = Fake.make({ responses: { 'session.prompt': { id: 'u-main' } } })
       panes.pB.focus()
       Cmd.run('respond', buf)
       await wait(20)
       pb = promptWithText(buf, 'hello')
       Cmd.run('submit prompt', pb)
       await waitFor(() => buf.vars('code').client._calls.find(c => c.name == 'session.prompt'))
       call = buf.vars('code').client._calls.find(c => c.name == 'session.prompt')
       equal(call.input.sessionID, 'ses-highlight',
             'Main is the target when no lane tab is showing')
       equal(call.input.delivery, undefined, 'and an idle Main starts a new turn, not a steer')
     })

// A prompt typed while Main's turn is running steers it: the server holds it in
// the session's inbox and delivers it at the next step boundary, so the agent
// gets the correction in this turn. None of the turn's own state may move -- the
// send that started it owns that -- and a steer has no turn to start, so no model
// or agent switch goes with it.
test('main steer', 'a prompt in a running turn steers Main',
     async () => {
       let buf, call, fake, panes, pb, view

       ({ panes, buf } = await setupPrompt())
       await waitFor(() => buf.views.find(v => v.ele)?.ele)
       fake = Fake.make({ responses: { 'session.prompt': { id: 'u-steer' } } })
       buf.vars('code').client = fake
       buf.vars('code').busy = 1
       buf.vars('code').turnActive = 1
       buf.vars('code').promptSent = 1
       panes.pB.focus()
       view = panes.pB.view

       Cmd.run('respond', buf)
       await wait(20)
       equal(Css.has(view.ele.querySelector('.code-prompt-w'), 'retracted'), false,
             'the prompt opens while the turn runs')
       equal(view.ele.querySelector('.code-prompt-model').innerText.includes('steer'), true,
             'the modeline says the send steers')

       pb = promptWithText(buf, 'use the other parser')
       Cmd.run('submit prompt', pb)
       await waitFor(() => fake._calls.find(c => c.name == 'session.prompt'))
       call = fake._calls.find(c => c.name == 'session.prompt')

       equal(call.input.sessionID, 'ses-highlight', 'the steer goes to Main\'s own session')
       equal(call.input.delivery, 'steer', 'delivered at the next step boundary')
       equal(fake._calls.filter(c => /switch|create/.test(c.name)).length, 0,
             'no session, model or agent is touched for a steer')
       equal(buf.vars('code').busy, 1, 'the running turn stays busy')
       equal(buf.vars('code').promptSent, 1, 'and keeps saying its prompt went out')
       equal(buf.vars('code').sendGen, undefined, 'the send chain did not run')
       equal(view.ele.querySelectorAll('.code-msg-user').length, 1, 'the steer is drawn once')
       equal(view.ele.querySelector('.code-msg-user').dataset.messageid, 'u-steer',
             'keyed by the message the inbox made')

       // The turn ends while the prompt is still open: the line must stop saying
       // the next send steers.
       buf.vars('code').busy = 0
       buf.vars('code').promptSent = 0
       buf.vars('code').turnActive = 0
       Ui.updateStop(view)
       equal(view.ele.querySelector('.code-prompt-model').innerText.includes('steer'), false,
             'an idle Main goes back to the plain model line')
     })

// Busy before the prompt is out is the startup chain, and a steer admitted then
// would arrive before the prompt it means to correct.
test('main steer', 'a prompt before the turn has prompted still says busy',
     async () => {
       let buf, before, panes

       ({ panes, buf } = await setupPrompt())
       await waitFor(() => buf.views.find(v => v.ele)?.ele)
       buf.vars('code').busy = 1
       buf.vars('code').turnActive = 1
       panes.pB.focus()
       before = Mess.messages().length

       Cmd.run('respond', buf)
       await wait(20)
       equal(yellsSince(before).includes('Agent is busy'), true, 'it is a startup wait, not a turn')
       equal(Css.has(panes.pB.view.ele.querySelector('.code-prompt-w'), 'retracted'), true,
             'and the prompt does not open')
     })

// A subsession is created by a script, so nothing in this turn's transcript

// announces it: the only fact the app gets is `session.created` with a parentID.
// It has to become a tab with the child's own output in it, and it has to stop
// saying it is running when the child's turn ends.
//
// The first version of this test passed with everything broken except the tab:
// a tab without routing looks the same until you send the child a part. `?.set`
// on a map that did not exist yet was a no-op, so the lane had a tab and no
// events -- the child's text went to main, and it never ended.
test('subagent', 'a session created with a parent becomes a lane that ends',
     async () => {
       let created, fake, orig, panes

       ({ panes } = await setupStart())
       fake = Fake.make({ responses: { 'session.create': { id: 'ses-main', time: { created: 1 } },
                                       'session.switchAgent': {},
                                       'session.switchModel': {},
                                       'session.prompt': {} } })
       orig = panes.pB.setBuf.bind(panes.pB)
       panes.pB.setBuf = (b, spec, cb) => {
                           if (b?.mode?.key == 'code') {
                             b.vars('code').client = fake
                             created = b
                           }
                           return orig(b, spec, cb)
                         }

       try {
         let box, w

         Cmd.run('code', panes.pB.buf, 0, 0, 'hi')
         await waitFor(() => created?.views[0]?.ele)
         await waitFor(() => created.vars('code').sessionID)

         fake.push(Fake.event('session.created', { sessionID: 'ses-sub',
                                                   parentID: created.vars('code').sessionID,
                                                   title: 'list 10 animals',
                                                   agent: 'build',
                                                   model: { id: 'test-model', providerID: 'goat' } }))
         w = created.views[0].ele.querySelector('.code-w')
         await waitFor(() => w.querySelector('.code-out[data-sessionid="ses-sub"]'))
         // A tab is not enough: without routing the child's parts are dropped at
         // `isSessionMatch`, so its text lands in main and it never ends.
         equal(created.vars('code').subagentIds.get('ses-sub'), 1, 'the lane is routed to')
         box = w.querySelector('.code-out[data-sessionid="ses-sub"]')
         // The lane's tab is the one showing, as it is when a reader clicks the
         // line or presses a key: what is drawn for it only matters then.
         Ui.setTab(created, created.views[0], 'ses-sub')
         equal(box.querySelector('.code-out-main-link').textContent, 'Main',
               'the tab links back to the transcript it came from')
         equal(box.querySelector('.code-out-head-text').textContent.startsWith('Subsession'), true,
               'the tab does not claim to be a Task: ' + box.querySelector('.code-out-head-text').textContent)
         equal(box.querySelector('.code-out-head-text').textContent.includes('◌'), true,
               'the tab starts running')
         // The model the lane runs on, in the shape the main view's under-bar uses
         // -- `model:variant`, no provider, which is what the main bar draws.
         // A child's `message.updated` is not routed to the buffer, so the creation
         // event is the only place this comes from.
         equal(box.querySelector('.code-out-model').textContent, 'test-model',
               'the tab names the model the lane runs on, as the main bar names its own')

         // The bar is the last thing in the lane's box, so the model sits under the
         // response like Main's does -- not above it.
         equal(box.lastElementChild.className, 'code-out-foot',
               'the lane\'s bar is the end of its transcript')
         equal(box.querySelector('.code-out-foot').contains(box.querySelector('.code-out-model')),
               true, 'and the model is in it')

         // A lane's own status, beside that model. The strip at the bottom of the
         // pane belongs to the main session, and a lane tab showing it read as the
         // lane's: three workers ran under a main-turn OK for the whole of their
         // work. What a lane says about itself has to be its own.
         equal(box.querySelector('.code-out-status').textContent, '',
               'a lane that has not started streaming says nothing')

         fake.push(Fake.event('session.execution.started', { sessionID: 'ses-sub' }))
         await waitFor(() => box.querySelector('.code-out-status').textContent == '🌊')
         equal(box.querySelector('.code-out-status').textContent, '🌊',
               'a lane whose model is answering says so, in the main bar\'s glyph')
         // The lane's status is its own element, in its own box: the child's
         // activity must never move the main under-bar, or the two read as one.
         equal(box.querySelector('.code-out-status').closest('.code-out[data-sessionid="ses-sub"]') ? 1 : 0,
               1, 'the lane status lives in the lane\'s tab')
         equal(w.querySelector('.code-under-status').contains(box.querySelector('.code-out-status')),
               false, 'and not in the main bar')
         // The strip itself must be gone from a lane tab: it is the main session's,
         // and leaving it visible put a *second* model and status at the bottom of
         // the lane -- and two waves while the lane was busy.
         equal(Css.has(w.querySelector('.code-under-w'), 'code-under-hidden'), true,
               'the main session\'s strip is not drawn under a lane tab')
         equal(box.contains(w.querySelector('.code-under-w')), false,
               'so the lane tab cannot show another session\'s turn')

         // the child's output belongs to the tab, not the main transcript
         fake.push(Fake.event('session.step.started', { sessionID: 'ses-sub', assistantMessageID: 'c1', agent: 'build', model: { id: 'test-model', providerID: 'goat' } }))
         fake.push(Fake.event('session.text.started', { sessionID: 'ses-sub', assistantMessageID: 'c1', ordinal: 0 }))
         fake.push(Fake.event('session.text.delta', { sessionID: 'ses-sub', assistantMessageID: 'c1', ordinal: 0, delta: '1. Dog' }))
         await waitFor(() => box.querySelectorAll('.code-msg-assistant').length > 0)
         equal(w.querySelector('.code-out-main').textContent.includes('1. Dog'), false,
               'the child text does not reach main')

         // the child's turn ends
         fake.push(Fake.event('session.execution.succeeded', { sessionID: 'ses-sub' }))
         await waitFor(() => box.querySelector('.code-out-head-text').textContent.includes('✔'))
         // A finished lane ends its bar the way a turn in Main ends its
         // transcript: the time it ended, then the model beside it. The left
         // column said nothing once a lane ended, so a reader could not tell when
         // it did.
         equal(/^\d{2}h\d{2}:\d{2}$/.test(box.querySelector('.code-out-status').textContent), true,
               'a finished lane names the time it ended: ' + box.querySelector('.code-out-status').textContent)
         equal(Css.has(box.querySelector('.code-out-foot'), 'code-out-foot-done'), true,
               'and lays the time out beside the model, as Main\'s footer does')
         equal(box.querySelector('.code-out-head-text').textContent.includes('◌'), false,
               'the tab head stops saying running')

         // And Main gets its strip back, or the buffer loses its status entirely.
         Ui.setTab(created, created.views[0], 0)
         equal(Css.has(w.querySelector('.code-under-w'), 'code-under-hidden'), false,
               'returning to Main restores its own strip')
       }
       finally {
         panes.pB.setBuf = orig
       }
     })

test('subagent', 'a background call launches the lane; its own status ends it',
     async () => {
       let created, fake, orig, panes

       ({ panes } = await setupStart())
       fake = Fake.make({ responses: { 'session.create': { id: 'ses-sub', time: { created: 1 } },
                                       'session.update': {},
                                       'session.switchAgent': {},
                                       'session.switchModel': {},
                                       'session.prompt': {} } })

       orig = panes.pB.setBuf.bind(panes.pB)
       panes.pB.setBuf = (b, spec, cb) => {
                           if (b?.mode?.key == 'code') {
                             b.vars('code').client = fake
                             created = b
                           }
                           return orig(b, spec, cb)
                         }

       try {
         let box, el, head, line, main

         Cmd.run('code', panes.pB.buf, 0, 0, 'hi')
         await waitFor(() => created?.views[0]?.ele)
         await waitFor(() => created.vars('code').sessionID)
         fake.push(Fake.event('session.execution.started', { sessionID: 'ses-sub' }))
         fake.push(Fake.event('session.step.started', { sessionID: 'ses-sub', assistantMessageID: 'm1', agent: 'build', model: { id: 'test-model', providerID: 'goat' } }))
         fake.push(Fake.event('session.tool.called', { id: 'call-bg',
                                                       sessionID: 'ses-sub',
                                                       assistantMessageID: 'm1',
                                                       name: 'subagent',
                                                       metadata: { sessionID: 'ses-bg' },
                                                       input: { description: 'Lane', agent: 'general', prompt: 'work', background: 1 } }))
         await waitFor(() => created.views[0].ele.querySelector('.code-out[data-sessionid="ses-bg"]'))
         box = created.views[0].ele.querySelector('.code-out[data-sessionid="ses-bg"]')
         main = created.views[0].ele.querySelector('.code-out-main')
         line = () => main.querySelector('.code-msg-tool[data-callid="call-bg"]')
         equal(line().querySelector('.code-msg-mark').textContent, '◌',
               'a running lane shows the running mark on its call line')

         // The call returns the moment the lane is launched: that is not the end.
         fake.push(Fake.event('session.tool.success', { id: 'call-bg',
                                                        sessionID: 'ses-sub',
                                                        assistantMessageID: 'm1',
                                                        name: 'subagent',
                                                        metadata: { sessionID: 'ses-bg' },
                                                        content: [ { type: 'text', text: 'The subagent is working in the background' } ] }))
         // The line keeps saying the lane is going, so the state is the signal
         // that the call's completion has been handled.
         await waitFor(() => created.vars('code').subagents.get('ses-bg')?.callDone)
         head = box.querySelector('.code-out-head').textContent
         equal(head.includes('✔'), false, 'a launched lane is not a finished lane')
         equal(head.includes('◌'), true, 'a launched lane is still running')
         equal(line().querySelector('.code-msg-mark').textContent, '◌',
               'the call line keeps saying the lane is still going')

         // The lane keeps working, and its output still belongs to its own tab.
         fake.push(Fake.event('session.execution.started', { sessionID: 'ses-bg' }))
         fake.push(Fake.event('session.step.started', { sessionID: 'ses-bg', assistantMessageID: 'b1', agent: 'general', model: { id: 'test-model', providerID: 'goat' } }))
         fake.push(Fake.event('session.text.started', { sessionID: 'ses-bg', assistantMessageID: 'b1', ordinal: 0 }))
         await waitFor(() => box.querySelector('.code-msg-assistant'))
         el = main.querySelector('.code-msg-assistant[data-messageid="b1"]')
         equal(el, null, 'the lane output does not fall into the main transcript')

         // The child session ends: now, and only now, the lane is done, and the
         // line it left in the main transcript says so too.
         fake.push(Fake.event('session.execution.succeeded', { sessionID: 'ses-bg' }))
         await waitFor(() => box.querySelector('.code-out-head').textContent.includes('✔'))
         equal(box.querySelector('.code-out-head').textContent.includes('✔'), true,
               'the lane ends when its own session does')
         line = main.querySelector('.code-msg-tool[data-callid="call-bg"]')
         equal(line.querySelector('.code-msg-mark').textContent, '✔',
               'the call line ticks when the lane ends')
         equal(line.textContent.includes('◉'), false, 'the ended lane adds no second mark')
         equal(line.closest('.code-out') == main, true, 'the call line stays where it was')
       }
       finally {
         panes.pB.setBuf = orig
       }
     })

test('subagent', 'a lane that errors ends with a cross, not a tick',
     async () => {
       let created, fake, orig, panes

       ({ panes } = await setupStart())
       fake = Fake.make({ responses: { 'session.create': { id: 'ses-sub', time: { created: 1 } },
                                       'session.update': {},
                                       'session.switchAgent': {},
                                       'session.switchModel': {},
                                       'session.prompt': {} } })

       orig = panes.pB.setBuf.bind(panes.pB)
       panes.pB.setBuf = (b, spec, cb) => {
                           if (b?.mode?.key == 'code') {
                             b.vars('code').client = fake
                             created = b
                           }
                           return orig(b, spec, cb)
                         }

       try {
         let line, main

         Cmd.run('code', panes.pB.buf, 0, 0, 'hi')
         await waitFor(() => created?.views[0]?.ele)
         await waitFor(() => created.vars('code').sessionID)
         fake.push(Fake.event('session.execution.started', { sessionID: 'ses-sub' }))
         fake.push(Fake.event('session.step.started', { sessionID: 'ses-sub', assistantMessageID: 'm1', agent: 'build', model: { id: 'test-model', providerID: 'goat' } }))
         fake.push(Fake.event('session.tool.called', { id: 'call-err',
                                                       sessionID: 'ses-sub',
                                                       assistantMessageID: 'm1',
                                                       name: 'subagent',
                                                       metadata: { sessionID: 'ses-err' },
                                                       input: { description: 'Lane', agent: 'general', prompt: 'work', background: 1 } }))
         await waitFor(() => created.views[0].ele.querySelector('.code-out[data-sessionid="ses-err"]'))
         main = created.views[0].ele.querySelector('.code-out-main')

         fake.push(Fake.event('session.tool.success', { id: 'call-err',
                                                        sessionID: 'ses-sub',
                                                        assistantMessageID: 'm1',
                                                        name: 'subagent',
                                                        metadata: { sessionID: 'ses-err' } }))
         await waitFor(() => created.vars('code').subagents.get('ses-err')?.callDone)
         line = main.querySelector('.code-msg-tool[data-callid="call-err"]')
         equal(line.querySelector('.code-msg-mark').textContent, '◌', 'the launched lane is still going')

         // The child reports an error, then goes idle: the lane ended badly.
         fake.push(Fake.event('session.error', { sessionID: 'ses-err', error: { message: 'boom' } }))
         fake.push(Fake.event('session.execution.failed', { sessionID: 'ses-err', error: { message: 'boom' } }))
         await waitFor(() => (main.querySelector('.code-msg-tool[data-callid="call-err"] .code-msg-mark')?.textContent == '✘'))
         line = main.querySelector('.code-msg-tool[data-callid="call-err"]')
         equal(line.querySelector('.code-msg-mark').textContent, '✘',
               'an errored lane ends with a cross')
         equal(created.vars('code').subagents.get('ses-err').head.includes('✘'), true,
               'the tab head agrees with the call line')
       }
       finally {
         panes.pB.setBuf = orig
       }
     })

test('subagent', 'a foreground lane shows it is running, then ticks',
     async () => {
       let created, fake, orig, panes

       ({ panes } = await setupStart())
       fake = Fake.make({ responses: { 'session.create': { id: 'ses-sub', time: { created: 1 } },
                                       'session.update': {},
                                       'session.switchAgent': {},
                                       'session.switchModel': {},
                                       'session.prompt': {} } })

       orig = panes.pB.setBuf.bind(panes.pB)
       panes.pB.setBuf = (b, spec, cb) => {
                           if (b?.mode?.key == 'code') {
                             b.vars('code').client = fake
                             created = b
                           }
                           return orig(b, spec, cb)
                         }

       try {
         let line, main

         Cmd.run('code', panes.pB.buf, 0, 0, 'hi')
         await waitFor(() => created?.views[0]?.ele)
         await waitFor(() => created.vars('code').sessionID)
         fake.push(Fake.event('session.execution.started', { sessionID: 'ses-sub' }))
         fake.push(Fake.event('session.step.started', { sessionID: 'ses-sub', assistantMessageID: 'm1', agent: 'build', model: { id: 'test-model', providerID: 'goat' } }))
         fake.push(Fake.event('session.tool.called', { id: 'call-fg',
                                                       sessionID: 'ses-sub',
                                                       assistantMessageID: 'm1',
                                                       name: 'subagent',
                                                       metadata: { sessionID: 'ses-fg' },
                                                       input: { description: 'Lane', agent: 'general', prompt: 'work' } }))
         await waitFor(() => created.views[0].ele.querySelector('.code-out[data-sessionid="ses-fg"]'))
         main = created.views[0].ele.querySelector('.code-out-main')
         line = main.querySelector('.code-msg-tool[data-callid="call-fg"]')
         equal(line.querySelector('.code-msg-mark').textContent, '◌',
               'a foreground lane also says it is still going')

         fake.push(Fake.event('session.tool.success', { id: 'call-fg',
                                                        sessionID: 'ses-sub',
                                                        assistantMessageID: 'm1',
                                                        name: 'subagent',
                                                        metadata: { sessionID: 'ses-fg' },
                                                        content: [ { type: 'text', text: 'found it' } ] }))
         await waitFor(() => (main.querySelector('.code-msg-tool[data-callid="call-fg"] .code-msg-mark')?.textContent == '✔'))
         equal(main.querySelector('.code-msg-tool[data-callid="call-fg"] .code-msg-mark').textContent,
               '✔',
               'a foreground lane ticks when its call completes')
       }
       finally {
         panes.pB.setBuf = orig
       }
     })

// `s s` stops the turn, and the lanes it owned have to stop saying they are
// working. A subsession has no call result that would end it, and its own status
// events can be dropped (a reconnect) or simply never arrive, so the mark stayed
// on ◌ for ever. The end of a turn asks the server which sessions it is still
// running: a lane absent from that set ended as stopped, and one still in it
// keeps its ◌ -- stopping the main turn does not stop a subsession, and an icon
// that said it did would be the same lie in the other direction.
test('subagent', 'a stopped turn stops the quiet lanes, and leaves the running ones',
     async () => {
       let created, fake, orig, panes

       ({ panes } = await setupStart())
       fake = Fake.make({ responses: { 'session.create': { id: 'ses-main', time: { created: 1 } },
                                       'session.switchAgent': {},
                                       'session.switchModel': {},
                                       'session.prompt': {},
                                       // The server is still draining ses-live and
                                       // nothing else: ses-quiet went quiet unnoticed.
                                       'session.active': { 'ses-live': { type: 'running' } } } })
       orig = panes.pB.setBuf.bind(panes.pB)
       panes.pB.setBuf = (b, spec, cb) => {
                           if (b?.mode?.key == 'code') {
                             b.vars('code').client = fake
                             created = b
                           }
                           return orig(b, spec, cb)
                         }

       try {
         let box, line, main, quiet, row, w

         Cmd.run('code', panes.pB.buf, 0, 0, 'hi')
         await waitFor(() => created?.views[0]?.ele)
         await waitFor(() => created.vars('code').sessionID)
         w = created.views[0].ele.querySelector('.code-w')
         fake.push(Fake.event('session.created', { sessionID: 'ses-quiet',
                                                   parentID: created.vars('code').sessionID,
                                                   title: 'went quiet',
                                                   agent: 'build' }))
         fake.push(Fake.event('session.created', { sessionID: 'ses-live',
                                                   parentID: created.vars('code').sessionID,
                                                   title: 'still working',
                                                   agent: 'build' }))
         await waitFor(() => w.querySelector('.code-out[data-sessionid="ses-live"]'))
         main = w.querySelector('.code-out-main')
         quiet = created.vars('code').subagents.get('ses-quiet')
         equal(quiet.status, 'running', 'both lanes start running')

         // `s s`: the turn is stopped, and its idle follows.
         created.vars('code').agentStopped = 1
         fake.push(Fake.event('session.execution.interrupted', { sessionID: created.vars('code').sessionID }))
         await waitFor(() => quiet.status == 'stopped')

         equal(fake._calls.some(c => c.name == 'session.active'), true,
               'the end of the turn asks the server what is still running')
         equal(quiet.status, 'stopped', 'the lane the server is not running ended')
         equal(created.vars('code').subagents.get('ses-live').status, 'running',
               'the lane it is still running is left alone')
         equal(quiet.head.includes('▪'), true, 'its tab says stopped, not running: ' + quiet.head)
         equal(quiet.head.includes('◌'), false, 'and no longer says running')
         box = w.querySelector('.code-out[data-sessionid="ses-quiet"]')
         equal(box.querySelector('.code-out-head').textContent.includes('▪'), true,
               'the tab head is redrawn')
         equal(w.querySelector('.code-out[data-sessionid="ses-live"] .code-out-head').textContent.includes('◌'),
               true,
               'the running lane keeps its mark')
         line = main.querySelector('.code-msg-tool[data-callid="ses-quiet"]')
         equal(line.querySelector('.code-msg-mark').textContent, '▪',
               'the Subsession line in main agrees, and the stop is not a tick')

         // The sidebar row is redrawn by the same change, so a finished lane is
         // still reachable with the filter off.
         created.vars('code').subagentsActive = 0
         row = [ ...Ui.subagentsList(created.views[0], 'adopt').childNodes ].find(r => r.dataset.sessionid == 'ses-quiet')
         equal(row.querySelector('.assist-subagent-state').textContent, '▪', 'the sidebar row says stopped too')
       }
       finally {
         panes.pB.setBuf = orig
       }
     })

// `s s` used to stop the main session whatever tab was showing. A subsession
// can outlive the turn that made it, so the tab has to name the target: in a
// lane's tab the second `s` interrupts that lane, and the lane ends as stopped
// rather than waiting for an idle the stream may never deliver.
test('subagent', 's s in a lane tab stops the lane, not main',
     async () => {
       let created, fake, orig, panes

       ({ panes } = await setupStart())
       fake = Fake.make({ responses: { 'session.create': { id: 'ses-main', time: { created: 1 } },
                                       'session.switchAgent': {},
                                       'session.switchModel': {},
                                       'session.prompt': {},
                                       'session.interrupt': { interrupted: true } } })
       orig = panes.pB.setBuf.bind(panes.pB)
       panes.pB.setBuf = (b, spec, cb) => {
                           if (b?.mode?.key == 'code') {
                             b.vars('code').client = fake
                             created = b
                           }
                           return orig(b, spec, cb)
                         }

       try {
         let box, calls, main, note, order, stopEl, w

         Cmd.run('code', panes.pB.buf, 0, 0, 'hi')
         await waitFor(() => created?.views[0]?.ele)
         await waitFor(() => created.vars('code').sessionID)
         w = created.views[0].ele.querySelector('.code-w')
         fake.push(Fake.event('session.created', { sessionID: 'ses-sub',
                                                   parentID: created.vars('code').sessionID,
                                                   title: 'a worker',
                                                   agent: 'build' }))
         await waitFor(() => w.querySelector('.code-out[data-sessionid="ses-sub"]'))
         // The lane's tab is the one showing, the way a reader leaves it after
         // clicking its line.
         Ui.setTab(created, created.views[0], 'ses-sub')
         stopEl = created.views[0].ele.querySelector('.code-stop')

         Cmd.run('stop with caution', created)
         equal(fake._calls.some(c => c.name == 'session.interrupt'), false,
               'the first s only warns, as it does in Main')
         equal(Css.has(stopEl, 'code-stop-warn'), true,
               'the first s arms the control in the error colour')
         Cmd.run('stop with caution', created)
         await waitFor(() => fake._calls.some(c => c.name == 'session.interrupt'))
         equal(Css.has(stopEl, 'code-stop-warn'), false,
               'the second s clears the warning')

         calls = fake._calls.filter(c => c.name == 'session.interrupt')
         equal(calls.length, 1, 'one interrupt')
         equal(calls[ 0 ].input.sessionID, 'ses-sub',
               'the lane the tab shows is the one stopped')
         await waitFor(() => created.vars('code').subagents.get('ses-sub').status == 'stopped')

         box = w.querySelector('.code-out[data-sessionid="ses-sub"]')
         equal(box.querySelector('.code-out-head-text').textContent.includes('▪'), true,
               'the lane says stopped, not running')
         equal(box.querySelector('.code-out-head-text').textContent.includes('◌'), false,
               'and no longer says running')
         equal(created.vars('code').agentStopped == 0, true,
               'the main turn is not marked as stopped')
         main = w.querySelector('.code-out-main')
         equal(main.textContent.includes('...stopped'), false,
               'and Main records no turn stop of its own')

         // The stop belongs in the main session's context, not its transcript:
         // the main agent learns that the lane will not continue, while the
         // reader -- who pressed the stop -- gets no extra line.
         await waitFor(() => fake._calls.some(c => c.name == 'session.synthetic'))
         note = fake._calls.find(c => c.name == 'session.synthetic')
         equal(note.input.sessionID, created.vars('code').sessionID,
               'the note goes to the main session')
         equal(note.input.text.includes('a worker'), true,
               'and names the lane: ' + note.input.text)
         equal(note.input.resume, false,
               'without waking an idle main turn')
         equal(note.input.description, undefined,
               'and without a description, so the UI hides it')

         // The server reports the interrupted step as an error. It belongs to a
         // lane the reader deliberately stopped, so it must not turn into a
         // failure in the lane or a line in Main.
         fake.push(Fake.event('session.error', { sessionID: 'ses-sub',
                                                 error: { message: 'Step interrupted' } }))
         await wait(50)
         equal(box.textContent.includes('...stopped'), true,
               'the lane says it was stopped')
         equal(box.textContent.includes('Error: Step interrupted'), false,
               'the server error is not printed over a deliberate stop')
         equal(created.vars('code').subagents.get('ses-sub').status, 'stopped',
               'and an error after the stop does not turn it into a failure')
         equal(main.textContent.includes('Subsession stopped'), false,
               'Main adds no UI line for the stop')
         equal(main.textContent.includes('was stopped by the user'), false,
               'and the context note stays out of the transcript')

         // A tool part can land after the execution ended. It is output from the
         // stopped run, so it belongs above the stop line rather than below it.
         fake.push(Fake.event('session.tool.failed', { sessionID: 'ses-sub',
                                                       id: 'tool-late',
                                                       name: 'shell',
                                                       assistantMessageID: 'm1',
                                                       content: [ { type: 'text', text: 'interrupted' } ],
                                                       error: 'Step interrupted' }))
         await waitFor(() => box.querySelector('.code-msg-tool'))
         order = [ ...box.querySelectorAll('.code-msg') ].map(el => Css.has(el, 'code-msg-stopped') ? 'stopped'
                                                                                                      : (Css.has(el, 'code-msg-tool') ? 'tool' : 'other'))
         equal(order.indexOf('tool') < order.indexOf('stopped'), true,
               'the late tool line stays above the stop line: ' + order.join(','))

         // The reference client shows a synthetic note only when it has a
         // description; the text is context. That is what keeps this note out of
         // the transcript while still reaching the model.
         fake.push(Fake.event('session.synthetic', { sessionID: created.vars('code').sessionID,
                                                     text: 'context only' }))
         await wait(50)
         equal(main.textContent.includes('context only'), false,
               'a description-less synthetic note stays out of Main')
         fake.push(Fake.event('session.synthetic', { sessionID: created.vars('code').sessionID,
                                                     text: 'context only',
                                                     description: 'a visible notice' }))
         await waitFor(() => main.textContent.includes('a visible notice'))
         equal(main.textContent.includes('a visible notice'), true,
               'a described synthetic note is still shown')

         // Main still stops Main: the tab is what changes the target, not the
         // buffer.
         await waitFor(() => created.vars('code').turnActive)
         Ui.setTab(created, created.views[0], 0)
         Cmd.run('stop with caution', created)
         Cmd.run('stop with caution', created)
         await waitFor(() => fake._calls.filter(c => c.name == 'session.interrupt').length == 2)
         calls = fake._calls.filter(c => c.name == 'session.interrupt')
         equal(calls[ 1 ].input.sessionID, created.vars('code').sessionID,
               'Main stops its own session')
       }
       finally {
         panes.pB.setBuf = orig
       }
     })

// A turn the server starts on its own -- a stopped lane's report waking Main, an
// answered question, a session another client is running -- leaves `promptSent`
// at 0, because only this buffer's own send sets it. The busy status sets
// `turnActive`, so the header still offers a stop, and `s s` has to interrupt
// that turn rather than say there is nothing to stop.
test('stop', 'stops a turn the server started, not only a sent prompt',
     async () => {
       let created, fake, orig, panes

       ({ panes } = await setupStart())
       fake = Fake.make({ responses: { 'session.create': { id: 'ses-main', time: { created: 1 } },
                                       'session.switchAgent': {},
                                       'session.switchModel': {},
                                       'session.prompt': {},
                                       'session.active': {},
                                       'session.interrupt': { interrupted: true } } })
       orig = panes.pB.setBuf.bind(panes.pB)
       panes.pB.setBuf = (b, spec, cb) => {
                           if (b?.mode?.key == 'code') {
                             b.vars('code').client = fake
                             created = b
                           }
                           return orig(b, spec, cb)
                         }

       try {
         let before, calls, stopEl

         Cmd.run('code', panes.pB.buf, 0, 0, 'hi')
         await waitFor(() => created?.views[0]?.ele)
         await waitFor(() => created.vars('code').promptSent)
         // The sent turn ends, so the buffer is idle: `promptSent` and `busy`
         // both fall back to 0.
         fake.push(Fake.event('session.execution.succeeded', { sessionID: created.vars('code').sessionID }))
         await waitFor(() => created.vars('code').turnActive == 0)
         equal(created.vars('code').promptSent, 0, 'the send is over')

         // The server starts a new turn on its own. Bred learns of it only from
         // the busy status.
         fake.push(Fake.event('session.execution.started', { sessionID: created.vars('code').sessionID }))
         await waitFor(() => created.vars('code').turnActive)
         equal(created.vars('code').promptSent, 0, 'no prompt of ours is in flight')
         equal(created.vars('code').busy, 0, 'and no local work holds the buffer')

         stopEl = created.views[0].ele.querySelector('.code-stop')
         equal(stopEl.dataset.run, 'skip question or stop',
               'the header offers the stop for the turn')

         before = Mess.messages().length
         Cmd.run('stop with caution', created)
         equal(fake._calls.some(c => c.name == 'session.interrupt'), false,
               'the first s only warns, as it does for a sent turn')
         Cmd.run('stop with caution', created)
         await waitFor(() => fake._calls.some(c => c.name == 'session.interrupt'))
         calls = fake._calls.filter(c => c.name == 'session.interrupt')
         equal(calls[ 0 ].input.sessionID, created.vars('code').sessionID,
               'Main\'s own session is the one interrupted')
         equal(yellsSince(before).some(t => t.includes('Nothing to stop')), false,
               'the buffer does not claim there is nothing to stop')
       }
       finally {
         panes.pB.setBuf = orig
       }
     })

test('stop', 'says nothing to stop on a buffer with no turn',
     async () => {
       let buf, before

       ({ buf } = await setup())
       // A session exists, but nothing was prompted and no turn is running.
       buf.vars('code').sessionID = 'ses-idle'
       before = Mess.messages().length
       Cmd.run('stop', buf)
       equal(yellsSince(before).some(t => t.includes('Nothing to stop')), true,
             'an idle buffer still says there is nothing to stop')
     })

// A lane stopped by something other than the reader's `s s` -- the server, a
// process, another client -- has the same ending. The event says the execution
// was interrupted, so the lane's tab has to say stopped rather than look like it
// simply finished.
test('subagent', 'an interrupted lane says stopped even when Bred did not ask',
     async () => {
       let created, fake, orig, panes

       ({ panes } = await setupStart())
       fake = Fake.make({ responses: { 'session.create': { id: 'ses-main', time: { created: 1 } },
                                       'session.switchAgent': {},
                                       'session.switchModel': {},
                                       'session.prompt': {} } })
       orig = panes.pB.setBuf.bind(panes.pB)
       panes.pB.setBuf = (b, spec, cb) => {
                           if (b?.mode?.key == 'code') {
                             b.vars('code').client = fake
                             created = b
                           }
                           return orig(b, spec, cb)
                         }

       try {
         let box, main, w

         Cmd.run('code', panes.pB.buf, 0, 0, 'hi')
         await waitFor(() => created?.views[0]?.ele)
         await waitFor(() => created.vars('code').sessionID)
         w = created.views[0].ele.querySelector('.code-w')
         fake.push(Fake.event('session.created', { sessionID: 'ses-sub',
                                                   parentID: created.vars('code').sessionID,
                                                   title: 'a worker',
                                                   agent: 'build' }))
         await waitFor(() => w.querySelector('.code-out[data-sessionid="ses-sub"]'))
         Ui.setTab(created, created.views[0], 'ses-sub')
         fake.push(Fake.event('session.execution.interrupted', { sessionID: 'ses-sub' }))
         await waitFor(() => created.vars('code').subagents.get('ses-sub').status == 'stopped')

         box = w.querySelector('.code-out[data-sessionid="ses-sub"]')
         equal(box.querySelector('.code-out-head-text').textContent.includes('▪'), true,
               'the lane tab says stopped')
         equal(box.textContent.includes('...stopped'), true,
               'and the tab carries the stop line')
         main = w.querySelector('.code-out-main')
         equal(main.textContent.includes('...stopped'), false,
               'Main does not gain a lane stop line')
       }
       finally {
         panes.pB.setBuf = orig
       }
     })

test('subagent', 'the sidebar switches which transcript is shown',
     async () => {
       let created, fake, orig, panes, rows, sections, sidebar

       // One element per kind, and one row per session: the fixture is clicked
       // more than once per tab, and a fresh element each time would orphan the
       // row the earlier click marked.
       function section
       (key) {
         if (sections[ key ] == null) {
           sections[ key ] = globalThis.document.createElement('div')
           sections[ key ].className = 'assist-extra assist-mode-' + key
           sidebar.appendChild(sections[ key ])
         }
         return sections[ key ]
       }

       // Main and the lanes are separate sections of one sidebar body -- that is
       // the shape the bug needed, so the fixture has it too.
       function rowFor
       (sessionID) {
         let el

         sidebar = sidebar || globalThis.document.createElement('div')
         if (sidebar.parentNode == null) {
           sidebar.className = 'assist-main-body'
           globalThis.document.body.appendChild(sidebar)
         }
         rows[ sessionID ] = rows[ sessionID ] || globalThis.document.createElement('div')
         el = rows[ sessionID ]
         el.className = 'assist-subagent'
         el.dataset.run = 'code subagent'
         el.dataset.bufid = created.id
         el.dataset.viewid = created.views[0].vid
         el.dataset.sessionid = sessionID
         if (el.parentNode == null)
           if (sessionID == '')
             section('tabs').appendChild(el)
           else
             section('subagents').appendChild(el)

         return el
       }

       ({ panes } = await setupStart())
       rows = {}
       sections = {}
       fake = Fake.make({ responses: { 'session.create': { id: 'ses-sub', time: { created: 1 } },
                                       'session.update': {},
                                       'session.switchAgent': {},
                                       'session.switchModel': {},
                                       'session.prompt': {} } })

       orig = panes.pB.setBuf.bind(panes.pB)
       panes.pB.setBuf = (b, spec, cb) => {
                           if (b?.mode?.key == 'code') {
                             b.vars('code').client = fake
                             created = b
                           }
                           return orig(b, spec, cb)
                         }

       try {
         let laneRow, mainRow
         let box, main, row

         Cmd.run('code', panes.pB.buf, 0, 0, 'hi')
         await waitFor(() => created?.views[0]?.ele)
         await waitFor(() => created.vars('code').sessionID)
         fake.push(Fake.event('session.execution.started', { sessionID: 'ses-sub' }))
         fake.push(Fake.event('session.step.started', { sessionID: 'ses-sub', assistantMessageID: 'm1', agent: 'build', model: { id: 'test-model', providerID: 'goat' } }))
         fake.push(Fake.event('session.tool.called', { id: 'call-sub',
                                                       sessionID: 'ses-sub',
                                                       assistantMessageID: 'm1',
                                                       name: 'subagent',
                                                       metadata: { sessionID: 'ses-child' },
                                                       input: { description: 'Explore', agent: 'explore', prompt: 'go', background: 1 } }))
         await waitFor(() => created.views[0].ele.querySelector('.code-out[data-sessionid="ses-child"]'))
         box = created.views[0].ele.querySelector('.code-out[data-sessionid="ses-child"]')
         main = created.views[0].ele.querySelector('.code-out-main')
         equal(Boolean(main), true, 'main transcript exists')

         // The child's own idle is the lane's end, even with no call result.
         fake.push(Fake.event('session.idle', { sessionID: 'ses-child' }))
         await waitFor(() => created.vars('code').subagents.get('ses-child')?.status == 'done')
         equal(created.vars('code').subagents.get('ses-child').status, 'done',
               'a child idle ends the lane')

         // The default lists every lane, including the one that has finished.
         equal(Ui.subagentsList(created.views[0]).querySelectorAll('.assist-subagent:not(.assist-subagent-filter)').length,
               2,
               'the default lists main and the finished subagent')

         // The filter row hides lanes that are no longer running.
         created.vars('code').subagents.get('ses-child').status = 'done'
         created.vars('code').subagentsActive = 1
         equal(Ui.subagentsList(created.views[0]).querySelectorAll('.assist-subagent:not(.assist-subagent-filter)').length,
               1,
               'the active filter hides a finished lane')

         // A lane whose status is stale but whose child went idle is finished.
         created.vars('code').subagents.get('ses-child').status = 'running'
         created.vars('code').subagents.get('ses-child').idle = 1
         equal(Ui.subagentsList(created.views[0]).querySelectorAll('.assist-subagent:not(.assist-subagent-filter)').length,
               1,
               'the active filter hides an idle lane')
         created.vars('code').subagents.get('ses-child').idle = 0
         created.vars('code').subagentsActive = 0

         // The heading icon's command flips the state; the click path is a
         // data-run dispatch, so this is the command it reaches.
         {
           let target

           target = { dataset: { bufid: String(created.id) }, closest: () => target }
           Cmd.run('code subagents filter', created, 0, { e: { target } })
           equal(created.vars('code').subagentsActive, 1, 'the filter command turns it on')
           Cmd.run('code subagents filter', created, 0, { e: { target } })
           equal(created.vars('code').subagentsActive, 0, 'the filter command turns it off')
         }

         // Both rows exist before anything is clicked: Main and the lane are in
         // different sections, and "exactly one emphasized" is only a statement
         // about the relationship between them once both are there.

         laneRow = rowFor('ses-child')
         mainRow = rowFor('')
         equal(globalThis.document.querySelectorAll('.assist-subagent').length, 2,
               'both rows are in the sidebar')

         equal(laneRow.dataset.run, 'code subagent', 'the row dispatches the select command')
         Cmd.run('code subagent', created, 0, { e: { target: laneRow } })
         // The tab lives on the view's state, which `setTab` writes: the buffer's
         // copy is a different object.
         equal(created.views[0].vars('code').tab, 'ses-child',
               'the click selected the lane')
         equal(Css.has(box, 'code-out-shown'), true, 'selecting the tab shows it')
         equal(Css.has(main, 'code-out-shown'), false, 'main is hidden while a tab is up')
         equal(Css.has(laneRow, 'assist-subagent-current'), true,
               'the sidebar marks the current tab: tab=' + JSON.stringify(created.vars('code').tab) +
               ' lane=' + JSON.stringify(laneRow.dataset.sessionid) +
               ' buf=' + JSON.stringify(created.id) + '/' + JSON.stringify(laneRow.dataset.bufid))
         equal(Css.has(mainRow, 'assist-subagent-current'), false,
               'Main loses the emphasis when a lane is selected')
         equal(globalThis.document.querySelectorAll('.assist-subagent-current').length, 1,
               'and only one row is emphasized')

         // Back to Main, then to the lane again: the emphasis has to follow every
         // time, including the click that does not change the tab (a second click
         // on the row already showing returns early, where the class used to be
         // left where it was).
         Cmd.run('code subagent', created, 0, { e: { target: mainRow } })
         equal(Css.has(mainRow, 'assist-subagent-current'), true, 'Main takes the emphasis back')
         equal(Css.has(laneRow, 'assist-subagent-current'), false, 'and the lane gives it up')
         // The filter rebuilds the list from scratch, and every rebuilt row has
         // to know which tab is showing -- that is where the emphasis came from
         // before, so a rebuild is the case that showed it. The click handler
         // writes the tab to the *view's* state, so a list that reads the
         // buffer's copy never sees a selection.
         created.views[0].vars('code').tab = 'ses-child'
         created.vars('code').subagentsActive = 0
         equal(Ui.subagentsList(created.views[0], 'main')
           .querySelector('.assist-subagent').classList.contains('assist-subagent-current'),
               false, 'a rebuilt Main row is not current while a lane is showing')
         equal(Ui.subagentsList(created.views[0], 'call')
           .querySelectorAll('.assist-subagent').length, 1,
               'the rebuilt section has one row')
         equal(Ui.subagentsList(created.views[0], 'call')
           .querySelector('.assist-subagent').classList.contains('assist-subagent-current'),
               true, 'a rebuilt lane row is current, because its tab is showing')

         Cmd.run('code subagent', created, 0, { e: { target: mainRow } })
         equal(globalThis.document.querySelectorAll('.assist-subagent-current').length, 1,
               'clicking the current row again leaves exactly one emphasized')

         row = rowFor('')
         Cmd.run('code subagent', created, 0, { e: { target: row } })
         equal(Css.has(main, 'code-out-shown'), true, 'main can be selected again')
         equal(Css.has(box, 'code-out-shown'), false, 'the subagent tab is hidden again')

         // Main and a lane are in different sections of one sidebar, so the
         // emphasis has to be cleared across the whole body: clearing only the
         // clicked row's parent left both emphasized.
         // The word on a lane's line is the way into its tab, the same as the
         // sidebar row and the tab head's Main link. Those two name the buffer
         // they were drawn for; the label in the transcript does not, so a click
         // on it has to find the buffer from the pane the click landed in.
         {
           let word

           word = main.querySelector('.code-msg-subagent-task')
           equal(word.dataset.run, 'code lane tab', 'the word dispatches the lane tab command')
           equal(word.dataset.sessionid, 'ses-child', 'and names the lane it opens')
           Cmd.run('code lane tab', created, 0, { e: { target: word } })
           equal(created.views[0].vars('code').tab, 'ses-child',
                 'clicking the word opens that lane')
           equal(Css.has(box, 'code-out-shown'), true, 'and shows its transcript')
         }
       }
       finally {
         panes.pB.setBuf = orig
       }
     })

// A stored assistant message carries its model as a v2 `ModelRef`
// (`{ id, providerID, variant }`), so the footer drawn from it has to read the
// same field the live path does. It read only `modelID`, which a v2 message
// does not have, so a reopened session drew "undefined:max" as the model.
test('history', 'a reopened session draws its stored model, not undefined',
     async () => {
       let buf, messages, model, panes

       ({ panes, buf } = await setup())
       messages = [ { id: 'u1', type: 'user', text: 'hello' },
                    { id: 'm1',
                      type: 'assistant',
                      model: { id: 'deepseek/deepseek-v4.1-flash', providerID: 'goat', variant: 'max' },
                      content: [ { type: 'text', text: 'a reply' } ] } ]

       Sessions.renderHistory(buf, messages, new Map())

       await waitFor(() => panes.pB.view.ele.querySelector('.code-msg-model'))
       model = panes.pB.view.ele.querySelector('.code-msg-model').textContent
       equal(model, 'deepseek/deepseek-v4.1-flash:max',
             'the stored ModelRef names its model: ' + JSON.stringify(model))
     })

test('subagent', 'reopened session replays child output into its tab',
     async () => {
       let box, buf, children, el, main, messages, panes, prompt, w

       ({ panes, buf } = await setup())
       prompt = 'Find the thing'
       messages = []
       messages.push({ id: 'u1', type: 'user', text: 'hello' })
       messages.push({ id: 'm1',
                       type: 'assistant',
                       model: { modelID: 'm', providerID: 'p' },
                       content: [ { type: 'tool',
                                    id: 'call1',
                                    name: 'task',
                                    state: { status: 'completed',
                                             input: { description: 'Explore map', prompt, subagent_type: 'explore' },
                                             metadata: { sessionId: 'kid1' },
                                             content: [ { type: 'text', text: 'found it' } ] } },
                                  { type: 'text', text: 'parent after' } ] })
       children = new Map()
       children.set('kid1', [ { id: 'u2', type: 'user', text: prompt },
                              { id: 'c1',
                                type: 'assistant',
                                content: [ { type: 'text', text: 'child says hi' } ] } ])

       Sessions.renderHistory(buf, messages, children)

       await waitFor(() => panes.pB.view.ele.querySelector('.code-out[data-sessionid="kid1"] .code-msg-assistant'))
       w = panes.pB.view.ele.querySelector('.code-w')
       main = w.querySelector('.code-out-main')
       box = w.querySelector('.code-out[data-sessionid="kid1"]')
       el = w.querySelector('.code-msg-tool[data-callid="call1"]')
       equal(el.closest('.code-out') == main, true, 'the stored task call stays in main')
       equal(el.querySelector('.code-msg-text').textContent.includes('Task: Explore map (explore agent) ✔'),
             true,
             'label uses the task description and agent: ' +
             JSON.stringify(el.querySelector('.code-msg-text').textContent))
       equal(box.querySelector('.code-msg-user .code-msg-text').textContent, prompt,
             'the prompt is restored in the tab as a message')
       equal(el.querySelector('.code-msg-under'), null,
             'the result is not under the task line')
       equal(box.textContent.includes('child says hi'), true,
             'child output is replayed in its tab')
       equal(box.textContent.includes('found it'), true,
             'the result is replayed in the tab')
       equal(Css.has(box, 'code-out-shown'), false,
             'the session opens on the main transcript')
       equal(main.textContent.includes('parent after'), true,
             'the parent transcript is still in main')
     })

// The case the loop rig creates every round, and the one that made a reopened
// session look empty: a child with no tool call to find it by. `sessions.mjs`
// asks for the children by parent id and treats the ones no call named as
// subsessions, so the lane and its output come back with the session.
test('subagent', 'reopened session replays a subsession that no call named',
     async () => {
       let buf, box, infos, kids, link, main, messages, panes, w

       ({ panes, buf } = await setup())
       buf.vars('code').sessionID = 'main'
       messages = []
       messages.push({ id: 'u1', type: 'user', text: 'run the loop' })
       messages.push({ id: 'm1',
                       type: 'assistant',
                       model: { modelID: 'm', providerID: 'p' },
                       content: [ { type: 'text', text: 'started three workers' } ] })
       kids = new Map()
       kids.set('kid1', [ { id: 'c1',
                            type: 'assistant',
                            content: [ { type: 'text', text: 'worker says hi' } ] } ])
       infos = new Map()
       infos.set('kid1', { id: 'kid1', title: 'Loop worker 1', agent: 'build' })

       Sessions.renderHistory(buf, messages, kids, undefined, infos)

       await waitFor(() => panes.pB.view.ele.querySelector('.code-out[data-sessionid="kid1"] .code-msg-assistant'))
       w = panes.pB.view.ele.querySelector('.code-w')
       main = w.querySelector('.code-out-main')
       box = w.querySelector('.code-out[data-sessionid="kid1"]')
       equal(box.querySelector('.code-out-head').textContent.includes('Subsession: Loop worker 1 (build agent)'),
             true,
             'the tab head names it as a subsession: ' +
             JSON.stringify(box.querySelector('.code-out-head').textContent))
       equal(box.textContent.includes('worker says hi'), true, 'and its output is replayed')
       equal(main.textContent.includes('Subsession: Loop worker 1'), true,
             'the lane leaves its line in the main transcript, as it does live')
       equal(main.textContent.includes('started three workers'), true,
             'and the parent transcript is still there')

       // The word on the lane's line is the link that opens it. A click resolves
       // the command through the buffer at the pointer and then calls it with the
       // *universal argument* -- so the link has to name the buffer it was drawn
       // for, or the command cannot tell which buffer to switch.
       link = main.querySelector('.code-msg-subagent-task')
       equal(link.dataset.run, 'code lane tab', 'the word is the link to the lane')
       equal(+link.dataset.bufid, buf.id, 'and it names the buffer it was drawn in')
       equal(link.dataset.sessionid, 'kid1', 'and the lane it opens')

       Cmd.run('code lane tab', buf, 1, { e: { target: link } })
       equal(panes.pB.view.vars('code').tab, 'kid1', 'clicking it opens that lane\'s tab')
     })

// A subsession's prompt, both ways it can arrive.
//
// The live one is the event flow in the test above. The reopened one is here:
// `renderChild` used to skip `user` messages (it only drew `assistant`), so a
// reopened subsession showed its output and never the task it was given -- and
// the tab had no `code-out-prompt` block either, because nothing ever wrote
// `sub.prompt` for a lane no tool call started.
test('subagent', 'a reopened subsession shows the prompt it was started with',
     async () => {
       let buf, box, infos, kids, main, messages, panes, w

       ({ panes, buf } = await setup())
       buf.vars('code').sessionID = 'main'
       messages = []
       messages.push({ id: 'u1', type: 'user', text: 'run the loop' })
       messages.push({ id: 'm1',
                       type: 'assistant',
                       model: { modelID: 'm', providerID: 'p' },
                       content: [ { type: 'text', text: 'started a worker' } ] })
       kids = new Map()
       kids.set('kid1', [ { id: 'u-kid', type: 'user', text: 'You are one worker on the Bred loop' },
                          { id: 'c1',
                            type: 'assistant',
                            content: [ { type: 'text', text: 'worker says hi' } ] } ])
       infos = new Map()
       infos.set('kid1', { id: 'kid1', title: 'Loop worker 1', agent: 'build' })

       Sessions.renderHistory(buf, messages, kids, undefined, infos)

       await waitFor(() => panes.pB.view.ele.querySelector('.code-out[data-sessionid="kid1"] .code-msg-assistant'))
       w = panes.pB.view.ele.querySelector('.code-w')
       main = w.querySelector('.code-out-main')
       box = w.querySelector('.code-out[data-sessionid="kid1"]')

       equal(box.querySelector('.code-msg-user .code-msg-text').textContent,
             'You are one worker on the Bred loop', 'the lane shows the prompt it was given')
       equal(box.querySelector('.code-msg-user').dataset.messageid, 'u-kid',
             'keyed by the message it was, so a redraw does not duplicate it')
       equal(main.textContent.includes('You are one worker on the Bred loop'), false,
             'and the prompt is not also in the main transcript')
       equal(box.textContent.includes('worker says hi'), true, 'its output is replayed beside it')
     })

// The session title names the session, not a lane. A lane tab is not the
// session -- it is one worker's transcript, already named in its own head and in
// the Assist sidebar -- so the title goes with the tab.
test('subagent', 'a lane tab does not show the session title',
     async () => {
       let buf, panes, view, w

       ({ panes, buf } = await setup())
       view = panes.pB.view
       await setBuf(panes.pB, buf)
       w = view.ele.querySelector('.code-w')
       w.querySelector('.code-session-title').innerText = 'the session name'

       Ui.setTab(buf, view, 'ses-child')
       equal(Css.has(w, 'code-lane-tab'), true, 'a lane tab marks the scroller as one')

       Ui.setTab(buf, view, 0)
       equal(Css.has(w, 'code-lane-tab'), false, 'and Main takes the mark back')
     })

test('tabs', 'm goes back to Main from a lane tab',
     async () => {
       let buf, panes, view

       ({ panes, buf } = await setup())
       view = panes.pB.view
       // `m` reaches its command with the buffer as the *lookup* target and the
       // universal argument as the callback's first param -- `Cmd.run(name, buf,
       // universalArg, we)` -> `cb(universalArg, we)`. So the command cannot use
       // that first param as the buffer; it has to find one from the live pane.
       await setBuf(panes.pB, buf)

       Ui.setTab(buf, view, 'ses-child')
       equal(view.vars('code').tab, 'ses-child', 'a lane tab is showing')

       Cmd.run('code main tab', buf, 1, {})
       equal(view.vars('code').tab, 0, 'm comes back to the main transcript')

       // and Main with no lane to show is left alone, not scrolled
       Cmd.run('code main tab', buf, 1, {})
       equal(view.vars('code').tab, 0, 'm on Main leaves it alone')
     })

// The other direction of the same key: from Main, `m` opens the work. One lane
// may still be running while another has finished, and the key has to reach the
// one worth watching.
test('tabs', 'm on Main opens the first lane still running',
     async () => {
       let buf, panes, view

       ({ panes, buf } = await setup())
       view = panes.pB.view
       buf.vars('code').subagents =
         new Map([ [ 'ses-done', { sessionID: 'ses-done', status: 'done' } ],
                   [ 'ses-live', { sessionID: 'ses-live', status: 'running', idle: 0 } ] ])

       Cmd.run('code main tab', buf, 1, {})
       equal(view.vars('code').tab, 'ses-live',
             'm on Main opens the lane that is running, not the one that ended')

       Cmd.run('code main tab', buf, 1, {})
       equal(view.vars('code').tab, 0, 'and from the lane it comes back to Main')
     })

// The crash this guards: `m` read `buf.views[0]` where `buf` was the universal
// argument, so it threw "Cannot read properties of undefined (reading '0')".
test('tabs', 'a bare m never throws, even with no buffer to find',
     async () => {
       let buf, panes

       ({ panes, buf } = await setup())
       equal(Boolean(Cmd.get('code main tab', buf)), true, 'the command is registered')
       // Nothing for it to act on: it must return quietly rather than throw.
       Cmd.run('code main tab', buf, 1, {})
       equal(panes.pB.view.vars('code').tab || 0, 0, 'an untargeted run leaves the tab alone')
     })

test('scroll', 'a tab left at the end comes back at the end',
     async () => {
       let buf, client, height, panes, w

       ({ panes, buf } = await setup())
       height = 1000
       client = 200
       w = panes.pB.view.ele.querySelector('.code-w')
       // happy-dom has no layout, so give the scroller the metrics a browser
       // would report
       Object.defineProperty(w, 'scrollHeight', { get: () => height, configurable: 1 })
       Object.defineProperty(w, 'clientHeight', { get: () => client, configurable: 1 })
       w.scrollTop = 800

       Ui.setTab(buf, panes.pB.view, 'ses-child')
       // the main transcript grew while its tab was hidden
       height = 1500
       Ui.setTab(buf, panes.pB.view, 0)
       equal(w.scrollTop, 1500, 'a tab that was at the end is still at the end')

       // a tab left part way through comes back where it was
       w.scrollTop = 300
       Ui.setTab(buf, panes.pB.view, 'ses-child')
       height = 2000
       Ui.setTab(buf, panes.pB.view, 0)
       equal(w.scrollTop, 300, 'a tab left part way through keeps its place')

       // choosing the tab that is already showing leaves the scroll alone
       w.scrollTop = 640
       Ui.setTab(buf, panes.pB.view, 0)
       equal(w.scrollTop, 640, 'the current tab is not moved by reselecting it')
     })

test('middle click', 'a middle click in the message log is blocked',
     async () => {
       let agent, buf, content, event, panes, text

       function middle
       (el, type, button) {
         let e

         e = new globalThis.window.MouseEvent(type, { button: button ?? 1, bubbles: 1, cancelable: 1 })
         el.dispatchEvent(e)
         return e.defaultPrevented
       }

       ({ panes, buf } = await setup())
       await waitFor(() => panes.pB.view?.ele?.querySelector('.code-w'))
       Ui.appendToolMsg(buf, 'call1', 'Read file', 'let b = 2', { format: 'code', path: 'x.js' })
       Ui.appendToolMsg(buf, 'call2', 'Bash', 'some output', {})
       await waitFor(() => panes.pB.view.ele.querySelector('.code-code-ed .cm-content'))
       content = panes.pB.view.ele.querySelector('.code-code-ed .cm-content')
       text = panes.pB.view.ele.querySelector('.code-msg-under')

       // Chromium pastes the primary selection on mouse up, so that is the
       // event that has to be cancelled
       equal(middle(content, 'mouseup'), true, 'code result mouseup is blocked')
       equal(middle(content, 'mousedown'), true, 'code result mousedown is blocked')
       equal(middle(text, 'mouseup'), true, 'plain output mouseup is blocked')
       equal(middle(text, 'mousedown'), true, 'plain output mousedown is blocked')

       // the header is over a code buf too, and its controls are clickable with
       // the aux button: a middle click there pasted into the prompt that still
       // had the focus all the same
       agent = panes.pB.view.ele.querySelector('.code-agent')
       equal(middle(agent, 'mouseup'), true, 'the header mouseup is blocked')
       equal(middle(agent, 'mousedown'), true, 'the header mousedown is blocked')

       // a right click pastes on the same release in some setups, and its menu
       // is Bred's own, so the button is cancelled here as well
       equal(middle(agent, 'mouseup', 2), true, 'the header right mouseup is blocked')
       equal(middle(agent, 'mousedown', 2), true, 'the header right mousedown is blocked')

       event = new globalThis.window.MouseEvent('mouseup', { button: 0,
                                                             bubbles: 1,
                                                             cancelable: 1 })
       content.dispatchEvent(event)
       equal(event.defaultPrevented, false, 'left click is left alone')
     })

// The agent in the header is a toggle on the middle button: left click still
// opens the chooser, so the two buttons stay distinct.
test('middle click', 'the header agent toggles between build and planner',
     async () => {
       let agent, buf, panes, view

       function middle
       (el) {
         Em.handle({ mouse: 1,
                     buf,
                     e: { button: 1,
                          target: el,
                          clientX: 0,
                          clientY: 0,
                          preventDefault: () => {},
                          stopPropagation: () => {} } },
                   view)
       }

       ({ panes, buf } = await setup())
       await waitFor(() => panes.pB.view?.ele?.querySelector('.code-agent'))
       view = panes.pB.view
       agent = view.ele.querySelector('.code-agent')
       panes.pB.focus()
       buf.opts.set('code.agent', 'planner')

       middle(agent)
       equal(buf.opts.get('code.agent'), 'build', 'a middle click picks build')
       equal(agent.innerText.trim().endsWith('build'), true, 'the header shows the new agent')

       middle(agent)
       equal(buf.opts.get('code.agent'), 'planner', 'another middle click goes back to planner')
       equal(agent.innerText.trim().endsWith('planner'), true,
             'and the header follows it back')
     })

// The prompt keeps the focus while it is open, so the toggle has to set the
// code buffer's agent rather than the prompt's own. The prompt editor also has
// to keep the middle click paste: the header cancels that button, the editor
// wants it.
test('middle click', 'the header agent toggles while the prompt has the focus',
     async () => {
       let agent, buf, cm, panes, promptBuf, view

       function middle
       (el) {
         Em.handle({ mouse: 1,
                     buf,
                     e: { button: 1,
                          target: el,
                          clientX: 0,
                          clientY: 0,
                          preventDefault: () => {},
                          stopPropagation: () => {} } },
                   view)
       }

       function blocked
       (el, type) {
         let e

         e = new globalThis.window.MouseEvent(type, { button: 1, bubbles: 1, cancelable: 1 })
         el.dispatchEvent(e)
         return e.defaultPrevented
       }

       ({ panes, buf } = await setupPrompt())
       await waitFor(() => panes.pB.view?.ele?.querySelector('.code-agent'))
       view = panes.pB.view
       agent = view.ele.querySelector('.code-agent')
       panes.pB.focus()
       Cmd.run('respond', buf)
       await wait(20)
       promptBuf = buf.vars('code').promptBuf
       equal(panes.pB.currentNestedView?.buf == promptBuf, true, 'the prompt has the focus')
       buf.opts.set('code.agent', 'planner')

       middle(agent)
       equal(buf.opts.get('code.agent'), 'build', 'the code buffer takes the toggle')
       equal(promptBuf.opts.get('code.agent'), undefined, 'the prompt buffer is left alone')

       // the prompt is not inside the guarded header or log: the gesture that
       // pastes into it has to survive. Dispatching here also catches the guard
       // being hung on `.code-ww`, which contains the prompt.
       cm = view.ele.querySelector('.code-prompt-w')
       equal(blocked(cm, 'mouseup'), false, 'the prompt keeps its middle click paste')
       equal(blocked(cm, 'mousedown'), false, 'and its press is left alone too')
     })

test('focus', 'focusing by position makes the prompt current',
     async () => {
       let buf, live, panes, pv

       ({ panes, buf } = await setup())
       await waitFor(() => panes.pB.view?.buf == buf && buf.vars('code').promptBuf?.views[0]?.ele)
       live = buf.views.find(v => v.ele)
       pv = buf.vars('code').promptBuf.views[0]
       panes.pB.focus()
       equal(View.current() == live, true, 'the code view starts current')

       globalThis.document.elementFromPoint = () => pv.ele
       Bred.focus({ e: { clientX: 1, clientY: 1 } })

       equal(View.current() == pv, true, 'the prompt is current')
       equal(Css.has(live.ele.querySelector('.pane.bred-nested'), 'current'),
             true,
             'the nested pane is current')
     })

test('focus', 'a click focuses the pane its target is in',
     async () => {
       let buf, live, panes, pv

       // no elementFromPoint here: a middle click into the prompt has to land
       // from the event itself, the same way it did when the prompt was current
       ({ panes, buf } = await setup())
       await waitFor(() => panes.pB.view?.buf == buf && buf.vars('code').promptBuf?.views[0]?.ele)
       live = buf.views.find(v => v.ele)
       pv = buf.vars('code').promptBuf.views[0]
       panes.pB.focus()
       equal(View.current() == live, true, 'the code view starts current')

       Bred.focus({ e: { target: pv.ele } })

       equal(View.current() == pv, true, 'the prompt is current')
       equal(Css.has(live.ele.querySelector('.pane.bred-nested'), 'current'),
             true,
             'the nested pane is current')
     })

test('split', 'a split does not make the prompt current',
     async () => {
       let buf, np, panes

       ({ panes, buf } = await setup())
       await waitFor(() => buf.views.find(v => v.ele)?.ele && buf.vars('code').promptBuf?.views[0]?.ele)
       panes.pB.focus()
       equal(panes.pB.currentNestedView == null, true, 'the prompt is not current before the split')

       Pane.split()
       await waitFor(() => panes.frame.panes.length == 3)
       np = newPane(panes)
       await waitFor(() => np.view?.ele)

       // otherwise Enter is submit prompt instead of opening it
       equal(np.currentNestedView == null, true, 'the prompt is not current in the new pane')
     })

test('split', 'a split keeps the prompt current when it was current',
     async () => {
       let buf, np, panes, pv

       ({ panes, buf } = await setup())
       await waitFor(() => buf.views.find(v => v.ele)?.ele && buf.vars('code').promptBuf?.views[0]?.ele)
       pv = buf.vars('code').promptBuf.views[0]
       panes.pB.focusViewAt(pv.ele)
       equal(panes.pB.currentNestedView == pv, true, 'the prompt is current before the split')

       Pane.split()
       await waitFor(() => panes.frame.panes.length == 3)
       np = newPane(panes)
       await waitFor(() => np.view?.ele)

       equal(np.currentNestedView?.buf == buf.vars('code').promptBuf,
             true,
             'the new pane keeps the prompt current')
     })

// Every clickable thing is `--clr-emph` by `div[data-run]` in css/bred.css, and
// these rows are clickable -- so a row that only sets the class is emphasized
// whether or not it is current, and the class is invisible in both directions.
// No style engine in the tests, so this asserts the rule that must exist.
test('agent', 'a lane row overrides the clickable emphasis',
     async () => {
       let css, off, on

       css = Fs.readFileSync(new URL('../ext/assist/assist.css', import.meta.url), 'utf8')
       off = css.match(/\.assist-subagent\[data-run\][^{}]*\{[^}]*color:\s*var\(--clr-text\)[^}]*\}/)
       equal(Boolean(off), true,
             'a row must opt out of the [data-run] emphasis: ' + (off ? '' : 'no rule'))
       on = css.match(/\.assist-subagent\.assist-subagent-current\[data-run\][^{}]*\{[^}]*--clr-emph[^}]*\}/)
       equal(Boolean(on), true,
             'and the current one must opt back in: ' + (on ? '' : 'no rule'))

       // The opt-out has to beat `div[data-run], span[data-run]` in css/bred.css.
       // Both are one class and one attribute, so the row's selector must carry
       // something the global rule does not -- either an extra class or coming
       // later. Checked as a count, because that is what decides it.
       equal(off[ 0 ].startsWith('.assist-subagent[data-run]'), true,
             'the opt-out is scoped to the row and its attribute, not a bare class')
       equal(/\.assist-subagent\.assist-subagent-current/.test(on[ 0 ]), true,
             'and the opt-in names both classes, so it outranks its own opt-out')
     })

// The lane group is one list, so none of its three sections may draw the
// separator that `.assist-extra` gives every other kind of extra. This reads the
// rule rather than a rendered box: these tests have no style engine.
test('agent', 'no section separator between Main and the lane lists',
     async () => {
       let css, kinds, rule

       css = Fs.readFileSync(new URL('../ext/assist/assist.css', import.meta.url), 'utf8')
       rule = css.match(/\.assist-extra\.assist-mode-[a-z-]+[^{}]*\{[^}]*border-bottom:\s*0[^}]*\}/)
       equal(Boolean(rule), true, 'a rule must clear the border')
       kinds = [ 'tabs', 'subagents', 'subsessions' ]
       kinds.forEach(kind => {
                       equal(rule[ 0 ].includes('.assist-mode-' + kind), true,
                             'the rule covers ' + kind + ': ' + rule[ 0 ].replace(/\s+/g, ' '))
                     })

       // The rows have no separator, but the two lane labels keep the heading
       // fill: without it they stop reading as headings and the whole thing
       // becomes one undifferentiated column of tabs.
       css.split('}').forEach(block => {
                                kinds.forEach(kind => {
                                                if ((kind == 'tabs') || (block.includes('.assist-mode-' + kind + '-h') == 0))
                                                  return
                                                equal(block.includes('background-color: transparent'), false,
                                                      'the ' + kind + ' heading keeps its fill: ' + block)
                                              })
                              })
     })

test('agent', 'the agent name is always nb3',
     async () => {
       let agent, buf, panes, sel, ww

       ({ panes, buf } = await setupPrompt())
       await waitFor(() => buf.views.find(v => v.ele)?.ele)
       sel = agentColourSelector()
       equal(sel == 0, false, 'code.css must colour the agent')
       equal(sel.includes(':has('),
             false,
             'the colour must not depend on the prompt state: ' + sel)

       panes.pB.focus()
       Cmd.run('respond', buf)
       await wait(20)
       ww = buf.views.find(v => v.ele).ele.querySelector('.code-ww')
       agent = ww.querySelector('.code-agent')
       equal(Css.has(ww.querySelector('.code-prompt-w'), 'retracted'), false, 'the prompt is open')
       equal(agent.matches(sel), true, 'the agent is coloured with the prompt open')

       // the old rule went plain as soon as focus left the prompt
       Bred.focus({ e: { target: ww.querySelector('.code-h') } })
       await wait(10)
       equal(agent.matches(sel), true, 'the agent stays coloured after focus moves away')

       // the prompt hides before a prompt has been sent too
       equal(buf.vars('code').firstPromptSent, undefined, 'no prompt has been sent')
       Cmd.runMo('cancel prompt', 'Code Prompt')
       await wait(20)
       equal(Css.has(ww.querySelector('.code-prompt-w'), 'retracted'), true, 'the prompt closes')
       equal(agent.matches(sel), true, 'the agent stays coloured with the prompt closed')
     })

// The sidebar is a support frame beside the buffer it describes and has no
// keys of its own, so a key it does not use is offered to that buffer. These
// drive the real dispatch (Em.handle) rather than calling the fallback, so the
// wiring is what is under test.
function pressKey
(view, key, code, ctrl) {
  Em.handle({ mouse: 0,
              buf: view.buf,
              e: { key,
                   code,
                   ctrlKey: ctrl,
                   altKey: 0,
                   preventDefault: () => {} } },
            view)
}

// C-g is the key that leaves the prompt for the transcript. Before the first
// send there was nothing to cancel, so it did nothing and the prompt kept the
// focus: `b`/`p` went into it as text instead of choosing the agent. It hides
// the prompt now, and Enter -- the code mode's respond -- opens it again.
test('focus', 'C-g hides the prompt before the first send and Enter brings it back',
     async () => {
       let buf, panes, view

       ({ panes, buf } = await setupPrompt())
       await waitFor(() => buf.views.find(v => v.ele)?.ele)
       panes.pB.focus()
       Cmd.run('respond', buf)
       await wait(20)
       view = panes.pB.view
       equal(Css.has(view.ele.querySelector('.code-prompt-w'), 'retracted'), false,
             'the prompt is open and current to start')
       equal(panes.pB.currentNestedView?.buf == buf.vars('code').promptBuf, true,
             'the prompt has the focus')

       pressKey(panes.pB.currentNestedView, 'g', 'KeyG', 1)
       await wait(20)
       equal(Css.has(view.ele.querySelector('.code-prompt-w'), 'retracted'), true,
             'C-g hides the prompt before a prompt has been sent')
       equal(panes.pB.currentNestedView == null, true, 'the code buffer has the keys again')

       // `b` is the code mode's set agent build, not a character in the prompt
       pressKey(view, 'b', 'KeyB')
       await wait(10)
       equal(buf.opts.get('code.agent'), 'build', 'b picks the agent the first prompt will use')

       pressKey(view, 'Enter', 'Enter')
       await wait(20)
       equal(Css.has(view.ele.querySelector('.code-prompt-w'), 'retracted'), false,
             'Enter brings the prompt back')
       equal(panes.pB.currentNestedView?.buf == buf.vars('code').promptBuf, true,
             'and the prompt has the focus again')
     })

test('assist', 'Enter in the sidebar focuses the code buffer and opens the prompt',
     async () => {
       let buf, main, sidebar, tab

       ({ buf } = await setupPrompt())
       assistInit()
       tab = sidebarTab()
       main = Pane.current(tab.frame1)
       await setBuf(main, buf)
       await waitFor(() => main.view?.ele)
       sidebar = Pane.current(tab.frameRight)
       sidebar.setBuf(Buf.add('Assist', 'assist', Assist.divW(), '/tmp'))
       await waitFor(() => sidebar.view?.ele)
       sidebar.focus()
       equal(Pane.current() == sidebar, true, 'the sidebar is focused to start')
       equal(Mode.get('Assist').em.ons.Enter == undefined, true,
             'the sidebar has no Enter binding of its own')

       pressKey(sidebar.view, 'Enter', 'Enter')
       await wait(20)

       equal(Pane.current(tab.frame1) == main, true, 'focus went back to the main frame')
       equal(Css.has(main.view.ele.querySelector('.code-prompt-w'), 'retracted'),
             false,
             'the prompt is open')
     })

// A click inside the sidebar focuses the sidebar's pane, so from that moment the
// code view the sidebar describes is not `View.current()`. The debounced repaint
// used to be refused on exactly that test, so the sidebar kept showing what it
// had before the click. That is how the lane filter could flip its icon -- it
// refreshes directly -- while the list it filtered stayed as it was, and why a
// second click appeared to fix it.
//
// The assertion is a value only `refresh` writes, not the presence of a section:
// the sections survive a refused repaint, so counting them passes either way.
test('assist', 'a sidebar repaints what it describes while the click is inside it',
     async () => {
       let buf, main, sidebar, tab, title

       ({ buf } = await setupPrompt())
       assistInit()
       tab = sidebarTab()
       main = Pane.current(tab.frame1)
       await setBuf(main, buf)
       await waitFor(() => main.view?.ele)
       sidebar = Pane.current(tab.frameRight)
       sidebar.setBuf(Buf.add('Assist', 'assist', Assist.divW(), '/tmp'))
       await waitFor(() => sidebar.view?.ele)

       // Draw it once with focus still in the code pane, so what follows is a
       // second draw rather than the first.
       buf.vars('code').sessionTitle = 'before the click'
       await wait(500)
       equal(sidebar.view.ele.querySelector('.assist-mode-session-title').textContent,
             'before the click',
             'the sidebar drew the title while the code pane had focus')

       sidebar.focus()
       equal(Pane.current() == sidebar, true,
             'the sidebar is focused, so the code view is not current')
       equal(View.current() == main.view, false,
             'View.current() cannot see the code view from in here')

       // What a lane appearing does to the buffer, followed by the repaint the
       // lane asks for. The sidebar has to draw it while its own pane has focus.
       buf.vars('code').sessionTitle = 'after the click'
       Cmd.run('update')
       await wait(500)
       title = sidebar.view.ele.querySelector('.assist-mode-session-title')
       equal(title.textContent, 'after the click',
             'the sidebar repainted while the click was inside it')
     })

test('assist', 'y and n in the sidebar answer the pending permission',
     async () => {
       let buf, main, sidebar, tab

       ({ buf } = await setupPrompt())
       assistInit()
       buf.vars('code').client = Fake.make({ responses: { 'permission.reply': {} } })
       buf.vars('code').permissions = [ { id: 'p1', sessionID: 'ses-highlight', req: { permission: 'edit' } } ]
       tab = sidebarTab()
       main = Pane.current(tab.frame1)
       await setBuf(main, buf)
       await waitFor(() => main.view?.ele)
       sidebar = Pane.current(tab.frameRight)
       sidebar.setBuf(Buf.add('Assist', 'assist', Assist.divW(), '/tmp'))
       await waitFor(() => sidebar.view?.ele)
       sidebar.focus()

       pressKey(sidebar.view, 'y', 'KeyY')
       await waitFor(() => buf.vars('code').client._calls.some(c => c.name == 'permission.reply'))

       equal(buf.vars('code').client._calls.find(c => c.name == 'permission.reply').input.decision,
             'once',
             'y answered the permission')
       equal(Pane.current(tab.frame1) == main, true, 'focus went back to the main frame')
     })

test('assist', 'a key the buffer does not bind leaves focus in the sidebar',
     async () => {
       let buf, main, sidebar, tab

       ({ buf } = await setupPrompt())
       assistInit()
       tab = sidebarTab()
       main = Pane.current(tab.frame1)
       await setBuf(main, buf)
       await waitFor(() => main.view?.ele)
       sidebar = Pane.current(tab.frameRight)
       sidebar.setBuf(Buf.add('Assist', 'assist', Assist.divW(), '/tmp'))
       await waitFor(() => sidebar.view?.ele)
       sidebar.focus()

       pressKey(sidebar.view, 'z', 'KeyZ')
       await wait(20)

       equal(Pane.current() == sidebar, true, 'focus stays in the sidebar')
       equal(Css.has(main.view.ele.querySelector('.code-prompt-w'), 'retracted'),
             true,
             'the prompt was not opened')
     })

test('assist', 'Enter in the sidebar beside a buffer with no prompt does nothing',
     async () => {
       let main, sidebar, tab

       await setup()
       assistInit()
       tab = sidebarTab()
       main = Pane.current(tab.frame1)
       await waitFor(() => main.view?.ele)
       sidebar = Pane.current(tab.frameRight)
       sidebar.setBuf(Buf.add('Assist', 'assist', Assist.divW(), '/tmp'))
       await waitFor(() => sidebar.view?.ele)
       sidebar.focus()

       equal(Cmd.get('respond', main.buf) == null, true, 'the main buffer has no prompt')
       pressKey(sidebar.view, 'Enter', 'Enter')
       await wait(20)

       equal(Pane.current() == sidebar, true, 'focus stays in the sidebar')
     })

test('status', 'shows the wave as soon as a prompt is sent',
     async () => {
       let fake, panes, turn

       ({ panes } = await setupStart())
       fake = Fake.make({ responses: { 'session.create': { id: 'ses-wave', time: { created: 1 } },
                                       'session.switchAgent': {},
                                       'session.switchModel': {},
                                       'session.prompt': { id: 'msg_wave' } } })
       turn = startTurn(panes, fake, 0)
       try {
         await waitFor(() => turn.buf()?.views[0]?.ele?.querySelector('.code-under-status'))
         equal(turn.buf().views[0].ele.querySelector('.code-under-status').innerText,
               '🌊',
               'the wave shows before the server reports busy')
       }
       finally {
         panes.pB.setBuf = turn.orig
       }
     })

// The context percentage beside the token count comes from the model's catalog
// entry, and a freshly spawned server publishes an empty catalog until its
// plugins have activated -- spawn's health check can pass before that, which is
// why `Comm.waitForPlugins` exists for the picker. Looked up once, early, that
// empty answer was remembered as "this model has been asked about", and every
// later message update for the same model skipped the question: the strip showed
// the token count with no percentage for the rest of the session.
test('tokens', 'a cold catalog is asked again, so the context percentage arrives',
     async () => {
       let fake, panes, turn

       ({ panes } = await setupStart())
       fake = Fake.make({ responses: { 'session.create': { id: 'ses-cold', time: { created: 1 } },
                                       'session.switchAgent': {},
                                       'session.switchModel': {},
                                       'session.prompt': {},
                                       // Nothing is published until activation has
                                       // run, then the provider appears and its model
                                       // carries the context limit.
                                       'plugin.list': (input, calls) => ({ data: (calls.filter(c => c.name == 'plugin.list').length > 1) ? [ { id: 'p' } ] : [] }),
                                       'model.list': (input, calls) => ({ data: (calls.filter(c => c.name == 'plugin.list').length > 1)
                                                                                    ? [ { providerID: 'goat', modelID: 'test-model', limit: { context: 240 } } ]
                                                                                    : [] }) } })
       turn = startTurn(panes, fake, 0)
       try {
         let sessionID, tokens

         await waitFor(() => turn.buf()?.vars('code').sessionID)
         await waitFor(() => turn.buf()?.views[0]?.ele?.querySelector('.code-under-tokens'))
         sessionID = turn.buf().vars('code').sessionID
         tokens = () => turn.buf().views[0].ele.querySelector('.code-under-tokens').innerText
         // The two events that carry the two halves: the model selection is what
         // names the model to size, and the step's own usage is the token count.
         fake.push(Fake.event('session.model.selected', { sessionID, model: { id: 'test-model', providerID: 'goat' } }))
         fake.push(Fake.event('session.step.ended', { sessionID, tokens: { input: 100, output: 20 } }))
         await waitFor(() => tokens().includes('%'), 3000)
         equal(tokens().includes('T:120'), true, 'the token count is drawn: ' + tokens())
         equal(tokens().endsWith(' 50%'), true,
               'the percentage arrives once the catalog is published: ' + tokens())
       }
       finally {
         panes.pB.setBuf = turn.orig
       }
     })

// The suite swaps the DOM globals out from under deferred callbacks (the
// view ready tick is a setTimeout). Posting an event with no document must
// not throw out of that timer: it used to fail as an uncaught error in the
// afterEach hook, reported against whatever test had just finished.
test('teardown', 'a late message is dropped, not thrown, once the document is gone',
     () => {
       let doc, seen

       seen = 0
       doc = globalThis.document
       globalThis.document = undefined
       try {
         Mess.d('after teardown')
         seen = Mess.messages().filter(m => m.text == 'after teardown').length
       }
       finally {
         globalThis.document = doc
       }
       // the log still keeps it; there was just nothing to dispatch to
       equal(seen, 1, 'the message is kept in the log')
     })

test('teardown', 'a deferred view ready that lands after the DOM is gone is dropped',
     async () => {
       let doc, panes

       doc = globalThis.document
       panes = setupPanes()
       // the boot views schedule their ready tick; lose the DOM before it runs
       globalThis.document = undefined
       try {
         await wait(100)
         equal(panes.pB.view?.ready || 0, 0, 'no view reports ready without a document')
       }
       finally {
         globalThis.document = doc
       }
     })

// the pane Pane.split added: not one of the two the fixture started with
function newPane
(panes) {
  return panes.frame.panes.find(p => (p == panes.pA) || (p == panes.pB) ? 0 : 1)
}

// The real markup order inside .code-w: the transcript box, then the status
// strip. A question used to be inserted before the strip, so everything that
// arrived later went into the box above it and the question stayed last.
function questionW
(doc) {
  let box, under, w

  w = doc.createElement('div')
  w.className = 'code-w bred-scroller'
  box = doc.createElement('div')
  box.className = 'code-out code-out-main code-out-shown'
  under = doc.createElement('div')
  under.className = 'code-under-w'
  w.appendChild(box)
  w.appendChild(under)
  return { w, box, under }
}

function msgIn
(doc, text) {
  let el, textEl

  el = doc.createElement('div')
  el.className = 'code-msg'
  textEl = doc.createElement('div')
  textEl.className = 'code-msg-text'
  textEl.textContent = text
  el.appendChild(textEl)
  return el
}

// A question blocks the turn, so it is visible whatever tab is showing, but it
// belongs inside the transcript: answering it used to leave it stranded at the
// bottom of the conversation, because later messages append into the box and
// the question sat outside it.
test('question', 'the block goes inside the transcript, not after it',
     () => {
       let box, doc, el, under, w

       doc = setupDom().document
       ;({ w, box, under } = questionW(doc))
       el = msgIn(doc, 'Questions')
       Ui.appendQuestion(w, el)

       equal(box.contains(el), true, 'the question is in the transcript box')
       equal(w.lastElementChild, under, 'the status strip is still last')
     })

test('question', 'a message after the question appears below it',
     () => {
       let box, doc, later, q, w

       doc = setupDom().document
       ;({ w, box } = questionW(doc))
       q = msgIn(doc, 'Questions')
       Ui.appendQuestion(w, q)
       later = msgIn(doc, 'After')
       Ui.appendX(w, later)

       equal(q.nextElementSibling, later, 'the later message follows the question')
       equal(box.lastElementChild, later, 'and is the last thing in the transcript')
     })

// Permissions keep their old place: at the end of the strip area, outside the
// tabs, so an approval is visible from whichever tab is showing.
test('question', 'a permission still goes before the status strip',
     () => {
       let doc, perm, under, w

       doc = setupDom().document
       ;({ w, under } = questionW(doc))
       perm = msgIn(doc, 'Allow?')
       perm.className = 'code-msg code-msg-permission'
       Ui.appendAlways(w, perm)

       equal(w.lastElementChild, under, 'the strip is last')
       equal(perm.nextElementSibling, under, 'the permission sits just before it')
     })

// The first two polls see the empty inventory a cold location answers with
// before its activation pass has run; the third sees the pass has finished.
function coldPlugins
(input, calls) {
  let n

  n = calls.filter(c => c.name == 'plugin.list').length
  return n < 3 ? { data: [] } : { data: [ { id: 'p', state: { status: 'active' } } ] }
}

// opencode 2.4 registers providers in a forked activation pass, so a cold
// server answers model.list with an empty catalog. Building the picker from
// that one answer left it empty until the first prompt had warmed the server.
test('models', 'a cold catalog still offers the providers after activation',
     async () => {
       let area, buf, choices, fake, pluginCalls, w

       ({ buf } = await setupPrompt())
       fake = Fake.make({ responses: { 'plugin.list': coldPlugins,
                                       'model.list': { data: [ { providerID: 'goat', modelID: 'test-model' } ] } } })
       buf.vars('code').provider = 'goat'
       buf.vars('code').model = ''
       buf.vars('code').client = fake

       Cmd.run('set code model', buf)
       await waitFor(() => {
                       area = Area.getByName(globalThis.bredWin, 'bred-float')
                       return area?.el.querySelector('.float-choice')
                     })
       w = area.el
       choices = [ ...w.querySelectorAll('.float-choice') ]
       pluginCalls = fake._calls.filter(c => c.name == 'plugin.list').length
       equal(pluginCalls, 3, 'the picker waited for activation')
       equal(choices.length, 1, 'the provider is offered, not the model')
       equal(choices[0].dataset.choice, 'goat', 'by its provider id')
     })

// The catalog is one flat list of every provider/model, which is slow to scan.
// The first step is the provider, so the second step is a handful of models.
test('models', 'the picker asks for the provider first, then its models',
     async () => {
       let area, buf, fake, step1, step2

       ({ buf } = await setupPrompt())
       fake = Fake.make({ responses: { 'plugin.list': { data: [ { id: 'p', state: { status: 'active' } } ] },
                                       'model.list': { data: [ { providerID: 'goat', modelID: 'b' },
                                                               { providerID: 'deepinfra', modelID: 'x' },
                                                               { providerID: 'goat', modelID: 'a' } ] } } })
       buf.vars('code').provider = 'goat'
       buf.vars('code').model = 'a'
       buf.vars('code').client = fake

       Cmd.run('set code model', buf)
       await waitFor(() => {
                       area = Area.getByName(globalThis.bredWin, 'bred-float')
                       return area?.el.querySelector('.float-choice')
                     })
       step1 = [ ...area.el.querySelectorAll('.float-choice') ].map(el => el.textContent)
       equal(step1.length, 2, 'one row per provider, not per model')
       equal(step1[0].includes('deepinfra'), true, 'providers are ordered by id')
       equal(step1[1].includes('goat'), true)
       equal(step1[1].includes('◀ current'), true, 'the current provider is marked')
       equal(step1[1].includes('model'), false, 'the row is just the provider id')

       // pick goat
       pickChoice(area.el, 1)
       await waitFor(() => {
                       area = Area.getByName(globalThis.bredWin, 'bred-float')
                       return area?.el.querySelector('.float-choice')
                     })
       step2 = [ ...area.el.querySelectorAll('.float-choice') ].map(el => el.textContent)
       equal(step2.length, 2, 'only the chosen provider\'s models are offered')
       equal(step2[0].startsWith('a'), true, 'models are ordered by id')
       equal(step2[0].includes('◀ current'), true, 'the current model is marked')
       equal(step2[1], 'b')
     })

// Two picks for a model with no variants: provider, then model. The provider is
// not goat or synthetic so the starting usage refresh stays out of the way.
test('models', 'a model with no variants is set after two picks',
     async () => {
       let buf, fake, catalog

       ({ buf } = await setupPrompt())
       catalog = [ { providerID: 'acme', modelID: 'busy', variants: [ { id: 'max' } ] },
                   { providerID: 'acme', modelID: 'plain' } ]
       fake = Fake.make({ responses: { 'plugin.list': { data: [ { id: 'p', state: { status: 'active' } } ] },
                                       'model.list': { data: catalog } } })
       buf.vars('code').provider = 'other'
       buf.vars('code').model = 'other'
       buf.vars('code').client = fake

       Cmd.run('set code model', buf)
       await waitFor(() => Area.getByName(globalThis.bredWin, 'bred-float')?.el.querySelector('.float-choice'))
       pickChoice(Area.getByName(globalThis.bredWin, 'bred-float').el, 0)
       await waitFor(() => Area.getByName(globalThis.bredWin, 'bred-float')?.el.querySelectorAll('.float-choice').length == 2)
       // busy has variants, plain does not; pick the second row
       pickChoice(Area.getByName(globalThis.bredWin, 'bred-float').el, 1)

       equal(buf.vars('code').provider, 'acme')
       equal(buf.vars('code').model, 'plain')
       equal(buf.vars('code').variant, '')
       equal(Css.has(Area.getByName(globalThis.bredWin, 'bred-float').el, 'retracted'), true,
             'the dialog closed')
     })

// A model with variants still asks the third, short question.
test('models', 'a model with variants asks variant after the two steps',
     async () => {
       let buf, fake, texts, rows, catalog

       ({ buf } = await setupPrompt())
       catalog = [ { providerID: 'acme', modelID: 'busy', variants: [ { id: 'max' } ] } ]
       fake = Fake.make({ responses: { 'plugin.list': { data: [ { id: 'p', state: { status: 'active' } } ] },
                                       'model.list': { data: catalog } } })
       buf.vars('code').provider = 'acme'
       buf.vars('code').model = 'busy'
       buf.vars('code').client = fake
       texts = []
       rows = () => [ ...Area.getByName(globalThis.bredWin, 'bred-float').el.querySelectorAll('.float-choice') ]

       Cmd.run('set code model', buf)
       await waitFor(() => Area.getByName(globalThis.bredWin, 'bred-float')?.el.querySelector('.float-choice'))
       pickChoice(Area.getByName(globalThis.bredWin, 'bred-float').el, 0)
       await waitFor(() => rows().length == 1)
       pickChoice(Area.getByName(globalThis.bredWin, 'bred-float').el, 0)
       await waitFor(() => rows().length == 2)
       texts = rows().map(el => el.textContent)

       equal(texts.join(','), '(default),max', 'the variant list')
       pickChoice(Area.getByName(globalThis.bredWin, 'bred-float').el, 1)
       equal(buf.vars('code').provider, 'acme')
       equal(buf.vars('code').model, 'busy')
       equal(buf.vars('code').variant, 'max')
     })

// A click on a choice is a `choose` command whose event target is the row, the
// same path a real mouse takes (`bred.mjs` runs the command with
// `{ e: { target: el } }`).
function pickChoice
(el, n) {
  let row

  row = el.querySelectorAll('.float-choice')[ n ]
  Cmd.run('choose', Pane.current()?.buf, 0, { e: { target: row } })
}

function mochaIt
(cb) {
  return function
         () {
           this.timeout(15000)
           return cb()
         }
}

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => {
                                                             globalThis.beforeEach(saveGlobals)
                                                             globalThis.afterEach(restoreGlobals)
                                                             group[1].forEach(t => globalThis.it(t.name,
                                                                                                 mochaIt(t.cb)))
                                                           }))
