import { equal } from 'node:assert/strict'

import * as Buf from '../js/Buf.mjs'
import * as Cmd from '../js/cmd.mjs'
import * as Ed from '../js/ed.mjs'
import * as Docker from '../ext/docker/docker.mjs'
import { setBuf, setupPanes, waitFor } from './pane-helpers.mjs'

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// A Docker Containers row is rendered in a CodeMirror buffer, and its stop
// glyph is a decoration carrying the container id. `stop()` read the id from
// the clicked decoration but then edited the line at the point (`vgetBep`),
// which a mouse click does not move: clicking ⏹ on row two while the point sat
// on the header removed a character from the header and inserted 'Stopping...'
// there, leaving the clicked row unchanged. The clicked id locates its row in
// `vars('docker').ids`, and the edit has to use that row.
tests = {}

function fakeShell
() {
  let ons, sends

  async function cmd
  (name, args) {
    if (name == 'file.get')
      return 'file-get-ch'
    if (name == 'shell') {
      sends.push(args)
      return args[0]
    }
    return { err: 0, ch: 0 }
  }

  function receive
  (ch, cb) {
    if (ch == 'file-get-ch')
      cb({ err: 0,
           data: 'the file content\n',
           stat: { mtimeMs: 1 },
           realpath: '/tmp/a.txt' })
    else
      cb({ err: 0 })
  }

  function on
  (ch, cb) {
    ons.push({ ch, cb })
    return () => {}
  }

  ons = []
  sends = []
  globalThis.tron.cmd = cmd
  globalThis.tron.receive = receive
  globalThis.tron.on = on
  return { ons, sends }
}

test('stop', 'a click on a row edits that row rather than the point line',
     async () => {
       let panes, buf, shell, lines, id

       panes = setupPanes()
       await waitFor(() => panes.pA.view?.ready && panes.pB.view?.ready)
       Docker.init()
       shell = fakeShell()
       panes.pA.focus()
       buf = Buf.add('Docker', 'Docker', Ed.divW(0, 'Docker Containers'), '/tmp')
       buf.addMode('view')
       await setBuf(panes.pA, buf)
       await waitFor(() => panes.pA.view?.ready)
       panes.pA.view.insert('ID  NAME  IMAGE\n' +
                            'aaaaaaaaaaaa  one  img  ⏹\n' +
                            'bbbbbbbbbbbb  two  img  ⏹\n')
       buf.vars('docker').ids = [ 'aaaaaaaaaaaa', 'bbbbbbbbbbbb' ]
       panes.pA.view.bufStart()
       id = 'bbbbbbbbbbbb'
       Cmd.run('stop container', buf, 0, { mouse: 1,
                                           name: 'Left',
                                           e: { button: 0,
                                                target: { dataset: { id } } } })
       lines = buf.text().split('\n')
       equal(lines[0], 'ID  NAME  IMAGE',
             'the header row was not edited: ' + lines[0])
       equal(lines[2].includes('Stopping...'), true,
             'the clicked row shows it is stopping: ' + lines[2])
       equal(shell.sends.some(args => (args[3]?.[0] == 'stop') && (args[3]?.[1] == id)), true,
             'the clicked container is the one stopped')
     })

test('show details', 'a click on a row opens the clicked container, not the point',
     async () => {
       let panes, buf, id, details

       panes = setupPanes()
       await waitFor(() => panes.pA.view?.ready && panes.pB.view?.ready)
       Docker.init()
       fakeShell()
       panes.pA.focus()
       buf = Buf.add('Docker', 'Docker', Ed.divW(0, 'Docker Containers'), '/tmp')
       buf.addMode('view')
       await setBuf(panes.pA, buf)
       await waitFor(() => panes.pA.view?.ready)
       panes.pA.view.insert('ID  NAME  IMAGE\n' +
                            'aaaaaaaaaaaa  one  img  ⏹\n' +
                            'bbbbbbbbbbbb  two  img  ⏹\n')
       buf.vars('docker').ids = [ 'aaaaaaaaaaaa', 'bbbbbbbbbbbb' ]
       // the point sits on the header, while the click names the second row
       panes.pA.view.bufStart()
       id = 'bbbbbbbbbbbb'
       Cmd.run('show details', buf, 0, { mouse: 1,
                                         name: 'Left',
                                         e: { button: 0,
                                              target: { dataset: { id } } } })
       details = Buf.find(b => b.mode.key == 'docker details')
       equal(details?.vars('docker details').id, id,
             'the clicked container is the one shown, not the point row')
       equal(details?.name, 'Docker > ' + id,
             'the details buffer is named for the clicked container')
     })

test('show details', 'the details view reports ready once, not again after its details load',
     async () => {
       let panes, shell, buf, id, ready, rec

       panes = setupPanes()
       await waitFor(() => panes.pA.view?.ready && panes.pB.view?.ready)
       Docker.init()
       shell = fakeShell()
       panes.pA.focus()
       id = 'bbbbbbbbbbbb'
       buf = Buf.add('Docker > ' + id, 'Docker Details', Ed.divW(0, 'Docker > ' + id), '/tmp')
       buf.vars('docker details').id = id
       buf.addMode('view')
       ready = 0
       panes.pA.setBuf(buf, {}, () => ready++)
       await waitFor(() => shell.ons.some(o => String(o.ch).startsWith('shellCh')))
       rec = shell.ons.find(o => String(o.ch).startsWith('shellCh'))
       rec.cb({ stdout: 'bbbbbbbbbbbb\tname\timage\tUp\t80\t2026-01-01\tcmd\n',
                close: 1,
                code: 0 })
       await waitFor(() => buf.text().includes('Status'))
       equal(ready, 1, 'the details view reports ready once, not before and again after its details')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => {
                                                             globalThis.afterEach(() => Docker.free())
                                                             group[1].forEach(t => globalThis.it(t.name, t.cb))
                                                           }))
