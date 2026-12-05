#!/usr/bin/env node

// A `Mess.<fn>(...)` call must not pass more arguments than `mess.mjs` declares
// that function to take. Anything past the last parameter is silently dropped:
// the call still works, the message just loses half of itself, and that is the
// worst kind of report because it arrives exactly when something has failed.
//
// Two were live when this was written, both on the startup failure paths:
//
//   Mess.yell('Error loading init: ', err.message)   js/bred.mjs
//   Mess.yell('Err getting dirs: ', err.message)     js/bred.mjs
//
// `yell(msg)` takes one, so a failed init.js load reported "Error loading init: "
// and the reason was never printed. The house style is to join at the call site
// ('file.cp: ' + err.message), which keeps the one-argument shape every reader
// assumes. `say(msg, spec)` really does take two, which is why the rule counts
// the module's own declarations instead of assuming one: a check that flagged
// every two-argument call would file `say` at once and teach nobody anything.
//
// The rule is mechanical: count a call's top-level arguments, skipping string
// contents and comments so a comma inside a message is not an argument, and
// compare with the arity `js/mess.mjs` declares. A commented-out call is not a
// call, and a call through anything but the namespace import is not this rule's.
//
// This is a `check`, not a `hunt`: its deliverable is "still zero". It files
// nothing when it passes. See doc/Loop-workers.md's "hunt versus check".

import Fs from 'node:fs'
import Path from 'node:path'
import Url from 'node:url'

// Comments out, strings intact: the `from './x.mjs'` specifier the import scan
// needs is a string, and a `//` inside a string is not a comment.
export
function stripComments
(text) {
  let out, i, quote

  out = ''
  i = 0
  quote = ''
  while (i < text.length) {
    let ch, next

    ch = text[ i ]
    next = text[ i + 1 ]
    if (quote) {
      out += ch
      if (ch == '\\') {
        out += next
        i += 2
        continue
      }
      if (ch == quote)
        quote = ''
      i += 1
      continue
    }
    if ((ch == "'") || (ch == '"') || (ch == '`')) {
      quote = ch
      out += ch
      i += 1
      continue
    }
    if ((ch == '/') && (next == '/')) {
      while ((i < text.length) && (text[ i ] == '\n') == 0)
        i += 1
      continue
    }
    if ((ch == '/') && (next == '*')) {
      i += 2
      while ((i < text.length) && (((text[ i ] == '*') && (text[ i + 1 ] == '/')) == 0))
        i += 1
      i += 2
      continue
    }
    out += ch
    i += 1
  }
  return out
}

// The aliases a file imports with `import * as Mess from '../../js/mess.mjs'`.
export
function messAliases
(text) {
  let out, re, m

  out = new Set()
  re = /import\s+\*\s+as\s+([A-Za-z_$][\w$]*)\s+from\s+'[^']*\/mess\.mjs'/g
  while ((m = re.exec(text)))
    out.add(m[ 1 ])
  return out
}

// Count the parameters a function declaration takes: `()`, `(msg)`,
// `(msg, spec)`. Comments are dropped so a documented parameter is not counted.
function arityOf
(params) {
  let s, depth, count

  s = params.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '').trim()
  if (s.length == 0)
    return 0
  depth = 0
  count = 1
  for (let ch of s)
    if ('([{'.includes(ch))
      depth += 1
    else if (')]}'.includes(ch))
      depth -= 1
    else if ((ch == ',') && (depth == 0))
      count += 1

  return count
}

