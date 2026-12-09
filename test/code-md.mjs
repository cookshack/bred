import { equal } from 'node:assert/strict'
import * as CMState from '../lib/@codemirror/state.js'
import * as CMView from '../lib/@codemirror/view.js'
import * as CMMarkdown from '../lib/@codemirror/lang-markdown.js'
import { extMath, hideMarks } from '../ext/code/md.mjs'
import { extTables, padTableText } from '../ext/code/tables.mjs'
import { makeMarkdown } from '../js/wode-lang-md.mjs'
import { setupDom } from './dom-help.mjs'

let domWin, saved, tests, views

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// setupDom swaps in happy-dom; save and restore the globals so other test
// files keep the ones they installed at load time
let globalKeys

globalKeys = 'document window navigator Element HTMLElement HTMLDocument Node NodeFilter Text DocumentFragment Comment Event CustomEvent DOMRect getComputedStyle requestAnimationFrame cancelAnimationFrame ResizeObserver MutationObserver IntersectionObserver getSelection FileReader Blob URL'.split(' ')

function saveGlobals
() {
  saved = {}
  globalKeys.forEach(k => saved[k] = globalThis[k])
}

function restoreGlobal
(k) {
  try {
    globalThis[k] = saved[k]
  }
  catch {
  }
}

function restoreGlobals
() {
  globalKeys.forEach(restoreGlobal)
}

function destroyView
(v) {
  v.destroy()
}

function setup
() {
  saveGlobals()
  views = []
  domWin = setupDom()
}

function teardown
() {
  views.forEach(destroyView)
  domWin?.happyDOM?.cancelAsync()
  restoreGlobals()
}

async function make
(doc) {
  let parent, state, view

  parent = globalThis.document.createElement('div')
  globalThis.document.body.appendChild(parent)
  state = CMState.EditorState.create({ doc,
                                       extensions: [ makeMarkdown(CMMarkdown,
                                                                  { base: CMMarkdown.markdownLanguage }),
                                                     hideMarks,
                                                     extTables,
                                                     extMath ] })
  view = new CMView.EditorView({ state, parent })
  views.push(view)
  // let CM flush its scheduled render
  await new Promise(r => setTimeout(r, 30))
  return view
}

function rendered
(view) {
  return view.contentDOM.textContent
}

tests = {}

test('md marks', 'hides emphasis punctuation but keeps the text',
     async () => {
       let doc, view

       doc = 'a **b** c *d*'
       view = await make(doc)

       equal(rendered(view).includes('b'), true)
       equal(rendered(view).includes('**'), false)
       equal(rendered(view).includes('*'), false)
       equal(view.state.doc.toString(), doc, 'doc text unchanged')
     })

test('md marks', 'hides inline code backticks',
     async () => {
       let view

       view = await make('a `code` b')

       equal(rendered(view).includes('code'), true)
       equal(rendered(view).includes('`'), false)
       equal(view.contentDOM.querySelector('.code-md-inline')?.textContent, 'code')
     })

test('md marks', 'hides heading mark and its space',
     async () => {
       let view

       view = await make('# title')

       equal(rendered(view).includes('title'), true)
       equal(rendered(view).includes('#'), false)
     })

test('md marks', 'hides fenced code marks but keeps the info',
     async () => {
       let view

       view = await make('```js\nfoo\n```\n')

       equal(rendered(view).includes('js'), true)
       equal(rendered(view).includes('foo'), true)
       equal(rendered(view).includes('```'), false)
       equal(view.contentDOM.querySelectorAll('.code-md-code').length > 0, true)
       equal(view.contentDOM.querySelector('.code-md-code-start')?.textContent, 'js')
     })

test('md marks', 'keeps list, quote and link marks',
     async () => {
       let view

       view = await make('- [a](http://x)\n\n> q\n')

       equal(rendered(view).includes('- '), true)
       equal(rendered(view).includes('[a](http://x)'), true)
       equal(rendered(view).includes('> q'), true)
     })

test('md marks', 'hides strikethrough punctuation',
     async () => {
       let view

       view = await make('a ~~b~~ c')

       equal(rendered(view).includes('b'), true)
       equal(rendered(view).includes('~~'), false)
     })

