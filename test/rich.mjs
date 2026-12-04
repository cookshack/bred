import { equal } from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { setupDom } from './dom-help.mjs'
import { create } from '../js/dom.mjs'
import * as Rich from '../ext/rich/rich.mjs'

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name,
                      cb: () => {
                        let dom, prevDoc, prevWin

                        prevDoc = globalThis.document
                        prevWin = globalThis.window
                        dom = setupDom()
                        try {
                          cb()
                        }
                        finally {
                          globalThis.document = prevDoc
                          globalThis.window = prevWin
                          dom?.happyDOM?.cancelAsync()
                        }
                      } })
}

function renderMd
(md) {
  return create('div', Rich._internals.parse(md).map(Rich._internals.render), 'rich-w')
}

function textOf
(els) {
  return [ ...els ].map(el => el.textContent).join('|')
}

tests = {}

test('table', 'renders the sample table',
     () => {
       let w, sample

       sample = readFileSync(new URL('../ext/samples/samples/markdown.md', import.meta.url), 'utf8')
       // the sample's fenced code needs the editor backend, so render from the table on
       w = renderMd(sample.slice(sample.indexOf('## Table')))
       equal(w.querySelectorAll('table').length, 1)
       equal(w.querySelector('table').className, 'rich-table')
       equal(textOf(w.querySelectorAll('thead th')), 'Header 1|Header 2')
       equal(textOf(w.querySelectorAll('tbody tr')), 'Cell 1Cell 2|Cell 3Cell 4')
       equal(textOf(w.querySelectorAll('tbody td')), 'Cell 1|Cell 2|Cell 3|Cell 4')
       equal(w.querySelectorAll('th.rich-th').length, 2)
       equal(w.querySelectorAll('td.rich-td').length, 4)
     })

test('table', 'keeps table cells in their own column',
     () => {
       let w, row

       w = renderMd('| A | B |\n|---|---|\n| 1 | 2 |\n| 3 | 4 |\n')
       row = w.querySelectorAll('tbody tr')[ 1 ]
       equal(row.children.length, 2)
       equal(row.children[ 0 ].textContent, '3')
       equal(row.children[ 1 ].textContent, '4')
     })

test('table', 'applies column alignment',
     () => {
       let w, th

       w = renderMd('| L | C | R |\n|:--|:-:|--:|\n| 1 | 2 | 3 |\n')
       th = w.querySelectorAll('thead th')
       equal(th[ 0 ].style.textAlign, 'left')
       equal(th[ 1 ].style.textAlign, 'center')
       equal(th[ 2 ].style.textAlign, 'right')
     })

test('table', 'renders inline formatting inside cells',
     () => {
       let w

       w = renderMd('| H |\n|---|\n| **b** and `c` |\n')
       equal(w.querySelector('tbody .rich-b').textContent, 'b')
       equal(w.querySelector('tbody .rich-codespan').textContent, 'c')
     })

test('br', 'renders a hard line break',
     () => {
       let w

       w = renderMd('a  \nb\n')
       equal(w.querySelectorAll('br').length, 1)
       equal(w.textContent.includes('b'), true)
     })

test('image', 'renders an image with source and alt text',
     () => {
       let img

       img = renderMd('![alt text](/x.png)\n').querySelector('img')
       equal(img.getAttribute('src'), '/x.png')
       equal(img.getAttribute('alt'), 'alt text')
       equal(img.className, 'rich-img')
     })

// The parser takes six heading depths (`marked`'s `/^(#{1,6})/`), and the
// renderer spells the class from the depth (`'rich-h' + token.depth`), so the
// view can ask for `rich-h5` and `rich-h6`. The sheet's ladder stopped at h4:
// those two matched only `.rich-h`, which sets a colour, and drew at the 16px
// body size -- the same size as a paragraph, so `##### Five` and `###### Six`
// were indistinguishable from text and nothing said so.
//
// This reads the sheet rather than a rendered box because the suite has no
// style engine (test/bred-css.mjs, test/code-css.mjs and test/vc-css.mjs pin
// their sheets the same way). The renderer is the source of the classes, so the
// test takes them from it: a depth the parser can emit is a class the sheet has
// to size.
function cssRule
(sheet, selector) {
  let blocks, re, m

  blocks = []
  re = /([^{}]+)\{([^{}]*)\}/g
  sheet = sheet.replace(/\/\*[\s\S]*?\*\//g, '')
  while ((m = re.exec(sheet)))
    if (m[ 1 ].split(',').map(s => s.replace(/\s+/g, ' ').trim()).includes(selector))
      blocks.push(m[ 2 ])
  // Last declaration wins, the way the browser resolves the cascade.
  return blocks.join(';')
}

function cssValue
(sheet, selector, prop) {
  let decls, i

  decls = cssRule(sheet, selector).split(';')
  i = decls.length - 1
  while (i >= 0) {
    let one, colon

    one = decls[ i ].trim()
    colon = one.indexOf(':')
    if ((colon > 0) && (one.slice(0, colon).trim() == prop))
      return one.slice(colon + 1).trim()
    i -= 1
  }
  return undefined
}

// The classes the renderer gives one heading per depth, in order.
function headingClasses
(md) {
  return [ ...renderMd(md).querySelectorAll('.rich-h') ].map(el => el.className)
}

// The size the sheet gives a heading depth, or undefined when it has no rule.
function headingSize
(sheet, cls) {
  let depth

  depth = cls.slice('rich-h rich-h'.length)
  return cssValue(sheet, '.rich-h' + depth, 'font-size')
}

test('heading', 'every depth the parser accepts has its own size',
     () => {
       let sheet, classes, sizes, md, missing

       sheet = readFileSync(new URL('../ext/rich/rich.css', import.meta.url), 'utf8')
       md = '# one\n## two\n### three\n#### four\n##### five\n###### six\n'
       classes = headingClasses(md)
       equal(classes.length, 6, 'the parser takes six heading depths')
       equal(classes.join(' '),
             'rich-h rich-h1 rich-h rich-h2 rich-h rich-h3 rich-h rich-h4 ' +
             'rich-h rich-h5 rich-h rich-h6',
             'the renderer names the class from the depth: ' + classes.join(' | '))

       sizes = classes.map(cls => headingSize(sheet, cls))
       missing = classes.filter((cls, i) => sizes[i] == undefined)
       equal(missing.length, 0,
             'no rule sizes these depths, so they draw at body size and read as ' +
             'paragraphs: ' + missing.join(', '))
       equal(new Set(sizes).size, 6,
             'the six levels must be six sizes, or two depths read as one: ' +
             sizes.join(', '))
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
