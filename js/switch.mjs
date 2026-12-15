import { append, divCl, img } from './dom.mjs'

import * as Buf from './Buf.mjs'
import * as Cmd from './cmd.mjs'
import * as Css from './css.mjs'
import * as Ed from './ed.mjs'
import * as Em from './Em.mjs'
import * as Hist from './hist.mjs'
import * as Icon from './icon.mjs'
import * as Loc from './loc.mjs'
import * as Mess from './mess.mjs'
import * as Mode from './mode.mjs'
import * as Pane from './Pane.mjs'
import * as Recent from './recent.mjs'

let pickFn

// The buffer ring in the order the switcher lists it: the buffer being switched
// away from goes last, so the first entry -- the selected one -- is some other
// buffer and Enter does not land back where the prompt was opened.
//
// Identity, not name: two buffers can share a name (a Makefile in each of two
// directories), and the list is the only place they can be told apart. The
// filter this replaces compared names, so it matched both and dropped the one
// that was not the old buffer, leaving it unreachable for the whole prompt.
export
function ringOrder
(all, old) {
  let out, index

  out = all.slice()
  index = out.findIndex(b => old && (b.id == old.id))
  if (index < 0)
    return out
  out.push(out.splice(index, 1)[0])
  return out
}

export
function pick
(cb) {
  return pickFn(cb)
}

