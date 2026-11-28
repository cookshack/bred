import * as Area from './Area.mjs'
import * as Bred from './bred.mjs'
import * as Css from './css.mjs'
import * as Ed from './ed.mjs'
import * as Frame from './frame.mjs'
import * as Icon from './icon.mjs'
import * as Loc from './loc.mjs'
import Mk from './mk.mjs'
import * as Mess from './mess.mjs'
import * as Mode from './mode.mjs'
import * as Pane from './Pane.mjs'
import * as Tab from './tab.mjs'
import * as Tron from './tron.mjs'
import * as U from './common-util.mjs'
import * as View from './view.mjs'
import * as Wode from './wode.mjs'
import * as WodeBep from './wode-bep.mjs'
import * as WodeCommon from './wode-common.mjs'
import * as WodeDecor from './wode-decor.mjs'
import * as WodeHi from './wode-hi.mjs'
import * as WodeLang from './wode-lang.mjs'
import * as WodeMode from './wode-mode.mjs'
import * as WodePeer from './wode-peer.mjs'
import * as WodeRange from './wode-range.mjs'
import * as WodeWatch from './wode-watch.mjs'
import { d } from './mess.mjs'

import * as CMAuto from '../lib/@codemirror/autocomplete.js'
import * as CMCollab from '../lib/@codemirror/collab.js'
import * as CMComm from '../lib/@codemirror/commands.js'
import * as CMLang from '../lib/@codemirror/language.js'
import * as CMLint from '../lib/@codemirror/lint.js'
import * as CMState from '../lib/@codemirror/state.js'
import * as CMView from '../lib/@codemirror/view.js'
import { colorPicker } from '../lib/@replit/codemirror-css-color-picker.js'

export
function vonChange
(view, cb) { // (update)
  if (view.ed) {
    view.onChanges = view.onChanges || Mk.array
    //d('vonChange ' + cb)
    if (view.onChanges.find(o => o.cb == cb))
      Mess.toss('already have an onChange for this cb')
    view.onChanges.push({ cb })
    return cb
  }
}

export
function voffChange
(view, cb) {
  if (view.ed) {
    view.onChanges = view.onChanges || Mk.array
    view.onChanges.removeIf(o => o.cb == cb)
  }
}

export
function vonFocus
(view, cb) {
  if (view.ed) {
    view.onFocuss = view.onFocuss || Mk.array
    //d('vonFocus ' + cb)
    if (view.onFocuss.find(o => o.cb == cb))
      Mess.toss('already have an onFocus for this cb')
    view.onFocuss.push({ cb })
    return cb
  }
}

export
function voffFocus
(view, cb) {
  if (view.ed) {
    view.onFocuss = view.onFocuss || Mk.array
    view.onFocuss.removeIf(o => o.cb == cb)
  }
}

function ensureCursorVisible
(ed, scrollTop) {
  let pos, first, last

  //d('ensureCursorVisible')
  //d(scrollTop)
  pos = ed.getCursorPosition()
  d(pos)
  first = Math.floor(scrollTop / ed.renderer.lineHeight) - 1
  //d('first: ' + first)
  last = Math.floor((scrollTop + ed.renderer.$size.scrollerHeight) / ed.renderer.lineHeight) - 3
  //d('last: ' + last)
  if (pos.row < first) {
    pos.row = Math.max(0, first)
    ed.setPosition(pos)
  }
  else if (pos.row > last) {
    pos.row = Math.max(0, last)
    ed.setPosition(pos)
  }
}

function diagnose
(win, diag) {
  function covers
  (el, rect) {
    if (rect) {
      let rEl

      rEl = el.getBoundingClientRect()
      return rEl
        && (rEl.top <= rect.bottom)
        && (rEl.right >= rect.left)
    }
  }
  function xy
  () {
    let p, view, area, frame, tab

    area = Area.current(win)
    tab = Tab.current(area)
    frame = area && Frame.current(tab)
    p = frame && Pane.current(frame)
    view = View.current(p)
    return view?.ed?.coordsAtPos(WodeBep.vgetBep(view))
  }
  if (win && diag) {
    win.diag.lastElementChild.firstElementChild.innerText = diag.message
    win.diag.lastElementChild.lastElementChild.innerText = diag.source
    Css.add(win.diag, 'bred-' + diag.severity)
    Css.show(win.diag)
    if (covers(win.diag, xy()))
      Css.add(win.diag.parentNode, 'bred-diag-right')
    else
      Css.remove(win.diag.parentNode, 'bred-diag-right')
    return
  }
  Css.hide(win?.diag)
}

