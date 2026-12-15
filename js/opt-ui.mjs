import * as Cmd from './cmd.mjs'
import * as Buf from './Buf.mjs'
import * as Em from './Em.mjs'
import * as Mess from './mess.mjs'
import * as Mode from './mode.mjs'
import * as Opt from './opt.mjs'
import * as Pane from './Pane.mjs'
import * as Win from './win.mjs'
//import { d } from './mess.mjs'

import { append, divCl } from './dom.mjs'

export
function init
() {
  let mo

  function divW
  () {
    return divCl('options-ww', divCl('options-w bred-surface', ''))
  }

  function clean
  (val, type) {
    if (type == 'bool')
      return val ? 'true' : 'false'
    return String(val)
  }

  function viewInit
  (view, spec, cb) {
    let w, all

    w = view.ele.firstElementChild.firstElementChild
    w.innerHTML = ''
    all = Opt.sort().map(([ name, value ]) => {
                           let type, run

                           type = Opt.type(name)
                           // A row is one click target: the name, value and
                           // type are siblings in `.options-all`'s grid, so a
                           // cell without the command is a click that runs
                           // nothing. Every cell of a boolean row carries both
                           // the command and the `data-name` it reads, the way a
                           // row of the switch, Buffers or Code Sessions list
                           // does; a string row has nothing to run.
                           run = {}
                           if (type == 'bool')
                             run = { 'data-run': 'toggle option', 'data-name': name }
                           value = clean(value, type)
                           return [ divCl('options-name', name, run),
                                    divCl('options-val',
                                          value,
                                          { 'data-name': name, ...run }),
                                    divCl('options-type', type, run) ]
                         })
    append(w,
           divCl('options-h', 'Options'),
           divCl('options-all', all),
           divCl('options-note'))
    if (cb)
      cb(view)
  }

  Opt.onSet(0, (val, name) => {
                 Win.shared().options.buf?.views.forEach(view => {
                                                           if (view.ele && (view.win == Win.current())) {
                                                             let w, el

                                                             w = view.ele.firstElementChild.firstElementChild
                                                             el = w.querySelector('.options-val[data-name="' + name + '"]')
                                                             if (el)
                                                               el.innerText = clean(val, Opt.type(name))
                                                           }
                                                         })
               })

  if (Win.root())
    Win.shared().options = {}

  mo = Mode.add('Options', { viewInit })

  Cmd.add('options', () => {
                       let p, buf

                       buf = Win.shared().options.buf
                       p = Pane.current()
                       if (buf)
                         p.setBuf(buf, {}, view => viewInit(view))
                       else {
                         buf = Buf.add('Options', 'Options', divW(), p.dir)
                         Win.shared().options.buf = buf
                         buf.icon = 'clipboard'
                         buf.addMode('view')
                         p.setBuf(buf)
                       }
                     })

  Cmd.add('refresh', () => {
                       let p

                       p = Pane.current()
                       viewInit(p.view)
                     },
          mo)

  Cmd.add('toggle option', (u, we) => {
                             let name

                             name = we?.e?.target?.dataset?.name
                             if (name)
                               Opt.toggle(name)
                             else
                               Mess.yell('Missing name')
                           },
          mo)

  Em.on('g', 'refresh', mo)
}
