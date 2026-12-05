import { equal } from 'node:assert/strict'
import Fs from 'node:fs'

import * as ThemeLight from '../js/theme-solarized-light.mjs'

// css/bred.css is the app's main stylesheet, and it accumulated rules for
// elements that no longer exist. A rename leaves the old selector behind, and
// it is then read as the live rule: `.float-ww.bred-qr` still sets the
// query-replace float's height although js/ed.mjs's `qrLayoutW` writes
// `bred-qr-ww`, so the rule dresses nothing and the class it was written for is
// unnamed. Seven other groups were the same shape: `.menu-panel` and
// `#menu-panel-mid` (the old menu bar), `.bred-devtools` (a devtools button
// replaced by `bred-add-tab`/`bred-restart`), `.showLink`/`.lightLink`,
// `.bred-filler`, `.bred-zebra` (the zebra extension now uses CodeMirror's
// `cm-zebraStripe`), and `.bred-ed-link` (clickable things carry `data-run`).
//
// The rule pinned here is the one test/code-css.mjs and test/vc-css.mjs apply
// to their sheets: a class a selector names is written by a source, or the
// selector dresses nothing. It is per sheet because a sheet's classes are
// written by the code that owns it.
//
// The rule now runs over every sheet in css/ and ext/*/*.css, not only
// css/bred.css, because the sheets without a test of their own kept the same
// defect. Seven rules dressed a class nothing writes: `.buffers-h` (the buffer
// list's heading, which js/Buf.mjs stopped building), `.options-setting` (the
// options page has one `options-h` heading, not a heading per setting),
// `.switch-hw`/`.switch-h` (the switch prompt's old header), `.test_buffer-des-two`
// (js/bred.mjs builds `test_buffer-des-three` now), `.assist-h` (the Assist
// sidebar's heading, replaced by `assist-main-h`) and `.query-sug` (the prompt
// suggestions are `bred-prompt-sug*`). Each matched no element, so deleting it
// changes no layout.
//
// Three namespaces are not bred's to write and are allowed by prefix rather
// than by name, because the whole namespace is theirs:
//
//   - `cm-`: CodeMirror's own classes, plus the vendored extensions under
//     ext/<name>/lib (which the source scan does not read, since they are not
//     bred's code).
//   - `filter-clr-`: the theme's filter meanings, written into `:root` by
//     js/ed.mjs's `initTheme` and checked by test/check-css-vars.mjs.
//
// And the four diagnostic severities are allowed by name: js/wode-view.mjs
// writes the class as `'bred-' + diag.severity`, a suffix a literal scan cannot
// see, so `bred-error` and its siblings look unwritten when they are not. The
// rich headings are the same shape with a number: ext/rich/rich.mjs writes
// `'rich-h' + depth`, so the four names are `built` from a written base rather
// than spelled whole.

let css, sources, tests, sheets

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// Comments are stripped first: a class named only in a comment is not a rule
// that dresses anything, and a commented-out block is not a live declaration.
function strip
(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, '')
}

function selectorList
(text) {
  return text.split(',').map(s => s.replace(/\s+/g, ' ').trim())
}

// The declaration blocks of `selector`, in source order, so a later rule
// overrides an earlier one exactly as the browser would. Empty when no rule
// names it.
function blocks
(source, selector) {
  let found, re, m

  found = []
  re = /([^{}]+)\{([^{}]*)\}/g
  while ((m = re.exec(strip(source))))
    if (selectorList(m[ 1 ]).includes(selector))
      found.push(m[ 2 ])
  return found
}

// The value of `prop` for `selector`, last declaration winning.
function value
(source, selector, prop) {
  let decls, i

  decls = blocks(source, selector).join(';')
  i = decls.split(';').length - 1
  while (i >= 0) {
    let one, colon

    one = decls.split(';')[ i ].trim()
    colon = one.indexOf(':')
    if ((colon > 0) && (one.slice(0, colon).trim() == prop))
      return one.slice(colon + 1).trim()
    i -= 1
  }
  return undefined
}

