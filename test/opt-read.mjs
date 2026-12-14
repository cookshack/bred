import { equal } from 'node:assert/strict'
import Fs from 'node:fs'
import Path from 'node:path'

// Every option a getter reads must be an option something declares.
//
// The failure is silent, which is why it needs a test at all. `Opt.get` on a
// name nothing declared returns `undefined`, and every read site guards it the
// way a declared str or bool would be guarded -- `if (key.length == 0)`,
// `if (Opt.get('x.enabled'))` -- so the guard is the thing that breaks. The case
// this was written for: `query.key` was read by ext/code/code.mjs and
// ext/query/query.mjs and declared nowhere, so getOpenrouterKey() returned
// undefined and updateCredits threw a TypeError on `key.length` instead of
// meaning "no key configured", and the query chat sent
// `Authorization: Bearer undefined`.
//
// The test reads the tree's own source rather than importing it: the surface is
// every file, and importing 64 extensions to ask what they declare would need
// the app. Reading the literals is the same comparison the code makes at run
// time, because both spellings it accepts are literal strings.
//
// It lives in test/ and owns no bin/ helper on purpose: the merge gate's red
// check copies only the lane's test/ files onto base, so a test that imported a
// new bin/ helper would fail at base on the missing import rather than on the
// defect, and could not gate. That is lh2's shape.

let root, tests

tests = {}

root = Path.resolve(Path.dirname(new URL(import.meta.url).pathname), '..')

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// A literal name is quoted and is not the start of a concatenation: the
// trailing group keeps a dynamic `'query.model.' + type` out, because that
// builds one of several declared names at run time and reading its prefix as a
// name would file it forever.
function literalRe
(pre) {
  return new RegExp(pre + '\\(\\s*\'([\\w.]+)\'(?!\\s*\\+)', 'g')
}

let declaresRe, readsRe, consultsRe, reconfRe

// Opt.declare in an extension, and js/opt.mjs's own local `declare` alias. A
// check that knew only the qualified spelling would report every core opt dead.
declaresRe = [ literalRe('Opt\\.declare'), literalRe('(?:^|[^\\w.$])declare') ]
// Every Opt entry point that looks a name up, not just get: onSet never fires,
// type answers undefined, and set writes a value nothing declared.
readsRe = [ 'get', 'set', 'type', 'toggle', 'onSet', 'onSet1', 'onSetBuf', 'onSetBuf1' ]
  .map(fn => literalRe('Opt\\.' + fn))
// Buf.opt is a lookup too: js/buf.mjs tries the buf's opts, then its mode's,
// then Opt.get, so a dead buffer option is the same defect one layer in.
//
// The receiver can be optional-chained: `buf?.opt(...)` is the same lookup, and
// the dot-only spelling skipped it. The tree read `query.model.search` that way
// while nothing declared it, and this check still reported zero.
readsRe.push(literalRe('[\\w$]+\\??\\.opt'))
// The other direction needs the *other* half of that list. `Opt.set` and the
// buf `opts.set` only write a value; the opt is acted on by whoever consults it.
// A name that is declared and written and never consulted is a switch wired to
// nothing -- the command that flips it reports success and changes no
// behaviour -- and no reader of the command can tell. `samples.enabled` was
// exactly that. `toggle` reads before it writes, so it belongs here.
consultsRe = [ 'get', 'type', 'toggle', 'onSet', 'onSet1', 'onSetBuf', 'onSetBuf1' ]
  .map(fn => literalRe('Opt\\.' + fn))
consultsRe.push(literalRe('[\\w$]+\\.opt'))
consultsRe.push(literalRe('[\\w$]+\\.opts\\.get'))
// A register spec's `reconfOpts` is a list of names rather than a call, so none
// of the readers above see it. `Wode.register` (js/wode.mjs) makes an `Opt.onSet`
// and an `Opt.onSetBuf` for each name, so a name outside the declared set is a
// listener no opt can fire and the opt it meant never reconfigures -- silently.
// A `set` on an undeclared name does not save it: that is a write with no type
// and no default, which is why declaring is the question and setting is not.
reconfRe = /reconfOpts:\s*\[([^\]]*)\]/g

