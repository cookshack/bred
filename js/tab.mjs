import { append, divCl, img } from './dom.mjs'

import * as Area from './Area.mjs'
import * as Css from './css.mjs'
import * as Icon from './icon.mjs'
import * as Frame from './frame.mjs'
import * as Mess from './mess.mjs'
import * as Pane from './Pane.mjs'
import * as U from './common-util.mjs'

let lastId

export
function init
() {
  lastId = 0
}

export
function add
(area,
 // { singleFrame,
 //   buf,
 //   setBufCb } // (view)
 spec) {
  let tab, id, frames, elName, elIcon

  // A pane owns its view, so closing a tab closes the views its panes held.
  // `View.close` is what runs the mode's `onClose` (a browse view closes its
  // BrowserView there) and what marks the view not ready and takes its element
  // away. Removing the DOM alone left every view open -- ready, carrying the
  // element it was drawn into, still in `buf.views` -- so `buf.anyView()`
  // returned the editor of a tab that no longer existed, and `Ed.append` wrote
  // into that instead of the pane showing the buffer.
  function closeViews
  () {
    frames.forEach(f => f.panes.forEach(p => p.view?.close()))
  }

  function close
  () {
    let i, next

    if (area.tabs.length <= 1)
      return 1
    i = area.tabs.indexOf(tab)
    if (i < 0)
      Mess.toss('tab missing')
    // The x is on every tab bar, so the tab being closed need not be the
    // current one. Showing a neighbour unconditionally moved the editor to it
    // every time a background tab was closed; only closing the current tab
    // needs a new current tab, and then it is the one next to it.
    if (Css.has(tab.elBar, 'current')) {
      if (i > (area.tabs.length - 2))
        next = area.tabs.at(-2)
      else
        next = area.tabs.at(i + 1)
      next.show()
    }
    // Before the elements go: `View.close` saves the scroll position it reads
    // off them, and a detached element no longer has one.
    closeViews()
    tab.elBar.remove()
    tab.el.remove()
    area.tabs.splice(i, 1)
    return 0
  }

  function pane
  () {
    return Pane.current(Frame.current(tab))
  }

  function setIcon
  (name) {
    let icon

    icon = name || 'blank'
    elIcon.firstElementChild.src = Icon.path(icon)
    elIcon.firstElementChild.alt = U.capitalize(icon)
    return icon
  }

  function show
  () {
    let $current

    $current = current(area)
    if ($current) {
      Css.retract($current.el)
      Css.remove($current.elBar, 'current')
    }
    Css.expand(tab.el)
    Css.add(tab.elBar, 'current')
    // A tab can differ from the one shown before it in which right frames are
    // open, so the top bar's right toggle follows frame1 again.
    area.win?.syncDragSpacer?.()
  }

  spec = spec || {}
  id = ++lastId
  frames = []
  elName = divCl('tabbar-tab-name', 'x')
  elIcon = divCl('tabbar-tab-icon', img('', '', 'filter-clr-text'))
  setIcon('blank')

  tab = { id,
          elBar: divCl('tabbar-tab',
                       [ elIcon,
                         elName,
                         divCl('tabbar-tab-x',
                               img('img/x.svg', 'Close', 'filter-clr-text'),
                               { 'data-run': 'close tab',
                                 'data-tabid': id }) ],
                       { 'data-run': 'switch to tab',
                         'data-id': id }),
          el: divCl('bred-tab'),
          //
          get area
          () {
            return area
          },
          get frame
          () {
            return Frame.current(tab)
          },
          get frames
          () {
            return frames
          },
          //
          set icon
          (name) {
            return setIcon(name)
          },
          set name
          (n) {
            elName.innerText = n; return n
          },
          //
          close,
          pane,
          show }

  area.tabs.push(tab)
  append(area.el, tab.el)
  append(area.tabbar, tab.elBar)
  tab.framesRight = []
  if (spec.singleFrame)
    tab.frame1 = Frame.add(tab, { width: 100, buf: spec.buf, setBufCb: spec.setBufCb })
  else {
    tab.frameLeft = Frame.add(tab)
    tab.frame1 = Frame.add(tab, { buf: spec.buf, setBufCb: spec.setBufCb })
    tab.frameRight = Frame.add(tab)
    tab.framesRight = [ tab.frameRight,
                        Frame.add(tab),
                        Frame.add(tab) ]
  }
  Frame.updateSepVisibility(tab)
  {
    let $current

    // The new tab starts from the layout of the tab it is opened beside, one
    // frame at a time. The three right frames collapse independently: Frame.save
    // keeps frameRight, frameRight2 and frameRight3, bred restores each at
    // start, and 'toggle frame right' leaves the first shown while it retracts
    // the other two. Asking only about `$current.frameRight` and then retracting
    // all three brought the hidden panes back on every new tab, and hid all
    // three when only the first was retracted. `retract` is also what gives the
    // frame's width to frame1, so copying each frame this way leaves the new tab
    // with the source tab's widths.
    $current = current(area)
    if ($current) {
      if ($current.framesRight)
        $current.framesRight.forEach((fr, i) => {
                                       if (Css.has(fr.el, 'retracted'))
                                         tab.framesRight[i]?.retract()
                                     })
      if ($current.frameLeft && Css.has($current.frameLeft.el, 'retracted'))
        tab.frameLeft.retract()
    }
  }
  tab.show()
  Pane.current(tab.frame1).focus()

  return tab
}

export
function get
(area, id) {
  area = area || Area.current()
  id = parseInt(id)
  return area.tabs.find(t => t.id == id)
}

export
function getByIndex
(area, i) {
  area = area || Area.current()
  i = parseInt(i)
  return area.tabs[i]
}

export
function current
(area) {
  let tab

  area = area || Area.current()
  tab = area.tabs.find(t => Css.has(t.elBar, 'current'))
  if (tab)
    return tab
  if (area.tabs.length) {
    // The finder above reads `elBar`, and `show` marks the bar, so the fallback
    // has to mark the same element or it satisfies nothing: it returned tabs[0]
    // while no tab was current, so the next call fell back again and a bar could
    // never be retracted.
    Css.add(area.tabs[0].elBar, 'current')
    return area.tabs[0]
  }
  return 0
}

export
function forEach
(area, cb) {
  area = area || Area.current()
  return area.tabs.forEach(cb)
}

// `every` was exported here with no caller in the tree and none that ever
// existed (`git log --all -S'Tab.every'`). Its sibling `forEach` above has eight
// call sites, so the pair read as a complete walk API while half of it was
// unreachable. Removed rather than given a caller invented for it;
// test/tab-exports.mjs pins that every export here is named by a `Tab.<name>` use.
