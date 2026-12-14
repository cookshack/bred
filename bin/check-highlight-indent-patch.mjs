#!/usr/bin/env node

// ext/highlight-indent/lib is generated from node_modules by that extension's
// postinstall and git ignores it (`ext/*/lib`). The one thing in it Bred
// changes is where the indent guides stack: the replit markers draw their lines
// with `zIndex: '-1'`, which puts them behind the active line's background, so
// ext/highlight-indent/bin/postinstall seds that value to
// `var(--z-indent-marker)` -- the step css/bred.css's z ladder declares for it.
//
// A sed that stops matching exits 0 and says nothing, and the lib it left behind
// is not in the diff, so the guides go back behind the line while every commit
// reads clean. That is the inert-generated-lib failure
// bin/check-minimap-patch.mjs already makes loud for ext/minimap, and
// highlight-indent is the second extension with a patch of its own.
//
// It asserts the observable state -- the value the file the browser loads now
// carries -- rather than the sed, because a pattern that matches the source and
// writes nothing is the failure being guarded against.
//
// It only looks when the extension is installed: a checkout that never added it
// has no generated lib, which is not an error.

import Fs from 'node:fs'
import Path from 'node:path'
import Url from 'node:url'

let root, marker

root = Path.resolve(Path.dirname(Url.fileURLToPath(import.meta.url)), '..')

// The value the postinstall writes: `50` on css/bred.css's z ladder, above the
// line. Matching the patched value and not the old one is the whole point.
marker = 'var(--z-indent-marker)'

export
function check
(dir) {
  let errors, file, src

  errors = []
  file = Path.join(dir, 'ext', 'highlight-indent', 'lib', '@replit', 'codemirror-indentation-markers.js')
  if (Fs.existsSync(file) == 0)
    return errors
  src = Fs.readFileSync(file, 'utf8')
  if (src.includes(marker) == 0)
    errors.push('ext/highlight-indent/lib is stale: ' + file + ' keeps the markers at zIndex -1, so the guides ' +
                'draw behind the active line. Run ext/highlight-indent/bin/postinstall')
  return errors
}

function main
() {
  let errors

  errors = check(root)
  if (errors.length == 0)
    return 0
  errors.forEach(e => console.error('highlight-indent: ' + e))
  return 1
}

if (process.argv[ 1 ] && (Path.resolve(process.argv[ 1 ]) == Url.fileURLToPath(import.meta.url)))
  process.exit(main())
