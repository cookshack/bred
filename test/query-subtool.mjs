import { equal } from 'node:assert/strict'
import Fs from 'node:fs'
import Os from 'node:os'
import Path from 'node:path'
import * as MainFile from '../js/main-file.mjs'
import * as Query from '../ext/query/query.mjs'

// The query extension hands a model a schema for each subtool it may call, with
// `response_format` strict json_schema, so the model can only spell the fields
// the schema declares. `modifyFile` then passes its `edit` object through to
// `file.modify` (js/main-file.mjs), whose replace branch reads `edits[i].text`.
//
// Two defects met there, both silent:
//
//  - the `edit` schema declares the replacement as `with` but requires `text`,
//    a name its own `properties` does not declare, so the schema contradicts
//    itself and the strict response format asks the model for a field it cannot
//    send;
//  - a model that satisfies the schema then sends `with`, the handler reads
//    `text`, and the replacement is the empty string, so the range is deleted
//    and the subtool reports success.
//
// The pins below assert the contract each field is actually read by, so the fix
// cannot land on one side alone: the schema names what the handler reads, and
// the handler replaces with what the schema sends.

let tests

tests = {}

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// A JS object/array literal starting at `open`, as the top-level keys of an
// object. Comments blanked first so offsets still mean what they did, and a
// string is skipped because a description contains punctuation, including the
// commas and colons this scanner reads as structure.
function blankComments
(text) {
  let out, i, quote

  out = text.split('')
  i = 0
  quote = ''
  while (i < text.length) {
    let ch, next

    ch = text[ i ]
    next = text[ i + 1 ]
    if (quote) {
      if (ch == '\\')
        i += 1
      else if (ch == quote)
        quote = ''
      i += 1
      continue
    }
    if ('\'"`'.includes(ch)) {
      quote = ch
      i += 1
      continue
    }
    if ((ch == '/') && (next == '/')) {
      while ((i < text.length) && ((text[ i ] == '\n') == 0)) {
        out[ i ] = ' '
        i += 1
      }
      continue
    }
    if ((ch == '/') && (next == '*')) {
      out[ i ] = ' '
      out[ i + 1 ] = ' '
      i += 2
      while ((i < text.length) && ((text[ i ] == '*') && (text[ i + 1 ] == '/')) == 0) {
        if ((text[ i ] == '\n') == 0)
          out[ i ] = ' '
        i += 1
      }
      if (i < text.length) {
        out[ i ] = ' '
        out[ i + 1 ] = ' '
      }
      i += 2
      continue
    }
    i += 1
  }
  return out.join('')
}

function literalAt
(text, open) {
  let depth, i, quote, keys

  keys = []
  depth = 0
  quote = ''
  i = open
  while (i < text.length) {
    let ch

    ch = text[ i ]
    if (quote) {
      if (ch == '\\')
        i += 1
      else if (ch == quote)
        quote = ''
      i += 1
      continue
    }
    if ('\'"`'.includes(ch)) {
      quote = ch
      i += 1
      continue
    }
    if ('{[('.includes(ch)) {
      depth += 1
      i += 1
      continue
    }
    if ('}])'.includes(ch)) {
      depth -= 1
      i += 1
      if (depth == 0)
        return { open, close: i - 1, keys }
      continue
    }
    if ((depth == 1) && (ch == ':')) {
      let j, k

      j = i - 1
      while ((j > open) && /\s/.test(text[ j ]))
        j -= 1
      k = j
      if ((text[ k ] == '\'') || (text[ k ] == '"')) {
        let q

        q = text[ k ]
        k -= 1
        while ((k > open) && ((text[ k ] == q) == 0))
          k -= 1
        keys.push(text.slice(k + 1, j))
      }
      else {
        while ((k > open) && /[\w$]/.test(text[ k ]))
          k -= 1
        keys.push(text.slice(k + 1, j + 1))
      }
    }
    i += 1
  }
  return undefined
}

// The value literal of `key` inside `lit`, or undefined. A key is only matched
// at the literal's own depth, so a nested object's key of the same name -- the
// `modifyFile` schema nests a `required` inside its `edit` -- is not read as
// this one's.
function fieldAt
(text, lit, key) {
  let depth, i, quote

  depth = 0
  quote = ''
  i = lit.open
  while (i < lit.close) {
    let ch

    ch = text[ i ]
    if (quote) {
      if (ch == '\\')
        i += 1
      else if (ch == quote)
        quote = ''
      i += 1
      continue
    }
    if ('\'"`'.includes(ch)) {
      quote = ch
      i += 1
      continue
    }
    if ('{[('.includes(ch)) {
      depth += 1
      i += 1
      continue
    }
    if ('}])'.includes(ch)) {
      depth -= 1
      i += 1
      continue
    }
    if ((depth == 1) && (ch == ':')) {
      let j, k, name

      j = i - 1
      while ((j > lit.open) && /\s/.test(text[ j ]))
        j -= 1
      k = j
      while ((k > lit.open) && /[\w$]/.test(text[ k ]))
        k -= 1
      name = text.slice(k + 1, j + 1)
      if (name == key) {
        let at

        at = i + 1
        while (/\s/.test(text[ at ]))
          at += 1
        return literalAt(text, at)
      }
    }
    i += 1
  }
  return undefined
}

