import { app, clipboard as Clipboard, BrowserWindow, ipcMain, Menu /*, net, protocol*/, WebContentsView } from 'electron'
import * as Browse from './main-browse.mjs'
import CheckDeps from '../lib/check-dependencies.cjs'
import * as Chmod from './main-chmod.mjs'
import * as Clip from './main-clipboard.mjs'
import * as Dir from './main-dir.mjs'
import * as Ext from './main-ext.mjs'
import * as MainFile from './main-file.mjs'
import * as Files from './main-files.mjs'
import * as Hover from './main-hover.mjs'
import { log } from './main-log.mjs'
import * as Log from './main-log.mjs'
import * as Lsp from './main-lsp.mjs'
import { makeErr } from './main-err.mjs'
import Net from 'node:net'
import * as NetWatch from './main-net.mjs'
import Os from 'node:os'
import Path from 'node:path'
import * as Peer from './main-peer.mjs'
import * as Platform from './main-platform.mjs'
import Process from 'node:process'
import * as Profile from './main-profile.mjs'
import * as Project from './main-project.mjs'
import * as Code from './main-code.mjs'
import fs from 'node:fs'
import * as Shell from './main-shell.mjs'
import * as Step from './main-step.mjs'
import * as WindowState from './main-window-state.mjs'
import Util from 'node:util'
import { spawn, spawnSync } from 'node:child_process'
import * as Commander from 'commander'

let version, options, dirUserData, shell, lastClipWrite, _win, logWindow, logBuffer, platformHint, logFile

function onUncaughtException
(err) {
  console.log(err.message)
  try {
    if (_win && (_win.isDestroyed() == 0))
      _win.webContents.send('thrown', makeErr(err))
  }
  catch {
  }
}

Process.on('uncaughtException', onUncaughtException)

function cmdDevtoolsClose
(e) {
  let win

  win = BrowserWindow.fromWebContents(e.sender)
  if (win.isDevToolsOpened()) {
    win.webContents.closeDevTools()
    return { open: 0 }
  }
  return { open: 0 }
}

function cmdDevtoolsToggle
(e) {
  let win

  win = BrowserWindow.fromWebContents(e.sender)
  if (win.isDevToolsOpened()) {
    win.webContents.closeDevTools()
    return { open: 0 }
  }
  win.webContents.openDevTools({ activate: 0, // keeps main focus when detached
                                 title: 'Developer Tools - Bred' })
  return { open: 1 }
}

async function cmdClipSelect
(e, ch, onArgs) {
  let [ text ] = onArgs

  await Clip.writeClipboard(Clipboard, text, 1)
  return {}
}

async function cmdClipWrite
(e, ch, onArgs) {
  let [ text ] = onArgs

  lastClipWrite = text
  await Clip.writeClipboard(Clipboard, text, 0)
  return {}
}

function cmdTestThrow
() {
  setTimeout(() => {
               throw new Error ('test err')
             })
  return {}
}

// `~/.secrets/bred.json`, for values that must not be in a file the rest of the
// machine can read. Bred is edited in a checkout that agents and extensions can
// read; an init extension that hard-codes a token puts it in front of every one
// of them. The keys are option names (`core.vc.github.token`), and the renderer
// applies them with `Opt.apply`, which does not write them into the profile.
//
// The file is the user's: usually a symlink into a private checkout. Bred only
// reads it, never creates it, and a missing one is the ordinary case -- no
// skeleton, no message. It is resolved from `home` rather than userData so it
// follows the user rather than the machine.
//
// An unparseable file is reported without its contents, because the message ends
// up in a buffer.
function secretsFile
(home) {
  return (home == undefined) ? 0 : Path.join(home, '.secrets', 'bred.json')
}

function readSecrets
(home) {
  let file

  file = secretsFile(home)
  if (file == 0)
    return 0
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  }
  catch (err) {
    // Missing is normal; a file that exists and cannot be parsed is not, and the
    // reason is worth a line (the contents are never logged).
    if ((err.code == 'ENOENT') == 0)
      log(file + ': ' + err.message)
    return 0
  }
}

function onPaths
(e) {
  let home, user, win, frame

  frame = Profile.stores.frame

  win = BrowserWindow.fromWebContents(e.sender)

  try {
    home = app.getPath('home')
  }
  catch (err) {
    console.warn('failed to get home: ' + err.message)
  }
  try {
    user = app.getPath('userData')
  }
  catch (err) {
    console.warn('failed to get userData: ' + err.message)
  }
  return { home,
           app: app.getAppPath(),
           user,
           secrets: readSecrets(home),
           secretsFile: secretsFile(home),
           cwd: Process.cwd(),
           shell,
           profile: Profile.name(),
           // The old `init.js` was evaluated by the main process; `ext/init` is an
           // ordinary extension now, so the renderer only needs to know whether
           // this run wants it.
           skipInit: options.skipInit ? 1 : 0,
           //
           backend: options.backend,
           devtools: { open: win.webContents.isDevToolsOpened() ? 1 : 0 },
           frames: { left: frame.get('frameLeft'),
                     right: frame.get('frameRight'),
                     right2: frame.get('frameRight2'),
                     right3: frame.get('frameRight3') },
           //
           os: Os.type(),
           version: { bred: version,
                      // Both are per run or per window: the renderer is the one
                      // drawing this table, and a second window has its own.
                      pid: Process.pid,
                      rendererPid: e.sender.getOSProcessId(),
                      node: Process.versions.node,
                      electron: Process.versions.electron,
                      chrome: Process.versions.chrome,
                      v8: Process.versions.v8,
                      display: Platform.display(Process.env,
                                                app.commandLine.getSwitchValue('ozone-platform')) } }
}

