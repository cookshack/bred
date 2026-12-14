import { divCl, img } from './dom.mjs'

import * as Cmd from './cmd.mjs'
import * as Css from './css.mjs'
import * as Dom from './dom.mjs'
import * as Ed from './ed.mjs'
import * as Em from './Em.mjs'
import * as Icon from './icon.mjs'
import Mk from './mk.mjs'
import * as Mess from './mess.mjs'
import * as Mode from './mode.mjs'
import * as Opt from './opt.mjs'
import * as Pane from './Pane.mjs'
import * as Tron from './tron.mjs'
import * as View from './view.mjs'
import * as Win from './win.mjs'

import * as BufCommon from './buf-common.mjs'
import { make, shared } from './buf.mjs'
export { make, shared } from './buf.mjs'
export { prepDir, top, view } from './buf-common.mjs'

export
function getRing
() {
  return shared().ring
}

export
function savePoss
() {
  forEach(b => {
            if ((b.fileType == 'file') && b.file) {
              let v

              v = b.views.find(v2 => v2.ele)
              if (v) {
                let pos

                pos = v.pos
                Tron.cmd1('profile.set', [ 'poss', b.path, { row: Ed.posRow(pos), col: Ed.posCol(pos) } ], err => {
                                                                                                             if (err)
                                                                                                               Mess.warn('Failed to save pos of ' + b.path + ': ' + err.message)
                                                                                                           })
              }
            }
          })
}

export
function add
(name, modeKey, content, dir, spec) { // { file, lineNum, vars }
  let b, sh

  spec = spec || {}

  b = make({ name,
             modeKey,
             content,
             dir,
             file: spec.file,
             lineNum: spec.lineNum,
             vars: spec.vars })
  sh = shared()
  sh.buffers.push(b)
  shared().ring.unshift(b)
  return b
}

// move buf to top of ring
export
function queue
(buf) {
  let i, sh

  sh = shared()
  i = sh.ring.findIndex(b2 => b2.id == buf.id)
  if (i > -1)
    sh.ring.unshift(sh.ring.splice(i, 1)[0])
}

export
function find
(fn) { // (b)
  return shared().buffers.find(fn)
}

export
function filter
(fn) { // (b)
  return shared().buffers.filter(fn)
}

export
function forEach
(fn) { // (b)
  return shared().buffers.forEach(fn)
}

// One row of the Buffers list.  The two icon columns are the switch prompt's:
// the shell/code marker and the buffer's mode icon, drawn with the same source
// so the two lists agree about a buffer at a glance.
//
// Every cell carries the row's command, not just the name: a click runs the
// `data-run` of an element under the pointer (`js/Em.mjs`'s `weRun`), and the
// cells beside the name are neither under the point nor above it, so a command
// on the name alone left the rest of the row dead -- a row that looked clickable
// and answered only over its name. `open` reads the row's id by walking back to
// the first cell, so a cell needs no id of its own.
export
function row
(b) {
  return [ divCl('buffers-icon',
                 b.vars('Shell')?.ch ? '🌊' : b.mode?.key == 'code' ? '🤖' : '',
                 { 'data-run': 'open buffer' }),
           divCl('buffers-id', b.id, { 'data-run': 'open buffer' }),
           divCl('buffers-mode-icon',
                 img(Icon.modePath(b.mode.key, 1), b.mode.key, 'filter-clr-text'),
                 { 'data-run': 'open buffer' }),
           divCl('buffers-mode', b.mode.name, { 'data-run': 'open buffer' }),
           divCl('buffers-name',
                 b.name,
                 { 'data-id': b.id,
                   'data-run': 'open buffer' }),
           divCl('buffers-path', Ed.makeMlDir(b.path), { 'data-run': 'open buffer' }) ]
}

