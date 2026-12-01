// A DOM scrollbar for a scroll container.
//
// The native scrollbar is hidden by adding bred-has-scrollbar to the scroller;
// that class also reserves the gutter with padding, so hiding causes no reflow.
// The bar is appended to the scroller's parent, so it does not scroll with
// content and is not clipped.
//
// A view may have a vertical bar, a horizontal one, or both. The vertical bar
// has arrow buttons and is always visible, and is what an editor's scroller
// gets. The horizontal one -- div views only, see js/view.mjs -- is a bare
// transparent track and thumb that overlays the bottom of the content instead
// of taking a gutter, so it reflows nothing, and its thumb is drawn only while
// the pointer is inside the bar.

import * as Css from './css.mjs'
import { append, divCl } from './dom.mjs'

let minThumb, fallbackSize, fallbackSizeH

minThumb = 18
fallbackSize = 14
fallbackSizeH = 12

function cssSize
(name, fallback) {
  let root, s

  // A view's ready timeout can fire after its window is gone (a closed
  // window, or a test that restored the DOM globals), and there is no
  // computed style to read then.
  if ((globalThis.getComputedStyle == undefined) || (globalThis.document == undefined))
    return fallback
  root = globalThis.document.documentElement
  s = parseFloat(globalThis.getComputedStyle(root).getPropertyValue(name))
  if (Number.isFinite(s) && (s > 0))
    return s
  return fallback
}

function scrollbarSize
() {
  return cssSize('--scrollbar-size', fallbackSize)
}

function scrollbarSizeH
() {
  return cssSize('--scrollbar-size-h', fallbackSizeH)
}

// Pure geometry, so it can be tested without a browser.
export
function thumbFor
(scrollTop, scrollHeight, clientHeight, trackHeight) {
  let hidden, maxScroll, thumbHeight, top

  if (scrollHeight <= clientHeight)
    return { hidden: 1, height: trackHeight, top: 0 }

  hidden = 0
  maxScroll = scrollHeight - clientHeight
  thumbHeight = Math.min(Math.max(minThumb, (trackHeight * clientHeight) / scrollHeight),
                         trackHeight)
  if (maxScroll)
    top = (scrollTop / maxScroll) * (trackHeight - thumbHeight)
  else
    top = 0
  return { hidden, height: thumbHeight, top }
}

export
function scrollForThumb
(thumbTop, trackHeight, thumbHeight, scrollHeight, clientHeight) {
  let maxScroll, room

  maxScroll = scrollHeight - clientHeight
  room = trackHeight - thumbHeight
  if (room <= 0)
    return 0
  return (thumbTop / room) * maxScroll
}

// The scroller properties and the classes one axis uses, so the shared code
// below says `ax.pos` rather than asking which axis it is each time.
function axisFor
(key) {
  if (key == 'x')
    return { key,
             pos: 'scrollLeft',
             scrollSize: 'scrollWidth',
             clientSize: 'clientWidth',
             coord: 'clientX',
             bar: 'bred-scrollbar-h',
             track: 'bred-scrollbar-h-track',
             thumb: 'bred-scrollbar-h-thumb',
             hasClass: 'bred-has-scrollbar-x',
             start: 'bred-scrollbar-left',
             end: 'bred-scrollbar-right',
             startDbl: 'bred-scrollbar-left-dbl',
             endDbl: 'bred-scrollbar-right-dbl',
             size: scrollbarSizeH() }
  return { key,
           pos: 'scrollTop',
           scrollSize: 'scrollHeight',
           clientSize: 'clientHeight',
           coord: 'clientY',
           bar: 'bred-scrollbar',
           track: 'bred-scrollbar-track',
           thumb: 'bred-scrollbar-thumb',
           hasClass: 'bred-has-scrollbar',
           start: 'bred-scrollbar-up',
           end: 'bred-scrollbar-down',
           startDbl: 'bred-scrollbar-up-dbl',
           endDbl: 'bred-scrollbar-down-dbl',
           size: scrollbarSize() }
}

