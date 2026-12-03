import { equal } from 'node:assert/strict'
import Fs from 'node:fs'

// The buffers list is a six-column grid (shell/code marker, id, mode icon,
// mode, name, path) whose rows live in js/Buf.mjs's viewInit. Three of those
// classes had no rule at all, so the grid's tracks were sized by their
// contents: every track had a min-content
// floor, which means no column could shrink, the list overflowed its pane, and
// a long name wrapped over several rows inside a fixed-height row.
//
// These tests read the stylesheet rather than the DOM because what is being
// pinned is the declaration that makes the layout work: a browser is not part
// of the suite, and happy-dom resolves no grid tracks. The assertions are on
// parsed values, not on substrings, so reformatting the file cannot make one
// pass and a rule that names the property but not the value cannot either.

let css, tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// Comments are stripped first: the rule this file pins carries a comment of its
// own, and a scanner that leaves it in the selector sees `.buffers-w` as part of
// a comment and finds no rule at all.
function strip
(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, '')
}

function selectorList
(text) {
  return text.split(',').map(s => s.replace(/\s+/g, ' ').trim())
}

// The declaration block of `selector`, with every rule for that selector
// merged in source order, so a later rule overrides an earlier one exactly as
// the browser would. Returns undefined when no rule names it.
function block
(source, selector) {
  let found, re, m

  found = undefined
  re = /([^{}]+)\{([^{}]*)\}/g
  while ((m = re.exec(strip(source))))
    if (selectorList(m[ 1 ]).includes(selector))
      found = (found ? found + ';' : '') + m[ 2 ]
  return found
}

// The value of `prop` in a declaration block, last declaration winning.
function value
(source, selector, prop) {
  let decls, i

  decls = block(source, selector)
  if (decls == undefined)
    return undefined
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

// The tracks of a grid template, split on the top level so the commas inside
// minmax() do not cut a track in half.
function tracks
(source, selector) {
  let text, out, depth, cur, i

  text = value(source, selector, 'grid-template-columns')
  if (text == undefined)
    return undefined
  out = []
  depth = 0
  cur = ''
  i = 0
  while (i < text.length) {
    let ch

    ch = text[ i ]
    if (ch == '(')
      depth += 1
    if (ch == ')')
      depth -= 1
    if ((ch == ' ') && (depth == 0)) {
      if (cur.length > 0)
        out.push(cur)
      cur = ''
    }
    else
      cur += ch
    i += 1
  }
  if (cur.length > 0)
    out.push(cur)
  return out
}

// A track may shrink when its minimum is 0; `minmax(min-content, …)` and a
// bare `min-content` cannot.
function zeroMin
(track) {
  return /^minmax\(\s*0\s*,/.test(track || '')
}

// A bare `auto` is the flexible track: it takes whatever width the others
// leave, so a short path still fills the row instead of leaving a gap.
function flexible
(track) {
  return (track == 'auto') || zeroMin(track)
}

tests = {}
css = Fs.readFileSync(new URL('../css/buffers.css', import.meta.url), 'utf8')

test('columns', 'the id and mode tracks keep their own width',
     () => {
       let t

       t = tracks(css, '.buffers-w')
       equal(t.length, 6, 'the list is six columns: ' + t.join(' '))
       equal(zeroMin(t[ 0 ]), false, 'the marker column keeps its width: ' + t[ 0 ])
       equal(zeroMin(t[ 1 ]), false, 'the id column keeps its width: ' + t[ 1 ])
       equal(zeroMin(t[ 3 ]), false, 'the mode column keeps its width: ' + t[ 3 ])
     })

test('columns', 'the two icon tracks are a fixed slot',
     () => {
       let t

       t = tracks(css, '.buffers-w')
       equal(t[ 2 ], 'minmax(1.4em, max-content)',
             'the mode icon column is a fixed slot: ' + t[ 2 ])
       equal(value(css, '.buffers-icon', 'width'), '1.4em',
             'the shell/code marker holds the same slot')
       equal(value(css, '.buffers-mode-icon', 'width'), '1.4em',
             'the mode icon holds the same slot')
     })

test('columns', 'the name track can shrink and the path takes what is left',
     () => {
       let t

       t = tracks(css, '.buffers-w')
       // Measured in Chromium at 420px: with a min-content floor on the name,
       // the row was 477 wide in a 404 pane with the path clipped by overflow.
       equal(zeroMin(t[ 4 ]), true,
             'the name column must be able to shrink below its content: ' + t[ 4 ])
       equal(flexible(t[ 5 ]), true,
             'the path column takes the leftover width: ' + t[ 5 ])
     })

test('columns', 'a long name and path truncate instead of wrapping',
     () => {
       // Measured in Chromium against this stylesheet at 420px: a name with
       // spaces wrapped the whole row to 133px over seven lines before this,
       // and an unbreakable one was clipped by the pane with no ellipsis.
       [ '.buffers-mode', '.buffers-name', '.buffers-path' ].forEach(selector => {
                                                                       equal(value(css, selector, 'white-space'), 'nowrap',
                                                                             selector + ' must not wrap onto a second line')
                                                                       equal(value(css, selector, 'overflow'), 'hidden',
                                                                             selector + ' must clip what does not fit')
                                                                       equal(value(css, selector, 'text-overflow'), 'ellipsis',
                                                                             selector + ' must show that it was cut')
                                                                     })
     })

test('columns', 'every column class has a rule',
     () => {
       let cols

       // The three the hunt filed, plus the two icons. `buffers-id` is a hook
       // (Css.has in Buf.mjs's open()) and needs no rule; the rest are columns.
       cols = [ '.buffers-mode', '.buffers-name', '.buffers-path',
                '.buffers-icon', '.buffers-mode-icon' ]
       cols.forEach(selector => {
                      equal(block(css, selector) == undefined, false,
                            selector + ' has no rule at all')
                    })
     })

test('columns', 'the parser finds and misses selectors honestly',
     () => {
       // A parser that returned declarations for anything would make every
       // test above pass regardless of the stylesheet.
       equal(block(css, '.no-such-class'), undefined)
       equal(value(css, '.no-such-class', 'color'), undefined)
       equal(value(css, '.buffers-ww', 'color'), undefined,
             'a rule without the property has no value for it')
       equal(zeroMin('minmax(min-content, max-content)'), false)
       equal(zeroMin('auto'), false)
       equal(zeroMin('minmax(0, max-content)'), true)
       equal(zeroMin(undefined), false)
       equal(flexible('auto'), true)
       equal(flexible('minmax(min-content, max-content)'), false)
       equal(flexible('minmax(0, max-content)'), true)
       equal(flexible(undefined), false)
     })

Object.entries(tests).forEach(group => globalThis.describe(group[ 0 ],
                                                           () => group[ 1 ].forEach(t => globalThis.it(t.name,
                                                                                                       t.cb))))
