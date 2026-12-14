#!/usr/bin/env node

// The other half of the command-name check in bin/check-dispatch.mjs.
//
// check-dispatch reads the names the UI *dispatches*: Cmd.run/Cmd.exec, the
// object-form data-run/data-after values, Em.on bindings and menu entries. It
// does not read the literal names the code *looks up* with Cmd.get, Cmd.getMo
// and Cmd.runMo, nor a data attribute written inside a selector string
// (`[data-run="..."]`), and a rename there fails just as quietly: Cmd.get
// returns undefined, so `if (Cmd.get('update'))` silently disables the Assist
// repaint, and runMo only Mess.warns.
//
// Registration is check-dispatch's: it collects Cmd.add literals and the
// `<key> mode` command Mode.add makes, and comparing both reference surfaces
// against one definition is the point. This module owns only the references
// check-dispatch does not scan, so a future rename of a registered command
// cannot leave one spelling unchecked.
//
// Like check-dispatch this is a `check`, not a `hunt`: its deliverable is
// "still zero", and it files nothing when it passes.

import Fs from 'node:fs'
import Path from 'node:path'
import Url from 'node:url'

import { canon, collect, dataAttrs, scan } from './check-dispatch.mjs'

// A reference is `{ kind, name }`, where `kind` is the surface as it is written
// so a failure names the spelling that has to change.
export
function refs
(text) {
  let out, attrs

  out = []
  // The markup spelling comes from check-dispatch's list, which is js/Em.mjs's
  // read set: a `data-*` value the dispatcher does not run is not a command name
  // to check, and scanning one let a dead value look checked (ch307). The single
  // quote is written \x27 so the pattern is a single-quoted string like the rest.
  attrs = dataAttrs.join('|')
  text = uncommented(text)
  addLookups(out, text, /Cmd\.(get|getMo|runMo)\(\s*'([^']+)'\s*[,)]/g)
  addAttributes(out, text, new RegExp('\\b(' + attrs + ')\\s*=\\s*"([^"]*)"', 'g'))
  addAttributes(out, text, new RegExp('\\b(' + attrs + ')\\s*=\\s*\\x27([^\\x27]*)\\x27', 'g'))
  return out
}

// The literal is the whole first argument: `'a' + b` asks for a name the check
// cannot know, and reading its prefix would report a false dead command.
function addLookups
(out, text, re) {
  let m

  re.lastIndex = 0
  while ((m = re.exec(text)))
    out.push({ kind: 'Cmd.' + m[ 1 ], name: m[ 2 ] })
}

function addAttributes
(out, text, re) {
  let m

  re.lastIndex = 0
  while ((m = re.exec(text))) {
    if (dynamic(m[ 2 ]))
      continue
    out.push({ kind: m[ 1 ], name: m[ 2 ] })
  }
}

// A value built from a variable is not a name to check: `data-run="${cmd}"`
// and an empty attribute are decided at run time.
function dynamic
(name) {
  if (name.trim().length == 0)
    return 1
  return name.includes('${') ? 1 : 0
}

// Comments are masked so a disabled line is not read as a live reference.
// String and template literals are opaque: a `//` inside one is content, not a
// comment. The mask keeps every character's offset, so nothing shifts.
function uncommented
(text) {
  let chars, i, mode, quote

  chars = text.split('')
  i = 0
  mode = ''
  quote = ''
  while (i < text.length) {
    let at

    at = text[ i ]
    if (mode == 'line') {
      chars[ i ] = ' '
      if (at == '\n')
        mode = ''
    }
    else if (mode == 'block') {
      chars[ i ] = ' '
      if ((at == '*') && (text[ i + 1 ] == '/')) {
        chars[ i + 1 ] = ' '
        i += 1
        mode = ''
      }
    }
    else if (quote) {
      if (at == '\\')
        i += 1
      else if (at == quote)
        quote = ''
    }
    else if ((at == "'") || (at == '"') || (at == '`'))
      quote = at
    else if ((at == '/') && (text[ i + 1 ] == '/')) {
      chars[ i ] = ' '
      chars[ i + 1 ] = ' '
      i += 1
      mode = 'line'
    }
    else if ((at == '/') && (text[ i + 1 ] == '*')) {
      chars[ i ] = ' '
      chars[ i + 1 ] = ' '
      i += 1
      mode = 'block'
    }
    i += 1
  }
  return chars.join('')
}

export
function check
(root) {
  let errors, files, registered

  files = collect(root)
  registered = scan(root, files).registered
  errors = []
  files.forEach(file => checkOne(errors, registered, root, file))
  return errors
}

function checkOne
(errors, registered, root, file) {
  let text

  text = Fs.readFileSync(Path.join(root, file), 'utf8')
  refs(text).forEach(ref => {
                       if (registered.has(canon(ref.name)))
                         return
                       errors.push(file + ': ' + ref.kind + ' "' + canon(ref.name) + '" is not a registered command')
                     })
}

function main
() {
  let errors, root

  root = Path.resolve(Path.dirname(Url.fileURLToPath(import.meta.url)), '..')
  errors = check(root)
  if (errors.length == 0)
    return 0
  errors.forEach(e => console.error('cmd names: ' + e))
  return 1
}

if (process.argv[1] && (Path.resolve(process.argv[1]) == Url.fileURLToPath(import.meta.url)))
  process.exit(main())
