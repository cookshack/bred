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

// A GFM task list carries the tick in the token, not in the text: `marked`'s
// lexer sets `task` and `checked` on the `list_item`, strips the marker from
// its tokens, and its own renderer emits `<input type="checkbox" disabled>`
// (checked when `checked`). This renderer only walked `token.tokens`, so the
// item drew as its bare words -- `- [x] done` and `- [ ] done` both read
// `done` and a finished task was indistinguishable from an unfinished one.
//
// The pin asks for what the reference emits: a checkbox per task item, ticked
// for `[x]`, and the item's own text beside it. Both are asserted, because
// `rest(token)` alone would still satisfy "a checkbox exists" while dropping
// the words.
test('list', 'a task item draws its checkbox, ticked or not',
     () => {
       let w, boxes, items

       w = renderMd('- [x] done\n- [ ] todo\n')
       items = w.querySelectorAll('li.rich-li')
       boxes = w.querySelectorAll('li.rich-li input[type="checkbox"]')
       equal(items.length, 2, 'one row per item')
       equal(boxes.length, 2, 'every task item carries its checkbox')
       equal(boxes[ 0 ].hasAttribute('checked'), true, 'the [x] item is ticked')
       equal(boxes[ 1 ].hasAttribute('checked'), false, 'the [ ] item is not')
       equal(boxes[ 0 ].disabled, true, 'the box is the reference\'s disabled one')
       equal(textOf(items), 'done|todo', 'the words stay beside the box: ' + textOf(items))
     })

// A task item can hold inline markup, and the checkbox must not eat it: the
// reference puts the box before the item's first paragraph's inline content.
test('list', 'a task item keeps its inline markup beside the box',
     () => {
       let w, item

       w = renderMd('- [ ] **bold** and `code`\n')
       item = w.querySelector('li.rich-li')
       equal(item.querySelectorAll('input[type="checkbox"]').length, 1)
       equal(item.querySelector('.rich-b')?.textContent, 'bold')
       equal(item.querySelector('.rich-codespan')?.textContent, 'code')
     })

// An ordered list keeps the number the source gave it: `3. three` is a list
// starting at three, and the reference writes `<ol start="3">`. Without the
// attribute the sheet's counter starts at one, so a mid-document numbered list
// read as if it began at the top.
test('list', 'an ordered list starts at the number it was written with',
     () => {
       let w, ol

       w = renderMd('3. three\n4. four\n')
       ol = w.querySelector('ol.rich-ol')
       equal(ol.getAttribute('start'), '3')
       equal(textOf(ol.querySelectorAll('li')), 'three|four')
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