function walk
(dir, out) {
  if (Fs.existsSync(dir) == 0)
    return
  Fs.readdirSync(dir).forEach(name => visit(dir, out, name))
}

function visit
(dir, out, name) {
  let path

  path = Path.join(dir, name)
  if (Fs.statSync(path).isDirectory()) {
    // lib/ is vendored and node_modules is provisioned, so neither is this
    // repository's surface; anything hidden is not code either.
    // `ext/init` is the user's own startup extension: its module is normally a
    // symlink into a private checkout, absent here.
    if ((name == 'lib') || (name == 'node_modules') || (name == 'init') || name.startsWith('.'))
      return
    walk(path, out)
    return
  }
  if (name.endsWith('.mjs'))
    out.push(path)
}

// The surface a reader would type: js/ and ext/, relative to the repository.
function files
() {
  let out

  out = []
  walk(Path.join(root, 'js'), out)
  walk(Path.join(root, 'ext'), out)
  return out.map(f => Path.relative(root, f))
}

function addName
(map, name, file) {
  if (name.length == 0)
    return
  if (map.has(name) == 0)
    map.set(name, [])
  if (map.get(name).includes(file) == 0)
    map.get(name).push(file)
}

function collect
(map, text, res, file) {
  res.forEach(re => {
                let m

                re.lastIndex = 0
                while ((m = re.exec(text)))
                  addName(map, m[ 1 ], file)
              })
}

// The names inside every `reconfOpts: [ ... ]` list in `text`.
function collectReconf
(map, text, file) {
  for (let m of text.matchAll(reconfRe))
    for (let one of m[ 1 ].matchAll(/'([\w.]+)'/g))
      addName(map, one[ 1 ], file)
}

function scan
() {
  let res

  res = { declared: new Map(), read: new Map(), consult: new Map() }
  files().forEach(file => {
                    let text

                    text = Fs.readFileSync(Path.join(root, file), 'utf8')
                    collect(res.declared, text, declaresRe, file)
                    collect(res.read, text, readsRe, file)
                    collect(res.consult, text, consultsRe, file)
                  })
  return res
}

// A name is dead when the code looks it up and nothing declares it.
function undeclared
() {
  let res

  res = scan()
  return [ ...res.read.keys() ].filter(n => res.declared.has(n) == 0).sort()
}

// The reverse defect: declared, and nothing ever consults the value. `set` is
// not a consult, so this is the half the check above cannot see.
function unconsumed
() {
  let res

  res = scan()
  return [ ...res.declared.keys() ].filter(n => res.consult.has(n) == 0).sort()
}

// The names a register spec listens to, with the files that list them.
function reconfNames
() {
  let map

  map = new Map()
  files().forEach(file => collectReconf(map, Fs.readFileSync(Path.join(root, file), 'utf8'), file))
  return map
}

// A reconfOpts name is dead when nothing declares it: the listener exists and
// the opt it names does not, so the one it meant is never reconfigured.
function deadReconf
() {
  let res

  res = scan()
  return [ ...reconfNames().keys() ].filter(n => res.declared.has(n) == 0).sort()
}

// The scan has to see the files the test is about, or "clean" means nothing.
function scanSeesTheTree
() {
  let res

  res = scan()
  equal(files().includes('js/opt.mjs'), true, 'the core declares are read')
  equal(files().includes('ext/query/query.mjs'), true, 'the query reads are read')
  equal(res.declared.has('core.welcome.enabled'), true,
        'the local declare alias in js/opt.mjs declares a core opt')
  equal(res.declared.has('query.model.chat'), true, 'an extension declare is read')
  equal(res.read.has('query.model.chat'), true, 'an extension read is found')
  equal(res.consult.has('query.model.chat'), true, 'an extension consult is found')
  equal(res.consult.has('core.fontSize'), true, 'a core consult is found')
}

