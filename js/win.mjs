import { append, divCl, divId, divIdCl, img } from './dom.mjs'

import * as Area from './Area.mjs'
import * as Cmd from './cmd.mjs'
import * as Css from './css.mjs'
import * as Cut from './cut.mjs'
import * as Em from './Em.mjs'
import * as Ext from './ext.mjs'
import * as Icon from './icon.mjs'
import * as Menu from './Menu.mjs'
import * as Pane from './Pane.mjs'
import * as Tab from './tab.mjs'
import * as Shell from './shell.mjs'
import * as Tron from './tron.mjs'
import * as Wode from './wode.mjs'

function context0
(buf, name, cmd, spec) {
  let enable, key

  cmd = cmd || name.toLowerCase()
  spec = spec || {}
  // a mode's item list is shared, so do not write the default back onto it
  enable = Object.hasOwn(spec, 'enable') ? spec.enable : 1

  if (Cmd.get(cmd, buf))
    key = Em.seq(cmd, buf) || ''
  else
    enable = 0

  return divCl('bred-context-item onfill' + (enable ? '' : ' disabled'),
               [ name, divCl('bred-context-kb', key) ],
               { 'data-run': cmd })
}

function contextLine
() {
  return divCl('bred-context-line')
}

function appendContextMode
(context, p, target, we) {
  let items

  // context is a list, or a function of the buffer returning a list, so a mode
  // can decide per buffer (and per click, from target) which items apply
  items = typeof p.buf.mode.context == 'function' ? p.buf.mode.context(p.buf, target, we) : p.buf.mode.context
  items?.forEach(item =>
    append(context.el,
           context0(p.buf, item.name || item.cmd, item.cmd, item)))
  if (items?.length)
    append(context.el,
           contextLine())
}

function hasSel
(win, p) {
  if (p.view.ed)
    return p.view.region?.chars > 0
  return win.selection?.toString().length > 0
}

function makeContext
(win) {
  let context

  function contextLineIcons
  () {
    return divCl('bred-context-line-icons',
                 [ divCl('bred-context-icon onfill', '⋀', { 'data-run': 'parent' }),
                   divCl('bred-context-icon onfill', '⟱', { 'data-run': 'bury' }) ])
  }

  function appendRun
  (p, target, we) {
    if (p && (p.view.ed || target?.closest?.('.cm-editor'))) {
      let group

      group = [ context0(p.buf, 'Run This Line In Shell', 'run this line'),
                context0(p.buf, 'Run This Line In Other Pane', 'run this line in other pane') ]
      if (Wode.codeAtCoords(win, we?.e?.clientX, we?.e?.clientY))
        group.push(context0(p.buf, 'Run This Code In Shell', 'run this code in shell'),
                   context0(p.buf, 'Run This Code In Other Pane', 'run this code in other pane'))
      append(context.el, group, contextLine())
    }
  }

  function appendSpell
  (p) {
    if (p)
      append(context.el,
             context0(p.buf, 'Spell Check Word', 'spell check word at click'),
             contextLine())
  }

  function appendStep
  (p) {
    append(context.el,
           context0(p?.buf, 'Inspect Element'),
           context0(p?.buf, 'Dom', 'Dom And Css Right'))
  }

  function addCopy
  (p) {
    let copy, cut, paste

    if (p.view.ed)
      paste = Cut.nth(0)
    if (hasSel(win, p)) {
      copy = 1
      if (p.view.ed)
        cut = 1
    }

    append(context.el,
           context0(p.buf, 'Cut', 0, { enable: cut }),
           context0(p.buf, 'Copy', 0, { enable: copy }),
           context0(p.buf, 'Paste', 0, { enable: paste }),
           contextLine())
  }

  context = { el: divCl('bred-context'),
              // pane the menu was opened on, which need not be the current one
              pane: 0,
              // the element under the click, eg the message a menu item acts on
              target: 0,
              close
              () {
                Css.remove(context.el, 'bred-open')
              },
              open
              (we, cb) { // runs after visible
                let target, p

                context.el.innerHTML = ''

                target = win.document.elementFromPoint(we.e.clientX, we.e.clientY)
                p = Pane.holding(target) // FIX uses current win
                // commands run from the menu act on this pane's buffer, not on
                // whatever pane happens to be current when the item is clicked
                context.pane = p
                context.target = target
                if (p && (p.buf?.fileType == 'file'))
                  Shell.runToString(p.dir, 'git', [ 'ls-files', '--error-unmatch', p.buf.path ], false, (str, code) => {
                    if (code == 0)
                      append(context.el,
                             context0(p.buf, 'Annotate', 'Vc Annotate'),
                             contextLine())
                    p && appendContextMode(context, p, target, we)
                    p && append(context.el,
                                contextLineIcons(),
                                contextLine())
                    p && addCopy(p)
                    appendSpell(p)
                    appendRun(p, target, we)
                    if (Ext.get('hex'))
                      append(context.el,
                             context0(p.buf, 'Hex'),
                             contextLine())
                    appendStep(p)
                    Css.add(context.el, 'bred-open')
                    cb && cb()
                  })
                else {
                  p && appendContextMode(context, p, target, we)
                  p && append(context.el,
                              contextLineIcons(),
                              contextLine())
                  p && addCopy(p)
                  appendSpell(p)
                  appendRun(p, target, we)
                  appendStep(p)
                  Css.add(context.el, 'bred-open')
                  cb && cb()
                }
              } }

  return context
}

