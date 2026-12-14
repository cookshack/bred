import { equal } from 'node:assert/strict'
import Fs from 'node:fs'
import Path from 'node:path'
import Url from 'node:url'

// A window opened with `new window` is a second document --
// `bred-new-window.html` -- running the same renderer as the first: its entry
// point calls `Bred.initNewWindow`, which follows the same start0 -> start1 ->
// start2 path, so `Ext.loadAll` loads every extension there too. Its
// Content-Security-Policy is a separate copy of bred.html's, and a host missing
// from its `connect-src` does not fail loudly: the fetch is blocked, the promise
// rejects, and the caller reports a network error with no hint that the page
// refused it. That is how a Code buffer in a new window lost its server
// (ext/code/comm.mjs hands `OpenCode.make` the `http://127.0.0.1:PORT` that
// js/main-code-server.mjs builds), how every Vc request in one failed
// (js/vc-github.mjs fetches https://api.github.com), and how a Query buffer's
// Ollama request to the local port was refused.
//
// The rule pinned here: an absolute URL the renderer fetches is allowed by the
// `connect-src` of every page that can run it, read with the directive's own
// semantics -- a source with no path covers the host, a source with a path
// covers that prefix, and `:*` covers every port. `'self'` is not a host and is
// skipped: no fetched URL in this table is same-origin.

let pages, fetched, groups

pages = [ 'bred.html', 'bred-new-window.html' ]

// url, the renderer source that fetches it, and the literal that source still
// carries. The literal is checked too, so a fetch that moves or is deleted
// makes this table fail instead of quietly testing a URL nothing asks for.
// A `js/main-*.mjs` source is main-process code, outside the CSP; the two that
// name one are there because the URL it builds is the renderer's to fetch.
fetched = [ { url: 'https://api.deepinfra.com/v1/me?checklist=true',
              source: 'ext/code/code.mjs',
              literal: 'api.deepinfra.com' },
            { url: 'https://openrouter.ai/api/v1/auth/key',
              source: 'ext/code/code.mjs',
              literal: 'openrouter.ai' },
            { url: 'https://openrouter.ai/api/v1/chat/completions',
              source: 'ext/query/query.mjs',
              literal: 'openrouter.ai' },
            { url: 'https://www.googleapis.com/customsearch/v1',
              source: 'ext/query/query.mjs',
              literal: 'www.googleapis.com' },
            { url: 'https://api.github.com/repos/o/r/pulls/1',
              source: 'js/vc-github.mjs',
              literal: 'api.github.com' },
            // The Code server's baseUrl: `url = 'http://127.0.0.1:' + hostPort`
            // in js/main-code-server.mjs, handed to the renderer's client.
            { url: 'http://127.0.0.1:4096/event',
              source: 'js/main-code-server.mjs',
              literal: 'http://127.0.0.1:' } ]

groups = {}

function root
() {
  return Path.resolve(Path.dirname(Url.fileURLToPath(import.meta.url)), '..')
}

function readRel
(rel) {
  return Fs.readFileSync(Path.join(root(), rel), 'utf8')
}

// The connect-src source list of a page's CSP meta tag.
function connectSrc
(page) {
  let content, directives, directive

  content = readRel(page).match(/<meta[^>]*Content-Security-Policy[^>]*>/)
  equal(content ? 1 : 0, 1, page + ' has a CSP meta tag')
  content = content[ 0 ].match(/content="([^"]*)"/)
  equal(content ? 1 : 0, 1, page + ' states its CSP in content="..."')
  directives = content[ 1 ].split(';').map(s => s.trim())
  directive = directives.find(d => d.startsWith('connect-src '))
  equal(directive ? 1 : 0, 1, page + ' has a connect-src')
  return directive.slice('connect-src '.length).trim().split(/\s+/)
}

// A `scheme://host[:port][/path]` source expression, split the way the browser
// reads it. `:*` is a port wildcard and an absent path covers every path under
// the host.
function source
(entry) {
  let m

  m = entry.match(/^(https?):\/\/([^/:]+)(?::(\*|\d+))?(\/.*)?$/)
  if (m == null)
    return 0
  return { scheme: m[ 1 ],
           host: m[ 2 ].toLowerCase(),
           port: m[ 3 ] || '',
           path: m[ 4 ] || '' }
}

function allows
(entries, url) {
  let u

  u = new URL(url)
  return entries.map(source).some(s => s
                                      && (s.scheme == u.protocol.slice(0, -1))
                                      && (s.host == u.hostname)
                                      && ((s.port == '') || (s.port == '*') || (s.port == u.port))
                                      && u.pathname.startsWith(s.path)) ? 1 : 0
}

function test
(name, cb) {
  groups[ name ] = cb
}

// The defect this row was filed for: a new window's page refuses the URLs its
// own renderer fetches.
for (let f of fetched)
  test('a new window allows ' + f.url,
       () => {
         for (let page of pages) {
           equal(readRel(f.source).includes(f.literal) ? 1 : 0, 1,
                 f.source + ' still fetches ' + f.literal)
           equal(allows(connectSrc(page), f.url), 1,
                 page + ' allows ' + f.url + ', fetched by ' + f.source)
         }
       })

// The matcher itself, so the rule above cannot pass by answering 1 always.
test('an unlisted host is refused',
     () => {
       for (let page of pages)
         equal(allows(connectSrc(page), 'https://example.com/x'), 0,
               page + ' refuses a host it does not list')
     })

test('a port is required to match, unless the source wildcards it',
     () => {
       equal(allows([ 'http://127.0.0.1:4096' ], 'http://127.0.0.1:11434/api/generate'), 0,
             'a listed port does not cover another one')
       equal(allows([ 'http://127.0.0.1:*' ], 'http://127.0.0.1:11434/api/generate'), 1,
             ':* covers every port')
       equal(allows([ 'https://api.github.com' ], 'https://api.github.com/repos/o/r'), 1,
             'a host with no path covers every path')
       equal(allows([ 'https://openrouter.ai/api/v1/chat/completions' ], 'https://openrouter.ai/api/v1/auth/key'), 0,
             'a source with a path covers that path only')
       equal(allows([ 'https://openrouter.ai/api/v1/chat/completions' ], 'https://openrouter.ai/api/v1/chat/completions'), 1,
             'a source with a path covers itself')
     })

Object.entries(groups).forEach(oneTest)

function oneTest
([ name, cb ]) {
  globalThis.it(name, cb)
}