test('options', 'the scan reads js/ and ext/, and knows both declare spellings',
     scanSeesTheTree)

// The half of the gate that names the real defect.
function realTreeIsClean
() {
  let names

  names = undeclared()
  equal(names.length, 0,
        'every opt a getter reads is declared; these are not: ' + names.join(', '))
}

test('options', 'every opt the tree reads is declared somewhere', realTreeIsClean)

// The other direction, and the reason this half exists: a declared opt nothing
// consults is a switch wired to nothing. `set` is not a consult, so a command
// that only flips the value looks like it worked and changes no behaviour.
function realTreeConsumes
() {
  let names

  names = unconsumed()
  equal(names.length, 0,
        'every declared opt is consulted somewhere; these are declared and written ' +
        'but nothing reads them: ' + names.join(', '))
}

test('options', 'every declared opt is consulted, not merely written', realTreeConsumes)

// The scan has to see the reconfOpts lists the test is about, including the one
// spec in js/ (`js/wode-theme.mjs`), or "clean" means nothing.
function scanSeesReconf
() {
  let named

  named = reconfNames()
  equal(named.has('core.theme.mode'), true, 'the spec in js/wode-theme.mjs is read')
  equal(named.get('core.theme.mode').includes('js/wode-theme.mjs'), true, 'and it names the file')
  equal(named.has('blankLines.includeActiveLine'), true, 'a spec under ext/ is read too')
}

test('options', 'the reconfOpts scan reads js/ and ext/', scanSeesReconf)

// The gate for the listener list: a name there that nothing declares is a typo,
// and it is the one spelling of this defect no other surface in this file sees.
function realReconfTreeIsDeclared
() {
  let names

  names = deadReconf()
  equal(names.length, 0,
        'every opt a reconfOpts list names is declared; these are not: ' + names.join(', '))
}

test('options', 'every opt a reconfOpts list names is declared somewhere',
     realReconfTreeIsDeclared)

// A planted write-only opt is caught and named, so this half is shown to be able
// to fail rather than only ever passing. `Opt.set` writes; it does not consult.
function plantedWriteOnlyIsCaught
() {
  let res, names

  res = { declared: new Map(), consult: new Map() }
  collect(res.declared, "Opt.declare('samples.enabled', 'bool', 1)\n", declaresRe,
          'ext/samples/samples.mjs')
  collect(res.consult, "Ed.enable(u, 'samples.enabled')\n" +
                       "Cmd.add('enable samples', u => Ed.enable(u, 'samples.enabled'))\n",
          consultsRe, 'ext/samples/samples.mjs')
  names = [ ...res.declared.keys() ].filter(n => res.consult.has(n) == 0).sort()
  equal(names.length, 1, 'a declared opt nothing consults is caught')
  equal(names[ 0 ], 'samples.enabled', 'the defect this half was written for')
}

test('options', 'a planted declared-only opt is caught', plantedWriteOnlyIsCaught)

// `Opt.set` is a write, not a consult: an opt that is declared and set and never
// read is exactly the silent case. A buf `opts.set` is a write for the same
// reason.
function writeIsNotAConsult
() {
  let res

  res = { declared: new Map(), consult: new Map() }
  collect(res.declared, "Opt.declare('core.written.only', 'bool', 1)\n", declaresRe,
          'js/opt.mjs')
  collect(res.consult, "Opt.set('core.written.only', 0)\n" +
                       "buf.opts.set('core.written.only', 0)\n",
          consultsRe, 'js/bred.mjs')
  equal(res.consult.size, 0, 'set writes, so nothing is consulted')
}

test('options', 'set writes a value and is not a consult', writeIsNotAConsult)

