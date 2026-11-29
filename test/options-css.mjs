import { equal } from 'node:assert/strict'
import Fs from 'node:fs'

// The options list is a three-column grid (name, value, type) built by
// js/opt-ui.mjs, and js/about.mjs builds the same three classes in the help
// buffer with the last two wrapped in a flex row. Two of the three classes had
// no rule at all and the grid's third track was `auto`, so the type column took
// all the leftover width and the value column was squeezed instead: measured in
// Chromium against the real css/bred.css + css/options.css over all 59 declared
// options, the list was 700 wide with the type track 183 and "string" only 34 of
// it. Below 500 the row was wider than its pane (scrollWidth 543 against
// clientWidth 406) and a long name wrapped the row from 16px to 32px, because a
// `min-content` floor on the name cannot give and nothing clipped it. The help
// buffer overflowed at the same width for the same reason.
//
// These tests read the stylesheets rather than the DOM because what is being
// pinned is the declaration that makes the layout work: a browser is not part of
// the suite, and happy-dom resolves no grid tracks. The assertions are on parsed
// values, not on substrings, so reformatting the file cannot make one pass and a
// rule that names a property but not the value cannot either.

let css, bred, tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// Comments are stripped first: the rules this file pins carry comments of their
// own, and a scanner that leaves one in the selector sees `.options-all` as part
// of a comment and finds no rule at all.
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

// The track that takes what the others leave: a bare `auto`, a bare `1fr`, or a
// `minmax(0, …)` whose maximum is `1fr`/`auto`/`max-content`.
function flexible
(track) {
  return (track == 'auto') || (track == '1fr') || /^minmax\(\s*0\s*,\s*(1fr|auto|max-content)\s*\)$/.test(track || '')
}

// A content-sized track: it fits its widest cell and gives nothing away.
function content
(track) {
  return /^(min-content|max-content|minmax\(\s*min-content\s*,|minmax\(\s*max-content\s*,)/.test(track || '')
}

tests = {}
css = Fs.readFileSync(new URL('../css/options.css', import.meta.url), 'utf8')
bred = Fs.readFileSync(new URL('../css/bred.css', import.meta.url), 'utf8')

test('columns', 'the value takes the leftover width, not the type label',
     () => {
       let t

       t = tracks(css, '.options-all')
       equal(t.length, 3, 'the list is three columns: ' + t.join(' '))
       // At base the third track was `auto`, so it absorbed the whole leftover:
       // 183px of type column holding a 34px word, and the values clipped into
       // the 219px that was left.
       equal(flexible(t[ 1 ]), true,
             'the value column must take the width the labels do not need: ' + t[ 1 ])
       equal(flexible(t[ 2 ]), false,
             'the type column must fit its label, not eat the row: ' + t[ 2 ])
       equal(content(t[ 2 ]), true,
             'the type column sizes to its content: ' + t[ 2 ])
     })

test('columns', 'the name can shrink below its content',
     () => {
       let t

       t = tracks(css, '.options-all')
       // The longest declared option is
       // `core.highlight.occurrences.wordAroundCursor`, 285px; a 320px window
       // cannot hold it beside a value, so the name track has to give.
       equal(zeroMin(t[ 0 ]), true,
             'the name column must be able to shrink: ' + t[ 0 ])
     })

test('cells', 'every column class has a rule that keeps it on one line',
     () => {
       // The three the hunt filed. None had a rule, so each cell wrapped its text
       // and grew the row instead of clipping the overflow.
       [ '.options-name', '.options-val', '.options-type' ].forEach(selector => {
                                                                      equal(block(css, selector) == undefined, false,
                                                                            selector + ' has no rule at all')
                                                                      equal(value(css, selector, 'white-space'), 'nowrap',
                                                                            selector + ' must not wrap onto a second line')
                                                                      equal(value(css, selector, 'overflow'), 'hidden',
                                                                            selector + ' must clip what does not fit')
                                                                      equal(value(css, selector, 'text-overflow'), 'ellipsis',
                                                                            selector + ' must show that it was cut')
                                                                    })
     })

test('help', 'the help buffer\'s option row can shrink inside its grid',
     () => {
       // js/about.mjs puts the value and the type in one `.bred-help-option`
       // flex row, as the second cell of `.bred-help-buf`'s grid. The cells now
       // refuse to wrap, so without a zero minimum on that row the pair
       // overflows the buffer: measured at a 420px viewport, scrollWidth 526
       // against clientWidth 406.
       equal(block(bred, '.bred-help-option') == undefined, false,
             '.bred-help-option has no rule at all')
       equal(value(bred, '.bred-help-option', 'min-width'), '0',
             'the option row must be allowed to shrink below its content')
     })

test('parser', 'the parser finds and misses selectors honestly',
     () => {
       // A parser that returned declarations for anything would make every test
       // above pass regardless of the stylesheet.
       equal(block(css, '.no-such-class'), undefined)
       equal(value(css, '.no-such-class', 'color'), undefined)
       equal(value(css, '.options-w', 'color'), undefined,
             'a rule without the property has no value for it')
       equal(zeroMin('minmax(min-content, max-content)'), false)
       equal(zeroMin('auto'), false)
       equal(zeroMin('minmax(0, max-content)'), true)
       equal(zeroMin(undefined), false)
       equal(flexible('auto'), true)
       equal(flexible('1fr'), true)
       equal(flexible('minmax(0, 1fr)'), true)
       equal(flexible('min-content'), false)
       equal(flexible('minmax(min-content, max-content)'), false)
       equal(flexible(undefined), false)
       equal(content('min-content'), true)
       equal(content('max-content'), true)
       equal(content('minmax(min-content, max-content)'), true)
       equal(content('auto'), false)
       equal(content('minmax(0, 1fr)'), false)
     })

Object.entries(tests).forEach(group => globalThis.describe(group[ 0 ],
                                                           () => group[ 1 ].forEach(t => globalThis.it(t.name,
                                                                                                       t.cb))))
