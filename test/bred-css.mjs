import { equal } from 'node:assert/strict'
import Fs from 'node:fs'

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
// see, so `bred-error` and its siblings look unwritten when they are not.

let css, sources, tests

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

let allowed, allowedNames

// The namespaces and names that are not bred's to write. See the note at the
// top of this file.
allowed = [ 'cm-', 'filter-clr-' ]
allowedNames = [ 'bred-error', 'bred-warning', 'bred-hint', 'bred-info' ]

function foreign
(cls) {
  return (allowed.some(prefix => cls.startsWith(prefix)) || allowedNames.includes(cls)) ? 1 : 0
}

// A class is written when a source names it whole, or when a source appends a
// quoted suffix to a written base (`'hex-col-' + i`). The suffix is what keeps
// a constructed class from reading as dead.
function whole
(cls, text) {
  return new RegExp('(^|[^A-Za-z0-9_-])' + cls + '($|[^A-Za-z0-9_-])').test(text)
}

function written
(cls) {
  let cut

  if (sources.some(text => whole(cls, text)))
    return 1
  cut = cls.lastIndexOf('-')
  while (cut > 0) {
    let base, tail

    base = cls.slice(0, cut)
    tail = cls.slice(cut)
    if (sources.some(text => whole(base, text) && text.includes('\'' + tail + '\'')))
      return 1
    cut = cls.lastIndexOf('-', cut - 1)
  }
  return 0
}

function readSources
() {
  let out

  out = []
  Fs.readdirSync(new URL('../js', import.meta.url))
    .filter(f => /\.mjs$/.test(f))
    .forEach(f => out.push(Fs.readFileSync(new URL('../js/' + f, import.meta.url), 'utf8')))
  Fs.readdirSync(new URL('../ext', import.meta.url))
    .filter(d => Fs.statSync(new URL('../ext/' + d, import.meta.url)).isDirectory())
    .forEach(d => {
               Fs.readdirSync(new URL('../ext/' + d, import.meta.url))
                 .filter(f => /\.mjs$/.test(f))
                 .forEach(f => out.push(Fs.readFileSync(new URL('../ext/' + d + '/' + f, import.meta.url), 'utf8')))
             })
  return out
}

tests = {}
css = Fs.readFileSync(new URL('../css/bred.css', import.meta.url), 'utf8')
sources = readSources()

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
