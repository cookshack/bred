#!/usr/bin/env node

// A namespace reference names a member of the module it imported:
// `import * as Mess from '../js/mess.mjs'` then `Mess.throw(...)` is a call of
// `mess.mjs`'s `throw`, and that is only a promise. Nothing checks it. eslint's
// `no-undef` cannot: `Mess` is defined, and the member is a property read.
//
// So a rename or a move leaves the call site live and the call `undefined`, and
// the failure arrives as a caller's TypeError at the moment the branch runs --
// often the error branch, which is the one time nobody is reading carefully.
// Four were live when this was written, and two of them throw:
//
//   Mess.throw   js/mess.mjs exports `toss`; it was the null branch of
//                `Prompt.choose`, so cancelling a Choose dialog threw
//                "Mess.throw is not a function" instead of reporting anything
//   Ed.save      js/ed.mjs exports the function as `cmdSave`, so "save" on a
//                hex buffer threw the same way
//   Ed.use       it was `U.use` in js/common-util.mjs
//   CMLint.hideTooltip
//                `hideTooltip` is a module-local in the vendored
//                lib/@codemirror/lint.js and is never exported
//
// The rule is deliberately narrow, the way bin/check-dispatch.mjs's is: **a
// `Ns.member` reference to a former `import * as Ns from` must name a member
// that module exports**. It says nothing about a member that exists and does
// the wrong thing, and it does not follow a re-export -- both are judgement,
// and a check that guesses is the check people stop reading. A member reached
// through a `(...)` or a computed key is not a reference and is skipped.
//
// This is a `check`, not a `hunt`: its deliverable is "still zero". It files
// nothing when it passes. See doc/Loop-workers.md's "hunt versus check".

import Fs from 'node:fs'
import Path from 'node:path'
import Url from 'node:url'

// What a module exports, in this tree's two styles:
//
//   export
//   function x            export
//   let a, b = 1, c       export { a, b as c }
//
// Comments are stripped first, because this tree writes `export`, sometimes a
// comment, then the declaration, and an anchored regex misses it. That mistake
// is the one that made an earlier survey of this surface read four real names
// as missing and twelve false ones.
export
function exportsOf
(text) {
  let out, m, re

  out = new Set()
  text = stripComments(text)
  re = /\bexport\s+(?:async\s+)?(?:function|class)\s+([A-Za-z_$][\w$]*)/g
  while ((m = re.exec(text)))
    out.add(m[ 1 ])
  // The declarator list runs to a blank line, or to a line that does not
  // continue the last one with a trailing comma. One declarator per line is
  // this tree's style, so that is enough and a real parse is not needed.
  re = /\bexport\s+(?:let|const|var)\s+([\s\S]*?)(?:\n\n|\n(?=\S)|\n$)/g
  while ((m = re.exec(text)))
    declarators(m[ 1 ]).forEach(name => out.add(name))
  re = /\bexport\s*\{([^}]*)\}/g
  while ((m = re.exec(text)))
    m[ 1 ].split(',').forEach(part => {
                                let bits

                                bits = part.trim().split(/\s+as\s+/)
                                if (bits.length == 0 || bits[ 0 ] == '')
                                  return
                                out.add(bits[ bits.length - 1 ].trim())
                              })
  if (/\bexport\s+default\b/.test(text))
    out.add('default')
  return out
}

// The names a `let a = 1, b = 2` line declares, with the initialiser and any
// destructuring dropped.
function declarators
(text) {
  let out

  out = []
  text.split(/[,\n]/).forEach(part => {
                                let m

                                m = /^\s*([A-Za-z_$][\w$]*)/.exec(part.replace(/=.*$/, ''))
                                if (m)
                                  out.push(m[ 1 ])
                              })
  return out
}

// String contents blanked, quotes kept. An event name is a string --
// `Ev.on('Mess.push', ...)` names an event, not a member of `mess.mjs` -- so a
// scan that keeps string contents reports the one thing that is not a reference.
// Length is preserved, so a line number computed from the result is still the
// real one.
//
// A template literal is not all text. `${...}` is an expression and runs, so
// treating the whole literal as a string hides every reference inside one:
// js/shell.mjs builds a RegExp with `Ed.escapeForRe(name)` inside a template and
// no scan ever looked at it. The literal's own text is blanked, the expression
// is kept as code, and an expression can hold a nested template or a string, so
// the scanner keeps a stack of contexts instead of one quote character.
function stripStrings
(text) {
  let out, i, stack

  out = ''
  i = 0
  // 'code', 'str' with a quote, 'template' for literal text, 'expr' for the
  // inside of a `${`, which tracks its own braces so the `${` it belongs to is
  // the one it closes.
  stack = [ { kind: 'code' } ]
  while (i < text.length) {
    let top, ch, next

    top = stack[ stack.length - 1 ]
    ch = text[ i ]
    next = text[ i + 1 ]
    if ((top.kind == 'str') || (top.kind == 'template')) {
      if (ch == '\\') {
        out += '  '
        i += 2
        continue
      }
      if (((top.kind == 'str') && (ch == top.quote)) || ((top.kind == 'template') && (ch == '`'))) {
        stack.pop()
        out += ch
        i += 1
        continue
      }
      if ((top.kind == 'template') && (ch == '$') && (next == '{')) {
        stack.push({ kind: 'expr', depth: 0 })
        out += '${'
        i += 2
        continue
      }
      out += '\n'.includes(ch) ? ch : ' '
      i += 1
      continue
    }
    if (top.kind == 'expr') {
      if (ch == '{') {
        top.depth += 1
        out += ch
        i += 1
        continue
      }
      if (ch == '}') {
        if (top.depth == 0) {
          stack.pop()
          out += ch
          i += 1
          continue
        }
        top.depth -= 1
        out += ch
        i += 1
        continue
      }
    }
    if ((ch == "'") || (ch == '"')) {
      stack.push({ kind: 'str', quote: ch })
      out += ch
      i += 1
      continue
    }
    if (ch == '`') {
      stack.push({ kind: 'template' })
      out += ch
      i += 1
      continue
    }
    out += ch
    i += 1
  }
  return out
}

