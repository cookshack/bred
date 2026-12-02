import * as Mess from './mess.mjs'
import * as Tron from './tron.mjs'

// One watch per path, and a user count per watch.
//
// A buffer's view asks for a watch when it opens the file, and a buffer can be
// closed. Nothing told main about the close, so its `Fs.watch` outlived the
// buffer and kept sending changes on a channel the renderer had stopped
// listening to: one inotify watch per file ever opened, until
// `max_user_watches` ran out and every new watch failed with a message that
// named the path and no reason. The last user out now sends `file.unwatch`.
//
// The count closes the other gap too: the map used to be written only after the
// async reply, so a second view of the same file in that window opened a second
// watch and overwrote the first one's `off` (and only one buffer ever got the
// change flag).
let d, watching

// `d()` is not silent: it pushes a 'debug' message that js/about.mjs draws like
// any other, so the watch acknowledgement for every file opened wrote
// 'WODE 👀 watch <path>' into the user's Messages log. Stub it locally, as
// js/lsp.mjs and js/view.mjs do, so the call stays for manual debugging and
// pushes nothing. The failure path below is `Mess.log` and is unaffected.
d = () => {}
//d = Mess.d

function stop
(rec) {
  if (rec.off) {
    rec.off()
    rec.off = 0
  }
  if (rec.ch) {
    Tron.cmd('file.unwatch', [ rec.ch ])
    rec.ch = 0
  }
}

function release
(path, rec) {
  rec.users -= 1
  if (rec.users > 0)
    return
  if (watching.get(path) == rec)
    watching.delete(path)
  // While the reply is outstanding there is nothing to close yet; the reply
  // path sees `gone` and hands back the watch it has just been given.
  rec.gone = 1
  stop(rec)
}

export
function watch
(buf, path) {
  let rec

  function changed
  (err2, data) {
    // NB Beware of doing anything in here that modifies the file being watched,
    //    because that may cause recursive behaviour. Eg d when --logfile and
    //    log file is open in a buffer.
    console.log('WODE 👀 watch ev')
    console.log({ data })
    if (data.type == 'change') {
      if (buf.stat?.mtimeMs == data.stat?.mtimeMs)
        return
      buf.modifiedOnDisk = 1
    }
  }

  function asked
  (err, ch) {
    d('WODE 👀 watch ' + path)

    if (err) {
      Mess.log('watch failed on ' + path + ': ' + (err.message || err))
      if (watching.get(path) == rec)
        watching.delete(path)
      return
    }

    if (rec.gone) {
      // every user closed before main answered
      Tron.cmd('file.unwatch', [ ch ])
      return
    }

    rec.ch = ch
    rec.off = Tron.on(ch, changed)
  }

  rec = watching.get(path)
  if (rec) {
    rec.users += 1
    buf.onRemove(() => release(path, rec))
    return
  }

  rec = { users: 1, off: 0, ch: 0, gone: 0 }
  watching.set(path, rec)

  Tron.cmd1('file.watch', [ path ], asked)

  buf.onRemove(() => release(path, rec))
}

export
function init
() {
  watching = new Map()
}