async function wrapOn
(e, ch, onArgs, cb) {
  setTimeout(async () => {
               try {
                 await cb(e, ch, onArgs, { shell })
               }
               catch (err) {
                 try {
                   e.sender.send(ch, makeErr(err))
                 }
                 catch (err2) {
                   log('wrapOn: ' + err2.message)
                 }
               }
             })
  return ch
}

function saveMainWindowState
() {
  try {
    if (_win) {
      Profile.stores.state.set('isDevToolsOpened', _win.webContents.isDevToolsOpened())
      WindowState.saveWindowState(_win, Profile.stores.state)
    }
  }
  catch (err) {
    log('ERR save main window state: ' + err.message)
  }
}

async function quit
() {
  try {
    saveMainWindowState()
    await Code.closeAll()
    app.quit()
  }
  catch (err) {
    console.log(err.message)
    _win.webContents.send('thrown', makeErr(err))
  }
}

async function relaunch
() {
  // Would be neater, but relaunched process always has "no new privileges" set, preventing it from running sudo.
  //app.relaunch()
  //quit()

  try {
    fs.writeFileSync('/tmp/bred-' + Process.env.BRED_SCRIPT_PID + '-relaunch', '1', {})
  }
  catch (err) {
    console.log(err.message)
  }
  try {
    saveMainWindowState()
    await Code.closeAll()
    app.exit(7)
  }
  catch (err) {
    console.log(err.message)
    _win.webContents.send('thrown', makeErr(err))
  }
}

async function onAcmd
(e, name, args) {
  if (name == 'code.close')
    return Code.onClose(e, args)

  if (name == 'code.diag')
    return Code.onDiag(e, args)

  if (name == 'code.searchSessions')
    return Code.onSearchSessions(e, args)

  if (name == 'code.listSessions')
    return Code.onListSessions(e, args)

  if (name == 'code.usage')
    return Code.onUsage(e, args)

  if (name == 'code.mounts')
    return Code.onMounts(e, args)

  // Renderer-side diagnostics (console.debug never reaches the logfile).
  if (name == 'log') {
    Log.d(args[0])
    return {}
  }

  if (name == 'browse.back')
    return Browse.onBack(e, args)

  if (name == 'browse.close')
    return Browse.onClose(e, args)

  if (name == 'browse.pass')
    return Browse.onPass(e, args)

  if (name == 'browse.reload')
    return Browse.onReload(e, args)

  if (name == 'browse.reopen')
    return Browse.onReopen(e, args)

  if (name == 'browse.zoom')
    return Browse.onZoom(e, args)

  if (name == 'file.save.tmp')
    return MainFile.onSaveTmp(e, args)

  if (name == 'hover.css')
    return Hover.onCss(e, args)

  if (name == 'hover.on')
    return Hover.onOn(e, args)

  if (name == 'hover.off')
    return Hover.onOff(e, args)

  if (name == 'peer.get')
    return Peer.onGet(e, args)

  if (name == 'peer.psn.line')
    return Peer.onPsnLine(e, args)

  if (name == 'peer.psn.lineNext')
    return Peer.onPsnLineNext(e, args)

  if (name == 'peer.push')
    return Peer.onPush(e, args)

  if (name == 'peer.unpull')
    return Peer.onUnpull(e, args)

  if (name == 'profile.hist.add')
    return Profile.onHistAdd(e, args)

  if (name == 'profile.hist.get')
    return Profile.onHistGet(e, args)

  if (name == 'profile.hist.suggest')
    return Profile.onHistSuggest(e, args)

  if (name == 'profile.prompt.add')
    return Profile.onPromptAdd(e, args)

  if (name == 'profile.prompt.load')
    return Profile.onPromptLoad(e, args)

  if (name == 'project.root')
    return Project.onRoot(e, args)

  return { err: { message: 'onAcmd: Missing: ' + name } }
}

let onCmdCount

onCmdCount = 0