export
function init
() {
  let mo, buf, under, ml, hist, refreshSeq

  function divW
  () {
    return Ed.divW(0, 0, { extraWWCss: 'switch-ww',
                           extraWCss: 'switch-w bred-opener-w',
                           extraCo: [ divCl('switch-under'),
                                      divCl('switch-under-icon', img('img/prompt.svg', '>', 'filter-clr-nb0')) ] })
  }

  function refresh
  (view) {
    let text, needles, vars, all, needle, candidate, regex, seq

    function match
    (name) {
      return regex.test(name)
      //return name.split(/\s+/).some(word => word.toLowerCase().startsWith(needle))
    }

    text = buf.text() || ''
    under.innerHTML = ''
    refreshSeq = (refreshSeq || 0) + 1
    seq = refreshSeq
    vars = view.buf.vars('switch')
    vars.needle = vars.needle || ''
    vars.full = vars.cb ? 0 : 1
    if (ml)
      ml.innerText = vars.title || 'Switch to buffer'
    needles = text
    needle = text.toLowerCase()
    if (needle.length) {
      let split

      // 'ab j' => about.js
      split = needle.split(' ').filter(s => s.length)
      if (split.length) {
        let re

        // \p{L} is any char classified as letter in unicode
        re = Ed.escapeForRe(split[0]) + '\\p{L}*'
        for (let i = 1; i < split.length; i++)
          // so match can have any word chars then must have some other chars then must have the split
          re += '[^\\p{L}]+' + Ed.escapeForRe(split[i]) + '\\p{L}*'
        re += '.*'
        regex = new RegExp(re, 'ui') // unicode, insensitive
      }
    }

    all = ringOrder(Buf.getRing(), vars.oldBuf)

    Recent.get(0, (err, recents) => {
                    let rec, eNeedle

                    // Only the newest refresh draws: a reply from a keystroke
                    // before the latest one would append a second list or
                    // repaint the stale unfiltered rows. `refresh` runs on
                    // every change and Recent.get answers asynchronously.
                    if (seq < refreshSeq)
                      return
                    if (err)
                      Mess.toss(err)

                    rec = []
                    recents.forEach(r => {
                                      if (r.href.startsWith('file://')
            || r.href.startsWith('/')) {
                                        let loc

                                        loc = Loc.make(r.href)
                                        loc.expand()
                                        rec.push({ name: loc.filename,
                                                   path: loc.path })
                                      }
                                    })

                    if (regex) {
                      all = all.filter(b => b.name.length && match(b.name, needle))
                      rec = rec.filter(r => r.name.length && match(r.name, needle))
                    }
                    else {
                      all = all.filter(b => b.name.length)
                      rec = rec.filter(r => r.name.length)
                    }

                    if (needle.length) {
                      all.sort((a, b) => nameCmp(a.name, b.name, needle))
                      rec.sort((a, b) => nameCmp(a.name, b.name, needle))
                    }

                    if (vars.full == 0)
                      rec = []

                    if (all.length && all[0].name.length && needle.length)
                      candidate = all[0]
                    else if (rec.length && rec[0].name.length && needle.length)
                      candidate = rec[0]

                    if (candidate) {
                      let common, name

                      name = candidate.name
                      common = Math.min(needle.length, name.length)
                      if (common >= needle.length) {
                        let at, lname

                        lname = name.toLowerCase()
                        at = lname.indexOf(needle)
                        // A split-word needle (`o t` for `one two`) is not a
                        // literal substring of the name; keep the typed text
                        // rather than slicing from index -1 into the name.
                        if (at >= 0)
                          needles = name.slice(at, at + needle.length)
                        else
                          needles = text
                      }
                      else
                        needles = text
                    }

                    if ((all.length == 0) && (rec.length == 0) && vars.full)
                      ml.innerText = 'Create buffer'

                    eNeedle = divCl('switch-needle' + ((all.length || rec.length) ? '' : ' switch-zero'),
                                    needles)

                    append(under,
                           divCl('switch-list',
                                 [ all.map((b,i) => [ divCl('switch-icon',
                                                            b.vars('Shell')?.ch ? '🌊' : b.mode?.key == 'code' ? '🤖' : '',
                                                            { 'data-run': 'select' }),
                                                      divCl('switch-name onfill' + (i == 0 ? ' selected' : ''),
                                                            [ b.name,
                                                              (i == 0) && eNeedle ],
                                                            { 'data-id': b.id,
                                                              'data-run': 'select' }),
                                                      divCl('switch-mode-icon',
                                                            img(Icon.modePath(b.mode.key, 1), b.mode.key, 'filter-clr-text'),
                                                            { 'data-run': 'select' }),
                                                      divCl('switch-mode', b.mode.key, { 'data-run': 'select' }),
                                                      divCl('switch-path', Ed.makeMlDir(b.path), { 'data-run': 'select' }) ]),
                                   rec.length && [ divCl('switch-icon', ''),
                                                   divCl('switch-sep' + (all.length ? '' : 'top'),
                                                         'Recent'),
                                                   divCl('switch-mode-icon', ''),
                                                   divCl('switch-mode'),
                                                   divCl('switch-path') ],
                                   // Every cell carries the row's command *and*
                                   // the path it reads: `open link` climbs to
                                   // the nearest `data-path`, so a command on a
                                   // cell without one says "Target missing path".
                                   // `js/Buf.mjs`'s `row` gives every cell the
                                   // command and `open` walks back to the row's
                                   // id for the same reason.
                                   rec.map((r,i) => [ divCl('switch-icon', '',
                                                            { 'data-run': 'open link',
                                                              'data-path': r.path }),
                                                      divCl('switch-name onfill' + (((i == 0) && (all.length == 0)) ? ' selected' : ''),
                                                            [ r.name,
                                                              // need it here for absolute positioning
                                                              (i == 0) && (all.length == 0) && eNeedle ],
                                                            { 'data-run': 'open link',
                                                              'data-path': r.path }),
                                                      divCl('switch-mode-icon', '',
                                                            { 'data-run': 'open link',
                                                              'data-path': r.path }),
                                                      divCl('switch-mode', '',
                                                            { 'data-run': 'open link',
                                                              'data-path': r.path }),
                                                      divCl('switch-path',
                                                            Ed.makeMlDir(r.path),
                                                            { 'data-run': 'open link',
                                                              'data-path': r.path }) ]) ]))
                  })
  }

  function nameCmp
  (a, b, needle) {
    let an, bn, ap, bp, al, bl

    an = a.toLowerCase()
    bn = b.toLowerCase()
    ap = an.startsWith(needle) ? 0 : 1
    bp = bn.startsWith(needle) ? 0 : 1
    if (ap < bp)
      return -1
    if (ap > bp)
      return 1
    al = an.length
    bl = bn.length
    if (al < bl)
      return -1
    if (al > bl)
      return 1
    return 0
  }

  function first
  () {
    let p, b

    p = Pane.current()
    b = p.view.ele.querySelector('.switch-name.selected')
    return b || p.view.ele.querySelector('.switch-name')
  }

  // The name cell of the row under the pointer, or 0 when the pointer is not in
  // a row.
  //
  // The list is one flat grid: `refresh` appends each row's five cells as
  // *siblings*, so there is no row element, and the row's `data-id`/`data-path`
  // are on its name cell. A click lands on the deepest node under the pointer
  // (`js/Em.mjs`'s `weRun` runs the clicked `data-run` ancestor's command but
  // hands the event on unchanged), so climb to the grid's direct child first,
  // then back to the row's first cell and take the name that follows it. Every
  // row begins with `.switch-icon`, and the walk stops there: from a cell before
  // the name it would otherwise cross into the row above. `js/Buf.mjs`'s
  // `rowId` is the same walk for the Buffers list, which has the same shape.
  function rowName
  (el) {
    let w, cell

    w = el?.closest?.('.switch-list')
    if (w == undefined)
      return 0
    cell = el
    while (cell && ((cell.parentNode == w) == 0))
      cell = cell.parentNode
    while (cell && (Css.has(cell, 'switch-icon') == 0))
      cell = cell.previousElementSibling
    cell = cell?.nextElementSibling
    if ((cell == undefined) || (Css.has(cell, 'switch-name') == 0))
      return 0
    return cell
  }

  function openId
  (p, id, text) {
    let b

    b = Buf.find(b1 => b1.id == id)
    if (b) {
      let cb

      if (text.length)
        hist.add(text)
      cb = p.buf.vars('switch').cb
      if (cb)
        cb(b)
      else
        p.setBuf(b)
    }
    else
      Mess.say('Missing buffer ' + id)
    return
  }

  function select
  (u, we) {
    let p, text, el

    p = Pane.current()
    text = p.buf.text()
    el = rowName(we?.e?.target) || we?.e?.target
    if (el?.dataset.id)
      openId(p, el.dataset.id, text)
    else if (el?.dataset.path)
      Pane.open(el.dataset.path)
  }

  function switchToSelected
  () {
    let p, text, f

    p = Pane.current1()
    p.focus()
    text = p.buf.text()
    f = first()
    if (f) {
      if (f.dataset.id)
        openId(p, f.dataset.id, text)
      else if (f.dataset.path)
        Pane.open(f.dataset.path)
      return
    }

    if (p.buf.vars('switch').cb)
      return

    // create
    if (text.length) {
      hist.add(text)
      Ed.make(p, { name: text, dir: p.dir })
    }
  }

  function nextSel
  () {
    let p, name

    p = Pane.current()
    name = p.view.ele.querySelector('.switch-name.selected')
    if (name) {
      let next

      next = name.nextElementSibling
      while (next && Css.has(next, 'switch-name') == 0)
        next = next.nextElementSibling
      if (next) {
        Css.remove(name, 'selected')
        Css.add(next, 'selected')
      }
    }
  }

  function prevSel
  () {
    let p, name

    p = Pane.current()
    name = p.view.ele.querySelector('.switch-name.selected')
    if (name) {
      let next

      next = name.previousElementSibling
      while (next && Css.has(next, 'switch-name') == 0)
        next = next.previousElementSibling
      if (next == null) {
        let all

        all = p.view.ele.querySelectorAll('.switch-name')
        next = all[all.length - 1]
      }
      if (next) {
        Css.remove(name, 'selected')
        Css.add(next, 'selected')
      }
    }
  }

  function sw
  (cb) {
    let p, w, dir, needOn, old

    p = Pane.current1()
    p.focus()

    old = p.buf
    w = divW()
    ml = w.querySelector('.edMl')
    if (ml)
      ml.innerText = 'Switch to buffer'

    if (buf)
      buf.clear()
    else {
      buf = Buf.make({ name: 'Switch',
                       modeKey: 'switch',
                       content: w,
                       dir: p.dir })
      buf.icon = 'prompt'
      needOn = 1
      buf.vars('ed').fillParent = 0
      buf.opts.set('core.autocomplete.enabled', 0)
      buf.opts.set('core.brackets.close.enabled', 0)
      buf.opts.set('core.folding.enabled', 0)
      buf.opts.set('core.line.numbers.show', 0)
      buf.opts.set('core.lint.enabled', 0)
      buf.opts.set('minimap.enabled', 0)
      buf.file = 0
      //buf.dir = 0
    }
    // Every opening starts at the newest entry and captures what is typed as
    // `current`, the way js/prompt.mjs resets the history it is handed. The
    // buffer outlives an opening, so a reset only in the `else` above left the
    // walk position (and the previous `current`) in place: after two A-p the
    // next opening's first A-p said 'Start of history' and showed nothing.
    hist.reset()
    buf.vars('switch').oldBuf = old
    buf.vars('switch').cb = cb || 0
    buf.vars('switch').title = cb ? 'Compare ' + old.name + ' with' : ''

    dir = p.dir
    p.setBuf(buf, {}, () => {
                        // view has been created
                        buf.dir = dir

                        ml = p.view.ele.querySelector('.edMl')
                        under = p.view.ele.querySelector('.switch-under')
                        if (under) {
                          refresh(p.view)
                          if (needOn)
                            buf.on('change', () => {
                                               refresh(p.view)
                                             })
                        }
                        else
                          Mess.toss('under missing')
                      })
  }

  hist = Hist.ensure('switch')
  pickFn = cb => sw(cb)

  mo = Mode.add('Switch', { hidePoint: 1,
                            viewInit: Ed.viewInit,
                            initFns: Ed.initModeFns,
                            parentsForEm: 'ed' })

  Cmd.add('next', () => hist.next(buf), mo)
  Cmd.add('previous', () => hist.prev(buf), mo)
  Cmd.add('next selection', () => nextSel(), mo)
  Cmd.add('previous selection', () => prevSel(), mo)
  Cmd.add('select', select, mo)
  Cmd.add('switch to selected buffer', () => switchToSelected(), mo)

  Em.on('Enter', 'switch to selected buffer', mo)

  Em.on('A-n', 'Next', mo)
  Em.on('A-p', 'Previous', mo)

  Em.on('ArrowDown', 'Next Selection', mo)
  Em.on('ArrowUp', 'Previous Selection', mo)
  Em.on('C-g', 'Close Buffer', mo)
  Em.on('Escape', 'Close Buffer', mo)
  Em.on('C-n', 'Next Selection', mo)
  Em.on('C-p', 'Previous Selection', mo)
  Em.on('C-s', 'Idle', mo)
  Em.on('C-r', 'Idle', mo)

  Cmd.add('switch to buffer', () => sw())

  Em.on('C-x b', 'switch to buffer')
}