test('md marks', 'marks links with their url',
     async () => {
       let el, view

       view = await make('[a](http://x)')
       el = view.contentDOM.querySelector('.code-md-link')

       equal(el?.dataset.path, 'http://x')
       equal(el?.dataset.url, 'http://x')
       equal(el?.dataset.run, 'open link')
       equal(el?.dataset.runaux, 'open externally')
       equal(rendered(view).includes('[a](http://x)'), true)
     })

test('md marks', 'marks autolinks with their url',
     async () => {
       let el, view

       view = await make('<http://x>')
       el = view.contentDOM.querySelector('.code-md-link')

       equal(el?.dataset.path, 'http://x')
       equal(el?.dataset.run, 'open link')
     })

test('md marks', 'marks bare http links',
     async () => {
       let el, view

       view = await make('see https://example.com/a?b=1 now')
       el = view.contentDOM.querySelector('.code-md-link')

       equal(el?.dataset.path, 'https://example.com/a?b=1')
       equal(el?.dataset.url, 'https://example.com/a?b=1')
       equal(el?.dataset.run, 'open link')
       equal(el?.textContent, 'https://example.com/a?b=1')
     })

test('md marks', 'marks bare http links with a port',
     async () => {
       let el, view

       view = await make('see http://127.0.0.1:8091/x?y=1 now')
       el = view.contentDOM.querySelector('.code-md-link')

       equal(el?.dataset.path, 'http://127.0.0.1:8091/x?y=1')
       equal(el?.dataset.url, 'http://127.0.0.1:8091/x?y=1')
       equal(el?.textContent, 'http://127.0.0.1:8091/x?y=1')
     })

test('md marks', 'leaves www and bare emails unmarked',
     async () => {
       let view

       view = await make('www.example.com and a@b.com')
       equal(view.contentDOM.querySelector('.code-md-link'), null)
     })

test('md marks', 'blocks middle click paste',
     async () => {
       let event, view

       view = await make('a')
       event = new domWin.MouseEvent('mousedown', { button: 1,
                                                    bubbles: 1,
                                                    cancelable: 1 })
       view.contentDOM.dispatchEvent(event)
       equal(event.defaultPrevented, true)
     })

test('md tables', 'renders a table as DOM',
     async () => {
       let doc, view, table

       doc = '| a | b |\n| --- | --- |\n| 1 | 2 |\n'
       view = await make(doc)
       table = view.contentDOM.querySelector('.code-md-table table')

       equal(table?.tagName, 'TABLE')
       equal([ ...view.contentDOM.querySelectorAll('.code-md-table th') ].map(el => el.textContent).join(','),
             'a,b')
       equal([ ...view.contentDOM.querySelectorAll('.code-md-table td') ].map(el => el.textContent).join(','),
             '1,2')
       equal(rendered(view).includes('---'), false)
       equal(view.state.doc.toString(), doc, 'doc text unchanged')
     })

test('md tables', 'renders a table with a mismatched delimiter row',
     async () => {
       let doc, view

       doc = '| a | b |\n| --- | --- | - |\n| 1 | 2 |\n'
       view = await make(padTableText(doc))

       equal(view.contentDOM.querySelector('.code-md-table table')?.tagName, 'TABLE')
       equal([ ...view.contentDOM.querySelectorAll('.code-md-table th') ].map(el => el.textContent).join(','),
             'a,b')
     })

test('md tables', 'aligns columns from the delimiter row',
     async () => {
       let view, th

       view = await make('| a | b | c |\n| :-- | :-: | --: |\n| 1 | 2 | 3 |\n')
       th = view.contentDOM.querySelectorAll('.code-md-table th')

       equal(th[0].style.textAlign, 'left')
       equal(th[1].style.textAlign, 'center')
       equal(th[2].style.textAlign, 'right')
     })

test('md tables', 'renders inline marks inside cells',
     async () => {
       let view

       view = await make('| `code` | [x](http://y) |\n| --- | --- |\n| **b** | 2 |\n')

       equal(view.contentDOM.querySelector('.code-md-table code')?.textContent, 'code')
       equal(view.contentDOM.querySelector('.code-md-table strong')?.textContent, 'b')
       equal(view.contentDOM.querySelector('.code-md-table .code-md-link')?.dataset.path, 'http://y')
     })

