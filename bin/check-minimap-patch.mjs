#!/usr/bin/env node

// The minimap's vendored lib lives in ext/minimap/lib, which that extension's
// install generates from node_modules and git ignores. Its flicker fixes are
// applied by ext/minimap/bin/patch-lib.mjs, and that script only ran from the
// extension's postinstall -- so a lib generated before the script changed never
// got them, while the source and the commits looked right. That is exactly what
// happened: the lib was over a year old and every minimap fix was inert.
//
// This makes the gap loud. It only looks when the extension is installed; a
// checkout that never added it has no generated lib, which is not an error.

import Fs from 'node:fs'
import Path from 'node:path'
import Url from 'node:url'

let root

root = Path.resolve(Path.dirname(Url.fileURLToPath(import.meta.url)), '..')

function stale
(errors, src, marker, why) {
  if (src.includes(marker))
    return
  errors.push('ext/minimap/lib is stale (' + why + '): run `node ext/minimap/bin/patch-lib.mjs`')
}

export
function check
(dir) {
  let errors, file, src

  errors = []
  file = Path.join(dir, 'ext', 'minimap', 'lib', '@replit', 'codemirror-minimap.js')
  if (Fs.existsSync(file) == 0)
    return errors
  src = Fs.readFileSync(file, 'utf8')
  stale(errors, src, 'this._fontSig', 'the font cache is cleared on every render')
  stale(errors, src, 'if (this.canvas.width !== width * Scale.PixelMultiplier)', 'the canvas is resized on every render')
  stale(errors, src, 'overflow: "hidden",', 'the editor is still a scroll container')
  return errors
}

function main
() {
  let errors

  errors = check(root)
  if (errors.length == 0)
    return 0
  errors.forEach(e => console.error('minimap: ' + e))
  return 1
}

if (process.argv[ 1 ] && (Path.resolve(process.argv[ 1 ]) == Url.fileURLToPath(import.meta.url)))
  process.exit(main())