// A view cloned from another carries the source view's bars, which remember the
// source pane's geometry. The host owns one bar per axis, so drop stale copies
// of this axis only: the other axis' bar is live and must stay.
function removeBars
(host, ax) {
  let el, next

  for (el = host.firstElementChild; el; el = next) {
    next = el.nextElementSibling
    if (Css.has(el, ax.bar))
      el.remove()
  }
}

function hasBars
(host) {
  let el, next

  for (el = host.firstElementChild; el; el = next) {
    next = el.nextElementSibling
    if (Css.has(el, 'bred-scrollbar') || Css.has(el, 'bred-scrollbar-h'))
      return 1
  }
  return 0
}

export
function make
(scroller, opts) {
  let host, bars, bindings, rafId, ro, mo, observe, axes, gutter

  function stop
  (e) {
    if (opts.onInteract && (e.button == 0))
      opts.onInteract()
    e.preventDefault()
    e.stopPropagation()
  }

  // Only the primary button: leave the right button for the context menu.
  function stopLeft
  (e) {
    if (e.button == 0)
      stop(e)
  }

  function stopMiddle
  (e) {
    if (e.button == 1)
      stop(e)
  }

  function bind
  (el, ev, fn) {
    el.addEventListener(ev, fn)
    bindings.push([ el, ev, fn ])
  }

  function render
  () {
    let i

    for (i = 0; i < bars.length; i++)
      bars[ i ].render()
  }

  function schedule
  () {
    if (rafId)
      return
    rafId = globalThis.requestAnimationFrame(() => {
                                               rafId = 0
                                               render()
                                             })
  }

  function destroy
  () {
    let i

    if (rafId)
      globalThis.cancelAnimationFrame(rafId)
    if (ro)
      ro.disconnect()
    if (mo)
      mo.disconnect()
    for (i = 0; i < bindings.length; i++)
      bindings[ i ][ 0 ].removeEventListener(bindings[ i ][ 1 ], bindings[ i ][ 2 ])
    for (i = 0; i < bars.length; i++) {
      Css.remove(scroller, bars[ i ].hasClass)
      bars[ i ].el.remove()
    }
    if (hasBars(host) == 0)
      Css.remove(host, 'bred-scrollbar-host')
  }

  function buildBar
  (ax) {
    let bar, track, thumb, startDblBtn, startBtn, endBtn, endDblBtn,
        scrollSize, clientSize, thumbSize, drag, barRect

    function measure
    () {
      scrollSize = scroller[ ax.scrollSize ]
      clientSize = scroller[ ax.clientSize ]
    }

    // The length the thumb travels along. The vertical bar gives up a button
    // at each end and a double-arrow beyond that; the horizontal one stops
    // short of the vertical bar's gutter and gives up the same four buttons.
    function trackLength
    () {
      if (ax.key == 'x')
        return clientSize - gutter - (4 * ax.size)
      return clientSize - (4 * ax.size)
    }

    // Where the strip is, in client coordinates -- what a pointer event
    // reports -- rather than host-relative like the styles set below.
    function clientRect
    (hrect) {
      let srect

      srect = scroller.getBoundingClientRect()
      if (ax.key == 'x') {
        let bottom

        // An overlay bar belongs at the bottom of what the reader can see. A
        // scroller whose height is min-content (dir, messages) can be taller
        // than its host, and then the host's bottom is the visible edge; a host
        // with no layout yet says nothing, so its answer is ignored.
        bottom = srect.top + scroller.clientTop + scroller.clientHeight
        if (host.clientHeight > 0)
          bottom = Math.min(bottom, hrect.top + host.clientTop + host.clientHeight)
        return { left: srect.left + scroller.clientLeft,
                 top: bottom - ax.size,
                 right: srect.left + scroller.clientLeft + clientSize - gutter,
                 bottom,
                 width: clientSize - gutter,
                 height: ax.size }
      }
      return { left: srect.left + scroller.clientLeft + scroller.clientWidth - ax.size,
               top: srect.top + scroller.clientTop,
               right: srect.left + scroller.clientLeft + scroller.clientWidth,
               bottom: srect.top + scroller.clientTop + clientSize,
               width: ax.size,
               height: clientSize }
    }

    function layout
    () {
      let hrect, rect

      hrect = host.getBoundingClientRect()
      rect = clientRect(hrect)
      // The styles are relative to the host; the rect is in client coordinates.
      bar.style.left = (rect.left - (hrect.left + host.clientLeft)) + 'px'
      bar.style.top = (rect.top - (hrect.top + host.clientTop)) + 'px'
      bar.style.width = rect.width + 'px'
      bar.style.height = rect.height + 'px'
      barRect = rect
    }

    function render1
    () {
      let info

      measure()
      if ((clientSize <= 0) || (scrollSize <= clientSize)) {
        Css.add(bar, 'bred-scrollbar-hidden')
        Css.remove(bar, 'bred-scrollbar-hover')
        return
      }

      Css.remove(bar, 'bred-scrollbar-hidden')
      layout()
      info = thumbFor(scroller[ ax.pos ], scrollSize, clientSize, trackLength())
      thumbSize = info.height
      if (ax.key == 'x') {
        thumb.style.width = info.height + 'px'
        thumb.style.transform = 'translateX(' + info.top + 'px)'
      }
      else {
        thumb.style.height = info.height + 'px'
        thumb.style.transform = 'translateY(' + info.top + 'px)'
      }
    }

    function updateHover
    (e) {
      if (drag)
        Css.add(bar, 'bred-scrollbar-hover')
      else if (Css.has(bar, 'bred-scrollbar-hidden'))
        Css.remove(bar, 'bred-scrollbar-hover')
      else if (barRect)
        // The strip's rect, from the geometry layout() just set: the bar is
        // pointer-transparent and may not be laid out where it should be.
        if ((e.clientX >= barRect.left) && (e.clientX <= barRect.right)
            && (e.clientY >= barRect.top) && (e.clientY <= barRect.bottom))
          Css.add(bar, 'bred-scrollbar-hover')
        else
          Css.remove(bar, 'bred-scrollbar-hover')
    }

    function onLeave
    () {
      if (drag == null)
        Css.remove(bar, 'bred-scrollbar-hover')
    }

    function lineStep
    () {
      let v

      if (typeof opts.lineHeight == 'function')
        v = opts.lineHeight()
      else
        v = opts.lineHeight
      if (Number.isFinite(v) && (v > 0))
        return v
      return Math.round(ax.size * 1.4)
    }

    function onStart
    () {
      scroller[ ax.pos ] -= lineStep()
    }

    function onEnd
    () {
      scroller[ ax.pos ] += lineStep()
    }

    // The vertical double arrows move the point to the buffer's ends, which is
    // what the view's callbacks do. A horizontal scroll has no such point, so
    // its double arrows travel the scroll itself to either end.
    function onStartDouble
    () {
      if (ax.key == 'x')
        scroller.scrollLeft = 0
      else if (opts.onUpDbl)
        opts.onUpDbl()
    }

    function onEndDouble
    () {
      if (ax.key == 'x')
        scroller.scrollLeft = scrollSize - clientSize
      else if (opts.onDownDbl)
        opts.onDownDbl()
    }

    function onTrackDown
    (e) {
      let rect, at

      if (e.button)
        return
      stop(e)
      rect = track.getBoundingClientRect()
      if (ax.key == 'x')
        at = (e.clientX - rect.left) - (thumbSize / 2)
      else
        at = (e.clientY - rect.top) - (thumbSize / 2)
      scroller[ ax.pos ] = scrollForThumb(at, trackLength(), thumbSize, scrollSize, clientSize)
    }

    function onThumbDown
    (e) {
      if (e.button)
        return
      stop(e)
      drag = { at: e[ ax.coord ], pos: scroller[ ax.pos ] }
      if (thumb.setPointerCapture)
        thumb.setPointerCapture(e.pointerId)
    }

    function onThumbMove
    (e) {
      let room

      if (drag == null)
        return
      room = trackLength() - thumbSize
      if (room > 0) {
        let d, maxScroll, pos

        d = e[ ax.coord ] - drag.at
        maxScroll = scrollSize - clientSize
        pos = drag.pos + ((d / room) * maxScroll)
        scroller[ ax.pos ] = pos
      }
    }

    function onThumbUp
    (e) {
      if (drag == null)
        return
      drag = null
      if (thumb.releasePointerCapture)
        thumb.releasePointerCapture(e.pointerId)
      Css.remove(bar, 'bred-scrollbar-hover')
    }

    function onWheel
    (e) {
      if (ax.key == 'x')
        scroller.scrollLeft += (e.deltaX || e.deltaY)
      else
        scroller.scrollTop += e.deltaY
    }

    thumb = divCl(ax.thumb)
    track = divCl(ax.track, [ thumb ])
    startDblBtn = divCl('bred-scrollbar-btn ' + ax.startDbl)
    startBtn = divCl('bred-scrollbar-btn ' + ax.start)
    endBtn = divCl('bred-scrollbar-btn ' + ax.end)
    endDblBtn = divCl('bred-scrollbar-btn ' + ax.endDbl)
    bar = divCl(ax.bar, [ startDblBtn, startBtn, track, endBtn, endDblBtn ])

    bind(bar, 'mousedown', stopLeft)
    bind(bar, 'click', stop)
    bind(bar, 'auxclick', stopMiddle)
    bind(bar, 'dblclick', stop)

    bind(track, 'pointerdown', onTrackDown)
    bind(thumb, 'pointerdown', onThumbDown)
    bind(thumb, 'pointermove', onThumbMove)
    bind(thumb, 'pointerup', onThumbUp)
    bind(thumb, 'pointercancel', onThumbUp)

    bind(bar, 'wheel', onWheel)

    bind(startDblBtn, 'click', onStartDouble)
    bind(startBtn, 'click', onStart)
    bind(endBtn, 'click', onEnd)
    bind(endDblBtn, 'click', onEndDouble)

    if (ax.key == 'x') {
      // The bar is pointer-transparent so content under it stays reachable;
      // this is what notices the pointer entering the strip, which is what
      // gives the bar pointer events and draws the thumb.
      bind(host, 'pointermove', updateHover)
      bind(host, 'pointerleave', onLeave)
    }

    return { el: bar, hasClass: ax.hasClass, render: render1 }
  }

  opts = opts || {}
  bindings = []
  bars = []
  rafId = 0
  // Vertical first, so `el` is always the vertical bar when the view has one.
  axes = []
  if ((opts.axes || 'y').indexOf('y') >= 0)
    axes.push(axisFor('y'))
  if ((opts.axes || 'y').indexOf('x') >= 0)
    axes.push(axisFor('x'))
  // The vertical bar reserves a gutter, so the horizontal one ends there.
  // Without a vertical bar there is no gutter to leave, and the horizontal
  // strip runs the full width.
  gutter = axes[ 0 ].key == 'y' ? scrollbarSize() : 0
  host = opts.host || scroller.parentElement
  observe = [ scroller, scroller.parentElement ]
  if (opts.content)
    observe.push(opts.content)

  axes.forEach(ax => {
                 removeBars(host, ax)
                 bars.push(buildBar(ax))
               })
  Css.add(host, 'bred-scrollbar-host')
  bars.forEach(b => {
                 Css.add(scroller, b.hasClass)
                 append(host, b.el)
               })

  bind(scroller, 'scroll', schedule)

  ro = new globalThis.ResizeObserver(schedule)
  observe.forEach(el => el && ro.observe(el))

  // CodeMirror measures its content a frame or so after the view exists, and
  // changes it as you type, so watch the scroller subtree as well as its size.
  mo = new globalThis.MutationObserver(schedule)
  mo.observe(scroller, { childList: 1, subtree: 1 })

  render()
  schedule()

  return { update: schedule,
           render,
           destroy,
           get el
           () {
             return bars[ 0 ].el
           },
           get elH
           () {
             return bars[ 1 ] ? bars[ 1 ].el : null
           } }
}
