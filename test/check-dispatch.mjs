import { equal } from 'node:assert/strict'

import { canon, check } from '../bin/check-dispatch.mjs'
import * as Dispatch from '../bin/check-dispatch.mjs'
import Fs from 'node:fs'
import Os from 'node:os'
import Path from 'node:path'
import Url from 'node:url'

// The check's own gate, in the shape bin/check-layering.mjs's is: a planted
// break is caught and named, and the real tree is clean. A check that only
// ever prints nothing is not evidence of anything.

let tests

tests = {}

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// A scratch tree with the two files the check reads.
function scratch
(files) {
  let dir

  dir = Fs.mkdtempSync(Path.join(Os.tmpdir(), 'bred-dispatch-'))
  Object.keys(files).forEach(name => writeOne(dir, name, files[ name ]))
  return dir
}

function writeOne
(dir, name, text) {
  let p

  p = Path.join(dir, name)
  Fs.mkdirSync(Path.dirname(p), { recursive: true })
  Fs.writeFileSync(p, text)
}

function checkNames
(files) {
  let dir, errors

  dir = scratch(files)
  try {
    errors = check(dir)
  }
  finally {
    Fs.rmSync(dir, { recursive: true, force: true })
  }
  return errors
}

// The normalisation is the whole reason a naive grep reported 12 dead values
// where there are none: `Save` and `save` are the same command.
function canonMatchesCmd
() {
  equal(canon('save'), 'Save')
  equal(canon('  save  '), 'Save')
  equal(canon('code subagent'), 'Code Subagent')
  equal(canon(''), '')
  equal(canon(undefined), '')
}

test('dispatch', 'canon matches the way Cmd.add and Cmd.get compare', canonMatchesCmd)

// The failure this check exists for: a data-run value that no command
// registers is a dead click, and it is silent at runtime.
function deadDataRun
() {
  let errors

  errors = checkNames({ 'js/a.mjs': "Cmd.add('save', () => 0)\n" +
                                    "let x = { 'data-run': 'save' }\n" +
                                    "let y = { 'data-run': 'savee' }\n" })
  equal(errors.length, 1, 'one dead value')
  equal(errors[ 0 ].includes('"Savee"'), true, 'names the value')
  equal(errors[ 0 ].includes('js/a.mjs'), true, 'names the file')
}

test('dispatch', 'a data-run value with no command is reported with its file', deadDataRun)

// A renamed command called through Cmd.run is a dead key instead of a dead
// click, and Cmd.run only warns.
function deadRun
() {
  let errors

  errors = checkNames({ 'js/a.mjs': "Cmd.add('zoom in', () => 0)\n" +
                                    "Cmd.run('zoom in')\n" +
                                    "Cmd.run('zoom inn')\n" })
  equal(errors.length, 1, 'one missing name')
  equal(errors[ 0 ].includes('"Zoom Inn"'), true)
}

test('dispatch', 'a Cmd.run name with no command is reported', deadRun)

// Mode commands are registered as `<mode> mode` off a dynamic key, so a check
// that only read literals would report every one of them as dead.
function modeCommandsCount
() {
  let errors

  errors = checkNames({ 'js/a.mjs': "Mode.add('buffers', {})\n" +
                                    "let x = { 'data-run': 'buffers mode' }\n" })
  equal(errors.length, 0, 'a mode command is registered')
}

test('dispatch', 'a mode command is not reported as dead', modeCommandsCount)

// A break must be caught in either spelling of the attribute.
function auxDataRun
() {
  let errors

  errors = checkNames({ 'js/a.mjs': "Cmd.add('open link', () => 0)\n" +
                                    "let x = { 'data-run': 'open link', 'data-runaux': 'open lnk' }\n" })
  equal(errors.length, 1)
  equal(errors[ 0 ].includes('"Open Lnk"'), true)
}

test('dispatch', 'the alternate-click attribute is checked too', auxDataRun)