// Comments out, strings intact: a `//` inside a string is not a comment, and
// blanking the strings would also blank the `from './x.mjs'` spec that the
// import scan needs.
//
// The line structure is kept, because a reference's line is computed from the
// result: a `//` comment leaves its newline in place, and a `/* ... */` block
// keeps one for every newline it spans. Dropping a block's newlines moved every
// reference below it up by the number of lines the comment covered.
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
      while ((i < text.length) && (((text[ i ] == '*') && (text[ i + 1 ] == '/')) == 0)) {
        if (text[ i ] == '\n')
          out += '\n'
        i += 1
      }
      i += 2
      continue
    }
    out += ch
    i += 1
  }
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

// Every file a reference may be written in, relative to `root`.
export
function collect
(root) {
  let files

  files = []
  walk(Path.join(root, 'js'), files, [ 'lib', 'node_modules', 'init' ])
  walk(Path.join(root, 'ext'), files, [ 'lib', 'node_modules', 'init' ])
  return files.map(f => Path.relative(root, f))
}

// The namespace imports of one file: alias, and the module it resolves to.
export
function importsOf
(root, file) {
  let text, re, m, out

  out = []
  text = stripComments(Fs.readFileSync(Path.join(root, file), 'utf8'))
  re = /import\s+\*\s+as\s+([A-Za-z_$][\w$]*)\s+from\s+'([^']+)'/g
  while ((m = re.exec(text)))
    out.push({ alias: m[ 1 ], spec: m[ 2 ] })
  return out
}

// A specifier resolves only within the tree: a bare package name is somebody
// else's module, and its exports are not ours to check.
function resolve
(root, file, spec) {
  let target

  if (spec.startsWith('.') == 0)
    return 0
  target = Path.resolve(Path.join(root, Path.dirname(file)), spec)
  if (Fs.existsSync(target) == 0)
    return 0
  return target
}

// The member names a file reads off each of its namespace imports, as
// `{ alias, spec, member, line }`. A member that is not a plain identifier
// (`Ns[ x ]`, `Ns?.x` after an optional call) is not a reference this rule can
// decide, and is skipped rather than guessed at.
export
function referencesOf
(root, file) {
  let text, body, out

  out = []
  text = stripComments(Fs.readFileSync(Path.join(root, file), 'utf8'))
  // `import` statements are not references: their specifiers are paths, and a
  // file name like `Mess.mjs` would read as a member of a namespace.
  body = text.replace(/^\s*import\b[^\n]*$/gm, '')
  // And a string is not a member: `Ev.on('Mess.push', ...)` names an event.
  body = stripStrings(body)
  importsOf(root, file).forEach(ns => {
                                  let re, m

                                  re = new RegExp('\\b' + ns.alias + '\\s*\\.\\s*([A-Za-z_$][\\w$]*)', 'g')
                                  while ((m = re.exec(body)))
                                    out.push({ alias: ns.alias,
                                               spec: ns.spec,
                                               member: m[ 1 ],
                                               line: body.slice(0, m.index).split('\n').length })
                                })
  return out
}

// A module's exports, read once per file: `check` asks about the same module
// from every call site it has.
let exportsCache

function exportsOnce
(target) {
  if (exportsCache.has(target) == 0)
    exportsCache.set(target, exportsOf(Fs.readFileSync(target, 'utf8')))
  return exportsCache.get(target)
}

// The offending references, as one line each, naming the file and line.
export
function check
(root) {
  let errors

  errors = []
  exportsCache = new Map()

  collect(root).forEach(file => {
                          referencesOf(root, file).forEach(ref => {
                                                             let target

                                                             target = resolve(root, file, ref.spec)
                                                             if (target == 0)
                                                               return
                                                             if (exportsOnce(target).has(ref.member))
                                                               return
                                                             errors.push(file + ':' + ref.line + ': ' + ref.alias + '.' + ref.member +
                                                                          ' is not exported by ' + ref.spec)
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
  errors.forEach(e => console.error('namespaces: ' + e))
  return 1
}

if (process.argv[1] && (Path.resolve(process.argv[1]) == Url.fileURLToPath(import.meta.url)))
  process.exit(main())