test('md tables', 'keeps an empty first header cell in its own column',
     async () => {
       let view, th

       // lezer writes no TableCell for an empty cell, so this header used to draw
       // two columns over a three-column body, with 'Name' over the id column
       view = await make(padTableText('| | Name | Age |\n| --- | --- | --- |\n| 1 | Alice | 30 |\n'))
       th = [ ...view.contentDOM.querySelectorAll('.code-md-table thead th') ]

       equal(th.length, 3)
       equal(th.map(el => el.textContent).join('|'), '|Name|Age')
       equal([ ...view.contentDOM.querySelectorAll('.code-md-table tbody td') ].map(el => el.textContent).join('|'),
             '1|Alice|30')
     })

test('md tables', 'keeps an empty middle and an empty last header cell',
     async () => {
       let view

       view = await make(padTableText('| Id | | Age |\n| --- | --- | --- |\n| 1 | Alice | 30 |\n'))
       equal([ ...view.contentDOM.querySelectorAll('.code-md-table thead th') ].map(el => el.textContent).join('|'),
             'Id||Age')

       view = await make(padTableText('| Id | Name | |\n| --- | --- | --- |\n| 1 | Alice | 30 |\n'))
       equal([ ...view.contentDOM.querySelectorAll('.code-md-table thead th') ].map(el => el.textContent).join('|'),
             'Id|Name|')
     })

test('md tables', 'keeps an empty body cell in its own column',
     async () => {
       let view

       view = await make(padTableText('| Id | Name | Age |\n| --- | --- | --- |\n| | Alice | 30 |\n'))
       equal([ ...view.contentDOM.querySelectorAll('.code-md-table tbody td') ].map(el => el.textContent).join('|'),
             '|Alice|30')

       view = await make(padTableText('| Id | Name | Age |\n| --- | --- | --- |\n| 1 | | 30 |\n'))
       equal([ ...view.contentDOM.querySelectorAll('.code-md-table tbody td') ].map(el => el.textContent).join('|'),
             '1||30')
     })

test('md tables', 'gives an empty cell the alignment of its own column',
     async () => {
       let view, th, td

       // with the cell dropped, every column took the previous column's alignment
       view = await make(padTableText('| | Name | Age |\n| :-: | --: | :-: |\n| 1 | Alice | 30 |\n'))
       th = [ ...view.contentDOM.querySelectorAll('.code-md-table thead th') ]
       td = [ ...view.contentDOM.querySelectorAll('.code-md-table tbody td') ]

       equal(th.map(el => el.style.textAlign).join('|'), 'center|right|center')
       equal(td.map(el => el.style.textAlign).join('|'), 'center|right|center')
     })

test('md tables', 'adds break opportunities inside code cells',
     async () => {
       let view

       view = await make('| `a/b_c-d` |\n| --- |\n| 1 |\n')

       equal(view.contentDOM.querySelectorAll('.code-md-table code wbr').length, 3)
       equal(view.contentDOM.querySelector('.code-md-table code')?.textContent, 'a/b_c-d')
     })

test('md tables', 'leaves tables inside fenced code as text',
     async () => {
       let view

       view = await make('```\n| a | b |\n| --- | --- |\n```\n')

       equal(view.contentDOM.querySelector('.code-md-table'), null)
       equal(rendered(view).includes('| a | b |'), true)
     })

test('md tables', 'padding a table keeps the alignment its delimiter row declares',
     async () => {
       let doc, delim

       doc = '| aaa | bbb | ccc |\n| :-- | :-: | --: |\n| 1 | 2 | 3 |\n'
       delim = padTableText(doc).split('\n')[1]

       equal(delim, '| :--- | :---: | ---: |', 'the pad keeps each declared alignment')
     })

