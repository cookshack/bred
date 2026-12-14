import { equal } from 'node:assert/strict'
import Fs from 'node:fs'
import Os from 'node:os'
import Path from 'node:path'
import Url from 'node:url'

// The check's own gate, in the shape test/check-tron-callbacks.mjs's is: a
// planted break is caught and named, and the real tree is clean. A check that
// only ever prints nothing is not evidence of anything.
//
// `bin/check-tron-channels.mjs` is loaded lazily, inside the tests that need it.
// The merge gate checks a lane's tests out onto base, so at base that module does
// not exist yet -- a static import would fail the whole file at load, and the red
// run would report "module not found" instead of the defect. The first tests
// below read the two call sites straight from the source for that reason: they
// are the ones that fail at base, and they fail on the defect the row is about.

let tests

tests = {}

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

function scratch
(files) {
  let dir

  dir = Fs.mkdtempSync(Path.join(Os.tmpdir(), 'bred-tron-ch-'))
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

// A `js/main.mjs` carrying only the two tables the rule reads, in the dispatch
// shape of the real one: an `if (name == 'x')` per channel inside each function,
// and the functions closed by a `}` in the first column.
function mainSource
(acmd, cmd) {
  let body

  body = names => names.map(n => "  if (name == '" + n + "')\n    return {}\n").join('')
  return 'async function onAcmd\n(e, name, args) {\n' +
         body(acmd) +
         "  d('onAcmd: missing: ' + name)\n\n  return { err: {} }\n}\n\n" +
         'function onCmdCh\n(ch, e, name, args) {\n' +
         body(cmd) +
         "  setTimeout(() => e.sender.send(ch, { err: { message: 'bogus cmd' } }))\n  return ch\n}\n"
}

async function checkTree
(files) {
  let dir, errors, mod

  mod = await import('../bin/check-tron-channels.mjs')
  dir = scratch(files)
  try {
    errors = mod.check(dir)
  }
  finally {
    Fs.rmSync(dir, { recursive: true, force: true })
  }
  return errors
}

function root
() {
  return Path.resolve(Path.dirname(Url.fileURLToPath(import.meta.url)), '..')
}

function readRel
(rel) {
  return Fs.readFileSync(Path.join(root(), rel), 'utf8')
}

// The lines of a file that call `Tron.<variant>('<channel>'`, on the live line
// only: the tree documents these call sites in comments next to the code, and a
// note naming a channel is not a call to it.
function callLines
(lines, variant, channel) {
  let re, out

  re = new RegExp('Tron\\s*\\.\\s*' + variant + '\\s*\\(\\s*\'[^\']*\'')
  out = []
  lines.forEach((line, i) => {
                  if (re.test(line.replace(/\/\/[^\n]*/, '')) && (line.includes("'" + channel + "'")))
                    out.push(i)
                })
  return out
}

// The defect this row was filed for, read straight from the source: a channel
// that `Tron.acmd` calls but that only `onCmdCh` dispatches, and the reverse.
// These two pins are independent of the check they introduce, so they are red at
// base on the call sites themselves: this asserts the fixed spelling (the cmd
// table, and the path rather than a list), which base does not have.
function codeQuestionUsesAcmdChannel
() {
  let lines, live

  lines = readRel('ext/code/code.mjs').split('\n')
  live = lines.filter(line => /Tron\s*\.\s*(?:a)?cmd\s*\(\s*'dir\.make'/.test(line.replace(/\/\/[^\n]*/, '')))
  equal(live.length, 1, 'code question still makes its directory: ' + JSON.stringify(live))
  equal(/Tron\s*\.\s*cmd\s*\(\s*'dir\.make'/.test(live[ 0 ]), true,
        'code question makes its directory over the table that dispatches dir.make')
  equal(/Tron\s*\.\s*acmd/.test(live[ 0 ]), false,
        'and not over Tron.acmd, which resolves instead of rejecting: ' + live[ 0 ].trim())
}

test('channels', 'code question makes its directory over the table that dispatches dir.make',
     codeQuestionUsesAcmdChannel)

function browsePassUsesOneVariant
() {
  let lines, cmd, acmd

  lines = readRel('js/browse.mjs').split('\n')
  cmd = callLines(lines, 'cmd', 'browse.pass')
  acmd = callLines(lines, 'acmd', 'browse.pass')
  equal(acmd.length > 0, true, 'browse.pass is still sent over Tron.acmd')
  equal(cmd.length, 0,
        'every browse.pass event is sent over one variant, not cmd for the keyUp and acmd for the rest: ' +
        JSON.stringify(cmd))
}

test('channels', 'browse.pass is sent over one variant, not two',
     browsePassUsesOneVariant)

// The bug the check exists for: a channel that only the other table dispatches
// is a resolved `{ err }` (acmd) or a `bogus cmd` reply (cmd), and nothing says
// so -- the call looks like every other call in the tree.
async function acmdOnCmdChannel
() {
  let errors

  errors = await checkTree({ 'js/main.mjs': mainSource([ 'dir.get' ], [ 'dir.make' ]),
                             'ext/x/x.mjs': "Tron.acmd('dir.make', [ dir ])\nTron.acmd('dir.get', [])\n" })
  equal(errors.length, 1, 'one acmd call on a cmd channel')
  equal(errors[ 0 ].includes('ext/x/x.mjs'), true, 'names the file')
  equal(errors[ 0 ].includes(':1'), true, 'names the line')
  equal(errors[ 0 ].includes('dir.make'), true, 'names the channel')
  equal(errors[ 0 ].includes('onAcmd'), true, 'names the table that lacks it')
}

test('channels', 'an acmd call on a cmd-only channel is reported', acmdOnCmdChannel)

async function cmdOnAcmdChannel
() {
  let errors

  errors = await checkTree({ 'js/main.mjs': mainSource([ 'browse.pass' ], [ 'dir.get' ]),
                             'js/browse.mjs': "Tron.cmd('browse.pass', [ id, event ])\nTron.cmd('dir.get', [], err => {})\n" })
  equal(errors.length, 1, 'one cmd call on an acmd channel')
  equal(errors[ 0 ].includes('onCmdCh'), true, 'names the table that lacks it')
}

test('channels', 'a cmd call on an acmd-only channel is reported', cmdOnAcmdChannel)

// `cmd1` is the same table as `cmd`: it differs in how the reply is routed, not
// in which channels exist.
async function cmd1ReadsTheCmdTable
() {
  let errors

  errors = await checkTree({ 'js/main.mjs': mainSource([ 'dir.get' ], [ 'file.stat' ]),
                             'js/b.mjs': "Tron.cmd1('file.stat', path, err => {})\nTron.acmd('dir.get', [])\n" })
  equal(errors.length, 0, 'cmd1 reads the cmd table')
}

test('channels', 'cmd1 is checked against the cmd table', cmd1ReadsTheCmdTable)

// A channel both tables answer is fine either way, and the tree does have those
// (`browse.pass` was an acmd channel and `browse.open` is a cmd one, but a name
// may appear in both).
async function channelInBothTables
() {
  let errors

  errors = await checkTree({ 'js/main.mjs': mainSource([ 'dir.make' ], [ 'dir.make' ]),
                             'js/b.mjs': "Tron.acmd('dir.make', [ d ])\nTron.cmd('dir.make', [ d ])\n" })
  equal(errors.length, 0, 'a channel either table dispatches is not reported')
}

test('channels', 'a channel both tables dispatch is not reported', channelInBothTables)

// A name built at run time cannot be judged from the source, and filing it would
// teach the queue to distrust this check. `js/dir-ops.mjs` does exactly this.
// Both candidates are named, so it is not an unnamed channel either.
async function dynamicChannelIsSkipped
() {
  let errors

  errors = await checkTree({ 'js/main.mjs': mainSource([], [ 'dir.rm', 'file.rm' ]),
                             'js/dir-ops.mjs': "Tron.cmd(dir ? 'dir.rm' : 'file.rm', [ p ], err => {})\n" })
  equal(errors.length, 0, 'a computed channel name is skipped, and names both candidates')
}

test('channels', 'a channel name built at run time is skipped', dynamicChannelIsSkipped)

// The dispatcher names the channels, so reading it as a call site would report
// every one of them.
async function mainIsNotACallSite
() {
  let errors

  errors = await checkTree({ 'js/main.mjs': mainSource([ 'dir.make' ], []),
                             'js/b.mjs': "Tron.acmd('dir.make', [ d ])\n" })
  equal(errors.length, 0, 'js/main.mjs names channels, it does not call them')
}

test('channels', 'the dispatcher is not read as a call site', mainIsNotACallSite)

// A commented-out call is not live, and the tree documents these next to the
// code: the note in js/main.mjs names `browse.pass` in prose.
async function commented
() {
  let errors

  errors = await checkTree({ 'js/main.mjs': mainSource([], [ 'dir.get' ]),
                             'js/b.mjs': "// Tron.cmd('gone.channel', [], err => {})\nTron.cmd('dir.get', [], err => {})\n" })
  equal(errors.length, 0, 'a commented-out call is not checked')
}

test('channels', 'a commented-out call is not checked', commented)

// The scan has to see the tree it is about, or "clean" means nothing.
async function scanSeesTheTree
() {
  let mod, files

  mod = await import('../bin/check-tron-channels.mjs')
  files = mod.collect(root())
  equal(files.includes('js/main.mjs'), true, 'js/ is scanned')
  equal(files.includes('ext/code/code.mjs'), true, 'ext/ is scanned')
  equal(files.some(f => f.includes('node_modules')), false, 'vendored code is not')
}

test('channels', 'the scan reads js/ and ext/', scanSeesTheTree)

// A table this cannot read must be an error rather than a clean tree: an empty
// set reports nothing, and `main.mjs` is the one file the rule trusts.
async function unreadableTableThrows
() {
  let mod, threw

  mod = await import('../bin/check-tron-channels.mjs')
  threw = 0
  try {
    mod.tablesOf('function nothing() {}\n')
  }
  catch {
    threw = 1
  }
  equal(threw, 1, 'a missing dispatch table is an error, not a pass')
}

test('channels', 'a dispatch table it cannot read is an error', unreadableTableThrows)

// The other half of the rule, and the defect this row was filed for: a channel
// in the table that no call site names is a branch no test and no user can
// reach. `net.fingerprint` returns `NetWatch.fingerprint()`, and the renderer
// never asks for it -- it learns about the network over `net.change`, which the
// watcher sends. `profile.save` was superseded by `profile.set` and its own
// comment says so. Reported as a broken pair: a channel with no caller and a
// `return X()` whose only reader is that channel.
async function unnamedChannel
() {
  let errors

  errors = await checkTree({ 'js/main.mjs': mainSource([ 'net.fingerprint' ], [ 'dir.get' ]),
                             'js/b.mjs': "Tron.cmd('dir.get', [], err => {})\n" })
  equal(errors.length, 1, 'one channel no call site names')
  equal(errors[ 0 ].includes('net.fingerprint'), true, 'names the channel')
  equal(errors[ 0 ].includes('onAcmd'), true, 'names the table it sits in')
  equal(errors[ 0 ].includes('no call site'), true, 'says what is wrong: ' + errors[ 0 ])
}

test('channels', 'a channel no call site names is reported', unnamedChannel)

// A name a call site does build is live, however it is spelled, and a channel in
// both tables is named once.
async function namedChannelIsLive
() {
  let errors

  errors = await checkTree({ 'js/main.mjs': mainSource([ 'dir.make' ], [ 'dir.make' ]),
                             'js/b.mjs': "Tron.acmd('dir.make', [ d ])\n" })
  equal(errors.length, 0, 'a named channel is not reported, in either table')
}

test('channels', 'a channel a call site names is not reported', namedChannelIsLive)

// The rule reads `js/` and `ext/` only, which is where a call site lives. A
// name in `test/` or `bin/` is a fixture or a check, not a caller, and counting
// it would hide exactly the channel this row is about -- test/main-net.mjs reads
// the fingerprint directly, so a naive scan over every `.mjs` would see
// `net.fingerprint` as live.
async function testDirIsNotACaller
() {
  let errors

  errors = await checkTree({ 'js/main.mjs': mainSource([], [ 'profile.save' ]),
                             'test/main-net.mjs': "Tron.acmd('profile.save', [])\n" })
  equal(errors.length, 1, 'a name only test/ writes is not a caller')
}

test('channels', 'test/ and bin/ are not call sites', testDirIsNotACaller)

// The check must be clean on the tree it ships in, as the other two are.
async function realTree
() {
  let mod

  mod = await import('../bin/check-tron-channels.mjs')
  equal(mod.check(root()).length, 0, 'run node bin/check-tron-channels.mjs for details')
}

test('channels', 'the real tree is clean', realTree)

// ---- the broadcast half ----
//
// The other IPC surface: `webContents.send` in the main process reaches the
// renderer only through a `Tron.on` on the same channel. `js/main.mjs` sent
// `devtools` from both devtools handlers while nothing had listened since
// d9e1b707 removed the toggle button that heard it, so four sends were a
// message nobody read.
//
// The pin below reads that from the source itself, with a scan of its own,
// because at base the check has no such rule: this is the test that is red on
// the defect, and the check tests after it are red on the missing rule.

async function broadcastPairs
() {
  let mod, files, sent, heard

  mod = await import('../bin/check-tron-channels.mjs')
  files = mod.collect(root())
  sent = []
  heard = new Set()
  for (let file of files) {
    let body, re, m

    body = mod.commentsOut(readRel(file))
    re = /\.webContents\s*\.\s*send\s*\(\s*['"]([^'"\\\n]+)['"]/g
    while ((m = re.exec(body)))
      sent.push({ where: file + ':' + body.slice(0, m.index).split('\n').length,
                  channel: m[ 1 ] })
    re = /\bTron\s*\.\s*on\s*\(\s*['"]([^'"\\\n]+)['"]/g
    while ((m = re.exec(body)))
      heard.add(m[ 1 ])
  }
  return { sent, heard }
}

async function everyBroadcastIsHeard
() {
  let pairs, dead

  pairs = await broadcastPairs()
  equal(pairs.sent.length > 0, true, 'the scan sees the broadcasts in js/ and ext/')
  dead = pairs.sent.filter(s => pairs.heard.has(s.channel) == 0)
  dead = dead.map(s => s.channel + ' at ' + s.where)
  equal(dead.length, 0,
        'every webContents.send channel is heard by a Tron.on in js/ or ext/: ' +
        JSON.stringify(dead))
}

test('channels', 'every channel the main process broadcasts has a listener',
     everyBroadcastIsHeard)

// A `js/main.mjs` that dispatches no command channels and broadcasts `channel`.
function sendingMain
(channel) {
  return mainSource([], []) + "  win.webContents.send('" + channel + "', {})\n"
}

async function deadBroadcast
() {
  let errors

  errors = await checkTree({ 'js/main.mjs': sendingMain('gone.channel') })
  equal(errors.length, 1, 'one broadcast with no listener: ' + JSON.stringify(errors))
  equal(errors[ 0 ].includes('gone.channel'), true, 'names the channel')
  equal(errors[ 0 ].includes('js/main.mjs'), true, 'names where it is sent')
  equal(errors[ 0 ].includes('Tron.on'), true, 'says what is missing: ' + errors[ 0 ])
}

test('channels', 'a broadcast with no listener is reported', deadBroadcast)

async function listenerNobodyTells
() {
  let errors

  errors = await checkTree({ 'js/main.mjs': mainSource([], []),
                             'js/b.mjs': "Tron.on('silent.channel', () => {})\n" })
  equal(errors.length, 1, 'one listener nothing sends to: ' + JSON.stringify(errors))
  equal(errors[ 0 ].includes('silent.channel'), true, 'names the channel')
  equal(errors[ 0 ].includes('webContents.send'), true, 'says what is missing: ' + errors[ 0 ])
}

test('channels', 'a listener nothing broadcasts to is reported', listenerNobodyTells)

async function pairedBroadcast
() {
  let errors

  errors = await checkTree({ 'js/main.mjs': sendingMain('live.channel'),
                             'js/b.mjs': "Tron.on('live.channel', () => {})\n" })
  equal(errors.length, 0, 'a channel with both halves is not reported: ' + JSON.stringify(errors))
}

test('channels', 'a broadcast with a listener is not reported', pairedBroadcast)

// The per-request channels are built at run time on both sides and cannot be
// judged from the source: `main-*.mjs` answers `Tron.cmd` over a channel it
// mints, and the caller hears it with `Tron.on(ch, ...)`.
async function dynamicBroadcastIsSkipped
() {
  let errors

  errors = await checkTree({ 'js/main.mjs': mainSource([], []) + '  e.sender.send(ch, {})\n',
                             'js/b.mjs': 'Tron.on(ch, () => {})\n' })
  equal(errors.length, 0, 'a channel built at run time is skipped on both sides: ' + JSON.stringify(errors))
}

test('channels', 'a broadcast name built at run time is skipped', dynamicBroadcastIsSkipped)

async function commentedBroadcast
() {
  let errors

  errors = await checkTree({ 'js/main.mjs': mainSource([], []) +
                                             "  // win.webContents.send('gone.channel', {})\n" })
  equal(errors.length, 0, 'a commented-out send is not a broadcast: ' + JSON.stringify(errors))
}

test('channels', 'a commented-out broadcast is not checked', commentedBroadcast)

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
