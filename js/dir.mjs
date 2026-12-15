import { button, div, divCl, span, img } from './dom.mjs'

import * as Buf from './Buf.mjs'
import * as Cmd from './cmd.mjs'
import * as Css from './css.mjs'
import * as DirCommon from './dir-common.mjs'
import * as Em from './Em.mjs'
import * as Hist from './hist.mjs'
import * as Icon from './icon.mjs'
import * as Loc from './loc.mjs'
import * as Mess from './mess.mjs'
import * as Mode from './mode.mjs'
import * as Opt from './opt.mjs'
import * as Pane from './Pane.mjs'
import * as Recent from './recent.mjs'
import * as Scroll from './scroll.mjs'
import * as Tron from './tron.mjs'
import * as U from './common-util.mjs'
import * as View from './view.mjs'
import * as DirMarked from './dir-marked.mjs'
import * as DirOps from './dir-ops.mjs'

let watching, hist

export
function nav
(path, run) {
  let hco, dir, first

  run = run || 'open link'
  dir = ''
  first = 1
  hco = [ divCl('dir-h-dir',
                '/',
                { 'data-path': '/',
                  'data-run': 'open link' }) ]
  path.split('/').forEach(file => {
                            if (file.length) {
                              dir = dir + '/' + file
                              hco.push([ first ? [] : divCl('dir-h-sep', '/'),
                                         divCl('dir-h-dir',
                                               file,
                                               { 'data-path': dir,
                                                 'data-run': run }) ])
                              first = 0
                            }
                          })
  return hco
}

function divW
(path) {
  let hco

  hco = []

  hco.push([ divCl('edMl-type',
                   img(Icon.modePath('dir'), 'Dir', 'filter-clr-text')) ])

  hco.push(nav(path))

  hco.push(button(img('img/tick.svg', 'clear', 'filter-clr-text'),
                  'dir-h-clear hidden',
                  { 'data-run': 'clear marks' }))

  return divCl('dir-ww',
               [ divCl('dir-h', hco),
                 divCl('dir-w bred-surface') ],
               { 'data-path': path })
}

/*
(defun print-mode (mode &optional stream)
  (macrolet ((frob (bit name &optional sbit sname negate)
               `(if ,(if negate
                         `(not (logbitp ,bit mode))
                         `(logbitp ,bit mode))
                    ,(if sbit
                         `(if (logbitp ,sbit mode)
                              (write-char ,sname stream)
                              (write-char ,name stream))
                         `(write-char ,name stream))
                    (write-char #\- stream))))
    (frob 15 #\d () () t)
    (frob 8 #\r)
    (frob 7 #\w)
    (frob 6 #\x 11 #\s)
    (frob 5 #\r)
    (frob 4 #\w)
    (frob 3 #\x 10 #\s)
    (frob 2 #\r)
    (frob 1 #\w)
    (frob 0 #\x)))
*/

function printMode
(stat) {
  let mode

  // One permission column. `sbit` names the special bit that shares this
  // column -- setuid in the owner execute column, setgid in the group one,
  // sticky in the other -- and `lower`/`upper` are the letter `ls` prints
  // there: lowercase when the execute bit is also set, capital when it is
  // clear. The letter stands where an execute bit would, so filling the
  // column with it must not claim an execute bit that is not set, which is
  // what a bare `s` did.
  function col
  (bit, name, sbit, lower, upper) {
    let exec, special

    exec = (mode & (1 << bit)) ? 1 : 0
    special = 0
    if (((sbit == undefined) == 0) && (mode & (1 << sbit)))
      special = 1
    if (special)
      return exec ? lower : upper
    if (exec)
      return name
    return '-'
  }

  // A directory is `d`, a symlink `l`; every other type shows as `-` in `ls`,
  // because the mode column's first character is the type, and only d, l, p,
  // s, b and c take a letter. `f` is `modeType`'s name for a regular file and
  // is not one: the mode view draws what `ls -l` would.
  function fileType
  () {
    let type

    type = stat.link ? 'l' : U.modeType(mode)
    if (type == 'f')
      return '-'
    return type
  }

  mode = stat.mode
  if (mode)
    return fileType()
      + col(8, 'r')
      + col(7, 'w')
      + col(6, 'x', 11, 's', 'S')
      + col(5, 'r')
      + col(4, 'w')
      + col(3, 'x', 10, 's', 'S')
      + col(2, 'r')
      + col(1, 'w')
      + col(0, 'x', 9, 't', 'T')
  return '?????????'
}

function formatDate
(date) {
  let p, parts

  // The column is a fixed `Mon DD, HHhMM` layout, so the hour must be the
  // 24-hour hour whatever clock the host locale defaults to. `hour: 'numeric'`
  // alone took the locale's clock and dropped the dayPeriod: on an h12 host
  // 15:45 and 03:45 both read ' 3h45', and midnight read '12h05' like noon.
  // `hourCycle: 'h23'` pins the clock, as js/common-util.mjs's formatTime does.
  p = Intl.DateTimeFormat('UTC', { month: 'short',
                                   day: '2-digit',
                                   hour: '2-digit',
                                   hourCycle: 'h23',
                                   minute: '2-digit' })
    .formatToParts(date)
  parts = {}
  p.forEach(e => parts[e.type] = e.value)

  return parts.month.slice(0, 3) + ' ' + parts.day + ', '
    + String(parts.hour).padStart(2, ' ') + 'h' + parts.minute
}

