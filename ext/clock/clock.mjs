import { append, div, divCl } from '../../js/dom.mjs'

import * as Buf from '../../js/Buf.mjs'
import * as Cmd from '../../js/cmd.mjs'
import * as Mode from '../../js/mode.mjs'
import * as Pane from '../../js/Pane.mjs'
import * as Panel from '../../js/panel.mjs'

let miniTime, timer, viewTimers

export
function init
() {
  function viewInit
  (view, spec, cb) { // (view)
    let w, time

    function updateTime
    () {
      let d

      d = new Date()
      //time.innerText = d.toISOString()
      time.innerText = d.toString()
    }

    // The interval belongs to the view: closing the buffer closes its views,
    // and js/view.mjs `close()` runs every `onClose` hook, so a timer stopped
    // there cannot outlive the node it writes to. `stop` also runs before a
    // re-init, because a view can be initialised again (reopen) and the old
    // interval would otherwise keep updating the replaced element.
    function stop
    () {
      let handle

      handle = viewTimers.get(view)
      if (handle) {
        globalThis.clearInterval(handle)
        viewTimers.delete(view)
      }
    }

    w = view.ele.firstElementChild.firstElementChild
    w.innerHTML = ''
    time = divCl('clock-time')
    append(w, time)

    stop()
    updateTime()
    viewTimers.set(view, globalThis.setInterval(updateTime, 1 * 1000))
    if (view.onClose)
      view.onClose(stop)

    if (cb)
      cb(view)
  }

  function make
  (p) {
    let b

    b = Buf.add('Clock', 'Clock',
                divCl('clock-ww', divCl('clock-w bred-surface')),
                p.dir)
    b.addMode('view')
    p.setBuf(b)
  }

  function updateMiniTime
  () {
    let d

    d = new Date()
    miniTime.innerText = String(d.getHours()).padStart(2, '0') + 'h' + String(d.getMinutes()).padStart(2, '0')
  }

  viewTimers = new Map()
  Mode.add('Clock', { viewInit })

  Cmd.add('clock', () => {
                     let found, p

                     p = Pane.current()
                     found = Buf.find(b => b.mode.key == 'clock')
                     if (found)
                       p.setBuf(found)
                     else
                       make(p)
                   })

  miniTime = div([], 'mini-time mini-em onfill', { 'data-run': 'clock' })
  Panel.start('mini-panel', miniTime)
  updateMiniTime()
  timer = setInterval(updateMiniTime, 5 * 1000)
}

export
function free
() {
  Mode.remove('Clock')
  Cmd.remove('clock')
  miniTime.remove()
  globalThis.clearInterval(timer)
  // A timer lives on each view, and a view that was closed has already taken
  // its own back; these are the ones whose views are still open when the
  // extension is unloaded.
  viewTimers?.forEach(handle => globalThis.clearInterval(handle))
  viewTimers?.clear()
}
