// The loop's merge step: lanes onto an integration branch, then one
// fast-forward of main. Nothing here writes to main; `land` does that, and it
// refuses a branch whose tip is not the one the suite passed.
//
// Imported by bin/loop.mjs (the CLI) and test/loop.mjs. `run` and `suite` are
// injectable so the tests do not need a corpus, a suite or a minute.
//
// Interface:
//   matches(pattern, file)                    glob-lite: * only
//   mergeOne(repo, lane, work, opts)          -> { id, ok, parked, problems, tip }
//   mergeRound(repo, opts)                    -> { ok, work, base, tip, merged,
//                                                parked, problems, suite }
//   land(repo, opts)                          -> { ok, why, tip }
//
// `lane` is a queue row: { id, lane, branch, files, proof }. `opts.laneRoot` is
// the directory lane worktrees live in; `opts.logDir` is $LOOP, where a parked
// lane's patch is written.
//
// The order inside mergeOne is deliberate:
//   1. rebase onto the integration branch
//   2. files gate against the queue row, before proving anything: a lane
//      outside its set is a dispatch failure, not a code failure
//   3. proof at base, with the lane's test files checked out, expecting failure
//   4. proof after the rebase, expecting success; a timeout is did-not-finish,
//      which is neither red nor green
//   5. fast-forward the integration branch
// Nothing is merged unless 1-4 pass, and nothing reaches main until 5 and the
// suite have.

import { execFileSync, spawnSync } from 'node:child_process'
import Fs from 'node:fs'
import Path from 'node:path'

let defaultTimeout, defaultBuffer

defaultTimeout = 15 * 60 * 1000
// The suite writes ~30,000 lines of debug; spawnSync's 1 MB default kills it
// with SIGTERM and reports ENOBUFS, which reads as a failing suite.
defaultBuffer = 64 * 1024 * 1024

// The loop runs inside git hooks, which export GIT_DIR/GIT_INDEX_FILE/
// GIT_WORK_TREE for the hook's own repository. A lane worktree is a different
// repository, so inheriting them makes every command there look for the outer
// index ("index file open failed: Not a directory"). Clear them once, here.
export
function env
() {
  let out

  out = { ...process.env }
  Object.keys(out).forEach(key => {
                             if (key.startsWith('GIT_'))
                               delete out[key]
                           })
  return out
}

function git
(repo, ...argv) {
  return execFileSync('git', argv, { cwd: repo, encoding: 'utf8', env: env(), maxBuffer: defaultBuffer }).trimEnd()
}

function ok
(repo, ...argv) {
  try {
    git(repo, ...argv)
    return 1
  }
  catch {
    return 0
  }
}

function tryGit
(repo, ...argv) {
  try {
    return git(repo, ...argv)
  }
  catch {
    return ''
  }
}

function revParse
(repo, ref) {
  try {
    return git(repo, 'rev-parse', '--verify', '--quiet', ref)
  }
  catch {
    return 0
  }
}

function lines
(text) {
  return String(text || '').split('\n').filter(l => l.length > 0)
}

function diff
(repo, range) {
  try {
    return lines(git(repo, 'diff', '--name-only', range))
  }
  catch {
    return []
  }
}