function onCmdCh
(ch, e, name, args) {
  let win

  win = BrowserWindow.fromWebContents(e.sender)

  if (name == 'browse.open')
    return wrapOn(e, ch, args, Browse.onOpen)

  if (name == 'profile.get')
    return Profile.onGet(e, args[0], args[1])

  if (name == 'profile.load')
    return wrapOn(e, ch, args, Profile.onLoad)

  if (name == 'profile.set')
    return Profile.onSet(e, args[0], args[1], args[2])

  if (name == 'dir.get')
    return wrapOn(e, ch, args, Dir.onGet)

  if (name == 'dir.make')
    return wrapOn(e, ch, args, Dir.onMake)

  if (name == 'dir.rm')
    return wrapOn(e, ch, args, Dir.onRm)

  if (name == 'dir.watch')
    return wrapOn(e, ch, args, Dir.onWatch)

  if (name == 'dir.unwatch')
    return wrapOn(e, ch, args, Dir.onUnwatch)

  if (name == 'devtools.inspect')
    return wrapOn(e, ch, args, () => {
                                 win.inspectElement(Math.round(args[0]), Math.round(args[1])) // x, y
                                 e.sender.send(ch, {})
                               })

  if (name == 'devtools.close')
    return cmdDevtoolsClose(e, ch, args)

  if (name == 'devtools.toggle')
    return cmdDevtoolsToggle(e, ch, args)

  if (name == 'ext.add')
    return wrapOn(e, ch, args, Ext.onAdd)

  if (name == 'ext.all')
    return wrapOn(e, ch, args, Ext.onAll)

  if (name == 'ext.remove')
    return wrapOn(e, ch, args, Ext.onRemove)

  if (name == 'lsp.edit')
    return wrapOn(e, ch, args, Lsp.onEdit)

  if (name == 'lsp.req')
    return Lsp.onReq(e, ch, args)

  if (name == 'paths')
    return onPaths(e)

  if (name == 'clip.select')
    return cmdClipSelect(e, ch, args)

  if (name == 'clip.write')
    return cmdClipWrite(e, ch, args)

  if (name == 'code.spawn')
    return wrapOn(e, ch, args, Code.onSpawn)

  if (name == 'shell')
    return wrapOn(e, args[0] /* clientCh */, args, Shell.on)

  if (name == 'shell.run')
    return wrapOn(e, args[0] /* clientCh */, args, Shell.onRun)

  if (name == 'shell.open')
    return wrapOn(e, ch, args, Shell.onOpen)

  if (name == 'shell.show')
    return wrapOn(e, ch, args, Shell.onShow)

  if (name == 'step.send')
    return wrapOn(e, ch, args, Step.onSend)

  if (name == 'quit') {
    quit()
    return ch
  }

  if (name == 'restart') {
    relaunch()
    return ch
  }

  if (name == 'win.minimize') {
    win.minimize()
    return ch
  }

  if (name == 'win.maximize.toggle') {
    if (win.isMaximized())
      win.unmaximize()
    else
      win.maximize()
    return ch
  }

  if (name == 'win.close') {
    win.close()
    return ch
  }

  if (name == 'file.chmod')
    return wrapOn(e, ch, args, Chmod.onChmod)

  if (name == 'file.cp')
    return wrapOn(e, ch, args, MainFile.onCp)

  if (name == 'file.exists')
    return wrapOn(e, ch, args, MainFile.onExists)

  if (name == 'file.get')
    return wrapOn(e, ch, args, MainFile.onGet)

  if (name == 'file.ln')
    return wrapOn(e, ch, args, MainFile.onLn)

  if (name == 'file.modify')
    return wrapOn(e, ch, args, MainFile.onModify)

  if (name == 'file.mv')
    return wrapOn(e, ch, args, MainFile.onMv)

  if (name == 'file.patch')
    return wrapOn(e, ch, args, MainFile.onPatch)

  if (name == 'file.rm')
    return wrapOn(e, ch, args, MainFile.onRm)

  if (name == 'file.save')
    return wrapOn(e, ch, args, MainFile.onSave)

  if (name == 'file.stat')
    return wrapOn(e, ch, args, MainFile.onStat)

  if (name == 'file.touch')
    return wrapOn(e, ch, args, MainFile.onTouch)

  if (name == 'file.watch')
    return wrapOn(e, ch, args, MainFile.onWatch)

  if (name == 'file.unwatch')
    return wrapOn(e, ch, args, MainFile.onUnwatch)

  if (name == 'files.lines')
    return wrapOn(e, ch, args, Files.onLines)

  if (name == 'peer.pull')
    return wrapOn(e, ch, args, Peer.onPull)

  if (name == 'test.throw')
    return cmdTestThrow(e, ch, args)

  setTimeout(() => e.sender.send(ch, { err: { message: 'bogus cmd' } }))
  return ch
}

// Where our log ends up, if anywhere: --logfile, or stdout redirected into a
// file by the shell. The dir watcher ignores events for it so logging while a
// dir is being refreshed can't keep triggering more refreshes.
function findLogFile
() {
  if (options.logfile)
    return options.logfile
  try {
    let target, st

    target = fs.readlinkSync('/proc/self/fd/1')
    st = fs.statSync(target)
    if (st.isFile())
      return target
  }
  catch {
  }
}

