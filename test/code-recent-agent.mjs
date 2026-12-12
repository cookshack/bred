// `most recent agent` answers "No other agent" while another agent is open.
//
// Two things made it lie. The list it chooses from was built only by
// `Pane.onSetBuf`, so it held the code buffers shown since `Code.init` and not
// the agents that were open but had never been brought up (a session created
// into a buffer that was left buried, or one shown before this extension
// loaded). And the tab-scoped "already visible" test counted every pane of the
// tab, including panes in retracted frames: a hidden frame keeps the buffer it
// had when it was hidden, so an agent sitting in one was treated as on screen
// and dropped from the cycle, leaving only the current buffer.
//
// The command is a way to get to another agent. It should prefer one that is not
// already on screen, but when every agent is on screen it still switches to the
// next one; only a second agent that does not exist is "No other agent".

import { equal } from 'node:assert/strict'
import * as Code from '../ext/code/code.mjs'
import * as Cmd from '../js/cmd.mjs'
import * as Pane from '../js/Pane.mjs'
import * as Tab from '../js/tab.mjs'
import * as Area from '../js/Area.mjs'
import * as Buf from '../js/Buf.mjs'
import * as Mess from '../js/mess.mjs'
import * as Ui from '../ext/code/ui.mjs'
import { divCl } from '../js/dom.mjs'
import { setupDom } from './dom-help.mjs'
import { setupPanes, setBuf, wait } from './pane-helpers.mjs'

let tests, codeOpts, yelledFrom

codeOpts = 'code.agent code.model.agent code.provider.agent code.variant.agent code.key'.split(' ')
tests = {}

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name,
                      cb: async () => {
                        let dom, prev

                        prev = globalThis.document
                        dom = setupDom()
                        try {
                          setupPanes()
                          Code.init()
                          // `Pane.forEach` walks `shared().win.wins`; setupPanes
                          // keeps its window out of that list, and the visibility
                          // test this command makes needs the real panes.
                          globalThis.bred._shared().win.wins.push(globalThis.bredWin)
                          await wait(20)
                          // yells from earlier files and tests stay in the log;
                          // each case reads only what it made.
                          yelledFrom = Mess.messages().length
                          await cb()
                        }
                        finally {
                          globalThis.bred._shared().win.wins = []
                          rmCodeOpts()
                          globalThis.document = prev
                          dom?.happyDOM?.cancelAsync()
                        }
                      } })
}

// `Code.init` declares its own `code.*` options on the shared opt, and
// test/opt.mjs sorts that map and reads the first entry: left behind, `code.key`
// heads it and that test fails in suite order only.
function rmCodeOpts
() {
  let opt

  opt = globalThis.bred?._shared?.()?.opt
  if (opt)
    codeOpts.forEach(k => {
                       delete opt.values[ k ]
                       delete opt.types[ k ]
                     })
}

// A real code buffer, so the mode's own viewInit runs: the command reads
// `buf.mode.key` and switches the pane through the real `Pane.setBuf`.
function agent
(name) {
  let b

  b = Buf.add(name, 'code', Ui.divW('/tmp', 'build'), '/tmp', { vars: {} })
  b.vars('code').thinkingHidden = 1
  return b
}

function yells
() {
  return Mess.messages().slice(yelledFrom).filter(m => m.type == 'yell').map(m => m.text)
}

async function press
() {
  Cmd.run('most recent agent')
  await wait(20)
}

function singlePaneTab
(buf) {
  return Tab.add(Area.current(), { singleFrame: 1, buf })
}

test('most recent agent', 'an agent in a retracted frame is not on screen',
     async () => {
       let A, B, hidden, p, tab

       A = agent('CO A')
       B = agent('CO B')
       tab = Tab.add(Area.current(), { buf: A })
       p = tab.frame1.panes[0]
       await setBuf(p, A)
       hidden = tab.frameLeft.panes[0]
       await setBuf(hidden, B)
       tab.frameLeft.retract()
       p.focus()
       equal(Pane.current() == p, true, 'the visible pane is current')

       await press()

       equal(Pane.current().buf == B, true, 'the hidden frame\'s agent is reachable')
       equal(yells().includes('No other agent'), false, 'it did not claim there is no other agent')

       await press()

       equal(Pane.current().buf == A, true, 'the next press continues the cycle')
     })

test('most recent agent', 'an agent that was never shown is still an agent',
     async () => {
       let A, B, p, tab

       A = agent('CO A')
       B = agent('CO B')
       tab = singlePaneTab(A)
       p = tab.frame1.panes[0]
       await setBuf(p, A)
       p.focus()

       await press()

       equal(Pane.current().buf == B, true, 'the open agent that was never shown is reachable')
       equal(yells().includes('No other agent'), false, 'it did not claim there is no other agent')
     })

test('most recent agent', 'every agent on screen still cycles to the next one',
     async () => {
       let A, B, p, p2

       A = agent('CO A')
       B = agent('CO B')
       Tab.add(Area.current(), { singleFrame: 1, buf: A })
       await wait(20)
       p = Pane.current()
       Pane.nextOrSplit()
       p2 = Pane.current()
       await setBuf(p2, B)
       p.focus()
       equal(Pane.current() == p, true, 'the first pane is current')

       await press()

       equal(p.buf == B, true, 'a press with every agent visible still switches')
       equal(yells().includes('No other agent'), false, 'it did not claim there is no other agent')
     })

test('most recent agent', 'a tab with a second agent visible prefers the one off screen',
     async () => {
       let A, B, C, p, p2

       A = agent('CO A')
       B = agent('CO B')
       C = agent('CO C')
       Tab.add(Area.current(), { singleFrame: 1, buf: A })
       await wait(20)
       p = Pane.current()
       Pane.nextOrSplit()
       p2 = Pane.current()
       await setBuf(p2, B)
       p.focus()

       await press()

       equal(Pane.current().buf == C, true, 'the agent that is not on screen is preferred')
     })

test('most recent agent', 'a press from the sidebar switches the code view next door',
     async () => {
       let A, B, p, pR, side, tab

       A = agent('CO A')
       B = agent('CO B')
       side = Buf.add('side', 'div', divCl('div', 's'), '/tmp')
       tab = Tab.add(Area.current(), { buf: A })
       p = tab.frame1.panes[0]
       await setBuf(p, A)
       pR = tab.frameRight.panes[0]
       await setBuf(pR, side)
       tab.frameRight.expand()
       pR.focus()
       equal(Pane.current() == pR, true, 'the sidebar is current')

       await press()

       equal(p.buf == B, true, 'the code view beside the sidebar switched')
       equal(pR.buf == side, true, 'the sidebar kept its own buffer')
     })

test('most recent agent', 'one agent is the only no other agent',
     async () => {
       let A, p, tab

       A = agent('CO A')
       tab = singlePaneTab(A)
       p = tab.frame1.panes[0]
       await setBuf(p, A)
       p.focus()

       await press()

       equal(Pane.current().buf == A, true, 'the only agent stays')
       equal(yells().includes('No other agent'), true, 'and that is the one case that says so')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
