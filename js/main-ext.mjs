//import { d } from './main-log.mjs'
import { app } from 'electron'
import { errMsg, makeErr } from './main-err.mjs'
import Fs from 'node:fs'
import Path from 'node:path'
import { spawn } from 'node:child_process'
import * as U from './common-util.mjs'

function mandatoryExt
(name) {
  // `init` is the user's own startup extension (`ext/init`, not in git). It is
  // loaded by `start3` through `Ext.load`, so it has no `.ADDED` marker and must
  // not get an Add/Remove button: Add would run `npm install` in a directory that
  // has no package.json, and Remove would disable the user's config.
  return [ 'core', 'ed', 'init' ].includes(name)
}

export
function onAdd
(e, ch, onArgs) {
  let [ name ] = onArgs
  let flag, dir

  function add
  () {
    flag = Path.join(dir, '.ADDED')
    Fs.open(flag, 'a', (err, fd) => {
                         if (err) {
                           e.sender.send(ch, makeErr(err))
                           return
                         }
                         Fs.close(fd, err2 => {
                                        if (err2)
                                          e.sender.send(ch, makeErr(err2))
                                        else
                                          e.sender.send(ch, {})
                                      })
                       })
  }

  if (mandatoryExt(name)) {
    e.sender.send(ch, errMsg("That's a mandatory extension"))
    return
  }

  dir = Path.join(app.getAppPath(), 'ext', name)

  flag = Path.join(dir, '.READY')
  Fs.access(flag, Fs.constants.F_OK, err => {
                                       if (err) {
                                         let res, failed

                                         // `spawn` reports a launch that never started
                                         // (no npm on PATH, EACCES, EMFILE) by emitting
                                         // 'error'; it has no `.error`, so the guard this
                                         // replaces could never fire and, with no listener,
                                         // the emit was uncaught -- the main process threw
                                         // asynchronously instead of answering the Add
                                         // button, which then spun for ever. Answer once,
                                         // whichever way it fails: the close handler and
                                         // the error handler both send, so `failed` keeps a
                                         // launch error from being reported twice.
                                         failed = 0
                                         res = spawn('npm', [ 'install' ], { cwd: dir, encoding: 'utf-8' })
                                         res.on('error', spawnErr => {
                                                           if (failed)
                                                             return
                                                           failed = 1
                                                           e.sender.send(ch, errMsg('npm failed: ' + (spawnErr.message || spawnErr)))
                                                         })
                                         res.on('close', code => {
                                                           if (failed)
                                                             return
                                                           if (code) {
                                                             failed = 1
                                                             e.sender.send(ch, errMsg('npm install failed: ' + code))
                                                           }
                                                           else
                                                             add()
                                                         })
                                         return
                                       }
                                       // already installed
                                       add()
                                     })

  return ch
}

export
function onRemove
(e, ch, onArgs) {
  let [ name ] = onArgs
  let flag

  if (mandatoryExt(name)) {
    e.sender.send(ch, errMsg("That's a mandatory extension"))
    return
  }
  flag = Path.join(app.getAppPath(), 'ext', name, '.ADDED')
  Fs.unlinkSync(flag)
  e.sender.send(ch, {})
}

export
function onAll
(e, ch) {
  let dir

  function isDir
  (stat) {
    // S_IFMT's directory value, via the shared predicate: `stat.mode & (1 << 15)`
    // is S_IFREG's own bit, so it read a fifo, char device and block device as
    // directories and a socket or a regular file as not one. js/common-util.mjs's
    // modeType documents the same mistake, and js/main-dir.mjs asks this way too.
    if (U.modeType(stat.mode) == 'd')
      return 1
    return 0
  }

  function added
  (name) {
    if (mandatoryExt(name))
      return 1
    if (Fs.statSync(Path.join(dir, name, '.ADDED'),
                    { throwIfNoEntry: false }))
      return 1
    return 0
  }

  dir = Path.join(app.getAppPath(), 'ext')
  Fs.readdir(dir, {}, (err, data) => {
                        let exts

                        if (err) {
                          e.sender.send(ch, { err })
                          return
                        }

                        exts = []
                        data.forEach(name => {
                                       let stat

                                       stat = Fs.statSync(Path.join(dir, name),
                                                          { throwIfNoEntry: false })
                                       if (stat && isDir(stat))
                                         exts.push({ name,
                                                     mandatory: mandatoryExt(name),
                                                     added: added(name) })
                                     })
                        e.sender.send(ch, { exts })
                      })
}
