import { divCl } from './dom.mjs'

import * as Css from './css.mjs'
import * as Frame from './frame.mjs'
import * as Mess from './mess.mjs'
import * as Pane from './Pane.mjs'
import * as Tab from './tab.mjs'

let lastId

export
function add
(win, name, cssId) {
  let area, id, tabs, tabbar

  // The panes belong to the tabs, and a pane owns its view, so the area going
  // away has to close those views too. `tab.close` does this for one tab; this
  // is the area path, which `Prompt.demand` uses to replace the float area. The
  // markup alone left the view `ready` in `buf.views`, still carrying the
  // element the area took with it, so `buf.anyView()` handed back a view
  // nothing shows and `Ed.append` wrote into it.
  function closeViews
  () {
    tabs.forEach(t => t.frames.forEach(f => f.panes.forEach(p => p.view?.close())))
  }

  function close
  () {
    let i, next

    if (win.areas.length <= 1)
      return 1
    i = win.areas.indexOf(area)
    if (i < 0)
      Mess.toss('area missing')
    if (i > (win.areas.length - 2))
      next = win.areas.at(-2)
    else
      next = win.areas.at(i + 1)
    next.show()
    closeViews()
    area.el.remove()
    win.areas.splice(i, 1)
    return 0
  }

  function pane
  () {
    return Pane.current(Frame.current(Tab.current(area)))
  }

  function show
  () {
    win.currentArea = area
    Css.expand(area.el)
  }

  function hide
  () {
    Css.retract(area.el)
  }

  function setName
  (n) {
    name = n
    area.el.dataset.name = n || ''
    return name
  }

  if (name)
    win.areas.forEach(a => (a.name == name) && Mess.toss('Duplicate name'))

  id = ++lastId
  tabs = []
  tabbar = divCl('tabbar retracted')

  area = { id,
           el: divCl('retracted bred-area ' + (name || ''),
                     tabbar,
                     cssId ? { id: cssId } : {}),
           //
           get name
           () {
             return name
           },
           get tab
           () {
             return Tab.current(area)
           },
           get tabs
           () {
             return tabs
           },
           get tabbar
           () {
             return tabbar
           },
           get win
           () {
             return win
           },
           //
           set name
           (n) {
             return setName(n)
           },
           //
           close,
           hide,
           pane,
           show }

  win.add(area)

  return area
}

lastId = 0