async function onCmd
(e, name, args) {
  let ret, ch

  ch = 'onCmd' + onCmdCount
  onCmdCount++
  onCmdCount = Math.min(onCmdCount, 1000000)

  if ((name == 'dir.get') && logFile) {
    // Skip because the dir watch handler calls dir.get, so this would cause recursive behaviour.
  }

  ret = onCmdCh(ch, e, name, args)

  return ret
}

function handleWindowOpen
(details) {
  if ((details.url == 'about:blank')
      && (details.frameName.match(/bred:win\/[-0-9a-f]+/))) {
    let mode

    mode = Profile.stores.opt.get('core.theme.mode')
    return { action: 'allow',
             outlivesOpener: true,
             overrideBrowserWindowOptions: { backgroundColor: (mode == 'dark') ? '#002b36' : '#fdf6e3', // --color-primary-bg
                                             show: false,
                                             webPreferences: { webviewTag: true,
                                                               preload: Path.join(import.meta.dirname,
                                                                                  'preload.js') } },
             createWindow: opts => {
               let html, win

               html = 'bred-new-window.html'
               win = createWindow(html, opts)
               return win?.webContents
             } }
  }
  return { action: 'deny' }
}

// The splash and the main window share this title so that a window-matching
// extension (Smart Auto Move and friends) treats the splash as the same
// window as the profile's main window and puts it in the same saved slot.
// Native Wayland gives the compositor control of placement, so the title is
// the only handle such an extension has on which window this is.
function windowTitle
() {
  return 'Bred - ' + Profile.name()
}

