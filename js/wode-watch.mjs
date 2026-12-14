import * as Mess from './mess.mjs'
import * as Tron from './tron.mjs'
import * as U from './common-util.mjs'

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
//
// One watch, many buffers. A file can be open in two buffers at once -- Rich
// holds a `.md` and `e` opens the same file as an Ed buffer -- so the change
// has to reach each of them, not the one that happened to ask first. The
// listener therefore walks `rec.bufs`; a listener closing over the first
// buffer marked that one `modifiedOnDisk` while the buffer on screen showed
// nothing, and kept marking a buffer that had already been closed.
let watching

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
    //    log file is open in a buffer. The listener is also silent: it runs on
    //    every save of every watched file, so a debug line here is output the
    //    user did not ask for (test/watch.mjs pins it).
    if (data.type == 'change')
      rec.bufs.forEach(b => {
                         // A buffer closed between the event and this timer
                         // still being queued has no use for the flag, and its
                         // own `stat` is the one to compare.
                         if (b.stat?.mtimeMs == data.stat?.mtimeMs)
                           return
                         b.modifiedOnDisk = 1
                       })
  }

  function asked
  (err, ch) {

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
    rec.bufs.push(buf)
    buf.onRemove(() => {
                   U.arrRm1(rec.bufs, b => b == buf)
                   release(path, rec)
                 })
    return
  }

  rec = { users: 1, off: 0, ch: 0, gone: 0, bufs: [ buf ] }
  watching.set(path, rec)

  Tron.cmd1('file.watch', [ path ], asked)

  buf.onRemove(() => {
                 U.arrRm1(rec.bufs, b => b == buf)
                 release(path, rec)
               })
}

export
function init
() {
  watching = new Map()
}