test('md tables', 'an aligned table the transcript pads is still aligned when drawn',
     async () => {
       let doc, view, th

       // ui.mjs renders padTableText(text), not the raw text: the pad runs
       // before lezer sees the delimiter row, so a lost ':' is a lost column.
       doc = '| aaa | bbb | ccc |\n| :-- | :-: | --: |\n| 1 | 2 | 3 |\n'
       view = await make(padTableText(doc))
       th = view.contentDOM.querySelectorAll('.code-md-table th')

       equal(th[0].style.textAlign, 'left')
       equal(th[1].style.textAlign, 'center')
       equal(th[2].style.textAlign, 'right')
     })

test('md tables', 'updates when rows stream in',
     async () => {
       let view

       view = await make('| a | b |\n| --- | --- |\n| 1 | 2 |\n')
       view.dispatch({ changes: { from: view.state.doc.length, insert: '| 3 | 4 |' } })
       await new Promise(r => setTimeout(r, 30))

       equal(view.contentDOM.querySelectorAll('.code-md-table tbody td').length, 4)
     })

// A row's cells, counted the way the table parser counts them: a pipe is only a
// break when it is not escaped. This is the boundary the pad must not move.
function cellsOf
(line) {
  let cells, cur, i

  cells = []
  cur = ''
  i = 0
  while (i < line.length) {
    let c

    c = line[i]
    if ((c == '\\') && (line[i + 1] == '|')) {
      cur += '|'
      i += 2
    }
    else if (c == '|') {
      cells.push(cur.trim())
      cur = ''
      i++
    }
    else {
      cur += c
      i++
    }
  }
  cells.push(cur.trim())
  return cells.filter(cell => cell.length > 0)
}

test('md tables', 'padding keeps a cell with an escaped pipe in one column',
     async () => {
       let body, doc, padded, view

       // A cell may hold a literal pipe as \|, which the parser reads as one
       // cell. The pad joins cells with a bare ' | ', so if it drops the
       // backslash the row gains a column the header does not have and the
       // transcript draws one table as a two-column header over a three-column
       // body.
       doc = '| Command | Note |\n| --- | --- |\n| a \\| b | x |\n'
       padded = padTableText(doc)
       body = padded.split('\n')[2]

       equal(cellsOf(doc.split('\n')[2]).join('|'), 'a | b|x', 'the source row has two cells')
       equal(cellsOf(body).join('|'), 'a | b|x', 'the padded row still has two cells')
       equal(body.includes('\\|'), true, 'the escape is still in the padded text')

       view = await make(padded)
       equal(view.contentDOM.querySelectorAll('.code-md-table td').length, 2,
             'the body row has the header\u2019s two columns')
       equal(view.contentDOM.querySelector('.code-md-table td')?.textContent, 'a | b',
             'the cell draws its pipe, not a column break')
     })

test('md enter', 'Enter leaves the doc to bred, not to CM markup',
     async () => {
       let doc, view

       // a plain line after a quote is part of the quote as far as CommonMark
       // is concerned, so CM's markdown keymap would append another '>' line
       doc = '> this is quoted\nthis is a new line'
       view = await make(doc)
       view.focus()
       view.dispatch({ selection: { anchor: view.state.doc.length } })
       view.contentDOM.dispatchEvent(new domWin.KeyboardEvent('keydown',
                                                              { key: 'Enter',
                                                                bubbles: 1,
                                                                cancelable: 1 }))

       equal(view.state.doc.toString(), doc, 'no quote marker is added')
     })

test('md enter', 'Backspace leaves the doc to bred, not to CM markup',
     async () => {
       let doc, view

       doc = '> this is quoted'
       view = await make(doc)
       view.focus()
       view.dispatch({ selection: { anchor: 2 } })
       view.contentDOM.dispatchEvent(new domWin.KeyboardEvent('keydown',
                                                              { key: 'Backspace',
                                                                bubbles: 1,
                                                                cancelable: 1 }))

       equal(view.state.doc.toString(), doc, 'no quote markup is deleted')
     })

test('md math', 'renders inline TeX and hides its delimiters',
     async () => {
       let doc, view

       doc = 'sum is \\(\\frac{1}{2}\\) here'
       view = await make(doc)

       equal(view.contentDOM.querySelector('.code-md-math math') == undefined, false, 'a math element')
       equal(rendered(view).includes('\\('), false, 'no opening delimiter')
       equal(rendered(view).includes('\\)'), false, 'no closing delimiter')
       equal(view.state.doc.toString(), doc, 'doc text unchanged')
     })