// `data-after` is the fourth way the code dispatches a command: `weRun` reads
// `targets[i].dataset.after` and `Em.originalHandle` runs it with `Cmd.run`
// immediately after the `data-run` command. It names a command exactly as
// `data-run` does, so a renamed one is the same silent dead click -- but the
// scan read only `data-run(?:aux)?`, so it was not checked. The tree uses it:
// `MenuCommon.item` writes `'data-after': 'close menu'` and js/man.mjs writes
// `'data-after': 'man suggestion'`.
function deadDataAfter
() {
  let errors

  errors = checkNames({ 'js/a.mjs': "Cmd.add('save', () => 0)\n" +
                                    "Cmd.add('close menu', () => 0)\n" +
                                    "let x = { 'data-run': 'save', 'data-after': 'close menu' }\n" +
                                    "let y = { 'data-run': 'save', 'data-after': 'close menuu' }\n" })
  equal(errors.length, 1, 'only the misspelling')
  equal(errors[ 0 ].includes('"Close Menuu"'), true, 'names the value')
  equal(errors[ 0 ].includes('js/a.mjs'), true, 'names the file')
}

test('dispatch', 'a data-after value with no command is reported', deadDataAfter)

// `data-afteraux` is not a dispatch spelling at all: ch307 deleted the read of
// it from js/Em.mjs, which runs `data-after` after `data-run` and `data-runaux`
// on the aux click, so a value written there runs nothing. Scanning it was worse
// than useless -- a dead name there read as checked.
function noDataAfterAux
() {
  let errors

  errors = checkNames({ 'js/a.mjs': "Cmd.add('save', () => 0)\n" +
                                    "let x = { 'data-run': 'save', 'data-afteraux': 'savee' }\n" })
  equal(errors.length, 0, 'not a dispatch attribute')
}

test('dispatch', 'data-afteraux is not read as a dispatch attribute', noDataAfterAux)

// The attribute list is not a choice: it is exactly the `data-*` values
// js/Em.mjs runs as commands. This pin is what ch307 needed -- the read went and
// both checks went on validating the spelling for weeks.
function attrsAreEms
() {
  let root, em, read

  root = Path.resolve(Path.dirname(Url.fileURLToPath(import.meta.url)), '..')
  em = Fs.readFileSync(Path.join(root, 'js/Em.mjs'), 'utf8')
  read = emReads(em)
  equal(read.join(','), Dispatch.dataAttrs.slice().sort().join(','),
        'the attributes the check scans must be the ones Em runs')
}

test('dispatch', 'the scanned attributes are the ones Em runs', attrsAreEms)

// The attributes js/Em.mjs reads as command names: a `dataset.x` read, in the
// kebab spelling the DOM uses (`data-runaux`), and a `[data-x]` selector. Em
// reads no other data-* attribute today, so the two sets must be equal; if it
// ever reads one that is not dispatch, the pin says so and the list above is
// where to say why.
function emReads
(text) {
  let out, re, m

  out = []
  re = /dataset\.([A-Za-z0-9]+)/g
  while ((m = re.exec(text))) {
    let name

    name = 'data-' + m[ 1 ].replace(/[A-Z]/g, c => '-' + c.toLowerCase())
    if (out.includes(name) == 0)
      out.push(name)
  }
  re = /\[(data-[a-z-]+)\]/g
  while ((m = re.exec(text)))
    if (out.includes(m[ 1 ]) == 0)
      out.push(m[ 1 ])
  return out.sort()
}

// A menu spec entry dispatches a command derived from its own label when it does
// not name one, so the label `Save As...` asks for the command `save as...`,
// while `js/ed.mjs` registers `save as`. The literal scan above cannot see it:
// the value is built from a spec array, not written as a `data-run` property.
// This is the live defect th9 filed.
function deadMenuLabel
() {
  let errors

  errors = checkNames({ 'js/a.mjs': "Cmd.add('save', () => 0)\n" +
                                    "Cmd.add('save as', () => 0)\n" +
                                    "let m = { spec: [ { name: 'File',\n" +
                                    "                    items: [ 'Save',\n" +
                                    "                             'Save As...',\n" +
                                    '                             { line: 1 } ] } ] }\\n' })
  equal(errors.length, 1, 'one dead label')
  equal(errors[ 0 ].includes('"Save As..."'), true, 'names the value')
  equal(errors[ 0 ].includes('js/a.mjs'), true, 'names the file')
}

test('dispatch', 'a menu label with no command is reported with its file', deadMenuLabel)

