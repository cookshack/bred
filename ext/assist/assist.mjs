import { append, div, divCl, img } from '../../js/dom.mjs'

import * as Buf from '../../js/Buf.mjs'
import * as Cmd from '../../js/cmd.mjs'
import * as Css from '../../js/css.mjs'
import * as Ed from '../../js/ed.mjs'
import * as Em from '../../js/Em.mjs'
import * as Icon from '../../js/icon.mjs'
import * as Loc from '../../js/loc.mjs'
import * as Mess from '../../js/mess.mjs'
import * as Mode from '../../js/mode.mjs'
import * as Pane from '../../js/Pane.mjs'
import * as Panel from '../../js/panel.mjs'
import * as Shell from '../../js/shell.mjs'
import * as U from '../../js/common-util.mjs'
import * as View from '../../js/view.mjs'
import * as Win from '../../js/win.mjs'

let onCursor, onFocus, onSetBuf, icon, refreshNow, tout, callerSeqs

// Which view a sidebar describes: the buffered view of its own tab. Read from
// the sidebar view, never from focus -- a click inside a sidebar focuses the
// sidebar's pane, so `Pane.current()` is then the sidebar itself and the code
// view is not `View.current()`. Asking focus instead made every repaint a no-op
// exactly when the sidebar had been clicked, which is when its rows change: the
// lane filter flipped its icon (it refreshes directly) while the list it
// filters stayed as it was.
function target
(v) {
  return v.win?.frame1?.pane?.view
}

// The `assist-mode-<key>` class an extra carries, which names it across the
// rebuild refresh() does. Only the extras are asked, so the mode line's
// `assist-mode-w` cannot answer for one.
function extraKey
(el) {
  return [ ...el.classList ].find(name => name.startsWith('assist-mode-'))
}

// No `make`: the editor-opening helper this extension was first written with
// (`1841ce88 prep assist`) is named by nothing in js/, ext/, bin/ or test/, no
// `Assist.make` exists, and the module's own body never calls it. Unlike its
// siblings -- `divW` builds the sidebar element, `init`/`free` are the extension
// lifecycle, `refreshFor` is `Assist.refreshFor()` from ext/code/code.mjs -- it
// had no caller at all, so it is gone rather than unexported. test/assist-exports.mjs
// pins the rule for the next one.

export
function divW
() {
  return divCl('assist-ww',
               [ divCl('assist-w',
                       [ divCl('assist-main',
                               [ divCl('assist-main-h'),
                                 divCl('assist-main-body') ]) ]) ])
}

