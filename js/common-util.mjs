// node or browser

let $home, shrug

export { shrug }

shrug = '¯\\_(ツ)_/¯'

export
function charBranch
() {
  return '⎇'
}

export
function capitalize
(string) {
  return string.charAt(0).toUpperCase() + string.slice(1).toLowerCase()
}

export
function cede
(ms) {
  ms = ms || 0
  return new Promise(resolve => setTimeout(resolve, ms))
}

// Every suffix a compressed file may carry, and therefore the only list either
// half of the read may decide from. The main process decompresses what this
// names (js/main-file.mjs `compressed`), and the renderer strips it to find the
// real suffix before it picks a language or a mime type (js/wode-mode.mjs
// `modeFor`, js/open.mjs `link`). Two lists disagreed once: `main-file.mjs`
// named '.tgz' while this one held only '.gz', so a `.md.tgz` was decompressed
// on read and then routed as suffix `tgz` -- no language, so plain text, and
// `open.mjs` handed the archive to the shell. A name added here is a name both
// halves handle; that is the property the pins in test/common-util.mjs and
// test/main-file.mjs hold.
export
function compressedExt
(path) {
  let exts

  exts = [ '.gz', '.tgz' ]

  return exts.find(e => path.toLowerCase().endsWith(e))
}

export
function stripCompressedExt
(path) {
  let ext

  ext = compressedExt(path)
  if (ext)
    return path.slice(0, -ext.length)
  return path
}

export
function homeSet
(h) {
  h = h || '/'
  h = h.trim()
  if (h.endsWith('/'))
    $home = h
  else
    $home = h + '/'
}

// guaranteed to have trailing slash
export
function home
() {
  return $home || '/'
}

export
function shortHome
(path) {
  let h

  h = home()
  if (h.length > 1) {
    if (path == h.slice(0, -1))
      return '~'
    if (path.startsWith(h))
      return '~' + path.slice(h.length - 1)
  }
  return path
}

export
function arrRm1
(arr, pred) { // (cb)
  let i

  i = arr.findIndex(pred)
  if (i < 0)
    return
  arr.splice(i, 1)
}

export
function stripFilePrefix
(path) {
  let file

  file = 'file://'
  if (path?.startsWith(file))
    return path.slice(file.length)
  return path
}

// A file: URI is percent-encoded per path segment, so a space or a literal
// `%` in a path names the file rather than reading as a different URI.
export
function fileUri
(path) {
  return 'file://' + path.split('/').map(encodeURIComponent).join('/')
}