// An entry that names its command is compared by that name, not its label, and
// a `{ line: 1 }` separator dispatches nothing at all.
function menuCmdEntry
() {
  let errors

  errors = checkNames({ 'js/a.mjs': "Cmd.add('close buffer', () => 0)\n" +
                                    "let m = { spec: [ { name: 'Buffer',\n" +
                                    "                    items: [ { name: 'Close', cmd: 'close buffer' },\n" +
                                    "                             { name: 'Bury', cmd: 'bury buffer' },\n" +
                                    '                             { line: 1 } ] } ] }\\n' })
  equal(errors.length, 1, 'the label is not the command')
  equal(errors[ 0 ].includes('"Bury Buffer"'), true, 'names the command it asks for')
}

test('dispatch', 'a menu entry resolves by its cmd, not its label', menuCmdEntry)

// The tree's own Help menu holds a commented-out entry. A commented-out entry
// dispatches nothing, and reading one as live would file a row against code
// that is not there.
function commentedMenuEntry
() {
  let errors

  errors = checkNames({ 'js/a.mjs': "Cmd.add('welcome', () => 0)\n" +
                                    "let m = { spec: [ { name: 'Help',\n" +
                                    "                    items: [ 'Welcome',\n" +
                                    "                             //'Language Samples',\n" +
                                    '                             { line: 1 } ] } ] }\\n' })
  equal(errors.length, 0, 'a commented-out entry is not a live one')
}

test('dispatch', 'a commented-out menu entry is not checked', commentedMenuEntry)

// `Menu.add` takes the same entry the spec holds, so an extension's contribution
// is checked by the same rule.
function menuAddEntry
() {
  let errors

  errors = checkNames({ 'js/a.mjs': 'let m = 0\n' +
                                    'Menu.add(\'Help\', { name: \'Language Samples\', cmd: \'samples\' })\n' })
  equal(errors.length, 1)
  equal(errors[ 0 ].includes('"Samples"'), true)
}

test('dispatch', 'a Menu.add entry is checked by the same rule', menuAddEntry)

// `Em.on(key, 'command')` is the third way the code dispatches a command, and
// the one that fails worst: `Cmd.run` at least warns, `data-run` is a dead
// click, but a key bound to a renamed command is reported only once, at the
// moment the key is pressed. The rule is the same narrow one the other two use
// -- the name must be registered *somewhere*, which is what catches a rename --
// and it deliberately does not try to decide which mode a bare string resolves
// for: the binding's mode argument is an expression as often as a literal.
function deadEmBinding
() {
  let errors

  errors = checkNames({ 'js/a.mjs': "Cmd.add('save', () => 0)\n" +
                                    "Em.on('C-x C-s', 'save')\n" +
                                    "Em.on('C-x C-t', 'savee')\n" })
  equal(errors.length, 1, 'one dead binding')
  equal(errors[ 0 ].includes('"Savee"'), true, 'names the command')
  equal(errors[ 0 ].includes('js/a.mjs'), true, 'names the file')
}

test('dispatch', 'an Em.on command with no command is reported with its file', deadEmBinding)

// Named after the binding, so the reader knows the key that will do nothing.
function deadEmBindingNamesKey
() {
  let errors

  errors = checkNames({ 'js/a.mjs': "Em.on('C-x C-t', 'savee')\n" })
  equal(errors[ 0 ].includes('C-x C-t'), true, 'names the key')
}

test('dispatch', 'a dead Em.on binding names the key that is dead', deadEmBindingNamesKey)

// A binding to a mode's toggle command is not dead: `Mode.add` registers
// `<mode> mode` without a literal `Cmd.add` call site, and a check that ignored
// that would report every one of them.
function emModeBinding
() {
  let errors

  errors = checkNames({ 'js/a.mjs': "Mode.add('buffers', {})\n" +
                                    "Em.on('C-x b', 'buffers mode')\n" +
                                    "Em.on('C-x h', 'buffers modee')\n" })
  equal(errors.length, 1, 'only the misspelling')
  equal(errors[ 0 ].includes('"Buffers Modee"'), true)
}

test('dispatch', 'an Em.on binding to a mode command is not dead', emModeBinding)