export
function init
() {
  function refresh
  (v, // assist
   view) { // target
    let body, elCode, mode, scrolled, seq

    function uriPath
    (uri) {
      let home, path

      path = U.stripFilePrefix(uri)
      if (uri.startsWith('file://'))
        try {
          path = decodeURIComponent(path)
        }
        catch {
          // malformed escape: keep the raw text rather than throwing
        }
      home = Loc.home()
      if (path.startsWith(home))
        path = ':' + path.slice(home.length)
      return path
    }

    function setDefCaller
    (results) {
      let el, elH

      function lnum
      (num) {
        return parseInt(num) + 1
      }

      function link
      (name, uri, line) {
        return [ div(name,
                     { 'data-run': 'open link',
                       'data-path': uri,
                       'data-line': line }),
                 divCl('assist-uri',
                       uriPath(uri) + (line ? (' ' + line) : ''),
                       { 'data-run': 'open link',
                         'data-path': uri,
                         'data-line': line }) ]

      }

      Css.expand(body)

      el = body.querySelector('.assist-def')
      elH = body.querySelector('.assist-def-h')
      el.innerHTML = ''
      if (results?.def) {
        let def, line

        Css.expand(el)
        Css.expand(elH)
        def = results.def
        line = lnum(def.range.start.line)
        append(el, link(def.name, def.uri, line))
      }
      else {
        Css.retract(el)
        Css.retract(elH)
      }

      el = body.querySelector('.assist-callers')
      elH = body.querySelector('.assist-callers-h')
      el.innerText = ''
      if (results?.callers) {
        Css.expand(el)
        Css.expand(elH)
        results.callers.forEach(res => {
                                  append(el,
                                         divCl('assist-caller',
                                               [ link(res.from.name,
                                                      res.from.uri,
                                                      lnum(res.from.selectionRange.start.line)),
                                                 res.fromRanges.map(fr => divCl('assist-caller-loc',
                                                                                [ divCl('assist-caller-num',
                                                                                        lnum(fr.start.line)),
                                                                                  divCl('assist-caller-text',
                                                                                        fr.line.text) ],
                                                                                // No `data-col`: the command this row
                                                                                // dispatches is `open link`, which takes a
                                                                                // path and a line, so a column on the element
                                                                                // was a jump nothing could make. The caller text
                                                                                // is the whole line, which is what the row shows.
                                                                                { 'data-run': 'open link',
                                                                                  'data-path': res.from.uri,
                                                                                  'data-line': lnum(fr.start.line) })) ]))
                                })
      }
      else {
        Css.retract(el)
        Css.retract(elH)
      }
    }

    function setSig
    (results) {
      let el

      Css.expand(body)

      el = body.querySelector('.assist-sig')
      el.innerHTML = ''
      if (results?.sig) {
        let sig

        sig = results.sig.signatures?.at(0)
        if (sig)
          el.innerText = sig.label
      }
    }

    function setPages
    () {
      if (view.buf.mode.assist.pages) {
        let count, el, head

        count = 0
        head = divCl('assist-pages-h', 'Pages')
        el = divCl('assist-pages')

        if (view.ed) {
          let next, point, prev

          prev = { start: Ed.offToBep(view, 0) }
          point = view.bep
          Ed.vforLines(view, line => {
                               if (next) {
                                 let text

                                 if (Ed.bepLtEq(prev.start, point) && Ed.bepGt(line.from, point))
                                   Css.add(prev.el, 'assist-page-current')
                                 text = line.text.trim()
                                 prev = { start: line.from,
                                          el: divCl('assist-page',
                                 [ div(text,
                                       { 'data-run': 'open link',
                                         'data-path': view.buf.path,
                                         'data-line': line.number }) ]) }
                                 append(el, prev.el)
                                 count++
                               }
                               if (line.text.startsWith(''))
                                 next = 1
                               else
                                 next = 0
                             })
          if (prev.el && Ed.bepLtEq(prev.start, point))
            Css.add(prev.el, 'assist-page-current')
        }

        head.innerText = 'Pages (' + count + ')'
        append(body, head, el)
      }
    }

    // The three cells and the directory line below used to carry names of their
    // own (`assist-branch-icon`, `-name`, `-hash`, `assist-dir`). `.assist-branch`
    // places all three by track order, `.assist-extra` pads the line, and each
    // cell's own `data-run` colours it, so no rule or hook ever needed those
    // names: they are dropped rather than given a rule that would declare
    // nothing.
    function setBranch
    () {
      if (view.buf.dir) {
        let el, elName, elHash

        elName = div('', { 'data-run': 'vc status' })
        elHash = div('', { 'data-run': 'vc log one-line' })
        el = divCl('assist-extra assist-branch retracted',
                   [ div(U.charBranch(), { 'data-run': 'vc branch' }),
                     elName,
                     elHash ])
        append(body, el)
        Shell.runToString(view.buf.dir, 'git', [ 'branch', '--show-current' ], 0, (branch, code) => {
                                                                                    if (code)
                                                                                      return
                                                                                    Shell.runToString(view.buf.dir, 'git', [ 'rev-parse', '--short', 'HEAD' ], 0, (hash, code2) => {
                                                                                                                                                                    if (code2)
                                                                                                                                                                      return
                                                                                                                                                                    elName.innerText = branch.trim()
                                                                                                                                                                    elHash.innerText = hash.trim()
                                                                                                                                                                    Css.expand(el)
                                                                                                                                                                  })
                                                                                  })
      }
    }

    function setDir
    () {
      if (view.buf.dir) {
        let el

        el = divCl('assist-extra', Ed.makeMlDir(view.buf.dir))
        append(body, el)
      }
    }

    function setExtra
    (extra, end) {
      if (end == extra.end) {
        if (extra.skip?.(view))
          return
        if (extra.head)
          append(body, divCl('assist-extra-h assist-mode-' + extra.key + '-h', extra.head(view)))
        if (extra.co)
          append(body, divCl('assist-extra assist-mode-' + extra.key, extra.co(view)))
      }
    }

    seq = (callerSeqs.get(v) || 0) + 1
    callerSeqs.set(v, seq)

    if (view.buf.mode?.key == 'assist')
      return

    if (Pane.holdingView(view)?.isSupport)
      return

    body = v.ele.querySelector('.assist-main-body')

    elCode = body.querySelector('.assist-code')

    mode = body.querySelector('.assist-mode')
    mode.innerText = view.buf?.mode?.name || '??'

    if (view.ed) {
      let lang, off, tok

      Css.expand(elCode)

      lang = elCode.querySelector('.assist-lang')
      lang.dataset.id = view.buf.opt('core.lang')
      lang.innerText = lang.dataset.id
      lang.dataset.run = 'Lang'

      off = elCode.querySelector('.assist-offset')
      off.innerText = view.offset

      tok = elCode.querySelector('.assist-tok')
      tok.innerText = view.tokenAt(view.bep) || ''
    }
    else
      Css.retract(elCode)

    view.getCallers(results => {
                      if (seq == callerSeqs.get(v))
                        setDefCaller(results)
                    },
                    results => {
                      if (seq == callerSeqs.get(v))
                        setSig(results)
                    })

    // A long lane list scrolls itself. Removing the extras below would throw
    // that position away, and a lane finishing repaints the list from scratch,
    // so keep the offset beside the kind it belongs to and put it back once the
    // new rows are in.
    scrolled = {}
    body.querySelectorAll('.assist-extra').forEach(e => {
                                                     let key

                                                     key = extraKey(e)
                                                     if (key && e.scrollTop)
                                                       scrolled[ key ] = e.scrollTop
                                                   })

    body.querySelectorAll('.assist-extra-h').forEach(h => h.remove())
    body.querySelectorAll('.assist-extra').forEach(e => e.remove())
    body.querySelectorAll('.assist-end-spacer').forEach(e => e.remove())
    body.querySelectorAll('.assist-pages-h').forEach(h => h.remove())
    body.querySelectorAll('.assist-pages').forEach(e => e.remove())

    view.buf.mode.assist.extras?.forEach(e => setExtra(e))
    append(body, divCl('assist-end-spacer'))
    view.buf.mode.assist.extras?.forEach(e => setExtra(e, 1))
    setPages()
    setBranch()
    setDir()
    // After everything is back in the body, so the list has its final height and
    // the saved offset is not clamped against a taller temporary one.
    body.querySelectorAll('.assist-extra').forEach(e => {
                                                     let key

                                                     key = extraKey(e)
                                                     if (key && scrolled[ key ])
                                                       e.scrollTop = scrolled[ key ]
                                                   })
    // The rows were just rebuilt, so whatever marked one of them current is
    // gone with them. Asked once, here, rather than by each `co`: they run while
    // the sidebar is still being assembled, before the rows are in the document.
    view.buf?.mode?.assist?.afterRefresh?.(view)
  }

  // Repaint every sidebar with the view its own tab describes, after the cursor
  // settles. No view is passed in: the caller would have to guess one from
  // focus, and it was that guess that went wrong.
  function update
  () {
    if (tout)
      clearTimeout(tout)
    tout = setTimeout(() => {
                        refreshFor()
                        tout = 0
                      },
                      360)
  }

  function viewInit
  (view, spec, cb) { // (view)
    let p, body

    body = view.ele.querySelector('.assist-main-body')
    p = view.win.frame1.pane

    append(body,
           divCl('assist-mode-w',
                 div([ divCl('assist-mode'), ' Mode' ])),
           divCl('assist-code retracted',
                 [ div('Lang'), divCl('assist-lang'),
                   div('Offset'), divCl('assist-offset'),
                   div('Token'), divCl('assist-tok') ]),
           divCl('assist-sig'),
           divCl('assist-def-h retracted', 'Def'),
           divCl('assist-def retracted'),
           divCl('assist-callers-h retracted', 'Callers'),
           divCl('assist-callers retracted'))

    refresh(view, p.view)

    if (cb)
      cb(view)
  }

  function assist
  () {
    let found, p, tab

    tab = Win.current().frame1.tab || Mess.toss('Tab missing')
    if (Css.has(tab.framesRight[0]?.el, 'retracted'))
      tab.framesRight[0]?.expand()
    tab.framesRight[1]?.retract()
    tab.framesRight[2]?.retract()
    p = Pane.current(tab.frameRight)

    found = Buf.find(b => (b.mode.key == 'assist'))
    found = found || Buf.add('Assist', 'Assist', divW(), Pane.current().dir)
    p.setBuf(found)
  }

  // A sidebar sits in a support frame beside the buffer it describes, and it
  // has no keys of its own. So instead of binding a list of keys here, any key
  // the sidebar does not use is offered to the buffer next door: focus follows
  // it back and the key is looked up again there. That is what makes Enter
  // open the prompt and y/n answer a pending permission, without the sidebar
  // knowing about either.
  function forward
  (view, wes, updateMini) {
    let buf, main, tab, to, we

    we = wes[0]
    tab = Pane.current()?.frame?.tab
    main = tab?.frame1?.pane
    if (we?.mouse || main == null || main == Pane.current()) {
      updateMini(U.shrug)
      return
    }
    buf = main.buf
    if (buf == null) {
      updateMini(U.shrug)
      return
    }
    Em.look(wes, 0, buf, (map, t) => to = t)
    // Keys the buffer leaves empty stay a shrug: forwarding a stray letter would
    // steal focus and swallow it. An unfinished sequence (a prefix map) is not
    // a command either, so leave those alone too.
    if (to == null || typeof to == 'object') {
      updateMini(U.shrug)
      return
    }
    main.focus()
    Cmd.run(to, buf, Cmd.universal(to), we)
  }

  refreshNow = refresh
  callerSeqs = new WeakMap()

  onCursor = Ed.onCursor(() => update())
  onSetBuf = Pane.onSetBuf(() => update())
  onFocus = View.onFocus(() => update())

  Mode.add('Assist', { viewInit,
                       onEmEmpty: forward,
                       icon: { name: 'assist' } })

  Cmd.add('assist', () => assist())

  Cmd.add('update', update)

  icon = div(img(Icon.path('assist'), 'Assistant', 'filter-clr-text'),
             'mini-icon onfill mini-em',
             { 'data-run': 'assist' })
  Panel.start('mini-panel', icon)
}

// Refresh the assist sidebars for a target view now, without the debounce.
export
function refreshFor
() {
  if (refreshNow)
    Buf.forEach(b => {
                  if (b.mode.key == 'assist')
                    b.views.forEach(v => {
                                      let view

                                      view = target(v)
                                      if (view)
                                        refreshNow(v, view)
                                    })
                })
}

export
function free
() {
  let buf

  Mode.remove('Assist')
  Cmd.remove('assist')
  Cmd.remove('update')
  if (tout) {
    clearTimeout(tout)
    tout = 0
  }
  onCursor.free()
  onFocus.free()
  onSetBuf.free()
  icon.remove()
  buf = Buf.find(b => (b.mode.key == 'assist'))
  buf?.views.forEach(v => v.close())
}