function put
(v, el, skipScroll) {
  if (el) {
    v.point.put(el, skipScroll)
    v.buf.vars('dir').current = el
  }
}

// Escape a value for the quoted string of a CSS attribute selector. A filename
// may hold a double quote, a backslash or a control character, and interpolating
// it raw into `[data-path="..."]` makes a selector that is invalid or names
// another value, so querySelector throws instead of answering.
function cssAttr
(value) {
  return String(value)
    .replace(/[\\"\x00-\x1f\x7f]/g, ch => '\\' + ch.charCodeAt(0).toString(16) + ' ')
}

function nameAt
(root, path) {
  if ((root == null) || (path == null))
    return 0
  return root.querySelector('.dir-name[data-path="' + cssAttr(path) + '"]')
}

export
function selectFile
(v, name, skipScroll) {
  let root

  root = v.eleOrReserved || v.ele
  if (name && root) {
    let els

    els = root.querySelectorAll('.dir-name')
    for (let i = 0; i < els.length; i++)
      if (els[i].dataset.name == name) {
        put(v, els[i], skipScroll)
        return 1
      }
  }
  return 0
}

function putByIndex
(v, idx, skipScroll) {
  let lines, scroll, el, path, surf

  lines = v.buf.vars('dir').lines
  if ((idx < 0) || (idx >= lines.length))
    return
  scroll = v.vars('dir').scroll
  path = lines[idx].at(-1).firstElementChild.dataset.path
  el = nameAt(v.ele, path)
  surf = v.ele.querySelector('.dir-w')
  if (el && (visible(el, surf))) {
    put(v, el, skipScroll)
    return
  }
  el = scroll.toIndex(idx)
  el = nameAt(v.ele, path)
  put(v, el, skipScroll)
}

function topLine
(v, skipScroll) {
  let all

  all = v.ele.querySelectorAll('.dir-name')
  if (all && all.length) {
    let surf

    surf = all[0].closest('.dir-w')
    for (let i = 0; i < all.length; i++)
      if (visible(all[i], surf)) {
        put(v, all[i], skipScroll)
        return
      }
  }
}

export
function lastVisibleLine
(v, skipScroll) {
  let all

  all = v.ele.querySelectorAll('.dir-name')
  if (all && all.length) {
    let surf, last

    surf = all[0].closest('.dir-w')
    for (let i = 0; i < all.length; i++)
      if (visible(all[i], surf))
        last = all[i]
    if (last)
      put(v, last, skipScroll)
  }
}

function visible
(el, surf) {
  if (el) {
    surf = surf || el.closest('.dir-w')
    if (surf) {
      let rsurf, rel, slop

      rsurf = surf.getBoundingClientRect()
      rel = el.getBoundingClientRect()
      // clientHeight/scrollHeight are rounded to integers while the box can
      // have a fractional height, so at max scroll the last row can sit just
      // outside the box.
      slop = 1
      return (rel.bottom <= (rsurf.bottom + slop))
        && (rel.top >= (rsurf.top - slop))
    }
  }
}

function nextLine
(u) {
  let bw, h, v, lines, idx, over

  u = u || 1
  bw = u < 0
  u = Math.abs(u)
  v = View.current()
  h = v.ele.querySelector('.dir-h')
  lines = v.buf.vars('dir').lines

  if (v.point.over(h)) {
    putByIndex(v, 0)
    return
  }

  over = v.point.over()
  idx = lines.findIndex(line => {
                          let nameEl

                          nameEl = line.at(-1).firstElementChild
                          return nameEl.dataset.path == over.dataset.path
                        })

  if (idx == -1) {
    if (bw)
      topLine(v)
    else
      lastVisibleLine(v)
    return
  }

  idx = Math.max(0, Math.min(idx + (bw ? -u : u), lines.length - 1))
  putByIndex(v, idx)
}

function nearestLine
(v, skipScroll) {
  let h, el

  h = v.ele.querySelector('.dir-h')
  if (v.point.over(h)) {
    topLine(v, skipScroll)
    return
  }
  el = v.point.over()
  if (el
      // only search when inside the dir-w
      && el.closest('.dir-w')) {
    el = el.parentNode
    do {
      if (Css.has(el.firstElementChild, 'dir-name')) {
        put(v, el.firstElementChild, skipScroll)
        if (skipScroll)
          return
        if (visible (el))
          return
        nextLine()
        return
      }
      el = el.nextElementSibling
    }
    while (el)
  }
  topLine(v, skipScroll)
  return
}

// Called when the user scrolls the dir listing, so re-render for the new
// position but keep the scroll where the user put it (skipScroll=1): the
// cursor follows the line under the point instead of recentering it.
export
function redraw
(view) {
  let lines, path, scroll

  lines = view.buf.vars('dir').lines
  path = view.buf.vars('dir').current?.dataset?.path
  scroll = view.vars('dir').scroll
  scroll.updateItemCount(lines.length)
  scroll.render()
  // render replaces the DOM, so the remembered element is detached. Look the
  // line up again by path so the cursor stays on it while it is still visible.
  if (path) {
    let el

    el = nameAt(view.ele, path)
    if (el && visible(el)) {
      put(view, el, 1)
      return
    }
  }
  nearestLine(view, 1)
}

function fill
(buf, bak, hid, sort, current, marked, keepScroll) {
  let path, seq

  function makeF
  (f) {
    let name, file, on, type, linkTarget, entryPath, run

    function join
    (dir, rest) {
      if (dir.endsWith('/'))
        return dir + rest
      return dir + '/' + rest
    }

    function size
    () {
      let sz

      sz = []
      if (f.stat.size < 1000)
        sz.push(span(String(f.stat.size)))
      else {
        if (f.stat.size < 1000000)
          sz.push(span(String(Math.floor((f.stat.size % 1000000) / 1000)),
                       'dir-size-thou'))

        else {
          sz.push(span(String(Math.floor(f.stat.size / 1000000))))
          sz.push(span(String(Math.floor((f.stat.size % 1000000) / 1000)).padStart(3, '0'),
                       'dir-size-thou'))
        }
        sz.push(span(String(f.stat.size % 1000).padStart(3, '0')))
      }
      return sz
    }

    ////

    type = f.stat ? U.modeType(f.stat.mode) : 'f'
    if (f.stat?.link)
      type = 'l'
    file = (type == 'd') ? 0 : 1

    f.name = f.name || '???'

    entryPath = join(path, f.name) + (type == 'd' ? '/' : '')

    // The name is `text-overflow: ellipsis`, so a long one is clipped and the
    // hover has to be where the whole of it can be read. `data-hover` is that
    // hover; `title` drew the browser's own bubble instead, which does not take
    // the theme and is not how the rest of the app says "here is the text"
    // (`AGENTS.md`, "Hover text").
    name = div(f.name + (file ? '' : '/'),
               'dir-name',
               { 'data-type': type,
                 'data-name': f.name,
                 'data-path': entryPath,
                 'data-run': 'open link',
                 'data-hover': f.name + (file ? '' : '/') })

    if (f.stat?.link) {
      let cls

      cls = f.stat.linkBroken ? ' dir-link-broken' : ''
      linkTarget = [ span('→', 'dir-link-arrow' + cls),
                     span(U.shortHome(f.stat.target || '?'),
                          'dir-link-dest',
                          { 'data-hover': f.stat.linkDest || f.stat.target || '' }) ]
    }

    on = marked.has(f.name) ? ' on' : ''

    // A row is a flat grid of sibling cells with no element around it, so the
    // cells beside the tick and the mode are the row too: each carries the
    // row's command and the entry's own path, or a click on the owner, the
    // group, the size or the date lands on a cell with no `data-run` and runs
    // nothing at all -- the shape ch388, ch393 and ch394 had in the switch,
    // buffers and Code Sessions lists. The path has to be on the cell because
    // `open link` reads `closest('[data-path]')`, and the nearest one above a
    // cell is the listing's own `.dir-ww`, so without it the click would
    // reopen the directory being listed instead of the entry under the point.
    run = { 'data-run': 'open link',
            'data-path': entryPath }

    return [ divCl('dir-mark' + on,
                   img('img/tick.svg', '*', 'filter-clr-text'),
                   { 'data-run': 'mark',
                     'data-nameonmark': f.name }),
             divCl('dir-mode' + on, printMode(f.stat),
                   { 'data-run': 'chmod',
                     'data-name': f.name,
                     'data-path': entryPath }),
             divCl('dir-user' + on, f.user || f.stat?.uid, run),
             divCl('dir-group' + on, f.group || f.stat?.gid, run),
             divCl('dir-size' + on, f.stat ? size() : '?', run),
             divCl('dir-date' + on, f.stat ? formatDate(new Date(f.stat.mtimeMs)) : '?', run),
             divCl('dir-name-w' + on, [ name, linkTarget ], run) ]
  }

  function appendLines
  (view, surf) {
    surf = surf || view.eleOrReserved.querySelector('.dir-w')
    if (surf) {
      let scroll

      if (view.vars('dir').scroll)
        view.vars('dir').scroll.destroy()

      scroll = Scroll.make(surf, { itemCount: view.buf.vars('dir').lines.length })
      scroll.renderItem = (el, i) => {
                            let cells, marks, on

                            cells = view.buf.vars('dir').lines[i]
                            marks = view.buf.vars('dir').marked
                            // A drawn row is a clone of the cells stored at fill
                            // time, so a mark applied to the drawn row (mark, or
                            // a click on its tick) or cleared from it (clear
                            // marks) would vanish or come back the next time a
                            // scroll renders that line. The marked set is the
                            // truth, so every render follows it.
                            on = marks?.has(cells[ 0 ].dataset.nameonmark) ? 1 : 0
                            el.style.display = 'grid'
                            el.style.gridTemplateColumns = 'repeat(7, auto)'
                            cells.forEach(cell => el.append(cell.cloneNode(true)))
                            if (on)
                              [ ...el.children ].forEach(cell => Css.add(cell, 'on'))
                            else
                              [ ...el.children ].forEach(cell => Css.remove(cell, 'on'))
                          }
      view.vars('dir').scroll = scroll
      scroll.onScroll = () => redraw(view)
      // A wheel or trackpad that reaches an end moves the point to the first or
      // last line, the same as a scroll up/down that cannot move the listing.
      scroll.onEnd = upward => putAtEnd(view, upward)
      scroll.render()
    }
  }

  ////

  marked = marked || DirMarked.make(buf)

  path = Loc.make(buf.dir)
  path.ensureSlash()

  sort = sort || Opt.get('dir.sort')
  if (sort == 'time')
    sort = 'time-desc'
  else if (sort == 'name')
    sort = 'name-asc'
  else if (sort == 'size')
    sort = 'size-asc'

  path = path.expand()
  seq = (buf.vars('dir').fillSeq || 0) + 1
  buf.vars('dir').fillSeq = seq
  Tron.cmd('dir.get', path, (err, data) => {
                              let co, lines, vars, fileCount, dirCount, stale

                              // a newer fill was started while this one was in
                              // flight, so this data is stale
                              stale = (seq == buf.vars('dir').fillSeq) ? 0 : 1
                              if (stale)
                                return

                              if (err) {
                                buf.vars('dir').refreshing = 0
                                Mess.yell('Dir.fill: ' + err.message)
                                return
                              }

                              // TODO could have modified buffer eg refresh before arrives?

                              co = data.data
                              if (hid) {
                                // show hidden
                              }
                              else
                                co = co.filter(f => f.hidden ? 0 : 1)

                              if (bak) {
                                // show backups
                              }
                              else
                                co = co.filter(f => f.bak ? 0 : 1)

                              fileCount = dirCount = 0
                              co.forEach(f => {
                                           if (f.stat && (U.modeType(f.stat.mode) == 'd'))
                                             dirCount++
                                           else
                                             fileCount++
                                         })
                              buf.vars('dir').fileCount = fileCount
                              buf.vars('dir').dirCount = dirCount

                              if (sort == 'size-asc')
                                co = co.sort((f1,f2) => f1.stat?.size - f2.stat?.size)
                              else if (sort == 'size-desc')
                                co = co.sort((f1,f2) => f2.stat?.size - f1.stat?.size)
                              else if (sort == 'time-asc')
                                co = co.sort((f1,f2) => f1.stat?.mtimeMs - f2.stat?.mtimeMs)
                              else if (sort == 'time-desc')
                                co = co.sort((f1,f2) => f2.stat?.mtimeMs - f1.stat?.mtimeMs)
                              else if (sort == 'name-asc')
                                co = co.sort((f1,f2) => String(f1.name).localeCompare(String(f2.name)))
                              else if (sort == 'name-desc')
                                co = co.sort((f1,f2) => String(f2.name).localeCompare(String(f1.name)))

                              lines = co.map(makeF)
                              buf.vars('dir').lines = lines
                              buf.vars('dir').marked = marked
                              bak = bak ? 1 : 0
                              buf.opts.set('dir.show.backups', bak)
                              hid = hid ? 1 : 0
                              buf.opts.set('dir.show.hidden', hid)
                              buf.opts.set('dir.sort', sort)

                              vars = buf.vars('dir')

                              buf.views.forEach(v => {
                                                  if (v.eleOrReserved) {
                                                    let surf, connected

                                                    surf = v.eleOrReserved.querySelector('.dir-w')
                                                    connected = surf ? surf.isConnected : 0
                                                    if (surf) {
                                                      surf.innerHTML = ''
                                                      if (lines.length == 0)
                                                        surf.append(divCl('dir-empty', 'Empty directory'))
                                                      surf.append(divCl('bred-gap', [], { style: 'height: calc(0 * var(--line-height));' }))
                                                      surf.append(divCl('bred-gap', [], { style: 'height: calc(' + lines.length + ' * var(--line-height));' }))
                                                    }

                                                    appendLines(v, surf)

                                                    if (surf && connected) {
                                                      if (current)
                                                        selectFile(v, current, keepScroll)
                                                      else {
                                                        let first

                                                        first = v.eleOrReserved.querySelector('.dir-name')
                                                        if (first)
                                                          put(v, first, keepScroll)
                                                      }
                                                      buf.vars('dir').initialFile = 0
                                                    }
                                                  }
                                                })

                              vars.refreshing = 0
                              if (vars.pendingRefresh) {
                                let pending

                                pending = vars.pendingRefresh
                                vars.pendingRefresh = 0
                                refresh(pending.p, pending.bak, pending.hid, pending.sort, pending.marked, pending.file, pending.keepScroll)
                              }
                            })
}

// A burst of fs events (eg a log file being appended) would otherwise refetch
// and rebuild the listing on every event, which makes the dir flash. Coalesce
// the events and refresh at most once per window.
function watchEvent
(path, w, data) {
  let added

  added = 0
  Pane.forEach(pane => {
                 if (pane.buf
        && (pane.buf.mode?.key == 'dir')
        && (pane.buf.path == path)) {
                   if (data.bak
                        && (pane.buf.opt('dir.show.backups') == 0))
                     return
                   if (data.hidden
                        && (pane.buf.opt('dir.show.hidden') == 0))
                     return
                   w.dirty.add(pane)
                   added = 1
                 }
               })
  if (added)
    w.throttle()
}

// The file to keep the point on is looked up when the refresh runs, since the
// point may have moved while the events were coalescing.
function watchRefresh
(path, w) {
  let panes

  panes = [ ...w.dirty ]
  w.dirty.clear()
  panes.forEach(pane => {
                  if ((pane.buf?.mode?.key == 'dir')
                        && (pane.buf.path == path))
                    refreshKeep(pane, { keepScroll: 1 })
                })
}

export
function watch
(path) {
  let w

  if (watching.has(path))
    return
  // Record the watch before asking main for it. `Tron.cmd1` answers on a
  // timeout, so the reply always lands after this call returns, and a main
  // process answering over IPC is the same window. Recording only in the reply
  // lost both guards in it: a buffer closed before the answer found no record,
  // so its listener was installed after the buffer was gone and main's
  // `Fs.watch` lived until the window closed (the leak ch87 removes, one tick
  // earlier); and a second open saw no watch and asked for another, so main
  // made a second `Fs.watch` for a directory it already watched and
  // `stopWatching` closed only the second channel. `w.ch` is 0 until the answer
  // names the channel, which is what `stopWatching` checks before it asks main
  // to close one.
  w = { ch: 0,
        dirty: new Set(),
        off: 0,
        stopping: 0,
        throttle: U.throttle(() => watchRefresh(path, w), 300) }
  watching.set(path, w)
  Tron.cmd1('dir.watch', [ path ], (err, ch) => {
                                     if (err) {
                                       Mess.log('watch failed on ' + path)
                                       // A later open has to try again, but only
                                       // if this is still the record it made: a
                                       // stop that raced the failure has already
                                       // deleted it.
                                       if (watching.get(path) == w)
                                         watching.delete(path)
                                       return
                                     }
                                     w.ch = ch
                                     // Closed while the answer was in flight:
                                     // do not listen on the channel, and close
                                     // it now that its name is known.
                                     if (w.stopping) {
                                       Tron.cmd('dir.unwatch', [ w.ch ])
                                       return
                                     }
                                     w.off = Tron.on(ch, (err2, data) => {
                                                           // NB Beware of doing anything in here that modifies any dir
                                                           //    being watched, eg logging in dir.get when --logfile,
                                                           //    because that causes recursive behaviour.
                                                           if (err2)
                                                             return
                                                           watchEvent(path, w, data)
                                                         })
                                   })
}

export
function stopWatching
(path) {
  let w

  w = watching.get(path)
  if (w) {
    w.stopping = 1
    w.throttle.cancel()
    if (w.off)
      w.off()
    // `w.off` only removes the renderer's listener, so main is still watching
    // the directory and still sending to a channel nothing reads. Name the
    // channel so it can close the `Fs.watch`; see Dir.onUnwatch. A stop before
    // main answered has no channel yet, and the reply closes it instead.
    if (w.ch)
      Tron.cmd('dir.unwatch', [ w.ch ])
  }
  watching.delete(path)
}

export
function add
(p, dir, initialFile) {
  let b, exist, sort

  dir = Loc.make(dir)
  dir.expand()
  dir.normalize()
  dir.ensureSlash()

  if (p.buf.mode?.key == 'dir')
    sort = p.buf.opt('dir.sort')

  Recent.add(dir.path, 'inode/directory')

  exist = Buf.find(buf => (buf.mode?.key == 'dir') && (buf.dir == dir.path))
  if (exist) {
    exist.vars('dir').sort = sort
    exist.vars('dir').initialFile = initialFile
    exist.vars('dir').hist = hist
    p.setBuf(exist, {}, v => {
                          if (selectFile(v, initialFile))
                            exist.vars('dir').initialFile = 0
                        })
    return
  }

  if (dir.path.length > 1)
    dir.removeSlash()

  b = Buf.add(dir.filename, 'Dir', divW(dir.path), dir.dirname, { file: dir.filename })
  b.icon = Icon.mode('dir').name
  b.fileType = 'dir'
  b.addMode('view')
  b.vars('dir').sort = sort
  b.vars('dir').initialFile = initialFile
  b.vars('dir').hist = hist
  p.setBuf(b)
  b.onRemove(() => stopWatching(b.path))
  watch(b.path)
}

// The parent of the dir a pane is showing, or 0 at the filesystem root, which
// has none.
//
// The strip is for `/tmp/`, which `Loc.dirname` would otherwise read as `/` --
// the root, where up does nothing -- because it answers the dir itself for a
// path that ends in '/'. It must not run on the root, which has the one slash
// that makes it a path at all: removing it leaves '', and both `dirname` and
// `filename` of '' are '' too, so `add` was handed no dir and `prepDir` tossed
// 'dir required' at the user (ch287). `add` guards the same shape for its own
// path with `if (dir.path.length > 1)`, and this is the same rule one caller up.
function parentOf
(dirPath) {
  let dir

  dir = Loc.make(dirPath)
  if (dir.path.length > 1)
    dir.removeSlash()
  if (dir.path.length <= 1)
    return 0
  return { dir: dir.dirname, file: dir.filename }
}

function up
() {
  let p

  p = Pane.current()
  if (p.dir) {
    let parent

    parent = parentOf(p.dir)
    if (parent)
      add(p, parent.dir, parent.file)
  }
  else
    Mess.yell('Missing dir')
}

function refresh
(p, bak, hid, sort, marked, file, keepScroll) {
  let vars

  vars = p.buf.vars('dir')

  if (vars.refreshing) {
    // only the newest request matters
    vars.pendingRefresh = { p, bak, hid, sort, marked, file, keepScroll }
    return
  }

  vars.refreshing = 1

  if (p.dir && p.buf.file) {
    // the listing is replaced after file.get returns, so look the point up
    // while the old rows are still in the DOM
    file = p.buf.vars('dir').initialFile || file || currentFile(p)
    fill(p.buf, bak, hid, sort, file, marked, keepScroll)
  }
  else
    Mess.yell('Missing dir/file')
}

export
function refreshKeep
(p, spec) { // { bak, hid, sort, file, keepScroll }
  let marked

  spec = spec || {}
  spec.bak = spec.bak ?? p.buf.opt('dir.show.backups')
  spec.hid = spec.hid ?? p.buf.opt('dir.show.hidden')
  spec.sort = spec.sort ?? p.buf.opt('dir.sort')

  marked = DirCommon.getMarked(p.buf)
  refresh(p, spec.bak, spec.hid, spec.sort, marked, spec.file, spec.keepScroll)
}

function sortBy
(field) {
  let p, sort

  p = Pane.current()
  sort = p.buf.opt('dir.sort')
  if (sort) {
    let ss

    ss = sort.split('-')
    if (field == ss[0])
      field = field + (ss[1] == 'asc' ? '-desc' : '-asc')
  }
  refreshKeep(p,
              { bak: p.buf.opt('dir.show.backups'),
                hid: p.buf.opt('dir.show.hidden'),
                sort: field })
}

function showBak
() {
  let p

  p = Pane.current()
  refreshKeep(p,
              { bak: p.buf.opt('dir.show.backups') ? 0 : 1,
                hid: p.buf.opt('dir.show.hidden'),
                sort: p.buf.opt('dir.sort') })
}

function showHid
() {
  let p

  p = Pane.current()
  refreshKeep(p,
              { bak: p.buf.opt('dir.show.backups'),
                hid: p.buf.opt('dir.show.hidden') ? 0 : 1,
                sort: p.buf.opt('dir.sort') })
}

function currentFile
(p) {
  return DirCommon.current(p)?.dataset.name
}

export
function scrollEnd
(p, top) {
  let el

  el = p.view.ele.querySelector('.bred-surface')
  if (el) {
    let scroll

    el.scroll(0, (top ? 0 : el.scrollHeight))
    // The rows on screen are drawn by the scroll-driven redraw, which runs a
    // frame later. Draw them here from the new scroll position instead of
    // waiting a tick and hoping: the tick can land before that frame, and then
    // no row is visible, nothing is put, and the point silently stays on a row
    // that is no longer shown.
    scroll = p.view.vars('dir').scroll
    if (scroll)
      scroll.render()
    if (top)
      topLine(p.view)
    else
      lastVisibleLine(p.view)
  }
}

// The listing cannot move any further this way, so the gesture continues on the
// point instead of doing nothing: a wheel past the top walks up a row at a time
// and reaches the first line, so the point moves under the wheel rather than
// jumping to the end of the listing.
export
function putAtEnd
(v, upward) {
  let scroll

  scroll = v.vars('dir').scroll
  // Only draw when a scroll has left the rows behind. Rebuilding the page on
  // every gesture redraws the whole listing under the wheel, which looks like
  // the top page being shown over and over.
  if (scroll && scroll.drawn == 0)
    scroll.render()
  walkOne(v, upward)
}

// One row per gesture: a wheel that is already at an end keeps scrolling the
// way the user is turning it. Never scroll with the step: the walk always moves
// towards the end we are pinned at, so the next row is already on screen, and
// letting the point recentre scrolls the listing off that end -- the next
// gesture then draws it back, which reads as the top page being shown over and
// over.
function walkOne
(v, upward) {
  let over, idx

  over = v.point.over()
  idx = over ? lineIndex(v, over) : -1
  if (idx >= 0)
    putByIndex(v, idx + (upward ? -1 : 1), 1)
  else if (upward)
    topLine(v, 1)
  else
    lastVisibleLine(v, 1)
}

// The dataset of the `.dir-name` for a row element: the point can be over the
// name cell itself, or over the wrapping row.
function rowDataset
(el) {
  let host

  host = el.closest?.('.dir-name') || el.closest?.('.dir-name-w')
  return host?.dataset || 0
}

// Index into the listing of the row `el` belongs to, or -1 when it is not a row
// at all (the header, an empty area, a row from a render that is gone).
function lineIndex
(v, el) {
  let ds

  ds = rowDataset(el)
  if (ds?.path) {
    let idx

    idx = v.buf.vars('dir').lines
      .findIndex(line => line.at(-1).firstElementChild.dataset.path == ds.path)
    return idx
  }
  return -1
}

// Half a page per press, as before. When the listing cannot move any further
// that way, the press continues on the point a row at a time.
export
function scrollPage
(p, upward) {
  let el

  el = p.view.ele.querySelector('.bred-surface')
  if (el) {
    let top

    top = el.scrollTop
    el.scrollBy(0, (el.clientHeight / 2) * (upward ? -1 : 1))
    if (el.scrollTop == top)
      putAtEnd(p.view, upward)
  }
}

export
function init
() {
  let m

  function mark
  (u, we, remove) {
    let next, set

    if (Css.has(we?.e?.target, 'dir-mark')) {
      // clicked the mark checkbox
      next = we.e.target
      set = Css.toggle
    }
    else {
      let start

      // pressed m
      start = DirCommon.current()
      next = start
      while (next) {
        if (Css.has(next, 'dir-name'))
          next = next.parentNode
        if (Css.has(next, 'dir-mark'))
          break
        next = next.previousElementSibling
      }
      set = remove ? Css.remove : Css.add
      // mv to next line
      while (start) {
        if (Css.has(start, 'dir-name'))
          start = start.parentNode
        start = start.nextElementSibling
        if (Css.has(start, 'dir-name-w')) {
          put(View.current(), start.firstElementChild)
          break
        }
      }
    }

    if (next)
      while (next) {
        set(next, 'on')
        if (Css.has(next, 'dir-name-w')) {
          let marked

          marked = DirCommon.getMarked(View.current().buf)
          if (Css.has(next, 'on'))
            marked.add(next.firstElementChild.dataset.name,
                       next.firstElementChild.dataset.type)
          else
            marked.rm(next.firstElementChild.dataset.name)
          break
        }
        next = next.nextElementSibling
      }
    else
      Mess.yell('Move to a file line first')
  }

  function prevLine
  (u) {
    u = u || 1
    nextLine(-u)
  }

  function toggle
  () {
    let p, old, marked, lines

    // toggle marks in lines,marked
    p = Pane.current()
    old = DirCommon.getMarked(p.buf)
    marked = DirMarked.make(p.buf)
    lines = p.buf.vars('dir').lines
    lines.forEach(line => {
                    let ch, name, type

                    ch = line.at(-1).firstElementChild
                    name = ch?.dataset.name
                    type = ch?.dataset.type
                    if (old.has(name)) {
                      line.forEach(cell => Css.remove(cell, 'on'))
                      return
                    }
                    line.forEach(cell => Css.add(cell, 'on'))
                    marked.add(name, type)
                  })
    p.buf.vars('dir').marked = marked

    // refresh views
    remark(p.buf, marked)
  }

  function clearViews
  (buf) {
    buf.views.forEach(v => {
                        let w

                        w = v.ele?.querySelector('.dir-w')
                        if (w)
                          for (let i = 0; i < w.children.length; i++)
                            Css.remove(w.children[i], 'on')
                      })
  }

  function remark
  (buf, marked) {
    clearViews(buf)

    buf.views.forEach(view => {
                        let w, on

                        w = view.ele.querySelector('.dir-w')
                        on = 0
                        for (let i = 0; i < w.children.length; i++) {
                          if (Css.has(w.children[i], 'dir-mark'))
                            on = marked.has(w.children[i].dataset.nameonmark)
                          on && Css.add(w.children[i], 'on')
                        }
                      })
  }

  function clear
  () {
    let p

    p = Pane.current()
    p.buf.vars('dir').marked = DirMarked.make(p.buf)
    clearViews(p.buf)
  }

  function viewInit
  (view, spec, cb) {
    let dirVars, sort, bak, hid, surf

    dirVars = view.buf.vars('dir')
    sort = dirVars.sort || Opt.get('dir.sort')
    bak = dirVars.bak ?? view.buf.opt('dir.show.backups')
    hid = dirVars.hid ?? view.buf.opt('dir.show.hidden')

    surf = view.ele.querySelector('.dir-w')
    if (surf) {
      surf.innerHTML = ''
      surf.append(divCl('bred-gap', [], { style: 'height: calc(0 * var(--line-height));' }))
      surf.append(divCl('bred-gap', [], { style: 'height: calc(0 * var(--line-height));' }))
    }

    fill(view.buf, bak, hid, sort, dirVars.initialFile)

    if (cb)
      cb(view)
  }

  watching = new Map()
  hist = Hist.ensure('dir')

  {
    let extras

    extras = []
    extras.push({ key: 'dir-counts',
                  co
                  (view) {
                    let dirVars

                    dirVars = view.buf.vars('dir')
                    return div(dirVars.fileCount + ' files, ' + dirVars.dirCount + ' dirs')
                  } })
    extras.push({ key: 'code-sessions',
                  head
                  () {
                    return 'Code Sessions'
                  },
                  co
                  (view) {
                    let dirPath, codeBufs

                    dirPath = view.buf.dir
                    codeBufs = []
                    Buf.forEach(b => {
                      if ((b.mode.key == 'code') && (b.dir == dirPath))
                        codeBufs.push(b)
                    })
                    if (codeBufs.length == 0)
                      return div('None')
                    return div(codeBufs.map(b => {
                      let title

                      title = b.vars('code').sessionTitle || b.vars('code').prompt || 'New session'
                      // The truncation belongs on the entry, not on the span: a span
                      // is inline, so `overflow: hidden` and `text-overflow:
                      // ellipsis` on it clip nothing and a long session title ran
                      // out of the sidebar instead.
                      return div(span(title),
                                 { 'data-run': 'switch-to-buf',
                                   'data-buf-id': String(b.id),
                                   style: 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap' })
                    }))
                  } })
    m = Mode.add('Dir', { viewInit, assist: { extras } })
  }

  Opt.declare('dir.show.backups', 'bool', 0)
  Opt.declare('dir.show.hidden', 'bool', 0)
  Opt.declare('dir.sort', 'str', 'time-desc')

  Cmd.add('buffer start', () => scrollEnd(Pane.current(), 1), m)
  Cmd.add('buffer end', () => scrollEnd(Pane.current()), m)
  Cmd.add('clear marks', () => clear(), m)
  Cmd.add('mark', mark, m)
  Cmd.add('refresh', () => {
                       let p

                       p = Pane.current()
                       refreshKeep(p, { file: currentFile(p) })
                     }, m)
  Cmd.add('scroll down', () => scrollPage(Pane.current()), m)
  Cmd.add('scroll up', () => scrollPage(Pane.current(), 1), m)
  Cmd.add('sort by name', () => sortBy('name'), m)
  Cmd.add('sort by size', () => sortBy('size'), m)
  Cmd.add('sort by time', () => sortBy('time'), m)
  Cmd.add('show backups', () => showBak(), m)
  Cmd.add('show hidden', () => showHid(), m)
  Cmd.add('toggle marks', () => toggle(), m)
  Cmd.add('unmark', (u, we) => mark(u, we, 1), m)
  Cmd.add('up', () => up(), m)

  Em.on('g', 'refresh', 'Dir')
  Em.on('m', 'mark', 'Dir')
  Em.on('n', 'next line', 'Dir')
  Em.on('p', 'previous line', 'Dir')
  Em.on('q', 'bury', 'Dir')
  Em.on('t', 'toggle marks', 'Dir')
  Em.on('u', 'unmark', 'Dir')
  Em.on('U', 'clear marks', 'Dir')
  Em.on('^', 'up', 'Dir')
  Em.on('A-,', 'top of pane', 'Dir')
  Em.on('A-.', 'bottom of pane', 'Dir')

  Em.on('s b', 'show backups', 'Dir')
  Em.on('s h', 'show hidden', 'Dir')
  Em.on('s n', 'sort by name', 'Dir')
  Em.on('s s', 'sort by size', 'Dir')
  Em.on('s t', 'sort by time', 'Dir')

  Cmd.add('top of pane', () => topLine(View.current()), m)
  Cmd.add('bottom of pane', () => lastVisibleLine(View.current()), m)
  Cmd.add('next line', nextLine, m)
  Cmd.add('previous line', prevLine, m)

  Cmd.add('home', () => add(Pane.current(), ':'))
  Cmd.add('root', () => add(Pane.current(), '/'))

  Cmd.add('switch-to-buf', (u, we) => {
                             let el, id, buf

                             el = we?.e?.target?.closest?.('[data-buf-id]')
                             id = el?.dataset?.bufId
                             buf = Buf.find(b => b.id == id)
                             if (buf) {
                               let p

                               p = Pane.current1()
                               p.focus()
                               p.setBuf(buf)
                             }
                             else
                               Mess.yell('Missing buffer: ' + id)
                           })

  DirOps.init(m)
}