export
function stripAnsi
(str) {
  //str.replace(/[\x00-\x1F\x7F]/g, '') // remove control chars
  return str?.replace(/\x1B\[[0-?9;]*[mK]/g, '') // remove ansi sequences
}

export
function bool
(x) {
  if (x)
    return true
  return false
}

// The file type letter for an st_mode: `d` a directory, `f` a regular file, `l`
// a symlink, `p` a fifo, `s` a socket, `b` a block device, `c` a char device.
//
// The type is the high nibble of st_mode, S_IFMT (0o170000), and every test of
// it has to mask that nibble: `mode & (1 << 15)` for "a directory" is a test of
// S_IFREG's own bit, not of "not a directory", so a fifo (0o010000) lacks it and
// read as a directory while a socket (0o140000) has it and read as a file.
export
function modeType
(mode) {
  let kind

  kind = (mode || 0) & 0o170000
  if (kind == 0o040000)
    return 'd'
  if (kind == 0o100000)
    return 'f'
  if (kind == 0o120000)
    return 'l'
  if (kind == 0o010000)
    return 'p'
  if (kind == 0o140000)
    return 's'
  if (kind == 0o060000)
    return 'b'
  if (kind == 0o020000)
    return 'c'
  return '?'
}

// `modeType(mode) == 'd'`, as a predicate, because a caller that has to tell a
// directory from everything else should not spell it as a negation.
export
function modeIsDir
(mode) {
  if (modeType(mode) == 'd')
    return 1
  return 0
}

export
function isDefined
(arg) {
  if (typeof arg == 'undefined') // matches only undefined
    return 0
  return 1
}

export
function isPresent
(arg) {
  if (arg == null) // matches both undefined and null
    return 0
  return 1
}

export
function urlAt
(l, pos) {
  if (l.length == 0)
    return 0
  if (l[pos] == ' ')
    return 0
  while (pos > 0) {
    if (l[pos] == ' ') {
      pos++
      break
    }
    pos--
  }
  l = l.slice(pos)
  l = stripAnsi(l)

  // A path in the text is a literal file name, not a URL: escape its own `%`,
  // `#` and `?` so building the file URL does not change which file it names.
  if (l.startsWith('~/'))
    l = fileUri(home() + l.slice(2))
  else if (l.startsWith('/'))
    l = fileUri(l)
  try {
    return new URL(l.split(' ')[0])
  }
  catch {
  }
  return 0
}

export
function includes
(text, needle, foldCase) {
  if (foldCase)
    return text.normalize('NFD').toLowerCase().includes(needle.normalize('NFD').toLowerCase())
  return text.includes(needle)
}

// pass any args to this fn to prevent warnings about them
export
function use
() {
}

// The hour of the day in `tz`, 0-23, as a number: the 12-hour marker cannot be
// read off the host clock when the time was formatted in another timezone.
function hour24
(date,
 tz) {
  let options

  options = { hour: 'numeric', hourCycle: 'h23' }
  if (tz)
    options.timeZone = tz

  return Number(Intl.DateTimeFormat('en-US', options).format(date))
}

export
function formatTime
(date,
 tz,
 timeFormat,
 includeSeconds) {
  let p, options, timeDivider, seconds, timeSuffix

  date = date || new Date()

  options = {}
  if (timeFormat == 2) {
    options.hour = 'numeric'
    options.minute = '2-digit'
    options.hour12 = true
    options.dayPeriod = 'short'
    timeDivider = ':'
  }
  else {
    options.hour = '2-digit'
    options.minute = '2-digit'
    options.hour12 = false
    timeDivider = 'h'
  }

  if (includeSeconds)
    options.second = '2-digit'

  if (tz)
    options.timeZone = tz

  p = Intl.DateTimeFormat('UTC', options)
    .formatToParts(date)

  seconds = ''
  if (includeSeconds) {
    if (timeFormat == 2)
      seconds = ':'
    else
      seconds = 'm'
    seconds += p.find(e => e.type == 'second').value
  }

  // The marker belongs to the hour that was formatted, which is the one in
  // `tz`, not the host's: 09:05Z is 21:05 in Auckland and 09:05 in UTC, so a
  // marker read off date.getHours() is right only when the host clock agrees.
  timeSuffix = ''
  if (timeFormat == 2)
    timeSuffix = hour24(date, tz) >= 12 ? ' PM' : ' AM'

  return String(p.find(e => e.type == 'hour').value).padStart(2, ' ')
    + timeDivider
    + p.find(e => e.type == 'minute').value
    + seconds
    + timeSuffix
}

export
function formatDateMonthDay
(date, tz) {
  let p, options

  date = date || new Date()

  options = { month: 'short', day: '2-digit' }

  if (tz)
    options.timeZone = tz

  p = Intl.DateTimeFormat('UTC', options)
    .formatToParts(date)

  return p.find(e => e.type == 'month').value + ' ' + p.find(e => e.type == 'day').value
}

export
function formatDate
(date, tz, timeFormat) {
  return formatDateMonthDay(date, tz) + ', ' + formatTime(date, tz, timeFormat)
}

// Run fn at most once per ms. The first call runs on the next tick; calls made
// while waiting are coalesced into one trailing call with the latest args.
export
function throttle
(fn, ms) {
  let timer, last, args

  function run
  () {
    let a

    timer = 0
    a = args
    args = 0
    if (a) {
      last = Date.now()
      fn(...a)
    }
  }

  function throttled
  (...a) {
    let wait

    args = a
    if (timer)
      return
    if (last == undefined)
      wait = 0
    else
      wait = ms - (Date.now() - last)
    timer = setTimeout(run, (wait > 0) ? wait : 0)
  }

  throttled.cancel = () => {
                       if (timer)
                         clearTimeout(timer)
                       timer = 0
                       args = 0
                     }

  return throttled
}

export
function toss
(msg) {
  throw new Error(msg)
}