// The arity `js/mess.mjs` declares for each of its exports, read from the
// module itself in this tree's `export` on its own line, then the function.
export
function aritiesOf
(text) {
  let out, re, m

  out = new Map()
  text = stripComments(text)
  re = /\bexport\s+(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/g
  while ((m = re.exec(text))) {
    let i, depth, params

    i = m.index + m[ 0 ].length - 1
    depth = 0
    while (i < text.length) {
      if (text[ i ] == '(')
        depth += 1
      else if (text[ i ] == ')') {
        depth -= 1
        if (depth == 0)
          break
      }
      i += 1
    }
    params = text.slice(m.index + m[ 0 ].length, i)
    out.set(m[ 1 ], arityOf(params))
  }
  return out
}

// The calls of `alias.<member>(...)` in `text`, as `{ member, args, count,
// line }`, where `count` is the number of top-level arguments written.
export
function callsOf
(text, aliases) {
  let out, body

  out = []
  body = stripComments(text)
  aliases.forEach(alias => {
                    let re, m

                    re = new RegExp('\\b' + alias + '\\s*\\.\\s*([A-Za-z_$][\\w$]*)\\s*\\(', 'g')
                    while ((m = re.exec(body))) {
                      let i, depth, quote, commas, args, start

                      i = m.index + m[ 0 ].length
                      depth = 1
                      quote = ''
                      commas = 0
                      start = i
                      while ((i < body.length) && depth) {
                        let ch

                        ch = body[ i ]
                        if (quote) {
                          if (ch == '\\')
                            i += 1
                          else if (ch == quote)
                            quote = ''
                        }
                        else if ((ch == "'") || (ch == '"') || (ch == '`'))
                          quote = ch
                        else if ([ '(', '[', '{' ].includes(ch))
                          depth += 1
                        else if ([ ')', ']', '}' ].includes(ch)) {
                          depth -= 1
                          if (depth == 0)
                            break
                        }
                        else if ((ch == ',') && (depth == 1))
                          commas += 1
                        i += 1
                      }
                      args = body.slice(start, i).trim()
                      out.push({ member: m[ 1 ],
                                 args,
                                 count: (args.length == 0) ? 0 : commas + 1,
                                 line: body.slice(0, m.index).split('\n').length })
                    }
                  })
  return out
}

function walk
(dir, out, skip) {
  let names

  if (Fs.existsSync(dir) == 0)
    return
  names = Fs.readdirSync(dir)
  names.forEach(name => {
                  let path

                  path = Path.join(dir, name)
                  if (Fs.lstatSync(path).isDirectory()) {
                    if (skip.includes(name) || name.startsWith('.'))
                      return
                    walk(path, out, skip)
                    return
                  }
                  if ([ '.mjs', '.js' ].some(e => name.endsWith(e)))
                    out.push(path)
                })
}

// Every file a call may be written in, relative to `root`.
export
function collect
(root) {
  let files

  files = []
  walk(Path.join(root, 'js'), files, [ 'lib', 'node_modules', 'init' ])
  walk(Path.join(root, 'ext'), files, [ 'lib', 'node_modules', 'init' ])
  return files.map(f => Path.relative(root, f))
}

// The offending calls, as one line each, naming the file, the line, the member,
// the arity and the arguments, so a reader can see what was dropped.
export
function check
(root) {
  let errors, arities

  errors = []
  arities = aritiesOf(Fs.readFileSync(Path.join(root, 'js/mess.mjs'), 'utf8'))
  collect(root).forEach(file => {
                          let text, aliases

                          text = Fs.readFileSync(Path.join(root, file), 'utf8')
                          aliases = messAliases(text)
                          if (aliases.size == 0)
                            return
                          callsOf(text, aliases).forEach(call => {
                                                           let arity

                                                           arity = arities.get(call.member)
                                                           // A member the module does not export is
                                                           // bin/check-namespaces.mjs's row, not this one.
                                                           if (arity == undefined)
                                                             return
                                                           if (call.count <= arity)
                                                             return
                                                           errors.push(file + ':' + call.line + ': Mess.' + call.member +
                                                                          ' takes ' + arity + ' argument(s), got ' +
                                                                          call.count + ' (' +
                                                                          call.args.replace(/\s+/g, ' ') + ')')
                                                         })
                        })
  return errors
}

function main
() {
  let errors, root

  root = Path.resolve(Path.dirname(Url.fileURLToPath(import.meta.url)), '..')
  errors = check(root)
  if (errors.length == 0)
    return 0
  errors.forEach(e => console.error('mess-args: ' + e))
  return 1
}

if (process.argv[1] && (Path.resolve(process.argv[1]) == Url.fileURLToPath(import.meta.url)))
  process.exit(main())