// `js/wode*.mjs` in a queue row is a description of a file set, not a strict
// pattern, so `*` is the only thing that has to work.
export
function matches
(pattern, file) {
  let re

  re = pattern.split('*').map(p => p.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')
  return new RegExp('^' + re + '$').test(file)
}

export
function run
(command, cwd, opts) {
  let res, spawnOpts

  opts = opts || {}
  spawnOpts = { cwd,
                encoding: 'utf8',
                env: env(),
                timeout: opts.timeoutMs || defaultTimeout,
                maxBuffer: opts.maxBuffer || defaultBuffer }
  res = spawnSync('bash', [ '-c', command ], spawnOpts)
  if (res.error && (res.error.code == 'ETIMEDOUT'))
    return { status: 124, out: 'timeout after ' + (opts.timeoutMs || defaultTimeout) + 'ms', stdout: '', stderr: '' }
  // stdout separately: a measure command prints its JSON record there, and the
  // diagnostics it writes to stderr would otherwise poison the parse.
  return { status: res.status == undefined ? 1 : res.status,
           out: (res.stdout || '') + (res.stderr || ''),
           stdout: res.stdout || '',
           stderr: res.stderr || '' }
}

function exec
(opts) {
  return opts.exec || run
}

function fail
(res, why) {
  res.problems.push(why)
  res.fatal = 1
  return res
}

// The main checkout, even when `repo` is a linked worktree.
function primary
(repo) {
  let common

  try {
    common = git(repo, 'rev-parse', '--path-format=absolute', '--git-common-dir')
  }
  catch {
    return repo
  }
  return Path.dirname(common)
}

function exists
(p) {
  try {
    Fs.lstatSync(p)
    return 1
  }
  catch {
    return 0
  }
}

function link
(src, dst) {
  Fs.symlinkSync(src, dst, 'dir')
}

// One provisioning step: a path that cannot be written is recorded against
// itself and the next step runs anyway.
function attempt
(problems, path, step) {
  try {
    step()
  }
  catch (e) {
    problems.push(path + ': ' + e.message)
    console.error('loop: ' + path + ': cannot provision: ' + e.message)
  }
}

// A fresh worktree has neither node_modules nor the generated parts of lib/
// (and ext/*/lib is generated whole). Without them `npx mocha` fails on module
// resolution, which the red gate would read as "red" and the suite as a broken
// round. lib/ is copied file by file, because its tracked sources are part of
// the lane's tree; the ignored directories are linked.
//
// Nothing here throws for one path it cannot write. `lanes-up` provisions every
// lane in one loop, so a throw leaves the lanes after it unbuilt and `pick`
// reports them as "no worktree", with the reason only in a stack trace (th24:
// one dangling link in lib/ stopped the whole workspace). The path and the
// error are printed and returned instead. A caller that runs a suite turns a
// non-empty list into its own refusal, because a half-provisioned tree fails
// for the wrong reason.
export
function provision
(repo, dir) {
  let problems, nodeModules, lib, ext, names, i, source

  problems = []
  if (exists(dir) == 0)
    return problems
  // The generated files live in the primary checkout, not in whichever
  // worktree this was called from: `npm run check` and the suite can be run
  // from a lane, and a lane has no lib/ev-parser.mjs of its own.
  source = primary(repo)
  nodeModules = Path.join(dir, 'node_modules')
  if (exists(nodeModules) == 0)
    attempt(problems, nodeModules, () => link(Path.join(source, 'node_modules'), nodeModules))

  lib = Path.join(source, 'lib')
  if (Fs.existsSync(lib))
    attempt(problems, Path.join(dir, 'lib'), () => copyMissing(lib, Path.join(dir, 'lib'), problems))

  ext = Path.join(source, 'ext')
  if (Fs.existsSync(ext) == 0)
    return problems

  names = Fs.readdirSync(ext)

  for (i = 0; i < names.length; i += 1) {
    let src, dst

    src = Path.join(ext, names[ i ], 'lib')
    dst = Path.join(dir, 'ext', names[ i ], 'lib')
    // Copied, not linked: a linked ext/*/lib resolves its own relative imports
    // (`../../../../lib/@codemirror/state.js`) outside the worktree, so the test
    // and the extension get two copies of the module and `instanceof` fails.
    // Refreshed rather than filled, because these are generated and a package
    // update would otherwise leave them stale.
    if (Fs.existsSync(src))
      attempt(problems, dst, () => refresh(src, dst, problems))
  }

  return problems
}

function refresh
(src, dst, problems) {
  Fs.rmSync(dst, { recursive: true, force: true })
  copyMissing(src, dst, problems)
}

// Copy only what the worktree lacks: its own tracked files must stay its own.
// Recursive; existing files win, so a worktree's own tracked sources are never
// overwritten. Callers that own the whole directory remove it first. Each entry
// is attempted on its own, so one unreadable file does not cost its siblings.
function copyMissing
(src, dst, problems) {
  let names, i

  Fs.mkdirSync(dst, { recursive: true })
  names = Fs.readdirSync(src)
  i = 0

  while (i < names.length) {
    let from, to

    from = Path.join(src, names[ i ])
    to = Path.join(dst, names[ i ])
    attempt(problems, to, () => copyEntry(from, to, problems))
    i += 1
  }
}

function copyEntry
(from, to, problems) {
  let stat

  stat = Fs.lstatSync(from)
  if (stat.isSymbolicLink())
    copyLink(from, to)
  else if (stat.isDirectory())
    copyMissing(from, to, problems)
  else if (exists(to) == 0)
    Fs.copyFileSync(from, to)
}

// A link is recreated, not read through. `lib/svg` is the README's optional
// icon tree, a symlink whose target may be a directory (EISDIR) or missing
// (ENOENT), and copyFileSync stops `lanes-up` on either. Its target is resolved
// against the source directory first: a relative link is valid from its own
// checkout, and the worktree sits somewhere else, so the same relative target
// would dangle there.
function copyLink
(from, to) {
  let target

  target = Fs.readlinkSync(from)
  if (Path.isAbsolute(target) == 0)
    target = Path.resolve(Path.dirname(from), target)
  if (exists(to) == 0) {
    Fs.symlinkSync(target, to)
    return
  }
  // An existing link is refreshed, as ext/*/lib is; anything else wins, the
  // same rule copyMissing applies to a file.
  if (Fs.lstatSync(to).isSymbolicLink() == 0)
    return
  if (Fs.readlinkSync(to) == target)
    return
  Fs.unlinkSync(to)
  Fs.symlinkSync(target, to)
}

function laneWorktree
(opts, lane) {
  return Path.join(opts.laneRoot, 'bred-' + lane.lane)
}

// Keep the work before the branch is renamed: a branch is durable, but a
// patch is what a human can read without knowing which branch to diff.
function park
(repo, lane, work, opts, res, why) {
  let wt, aborted, patch

  res.parked = 1
  res.problems.push(why)
  wt = laneWorktree(opts, lane)
  patch = Path.join(opts.logDir || repo, lane.id + '.patch')

  try {
    Fs.mkdirSync(Path.dirname(patch), { recursive: true })
    Fs.writeFileSync(patch, git(repo, 'diff', work + '..' + lane.branch) + '\n')
    res.problems.push('patch: ' + patch)
  }
  catch (e) {
    res.problems.push('could not write the patch: ' + e.message)
  }

  aborted = freeAbortedName(repo, lane.branch + '-r' + (opts.round || 0) + '-aborted')

  try {
    git(repo, 'branch', '-m', lane.branch, aborted)
    res.problems.push('parked branch: ' + aborted)
    if (Fs.existsSync(wt) && cleanTree(wt))
      git(wt, 'checkout', '-b', lane.branch, work)
  }
  catch (e) {
    res.problems.push('could not park the branch: ' + e.message)
  }

  return res
}

// A lane can be parked twice in one round: two items on it, or a retry after
// somebody read the patch. The name is derived from the lane and the round, so
// the second rename found the first aborted branch in the way and left the work
// on the live lane, where `lanes-up` cannot tell it from work in progress.
// Suffix until the name is free, so every park keeps its own branch.
function freeAbortedName
(repo, base) {
  let name, n

  name = base
  n = 2
  while (revParse(repo, name)) {
    name = base + '-' + n
    n += 1
  }
  return name
}

function cleanTree
(wt) {
  try {
    return git(wt, 'status', '--porcelain', '--', '.', ':(exclude)node_modules', ':(exclude)ext/*/lib').length == 0
  }
  catch {
    return 0
  }
}

export
function mergeOne
(repo, lane, work, opts) {
  let res, wt, changed, outside, tip, rebase

  opts = opts || {}
  res = { id: lane.id, ok: 0, parked: 0, problems: [], notes: [], tip: 0 }
  wt = laneWorktree(opts, lane)

  if (revParse(repo, lane.branch) == 0)
    return fail(res, 'no branch ' + lane.branch)
  if (ok(repo, 'merge-base', '--is-ancestor', lane.branch, work)) {
    // Nothing to merge: the work is already integrated. That is not a failure,
    // but calling it "merged" hides the case and would make a `merges.jsonl`
    // line claim a merge that did not happen.
    res.ok = 1
    res.already = 1
    res.tip = revParse(repo, lane.branch)
    res.notes.push('already on ' + work + '; nothing merged')
    return res
  }
  if (Fs.existsSync(wt) == 0)
    return fail(res, 'no worktree at ' + wt)

  rebase = exec(opts)('git rebase ' + work, wt, opts)
  if (rebase.status && rebase.out.includes('index.lock')) {
    exec(opts)('sleep 2', wt, opts)
    rebase = exec(opts)('git rebase ' + work, wt, opts)
  }
  if (rebase.status)
    return abortPark(repo, lane, work, wt, opts, res)

  changed = diff(repo, work + '..' + lane.branch)
  outside = changed.filter(f => lane.files.some(p => matches(p, f)) == 0)
  if (outside.length > 0)
    return park(repo, lane, work, opts, res, 'outside its file set: ' + outside.join(', '))
  res.notes.push('files: ' + changed.length + ' inside the set')

  if (noProof(lane) && (opts.allowNoProof == 0))
    return park(repo, lane, work, opts, res,
                'no proof command: the row has none, and the lane commit names none ' +
                '(name one with `Loop-proof: <cmd>`; --allow-no-proof merges anyway)')
  if (noProof(lane))
    res.notes.push('no proof command: gates skipped')
  else if (proofGate(repo, lane, work, wt, opts, res) == 0)
    return res

  tip = revParse(repo, lane.branch)
  if (ok(repo, 'merge-base', '--is-ancestor', work, tip) == 0)
    return fail(res, 'not a fast-forward onto ' + work)
  git(repo, 'update-ref', 'refs/heads/' + work, tip, revParse(repo, work))
  res.ok = 1
  res.tip = tip
  return res
}

// The two proof gates. Returns 1 when the lane may merge; the caller returns
// the result it parked when this returns 0.
function proofGate
(repo, lane, work, wt, opts, res) {
  let red, green

  red = redGate(repo, lane, work, opts)
  if (red.status == 'green') {
    let notRed

    // A row whose whole change is its own test files cannot be red at base: the
    // gate checks the lane's tests out onto the base, so it runs the fix. p153
    // is the case -- the pin and the fix are one file. The gate cannot tell
    // that from a pin that never failed, so the lane's commit has to make the
    // claim explicitly, in a trailer, with a reason: an override nobody has to
    // write down is a gate that is simply off.
    notRed = notRedReason(repo, lane)
    if (notRed == 0) {
      park(repo, lane, work, opts, res,
           'the proof already passes at base: not red (a test-only row may say why ' +
           'with a `Loop-not-red: <reason>` trailer)')
      return 0
    }
    if (testOnly(repo, lane, work) == 0) {
      park(repo, lane, work, opts, res,
           'the proof already passes at base: not red, and a `Loop-not-red:` reason ' +
           'is accepted only for a test-only change')
      return 0
    }
    res.notes.push('not red at base, accepted: ' + notRed)
  }
  else if (red.status == 'hang') {
    park(repo, lane, work, opts, res, 'the proof did not finish at base')
    return 0
  }
  else
    res.notes.push('red: ' + red.status)

  green = exec(opts)(lane.proof, wt, opts)
  if (green.status == 124) {
    park(repo, lane, work, opts, res, 'the proof did not finish after the rebase')
    return 0
  }
  if (green.status) {
    park(repo, lane, work, opts, res, 'the proof failed after the rebase: ' + tail(green.out))
    return 0
  }
  res.notes.push('green after rebase')
  return 1
}

// The reason a lane gives for a proof that is green at base, from a
// `Loop-not-red: <reason>` trailer on its own commit. Empty when it gives none;
// an empty reason is no reason, so a bare trailer is refused too.
function notRedReason
(repo, lane) {
  let text, m

  try {
    text = git(repo, 'log', '-1', '--format=%B', lane.branch)
  }
  catch {
    return ''
  }
  m = text.match(/^Loop-not-red:[ \t]*(.*)$/m)
  if (m == undefined)
    return ''
  return m[ 1 ].trim()
}

// Is every file the lane changed a test? Only then is the gate blind by
// construction. Anything else is a change the gate could have seen, so a green
// base there is a real failure rather than a limitation.
function testOnly
(repo, lane, work) {
  let changed

  changed = diff(repo, work + '..' + lane.branch)
  return (changed.length > 0) && changed.every(f => f.startsWith('test/')) ? 1 : 0
}

function noProof
(lane) {
  return (lane.proof == undefined) || (lane.proof == '')
}

function abortPark
(repo, lane, work, wt, opts, res) {
  exec(opts)('git rebase --abort', wt, opts)
  return park(repo, lane, work, opts, res, 'rebase conflict')
}

function tail
(text, n) {
  return lines(text).slice(-(n || 3)).join(' / ')
}

// The red half of "red first": the lane's test files, checked out onto the
// base, must fail there. A proof that passes at base proves nothing, and one
// that hangs is not a red either.
function redGate
(repo, lane, work, opts) {
  let scratch, tests, res

  tests = diff(repo, work + '..' + lane.branch).filter(f => f.startsWith('test/'))
  if (tests.length == 0)
    return { status: 'no-test-file' }
  scratch = Path.join(opts.logDir || repo, 'verify-red')

  try {
    let problems

    if (Fs.existsSync(scratch) == 0)
      git(repo, 'worktree', 'add', '--detach', scratch, work)
    else {
      git(scratch, 'checkout', '--detach', work)
      git(scratch, 'reset', '--hard', '--quiet', work)
    }
    problems = provision(repo, scratch)
    if (problems.length > 0)
      return { status: 'error: could not provision: ' + problems.join(', ') }
    for (let i = 0; i < tests.length; i += 1)
      git(scratch, 'checkout', lane.branch, '--', tests[ i ])
  }
  catch (e) {
    return { status: 'error: ' + e.message }
  }

  res = exec(opts)(lane.proof, scratch, opts)
  git(scratch, 'reset', '--hard', '--quiet', work)

  if (res.status == 124)
    return { status: 'hang' }
  return { status: res.status == 0 ? 'green' : 'red' }
}

export
function mergeRound
(repo, opts) {
  let res, base, suiteOk

  res = { ok: 0, work: opts.work, base: 0, tip: 0, merged: [], parked: [], problems: [], suite: 0 }
  res.already = []
  base = revParse(repo, opts.base || 'main')
  res.base = base

  if (revParse(repo, opts.work))
    git(repo, 'branch', '-f', opts.work, base)
  else
    git(repo, 'branch', opts.work, base)

  res.notes = []
  opts.lanes.forEach(lane => mergeLane(res, repo, lane, opts))

  suiteOk = 1
  if (opts.suite && (res.merged.length > 0)) {
    res.suite = suiteAt(repo, opts.work, opts)
    if (res.suite.ok == 0) {
      // The tip is the gate, not a footnote. A suite that fails here made the
      // merge unlandable, exactly as a failed proof does: th40 saw this problem
      // printed and main fast-forwarded in the same run, so a red tip landed.
      // `--allow-red-suite` is the operator's explicit override, and the record
      // says it was used.
      suiteOk = opts.allowRedSuite ? 1 : 0
      res.problems.push((res.suite.why ? 'could not run the suite at ' : 'suite failed at ') +
                        res.suite.tip +
                        (res.suite.why ? ': ' + res.suite.why : '') +
                        (suiteOk ? ' (allowed by --allow-red-suite)' : ''))
    }
  }

  res.tip = revParse(repo, opts.work)
  // A park is recorded work, not a failed round: the lanes that merged can
  // still be measured, recorded and landed, exactly as round 15 did with two.
  res.ok = (res.merged.length > 0) && (suiteOk == 1) && ((res.fatal || 0) == 0) ? 1 : 0
  return res
}

function mergeLane
(res, repo, lane, opts) {
  let one

  one = mergeOne(repo, lane, opts.work, opts)
  res.fatal = res.fatal || one.fatal
  res.problems = res.problems.concat(one.problems.map(p => one.id + ': ' + p))
  res.notes = res.notes.concat(one.notes.map(n => one.id + ': ' + n))
  if (one.ok) {
    res.merged.push(one.id)
    // A lane that was already integrated is reported apart from one that was
    // merged, because "merged" would be a record of work that did not happen.
    // Per item, not per round: with batched lanes a round-level flag would mark
    // a sibling that really merged.
    if (one.already)
      res.already = (res.already || []).concat(one.id)
  }
  else if (one.parked)
    res.parked.push(one.id)
}

// The suite runs in its own worktree at the integration tip, so the checkout
// the user is editing is never touched, and the numbers stay attributed to the
// tip they were measured on.
function suiteAt
(repo, work, opts) {
  let dir, tip, provisioned, suite, check, log

  tip = revParse(repo, work)
  dir = Path.join(opts.logDir || repo, 'verify-round')
  provisioned = 0

  try {
    let problems

    if (Fs.existsSync(dir) == 0)
      git(repo, 'worktree', 'add', '--detach', dir, tip)
    else {
      git(dir, 'checkout', '--detach', tip)
      git(dir, 'reset', '--hard', '--quiet', tip)
    }
    problems = provision(repo, dir)
    // A suite in a half-provisioned tree fails on module resolution, which
    // reads as a broken change rather than as a broken worktree.
    if (problems.length > 0)
      return { ok: 0, tip, why: 'verify worktree: ' + problems.join(', ') }
    provisioned = 1
  }
  catch (e) {
    return { ok: 0, tip, why: 'verify worktree: ' + e.message }
  }

  suite = exec(opts)(opts.suite, dir, opts)
  check = exec(opts)(opts.check || 'npm run check', dir, opts)
  log = Path.join(opts.logDir || repo, 'round-' + (opts.round || 0) + '-suite.log')

  try {
    Fs.mkdirSync(Path.dirname(log), { recursive: true })
    Fs.writeFileSync(log, 'suite ' + suite.status + '\n' + suite.out + '\n\ncheck ' + check.status + '\n' + check.out + '\n')
  }
  catch (e) {
    log = 'could not write the suite log: ' + e.message
  }

  return { ok: (suite.status == 0) && (check.status == 0) ? 1 : 0,
           tip,
           provisioned,
           suite: suite.status,
           check: check.status,
           log,
           out: tail(suite.out, 15) }
}

// The one move that changes main. Refuses anything but a fast-forward, and
// retries the lock once, because a user or another agent may be mid-command in
// the same checkout.
// The record lands after the tip it verified, so the commits between them must
// be documentation only. Anything else is code that no suite passed.
function docOnly
(repo, range) {
  let commits, i

  commits = lines(git(repo, 'rev-list', range))
  i = 0

  while (i < commits.length) {
    let files

    files = lines(git(repo, 'show', '--name-only', '--format=', commits[ i ]))
    if (files.some(f => f.startsWith('doc/') == 0))
      return 0
    i += 1
  }

  return 1
}

// `land` already allows a doc-only commit after the verified tip, because the
// loop writes its own record there. The same is true of the other side of the
// merge: `loop: file`, `loop: note` and another worker's settle commit move main
// while a two- or three-minute suite runs, and none of them is code the suite
// should have tested. Refusing that parks a green gate for a change no suite
// would ever see -- seven of ch203's eight merge runs died exactly here.
//
// So main's doc-only advance is replayed into the integration branch, the same
// way the record is replayed onto main: the branch then contains main and the
// fast-forward is still the only move that changes it. A real commit on main is
// still refused, because it is code no suite passed.
//
// Returns an empty string when the branch may fast-forward, or the reason it
// cannot.
//
// Exported because `merge <id>` has to run it before writing the merge record:
// the rebase here rewrites the lane's commit, and a record that names the hash
// the lane branch held before it names a commit main does not contain.
export
function absorbDocOnly
(repo, work, opts) {
  let tip, mb, dir

  tip = revParse(repo, work)
  if (ok(repo, 'merge-base', '--is-ancestor', 'main', tip))
    return ''

  mb = tryGit(repo, 'merge-base', 'main', tip)
  if (mb == '')
    return 'main and ' + work + ' have no merge base: rebase and verify again'
  if (docOnly(repo, mb + '..main') == 0)
    return 'main is not an ancestor of ' + work + ': it moved past ' + mb.slice(0, 8) +
           ' with more than doc/: rebase and verify again'

  dir = Path.join(opts.logDir || repo, 'verify-land')
  try {
    let rebased

    if (Fs.existsSync(dir) == 0)
      git(repo, 'worktree', 'add', '--quiet', '--detach', dir, work)
    else {
      git(dir, 'checkout', '--quiet', '--detach', work)
      git(dir, 'reset', '--hard', '--quiet', work)
    }
    rebased = exec(opts)('git rebase main', dir, opts)
    if (rebased.status) {
      exec(opts)('git rebase --abort', dir, opts)
      return 'main\'s doc-only advance does not rebase into ' + work + ': ' + tail(rebased.out)
    }
    // Detached, so a branch checked out in some lane's worktree is not touched
    // by the rebase itself; only the ref moves, which is what `land` ff's.
    git(dir, 'update-ref', 'refs/heads/' + work, 'HEAD')
  }
  catch (e) {
    return 'could not fold main into ' + work + ': ' + e.message
  }

  return ''
}

export
function land
(repo, opts) {
  let work, tip, i, why, dirty

  work = opts.work
  tip = revParse(repo, work)

  if (tip == 0)
    return { ok: 0, why: 'no branch ' + work, tip: 0 }

  // A lane lands by fast-forwarding into this checkout, so anything uncommitted
  // there is in its way. The aggregate docs are the case the rule was written
  // for -- seventeen rounds of summary edits once sat uncommitted because
  // nothing checked, and a new untracked one counts -- and a worker's prototype
  // in the shared checkout is the other: no lane owns it, and the fast-forward
  // either collides with it or sweeps it into somebody else's commit. Outside
  // doc/, untracked scratch is not in the way and is allowed.
  dirty = lines(tryGit(repo, 'status', '--porcelain', '--', 'doc/'))

  if (dirty.length > 0)
    return { ok: 0, why: 'doc/ is dirty, commit or discard it first: ' + dirty.join(', '), tip }
  dirty = lines(tryGit(repo, 'status', '--porcelain', '--untracked-files=no')).map(p => p.slice(3).split(' -> ').pop())
  if (dirty.length > 0)
    return { ok: 0, why: 'the checkout has uncommitted tracked changes, so a lane cannot fast-forward into it: ' + dirty.join(', '), tip }
  if (opts.verify && (ok(repo, 'merge-base', '--is-ancestor', opts.verify, tip) == 0))
    return { ok: 0, why: 'the verified tip ' + opts.verify + ' is not an ancestor of ' + work, tip }
  if (opts.verify && (docOnly(repo, opts.verify + '..' + tip) == 0))
    return { ok: 0, why: 'commits after the verified tip change more than doc/', tip }
  why = absorbDocOnly(repo, work, opts)
  if (why.length > 0)
    return { ok: 0, why, tip }
  tip = revParse(repo, work)
  if (ok(repo, 'merge-base', '--is-ancestor', 'main', tip) == 0)
    return { ok: 0, why: 'main is not an ancestor of ' + work + ': rebase and verify again', tip }

  why = 'merge failed'
  i = 0

  while (i < 2) {
    i += 1
    try {
      why = git(repo, 'merge', '--ff-only', work) || 'fast-forwarded'
      return { ok: 1, why, tip: revParse(repo, 'main') }
    }
    catch (e) {
      why = e.message
    }
    // A user or another agent may hold the index for a moment.
    exec(opts)('sleep 2', repo, opts)
  }

  return { ok: 0, why, tip }
}
