import { equal } from 'node:assert/strict'
import Fs from 'node:fs'
import Path from 'node:path'
import * as Bred from '../js/bred.mjs'
import * as Cmd from '../js/cmd.mjs'
import * as Css from '../js/css.mjs'
import * as Frame from '../js/frame.mjs'
import * as Mess from '../js/mess.mjs'
import * as Pane from '../js/Pane.mjs'
import * as Shell from '../js/shell.mjs'
import { setupPanes, wait, setBuf, fileBuf } from './pane-helpers.mjs'

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// runs a shell command in a buffer, resolving once the view is ready
function run
(sc, spec) {
  spec = { end: 1, ...spec }
  return new Promise(res => Shell.shell1(sc, spec, buf => res(buf)))
}

function text
(buf) {
  return viewText(buf.views[0])
}

function viewText
(view) {
  return view.ed.state.doc.toString()
}

function busy
(buf) {
  let el

  el = buf.views[0].ele.querySelector('.shell-exit-w')
  return Css.has(el, 'shell-busy') ? 1 : 0
}

function mlBusy
(buf) {
  return buf.views[0].ele.querySelector('.ml-busy').innerText
}

function viewMlBusy
(view) {
  return view.ele.querySelector('.ml-busy').innerText
}

function exitDir
(buf) {
  return buf.views[0].ele.querySelector('.shell-exit-dir').textContent
}

// emit a shell event; the tron wrapper handles it in a timeout
async function emit
(panes, ch, data) {
  panes.shellChans[ch](data)
  await wait(10)
}

// The messages the given action added to the log, as text.
function since
(before) {
  return Mess.messages()
    .slice(before)
    .map(m => m.text)
}

// The shell's debug instruments, which are not something the app means to say
// to the user: `SHELL run ...`, the channel's on/off/attach lines, the IPC
// call and its answer, and the exit-code line the buffer already shows.
function shellDebug
(texts) {
  return texts.filter(t => /^(SHELL |SC exit:|sending to ch )/.test(t))
}

