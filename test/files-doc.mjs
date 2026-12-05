import { equal } from 'node:assert/strict'
import Fs from 'node:fs'
import Os from 'node:os'
import Path from 'node:path'

// `Files.md` is the tree's own map: one `### js/x.mjs` section per module, and a
// bullet per function it lists. It is what a reader (and an agent) reaches for to
// answer "where does this live", so a bullet naming a function the tree does not
// have is worse than no bullet at all: it sends the reader to a call that cannot
// be made.
//
// Twelve were dead when this was written, in three shapes:
//
//   - a function a later commit deleted, and the doc did not follow:
//     `makeScratch` (51bb7c70), `patchModeKey` (9cf42a95, listed in three
//     sections), `Pane.clearBuf` (10915d8c), `applyHunkTooPrecise` (5126103c);
//   - a name that was never a declaration in any module, only something a
//     sibling does under another name: `Mess.echo` (js/mess.mjs has `echoMore`),
//     `common-util`'s `defined` (it is `isDefined`), `Buf.print` and
//     `Ed.makePos`, which no commit ever declared;
//   - a pair named as if it existed: `stringIsKnown`/`registerIsKnown` in
//     js/man-roff.mjs, which answers those questions from its
//     `predefinedStrings` and `predefinedRegisters` tables and exports neither.
//
// The rule is one sentence: **every function a `### <module>` bullet names is a
// declaration somewhere in js/ or ext/.** It is deliberately not "declared in
// the module the section names": the section attribution is looser than the
// page looks (js/main.mjs's section documents `initPackages`, which lives in
// js/bred.mjs, and those bullets are true about the tree), and a rule that
// failed them would report a hundred rows that are not defects. What cannot be
// true is a name the tree has never declared, and that is this scan.
//
// A name counts as declared when some module says `function name`, `class name`
// or `const|let|var name =` -- the spellings the tree uses for a callable. A
// bullet may list several functions on one line (`a(x) / b(y)`), so every
// backticked identifier followed by `(` is read.

let root, tests

tests = {}

root = Path.resolve(Path.dirname(new URL(import.meta.url).pathname), '..')

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

function read
(file) {
  return Fs.readFileSync(Path.join(root, file), 'utf8')
}

// `ext/init` is the user's own startup extension and its module is normally a
// symlink into a private checkout, absent here -- reading it threw ENOENT out of
// the drift check. It is not a module this page documents, so it is skipped by
// name, the same as the `bin/check-*.mjs` walks do.
function walk
(dir, out) {
  let names

  if (Fs.existsSync(dir) == 0)
    return out
  names = Fs.readdirSync(dir)
  names.forEach(name => {
                  let path

                  path = Path.join(dir, name)
                  if (Fs.statSync(path).isDirectory()) {
                    if ([ 'lib', 'node_modules', 'init' ].includes(name) || name.startsWith('.'))
                      return
                    walk(path, out)
                    return
                  }
                  if ([ '.mjs', '.js' ].some(e => name.endsWith(e)))
                    out.push(path)
                })
  return out
}

