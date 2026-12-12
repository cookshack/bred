import { equal } from 'node:assert/strict'

import * as Search from '../ext/code/search.mjs'

// A web search's output is a record stream: a Title/URL/Published/Author header,
// "Highlights:", then a markdown body per hit. Drawn as it arrives it is a wall
// of labels, and the markdown inside it shows through. The parser turns each hit
// into a bold title, a clickable URL, its provenance and a demoted body; the pins
// below drive that, and the fallback pins keep a differently formatted provider
// (or an error) drawing the text it actually sent.

let tests

tests = {}

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

function sample
() {
  return [ 'Title: GVM 22.04 release notes',
           'URL: https://greenbone.github.io/docs/latest/22.04/',
           'Published: 2025-01-02T00:00:00.000Z',
           'Author: N/A',
           'Highlights:',
           '## GVM 22.04 release notes',
           '',
           'The release notes for the 22.04 branch.',
           '',
           '| Package | Version |',
           '| --- | --- |',
           '| gvmd | 22.4 |',
           '',
           'Title: gvmd unit tests',
           'URL: https://github.com/greenbone/gvmd',
           'Published: N/A',
           'Author: Greenbone',
           'Highlights:',
           '### Unit tests',
           '',
           'Run them with `make test`.',
           '',
           '```sh',
           '# not a heading: this is a shell comment',
           'make test',
           '```' ].join('\n')
}

function rendered
() {
  let md

  md = Search.searchMarkdown(sample()).split('\n')
  return md
}

test('search', 'a hit is a title, a URL and its provenance',
     () => {
       let md

       md = rendered()
       equal(md[ 0 ], '**GVM 22.04 release notes**', 'the title is bold, at body size')
       equal(md[ 1 ], 'https://greenbone.github.io/docs/latest/22.04/', 'the URL stands alone so GFM links it')
       equal(md[ 2 ], '*2025-01-02*', 'the timestamp is cut to the date, and N/A is dropped')
       equal(md.includes('*Greenbone*'), true, 'a hit with only an author keeps that')
       equal(md.includes('Published:'), false, 'the record labels do not survive')
       equal(md.includes('Highlights:'), false, 'and neither does the highlights label')
     })

test('search', 'a heading that repeats the title is dropped, the rest are demoted',
     () => {
       let md

       md = rendered()
       equal(md.includes('## GVM 22.04 release notes'), false, 'the snippet heading only repeated the title')
       equal(md.includes('###### Unit tests'), true, 'a "### ..." of its own is demoted to a small heading')
     })

test('search', 'fenced code is not a heading',
     () => {
       let md

       md = rendered()
       equal(md.includes('# not a heading: this is a shell comment'), true,
             'the shell comment keeps its hash')
     })

test('search', 'a table in the body survives for the table widget',
     () => {
       let md

       md = rendered()
       equal(md.includes('| gvmd | 22.4 |'), true)
     })

test('search', 'a snippet that says Title: is not a new record',
     () => {
       let md, text

       text = [ 'Title: A long enough title for the body',
                'URL: https://a.example/',
                'Published: N/A',
                'Author: Bee',
                'Highlights:',
                '## A long enough title for the body',
                '',
                'Title: quoted from the page',
                'a paragraph, not a header' ].join('\n')
       md = Search.searchMarkdown(text)
       equal(md.includes('Title: quoted from the page'), true,
             'the prose line stays in the hit body')
       equal(md.includes('**Title: quoted from the page**'), false,
             'and is not promoted to a title')
     })

test('search', 'a provider that does not send records keeps its text',
     () => {
       let text

       text = '- [one](https://example.com) — a result\n- [two](https://example.com/two)'
       equal(Search.searchMarkdown(text), 0, 'nothing is parsed')
       equal(Search.webMarkdown('websearch', text), text, 'and the text is drawn as it came')
       equal(Search.searchMarkdown('an error message'), 0)
     })

test('search', 'a fetched page is already markdown',
     () => {
       let text

       text = '# A page\n\nsee [the docs](https://example.com)'
       equal(Search.webMarkdown('webfetch', text), text)
       equal(Search.isWebTool('webfetch'), true)
       equal(Search.isWebTool('websearch'), true)
       equal(Search.isWebTool('shell'), false)
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