function updateMarks
(view, update) {

  function dbg
  (msg) {
    0 && d(msg)
  }

  // A mark is a bep: it points at a character, so it follows the text through
  // an edit. Three cases, in CodeMirror's own terms (a change is [start, end)
  // replaced by `insert`, with start <= end after normalisation):
  //
  //   - the deleted range covers the mark's character: the mark's text is gone,
  //     so the mark goes with it. `start <= mark < end`.
  //   - the mark is at or after the end of the range: it moves by the difference
  //     between what was inserted and what was removed. A same-length
  //     replacement therefore moves nothing.
  //   - the mark is before the range: the edit is after it, so it stays.
  //
  // The old code could never drop a mark -- `contains` required from > to, but
  // `end = end ?? start` and the swap make start <= end on every path -- and
  // subtracted `end - start - 1`, one short of the removed length, so every edit
  // drifted marks by one.
  function covers
  (start, end, bep) {
    return (start <= bep) && (bep < end)
  }

  function change
  (start, end, insert) {
    end = end ?? start
    if (start > end) {
      let tmp

      tmp = start
      start = end
      end = tmp
    }
    dbg('start: ' + start)
    dbg('end: ' + end)
    for (let i = view.marks.length - 1; i >= 0; i--) {
      let mark, delta

      mark = view.marks[i]
      dbg('mark: ' + mark)

      if (covers(start, end, mark)) {
        dbg('= remove')
        view.marks.splice(i, 1)
        continue
      }
      if (mark < end) {
        dbg('= mark stays the same')
        continue
      }

      dbg('= mark is after')
      delta = end - start

      dbg('delta: ' + delta)
      mark -= delta

      dbg('insert?.length: ' + insert?.length)
      mark += (insert?.length || 0)
      view.marks[i] = mark
    }
    dbg(view.marks)
  }

  dbg('== updateMarks')
  update.changes.iterChanges((fromA, toA, fromB, toB, inserted) => change(fromA, toA, inserted),
                             false) // combine adjacent
  dbg('==')
}

export
function makePlaceholder
(ph) {
  if (ph?.length)
    return CMView.placeholder(String(ph))
  return []
}

function vsetLang
(view, id) {
  id = id || 'text'
  WodeLang.langs.find(l => l.id == id) || Mess.toss('missing lang: ' + id)
  d('vsetLang ' + id)
  view.buf.opts.set('core.lang', id)
  // this should happen in the opt
  if (view.buf.path)
    Tron.cmd('lsp.edit', [ id, view.buf.path, view.buf.id ], (err, data) => {
                                                               if (err) {
                                                                 Mess.yell('lsp.edit: ' + err.message)
                                                                 return
                                                               }
                                                               if (data.lang)
                                                                 Mess.yell('Opened in lang server ' + data.lang + ': ' + view.buf.path)
                                                             })
}

// Wait until this view has no unconfirmed peer updates, so that main has
// acknowledged everything the current editor sent before we rebuild it.
// Otherwise a push still in flight can land on main after a revert and be
// replayed onto the new editor.  What bounds the wait is the document's own
// state and the push in flight, not the clock: on a big document or a busy
// machine an ack can take longer than any fixed cap, and giving up at one
// rebuilt the view with edits still unsent and nothing said.  So keep waiting
// while the view is alive, say once through Mess what is outstanding, then
// poll slowly so a long wait stays cheap.  Stop only if the view is closed,
// since then there is no pane left to rebuild.
//
// Returns 0 once the view is flushed, or a message for the caller when the
// pending updates cannot be read at all.  That case is not "nothing to
// flush": we cannot prove no push is in flight, so the caller must not rebuild
// on the strength of it.
async function flushPeer
(view) {
  let began, slow

  function label
  () {
    return view.buf?.name || view.buf?.path || 'buffer'
  }

  began = Date.now()
  slow = 0
  for (;;) {
    let state

    state = view.ed?.state
    if (state) {
      let pending

      try {
        pending = CMCollab.sendableUpdates(state)
      }
      catch (err) {
        return 'Wodemirror: ' + label() + ': cannot read pending peer edits (' + err.message + '), not reverting'
      }
      if (pending.length == 0) {
        if (slow)
          Mess.say('Wodemirror: ' + label() + ' synced edits after ' + Math.round((Date.now() - began) / 1000) + 's')
        return 0
      }
    }
    else if (view.ele == null)
      // View was closed while waiting, so there is nothing left to rebuild.
      return 0
    if (slow == 0 && ((Date.now() - began) >= 2000)) {
      slow = 1
      Mess.say('Wodemirror: still waiting for ' + label() + ' to sync edits with the peer')
    }
    await new Promise(r => setTimeout(r, slow ? 250 : 10))
  }
}

