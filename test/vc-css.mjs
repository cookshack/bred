import { equal } from 'node:assert/strict'
import Fs from 'node:fs'

// css/vc.css is the stylesheet for the version-control views. The log view
// used to be a hand-built markdown wrapper (`.vc_log-ww` > `.vc_log-w` >
// `.vc_log-line`), and the view is now an editor whose hash is a CodeMirror
// decorator (`js/vc.mjs`'s `vc_log-hash`). Three rules outlived that change:
// nothing writes `vc_log-ww`, `vc_log-w` or `vc_log-line` any more, so they
// dress no element and are read as the live rules for a view that no longer
// exists.
//
// The rule pinned here is the one css/vc.css can be held to mechanically: a
// class a selector names is written by a source, or the selector dresses
// nothing. It is the same rule test/code-css.mjs applies to ext/code/code.css,
// kept per sheet because a sheet's classes are written by the code that owns
// it.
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
// that dresses anything, and a commented-out block is not a live declaration.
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

// The `vc-` and `vc_` classes a selector names, comments stripped first.
function selectorClasses
(source) {
  let out, re, m

  out = []
  re = /([^{}]+)\{/g
  while ((m = re.exec(strip(source))))
    (m[ 1 ].match(/\.vc[-_][A-Za-z0-9_-]+/g) || []).forEach(c => out.push(c.slice(1)))
  return out
}

// A class is written when a source names it whole, or when a source appends a
// quoted suffix to a written base (`'vc-' + name`). The suffix is what keeps a
// constructed class such as `hex-col-4` from reading as dead.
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
css = Fs.readFileSync(new URL('../css/vc.css', import.meta.url), 'utf8')
sources = readSources()

test('rules', 'every class a selector names is written by a source',
     () => {
       let dead

       dead = selectorClasses(css).filter(cls => written(cls) == 0)
       equal(dead.length, 0,
             'these selectors name a class nothing writes: ' + dead.join(', '))
     })

test('log', 'the live log view keeps the dress its dead wrapper carried',
     () => {
       // The three deleted rules also set the log's body width, its flex
       // direction and its line spacing. The view is an editor now, so those
       // belong to the editor's own rules; what must survive is the hash's
       // colour and the column the background starts at, which are what the
       // log is read by.
       equal(value(css, '.vc_log-hash', 'color'),
             'var(--rule-clr-comment)',
             'the log hash is no longer dressed as a comment')
       equal(value(css, 'span.vc_log-hash[data-run]', 'color'),
             'var(--rule-clr-comment)',
             'the clickable log hash lost its colour')
       equal(value(css, '.vc-bg::before', 'left') == undefined, false,
             'the version-control background no longer starts at the hash column')
     })

test('parser', 'the parser finds and misses selectors honestly',
     () => {
       // A parser that returned declarations for anything would make the rule
       // test pass whatever the stylesheet says.
       equal(blocks(css, '.no-such-class').length, 0)
       equal(value(css, '.no-such-class', 'color'), undefined)
       equal(value(css, '.vc_log-hash', 'color'), 'var(--rule-clr-comment)',
             'the parser cannot read a rule that is in the sheet')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[ 0 ],
                                                           () => group[ 1 ].forEach(t => globalThis.it(t.name,
                                                                                                       t.cb))))