export
function init
() {
  let mo

  function divW
  () {
    return divCl('buffers-ww', divCl('buffers-w bred-surface', ''))
  }

  // The id cell of the row the point is in.
  //
  // The list is one flat grid: `row` returns a row's six cells as *siblings*
  // and css/buffers.css places them with `grid-template-columns`, so there is
  // no row element to ask. Walking back from the cell under the point for the
  // nearest `.buffers-id` therefore crosses into the row above from any cell
  // before the id -- from a shell or code buffer's marker cell (the wave or the
  // robot, the only first cell that has text) Enter opened the buffer above.
  // Every row begins with `.buffers-icon`, so stop there and take the id that
  // follows it.
  function rowId
  (el) {
    let w, cell

    w = el?.closest?.('.buffers-w')
    if (w == undefined)
      return 0
    // the point can sit on a node inside a cell (an icon's img): climb to the
    // cell, which is the grid's direct child
    cell = el
    while (cell && ((cell.parentNode == w) == 0))
      cell = cell.parentNode
    while (cell && (Css.has(cell, 'buffers-icon') == 0))
      cell = cell.previousElementSibling
    if ((cell == undefined) || (Css.has(cell.nextElementSibling, 'buffers-id') == 0))
      return 0
    return cell.nextElementSibling.innerText.trim()
  }

  function open
  (u, we) {
    let p, rowid

    function go
    (id) {
      let buf

      buf = find(b => b.id == id)
      if (buf)
        p.setBuf(buf)
      else
        Mess.say('Missing buffer: ' + id)
    }

    p = Pane.current()

    if (we?.e && (we.e.button == 0)) {
      // `rowId` first: a click lands on the cell under the pointer, and only
      // the name cell carries the id. The walk back to the row's first cell is
      // the same one the keyboard path below uses.
      go(rowId(we.e.target) || we.e.target.dataset?.id || Mess.toss('Missing buffer id'))
      return
    }

    rowid = rowId(p.view?.point?.over())
    if (rowid)
      go(rowid)
    else
      Mess.say('Move to buffer line')
  }

  function viewInit
  (v, spec, cb) { // (view)
    let all

    all = shared().ring
    if (all.length > 1) {
      let bufs

      bufs = all[0]
      all = all.slice(1)
      all.push(bufs)
    }

    v.ele.firstElementChild.firstElementChild.innerHTML = ''
    Dom.append(v.ele.firstElementChild.firstElementChild,
               all.map(b => row(b)))

    if (cb)
      cb(v)
  }

  BufCommon.init()

  if (Win.root())
    Win.shared().buf = { buffers: Mk.array,
                         ring: Mk.array,
                         id: 1 }

  mo = Mode.add('Buffers', { viewInit })

  Cmd.add('buffers', () => {
                       let p, bBuffers

                       // ERR mode is from root globalThis  eg Buffers in root then in child, child missing mode
                       bBuffers = shared().bBuffers
                       p = Pane.current1()
                       p.focus()
                       if (bBuffers)
                         p.setBuf(bBuffers, {}, v => viewInit(v))
                       else {
                         bBuffers = add('Buffers', 'Buffers', divW(), p.dir)
                         shared().bBuffers = bBuffers
                         bBuffers.icon = 'list'
                         bBuffers.addMode('view')
                         p.setBuf(bBuffers)
                       }
                     })
  Em.on('C-x A-b', 'buffers')

  Cmd.add('open buffer', open, mo)
  Cmd.add('refresh', () => viewInit(View.current()), mo)

  Em.on('g', 'refresh', mo)
  Em.on('Enter', 'open buffer', mo)
}

// like Ed.register, but for div bufs
export
function register
(spec) {
  if (spec.reconf)
    spec.reconfOpts?.forEach(name => {
                               // these will just listen forever, which is ok
                               Opt.onSet(name, () => forEach(buf => spec.reconf(buf, name)))
                               Opt.onSetBuf(name, buf => spec.reconf(buf, name))
                               // reconfigure the opt on all bufs, in case any other extensions use the opt
                               forEach(buf => spec.reconf(buf, name))
                             })
  BufCommon.divExts.push(spec)
}
