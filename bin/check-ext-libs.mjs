#!/usr/bin/env node

// `.READY` is npm's claim that an extension's postinstall finished: every
// ext/*/package.json pipes it through `... && touch .READY`, so the marker only
// exists after a run that exited 0. Exit 0 is not the same as did the work --
// the last command of a script decides -- and the lib the postinstall writes is
// gitignored (`ext/*/lib`), so a copy that never landed shows in no diff.
//
// What it costs when that happens: js/ext.mjs loads `<ext>/<name>.mjs`, whose
// import of the missing file rejects into `Mess.yell('Extension: rich: Cannot
// find module ...')` at startup. That reads like a code defect and it is an
// install one, and `npm run check` is where an install one should be named.
//
// The rule: with `.READY` present, every file an extension's own module reads
// from its generated lib/ must exist. Four reader shapes count because all four
// are in the tree -- a static import (ext/rich's marked), a side-effect one
// (ext/minesweeper's custom element), a dynamic one, and a URL built from
// import.meta.url (ext/spell fetches its wasm and dictionaries).
//
// It asserts the observable state, the file the module asks for, and not the
// postinstall that writes it: a step that copies from a moved path exits 0 just
// as a step that copies from the right one does. The two patched libs have
// their own checks for the same reason (bin/check-minimap-patch.mjs,
// bin/check-highlight-indent-patch.mjs); this is the other half of that surface.
//
// It only looks at an extension that has run its postinstall: a checkout that
// never installed one has no marker and no generated lib, which is not an error.

import Fs from 'node:fs'
import Path from 'node:path'
import Url from 'node:url'

// Global, and lastIndex reset before each read: a non-global `exec` in a while
// loop never advances, and a stale lastIndex skips the start of a module.
let specRes

specRes = [ /\bfrom\s+'(\.[^']*)'/g,
            /\bimport\s+'(\.[^']*)'/g,
            /\bimport\s*\(\s*'(\.[^']*)'/g,
            /\bnew URL\s*\(\s*'(\.[^']*)'/g ]

function specsIn
(src) {
  let specs

  specs = []
  for (let re of specRes) {
    let m

    re.lastIndex = 0
    while ((m = re.exec(src)))
      if (m[ 1 ].indexOf('./lib/') == 0)
        specs.push(m[ 1 ])
  }
  return specs
}

// The specs one module reads out of its own generated lib, and only those:
// anything else it names is source in git, which a missing file already reports.
function moduleSpecs
(ext, file) {
  return specsIn(Fs.readFileSync(Path.join(ext, file), 'utf8'))
}

function modules
(ext) {
  let names

  names = []
  for (let file of Fs.readdirSync(ext))
    if (Path.extname(file) == '.mjs')
      names.push(file)
  return names
}

export
function check
(dir) {
  let errors, base

  errors = []
  base = Path.join(dir, 'ext')
  if (Fs.existsSync(base) == 0)
    return errors
  for (let name of Fs.readdirSync(base)) {
    let ext

    ext = Path.join(base, name)
    // The marker npm's own postinstall touches, beside the dir it installed.
    if (Fs.existsSync(Path.join(ext, '.READY')) == 0)
      continue
    // The module Ext.load imports, and whatever it imports beside itself. A
    // file inside lib/ is not read for more imports: the vendored tree brings
    // its own, and its missing pieces are the vendoring's business.
    for (let file of modules(ext))
      for (let spec of moduleSpecs(ext, file)) {
        if (Fs.existsSync(Path.join(ext, spec)))
          continue
        errors.push('ext/' + name + '/' + file + ': ' + spec.slice(2) +
                    ' is missing, but .READY says the extension is installed, so its postinstall never ' +
                    'copied it. Run it again: cd ext/' + name + ' && npm run postinstall')
      }
  }
  return errors
}

function main
() {
  let errors, root

  root = Path.resolve(Path.dirname(Url.fileURLToPath(import.meta.url)), '..')
  errors = check(root)
  if (errors.length == 0)
    return 0
  errors.forEach(e => console.error('ext-libs: ' + e))
  return 1
}

if (process.argv[ 1 ] && (Path.resolve(process.argv[ 1 ]) == Url.fileURLToPath(import.meta.url)))
  process.exit(main())