// Every schema object in the source that declares both `properties` and
// `required`, in source order, as { line, declared, required, missing }.
export
function schemasOf
(text) {
  let body, out

  body = blankComments(text)
  out = []
  for (let m of body.matchAll(/\{\s*type:\s*'object'/g)) {
    let lit, props, req, required, missing

    lit = literalAt(body, m.index)
    if (lit == undefined)
      continue
    if ((lit.keys.includes('properties') == 0) || (lit.keys.includes('required') == 0))
      continue
    props = fieldAt(body, lit, 'properties')
    req = fieldAt(body, lit, 'required')
    if ((props == undefined) || (req == undefined))
      continue
    required = [ ...body.slice(req.open, req.close + 1).matchAll(/'([^']+)'/g) ].map(x => x[ 1 ])
    missing = required.filter(n => props.keys.includes(n) == 0)
    out.push({ line: body.slice(0, lit.open).split('\n').length,
               declared: props.keys,
               required,
               missing })
  }
  return out
}

function tmpDir
() {
  return Fs.mkdtempSync(Path.join(Os.tmpdir(), 'bred-query-subtool-'))
}

function querySource
() {
  return Fs.readFileSync(Path.resolve(Path.dirname(new URL(import.meta.url).pathname),
                                      '..',
                                      'ext/query/query.mjs'),
                         'utf8')
}

// The pinned contract, in both directions.
test('schema', 'every required name is declared by the same properties block',
     () => {
       let bad, schemas

       schemas = schemasOf(querySource())
       equal(schemas.length > 0, true, 'the scanner found the schemas')
       bad = schemas.filter(s => s.missing.length)
       equal(bad.length, 0,
             'a required name the schema does not declare: ' +
             bad.map(s => 'line ' + s.line + ' ' + s.missing.join(',')).join('; '))
     })

test('schema', 'the scanner can fail: a required name with no property is reported',
     () => {
       let bad

       bad = schemasOf("{ type: 'object', properties: { a: { type: 'string' } },\n" +
                       "  required: [ 'a', 'b' ] }")
       equal(bad.length, 1)
       equal(bad[ 0 ].missing.join(','), 'b')
     })

test('schema', 'a nested object is checked against its own properties',
     () => {
       let bad

       bad = schemasOf("{ type: 'object', properties: { a: { type: 'object',\n" +
                       "  properties: { x: { type: 'string' } }, required: [ 'x' ] } },\n" +
                       "  required: [ 'a' ] }")
       equal(bad.length, 2)
       equal(bad[ 0 ].missing.length, 0, 'the outer block declares a')
       equal(bad[ 1 ].missing.length, 0, 'the inner block declares x')
     })

// The handler's side. `file.modify`'s replace branch (js/main-file.mjs) writes
// `edits[i].text`; the query schema must therefore name `text`, and a `with`
// replacement is a deletion the caller is never told about.
test('modifyFile', 'a replace with the schema\'s field replaces the range',
     async () => {
       let dir

       dir = tmpDir()
       try {
         let path, sends, text

         path = Path.join(dir, 'f.txt')
         Fs.writeFileSync(path, 'abcd')
         sends = []
         MainFile.onModify({ sender: { send: (ch, d) => sends.push(d) } },
                           'ch',
                           [ path, [ { type: 'replace', from: 2, to: 3, text: 'X' } ] ])
         await new Promise(resolve => setTimeout(resolve, 50))
         text = Fs.readFileSync(path, 'utf8')
         equal(text, 'abXd', 'the range between from and to is replaced, not deleted')
         equal(sends.length, 1)
         equal(sends[ 0 ].err, undefined, 'the replacement reports no error')
       }
       finally {
         Fs.rmSync(dir, { recursive: true, force: true })
       }
     })

test('modifyFile', 'the edit schema declares the field the handler reads',
     () => {
       let schemas, edit

       schemas = schemasOf(querySource())
       edit = schemas.find(s => s.declared.includes('from') && s.declared.includes('to'))
       equal(edit == undefined, false, 'the replace schema is in the source')
       equal(edit.declared.includes('text'), true,
             'js/main-file.mjs replaces with edits[i].text, so the schema must declare text')
       equal(edit.declared.includes('with'), false,
             'a `with` replacement is deleted silently: the handler never reads it')
     })

// `readFileOrDir` and `readDir` decide "is a directory" from a `file.stat`
// answer. They tested `mode & (1 << 15)`, which is bit 15 of st_mode -- the
// regular-file bit inside S_IFREG (0o100000) -- not S_IFMT's directory value.
// Measured against the raw modes:
//
//   fifo 0o010000   chr 0o020000   dir 0o040000   blk 0o060000
//   reg  0o100000   lnk 0o120000   sock 0o140000
//
// so the old test said "a directory" for a fifo, char device and block device
// (which `readFileOrDir` then sent to dir.get, and `readDir` accepted), and "not
// a directory" for a regular file, a symlink and a socket (which `readFileOrDir`
// then sent to file.get). A directory reached through a symlink -- the case a
// user actually hits -- was read as a file.
//
// js/common-util.mjs's modeType/modeIsDir exist for exactly this and document
// the mask error; js/ext.mjs and js/dir-ops.mjs already ask them. The subtools
// were the callers left spelling it by hand.
//
// These pins drive the handlers with a fake tron that answers `file.stat` with a
// raw mode, and assert the channel chosen next: `file.get` means "read it as a
// file", `dir.get` means "read it as a directory".

// Each raw type, and whether it is a directory.
let types

types = [ { mode: 0o010000, name: 'fifo', dir: 0 },
          { mode: 0o020000, name: 'char device', dir: 0 },
          { mode: 0o040000, name: 'directory', dir: 1 },
          { mode: 0o060000, name: 'block device', dir: 0 },
          { mode: 0o100000, name: 'regular file', dir: 0 },
          { mode: 0o120000, name: 'symlink', dir: 0 },
          { mode: 0o140000, name: 'socket', dir: 0 } ]

// A `tron` whose `file.stat` answers `mode` and which records the channels the
// handler asks next. It follows the real contract rather than calling the
// callback directly: `cmd` resolves to a channel name, and the data arrives
// through `receive` on that channel (js/tron.mjs). No ipc is involved -- the
// point is which channel the handler chooses.
function fakeTron
(mode) {
  let tron, calls

  calls = []
  tron = { cmd
           (name, args) {
             calls.push({ name, args })
             return Promise.resolve(name + ':ch')
           },
           acmd
           () {
             return Promise.resolve({})
           },
           receive
           (ch, cb) {
             // Answer on the next tick, the way main sends back. The stat
             // answer is the whole decision; the rest is only recorded to see
             // which channel was chosen.
             setTimeout(() => {
                          if (ch == 'file.stat:ch')
                            cb({ data: { mode } })
                          else
                            cb({ data: 'contents' })
                        },
                        0)
           },
           send
           () {
           },
           on
           () {
             return () => {}
           } }
  return { tron, calls }
}

// The data channels asked after `file.stat`.
function askedAfterStat
(calls) {
  return calls.map(c => c.name).filter(name => [ 'file.get', 'dir.get' ].includes(name))
}

// Run one handler and wait for its answer, so the assertion sees a finished
// reply rather than a timer. A handler that never calls back still ends the
// test.
function settle
(fn) {
  let got, later

  got = new Promise(resolve => fn(resolve))
  later = new Promise(resolve => setTimeout(resolve, 100, undefined))
  return Promise.race([ got, later ])
}

function bufWith
() {
  return { dir: '/tmp',
           vars
           () {
             return { msgs: [] }
           } }
}

test('mode', 'readFileOrDir reads a fifo, char device and block device as a file',
     async () => {
       let bad

       bad = []
       for (let t of types) {
         let f, got

         if (t.dir)
           continue
         f = fakeTron(t.mode)
         globalThis.tron = f.tron
         got = await settle(cb => Query.readFileOrDir(bufWith(), { path: 'thing' }, cb))
         if (askedAfterStat(f.calls).includes('dir.get'))
           bad.push(t.name + ' (0o' + t.mode.toString(8) + ') went to dir.get')
         equal(got?.type, 'file', t.name + ' is read as a file: ' + JSON.stringify(got))
       }
       equal(bad.length, 0, 'not directories, but read as one: ' + bad.join(', '))
     })

test('mode', 'readDir refuses a fifo, char device and block device as a file',
     async () => {
       let bad

       bad = []
       for (let t of types) {
         let f, got

         if (t.dir)
           continue
         f = fakeTron(t.mode)
         globalThis.tron = f.tron
         got = await settle(cb => Query.readDir(bufWith(), { path: 'thing' }, cb))
         if (got?.success)
           bad.push(t.name + ' (0o' + t.mode.toString(8) + ') was listed as a directory')
         equal(askedAfterStat(f.calls).includes('dir.get'), false,
               t.name + ' is not sent to dir.get')
       }
       equal(bad.length, 0, 'not directories, but accepted as one: ' + bad.join(', '))
     })

test('mode', 'readDir lists a directory, whatever the mode\'s other bits',
     () => {
       // A directory with the permission bits a real umask leaves.
       let f

       f = fakeTron(0o040755)
       globalThis.tron = f.tron
       return settle(cb => Query.readDir(bufWith(), { path: 'src' }, cb))
         .then(got => {
                 equal(got?.success, true, 'a directory is listed: ' + JSON.stringify(got))
                 equal(askedAfterStat(f.calls).includes('dir.get'), true)
               })
     })

Object.entries(tests).forEach(group => globalThis.describe(group[ 0 ],
                                                           () => group[ 1 ].forEach(t => globalThis.it(t.name,
                                                                                                       t.cb))))