function id
() {
  let ident

  ident = shared().win.id
  shared().win.id = ident + 1
  return ident
}

export
function add
(window, spec) { // { devtools, initCss }
  let win, ident
  let areas, context, main, menu
  let diag, dragSpacer, echo, el, outer, frameToggleL, frameToggleR, menuI, hover, mini, tip, winMinimize, winMaximize, winClose

  function addArea
  (area) {
    areas.push(area)
    append(el, area.el)
  }

  function frame1
  () {
    return areas.find(a => Css.has(a.el, 'bred-main'))?.tab?.frame1
  }

  // The right toggle sits immediately left of the drag spacer, and the spacer's
  // right edge is fixed by the three window controls after it. So setting the
  // spacer to the gap between its own right edge and frame1's puts the toggle's
  // right edge on frame1's -- the frame boundary the sidebar starts at. When no
  // right frame is open frame1 reaches the window's right edge, the gap is not
  // positive, and the CSS width comes back.
  function syncDragSpacer
  () {
    let f, w

    f = frame1()
    if (f == null)
      return
    w = dragSpacer.getBoundingClientRect().right - f.el.getBoundingClientRect().right
    dragSpacer.style.width = w > 0 ? w + 'px' : ''
  }

  ident = id()

  spec = spec || {}
  areas = []
  diag = divCl('bred-diag')
  echo = divIdCl('echo', 'mini-echo mini-em', [], { 'data-run': 'messages' })
  el = divCl('bred-areas')

  frameToggleL = divCl('mini-frame mini-icon onfill mini-frame-open mini-frame-left',
                       img('img/open.svg', 'Open', 'filter-clr-text'),
                       { 'data-run': 'toggle frame left' })

  frameToggleR = divCl('mini-frame mini-icon onfill mini-frame-open',
                       img('img/open.svg', 'Open', 'filter-clr-text'),
                       { 'data-run': 'toggle frame right' })

  winMinimize = divCl('mini-icon win-control onfill',
                      img('img/minimize.svg', 'Minimize', 'filter-clr-text'),
                      { 'data-run': 'minimize' })

  // No rule ever named `win-maximize`, and nothing reads it back: the control
  // gets its size from `.mini-icon` and its padding and hover from `.win-control`,
  // exactly like the minimize and close controls beside it.
  winMaximize = divCl('mini-icon win-control onfill',
                      img('img/toggle-maximize.svg', 'Maximize', 'filter-clr-text'),
                      { 'data-run': 'toggle maximize' })

  Tron.on('win.maximized', () => {
                             winMaximize.innerHTML = ''
                             winMaximize.appendChild(img('img/toggle-maximize.svg', 'Restore', 'filter-clr-text'))
                           })

  Tron.on('win.normal', () => {
                          winMaximize.innerHTML = ''
                          winMaximize.appendChild(img('img/toggle-maximize.svg', 'Maximize', 'filter-clr-text'))
                        })

  winClose = divCl('mini-icon win-control onfill',
                   img('img/x.svg', 'Close', 'filter-clr-text'),
                   { 'data-run': 'close window' })

  menuI = divCl('mini-frame mini-icon onfill',
                img(Icon.path('menu'), 'Menu', 'filter-clr-text'),
                { 'data-run': 'toggle menu' })

  hover = divCl('bred-hover')

  dragSpacer = divCl('mini-drag-spacer')
  mini = divIdCl('mini', 'top',
                 [ divIdCl('mini-panel-l', 'mini-panel', frameToggleL),
                   echo,
                   divIdCl('mini-execute', 'mini-execute mini-em', [], { 'data-run': 'execute' }),
                   divIdCl('mini-panel',
                           'mini-panel',
                           [ divCl('mini-icon onfill',
                                   img('img/split.svg', 'Split', 'filter-clr-text'),
                                   { 'data-run': 'easy split' }),
                             divCl('mini-icon onfill',
                                   img(Icon.path('welcome'), 'Welcome', 'filter-clr-text'),
                                   { 'data-run': 'welcome' }),
                             divCl('bred-add-tab onfill',
                                   img('img/plus.svg', 'Add Tab', 'filter-clr-text'),
                                   { 'data-run': 'add tab' }),
                             divCl('bred-restart onfill',
                                   img('img/restart.svg', 'Restart', 'filter-clr-text'),
                                   { 'data-run': 'restart' }),
                             menuI,
                             frameToggleR,
                             dragSpacer,
                             winMinimize,
                             winMaximize,
                             winClose ]) ])
  outer = divId('outer')
  tip = divCl('bred-tip')

  win = { id: ident,
          //
          get areas
          () {
            return areas
          },
          get body
          () {
            return window.document.body
          },
          get context
          () {
            return context
          },
          get diag
          () {
            return diag
          },
          get document
          () {
            return window.document
          },
          get echo
          () {
            return echo
          },
          get el
          () {
            return el
          },
          get frameToggleL
          () {
            return frameToggleL
          },
          get frameToggleR
          () {
            return frameToggleR
          },
          get hover
          () {
            return hover
          },
          get main
          () {
            return main
          },
          get menu
          () {
            return menu
          },
          get mini
          () {
            return mini
          },
          get outer
          () {
            return outer
          },
          get parent
          () {
            return spec.parent
          },
          get frame1
          () {
            return frame1()
          },
          get selection
          () {
            return window.getSelection()
          },
          get tip
          () {
            return tip
          },
          get window
          () {
            return window
          },
          //
          add: addArea,
          syncDragSpacer }

  context = makeContext(win)
  menu = Menu.make(win)

  append(win.body, win.outer)
  shared().win.wins.push(win)
  window.bredWin = win

  {
    let area

    // top
    area = Area.add(win, 'bred-top')

    append(area.el,
           [ win.menu.el,
             win.mini ])
    area.show()

    // hover
    area = Area.add(win, 'bred-hoverW')
    Css.hide(hover)
    append(area.el, hover)
    area.show()

    // diagnosis
    area = Area.add(win, 'bred-diag-w')
    Css.hide(diag)
    append(diag, divCl('bred-diag-icon',
                       img(Icon.path('diagnostic'), 'Diagnostic', 'filter-clr-text')))
    append(diag, divCl('bred-diag-text-w',
                       [ divCl('bred-diag-text'),
                         divCl('bred-diag-source') ]))
    append(area.el, diag)
    area.show()

    // tooltip
    area = Area.add(win, 'bred-tip-w')
    Css.hide(tip)
    append(tip, divCl('bred-tip-icon',
                      img(Icon.path('diagnostic'), 'Tip', 'filter-clr-text')))
    append(tip, divCl('bred-tip-text-w',
                      [ divCl('bred-tip-text'),
                        divCl('bred-tip-source') ]))
    append(area.el, tip)
    area.show()

    // main
    main = Area.add(win, 'bred-main')
    main.show()
    Tab.add(main)

    append(outer,
           context.el,
           el)
  }

  window.document?.defaultView?.addEventListener?.('resize', syncDragSpacer)

  return win
}

export
function current
() {
  return globalThis.bredWin
}

export
function forEach
(cb) {
  return shared().win.wins.forEach(cb)
}

export
function root
() {
  return globalThis.opener ? 0 : 1
}

export
function shared
() {
  return globalThis.bred._shared()
}

export
function init
() {
  if (root())
    shared().win = { wins: [],
                     id: 1 }
}