// The functions a `### <module>` section's bullets name, as `{ module, name }`,
// in page order. A section runs from its heading to the next heading of any
// level, which is what bounds a module's list.
export
function bullets
(text) {
  let out, current

  out = []
  current = ''
  text.split('\n').forEach(line => {
                             let m

                             m = /^###\s+(js\/[A-Za-z0-9_./-]+)\s*$/.exec(line)
                             if (m) {
                               current = m[ 1 ]
                               return
                             }
                             if (/^#{1,6}\s/.test(line)) {
                               current = ''
                               return
                             }
                             if ((current.length == 0) || (/^-\s+`/.test(line) == 0))
                               return
                             for (let n of line.matchAll(/`([A-Za-z_$][\w$]*)\(/g))
                               out.push({ module: current, name: n[ 1 ] })
                           })
  return out
}

// Whether `source` declares `name` as a callable. The word boundary keeps
// `printed` from answering for `print`.
export
function declares
(source, name) {
  return new RegExp('\\b(?:function|class|const|let|var)\\s+' + name.replace(/\$/g, '\\$') + '\\b')
    .test(source) ? 1 : 0
}

// The documented names the tree declares nowhere, one line each.
export
function drift
(spec) {
  let out, sources

  sources = spec.sources || walk(Path.join(spec.root, 'js'), []).concat(walk(Path.join(spec.root, 'ext'), []))
    .map(f => Fs.readFileSync(f, 'utf8')).join('\n')
  out = []
  bullets(spec.doc).forEach(b => {
                              if (declares(sources, b.name) == 0)
                                out.push(b.module + ': ' + b.name + ' is documented and declared nowhere')
                            })
  return out
}

function surface
() {
  return { root, doc: read('Files.md') }
}

test('scan', 'reads every js section and its bullets',
     () => {
       let got

       got = bullets(read('Files.md'))
       equal(got.length > 400, true, 'the page has its bullets: ' + got.length)
       equal(got.some(b => (b.module == 'js/cmd.mjs') && (b.name == 'canon')), true, 'a known bullet is read')
       equal(bullets('### js/x.mjs\n\n**Functions:**\n- `a(x)` / `b(y)` - pair\n')
         .map(b => b.name).join(','),
             'a,b',
             'a bullet that lists a pair names both')
       equal(bullets('### js/x.mjs\n\n- `a(x)`\n\n## Next\n\n- `b(y)`\n')
         .map(b => b.name).join(','),
             'a',
             'a later heading ends the section')
       equal(bullets('## File naming\n\n- `js/main-*.mjs` — not a function\n').length, 0,
             'a bullet before the first module section is not read')
     })

test('scan', 'a declaration is one of the spellings the tree uses',
     () => {
       equal(declares('export\nfunction a\n() {}', 'a'), 1, 'function')
       equal(declares('class B {}', 'B'), 1, 'class')
       equal(declares('let c = 1', 'c'), 1, 'let')
       equal(declares('function printed() {}', 'print'), 0, 'a longer name is not the short one')
       equal(declares('function printMode() {}', 'print'), 0, 'a prefixed name is not it either')
       equal(declares('// print() in a comment\nfunction other() {}', 'print'), 0,
             'a mention is not a declaration')
     })

test('page', 'every function Files.md lists is declared somewhere in the tree',
     () => {
       let names

       names = drift(surface())
       equal(names.length, 0,
             'Files.md lists functions the tree has never declared: ' + names.join('; '))
     })

// The planted copies below are the drift this row was written for, so the rule
// is shown able to fail rather than only ever passing.
test('page', 'a bullet for a function the tree does not declare is named',
     () => {
       let dir, got, doc

       dir = Fs.mkdtempSync(Path.join(Os.tmpdir(), 'files-doc-'))
       Fs.mkdirSync(Path.join(dir, 'js'), { recursive: true })
       Fs.writeFileSync(Path.join(dir, 'js', 'x.mjs'), 'export\nfunction live\n() {}\n')
       doc = '### js/x.mjs\n\n**Functions:**\n- `live()` - here\n- `gone()` - not here\n'
       got = drift({ root: dir, doc })
       Fs.rmSync(dir, { recursive: true, force: true })
       equal(got.length, 1, got.join('; '))
       equal(got[ 0 ].includes('gone'), true, got[ 0 ])
       equal(got[ 0 ].includes('declared nowhere'), true, got[ 0 ])
     })

test('page', 'a name a sibling module declares is not a defect',
     () => {
       let dir, got, doc

       dir = Fs.mkdtempSync(Path.join(Os.tmpdir(), 'files-doc-'))
       Fs.mkdirSync(Path.join(dir, 'js'), { recursive: true })
       Fs.writeFileSync(Path.join(dir, 'js', 'a.mjs'), 'export\nfunction real\n() {}\n')
       doc = '### js/b.mjs\n\n**Functions:**\n- `real()` - it lives in a.mjs\n'
       got = drift({ root: dir, doc })
       Fs.rmSync(dir, { recursive: true, force: true })
       equal(got.length, 0, got.join('; '))
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