test('md math', 'cuts the span out of the source, not the tokens',
     async () => {
       let view, ann

       // markdown eats the backslash of `\{`, so the TeX has to come from the
       // raw text or KaTeX is handed a different formula
       view = await make('a \\(\\left\\{ x \\right\\}\\) b')
       ann = view.contentDOM.querySelector('annotation')

       equal(ann?.textContent.trim(), '\\left\\{ x \\right\\}')
     })

test('md math', 'gives a display span a block of its own',
     async () => {
       let doc, view

       doc = 'before\n\n\\[\n\\frac{1}{3}\n\\]\n\nafter'
       view = await make(doc)

       equal(view.contentDOM.querySelector('.code-md-math-block math[display="block"]') == undefined, false)
       equal(rendered(view).includes('\\]'), false)
       equal(view.state.doc.toString(), doc, 'doc text unchanged')
     })

test('md math', 'takes $$ $$ as display maths',
     async () => {
       let view

       view = await make('x\n\n$$a+b$$\n\ny')

       equal(view.contentDOM.querySelector('.code-md-math-block math[display="block"]') == undefined, false)
       equal(rendered(view).includes('$$'), false)
     })

test('md math', 'leaves code alone',
     async () => {
       let view

       view = await make('```\n\\(x\\)\n```')
       equal(view.contentDOM.querySelector('.code-md-math') == null, true, 'no maths in a fence')

       view = await make('a `\\(x\\)` b')
       equal(view.contentDOM.querySelector('.code-md-math') == null, true, 'no maths in inline code')
     })

test('md math', 'shows an unterminated opener as the text it is',
     async () => {
       let doc, view

       doc = 'a \\(x b'
       view = await make(doc)

       equal(view.contentDOM.querySelector('.code-md-math') == null, true)
       equal(rendered(view).includes('\\(x'), true)
     })

test('md math', 'leaves single dollar amounts alone',
     async () => {
       let view

       view = await make('it costs $5 and $10')
       equal(view.contentDOM.querySelector('.code-md-math') == null, true)
     })

test('md math', 'renders TeX in a table cell',
     async () => {
       let doc, view

       doc = '| n | T |\n| --- | --- |\n| 2 | \\(\\left\\{ x \\right\\}\\) |\n'
       view = await make(padTableText(doc))

       equal(view.contentDOM.querySelector('.code-md-table .code-md-math math') == undefined, false)
       equal(view.contentDOM.querySelector('.code-md-table annotation')?.textContent.trim(),
             '\\left\\{ x \\right\\}')
     })

test('md math', 'renders a math fence as display maths',
     async () => {
       let doc, view

       doc = 'before\n\n```math\n\\nabla \\cdot \\mathbf{E} = \\frac{\\rho}{\\varepsilon_0}\n```\n\nafter'
       view = await make(doc)

       equal(view.contentDOM.querySelector('.code-md-math-block math[display="block"]') == undefined, false)
       equal(rendered(view).includes('```'), false, 'no fence markers')
       equal(view.state.doc.toString(), doc, 'doc text unchanged')
     })

test('md math', 'renders a latex fence too',
     async () => {
       let view

       view = await make('```latex\n\\int_0^1 x \\, dx\n```')

       equal(view.contentDOM.querySelector('.code-md-math-block math') == undefined, false)
       equal(view.contentDOM.querySelector('.code-md-code') == undefined, true, 'not drawn as code')
     })

test('md math', 'leaves other fences as code',
     async () => {
       let view

       view = await make('```js\nconst a = 1\n```')

       equal(view.contentDOM.querySelector('.code-md-math') == undefined, true)
       equal(rendered(view).includes('const a = 1'), true)
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => {
                                                             globalThis.beforeEach(setup)
                                                             globalThis.afterEach(teardown)
                                                             group[1].forEach(t => globalThis.it(t.name, t.cb))
                                                           }))