// The last value the sheet gives `prop` for `selector`, so a test can ask what
// colour a control is drawn in without a browser. Comments are stripped first
// and only whole selectors match, as the CSS tests do.
function cssValue
(css, selector, prop) {
  let re, m, val

  re = /([^{}]+)\{([^{}]*)\}/g
  css = css.replace(/\/\*[\s\S]*?\*\//g, '')
  while ((m = re.exec(css)))
    if (m[ 1 ].split(',').map(s => s.replace(/\s+/g, ' ').trim()).includes(selector)) {
      let decls, i

      decls = m[ 2 ].split(';')
      i = 0
      while (i < decls.length) {
        let d, colon

        d = decls[ i ]
        colon = d.indexOf(':')
        if ((colon > 0) && (d.slice(0, colon).trim() == prop))
          val = d.slice(colon + 1).trim()
        i += 1
      }
    }
  return val
}

function rand
(state) {
  state.n = ((state.n * 1103515245) + 12345) % 2147483648
  return state.n
}

tests = {}

test('run', 'stdout then close updates buf and clears busy',
     async () => {
       let buf, ch, panes

       panes = setupPanes()
       buf = await run('echo hi')
       ch = buf.vars('Shell').ch
       equal(busy(buf), 1)

       await emit(panes, ch, { stdout: 'hi\n' })
       equal(text(buf).includes('hi'), true)

       await emit(panes, ch, { close: 1, code: 0 })
       equal(buf.vars('shell').code, 0)
       equal(busy(buf), 0)
     })

test('run', 'close without output, non-zero code',
     async () => {
       let buf, ch, panes

       panes = setupPanes()
       buf = await run('false')
       ch = buf.vars('Shell').ch

       await emit(panes, ch, { close: 1, code: 3 })
       equal(buf.vars('shell').code, 3)
       equal(busy(buf), 0)
     })

test('run', 'stderr is appended',
     async () => {
       let buf, ch, panes

       panes = setupPanes()
       buf = await run('echo hi')
       ch = buf.vars('Shell').ch

       await emit(panes, ch, { stderr: 'oops\n' })
       equal(text(buf).includes('oops'), true)

       await emit(panes, ch, { close: 1, code: 0 })
     })

test('run', 'late output after close is ignored',
     async () => {
       let buf, ch, h, panes

       panes = setupPanes()
       buf = await run('echo hi')
       ch = buf.vars('Shell').ch
       h = panes.shellChans[ch]

       await emit(panes, ch, { stdout: 'before\n' })
       await emit(panes, ch, { close: 1, code: 0 })
       h({ stdout: 'after\n' })
       await wait(10)

       equal(text(buf).includes('before'), true)
       equal(text(buf).includes('after'), false)
     })

// A buffer can be shown in more than one pane (eg after running a line in
// another pane and later running the same command normally). The pane the
// user is watching must get the output itself; other views catch up by peer
// sync, otherwise they show the exit code before any of the output.
test('view', 'output reaches the focused view',
     async () => {
       let buf, ch, panes

       panes = setupPanes()
       // let the panes' initial boot views finish before adding another view
       await wait(50)
       buf = await run('echo hi')
       ch = buf.vars('Shell').ch

       await setBuf(panes.pA, buf)
       panes.pA.focus()
       equal(buf.views.length, 2)

       await emit(panes, ch, { stdout: 'hi\n' })
       await emit(panes, ch, { close: 1, code: 0 })

       equal(viewText(panes.pA.view).includes('hi'), true)
       equal(panes.pA.view.ele.querySelector('.shell-exit-status').textContent, '✅ 0')
       equal(buf.views[0].ele.querySelector('.shell-exit-status').textContent, '✅ 0')
     })

// A view created after the command finished (eg a split) clones the buffer
// template, so the template must carry the real exit code, not BUSY.
test('view', 'a view created after the command finished shows its exit code',
     async () => {
       let buf, ch, panes

       panes = setupPanes()
       await wait(50)
       buf = await run('echo hi')
       ch = buf.vars('Shell').ch
       await emit(panes, ch, { stdout: 'hi\n' })
       await emit(panes, ch, { close: 1, code: 0 })

       await setBuf(panes.pA, buf)
       equal(buf.views.length, 2)
       equal(panes.pA.view.ele.querySelector('.shell-exit-status').textContent, '✅ 0')
       equal(buf.views[0].ele.querySelector('.shell-exit-status').textContent, '✅ 0')
     })

// The modeline's busy/exit word is buffer state, not view chrome: a view
// cloned from the template (a split, or the buffer opened in a second pane)
// must show it too, not come up empty while the exit bar shows the right code.
test('view', 'a view created later also shows the modeline busy word',
     async () => {
       let buf, ch, panes, view

       panes = setupPanes()
       await wait(50)
       buf = await run('echo hi')
       ch = buf.vars('Shell').ch

       await setBuf(panes.pA, buf)
       view = panes.pA.view
       equal(buf.views.length, 2)
       equal(viewMlBusy(view), 'busy')

       await emit(panes, ch, { close: 1, code: 0 })
       equal(viewMlBusy(view), 'exit 0')
       equal(viewMlBusy(buf.views[0]), 'exit 0')
     })

// "exit 0" is two words in the DOM, and the modeline is a fixed-height flex
// row: a narrow pane shrinks .ml-busy to min-content ("exit") and the browser
// wraps the code onto a second line, which spills out of the row. The command
// name (ed.css's .ml-name, nowrap + ellipsis) must give way first. happy-dom
// lays nothing out, so pin the declaration rather than the result.
test('view', 'the modeline exit code never wraps in a narrow pane',
     () => {
       let css

       css = Fs.readFileSync(new URL('../css/bred.css', import.meta.url), 'utf8')
       equal(cssValue(css, '.ml-busy', 'white-space'), 'nowrap',
             '.ml-busy must keep "exit 0" on one line')
       equal(cssValue(css, '.ml-busy', 'flex-shrink'), '0',
             'and must not give up width to the command name')
     })

// The channel guard is only set once the view is ready, so two invocations
// in the same tick must not start two processes on one buffer.
test('run', 'two quick invocations start only one run',
     async () => {
       let buf, calls, orig

       setupPanes()
       await wait(50)
       calls = []
       orig = globalThis.tron.cmd
       globalThis.tron.cmd = async (name, args) => {
                               if (name == 'shell.run')
                                 calls.push(args[0])
                               return orig(name, args)
                             }
       try {
         let start

         start = run('echo hi')
         // invoke again before the first one's view is ready
         Shell.shell1('echo hi', { end: 1 })
         buf = await start
       }
       finally {
         globalThis.tron.cmd = orig
       }

       equal(calls.length, 1, 'only one run should start')
       equal(buf.views.length, 1)
     })

// rerunning with g starts a new process on the same buffer, so the exit bar
// must go back to busy instead of keeping the previous run's code
test('rerun', 'rerunning via g resets the exit bar to busy',
     async () => {
       let buf, ch, panes, view

       panes = setupPanes()
       await wait(50)
       buf = await run('echo hi')
       ch = buf.vars('Shell').ch
       view = buf.views[0]

       await emit(panes, ch, { close: 1, code: 3 })
       equal(busy(buf), 0)
       equal(view.ele.querySelector('.shell-exit-status').textContent, '❌ 3')

       // type g in the exited shell buffer, then answer the rerun confirm
       Cmd.runMo('self insert', 'Shell', 1, { e: { key: 'g' } })
       await wait(20)
       equal(view.ele.querySelector('.bred-confirm-w') == null, false)

       // C-g cancels without rerunning
       Cmd.run('nested cancel', buf)
       await wait(20)
       equal(view.ele.querySelector('.bred-confirm-w') == null, true, 'cancel dismisses the confirm')
       equal(buf.vars('shell').code, 3, 'cancel leaves the exit status alone')
       equal(busy(buf), 0, 'cancel does not start a rerun')

       Cmd.runMo('self insert', 'Shell', 1, { e: { key: 'g' } })
       await wait(20)
       Cmd.run('nested yes', buf)
       await wait(20)

       equal(buf.vars('shell').code, null)
       equal(busy(buf), 1, 'exit bar should be busy during the rerun')
     })

// The nested confirm is a bar filled with --clr-fill, and a plain button is
// filled the same colour, so the signs the user is asked to press blend into
// the bar. `onfill` is the app's class for a control that sits on a filled
// background: it draws the page colour and fills on hover.
test('confirm', 'the rerun buttons are not the same colour as the bar they sit on',
     async () => {
       let buf, ch, panes, view, btns, css, bar, blind

       css = Fs.readFileSync(new URL('../css/bred.css', import.meta.url), 'utf8')
       panes = setupPanes()
       buf = await run('echo hi')
       ch = buf.vars('Shell').ch
       view = buf.views[ 0 ]

       await emit(panes, ch, { close: 1, code: 0 })
       Cmd.runMo('self insert', 'Shell', 1, { e: { key: 'g' } })
       await wait(20)

       btns = [ ...view.ele.querySelectorAll('.bred-confirm-w > button') ]
       equal(btns.length, 3, 'the rerun confirm shows its three buttons')

       bar = cssValue(css, '.bred-confirm-w', 'background')
       equal(bar, 'var(--clr-fill)', 'the confirm bar is drawn in the fill colour')

       blind = btns.filter(btn => (Css.has(btn, 'onfill')
                                   ? cssValue(css, 'button.onfill', 'background')
                                   : cssValue(css, 'button', 'background')) == bar)
       equal(blind.length, 0,
             blind.length + ' of ' + btns.length
             + ' confirm buttons draw the colour of the bar under them')
     })

test('rerun', 'context menu offers rerun only after the command exits',
     async () => {
       let buf, ch, items, panes

       panes = setupPanes()
       buf = await run('echo hi')
       ch = buf.vars('Shell').ch

       items = buf.mode.context(buf)
       equal(items.length, 0, 'no rerun item while busy')

       await emit(panes, ch, { close: 1, code: 0 })

       items = buf.mode.context(buf)
       equal(items.length, 1, 'one rerun item after exit')
       equal(items[0].name, 'Rerun Command')
       equal(items[0].cmd, 'rerun command')
     })

// The command lives on the Shell mode, so it resolves only for a shell buffer --
// that is what keeps it out of Execute and out of a file buffer's command list.
test('rerun', 'the command is a shell command, not a global one',
     async () => {
       let buf, f, panes

       panes = setupPanes()
       f = fileBuf('plain.txt')
       buf = await run('echo hi')
       await emit(panes, buf.vars('Shell').ch, { close: 1, code: 0 })

       equal(Cmd.get('rerun command', buf)?.name, 'Rerun Command',
             'a shell buffer resolves it')
       equal(Cmd.get('rerun command', f), undefined,
             'a file buffer must not resolve it')
       equal(Cmd.get('rerun command'), undefined,
             'and it is in no global registry')
       equal(Cmd.getAll(f).some(c => c.name == 'Rerun Command'), false,
             'so Execute does not offer it in a file buffer')
     })

// A context menu item is appended to the window, not to a pane, so the click
// point names no pane and `handleMouse` used to dispatch with no buffer at all:
// `Cmd.run` then looked in the global registry, and a mode command would have
// been "run missing". The menu remembers the pane it was opened on, and the
// click must be dispatched with that pane's buffer.
test('rerun', 'a menu click dispatches with the pane the menu was opened on',
     async () => {
       let buf, ctx, f, item, panes, restore

       panes = setupPanes()
       f = fileBuf('current.txt')
       await setBuf(panes.pA, f)
       buf = await run('echo hi', { pane: panes.pB })
       await emit(panes, buf.vars('Shell').ch, { close: 1, code: 0 })

       // the menu was opened in pane B while pane A stayed current
       panes.pA.focus()

       ctx = globalThis.document.createElement('div')
       ctx.className = 'bred-context'
       item = globalThis.document.createElement('div')
       item.dataset.run = 'rerun command'
       ctx.appendChild(item)
       globalThis.bredWin.context = { pane: panes.pB }

       // happy-dom answers neither, and the real handlers ask both for the
       // element under the pointer
       restore = [ globalThis.document.elementFromPoint,
                   globalThis.document.elementsFromPoint ]
       globalThis.document.elementFromPoint = () => item
       globalThis.document.elementsFromPoint = () => [ item ]
       try {
         Bred.handleMouse('click',
                          { button: 0, clientX: 0, clientY: 0, target: item })
       }
       finally {
         globalThis.document.elementFromPoint = restore[0]
         globalThis.document.elementsFromPoint = restore[1]
       }
       await wait(20)

       equal(buf.views[0].ele.querySelector('.bred-confirm-w') == null, false,
             'rerun confirm shown for the menu pane buffer')
       equal(Pane.current() == panes.pB, true, 'menu pane is focused')

       Cmd.run('nested yes', buf)
       await wait(20)

       equal(panes.pA.buf, f, 'focused pane keeps its buffer')
       equal(buf.vars('shell').code, null)
       equal(busy(buf), 1, 'exit bar should be busy during the rerun')
     })

// switching away closes (stashes) the buf's view, so output and the exit
// marker must still be applied to the stashed view/doc, not dropped
test('switch', 'output and close while buffer is not displayed are kept',
     async () => {
       let buf, ch, other, panes

       panes = setupPanes()
       buf = await run('echo hi')
       ch = buf.vars('Shell').ch

       other = fileBuf('switch-away.txt')
       await setBuf(panes.pB, other)
       equal(buf.views[0].ele == null, true, 'view should be stashed while away')

       await emit(panes, ch, { stdout: 'hi\n' })
       await emit(panes, ch, { close: 1, code: 0 })

       await setBuf(panes.pB, buf)

       equal(busy(buf), 0)
       equal(mlBusy(buf), 'exit 0')
       equal(buf.vars('shell').code, 0)
       equal(text(buf).includes('hi'), true)
     })

test('switch', 'insert (non-end) output while buffer is not displayed is kept',
     async () => {
       let buf, ch, other, panes

       panes = setupPanes()
       buf = await run('echo hi', { end: 0 })
       ch = buf.vars('Shell').ch

       other = fileBuf('switch-insert.txt')
       await setBuf(panes.pB, other)

       await emit(panes, ch, { stdout: 'hi\n' })
       await emit(panes, ch, { close: 1, code: 0 })

       await setBuf(panes.pB, buf)

       equal(busy(buf), 0)
       equal(text(buf).includes('hi'), true)
     })

test('switch', 'error while buffer is not displayed clears busy',
     async () => {
       let buf, ch, other, panes

       panes = setupPanes()
       buf = await run('echo hi')
       ch = buf.vars('Shell').ch

       other = fileBuf('switch-err.txt')
       await setBuf(panes.pB, other)

       await emit(panes, ch, { stderr: 'oops\n' })
       await emit(panes, ch, { err: new Error('spawn failed') })

       await setBuf(panes.pB, buf)

       equal(busy(buf), 0)
       equal(text(buf).includes('oops'), true)
     })

test('run', 'spawn error clears busy',
     async () => {
       let buf, ch, panes

       panes = setupPanes()
       buf = await run('echo hi')
       ch = buf.vars('Shell').ch

       await emit(panes, ch, { err: new Error('spawn failed') })
       equal(busy(buf), 0)
     })

// `Tron.on` always calls its handler as `cb(d.err, d)` (js/tron.mjs:67-73), so
// the `err` a Shell.run handler receives IS `data.err`. The handler's first
// block owns that case: it marks the exit bar, calls `spec.onErr`, yells the
// reason and returns. A second block that tests `data.err` again can therefore
// never run, and on the path it was written for it reads `err.message`, where
// `err` is undefined because the payload, not `err`, carries the error.
//
// The observable pinned here: a chunk carrying err reports through spec.onErr
// exactly once, with the payload's own error object; and the handler has no
// second error block to fall into.
test('run', 'a failed run is reported once, from the payload error',
     async () => {
       let buf, calls, ch, panes

       panes = setupPanes()
       calls = []
       buf = await run('true', { onErr: (b, err) => calls.push(err) })
       ch = buf.vars('Shell').ch
       await emit(panes, ch, { err: { message: 'spawn failed' } })

       equal(calls.length, 1, 'spec.onErr runs once for one error')
       equal(calls[0]?.message, 'spawn failed', 'the caller gets the payload error')
     })

test('run', 'the handler has no second error block after err returns',
     () => {
       let source, start, src

       src = Fs.readFileSync(Path.resolve(Path.dirname(new URL(import.meta.url).pathname), '..', 'js', 'shell.mjs'), 'utf8')
       start = src.indexOf('handler = (err, data) =>')
       equal(start >= 0, true, 'the Shell.run handler is where the test thinks it is')
       source = src.slice(start, src.indexOf('\n  on()', start))
       equal((source.match(/if \(data\.err\)/g) || []).length, 0,
             'nothing tests data.err again after the first block returned')
     })

test('run', 'rerunning reuses the buf and ignores the old channel',
     async () => {
       let buf, ch1, ch2, h1, panes

       panes = setupPanes()
       buf = await run('echo hi')
       ch1 = buf.vars('Shell').ch
       h1 = panes.shellChans[ch1]

       await emit(panes, ch1, { close: 1, code: 0 })

       buf = await run('echo hi')
       ch2 = buf.vars('Shell').ch
       equal(ch2 == ch1, false)
       equal(busy(buf), 1)

       h1({ stdout: 'stale\n' })
       await wait(10)
       equal(text(buf).includes('stale'), false)

       await emit(panes, ch2, { close: 1, code: 0 })
       equal(buf.vars('shell').code, 0)
       equal(busy(buf), 0)
     })

test('remove', 'removing a running buf exits the current channel',
     async () => {
       let oldSend, sends

       setupPanes()
       oldSend = globalThis.tron.send
       sends = []
       globalThis.tron.send = (ch2, data) => sends.push({ ch: ch2, data })
       try {
         let buf, ch

         buf = await run('echo hi')
         ch = buf.vars('Shell').ch

         buf.remove()

         equal(sends.length, 1)
         equal(sends[0].ch, ch)
         equal(sends[0].data.exit, 1)
       }
       finally {
         globalThis.tron.send = oldSend
       }
     })

test('remove', 'rerun then remove exits only the current channel',
     async () => {
       let oldSend, panes, sends

       panes = setupPanes()
       oldSend = globalThis.tron.send
       sends = []
       globalThis.tron.send = (ch2, data) => sends.push({ ch: ch2, data })
       try {
         let buf

         buf = await run('echo hi')
         await emit(panes, buf.vars('Shell').ch, { close: 1, code: 0 })

         buf = await run('echo hi')
         buf.remove()

         equal(sends.length, 1)
         equal(sends[0].ch, buf.vars('Shell').ch)
       }
       finally {
         globalThis.tron.send = oldSend
       }
     })

test('run', 'random event orders keep text consistent',
     async () => {
       let seed

       for (seed = 1; seed <= 20; seed++)
         await trial(seed)
     })

// deterministic version of the e2e large-output check: drive the renderer with
// known chunks so completeness does not depend on pty read timing
test('run', 'large output arrives complete',
     async () => {
       let buf, ch, i, j, panes

       panes = setupPanes()
       buf = await run('echo big')
       ch = buf.vars('Shell').ch
       for (i = 1; i <= 100000; i += 5000) {
         let piece

         piece = ''
         for (j = i; j < (i + 5000); j++)
           piece += j + '\n'
         await emit(panes, ch, { stdout: piece })
       }
       await emit(panes, ch, { close: 1, code: 0 })

       equal(text(buf).includes('100000\n'), true)
       equal(text(buf).split('\n').length, 100001)
       equal(busy(buf), 0)
     })

async function trial
(seed) {
  let buf, ch, closed, expected, h, panes, r, state

  panes = setupPanes()
  buf = await run('echo fuzz')
  ch = buf.vars('Shell').ch
  h = panes.shellChans[ch]
  expected = ''
  closed = 0

  r = { n: seed }
  state = [ 'a', 'b', 'close', 'stale' ]
  for (let i = state.length - 1; i > 0; i--) {
    let j, tmp

    j = rand(r) % (i + 1)
    tmp = state[i]
    state[i] = state[j]
    state[j] = tmp
  }

  for (let e of state) {
    if (e == 'close') {
      h({ close: 1, code: 0 })
      closed = 1
    }
    else {
      h({ stdout: e + '\n' })
      if (closed == 0)
        expected += e + '\n'
    }
    await wait(5)
  }

  equal(text(buf), expected)
  equal(busy(buf), 0)
}

test('switch', 'showing the buffer refreshes the exit dir',
     async () => {
       let buf, panes

       panes = setupPanes()
       buf = await run('ls')
       buf.views[0].ele.querySelector('.shell-exit-dir').textContent = '/stale'
       buf.dir = '/tmp/fresh'
       await setBuf(panes.pB, buf)
       equal(exitDir(buf), '/tmp/fresh')
     })

test('reuse', 'reused command buffer shows the new dir in the exit bar',
     async () => {
       let b1, b2, buf, buf2, ch, panes

       panes = setupPanes()
       b1 = fileBuf('dir-one.txt')
       b2 = fileBuf('dir-two.txt')

       await setBuf(panes.pB, b1)
       panes.pB.buf.dir = '/tmp/one'
       buf = await run('ls')
       equal(exitDir(buf), '/tmp/one')

       ch = buf.vars('Shell').ch
       await emit(panes, ch, { close: 1, code: 0 })

       await setBuf(panes.pB, b2)
       panes.pB.buf.dir = '/tmp/two'
       buf2 = await run('ls')
       equal(buf2 == buf, true, 'command buffer should be reused')
       equal(exitDir(buf), '/tmp/two')
     })

test('reuse', 'reused command buffer shows the new dir in every pane showing it',
     async () => {
       let b1, b2, buf, buf2, ch, panes, viewA, viewB

       panes = setupPanes()
       b1 = fileBuf('dir-one.txt')
       b2 = fileBuf('dir-two.txt')

       await setBuf(panes.pB, b1)
       panes.pB.buf.dir = '/tmp/one'
       buf = await run('ls')
       viewB = buf.views[0]
       equal(exitDir(buf), '/tmp/one')

       ch = buf.vars('Shell').ch
       await emit(panes, ch, { close: 1, code: 0 })

       // keep the shell buffer visible in pB while running the same command
       // from another pane pointed at a different dir
       await setBuf(panes.pA, b2)
       panes.pA.buf.dir = '/tmp/two'
       panes.pA.focus()
       buf2 = await run('ls')
       equal(buf2 == buf, true, 'command buffer should be reused')
       equal(exitDir(buf), '/tmp/two')
       viewA = panes.pA.view
       equal(viewA?.ele?.querySelector('.shell-exit-dir').textContent, '/tmp/two')
       equal(viewB.eleOrReserved.querySelector('.shell-exit-dir').textContent, '/tmp/two')
     })

test('reuse', 'runs in the invoking frame dir, not frame1 dir',
     async () => {
       let b1, b2, buf, fr, panes, pr

       panes = setupPanes()
       b1 = fileBuf('frame1.txt')
       b2 = fileBuf('right.txt')

       await setBuf(panes.pB, b1)
       panes.pB.buf.dir = '/tmp/one'

       fr = Frame.add(panes.frame.tab, { width: 25 })
       pr = Pane.current(fr)
       await setBuf(pr, b2)
       pr.buf.dir = '/tmp/two'
       pr.focus()

       buf = await run('ls')
       equal(exitDir(buf), '/tmp/two')
     })

test('dir', 'an explicit spec dir wins over the invoking pane dir',
     async () => {
       let buf, f, panes

       panes = setupPanes()
       f = fileBuf('invoking.txt')
       await setBuf(panes.pB, f)
       panes.pB.buf.dir = '/tmp/invoking'

       buf = await run('ls', { dir: '/tmp/explicit' })
       equal(exitDir(buf), '/tmp/explicit')
     })

test('log', 'a shell command writes no SHELL debug lines to the message log',
     async () => {
       let before, buf, ch, panes, texts

       panes = setupPanes()
       before = Mess.messages().length
       buf = await run('echo hi')
       ch = buf.vars('Shell').ch
       await emit(panes, ch, { stdout: 'hi\n' })
       await emit(panes, ch, { close: 1, code: 0 })
       texts = since(before)

       equal(shellDebug(texts).length, 0,
             'a shell command added none of: ' + shellDebug(texts).join(' | '))
     })

function mochaIt
(cb) {
  return function
         () {
           this.timeout(10000)
           return cb()
         }
}

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     mochaIt(t.cb)))))