// A planted break is caught and named, so the check is shown to be able to fail
// rather than only ever passing. A buf opt goes through the same lookup.
function plantedBreakIsCaught
() {
  let res, names

  res = { declared: new Map(), read: new Map() }
  collect(res.declared, "Opt.declare('query.model.chat', 'str', '')\n",
          declaresRe, 'ext/query/query.mjs')
  collect(res.read, "buf.opt('core.missing.enabled')\n" +
                    "fetch(url, { headers: { Authorization: 'Bearer ' + Opt.get('query.key') } })\n",
          readsRe, 'ext/query/query.mjs')
  names = [ ...res.read.keys() ].filter(n => res.declared.has(n) == 0).sort()
  equal(names.length, 2, 'both reads are undeclared')
  equal(names[ 0 ], 'core.missing.enabled', 'a buf opt is a read')
  equal(names[ 1 ], 'query.key', 'the defect this test was written for')
}

test('options', 'a planted undeclared read is caught, including a buf opt',
     plantedBreakIsCaught)

// The receiver can be optional-chained, and the dot-only pattern skipped every
// such read: `buf?.opt('query.model.search')` was live in the tree while nothing
// declared it and the check still reported zero. A planted optional-chained buf
// opt has to be caught the same way its dotted twin is.
function plantedOptionalChainIsCaught
() {
  let res, names

  res = { declared: new Map(), read: new Map() }
  collect(res.declared, "Opt.declare('query.model.chat', 'str', '')\n",
          declaresRe, 'ext/query/query.mjs')
  collect(res.read, "model = buf?.opt('query.model.search') || buf?.opt('query.model.chat')\n",
          readsRe, 'ext/query/query.mjs')
  names = [ ...res.read.keys() ].filter(n => res.declared.has(n) == 0).sort()
  equal(names.length, 1, 'the optional-chained read is a read')
  equal(names[ 0 ], 'query.model.search', 'the defect this test was written for')
}

test('options', 'a planted optional-chained buf opt is caught',
     plantedOptionalChainIsCaught)

// A name in a `reconfOpts` list is a listener, not a lookup: `Wode.register`
// (js/wode.mjs) turns each one into an `Opt.onSet` and an `Opt.onSetBuf`, so a
// name nothing declares is a listener no opt can fire -- a typo in the list, and
// the opt it meant never reconfigures. `readsRe` does not see these, because the
// list is an object key rather than a call.
function plantedReconfTypoIsCaught
() {
  let named, res, names

  res = { declared: new Map() }
  named = new Map()
  collect(res.declared, "Opt.declare('samples.enabled', 'bool', 1)\n", declaresRe, 'ext/samples/samples.mjs')
  collectReconf(named, "Ed.register({ backend: 'cm',\n             reconfOpts: [ 'samples.enabled', 'samples.enable' ] })\n", 'ext/samples/samples.mjs')
  names = [ ...named.keys() ].filter(n => res.declared.has(n) == 0).sort()
  equal(names.length, 1, 'the typo is caught, and only the typo')
  equal(names[ 0 ], 'samples.enable', 'a name one letter short of the declared one')
}

test('options', 'a planted undeclared reconfOpts name is caught', plantedReconfTypoIsCaught)

// A name built by concatenation is not a literal name, and must not be read as
// one: `'query.model.' + type` is several declared names, not a name.
function dynamicNameIsNotRead
() {
  let res

  res = { declared: new Map(), read: new Map() }
  collect(res.read, "Opt.set('query.model.' + type, choice)\n", readsRe, 'ext/query/query.mjs')
  equal(res.read.size, 0, 'a built name is not a literal')
}

test('options', 'a name built by concatenation is not read as a literal',
     dynamicNameIsNotRead)

Object.entries(tests).forEach(oneGroup)

function oneGroup
(group) {
  let body

  body = () => group[ 1 ].forEach(oneTest)
  globalThis.describe(group[ 0 ], body)
}

function oneTest
(t) {
  globalThis.it(t.name, t.cb)
}