export
async function init
(view,
 // { text,
 //   modeWhenText,
 //   lineNum,
 //   revert,
 //   single,        // skip peer (for bufs that only appear in 1 place, like prompts)
 //   wextsMode }
 spec,
 whenReady) { // (view) // Runs when the view is ready and any file is loaded
  let data

  d('WODE peer.get ' + view.buf.id)
  d('WODE vi vid: ' + view.vid)
  view.buf.modified = 0
  Ed.setIcon(view.buf, '.edMl-mod', 'blank')
  view.ready = 0
  if (spec.revert) {
    let err

    err = await flushPeer(view)
    if (err) {
      // No proof that nothing is in flight, so a rebuild here could replay a
      // stale push onto the new editor.  Keep the editor we have, make it
      // usable again and say why the revert did not happen.
      Mess.yell(err)
      if (view.ele)
        Css.enable(view.ele)
      view.ready = 1
      view.buf.reverting = 0
      return
    }
  }
  data = await Tron.acmd('peer.get', [ view.buf.id ])
  d('WODE peer.get ' + view.buf.id + ' ok (' + view.buf.name + ')')
  d({ data })
  _viewInit(spec.single ? 0 : WodePeer.make(view.buf.id, data.version),
            view,
            data.fresh ? 0 : data.text,
            spec.modeWhenText,
            spec.lineNum,
            whenReady,
            spec.placeholder,
            spec)
}

function modeFromFirstLine
(content) {
  // these must be ed modes
  if (content && content.length) {
    let l, m

    l = WodeLang.langs.find(lang => lang.firstLine && (new RegExp(lang.firstLine)).test(content))
    if (l)
      return WodeMode.modeFromLang(l.id)
    if (content.startsWith('#!/bin/sh'))
      return 'sh'
    if (content.startsWith('#!/bin/bash'))
      return 'sh'
    if (content.startsWith('#!/usr/bin/env bash'))
      return 'sh'
    if (content.startsWith('#!/usr/bin/make'))
      return 'makefile'
    if (content.startsWith('#!/usr/bin/env python'))
      return 'python'

    m = content.match(/-\*-\s*(?:mode:\s*)?(\S+).*-\*-/)
    if (m) {
      let mode

      mode = m[1].toLowerCase()
      if (Mode.get(mode))
        return mode
    }
  }
  return 0
}

