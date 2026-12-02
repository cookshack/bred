import { BrowserWindow } from 'electron'
import { makeErr } from './main-err.mjs'

export
function onSend
(e, ch, onArgs) {
  let [ method, params ] = onArgs
  let win

  win = BrowserWindow.fromWebContents(e.sender)

  win.webContents.debugger.sendCommand(method, params || {})
    .then(data => e.sender.send(ch, data))
    .catch(err => {
             e.sender.send(ch, makeErr(err))
           })

  return ch
}
