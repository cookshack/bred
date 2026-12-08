import { append, divCl } from './dom.mjs'

import * as Css from './css.mjs'
import * as Mess from './mess.mjs'
import * as Tab from './tab.mjs'
import * as Pane from './Pane.mjs'
import * as Tron from './tron.mjs'

export
function init
() {
}

export
function add
(tab,
 // { width,
 //   buf,
 //   setBufCb } // (view)
 spec) {
  let f, sm, sep

  function focus
  () {
    let curr

    curr = current(f.tab)
    Css.remove(curr?.el, 'current')
    Css.add(f.el, 'current')
  }

  function handleUp
  (e) {
    e.preventDefault()
    globalThis.onmouseup = null
    globalThis.onmousemove = null
    Css.remove(f.sep, 'down')
  }

  function handleMove
  (e) {
    let rect, change, changeP, width

    function activeFramesRight
    () {
      return tab.framesRight.filter(frame => Css.has(frame.el, 'retracted') == 0).length
    }

    // The top bar's right toggle follows frame1's right edge, which a drag
    // moves, so keep it in step with every width this handler writes.
    function syncMini
    () {
      tab.area.win?.syncDragSpacer?.()
    }

    e.preventDefault()

    rect = f.el.getBoundingClientRect()
    change = e.clientX - rect.right
    if (change == 0)
      return
    changeP = (change / globalThis.innerWidth) * 100
    width = parseFloat(f.el.dataset.width) + changeP

    if (f == tab.frame1) {
      let count

      // grow/shrink frame1, only when something to its right can give way. With
      // every right frame retracted the delta has nowhere to come from, and the
      // frames would shrink proportionally to keep the window filled, so the
      // right edge would resize frameLeft instead. `tab.framesRight` is always
      // an array, so its truthiness says nothing about there being one active.
      count = activeFramesRight()
      if (count) {
        f.el.dataset.width = width
        f.el.style.width = width + '%'
        // shrink/grow frames to the right
        changeP = changeP / count
        tab.framesRight.forEach(fr => {
                                  if (Css.has(fr.el, 'retracted'))
                                    return
                                  width = parseFloat(fr.el.dataset.width) - changeP
                                  fr.el.dataset.width = width
                                  fr.el.style.width = width + '%'
                                })
      }
      syncMini()
      return
    }
    if (f == tab.frameLeft) {
      // grow/shrink frameLeft
      f.el.dataset.width = width
      f.el.style.width = width + '%'
      // shrink/grow frame1
      if (tab.frame1) {
        width = parseFloat(tab.frame1.el.dataset.width) - changeP
        tab.frame1.el.dataset.width = width
        tab.frame1.el.style.width = width + '%'
      }
      syncMini()
      return
    }
    if (tab.framesRight) {
      let count, i

      // skip to after frame: the frames to its right absorb the change, and f
      // must not be counted among them, or it takes the delta and then gives
      // back a share of it.
      for (i = 0; i < tab.framesRight.length; i++)
        if (tab.framesRight[i] == f)
          break
      i += 1
      // count active frames to the right of frame; a retracted one takes
      // nothing, and must not end the drag.
      count = 0
      for (let j = i; j < tab.framesRight.length; j++)
        if (Css.has(tab.framesRight[j].el, 'retracted') == 0)
          count++
      // grow/shrink frame, only when something to its right can give way.
      if (count) {
        f.el.dataset.width = width
        f.el.style.width = width + '%'
        // shrink/grow them
        changeP = changeP / count
        for (let j = i; j < tab.framesRight.length; j++) {
          let fr

          fr = tab.framesRight[j]
          if (Css.has(fr.el, 'retracted'))
            continue
          width = parseFloat(fr.el.dataset.width) - changeP
          fr.el.dataset.width = width
          fr.el.style.width = width + '%'
        }
      }
    }
    syncMini()
  }

  function handleDown
  (e) {
    if (e.button == 0) {
      e.preventDefault()
      globalThis.onmouseup = handleUp
      globalThis.onmousemove = handleMove
      Css.add(f.sep, 'down')
    }
  }

  function save
  () {
    if (f == tab.frameLeft)
      Tron.cmd1('profile.set', [ 'frame', 'frameLeft', Css.has(f.el, 'retracted') ? 0 : 1 ], err => {
                                                                                               if (err)
                                                                                                 Mess.warn('Failed to save state of frameLeft')
                                                                                             })
    else if (f == tab.frameRight)
      Tron.cmd1('profile.set', [ 'frame', 'frameRight', Css.has(f.el, 'retracted') ? 0 : 1 ], err => {
                                                                                                if (err)
                                                                                                  Mess.warn('Failed to save state of frameRight')
                                                                                              })
    else if (tab.framesRight && f == tab.framesRight[1])
      Tron.cmd1('profile.set', [ 'frame', 'frameRight2', Css.has(f.el, 'retracted') ? 0 : 1 ], err => {
                                                                                                 if (err)
                                                                                                   Mess.warn('Failed to save state of frameRight2')
                                                                                               })
    else if (tab.framesRight && f == tab.framesRight[2])
      Tron.cmd1('profile.set', [ 'frame', 'frameRight3', Css.has(f.el, 'retracted') ? 0 : 1 ], err => {
                                                                                                 if (err)
                                                                                                   Mess.warn('Failed to save state of frameRight3')
                                                                                               })
  }

  function retract
  () {
    if (f == tab.frame1)
      return

    if (Css.has(f.el, 'retracted'))
      return

    Css.retract(f.el)
    f.el.style.width = '0%'
    save()
    if ((f == tab.frameLeft)
        || tab.framesRight?.includes(f)) {
      let frame1, ind

      // retract sep of previous frame
      ind = tab.framesRight?.indexOf(f)
      if (ind > 0)
        Css.retract(tab.framesRight[ind - 1].sep)

      // add to frame1
      frame1 = tab.frame1
      if (frame1) {
        let width

        width = parseFloat(frame1.el.dataset.width) + parseFloat(f.el.dataset.width)
        frame1.el.dataset.width = width
        frame1.el.style.width = width + '%'
      }
    }
    updateSepVisibility(tab)
  }

  function expand
  () {
    let width

    if (f == tab.frame1)
      return

    if (Css.has(f.el, 'retracted') == 0)
      return

    Css.expand(f.el)
    width = f.el.dataset.width
    f.el.style.width = parseFloat(width) + '%'
    save()
    if ((f == tab.frameLeft)
        || tab.framesRight?.includes(f)) {
      let frame1, ind

      // retract sep of previous frame
      ind = tab.framesRight?.indexOf(f)
      if (ind > 0)
        Css.expand(tab.framesRight[ind - 1].sep)

      // remove from frame1
      frame1 = tab.frame1
      if (frame1) {
        width = parseFloat(frame1.el.dataset.width) - parseFloat(f.el.dataset.width)
        frame1.el.dataset.width = width
        frame1.el.style.width = width + '%'
      }
    }
    updateSepVisibility(tab)
  }

  spec = spec || {}
  spec.width = spec.width || 25
  sm = divCl('startMarker')
  sep = divCl('framesep', [], { draggable: 'false' })

  f = { panes: [],
        el: divCl('frame',
                  [ sep, sm ],
                  { style: 'width: ' + spec.width + '%;',
                    'data-width': spec.width }),
        sep,
        startMarker: sm,
        //
        get pane
        () {
          return Pane.current(f)
        },
        get tab
        () {
          return tab
        },
        //
        expand,
        focus,
        retract,
        save }

  f.sep.onmousedown = handleDown
  f.sep.onmouseup = handleUp

  append(tab.el, f.el)
  tab.frames.push(f)
  Pane.add(f, spec.buf, undefined, { setBufCb: spec.setBufCb })
  f.focus()

  return f
}

export
function current
(tab) {
  tab = tab || Tab.current()
  if (tab)
    return tab.frames.find(f => Css.has(f.el, 'current'))
  return 0
}

export
function find
(cb) { // (f,i)
  let tab

  tab = Tab.current()
  if (tab)
    return tab.frames.find(cb)
  return 0
}

export
function updateSepVisibility
(tab) {
  let allFrames

  tab = tab || Tab.current()
  if (tab == null)
    return
  allFrames = tab.frames.filter(f => Css.has(f.el, 'retracted') == 0)
  if (allFrames.length == 1)
    allFrames[0].sep.style.display = 'none'
  else
    tab.frames.forEach(f => {
                         if (Css.has(f.el, 'retracted') == 0)
                           f.sep.style.display = ''
                       })
  // expand and retract both end here, and either moves frame1's right edge.
  tab.area.win?.syncDragSpacer?.()
}