export
function loadContent
(view, ed, text, spec, lineNum, whenReady, oldText) {
  let buf, useText

  buf = view.buf

  //// load file

  useText = (typeof text == 'string') || text instanceof String
  if (spec.revert)
    useText = 0

  if (useText) {
    if (buf.modifiedOnDisk)
      // Reset it so the revert dialog will appear (it will just skip existing views)
      buf.modifiedOnDisk = 1
    if (Number.isFinite(parseInt(lineNum)))
      Wode.vgotoLine(view, lineNum)
  }
  else if (buf.file) {
    let path

    path = buf.path
    d('WODE get file')
    Tron.cmd('file.get', [ path ], (err, data) => {
                                     let mode, lang

                                     if (err) {
                                       Mess.log('file: ' + buf.file)
                                       Mess.log(' dir: ' + buf.dir)
                                       Mess.log('path: ' + path)
                                       Mess.yell('Wodemirror viewInit: ' + err.message)
                                       if (U.isDefined(oldText))
                                         WodeCommon.setValue(ed, oldText, false)
                                       Css.enable(view.ele)
                                       view.ready = 1
                                       if (whenReady)
                                         whenReady(view)
                                       return
                                     }

                                     d('WODE got file')

                                     buf.modifiedOnDisk = 0
                                     buf.stat = data.stat
                                     d('WODE new mtime ' + buf.stat.mtimeMs)

                                     WodeWatch.watch(buf, path)

                                     if (data.realpath) {
                                       let real

                                       real = Loc.make(data.realpath)
                                       buf.dir = real.dirname
                                       buf.file = real.filename
                                       Ed.setMlDir(buf, buf.dir)
                                     }

                                     mode = WodeMode.modeFor(path)
                                     if (mode == 'Ed')
                                       mode = 'text'
                                     d('mode offered: ' + mode)
                                     if (mode ? (mode == 'text') : 1)
                                       mode = modeFromFirstLine(data.data) || mode

                                     mode = mode || 'text'
                                     lang = WodeMode.modeLang(mode)
                                     if (lang && WodeLang.langs.find(l => l.id == lang))
                                       vsetLang(view, lang)
                                     else
                                       vsetLang(view, 'text')
                                     d('chose mode 2: ' + mode)
                                     buf.mode = mode
                                     Ed.setIcon(buf, '.edMl-type', Icon.mode(mode)?.name, 'describe buffer')
                                     WodeDecor.decorate(view, buf.mode)

                                     buf.addToRecents()

                                     WodeCommon.setValue(ed, data.data, false)
                                     if (view == View.current())
                                       ed.focus()
                                     if (Number.isFinite(parseInt(lineNum))) {
                                       Wode.vgotoLine(view, lineNum)
                                       0 && setTimeout(() => Wode.recenter(ed))
                                     }

                                     if (whenReady)
                                       whenReady(view)
                                     WodeCommon.runOnCursors(view)
                                   })
    return
  }

  {
    let mode

    mode = buf.mode.key
    if (mode) {
      let lang

      d('mode from buf: ' + mode)
      lang = WodeMode.modeLang(mode)
      if (lang && WodeLang.langs.find(l => l.id == lang))
        vsetLang(view, lang)
      else
        vsetLang(view, 'text')
    }
  }

  WodeDecor.decorate(view, buf.mode)
  Css.enable(view.ele)
  d('ready empty ed')
  view.ready = 1
  if (whenReady)
    whenReady(view)
  WodeCommon.runOnCursors(view)
}

