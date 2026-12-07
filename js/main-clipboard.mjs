export
async function writeClipboard
(clipboard, text, selection, spec) {
  if (selection) {
    // A main-process selection write on Wayland has no input serial. Chromium
    // records itself as the owner before it looks for one, never sends
    // set_selection, then drops every selection another app makes and reads
    // back its own cached text instead (electron/electron#54645). Middle-click
    // paste pastes Bred's own last selection, however old, until Bred makes a
    // write the compositor accepts. Leave primary to Chromium on Wayland: it
    // publishes the DOM selection itself, off a real input event and its serial.
    // Skip the write entirely; do not fall back to the normal clipboard.
    if (spec?.wayland)
      return
    if (clipboard.selection)
      return clipboard.selection.writeText(text)
  }
  return clipboard.writeText(text)
}

export
async function readClipboard
(clipboard) {
  return clipboard.readText()
}