// Every class any selector in the sheet names, comments stripped first.
function selectorClasses
(source) {
  let out, re, m

  out = []
  re = /([^{}]+)\{/g
  while ((m = re.exec(strip(source))))
    (m[ 1 ].match(/\.[A-Za-z_][A-Za-z0-9_-]*/g) || []).forEach(c => out.push(c.slice(1)))
  return out
}

let allowed, allowedNames, builtNames, builtBase

// The namespaces and names that are not bred's to write. See the note at the
// top of this file.
allowed = [ 'cm-' ]
allowedNames = [ 'bred-error', 'bred-warning', 'bred-hint', 'bred-info' ]
// A written base a source appends a number to: ext/rich/rich.mjs's
// `'rich-h' + depth`. A suffix has to be spelled out somewhere to be read as a
// build, and the number is the part that is not.
builtBase = [ 'rich-h' ]
// A class js/ and ext/ build by appending a literal to an argument:
// `laneMark`'s `base + '-stopped'`. The base is a variable, so the two halves
// cannot be joined by a scan; the state mark is the only class built this way.
builtNames = [ 'code-msg-mark-stopped', 'assist-subagent-state-stopped' ]

function foreign
(cls) {
  return (allowed.some(prefix => cls.startsWith(prefix)) || allowedNames.includes(cls)) ? 1 : 0
}

// A class is written when a source names it whole, when a source builds it from
// a namespace fragment, or when it is one of the named builds above.
function whole
(cls, text) {
  return new RegExp('(^|[^A-Za-z0-9_-])' + cls + '($|[^A-Za-z0-9_-])').test(text)
}

// The namespace fragments a source concatenates, split into their words: a
// quoted literal that ends with '-' builds a class from a namespace
// (`'hex-col-' + i`, `'man-r-' + role`, `'mess-' + type`,
// `'assist-mode-' + key`). The hyphen is what makes the fragment a piece of a
// class rather than a word: reading every literal beside a `+` as a fragment
// would make `'buf' + n` name every `buf*` class.
function prefixes
() {
  let out, re

  out = new Set()
  re = /(['"])([^'"\n]*)\1\s*\+|\+\s*(['"])([^'"\n]*)\3/g
  sources.forEach(text => addPrefixes(out, text, re))
  return out
}

function addPrefixes
(out, text, re) {
  let m

  re.lastIndex = 0
  while ((m = re.exec(text)))
    ((m[ 2 ] == undefined) ? m[ 4 ] : m[ 2 ])
      .split(/\s+/)
      .filter(w => (w.length > 1) && w.endsWith('-'))
      .forEach(w => out.add(w))
}

let parts

function numbered
(cls) {
  return builtBase.some(base => cls.startsWith(base) && /^[0-9]+$/.test(cls.slice(base.length))) ? 1 : 0
}

function built
(cls) {
  if (builtNames.includes(cls))
    return 1
  if (numbered(cls))
    return 1
  if ([ ...parts ].some(p => cls.startsWith(p)))
    return 1
  return 0
}

function written
(cls) {
  if (sources.some(text => whole(cls, text)))
    return 1
  return built(cls)
}

function readSources
() {
  let out

  out = []
  Fs.readdirSync(new URL('../js', import.meta.url))
    .filter(f => /\.mjs$/.test(f))
    .forEach(f => out.push(Fs.readFileSync(new URL('../js/' + f, import.meta.url), 'utf8')))
  Fs.readdirSync(new URL('../ext', import.meta.url))
    .filter(d => (d == 'init') ? 0 : Fs.statSync(new URL('../ext/' + d, import.meta.url)).isDirectory())
    .forEach(d => {
               Fs.readdirSync(new URL('../ext/' + d, import.meta.url))
                 .filter(f => /\.mjs$/.test(f))
                 .forEach(f => out.push(Fs.readFileSync(new URL('../ext/' + d + '/' + f, import.meta.url), 'utf8')))
             })
  return out
}

// Every stylesheet the app loads: css/*.css and ext/*/*.css. A sheet's classes
// are written by the code that owns it, so the rule is the same one, run per
// sheet and reported with the sheet's path.
function readSheets
() {
  let out

  out = []
  Fs.readdirSync(new URL('../css', import.meta.url))
    .filter(f => f.endsWith('.css'))
    .forEach(f => out.push({ path: 'css/' + f,
                             css: Fs.readFileSync(new URL('../css/' + f, import.meta.url), 'utf8') }))
  Fs.readdirSync(new URL('../ext', import.meta.url))
    .filter(d => (d == 'init') ? 0 : Fs.statSync(new URL('../ext/' + d, import.meta.url)).isDirectory())
    .forEach(d => {
               Fs.readdirSync(new URL('../ext/' + d, import.meta.url))
                 .filter(f => f.endsWith('.css'))
                 .forEach(f => out.push({ path: 'ext/' + d + '/' + f,
                                          css: Fs.readFileSync(new URL('../ext/' + d + '/' + f, import.meta.url), 'utf8') }))
             })
  return out
}

// The selectors in one sheet that name a class nothing writes, each pushed as
// `path: class` so the message names the sheet that has to lose the rule.
function addDead
(dead, sheet) {
  let classes

  classes = selectorClasses(sheet.css).filter(cls => (foreign(cls) == 0) && (written(cls) == 0))
  classes.forEach(cls => dead.push(sheet.path + ': ' + cls))
}

tests = {}
css = Fs.readFileSync(new URL('../css/bred.css', import.meta.url), 'utf8')
sources = readSources()
parts = prefixes()
sheets = readSheets()

test('rules', 'every class a selector names is written by a source',
     () => {
       let dead

       dead = selectorClasses(css).filter(cls => foreign(cls) == 0).filter(cls => written(cls) == 0)
       // One name per class, so the message names the class once however many
       // rules still carry it.
       dead = dead.filter((cls, i) => dead.indexOf(cls) == i)
       equal(dead.length, 0,
             'these selectors name a class nothing writes: ' + dead.join(', '))
     })

test('rules', 'the old menu bar is gone from the sheet as well as the dom',
     () => {
       // `.menu-panel` had no class scan left to catch it: it is a rule of its
       // own, and the id rule beside it is not a class at all.
       equal(blocks(css, '.menu-panel').length, 0, '.menu-panel dresses the old menu bar')
       equal(blocks(css, '#menu-panel-mid').length, 0, '#menu-panel-mid dresses the old menu bar')
     })

test('live', 'the toolbar keeps the dress the dead devtools rule shared',
     () => {
       // `.bred-add-tab, .bred-devtools, .bred-restart` shared one rule, and the
       // two live buttons still need it: the dead name is what was removed.
       equal(value(css, '.bred-add-tab', 'aspect-ratio'), '1 / 1',
             'the add-tab button lost the square its dead sibling shared')
       equal(value(css, '.bred-restart', 'aspect-ratio'), '1 / 1',
             'the restart button lost the square its dead sibling shared')
       equal(value(css, '.bred-add-tab > img', 'height'), '70%',
             'the add-tab icon lost the size its dead sibling shared')
     })

test('live', 'the float the dead qr selector dressed is still a float',
     () => {
       // The deleted rule set the query-replace float's height using
       // `--height-menu`. That selector named `bred-qr`, which js/ed.mjs no
       // longer writes, so it matched nothing; the float itself is `float-ww`,
       // and that rule is what must survive the deletion.
       equal(value(css, '.float-ww', 'display'), 'flex',
             'the float container lost its layout')
       equal(blocks(css, '.float-ww.bred-qr').length, 0,
             'the dead qr height selector is back')
     })

// `.filter-clr-emph` was a class rule whose class no source wrote: the code
// view's hover arrows read the custom property directly, so the deleted rule
// matched nothing. The property is what has to survive -- `initTheme` writes
// `--filter-clr-*` from each theme's `filterMeanings`, and test/check-css-vars
// checks that meaning is a filter -- and the arrow rule that reads it must
// stay, or the arrows lose the emphasis colour the deletion was never about.
test('live', 'the emph filter the dead class rule shared is still read directly',
     () => {
       let arrow, theme

       theme = ThemeLight.theme
       equal(blocks(css, '.filter-clr-emph').length, 0,
             'the dead filter-clr-emph class rule is back')
       equal(theme.filterMeanings?.emph == undefined, false,
             'no theme supplies the emph filter, so initTheme writes nothing for it')
       // The arrows apply the property, not the class: that reader is what makes
       // deleting the class layout-neutral instead of a lost colour.
       arrow = sheets.find(s => s.path == 'ext/code/code.css')
       equal(arrow == undefined, false, 'read no ext/code/code.css sheet')
       equal(/filter:\s*var\(--filter-clr-emph\)/.test(arrow.css), true,
             'the code view hover arrows no longer read the emph filter')
     })

// The completion popup has two placements, and the client names the one it used
// on the element: `writeMeasure` toggles exactly one of `cm-tooltip-above` and
// `cm-tooltip-below` (lib/@codemirror/view.js). A popup below the cursor meets
// the text at its top edge, so only its bottom corners round, and one above
// rounds its top. Both of the sheet's corner rules named `-below`, so a below
// popup was rounded at all four corners and an above one at none -- the
// placement the user sees whenever the cursor is near the bottom of the pane.
test('rules', 'the completion popup rounds only the side away from the text',
     () => {
       let above, below

       above = '.cm-tooltip.cm-tooltip-autocomplete.cm-tooltip-above'
       below = '.cm-tooltip.cm-tooltip-autocomplete.cm-tooltip-below'
       equal(value(css, above, 'border-top-left-radius'), '0.25rem',
             'a popup above the cursor lost its top-left corner')
       equal(value(css, above, 'border-top-right-radius'), '0.25rem',
             'a popup above the cursor lost its top-right corner')
       equal(value(css, below, 'border-bottom-left-radius'), '0.25rem',
             'a popup below the cursor lost its bottom-left corner')
       equal(value(css, below, 'border-bottom-right-radius'), '0.25rem',
             'a popup below the cursor lost its bottom-right corner')
       equal(value(css, below, 'border-top-left-radius'), undefined,
             'a popup below the cursor rounds the edge that meets the text')
       equal(value(css, above, 'border-bottom-left-radius'), undefined,
             'a popup above the cursor rounds the edge that meets the text')
     })

test('rules', 'every class any sheet names is written by a source',
     () => {
       let dead

       // One entry per sheet and class, so the message names the sheet that has
       // to lose the rule. `css/bred.css` is in here too: the rule is the same
       // one, and running it twice is cheaper than keeping two scans.
       dead = []
       sheets.forEach(sheet => addDead(dead, sheet))
       dead = dead.filter((entry, i) => dead.indexOf(entry) == i)
       equal(dead.length, 0,
             'these selectors name a class nothing writes: ' + dead.join(', '))
     })

test('parser', 'the scanner reads a constructed class and misses a dead one',
     () => {
       // The widened rule rests on three constructions, and a scanner that
       // accepted every `x-y` would make the rule test pass whatever the sheets
       // said. `hex-col-8` and `man-r-li` are built by a namespace literal
       // (`'hex-col-' + i`, `'man-r-' + span.role`), `code-msg-mark-stopped` by
       // a state suffix on a base written whole, and `rich-h2` by a number on a
       // base a source names.
       equal(written('hex-col-8'), 1, 'hex-col-8 is built by a namespace literal')
       equal(written('man-r-li'), 1, 'man-r-li is built by a namespace literal')
       equal(written('code-msg-mark-stopped'), 1, 'the stopped mark is a base plus a suffix')
       equal(written('rich-h2'), 1, 'rich-h2 is a written base plus a number')
       equal(written('buffers-h'), 0, 'buffers-h is written by nothing')
       equal(written('switch-h'), 0, 'switch-h is written by nothing')
     })

test('parser', 'the parser finds and misses selectors honestly',
     () => {
       // A parser that returned declarations for anything would make the rule
       // test pass whatever the stylesheet said.
       equal(blocks(css, '.no-such-class').length, 0)
       equal(value(css, '.no-such-class', 'color'), undefined)
       equal(value(css, '.bred-float', 'position'), 'absolute',
             'the parser cannot read a rule that is in the sheet')
       equal(foreign('cm-gutters'), 1)
       equal(foreign('bred-zebra'), 0)
     })

Object.entries(tests).forEach(group => globalThis.describe(group[ 0 ],
                                                           () => group[ 1 ].forEach(t => globalThis.it(t.name,
                                                                                                       t.cb))))
