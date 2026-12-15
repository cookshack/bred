import { equal } from 'node:assert/strict'
import Fs from 'node:fs'
import Os from 'node:os'
import Path from 'node:path'
import * as MainFiles from '../js/main-files.mjs'

// `files.lines` maps a call-hierarchy caller's ranges through the file's text so
// the Assist sidebar can show the line each caller sits on. The ranges come from
// the LSP, which can be serving a stale index: a range past the end of the file
// makes `text.line()` throw, and the throw escapes Files.onLines, so `wrapOn`
// answers the whole request with an error and the callers list renders nothing.
// The failure belongs to that one range, and the range with no line must not
// take the rest of the caller's ranges down with it.

let sends, tests, tmp

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name,
                      cb: async () => {
                        tmp = Fs.mkdtempSync(Path.join(Os.tmpdir(), 'bred-main-files-'))
                        try {
                          await cb()
                        }
                        finally {
                          Fs.rmSync(tmp, { recursive: true, force: true })
                        }
                      } })
}

function fakeE
() {
  sends = []
  return { sender: { send: (ch, data) => sends.push({ ch, data }) } }
}

function tmpFile
(name, content) {
  let path

  path = Path.join(tmp, name)
  if (content == undefined)
    return path
  Fs.writeFileSync(path, content)
  return path
}

function call
(files) {
  let e

  e = fakeE()
  MainFiles.onLines(e, 'ch', files)
  return e
}

function range
(line) {
  return { start: { line, character: 0 } }
}

tests = {}

test('onLines', 'fills the line text of each range',
     () => {
       let files, path

       path = tmpFile('a.js', 'one\ntwo\nthree\n')
       files = [ { from: { uri: 'file://' + path }, fromRanges: [ range(1), range(2) ] } ]

       call(files)

       equal(sends.length, 1, 'one reply')
       equal(sends[0].data[0].fromRanges[0].line.text, 'two')
       equal(sends[0].data[0].fromRanges[1].line.text, 'three')
     })

// A stale range (one past the end of the file) is what the LSP hands over when
// its index disagrees with the text read here. It must not throw out of the
// handler, and it must not stop the ranges that are still in bounds. The range
// itself is dropped: the callers list dereferences `line.text` for every range
// it keeps, so a range with no line cannot be one of them.
test('onLines', 'a range past the end of the file is dropped, and the others still fill',
     () => {
       let files, path

       path = tmpFile('b.js', 'one\ntwo\n')
       files = [ { from: { uri: 'file://' + path }, fromRanges: [ range(40), range(1) ] } ]

       call(files)

       equal(sends.length, 1, 'one reply, not a throw')
       equal(sends[0].data[0].fromRanges.length, 1, 'the out-of-range line is dropped')
       equal(sends[0].data[0].fromRanges[0].line.text, 'two',
             'an in-bounds range still fills')
     })

test('onLines', 'a range on the last line is kept',
     () => {
       let files, path

       path = tmpFile('d.js', 'one\ntwo\n')
       files = [ { from: { uri: 'file://' + path }, fromRanges: [ range(1) ] } ]

       call(files)

       equal(sends[0].data[0].fromRanges.length, 1, 'the last real line is not stale')
       equal(sends[0].data[0].fromRanges[0].line.text, 'two')
     })

test('onLines', 'a missing file is reported on the file and the other files still fill',
     () => {
       let files, gone, path

       path = tmpFile('c.js', 'one\ntwo\n')
       gone = Path.join(tmp, 'gone.js')
       files = [ { from: { uri: 'file://' + gone }, fromRanges: [ range(0) ] },
                 { from: { uri: 'file://' + path }, fromRanges: [ range(0) ] } ]

       call(files)

       equal(typeof sends[0].data[0].err?.message, 'string', 'the missing file is reported')
       equal(sends[0].data[1].fromRanges[0].line.text, 'one', 'the readable file still fills')
     })

test('onLines', 'a percent-encoded file URI finds the file with a space in its name',
     () => {
       let files, path, uri

       path = tmpFile('a b.js', 'one\ntwo\n')
       uri = new URL('file://' + path).href
       files = [ { from: { uri }, fromRanges: [ range(1) ] } ]

       call(files)

       equal(sends[0].data[0].err, undefined, 'the encoded URI is decoded before reading')
       equal(sends[0].data[0].fromRanges[0].line.text, 'two')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
