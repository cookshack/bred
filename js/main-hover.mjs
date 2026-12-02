import { BrowserWindow } from 'electron'

export
function onCss
(e, onArgs) {
  let [ fg, bg ] = onArgs
  let win, hover

  win = BrowserWindow.fromWebContents(e.sender)
  hover = win.bred.hover
  hover.fg = fg
  hover.bg = bg
  if (hover.text) {
    let text

    text = hover.text
    hover.off()
    hover.on(text)
  }
}

export
function onOn
(e, onArgs) {
  let [ text ] = onArgs
  let win, hover

  win = BrowserWindow.fromWebContents(e.sender)
  hover = win.bred.hover
  if (hover)
    hover.on(text)
}

export
function onOff
(e) {
  let win

  win = BrowserWindow.fromWebContents(e.sender)
  win.bred?.hover?.off()
}
