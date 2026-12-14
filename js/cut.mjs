import { append, divCl } from './dom.mjs'

import * as Buf from './Buf.mjs'
import * as Cmd from './cmd.mjs'
import * as Dom from './dom.mjs'
import * as Em from './Em.mjs'
import * as Mess from './mess.mjs'
import * as Mode from './mode.mjs'
import * as Pane from './Pane.mjs'
import * as Tron from './tron.mjs'
import * as View from './view.mjs'
import * as Win from './win.mjs'

function shared
() {
  return Win.shared().cut
}

export
function nth
(n) {
  let ring

  // An index, which is what the name and the bounds check have always implied.
  // Returning ring[0] for every n made the function correct only for 0 and made
  // the test that named 'in range returns first' pass whatever it did.
  n = n || 0
  ring = shared().ring
  if ((n < 0) || (n >= ring.length))
    return 0
  return ring[n]
}

export
function roll
() {
  let ring

  ring = shared().ring
  if (ring.length) {
    let t

    t = ring.shift()
    ring.push(t)
    return t
  }
}

function grow
(cut) {
  shared().buf?.views.forEach(view => {
                                if (view.ele) {
                                  let w, el

                                  w = view.ele.firstElementChild.firstElementChild
                                  el = w.firstElementChild
                                  el.innerText = el.innerText + cut
                                  // `prepend` wrote `data-cut` from the cut it
                                  // created, and `insert cut` puts back the
                                  // attribute. Growing only the text left the row
                                  // showing both cuts while inserting the first.
                                  el.dataset.cut = el.innerText
                                }
                              })
}

export
function add
(s, external) { // external: the text came from another app's clipboard, not a cut
  if (s && s.length) {
    let last, ring

    ring = shared().ring
    last = Cmd.last()
    // `clip.new` is a copy made in another app, and switching apps runs no bred
    // command, so `last` is still 'Cut Line' from the cut made before it. That
    // read as another line of the same cut: the copy was glued onto the previous
    // entry (and the clipboard rewritten with both), and every later copy kept
    // joining the same head until another command ran.
    if ((external == null)
        && [ 'Cut Line' ].includes(last)
        && ring.length) {
      ring[0] += s
      grow(s)
      // The ring grew but the system clipboard still held the first line, so a
      // paste outside bred took one line where two were cut. Write the merged
      // entry, which is what the ring now holds.
      Tron.cmd1('clip.write', [ ring[0] ])
      return
    }
    ring.unshift(s)
    prepend(s)
    Tron.cmd1('clip.write', [ s ])
  }
}

function divW
() {
  return divCl('cuts-ww', divCl('cuts-w bred-surface', ''))
}

function prepend
(cut) {
  shared().buf?.views.forEach(view => {
                                if (view.ele)
                                  Dom.prepend(view.ele.firstElementChild.firstElementChild,
                                              divCl('cuts-cut', cut, { 'data-cut': cut, 'data-run': 'insert cut' }))
                              })
}

export
function init
() {
  let mo

  function viewInit
  (view, spec, cb) { // (view)
    view.ele.firstElementChild.firstElementChild.innerHTML = ''
    append(view.ele.firstElementChild.firstElementChild,
           shared().ring.map(cut => divCl('cuts-cut', cut, { 'data-cut': cut, 'data-run': 'insert cut' })))
    if (cb)
      cb(view)
  }

  if (Win.root())
    Win.shared().cut = { ring: [] }

  mo = Mode.add('Cuts', { viewInit })

  Cmd.add('refresh', () => viewInit(View.current()), mo)

  Cmd.add('cuts', () => {
                    let p, buf

                    buf = shared().buf
                    p = Pane.current()
                    if (buf)
                      p.setBuf(buf, {}, view => {
                                          viewInit(view)
                                        })
                    else {
                      buf = Buf.add('Cuts', 'Cuts', divW(), p.dir)
                      shared().buf = buf
                      buf.icon = 'clipboard'
                      buf.addMode('view')
                      p.setBuf(buf)
                    }
                  })

  Cmd.add('insert cut', (u, we) => {
                          let cut

                          if (we?.e && (we.e.button == 0))
                            cut = we.e.target.dataset.cut
                          else {
                            let view, el

                            view = View.current()
                            el = view.point.over()
                            if (el)
                              cut = el.dataset.cut
                          }
                          if (cut) {
                            let view

                            Cmd.run('bury')
                            view = View.current()
                            view.insert(cut, view.bep)
                          }
                          else
                            Mess.yell('Missing cut')
                        })

  Em.on('g', 'refresh', mo)

  Em.on('Enter', 'insert cut', mo)

  Em.on('C-c C-r', 'cuts')

  Tron.on('clip.new', (err, data) => {
                        if (err) {
                          Mess.log('clip.new: ' + err.message)
                          return
                        }
                        add(data.text, 1)
                      })
}