function createWindow
(html, opts) {
  let win, mode, hover, savedBounds, savedMaximized, windowState, showTimer

  mode = Profile.stores.opt.get('core.theme.mode')
  savedBounds = options.bounds || Profile.stores.state.get('bounds')
  savedMaximized = Profile.stores.state.get('maximized')

  opts = opts || { backgroundColor: (mode == 'dark') ? '#002b36' : '#fdf6e3', // --color-primary-bg
                   frame: false,
                   show: false,
                   // FIX The preload script configured for the <webview> will have node integration enabled when it is executed so you should ensure remote/untrusted content is not able to create a <webview> tag...
                   webPreferences: { webviewTag: true,
                                     preload: Path.join(import.meta.dirname, 'preload.js') } }
  win = new BrowserWindow(opts)
  win.bred = win.bred || {}
  win.webContents.setMaxListeners(30)
  windowState = WindowState.makeWindowState(win, Profile.stores.state,
                                            { bounds: savedBounds,
                                              maximized: savedMaximized,
                                              delay: 250 })

  win.on('blur', () => {
                 })
  win.on('focus', () => {
                  })

  win.on('maximize', () => {
                       win.webContents.send('win.maximized', {})
                     })
  win.on('unmaximize', () => {
                         win.webContents.send('win.normal', {})
                       })

  win.webContents.on('blur', () => {
                             })
  win.webContents.on('focus', () => {
                              })

  hover = { bg: 0,
            fg: 0,
            view: 0,
            text: 0,
            create
            () {
              if (hover.view)
                win.contentView.removeChildView(hover.view)
              hover.view = new WebContentsView()
              hover.view.setBackgroundColor((mode == 'dark') ? '#15414b' : '#eee8d5') // --clr-fill
              hover.view.webContents.on('blur', () => {
              })
              hover.view.webContents.on('focus', () => {
                // workaround for the view stealing the focus.
                // https://github.com/electron/electron/issues/42339
                //
                // needs to be in a timeout for some reason.
                setTimeout(() => {
                  if (win.webContents)
                    win.webContents.focus()
                })
              })
              win.contentView.addChildView(hover.view)
            },
            off
            () {
              hover.text = 0
              hover.view.setVisible(false)
            },
            on
            (text) {
              let data, bg, fg, fontSize

              if (text == hover.text)
                return
              hover.text = text
              // have to recreate it every time so it stays on top of the browser views
              // https://github.com/electron/electron/issues/15899
              hover.create()
              if (hover.fg && /#[0-9a-fA-F]+/.test(hover.fg))
                fg = hover.fg
              else
                fg = (mode == 'dark' ? '#93a1a1' : '#586e75') // --clr-text
              if (hover.bg && /#[0-9a-fA-F]+/.test(hover.bg))
                bg = hover.bg
              else
                bg = ((mode == 'dark') ? '#15414b' : '#eee8d5') // --clr-fill
              fontSize = Profile.stores.opt.get('core.fontSize') || 16
              // could you inject js here?
              data = 'data:text/html,' + globalThis.encodeURIComponent('<html style="font-family: \'DejaVu Sans\', sans-serif; font-size: ' + fontSize + 'px;"><body style="padding: 0; margin: 0; overflow: hidden; color: ' + fg + '; background-color: ' + bg + '; border: 1px solid ' + fg + ';"><div style="text-wrap: nowrap; padding: 0.5rem; overflow: hidden; display: inline-block;">' + text + '</div></body></html>')
              hover.view.webContents.loadURL(data)
              hover.view.webContents.once('did-finish-load', () => {
                hover.view.webContents.executeJavaScript('[ globalThis.document.body.firstElementChild.offsetWidth, globalThis.document.body.offsetHeight ]').then(wh => {
                  hover.resize(wh[0], wh[1])
                })
              })
              hover.view.setVisible(true)
            },
            resize
            (width, height) {
              if (hover.view) {
                let contentBounds

                height = height ?? 30
                contentBounds = win.getContentBounds()
                width = width ?? contentBounds.width
                hover.view.setBounds({ x: 0, y: contentBounds.height - height, width, height })
              }
            } }
  win.bred.hover = hover

  hover.resize()

  win.on('resize', () => {
                     win.bred.hover.resize()
                   })

  // GPU/paint problems can prevent ready-to-show from ever firing, which used
  // to leave the window hidden forever.
  showTimer = setTimeout(() => {
                           if ((win.isDestroyed() == 0) && (win.isVisible() == 0))
                             windowState.restore()
                         }, 3000)

  win.once('ready-to-show', () => {
                              clearTimeout(showTimer)
                              // The page's own <title> is in place by now; an
                              // earlier setTitle is overwritten when it loads.
                              if (html == 'bred.html')
                                win.setTitle(windowTitle())
                              windowState.restore()
                              win.bred.hover.resize()
                            })

  win.removeMenu()

  if (savedBounds)
    win.setBounds(savedBounds)

  try {
    //win.webContents.debugger.attach('1.3')
  }
  catch (err) {
    log('ERR debugger.attach: ', err.message)
  }

  win.webContents.debugger.on('detach', (event, reason) => {
                                          log('debugger: detached: ' + reason)
                                        })

  win.webContents.debugger.on('detach', (event, method) => {
                                          log('debugger: message: ' + method)
                                        })

  win.webContents.setWindowOpenHandler(handleWindowOpen)

  win.webContents.on('did-create-window', ch => {
                                            let bounds

                                            bounds = Profile.stores.state.get('bounds')
                                            bounds.x = 0
                                            bounds.y = 0
                                            ch.removeMenu()
                                            ch.webContents.openDevTools({ activate: 0, // keeps main focus when detached
                                                                          title: 'Developer Tools - Bred' })
                                            ch.setBounds(bounds)
                                            win.bred.hover.resize()
                                          })

  win.on('close', () => {
                    Profile.stores.state.set('isDevToolsOpened', win.webContents.isDevToolsOpened())
                    windowState.saveNow()
                  })

  if ((options.devtools == 'on')
      || ((options.devtools == 'auto') && Profile.stores.state.get('isDevToolsOpened'))) {
    win.webContents.openDevTools({ activate: 0, // keeps main focus when detached
                                   title: 'Developer Tools - Bred' })
    // wait for devtools, so that breakpoints in init are hit
    win.webContents.once('devtools-opened', () => {
                                              if (options.waitForDevtools)
                                                win.loadFile(html)
                                              // would be nice to focus current pane here, for when devtools docked
                                              //win.focus()
                                            })
    options.waitForDevtools || win.loadFile(html)
  }
  else {
    win.webContents.closeDevTools()
    win.loadFile(html)
  }

  win.webContents.on('devtools-opened', () => {
                                          Profile.stores.state.set('isDevToolsOpened', 1)
                                          win.webContents.send('devtools', { open: 1 })
                                        })
  win.webContents.on('devtools-closed', () => {
                                          Profile.stores.state.set('isDevToolsOpened', 0)
                                          win.webContents.send('devtools', { open: 0 })
                                        })

  return win
}

function createMainWindow
() {
  let html

  html = 'bred.html'

  _win = createWindow(html)
  Lsp.setWin(_win)
}

function setVersion
() {
  let appPath

  appPath = app.getAppPath()
  version = app.getVersion()
  if (appPath)
    try {
      let stat

      stat = fs.statSync(Path.join(appPath, '.git'), { throwIfNoEntry: true })
      if (stat) {
        let res, out

        res = spawnSync('git',
                        [ 'rev-list', '--count', 'v' + version + '..HEAD' ],
                        { cwd: appPath, encoding: 'utf-8' })
        if (res.error)
          throw res.error
        out = res.stdout.trim()
        if (out.length == 0)
          throw new Error ('git rev-list in ' + appPath + ': output empty')
        version += '-' + out
      }
    }
    catch (err) {
      console.warn('setVersion failed, assuming this is a release: ' + err.message)
    }

  else
    console.warn('setVersion: appPath missing, assuming this is a release')
}

function watchClip
() {
  let last, checking

  async function check
  () {
    if (checking)
      return
    checking = 1
    try {
      let text

      text = await Clip.readClipboard(Clipboard)
      if (text && text.length) {
        if (text == last)
          return
        if (text == lastClipWrite)
          return
        last = text
        _win.webContents.send('clip.new', { text })
      }
    }
    catch {
    }
    finally {
      checking = 0
    }
  }

  checking = 0
  setInterval(check, 1 * 1000)
}

function checkDepsWin
() {
  let html, uri, win, opts, mode, color, bg, fontSize

  mode = Profile.stores.opt.get('core.theme.mode')
  color = (mode == 'dark') ? '#93a1a1' : '#586e75' // --color-text
  bg = (mode == 'dark') ? '#002b36' : '#fdf6e3' // --color-primary-bg
  fontSize = Profile.stores.opt.get('core.fontSize') || 13
  html = '<html><head><title>' + windowTitle() + '</title></head><body style="background: ' + bg + '; color: ' + color + '; font-family: monospace; white-space: pre-wrap; overflow-y: scroll; margin: 0; padding: 0.5rem; font-size: ' + fontSize + 'px;">Starting bred...</body></html>'
  uri = 'data:text/html,' + globalThis.encodeURIComponent(html)

  opts = { backgroundColor: bg,
           //frame: false,
           //titleBarStyle: 'hidden',
           //titleBarOverlay: true,
           show: false,
           // FIX The preload script configured for the <webview> will have node integration enabled when it is executed so you should ensure remote/untrusted content is not able to create a <webview> tag...
           //webPreferences > preload: Path.join(import.meta.dirname, 'preload.js')
           webPreferences: { webviewTag: true } }
  win = new BrowserWindow(opts)

  win.once('ready-to-show', () => win.show())

  win.removeMenu()

  win.setBounds(options.bounds || Profile.stores.state.get('bounds'))

  win.webContents.setWindowOpenHandler(() => {
                                         return { action: 'deny' }
                                       })

  win.webContents.on('before-input-event', (e, input) => {
                                             if (input.control && input.key.toLowerCase() == 'c')
                                               app.quit()
                                           })

  win.webContents.on('did-create-window', ch => {
                                            ch.removeMenu()
                                            ch.webContents.openDevTools({ activate: 0, // keeps main focus when detached
                                                                          title: 'Developer Tools - Bred' })
                                            ch.setBounds({ width: 600,
                                                           height: 400 })
                                          })

  if (options.devtools == 'on') {
    win.webContents.openDevTools({ activate: 0, // keeps main focus when detached
                                   title: 'Developer Tools - Bred' })
    // wait for devtools, so that breakpoints in init are hit
    win.webContents.once('devtools-opened', () => {
                                              if (options.waitForDevtools)
                                                win.loadURL(uri)
                                              // would be nice to focus current pane here, for when devtools docked
                                              //win.focus()
                                            })
    options.waitForDevtools || win.loadURL(uri)
  }
  else {
    win.webContents.closeDevTools()
    win.loadURL(uri)
  }

  win.webContents.on('devtools-opened', () => {
                                          win.webContents.send('devtools', { open: 1 })
                                        })
  win.webContents.on('devtools-closed', () => {
                                          win.webContents.send('devtools', { open: 0 })
                                        })

  return win
}

function checkDeps
(cb) { // ()
  let win, lastCheckFile, lastCheckCommit, currentCommit

  lastCheckFile = Path.join(dirUserData, '.last-deps-check')

  try {
    lastCheckCommit = fs.readFileSync(lastCheckFile, 'utf8').trim()
  }
  catch {
    lastCheckCommit = ''
  }

  try {
    let res

    res = spawnSync('git', [ 'rev-parse', 'HEAD' ],
                    { cwd: app.getAppPath(), encoding: 'utf8' })
    if (res.error)
      throw res.error
    currentCommit = res.stdout.trim()
  }
  catch {
    currentCommit = ''
  }

  win = checkDepsWin()

  win.webContents.on('dom-ready',
                     () => {
                       logWindow = win

                       if (logBuffer.length) {
                         logBuffer.forEach(msg => {
                                             win.webContents.executeJavaScript('document.body.insertAdjacentText("beforeend", ' + JSON.stringify(msg + '\n') + ');document.body.scrollTop=document.body.scrollHeight').catch(() => {})
                                           })
                         logBuffer.length = 0
                       }

                       runMakeOc(() => {
                                   let res

                                   if (lastCheckCommit && currentCommit && (lastCheckCommit == currentCommit)) {
                                     setTimeout(() => {
                                                  logWindow = null
                                                  win.close()
                                                })
                                     cb()
                                     return
                                   }

                                   // `check-dependencies` reads package.json's
                                   // dependencies and devDependencies, so a version
                                   // that moved in `overrides` (or a transitive dep)
                                   // is invisible to it. Compare the installed tree
                                   // with the lock first: --fix installs, and exits 1
                                   // when it did, so the app has to restart.
                                   res = spawnSync('node',
                                                   [ Path.join(app.getAppPath(), 'bin', 'check-modules.mjs'), '--fix' ],
                                                   { cwd: app.getAppPath(), encoding: 'utf8' })
                                   if (res.stdout)
                                     console.log(res.stdout.trimEnd())
                                   if (res.stderr)
                                     console.log(res.stderr.trimEnd())
                                   if (res.status == 1) {
                                     relaunch()
                                     return
                                   }
                                   if (res.status) {
                                     app.quit()
                                     return
                                   }

                                   CheckDeps({ install: true,
                                               verbose: true }).then(output => {
                                                                       if (output.status) {
                                                                         app.quit()
                                                                         return
                                                                       }
                                                                       if (output.installWasNeeded) {
                                                                         relaunch()
                                                                         return
                                                                       }

                                                                       // Record the commit we checked
                                                                       if (currentCommit)
                                                                         try {
                                                                           fs.writeFileSync(lastCheckFile, currentCommit)
                                                                         }
                                                                         catch {
                                                                         }

                                                                       setTimeout(() => {
                                                                                    logWindow = null
                                                                                    win.close()
                                                                                  })
                                                                       cb()
                                                                     })
                                 })
                     })
  return 1
}

function runMakeOc
(cb) { // ()

  {
    let child, appPath

    appPath = app.getAppPath()
    child = spawn('make', [ 'oc' ],
                  { cwd: appPath,
                    stdio: [ 'ignore', 'pipe', 'pipe' ] })
    child.stdout.on('data', data => {
                              console.log(data.toString().trimEnd())
                            })
    child.stderr.on('data', data => {
                              console.log(data.toString().trimEnd())
                            })
    child.on('error', () => {
                        cb()
                      })
    child.on('exit', code => {
                       if (code)
                         console.warn('make oc failed with code ' + code)
                       cb()
                     })
  }
}

// attempt to speed up load using Cache-Control. seems the same.
//protocol.registerSchemesAsPrivileged([ { scheme: 'bf',
//                                         privileges: { bypassCSP: true } } ])

function socket
(program) {
  let profile, sockPath, pendingPaths, server

  profile = options.profile || 'Main'
  sockPath = Path.join(Process.env.XDG_RUNTIME_DIR || '/tmp', 'bred-' + profile + '.sock')
  pendingPaths = {}

  if (program.args.length > 1) {
    console.error('Multiple files given: ' + program.args.join(' '))
    program.help()
    return 0
  }

  if (program.args.length > 0 && fs.existsSync(sockPath)) {
    let client, path

    if (program.args[0].startsWith('/'))
      path = program.args[0]
    else
      path = Path.join(Process.env.BRED_ORIGINAL_DIR || '.', program.args[0])
    client = Net.connect(sockPath)
    client.on('connect', () => {
                           let json

                           json = JSON.stringify({ path }) + '\n'
                           client.write(json)
                         })
    client.on('data', data => {
                        let str

                        str = data.toString().trim()
                        if (str == 'done')
                          app.quit()
                      })

    console.log('File ' + program.args[0] + ' sent to running editor. Waiting for it to be closed there...')
    return 1
  }

  if (fs.existsSync(sockPath)) {
    console.error('Bred is already running for profile ' + profile + ', on ' + sockPath)
    app.quit()
    return 1
  }

  server = Net.createServer(conn => {
                              conn.on('data', data => {
                                                let msg

                                                msg = JSON.parse(data)
                                                if (pendingPaths[msg.path])
                                                  conn.end('Error: already editing this path')
                                                else if (_win) {
                                                  pendingPaths[msg.path] = conn
                                                  _win.webContents.send('socket-open-file', { path: msg.path })
                                                  conn.write('ok\n')
                                                }
                                                else
                                                  conn.end('Error: missing window')
                                              })
                            })

  server.listen(sockPath)

  ipcMain.on('socket-file-done', (e, path) => {
                                   let conn

                                   conn = pendingPaths[path]
                                   if (conn)
                                     conn.write('done\n')
                                   delete pendingPaths[path]
                                 })

  if (Process.env.BRED_SCRIPT_PID)
    fs.writeFileSync('/tmp/bred-' + Process.env.BRED_SCRIPT_PID + '-sockpath', sockPath)

  return 0
}

function netChanged
(data) {
  if (_win && (_win.isDestroyed() == 0))
    _win.webContents.send('net.change', data)
}

function whenHaveDeps
(program) {

  log('Bred ' + version)
  log('    Node: ' + Process.versions.node)
  log('    Electron: ' + Process.versions.electron)
  log('    Chrome: ' + Process.versions.chrome)
  log('    Backend: ' + options.backend)

  /* see bf above
  protocol.handle('bf', (request) => {
    let file, response
    file = request.url
    file = file.slice('bf://'.length)
    return net.fetch(Url.pathToFileURL(Path.join(import.meta.dirname, file)).toString()).then(response => {
      if (response.ok) {
        let headers
        headers = new Headers(response.headers)
        headers.append('Cache-Control', 'max-age=31536000, immutable') // 1yr
        return new Response(response.body,
                            { status: 200,
                              statusText: 'OK',
                              headers: headers })
      }
      return response
    })
  })
  */

  ipcMain.handle('acmd', onAcmd)
  ipcMain.handle('cmd', onCmd)

  if (socket(program))
    return

  createMainWindow()

  NetWatch.start(netChanged)

  watchClip()

  app.on('activate', () => {
                       if (BrowserWindow.getAllWindows().length)
                         return
                       createMainWindow()
                     })
}

async function whenReady
() {
  let program

  function appendToLogWindow
  (type, args) {
    if (logWindow) {
      if (logWindow.isDestroyed())
        return
      logWindow.webContents.executeJavaScript('document.body.insertAdjacentText("beforeend", ' + JSON.stringify(type + ': ' + args.join(' ') + '\n') + ');document.body.scrollTop=document.body.scrollHeight').catch(() => {})
    }
    else
      logBuffer.push(type + ': ' + args.join(' '))
  }

  if (logBuffer == null)
    logBuffer = []

  {
    let origLog, origWarn, origError

    origLog = console.log
    origWarn = console.warn
    origError = console.error

    console.log = (...args) => {
                    appendToLogWindow('', args)
                    origLog.apply(console, args)
                  }

    console.warn = (...args) => {
                     appendToLogWindow('WARN', args)
                     origWarn.apply(console, args)
                   }

    console.error = (...args) => {
                      appendToLogWindow('ERR', args)
                      origError.apply(console, args)
                    }
  }

  setVersion()

  program = new Commander.Command()

  program
    .argument('[file]', 'File to open')
    .option('--skip-init', 'Start without your ext/init extension')
    .addOption(new Commander.Option('--devtools <state>', 'Initial state of devtools').choices([ 'auto', 'on', 'off' ]).default('auto'))
    .option('--wait-for-devtools', 'Wait for devtools to load before starting. Slower, but useful for debugging startup.')
    .option('--wait', 'Same as --wait-for-devtools.')
    .addOption(new Commander.Option('--backend <name>', 'Editing backend').choices([ 'codemirror' ]).default('codemirror'))
    .option('--bounds <spec>', 'Set geometry of window (format: "x,y,width-in-px,height-in-px", default: previous geometry)')
    .option('--disable-gpu', 'Disable GPU')
    .option('--inspect', 'listen for inspector messages on 9229')
    .option('--logfile <file>', 'file to write logs to (default: stdout)')
    .option('--no-sandbox', 'Turn off Chromium sandboxing')
    .option('--no-zygote', 'Turn off the zygote process')
    .option('--profile <name>', 'Profile to use (default: Main)')
    .option('--disable-setuid-sandbox', 'Turn off UID sandboxing (eg if you want to run sudo)')
    .version(version)
    .parse()

  options = program.opts()
  if (options.wait)
    options.waitForDevtools = true

  if (options.bounds) {
    let s

    s = options.bounds.split(',')
    if (s.length == 4) {
      options.bounds = { x: parseInt(s[0].trim()),
                         y: parseInt(s[1].trim()),
                         width: parseInt(s[2].trim()),
                         height: parseInt(s[3].trim()) }
      if (isNaN(options.bounds.x)) {
        console.error('Error parsing x in --bounds')
        program.help()
      }
      if (isNaN(options.bounds.y)) {
        console.error('Error parsing y in --bounds')
        program.help()
      }
      if (isNaN(options.bounds.width)) {
        console.error('Error parsing width in --bounds')
        program.help()
      }
      if (isNaN(options.bounds.height)) {
        console.error('Error parsing height in --bounds')
        program.help()
      }
    }
    else {
      console.error('Error parsing value of --bounds')
      program.help()
    }
  }

  shell = Process.env.SHELL || 'sh'

  try {
    dirUserData = app.getPath('userData')
  }
  catch (err) {
    console.warn('failed to get userData: ' + err.message)
  }

  if (Profile.init(options.profile, dirUserData)) {
    app.quit()
    return
  }

  logFile = findLogFile()
  if (logFile)
    Dir.setLogFile(logFile)

  if (options.logfile) {
    let file

    fs.mkdirSync(Path.dirname(options.logfile),
                 { recursive: true,
                   mode: 0o777 }) // drwxrwxrwx
    file = fs.createWriteStream(options.logfile,
                                { flags: 'w',
                                  flush: true })
    Log.logWith(msg => {
                  file.write(Util.format(msg) + '\n')
                })
  }

  Browse.init()
  Project.init()
  Code.init()

  // Before any buffer spawns, clear what a bred that died without quitting left
  // running (one server per open buffer, see reapStale). Repeating it collects a
  // sibling bred that crashes while this one keeps running; one `docker ps` per
  // interval costs nothing.
  Code.reapStale()
  setInterval(() => Code.reapStale(), 10 * 60 * 1000).unref()

  Menu.setApplicationMenu(null) // Apparently good for performance

  app.on('window-all-closed', () => {
                                Code.closeAll().then(() => app.quit())
                              })

  checkDeps(() => whenHaveDeps(program))
}

platformHint = Platform.ozonePlatform(Process.env)
if (platformHint)
  app.commandLine.appendSwitch('ozone-platform', platformHint)

app.whenReady().then(whenReady)