function _viewInit
(peer, view, text, modeWhenText, lineNum, whenReady, placeholder, spec) {
  let ed, buf, edWW, edW, oldText, opts, domEventHandlers
  let decorator
  let updateListener, selectTimeout

  function removeAllKeyBindings
  () {
    // remove all user defined bindings

    // remove all built-in and extension-provided bindings
  }

  function onChange
  (update) {
    if (view?.ele) {
      //d('onChange ' + vlen(view))
      //d(update)
      if (view.ready && buf.reverting == null) {
        //d("modified")
        buf.modified = 1
        Ed.setIcon(buf, '.edMl-mod', 'save', 'save')
        updateMarks(view, update)
        return
      }
      d('ready in onchange')
      Css.enable(view.ele)
      view.ready = 1
    }
  }

  function onFocus
  () {
    //d('WODE focus')
    if (view?.ele) {
      view.ele.querySelectorAll('.cursor.monaco-mouse-cursor-text').forEach(cur => Css.remove(cur, 'bred-blur'))
      Pane.focusView(view, 1)
    }
  }

  function tronSelect
  (str) {
    selectTimeout = 0
    //d('SELECT ' + str)
    Tron.cmd1('clip.select', [ str ])
  }

  d('WODE ================== _viewInit')

  spec = spec || {}

  if (view.ele) {
    // Have DOM.
  }
  else
    // Probably buffer was switched out while peer.get was running.
    return

  buf = view.buf
  buf.ed = 1
  buf.modified = 0
  Ed.setIcon(view.buf, '.edMl-mod', 'blank')
  view.ready = 0
  view.marks = []
  view.wode = { comp: {} }

  view.wode.decorMode = new CMState.Compartment
  view.wode.exts = new Set()
  view.wode.comp.exts = new CMState.Compartment
  view.wode.wextsMode = spec.wextsMode // [ wext ]
  view.wode.comp.extsMode = new CMState.Compartment
  view.wode.wextsMinors = [] // [ { name, wexts: [ wext ] } ]
  view.wode.comp.extsMinors = new CMState.Compartment
  view.wode.placeholder = new CMState.Compartment

  decorator = CMView.ViewPlugin.fromClass(class {
    constructor
    (v) {
      this.view = v
      this.decorations = this.decorate()
    }

    update
    (update) {
      if (update.docChanged || update.selectionSet || update.viewportChanged)
        this.decorations = this.decorate()
    }

    decorate
    () {
      let builder, ranges, visibles

      // ret: <0 a first, 0 same, >0 b first
      function compare
      (a, b) {
        if (a.f == b.f) {
          if (b.decorMark.startSide == a.decorMark.startSide)
            return b.precedence - a.precedence
          return b.decorMark.startSide - a.decorMark.startSide
        }
        return a.f - b.f
      }

      //d('decorate')
      visibles = this.view.visibleRanges
      ranges = []
      for (let i = 0; i < visibles.length; i++) {
        let range, to

        range = visibles[i]
        to = range.to
        while ((i < (visibles.length - 1)) && (range.to > visibles[i + 1].from))
          to = visibles[++i].to
        //d('h.hi ' + range.from + ' ' + to)
        WodeHi.highlighters.forEach(h => h.highlight(this.view.state,
                                                     range.from,
                                                     to,
                                                     // add
                                                     (f, t, m, p) => ranges.push({ f,
                                                                                   t,
                                                                                   decorMark: m,
                                                                                   // higher comes first
                                                                                   precedence: p })))
      }
      builder = new CMState.RangeSetBuilder()
      ranges.sort(compare)
      //d(ranges)
      ranges.forEach(r => builder.add(r.f, r.t, r.decorMark))
      return builder.finish()
    }
  },
                                          { decorations: v => v.decorations })

  updateListener = CMView.EditorView.updateListener.of(update => {
                                                         let curse

                                                         function posChanged
                                                         () {
                                                           if (update.state.selection.main.head == update.startState.selection.main.head)
                                                             return 0
                                                           return 1
                                                         }

                                                         if (view.scrollbar && (update.docChanged || update.viewportChanged || update.geometryChanged))
                                                           view.scrollbar.update()

                                                         // HACK: Past a certain line in big buffers CM has the right window.getSelection()
                                                         //       but the text is missing from the X primary selection buffer. Maybe due
                                                         //       to timing or something because CM is tracking its own selection in
                                                         //       DOMObserver in lib/@codemirror/view.js.
                                                         //       Same thing works OK in CM homepage demo in Chromium, so it's related to
                                                         //       running under Electron.
                                                         if (update.selectionSet) {
                                                           let sel, range, str

                                                           //d('WODE selectionSet hack')

                                                           sel = view.ed.state.selection.main
                                                           if (sel.head > sel.anchor)
                                                             range = WodeRange.make(view, sel.anchor, sel.head)
                                                           else
                                                             range = WodeRange.make(view, sel.head, sel.anchor)
                                                           str = range.text
                                                           if (str && str.length) {
                                                             if (selectTimeout)
                                                               clearTimeout(selectTimeout)
                                                             selectTimeout = setTimeout(() => tronSelect(str),
                                                                                        100)
                                                           }
                                                         }

                                                         //d('WODE update')
                                                         if (posChanged(update)) {
                                                           let col, p

                                                           //d('WODE pos changed')

                                                           p = Pane.holdingView(view)
                                                           col = p?.head?.querySelector('.bred-head-col')
                                                           if (col)
                                                             col.innerText = 'C' + (WodeBep.bepCol(view, update.state.selection.main.head))

                                                           diagnose(p?.win)
                                                           CMLint.forEachDiagnostic(view.ed.state, (diag, from, to) => {
                                                                                                     let bep, line

                                                                                                     bep = update.state.selection.main.head
                                                                                                     line = view.ed.state.doc.lineAt(bep)
                                                                                                     if ((from >= line.from) && (to <= line.to))
                                                                                                       diagnose(p?.win, diag)
                                                                                                   })

                                                           curse = 1
                                                         }

                                                         if (update.docChanged) {
                                                           //d('WODE docChanged')
                                                           if (view.onChanges)
                                                             view.onChanges.forEach(on => {
                                                                                      //d('onChange: ' + on)
                                                                                      on.cb && on.cb(update)
                                                                                    })

                                                           if (0)
                                                             d('tell lsp')

                                                           curse = 1
                                                         }

                                                         if (update.focusChanged) {
                                                           0 && d('WODE focusChanged')
                                                           //d(view)
                                                           //d(globalThis.document.activeElement)
                                                           if (view.onFocuss)
                                                             view.onFocuss.forEach(on => {
                                                                                     d('onFocus: ' + on)
                                                                                     on.cb && on.cb(update)
                                                                                   })

                                                           if (View.onFocuss)
                                                             View.onFocuss.forEach(cb => cb(view))
                                                         }

                                                         if (curse)
                                                           WodeCommon.runOnCursors(view)
                                                       })

  domEventHandlers = { contextmenu
                       () {
                         //d('WODE VIEW dom context')
                         // prevent right click from moving point
                         return true
                       },
                       mousedown
                       (event) {
                         //d('WODE VIEW dom mousedown')
                         // prevent right click from moving point
                         if (event.button == 2)
                           return true
                         return false
                       },
                       mouseup
                       (event) {
                         //d('WODE VIEW dom mouseup')

                         if (event.button == 1) {
                           // middle click, let cm paste, then run any handlers
                           setTimeout(() => Bred.handleMouse('click', event))
                           return false
                         }

                         if (event.button == 2)
                           // right click, prevent cm from moving point
                           return true

                          // else let cm move point — global onclick handles dispatch
                          return false
                       },
                       paste
                       (event, editor) {
                         try {
                           let bep, v

                           v = editor.bred.view
                           bep = WodeBep.vgetBep(v)
                           if (event.clipboardData) {
                             let str

                             str = event.clipboardData.getData('text/plain') || event.clipboardData.getData('text/uri-list')
                             if (str?.length) {
                               Wode.vinsert1(v, 1, str || '')
                               // have to do this after otherwise the insert moves the mark
                               Wode.addMarkAt(v, bep)
                             }
                           }
                         }
                         catch (err) {
                           Mess.yell(err.message)
                         }

                         return true
                       } }

  opts = [ CMComm.history(),
           view.wode.placeholder.of(makePlaceholder(placeholder)),

           CMView.EditorView.domEventHandlers(domEventHandlers),

           CMAuto.closeBrackets(), // needed for CMAuto.insertBracket to work
           CMLang.indentOnInput(),

           //CMSearch.search(), // for searchHighlighter, see lib/@codemirror/search.js
           //stateHighlighters,
           CMState.Prec.low(decorator),

           WodeCommon.bredView().of(view),

           colorPicker,

           view.wode.decorMode.of([]),

           updateListener,

           view.wode.comp.exts.of([]) ]

  WodeMode.wexts.forEach(b => b.spec.make && opts.push(b.spec.part.of(b.spec.make(view))))

  if (peer) {
    view.wode.peer = new CMState.Compartment
    opts.push(view.wode.peer.of([ peer ]))
  }

  opts.push(view.wode.comp.extsMode.of(WodeMode.makeExtsMode(view)))
  opts.push(view.wode.comp.extsMinors.of(WodeMode.makeExtsMinors(view)))

  edWW = view.ele.firstElementChild
  edW = edWW.querySelector('.edW')
  if (0 && view.ed)
    ed = view.ed
  else {
    let startState

    if (view.ed) {
      oldText = view.ed.state.doc.toString()
      view.ed.destroy()
    }

    startState = CMState.EditorState.create({ doc: text || '',
                                              extensions: opts })

    ed = new CMView.EditorView({ state: startState,
                                 parent: edW })
    ed.bred = { view }
  }

  view.ed = ed

  //ed.setOption('autoScrollEditorIntoView', 1) // seems broken
  if (0)
    ed.session.on('changeScrollTop', scrollTop => ensureCursorVisible(ed, scrollTop))

  U.isDefined(buf.vars('ed').fillParent) || (buf.vars('ed').fillParent = 1)
  if (buf.vars('ed').fillParent)
    Css.add(edWW, 'fillParent')
  else {
    // wace did height setting here
  }

  ed.focus()

  //// remove all key bindings

  removeAllKeyBindings()

  //// handlers

  if (view.ev_onChange)
    voffChange(view, view.ev_onChange)
  view.ev_onChange = vonChange(view, onChange)

  if (view.ev_onFocus)
    voffFocus(view, view.ev_onFocus)
  view.ev_onFocus = vonFocus(onFocus)

  if (view.ev_onRemove) {
    // This view has been initialized before.
  }
  else {
    view.ev_onRemove = () => {
                         if (view.ed) {
                           view.ed.destroy()
                           view.ed = null
                         }
                       }
    view.onRemove(view.ev_onRemove)
  }

  if (0) {
    if (view.ev_onDidBlurEditorWidget)
      view.ev_onDidBlurEditorWidget.dispose()
    view.ev_onDidBlurEditorWidget = ed.onDidBlurEditorWidget('XonDidBlurEditorWidget')
  }

  loadContent(view, ed, text, spec, lineNum, whenReady, oldText)
}

