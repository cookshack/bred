import { equal } from 'node:assert/strict'
import Fs from 'node:fs'

// The assist sidebar's retracted rules are one grouped selector list ending in
// `{ display: none }`. `.assist-main-body.retracted` lost its trailing comma in
// 69b679b6 ("assist mode") when `.assist-mode.retracted` was appended, so the
// list's last entry became the DESCENDANT selector
//
//     .assist-main-body.retracted .assist-mode.retracted
//
// which matches a `.assist-mode.retracted` inside a `.assist-main-body.retracted`
// and neither of the two elements the author meant to hide. Both rules are
// therefore unreachable: the entry is not a class-selector list at all, it is
// one selector with a combinator in it.
//
// This reads the stylesheet rather than the DOM for the same reason
// test/options-css.mjs does: what is being pinned is a declaration in the CSS,
// a browser is not part of the suite, and a happy-dom element resolves no rule.
// The assertion is on the parsed selector list, not on a substring, so
// reformatting the file cannot make it pass and a rule that names the class in
// a comment cannot either.

let tests, css

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// Comments are stripped first: a commented-out rule that names one of these
// selectors must not be mistaken for the rule itself.
function strip
(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, '')
}

// Every comma-separated entry of every selector list whose block sets
// `display: none`, with runs of whitespace collapsed so the entries compare the
// way a browser reads them.
function hiddenSelectors
(source) {
  let out, re, m

  out = []
  re = /([^{}]+)\{([^{}]*)\}/g
  while ((m = re.exec(strip(source))))
    if (/(^|;)\s*display\s*:\s*none\s*(;|$)/.test(m[ 2 ]))
      m[ 1 ].split(',').forEach(sel => out.push(sel.replace(/\s+/g, ' ').trim()))
  return out
}

function fail
(msg) {
  throw new Error(msg)
}

tests = {}
css = Fs.readFileSync(new URL('../ext/assist/assist.css', import.meta.url), 'utf8')

test('selectors', 'the retracted rules are separate entries, not one descendant selector',
     () => {
       let hits

       hits = hiddenSelectors(css)
       // Every hide rule in this stylesheet names one element, so a space in an
       // entry is two intended selectors joined by a missing comma: the entry
       // can only match an element nested inside another, and the outer one is
       // never hidden at all.
       hits.forEach(sel => {
                      if (/\s/.test(sel))
                        fail('display:none entry has a descendant selector: [' + sel + ']')
                    })
     })

test('selectors', 'the sidebar body and its mode line are each hidden when retracted',
     () => {
       let hits

       hits = hiddenSelectors(css)
       equal(hits.includes('.assist-main-body.retracted'), true,
             'a retracted sidebar body hides (entries: ' + hits.join(' | ') + ')')
       equal(hits.includes('.assist-mode.retracted'), true,
             'a retracted mode line hides (entries: ' + hits.join(' | ') + ')')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[ 0 ],
                                                           () => group[ 1 ].forEach(t => globalThis.it(t.name,
                                                                                                       t.cb))))
