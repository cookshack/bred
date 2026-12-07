// The primary selection is the text selected in the window, and any buffer can
// be the one selected: an editor, a dir listing, the message log. Publish it
// from the document selection, not from each editor, or a selection in a div
// buffer never reaches primary at all.
//
// Read the selection when the timer fires, and only while the window still has
// focus. Both follow from how a compositor accepts the write: Mutter ignores a
// primary set_selection from a client that has no keyboard focus, and one whose
// serial is older than the primary it would replace. Chromium records itself as
// the owner before it sends the request, so a write the compositor drops leaves
// Chromium believing it owns primary: it then drops any selection another app
// makes and reads back its own cached text instead (electron/electron#54645).
// A delayed write after focus moved was exactly that.
export
function watch
(doc, publish, delay) {
  let timeout

  function fire
  () {
    timeout = 0
    if (doc.hasFocus()) {
      let str

      str = doc.getSelection()?.toString() || ''
      if (str.length)
        publish(str)
    }
  }

  // A drag changes the selection continuously; publish where it settles.
  function schedule
  () {
    if (timeout)
      clearTimeout(timeout)
    timeout = setTimeout(fire, delay ?? 100)
  }

  doc.addEventListener('selectionchange', schedule)
}
