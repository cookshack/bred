// Scroller end-tracking for code buffers.

export
function atEnd
(w) {
  return Math.abs((w.scrollHeight - Math.ceil(w.scrollTop)) - w.clientHeight) < 10
}

// A jump target is a message the reader can see. A code buffer holds one
// transcript per session in the same scroller -- the main one, plus a tab per
// subagent lane -- and every tab but the shown one is `display: none`. A rect
// inside a display:none subtree is all zeros, so `msgTops` measured those
// messages at `0 - rect.top + scrollTop`, a top far ABOVE the viewport that
// looks like a perfect "previous message". `scrollIntoView` on a hidden element
// does nothing, and the click then only ran its `-= pad`, so the up arrow moved
// the transcript by about a line and stopped: the reported bug. Keep the ones
// with a layout box; `getBoundingClientRect` of a visible element has a
// non-zero width and height.
export
function visibleOnly
(els) {
  return els.filter(el => {
                      let r

                      r = el.getBoundingClientRect()
                      return (r.width > 0) && (r.height > 0)
                    })
}

// Index of the message to jump to when going up from scrollTop: the last one
// strictly above the viewport. -1 means there is none, so scroll to the top.
//
// `tops` carries each message's top in the scroller's scroll coordinates, and a
// message the reader cannot see must not be in it -- `msgTops` filters through
// `visibleOnly` for exactly that reason. Guard the arithmetic here too, because
// a display:none subtree's top is a large negative number that reads as "well
// above the viewport" and would be chosen on every click: `scrollIntoView` on a
// hidden element does nothing, so the click alone then moves the transcript by
// its pad, which is the reported "up arrow moves about one line".
export
function prevMsgIndex
(tops, scrollTop) {
  for (let i = tops.length - 1; i >= 0; i--)
    if ((tops[i] < scrollTop - 1) && (tops[i] >= 0))
      return i
  return -1
}

// Index of the message to jump to when going down from scrollTop: the first one
// at least a pixel below the viewport plus pad (the offset we leave above a
// jumped-to message, so a repeat click keeps stepping instead of re-selecting
// the same one; the pixel absorbs sub-pixel scroll snapping).
// -1 means there is none, or that the one we found can't be aligned with pad
// above it (it's too close to the end), so scroll to the end instead.
// A hidden message's top is negative, so it fails the `>= 0` test for the same
// reason as `prevMsgIndex`.
export
function nextMsgIndex
(tops, scrollTop, pad, max) {
  for (let i = 0; i < tops.length; i++)
    if ((tops[i] > scrollTop + pad + 1) && (tops[i] >= 0))
      return tops[i] - pad >= max ? -1 : i
  return -1
}

// Returns a fn telling whether w should stay pinned to the end. Starts pinned;
// scrolling up unpins, being at the end re-pins. Our own scrolls to the end and
// content growth both keep it pinned.
export
function makeStick
(w) {
  let last, value

  function onScroll
  () {
    let top

    top = w.scrollTop
    if (atEnd(w))
      value = 1
    else if (top < last)
      value = 0
    last = top
  }

  function pinned
  () {
    return value
  }

  last = w.scrollTop
  value = 1
  w.addEventListener('scroll', onScroll)
  return pinned
}