export
function reopen
(view, lineNum, whenReady) {
  d('WODE ================== viewReopen')
  if (view.ele && view.ed)
    // timeout so behaves like viewInit
    setTimeout(() => {
                 view.ready = 1
                 //view.ed.resize()
                 view.ed.focus()
                 if (Number.isFinite(parseInt(lineNum)))
                   Wode.vgotoLine(view, lineNum)
                 else
                   view.ed.dispatch({ effects: CMView.EditorView.scrollIntoView(view.ed.state.selection.main.head,
                                                                     { y: 'center' }) })
                 if (whenReady)
                   whenReady(view)
                 WodeCommon.runOnCursors(view)
               })
  else
    // probably buf was switched out before init happened.
    Wode.viewInit(view,
                  { lineNum },
                  whenReady)
}

export
function copy
(to, from, lineNum, whenReady) { // (view)
  d('WODE ================== viewCopy')
  Wode.viewInit(to,
                { text: from.ed?.state.doc.toString() || '',
                  modeWhenText: from.buf.opt('core.lang'),
                  lineNum,
                  placeholder: from.buf.placeholder,
                  whenReady },
                whenReady)
}

// Wait until the view has an editor and has finished loading, then run cb.
// What bounds this is the file read and the peer sync before it, not the clock:
// on a large file or a network filesystem they can easily outlast the two
// seconds this used to allow, and dropping the wait there left the pane inert
// with nothing said.  Keep waiting instead, say once through Mess that it is
// taking a while, then poll slowly so a long wait stays cheap.  Stop only if
// the view is closed: then no pane is left to revert.
function whenViewReady
(view, cb) { // (view)
  let began, slow

  function label
  () {
    return view.buf?.name || view.buf?.path || 'buffer'
  }

  function check
  () {
    if (view.ed && view.ready) {
      if (slow)
        Mess.say('Wodemirror: ' + label() + ' loaded after ' + Math.round((Date.now() - began) / 1000) + 's')
      cb(view)
    }
    else if (view.ele) {
      if (slow == 0 && ((Date.now() - began) >= 2000)) {
        slow = 1
        Mess.say('Wodemirror: still waiting for ' + label() + ' to load')
      }
      setTimeout(check, slow ? 250 : 10)
    }
    else
      d('WODE whenViewReady: view closed while waiting')
  }

  began = Date.now()
  slow = 0
  check()
}

export
function revertV
(view,
 spec, // { lineNum }
 whenReady) { // (view)
  d('WODE =====>>>>>>>>>> revertV')

  spec = spec || {}

  if (view.ed) {
    let lineNum

    Css.disable(view.ele)
    lineNum = spec.lineNum ?? (WodeBep.bepRow(view, WodeBep.vgetBep(view)) + 1)

    view.ready = 0 // limit onChange handler
    view.buf.reverting = 1
    init(view, { revert: 1, lineNum }, v => {
                                         v.buf.reverting = 0 // TODO might run before other views get the onChanges?
                                         if (whenReady)
                                           whenReady(v)
                                       })
  }
  else {
    // View is still being initialized. Its loader reads the file anyway, so
    // wait until it is ready and then revert for real, rather than claiming
    // readiness (and running whenReady) while there is no editor.
    d('WODE revertV waiting for ready')
    whenViewReady(view, v => revertV(v, spec, whenReady))
  }

  d('WODE =====>>>>>>>>>> revertV done')
}
