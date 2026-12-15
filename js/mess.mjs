import * as Css from './css.mjs'
import * as Ev from './ev.mjs'
import * as Loc from './loc.mjs'
import * as Opt from './opt.mjs'
import * as Win from './win.mjs'

import callsites from '../lib/callsites.mjs'

let $messages, flashMs, flashes

export
function assert
(val) {
  if (val)
    return
  yell('Error: assertion failed')
  throw new Error('Assertion failed')
}

export
function trace
(msg) {
  let bt

  function frame
  (fr, i) {
    let more

    console.log('frame ' + i)
    console.log(fr.getThis())
    console.log(fr.getFunction())

    more = '\n       ('
    more += 'isToplevel: ' + fr.isToplevel()
    more += ', isEval: ' + fr.isEval()
    more += ', isNative: ' + fr.isNative()
    more += ',\n        isConstructor: ' + fr.isConstructor()
    more += ', isAsync: ' + fr.isAsync()
    more += ', isPromiseAll: ' + fr.isPromiseAll()
    more += ',\n        promise index: ' + fr.getPromiseIndex()
    more += ', type: ' + fr.getTypeName()
    more += ', method: ' + fr.getMethodName()
    more += ')'

    return [ '  ' + i + ': ' + fr.getFunctionName() + ' ' + fr.getFileName() + ':' + fr.getLineNumber() + ':' + fr.getColumnNumber() + more,
             { file: fr.getFileName(),
               line: fr.getLineNumber(),
               col: fr.getColumnNumber() } ]
  }

  bt = callsites()
  say('Backtrace:')
  bt.forEach((fr, i) => say(...frame(fr, i)))
  say(new Error(msg).stack)
  console.trace()
}

export
function toss
(msg) {
  let err

  trace(msg)
  yell(msg)
  // Already reported: the window's error handler is told about the throw that
  // follows, and without this it reported the same fault a second time with the
  // throw's own file and line where the message belongs (js/bred.mjs's
  // initErrorHandler). The stack here is the one that points at the cause.
  err = new Error(msg)
  err.tossed = 1
  throw err
}

export
function d
(arg) {
  push('debug', arg)
  console.debug(arg)
}

export
function log
(arg) {
  push('log', arg)
  console.log(arg)
}

export
function warn
(arg) {
  console.warn(arg)
  if (Opt.get('core.throwOnWarn.enabled'))
    throw new Error(arg)
}

function now
() {
  let date

  date = new Date()
  return Math.round(date.getTime() / 1000)
}

function isElement
(el) {
  return el instanceof globalThis.Element || el instanceof globalThis.HTMLDocument
}

function push
(type, arg, spec) {
  let text, file, line, col

  function simple
  (ex) {
    if (isElement(ex))
      return '<' + ex.nodeName?.toLowerCase() + '>'
    if ((typeof ex == 'string') || ex instanceof String)
      return "'" + ex + "'"
    if (typeof ex == 'number')
      return String(ex)
    if (typeof ex == 'boolean')
      return ex ? 'true' : 'false'
    return 0
  }

  function makeText
  (ex) {
    let t

    if ((typeof ex == 'string') || ex instanceof String)
      return ex

    // `typeof null == 'object'`, so a null logged on purpose -- the value a
    // failing read has -- fell into the key-walk below and `Object.keys(null)`
    // threw from inside the logger, which is the opposite of what a debug
    // instrument may do. `undefined` only escaped by accident, because its
    // typeof is not 'object' and the fallback returned that word.
    if (ex == null)
      return String(ex)

    t = simple(ex)
    if (t)
      return t

    if (typeof ex == 'object') {
      let s, i

      s = '{'
      i = 0
      for (let key of Object.keys(ex)) {
        let val

        if (i > 0)
          s += ','
        s += ' ' + key + ': '
        try {
          val = ex[key]
          // The value, not its type: `simple()` with no argument returns 0 for
          // everything, so the fallback below wrote `<number>` where the log
          // was meant to show the number. `val` is the whole point of the walk.
          t = simple(val)
        }
        catch {
          val = '??'
          t = '??'
        }
        s += (t || ('<' + typeof val + '>'))
        i++
      }
      s += ' }'
      return s
    }

    return typeof ex
  }

  text = makeText(arg)

  if (spec) {
    file = spec.file
    line = spec.line
    col = spec.col
  }
  else {
    let frame

    frame = callsites().find(fr => {
                               let loc

                               loc = Loc.make(fr.getFileName())
                               if (loc.filename == 'mess.mjs')
                                 return 0
                               return 1
                             })
    if (frame) {
      file = frame.getFileName()
      line = frame.getLineNumber()
      col = frame.getColumnNumber()
    }
  }

  {
    let m

    m = { time: now(),
          type,
          file,
          line,
          col,
          //
          get text
          () {
            return text
          } }
    $messages.push(m)
    Ev.post('Mess.push', m)
  }

  // Drop the oldest, in a batch: shifting a 10k array on every push once the
  // log is full costs microseconds each time, so leaving slack amortises it.
  // The log stays a plain array because messages() is a live view of it.
  if ($messages.length > 10000)
    $messages.splice(0, $messages.length - 10000 + 500)
}

function cool
(el) {
  let timer

  timer = flashes.get(el)
  if (timer)
    clearTimeout(timer)
  Css.remove(el, 'yell-hot')
  flashes.delete(el)
}

// A yell grows the mini bar and inverts its text for a few seconds, then falls
// back to the quiet red state that stays until the next say. The window is cut
// short by an echo: every keypress calls Mess.say('') or echoes the pending
// sequence (js/Em.mjs), and both run echoMore, so typing takes the bar back and
// shows what was typed, as it did before the flash existed.
function hot
(win) {
  let el, timer

  el = win.mini
  timer = flashes.get(el)
  if (timer)
    clearTimeout(timer)
  Css.add(el, 'yell-hot')
  flashes.set(el, setTimeout(() => cool(el), flashMs))
}

export
function echoMore
(msg) {
  let win

  msg = msg || ''
  win = Win.current()
  if (win?.echo) {
    cool(win.mini)
    Css.remove(win.mini, 'yell')
    win.echo.innerText = msg
  }
  return msg
}

export
function say
(msg, spec) {
  msg = echoMore(msg)
  if (msg.length)
    push('say', msg, spec)
}

export
function yell
(msg) {
  let win

  win = Win.current()
  if (msg && msg.length) {
    if (win?.echo) {
      Css.add(win.mini, 'yell')
      win.echo.innerText = msg
      // The About/search bar replaces the echo and hides it, so growing the bar
      // there would show no message; the log and console still record the yell.
      if (Css.has(win.mini, 'active') == 0)
        hot(win)
    }
    push('yell', msg)
    console.info('yell: ' + msg)
  }
  else
    say()
}

export
function messages
() {
  return $messages
}

function init
() {
  $messages = []
  flashMs = 5000
  flashes = new WeakMap()
}

init()