// The key spelling, which the scan above could not see: a binding is looked up by
// `KeyboardEvent.key`, so a name the browser never sends binds nothing. 'Backtab'
// is the one in js/man.mjs: Chromium sends 'Tab' with shiftKey for shift-tab, so
// the binding and the comparison beside it were both dead while the shift case
// already worked through the Tab binding reading shiftKey.
function deadKeyName
() {
  let errors

  errors = checkNames({ 'js/a.mjs': "Cmd.add('save', () => 0)\n" +
                                    "Em.on('Backtab', 'save')\n" })
  equal(errors.length, 1, 'one dead key')
  equal(errors[ 0 ].includes('"Backtab"'), true, 'names the key')
  equal(errors[ 0 ].includes('js/a.mjs'), true, 'names the file')
  equal(errors[ 0 ].includes('a binding'), true, 'says it is a binding')
}

test('dispatch', 'a binding to a key the browser never sends is named', deadKeyName)

// The other half of the same rule: the spelling that *is* sent must not be
// reported, or the check would be an instruction to remove shift-tab.
function tabIsAKey
() {
  let errors

  errors = checkNames({ 'js/a.mjs': "Cmd.add('save', () => 0)\n" +
                                    "Em.on('C-x Tab', 'save')\n" +
                                    "Em.on('click', 'save')\n" })
  equal(errors.length, 0, 'Tab and a mouse name are keys the tree sends')
}

test('dispatch', 'the keys that are sent are not reported', tabIsAKey)

// Every token is a key, not just the first: a sequence is a path of maps, so the
// second key of 'C-x Esc' is as dead as a lone 'Esc' would be.
function deadKeyInSequence
() {
  let errors

  errors = checkNames({ 'js/a.mjs': "Cmd.add('save', () => 0)\n" +
                                    "Em.on('C-x Esc', 'save')\n" })
  equal(errors.length, 1)
  equal(errors[ 0 ].includes('"Esc"'), true)
}

test('dispatch', 'a dead key is caught inside a sequence, not only alone', deadKeyInSequence)

// The space key is written ' ' -- one character, so it passes -- and 'C- ' is the
// same key with Control held, which the grammar in lib/ev-parser.mjs reads as one
// token. Splitting the sequence on whitespace instead reports both as empty.
function spaceIsAKey
() {
  let errors

  errors = checkNames({ 'js/a.mjs': "Cmd.add('save', () => 0)\n" +
                                    "Em.on(' ', 'save')\n" +
                                    "Em.on('C- ', 'save')\n" })
  equal(errors.length, 0, 'the space key is a key')
}

test('dispatch', 'the space key is read as one key, modified or not', spaceIsAKey)

// A comparison is the same defect read backwards: the branch behind a name the
// browser never sends can never run.
function deadKeyComparison
() {
  let errors

  errors = checkNames({ 'js/a.mjs': "let f = we => we?.e?.key == 'Backtab'\n" })
  equal(errors.length, 1)
  equal(errors[ 0 ].includes('"Backtab"'), true, 'names the value')
  equal(errors[ 0 ].includes('a comparison'), true, 'says it is a comparison')
}

test('dispatch', 'a key compared to a name the browser never sends is named', deadKeyComparison)

// A mode's `key` is its own name, not a KeyboardEvent.key, and reading it as one
// would report every `mod.key == 'dir'` in the tree as a dead key.
function modeKeyIsNotAKey
() {
  let errors

  errors = checkNames({ 'js/a.mjs': "let f = b => b.mode?.key == 'dir'\n" })
  equal(errors.length, 0, 'a mode key is not an event key')
}

test('dispatch', 'a mode key compared to a literal is not read as a key', modeKeyIsNotAKey)

// A sequence the grammar refuses throws from Em.on at load. It is loud, so it is
// not the silent defect this check is for, but a check that swallowed the parse
// error and called the sequence empty would be quieter than the code.
function unparsableSequence
() {
  let errors

  errors = checkNames({ 'js/a.mjs': "Cmd.add('save', () => 0)\n" +
                                    "Em.on('C-x C-', 'save')\n" })
  equal(errors.length, 1)
  equal(errors[ 0 ].includes('does not parse'), true)
}

test('dispatch', 'a sequence that does not parse is named', unparsableSequence)

// The check must be clean on the tree it ships in, as layering's is: without
// this the menu rule could be dead and nothing would notice.
function realTree
() {
  let root

  root = Path.resolve(Path.dirname(Url.fileURLToPath(import.meta.url)), '..')
  equal(check(root).length, 0, 'run node bin/check-dispatch.mjs for details')
}

test('dispatch', 'the real tree is clean', realTree)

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
