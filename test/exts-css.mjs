import { equal } from 'node:assert/strict'
import Fs from 'node:fs'

// css/exts.css is the stylesheet for the Extensions buffer. `js/ext.mjs`'s
// viewInit writes `bred-exts-ww` > `bred-exts-w`, a `bred-exts-h` heading, and
// a two-column `bred-exts-all` grid of `bred-exts-name` plus a plain `div` for
// the Add/Remove button. Three rules outlived that shape: `.bred-exts-val`
// (the padding of a value column that never got a class, because the button
// carries none), `.bred-exts-bred-exts` (a group heading nothing builds) and
// `.bred-exts-note` (a note the buffer stopped having). They dress no element
// and are read as the live rules for a layout that no longer exists.
//
// The rule pinned here is the one css/exts.css can be held to mechanically: a
// class a selector names is written by a source, or the selector dresses
// nothing. It is the same rule test/code-css.mjs applies to ext/code/code.css
// and test/vc-css.mjs to css/vc.css, kept per sheet because a sheet's classes
// are written by the code that owns it.
//
// The parser tests are as important as the rule test: a parser that found a
// block for any selector, or read a declaration out of a sibling rule, would
// make every assertion above pass whatever the stylesheet said.

let css, sources, tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// Comments are stripped first: a class named only in a comment is not a rule
// that dresses anything.
function strip
(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, '')
}

function selectorList
(text) {
  return text.split(',').map(s => s.replace(/\s+/g, ' ').trim())
}

// The declaration blocks of `selector`, in source order. Empty when no rule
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

// The `bred-exts-` classes a selector names, comments stripped first.
function selectorClasses
(source) {
  let out, re, m

  out = []
  re = /([^{}]+)\{/g
  while ((m = re.exec(strip(source))))
    (m[ 1 ].match(/\.bred-exts-[A-Za-z0-9_-]+/g) || []).forEach(c => out.push(c.slice(1)))
  return out
}

// A class is written when a source names it whole, or when a source appends a
// quoted suffix to a written base (`'bred-exts-' + name`). The suffix is what
// keeps a constructed class from reading as dead.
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
    .filter(d => (d == 'init') ? 0 : Fs.statSync(new URL('../ext/' + d, import.meta.url)).isDirectory())
    .forEach(d => {
               Fs.readdirSync(new URL('../ext/' + d, import.meta.url))
                 .filter(f => /\.mjs$/.test(f))
                 .forEach(f => out.push(Fs.readFileSync(new URL('../ext/' + d + '/' + f, import.meta.url), 'utf8')))
             })
  return out
}

tests = {}
css = Fs.readFileSync(new URL('../css/exts.css', import.meta.url), 'utf8')
sources = readSources()

test('rules', 'every class a selector names is written by a source',
     () => {
       let dead

       dead = selectorClasses(css).filter(cls => written(cls) == 0)
       equal(dead.length, 0,
             'these selectors name a class nothing writes: ' + dead.join(', '))
     })

test('rules', 'the three rules of the old layout are gone',
     () => {
       // Named one by one, so deleting the check above cannot make this pass:
       // each block is the rule the buffer stopped writing an element for.
       equal(blocks(css, '.bred-exts-val').length, 0,
             '.bred-exts-val still dresses a value column the buffer never writes')
       equal(blocks(css, '.bred-exts-bred-exts').length, 0,
             '.bred-exts-bred-exts still dresses a group heading nothing builds')
       equal(blocks(css, '.bred-exts-note').length, 0,
             '.bred-exts-note still dresses a note the buffer stopped having')
     })

test('grid', 'the live layout keeps the dress its dead rules did not carry',
     () => {
       // The grid's second track holds the plain `div` that wraps the
       // Add/Remove button, so deleting `.bred-exts-val` must not take the
       // track sizing with it: the name track is `max-content` and the button
       // track takes the rest.
       equal(value(css, '.bred-exts-all', 'grid-template-columns'),
             'minmax(min-content, max-content) auto',
             'the extensions grid no longer has a name track and a button track')
       equal(value(css, '.bred-exts-name', 'min-height'), '1.8rem',
             'the extension name lost the height that lines it up with its button')
       equal(value(css, '.bred-exts-name', 'display'), 'flex',
             'the extension name lost the alignment that centres it in its row')
     })

test('parser', 'the parser finds and misses selectors honestly',
     () => {
       // A parser that returned declarations for anything would make the rule
       // test pass whatever the stylesheet says.
       equal(blocks(css, '.no-such-class').length, 0)
       equal(value(css, '.no-such-class', 'color'), undefined)
       equal(value(css, '.bred-exts-name', 'min-height'), '1.8rem',
             'the parser cannot read a rule that is in the sheet')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[ 0 ],
                                                           () => group[ 1 ].forEach(t => globalThis.it(t.name,
                                                                                                       t.cb))))
