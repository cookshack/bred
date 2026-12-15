#!/usr/bin/env node

// The unattended loop's tool. One entry point for the mechanical half of
// doc/Loop.md; the agent keeps the judgement (briefs, diagnosis, the prose of
// the record).
//
//   bin/loop.mjs status            what is running, what is next, from disk
//   bin/loop.mjs lanes-up          bring the lane worktrees to main
//   bin/loop.mjs apply <file>      merge a helper's row proposals into the queue
//   bin/loop.mjs help
//
// Two halves are owned separately, and this file only calls them, so two
// agents never edit one file:
//
//   bin/loop-queue.mjs   load(), save(), ready(), report(), check()
//   bin/loop-claims.mjs  claim(), release(), reap(), live()
//
// Neither exists yet. `status` and `lanes-up` do not need them.
//
// Everything is derived from git where git can answer. A resumed agent should
// not have to trust a paragraph written by a dead one: `status` prints the
// trailers, the last round record, the parked branches and the lane worktrees,
// and says plainly whether main is ahead of the record.

import { execFileSync } from 'node:child_process'
import Fs from 'node:fs'
import Os from 'node:os'
import Path from 'node:path'
import Url from 'node:url'

import * as Claims from './loop-claims.mjs'
import * as Clock from './loop-clock.mjs'
import * as Measure from './loop-measure.mjs'
import * as Merge from './loop-merge.mjs'
import * as Queue from './loop-queue.mjs'
import * as RunState from './loop-run-state.mjs'
import * as Stamp from './loop-stamp.mjs'

// Git's own output is small, but `git commit` inherits the pre-commit hook's,
// and bred's hook runs the suite: about 1.3 MB of debug. execFileSync's 1 MB
// default kills that with ENOBUFS *after* the row is written, leaving the queue
// staged and the commit unlanded. Same bound `loop-merge` gives the suite.
let defaultBuffer

defaultBuffer = 64 * 1024 * 1024

let root

root = git(Path.dirname(Url.fileURLToPath(import.meta.url)), 'rev-parse', '--show-toplevel')

let loopDir, args

loopDir = Path.join(process.env.BRED_WORKTREE_ROOT || Path.join(root, '..'), 'bred-loop')

// The row fields a helper may propose. `id` is identity, `new` is a flag, and
// `doneHash` belongs to `mark`: apply never closes a row.
let applyFields

applyFields = [ 'area', 'status', 'type', 'title', 'lane', 'files', 'proof', 'notes', 'source', 'repro',
                'exclusive' ]

function git
(repo, ...argv) {
  return execFileSync('git', argv, { cwd: repo, encoding: 'utf8', env: Merge.env(), maxBuffer: defaultBuffer }).trimEnd()
}

function tryGit
(repo, ...argv) {
  try {
    return git(repo, ...argv)
  }
  catch {
    return 0
  }
}

// git's exit status, as a boolean. `tryGit(...) == 0` cannot be used for this:
// success trims to the empty string, which is loosely equal to 0 as well.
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

function revParse
(repo, ref) {
  try {
    return git(repo, 'rev-parse', '--verify', '--quiet', ref)
  }
  catch {
    return 0
  }
}

// existsSync follows a symlink, so a dangling node_modules link reads as
// missing and gets re-created on every run.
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

function lines
(text) {
  return String(text || '').split('\n').filter(l => l.length > 0)
}

function main
() {
  args = process.argv.slice(2)

  switch (args[ 0 ]) {
  case 'status':
    return status()
  case 'drain':
    return drainCmd()
  case 'carry':
    return carryCmd()
  case 'lanes-up':
    return lanesUp()
  case 'pick':
    return pickCmd()
  case 'claim':
    return claimCmd()
  case 'release':
    return releaseCmd()
  case 'reap':
    return reapCmd()
  case 'check':
    return checkCmd()
  case 'clock':
    return clockCmd()
  case 'round':
    return roundCmd()
  case 'merge':
    return mergeCmd()
  case 'note':
    return noteCmd()
  case 'outcome':
    return outcomeCmd()
  case 'retract':
    return retractCmd()
  case 'settle':
    return settleCmd()
  case 'file':
    return fileCmd()
  case 'try':
    return tryCmd()
  case 'hunts':
    return huntsCmd()
  case 'land':
    return landCmd()
  case 'measure':
    return measureCmd()
  case 'report':
    return reportCmd()
  case 'mark':
    return markCmd()
  case 'apply':
    return applyCmd()
  case undefined:
  case 'help':
  case '--help':
  case '-h':
    return help()
  default:
    console.error('loop: unknown command "' + args[ 0 ] + '"')
    return usage()
  }
}

function usage
() {
  console.log('usage: bin/loop.mjs [status|lanes-up|carry|pick|claim|release|reap|check|round|merge|land|measure|mark|note|outcome|retract|settle|apply|file|try|hunts|report|help]')
  return 2
}

// A bare flag: `--no-suite`, not `--n 3`.
function flag
(name) {
  return args.includes(name) ? 1 : 0
}

function option
(name) {
  let i

  i = args.indexOf(name)
  if (i < 0)
    return undefined
  return args[ i + 1 ]
}

function help
() {
  console.log('')
  console.log('bin/loop.mjs — the unattended loop\'s mechanical half')
  console.log('')
  console.log('  status      the tip, the record\'s tip, the trailers, the parked, the run')
  console.log('              branches, the lane worktrees, the dirty paths, and the run')
  console.log('              in out/loop (--json for a machine-readable form)')
  console.log('  drain       ask a running rig to start no new worker and stop once')
  console.log('              the ones running finish their items (--cancel withdraws)')
  console.log('  lanes-up    bring bred-a1..a3 to main; never resets a branch with')
  console.log('              unmerged commits; provisions node_modules and ext/*/lib')
  console.log('              (--prune drops worktree registrations whose directory is')
  console.log('              gone from this namespace; only when you know it is gone)')
  console.log('  pick        three disjoint items from doc/loop/queue.json, skipping')
  console.log('              dirty paths, hot files and overlaps; --n 2, --hot 0')
  console.log('              --claim takes ONE item and leases its lane, printing the')
  console.log('              worktree to work in; exit 2 when nothing is available')
  console.log('  claim <id>  take an item (a lease with a pid, not a bare mkdir)')
  console.log('  release <id>, reap   give one back; reap the dead ones')
  console.log('  check       the queue against git: schema, ids, done hashes, trailers')
  console.log('  clock       now, start, stopNew, deadline, elapsed, the rounds that')
  console.log('              still fit, and whether a round may start (--can-start:')
  console.log('              exit 1 when it may not; `round` refuses the same way)')
  console.log('  round <n>   merge picked lanes onto loop/r<n>, gate each, run the suite')
  console.log('              (--items p1,p2, --no-suite, --allow-no-proof, --force)')
  console.log('  merge <id>  gate one claimed item onto loop/i<id>, land it, mark it done')
  console.log('              (--no-suite, --allow-no-proof, --no-land, --wait, --wait-timeout s)')
  console.log('              --wait waits for another merge\'s lock instead of refusing:')
  console.log('              the losing lane of a race otherwise ends its round unmerged')
  console.log('  note <id> <text>  one paragraph about what the item did and what it measured')
  console.log('  outcome <0|1|2>  a worker\'s own account of its turn (landed, nothing')
  console.log('              available, failed); the supervisor reads it because a turn\'s')
  console.log('              process exit is 0 whenever the turn finished at all')
  console.log('  retract <id> --why "..."  retire a row this session holds the claim on')
  console.log('              (or --force): status retired plus the reason, so pick stops')
  console.log('              offering it and its stranded commit parks the lane')
  console.log('  settle      apply doc/loop/merges.jsonl to the queue, idempotently')
  console.log('  file --title "..." --files a,b [--area x] [--lane a1] [--repro "..."]')
  console.log('       [--notes "..."] [--source human|hunt] [--try n]')
  console.log('              a symptom somebody noticed, as a triage row (source: human)')
  console.log('              --try files entry n of TRY.md and carries its own words as')
  console.log('              the repro, so `try` can say what became of it (source: try)')
  console.log('  try         TRY.md\'s entries and what the queue says about each: new,')
  console.log('              filed, a verdict, or landed (--json). One entry per line')
  console.log('  hunts       every recorded hunt attempt, nil included, with the oracle it')
  console.log('              was diffed against and the rows it filed (--json)')
  console.log('  hunts --add --surface "..." [--oracle "..."] [--population "..."]')
  console.log('              [--rows id,id] [--verdict paid|nil|unjudged|killed]')
  console.log('              [--when YYYY-MM-DD|none] [--note "..."]')
  console.log('              append one attempt and commit it; a nil is worth as much as')
  console.log('              a paid one, because it stops the next worker re-running it')
  console.log('  land <n>    fast-forward main to loop/r<n>, only once its tip carries')
  console.log('              the round record (`Loop-verify:`); never a force')
  console.log('  measure     --area man (default) or --area all, at --tip: each area in a')
  console.log('              worktree of that tip within its budget, appended to history')
  console.log('  mark p1=abc,d2=def  set queue rows done, for the record commit')
  console.log('  apply <file>        merge a helper\'s row proposals (JSON { "items": [...] })')
  console.log('                      into queue.json: validates, writes, regenerates the view')
  console.log('  report [--write]    the queue tables from queue.json (--write regen-)')
  console.log('                      erates the block in doc/Loop-queue.md')
  console.log('')
  console.log('Lane worktrees live at $BRED_WORKTREE_ROOT/bred-a<n> on')
  console.log('agent/bred-<ws8>-a<n>. The run\'s scratch state is')
  console.log('$BRED_WORKTREE_ROOT/bred-loop.')
  console.log('')
  return 0
}

function workspace
() {
  let ws

  ws = process.env.BRED_WORKSPACE || ''
  return ws.slice(0, 8) || 'local'
}

// `round` builds main's integration branch and runs the suite beside it, so it
// belongs in the canonical checkout, not in a lane worktree.
function canonical
() {
  return git(root, 'rev-parse', '--git-dir') == git(root, 'rev-parse', '--git-common-dir') ? 1 : 0
}

// The proof a lane is gated on. A `ready` row carries its own -- the red test
// was written before the row was promoted, and that command is what the gate
// runs at base and after the rebase.
//
// A `triage` row does not: it is a symptom somebody filed before anybody knew
// how to prove it, and writing the failing test is the job `--triage` exists for.
// The worker cannot then write the row (`settle` and `apply` both belong to the
// canonical checkout, and a worker sits in a lane), so the command it wrote
// travels on the worker's own commit as a `Loop-proof:` trailer -- the same
// durable place `Loop-item:` already names the row from. It is read only when the
// row has no proof of its own, so a lane can supply the gate it is missing and
// never replace one it has to pass.
function laneProof
(item, branch) {
  let m

  if (item.proof)
    return item.proof
  try {
    m = git(root, 'log', '-1', '--format=%B', branch).match(/^Loop-proof: (.+)$/m)
  }
  catch {
    return undefined
  }
  return m == undefined ? undefined : m[ 1 ].trim() || undefined
}

// `laneProof` reads the trailer only when the row has no proof, so this is the
// one case the log has to record: the gate ran a command the row did not have.
function laneProofIsTrailer
(item, proof) {
  return ((item.proof == undefined) && ((proof == undefined) == 0)) ? 1 : 0
}

function laneOf
(item) {
  let branch, proof

  if (item == undefined)
    return 0
  branch = 'agent/bred-' + workspace() + '-' + item.lane
  proof = laneProof(item, branch)
  return { id: item.id,
           lane: item.lane,
           branch,
           files: item.files,
           proof,
           // Where the proof came from, so `merge` can record it on the row: a
           // row gated by a trailer has to end up saying how it was gated.
           trailer: laneProofIsTrailer(item, proof) }
}

function laneRoot
() {
  return process.env.BRED_WORKTREE_ROOT || Path.join(root, '..')
}

// A round record carries `Loop-verify: <tip>`; a lane commit carries
// `Loop-item: <id>` and the loop's own commits `Loop-round: <n>`. `record` is
// the commit that carries the trailer, which is what "since the last record"
// has to count from: the record lands after the tip it verified.
function trailers
() {
  let out, blocks, i, t

  out = git(root, 'log', '-n', '80', '--format=%h%x1f%B%x1e', 'main')
  blocks = out.split('\x1e').filter(b => b.trim().length > 0)
  t = { record: 0, verified: 0, items: [], rounds: [] }
  i = 0

  while (i < blocks.length) {
    let hdr, body, m

    hdr = blocks[ i ].split('\x1f')[ 0 ].trim()
    body = blocks[ i ].split('\x1f').slice(1).join('\x1f')
    m = body.match(/^Loop-verify: ([0-9a-f]+)$/m)

    if (m && (t.record == 0)) {
      t.record = hdr
      t.verified = m[ 1 ]
    }

    t.items = t.items.concat(pick(body, 'Loop-item: '))
    t.rounds = t.rounds.concat(pick(body, 'Loop-round: '))
    i += 1
  }

  // A landed item is named twice: the lane commit carries `Loop-item` and so
  // does the `loop: record <id>` commit `merge` writes, because that is what
  // lets `check` see a trailer against a row that is not done yet. This list is
  // a set of items -- `check` reads it with `includes` -- and `status` prints it,
  // so the second copy only ever made that line read as if the work landed
  // twice. Keep the first, which is the newest, since the log is newest first.
  t.items = [ ...new Set(t.items) ]

  return t
}

// The lines of `body` that start with `tag`, with the tag removed.
function pick
(body, tag) {
  return (body.match(new RegExp('^' + tag + '.+$', 'gm')) || []).map(l => l.replace(tag, ''))
}

function branches
(pattern) {
  let out

  out = lines(tryGit(root, 'branch', '--list', pattern, '--format=%(refname:short)'))
  return out
}

function worktreePaths
() {
  let out

  out = lines(tryGit(root, 'worktree', 'list', '--porcelain'))
  out = out.filter(l => l.startsWith('worktree ')).map(l => l.slice(9))
  return out
}

// A worktree registration whose directory is gone. It blocks nothing except a
// `worktree add` on the same path, and it litters a long run.
function staleWorktrees
() {
  return worktreePaths().filter(p => Fs.existsSync(p) == 0)
}

function laneWorktrees
() {
  return worktreePaths().filter(p => (/bred-a[0-9]+$/.test(p)) && Fs.existsSync(p))
}

// The commits since the record that are lane work: they carry a `Loop-item:`
// trailer. Tool, queue and record commits are not unrecorded rounds, and
// counting distance — or any non-doc change — made every clean finish look like
// one.
function laneSince
(record) {
  let commits, i, out

  commits = lines(git(root, 'rev-list', record + '..main'))
  out = []
  i = 0

  while (i < commits.length) {
    if (/^Loop-item: /m.test(git(root, 'log', '-1', '--format=%B', commits[ i ])))
      out.push(commits[ i ])
    i += 1
  }

  return out
}

// Two untracked state directories, and both are legitimate when they do not
// exist yet: `out/loop` appears with the first run record, `$LOOP` with the
// first claim or round. Calling that "missing" reads as a fault in a fresh
// container, which is exactly when a reader is most likely to be looking. The
// rows name the paths so a reader never has to guess which directory is which.
function dirRow
(label, dir) {
  console.log(label.padEnd(11) + dir + (exists(dir) ? '' : '  (not created yet)'))
}

// Whether main is the tree the push gate last verified. The `verified` row below
// is about round records and says nothing on a rig that lands by `merge`; this is
// the stamp `bin/pre-push-check` writes, and every commit after it is a tree no
// gate has seen -- which is what a worker rebasing onto main inherits.
function verifyInfo
() {
  let dir, s, behind

  // The canonical checkout, not the worktree `status` happens to run in: the
  // stamp is written there, and a push sends that tree. Reading the caller's
  // worktree would report every lane and every container as unverified.
  dir = Stamp.primary(root)
  s = Stamp.state(dir)
  behind = 0
  if ((s.head.length > 0) && (s.verified == 0))
    behind = Number(tryGit(dir, 'rev-list', '--count', s.head + '..HEAD') || 0)
  return { stamped: s.stamp.length > 0 ? 1 : 0, verified: s.verified, head: s.head.slice(0, 8), behind }
}

function verifyRow
() {
  let v

  v = verifyInfo()
  if (v.stamped == 0)
    return console.log('verify     never verified (`bin/pre-push-check` writes the stamp)')
  if (v.verified)
    return console.log('verify     green' + (v.head.length > 0 ? ' at ' + v.head : '') +
                       '  (this tree is what the gate verified)')
  if (v.behind > 0)
    return console.log('verify     unverified: ' + v.behind + ' commit(s) since ' + v.head +
                       '  (run `npm run verify`)')
  return console.log('verify     unverified: the working tree differs from the last green verify' +
                     '  (run `npm run verify`)')
}

function status
() {
  let t, budget, commit, ahead, parked, lanes, stale, dirty, unmerged, laneDirty

  if (flag('--json')) {
    console.log(JSON.stringify(statusJson(), null, 2))
    return 0
  }

  t = trailers()
  commit = git(root, 'log', '-1', '--format=%h %s', 'main')
  ahead = t.record ? laneSince(t.record).length : -1
  parked = branches('*-r*-aborted')
  lanes = laneWorktrees()
  stale = staleWorktrees()
  dirty = git(root, 'status', '--porcelain')
  budget = clockBudget()

  console.log('root       ' + root)
  console.log('main       ' + commit)
  // `record` and not `verified`: the value is the tip a round recorded, and on
  // this rig nothing writes one. A row labelled `verified` that says `none`
  // while the tree is green reads as a failed verification, which is why it
  // carried a paragraph of explanation and still fooled a reader. The `verify`
  // row below answers the question the name invited -- whether the gate has
  // seen this tree -- and it asks the push gate's stamp rather than a trailer.
  if (ahead == -1)
    console.log('record     none  (only `round` writes one; this rig lands by `merge`)')
  else if (ahead == 0)
    console.log('record     ' + t.verified + '  (no lane commits since the last record)')
  else
    console.log('record     ' + t.verified + '  (' + ahead + ' lane commit(s) since the last record)')
  verifyRow()
  dirRow('state', RunState.dir(root))
  dirRow('scratch', loopDir)
  console.log('clock      ' + (budget == 0 ? 'missing (arm one with `bin/hours N`)'
                                           : Clock.summary(budget)))
  console.log('lanes      ' + (lanes.length > 0 ? '' : 'none'))
  // `pick` asks three questions of a lane -- claimed, dirty, ahead of main -- and
  // a supervisor reading `status` has to get the same three answers. This line
  // carried only the third: a lane whose worktree held uncommitted work printed
  // the same `at main` as one waiting for a worker, so a lane that was out of the
  // rig for the rest of the run counted as usable. The `dirty` row below is the
  // main checkout, not the lanes.
  laneDirty = {}
  lanes.forEach(p => {
                  let count, dirt, note

                  // How much work is sitting here unmerged. A lane at `main`
                  // holds nothing; a lane ahead of it holds a fix nobody has
                  // landed, which is the one thing a reader must not have to
                  // work out from a commit subject. The dirt is the other half
                  // of the same question `pick` asks.
                  count = Number(tryGit(p, 'rev-list', '--count', 'main..HEAD') || 0)
                  dirt = laneDirt(p)
                  if (dirt.known == 0)
                    note = 'unreadable'
                  else if (dirt.paths.length > 0)
                    note = dirt.paths.slice(0, 3).join(', ')
                  else
                    note = ''
                  if (note.length > 0)
                    laneDirty[ p ] = note
                  console.log('           ' + p + '  ' +
                                  (count > 0 ? count + ' unmerged  ' : 'at main  ') +
                                  tryGit(p, 'log', '-1', '--format=%h %s') +
                                  (note.length > 0 ? '  dirty: ' + note : ''))
                })
  unmerged = lanes.reduce((sum, p) => sum + Number(tryGit(p, 'rev-list', '--count',
                                                          'main..HEAD') || 0), 0)
  if (unmerged > 0)
    console.log('           ' + unmerged + ' unmerged commit(s) across the lanes: ' +
                'bin/loop.mjs carry records them for the next worker')
  // The count and the reason, said once: a lane that is dirty is not merely
  // untidy, it is out of `pick` until somebody carries it, and no worker will
  // touch it however much work the queue holds.
  if (Object.keys(laneDirty).length > 0)
    console.log('           ' + Object.keys(laneDirty).length + ' lane(s) out of pick: ' +
                'uncommitted work; `bin/loop.mjs carry` makes a lane usable again')
  console.log('stale      ' + stale.length + ' registration(s) not visible here' +
              (stale.length > 0 ? '  (`lanes-up --prune` clears them)' : ''))
  // The paths, not only the count: a registration is stale because its directory
  // is gone from *this* namespace, and the reader is the only one who can say
  // whether that root is gone or merely another container's.
  stale.slice(0, 3).forEach(p => console.log('           ' + p))
  console.log('queue      ' + queueSummary())
  if (queueDry())
    console.log('           no ready row: the next pick hands out a row whose failing test is not written yet')
  if (queueEmpty()) {
    console.log('           no open row: a rig would idle; supply is `bin/loop.mjs try` and a hunt,')
    console.log('           and `bin/loop.mjs hunts` lists what every earlier one measured')
  }
  if (areaSummary())
    console.log('areas      ' + areaSummary())
  if (huntSummary())
    console.log('hunts      ' + huntSummary())
  console.log('claims     ' + claimsSummary())
  console.log('parked     ' + (parked.length > 0 ? '' : 'none'))
  parked.forEach(b => console.log('           ' + b))
  if (t.items.length > 0)
    console.log('items      ' + t.items.join(' '))
  if (t.rounds.length > 0)
    console.log('rounds     ' + t.rounds.join(' '))
  console.log('dirty      ' + (dirty.length > 0 ? 'yes (uncommitted work in the main checkout; outside claims)' : 'no'))
  runLines()

  if (ahead > 0)
    console.log('\nwarning: main is ' + ahead + ' commit(s) ahead of the last record.')
  if (ahead > 0)
    console.log('If that is a round, it was merged without a record: doc/Loop.md,')
  if (ahead > 0)
    console.log('"Working on a moving main".')

  return 0
}

// How many lane worktrees the rig provisions. One place, because `lanes-up`
// creates them and `pick --claim` asks which are free; a drift between the two
// would either skip a lane or ask about one that never exists.
function laneCount
() {
  return 3
}

// Never reset a branch with unmerged commits: a `reset --hard main` on a
// parked or in-flight lane silently discards its commit, which is the exact
// mistake the park-not-reset rule exists for.
// `--prune` drops the worktree registrations whose directory is gone. It is not
// the default, and must not be: a registration whose directory this container
// cannot see may be a live worktree in another namespace, which is the same rule
// `laneUp` follows. Only the operator knows which roots are gone, so this says
// what it dropped and leaves the decision to them.
function pruneStale
() {
  let stale

  stale = staleWorktrees()
  if (stale.length == 0)
    return 0
  stale.forEach(p => console.log('prune    ' + p))
  git(root, 'worktree', 'prune')
  return 0
}

function lanesUp
() {
  let tip, n

  if (flag('--prune'))
    pruneStale()

  tip = git(root, 'rev-parse', 'main')
  n = 0

  while (n < laneCount()) {
    let wt

    n += 1
    wt = Path.join(laneRoot(), 'bred-a' + n)
    if (laneUp(n) == 0)
      console.log('a' + n + '  skipped  ' + wt + '  (registered, not visible here)')
    else
      console.log('a' + n + '  ' + tryGit(wt, 'log', '-1', '--format=%h %s'))
  }

  console.log('')
  console.log('main is ' + tip + '; a lane behind it is rebased by the round step.')
  return 0
}

// Provision one lane worktree on its branch, or bring a merged clean one up to
// main. `lanesUp` is the operator's command and does this for all three; the
// pick needs the same thing for one lane, because a worker's container has its
// own, empty worktree root (`bin/codesh` mints a fresh workspace per container)
// and nothing else in the worker rig provisions it. Returns 0 when the lane is
// registered in a namespace this container cannot see, so it must not be added
// over; 1 when the lane is here.
function laneUp
(n) {
  let br, claim, known, registered, wt

  wt = Path.join(laneRoot(), 'bred-a' + n)
  br = 'agent/bred-' + workspace() + '-a' + n
  known = revParse(root, br)
  registered = worktreePaths().includes(wt)
  claim = registered ? liveLaneClaim('a' + n) : 0

  // A registered worktree this container cannot see may be a live worktree in
  // another namespace. Never prune it and never add over it.
  if (registered && (exists(wt) == 0))
    return 0

  // A lane with a live claim is somebody's item. `bringUp` only resets a clean
  // tree, but "clean" is a moment: a worker that has not written its test yet is
  // handed a lane it expects to stay at main, and a reset under it either loses
  // that edit or puts the lane behind the commit it is about to make. A read is
  // much cheaper than a lost turn, so the operator's command leaves it alone and
  // says why.
  if (claim) {
    console.log('a' + n + '  kept     ' + br + '  (live claim on ' + claim.id + ')')
    return 1
  }

  if ((known == 0) || (registered == 0))
    addLaneWorktree(br, known, wt)

  bringUp(wt, br, known, n)
  Merge.provision(root, wt)
  return 1
}

// Add the worktree a lane needs. A peer pick can create the same lane between
// the check and this add, so a failure is only real when the path is still
// missing afterwards: the caller's claim/dirty questions then decide whether the
// lane can be handed out.
function addLaneWorktree
(br, known, wt) {
  let err

  try {
    if (known == 0)
      git(root, 'worktree', 'add', '-b', br, wt, 'main')
    else
      git(root, 'worktree', 'add', wt, br)
  }
  catch (e) {
    err = e
  }
  if (err && (exists(wt) == 0))
    throw err
}

// Clean means no output, not exit status: `git status` succeeds either way.
// The provisioning links are excluded, since a dangling link is not work.
function cleanTree
(wt) {
  let dirt

  dirt = laneDirt(wt)
  return (dirt.known && (dirt.paths.length == 0)) ? 1 : 0
}

// Reset to main only when that cannot lose a commit: the branch must already
// be an ancestor of main, and the tree must be clean.
//
// A branch ahead of main is kept, because an unmerged commit may be the whole
// fix. There is one shape where keeping it strands the lane for good: the commit
// names a row that can never be picked again (`rowUnpickable`), so no pick can
// hand the lane out and `merge` refuses without a live claim on that row. `carry`
// records the commit and this function kept the branch, and no other command
// clears it -- the lane was out for the rest of the run (th14). So park that
// branch the way a failed merge parks one: rename it to `<branch>-r<round>-aborted`
// so the commit stays reachable by name, and reset the lane to main so the next
// worker can use it. Never a plain reset: the park is what keeps the work, and a
// rename is free of the branch another worker may be reading.
function bringUp
(wt, br, known, lane) {
  let merged, clean, ahead, why

  if (known == 0)
    return
  merged = ok(root, 'merge-base', '--is-ancestor', br, 'main')
  clean = cleanTree(wt)

  if (merged && clean)
    return git(wt, 'reset', '--hard', '--quiet', 'main')
  if (merged)
    return console.log('a' + lane + '  kept     ' + br + '  (dirty tree; not reset)')
  ahead = laneAhead(wt, br, lane)
  why = rowUnpickable(ahead.item)
  if (why == 0)
    return console.log('a' + lane + '  kept     ' + br + '  (unmerged commits; not reset)')
  return parkLane(wt, br, lane, ahead.item, why)
}

// Why the row a stranded commit names can never be picked again, so nothing can
// ever take that commit off the branch. `done` means its work landed by another
// path; `retracted` means the row itself says the work must not land (see
// `retract`). A `next` row is not dispatchable today but may be promoted, and its
// commit is still the work that row needs, so it is kept. An id the queue has
// never heard of is the orphan case `pick` refuses, which has its own rule and
// must not silently start parking branches here.
//
// The answer is the reason word rather than 1, so a park can say which of the two
// it was; 0 means the row is still somebody's work.
function rowUnpickable
(id) {
  let item

  item = loadQueue().items.filter(x => x.id == id)[ 0 ]
  if (item == undefined)
    return 0
  if (item.status == 'done')
    return 'done'
  if (item.retracted)
    return 'retracted'
  return 0
}

// Park a lane whose stranded commit names a row nobody can pick again, and bring
// the lane back to main. The branch is renamed rather than deleted, so the work
// is still on a named branch and `status` lists it with the other aborted ones.
function parkLane
(wt, br, lane, item, why) {
  let aborted, n

  aborted = br + '-r0-aborted'
  n = 2
  while (revParse(root, aborted))
    aborted = br + '-r0-aborted-' + (n += 1)
  git(wt, 'branch', '-m', br, aborted)
  git(wt, 'checkout', '-q', '-B', br, 'main')
  console.log('a' + lane + '  parked   ' + br + '  (' + aborted + '; ' + item +
              ' is ' + (why || 'done') + ')')
}

function queueFile
() {
  return Path.join(root, 'doc', 'loop', 'queue.json')
}

function loadQueue
() {
  return Queue.load(queueFile())
}

// Why a claim is live is the thing a bare count hid: a count cannot tell a
// worker holding an item from a lease nobody will ever release.
// The run's own state, read from out/loop/ inside the repo rather than the
// session's worktree root: `bin/codesh` mints a fresh root per container, so a
// worker's heartbeat written there is invisible to an agent in another
// container. This is the half of "how is the run doing" that crosses containers;
// the queue crosses in git and the claims stay in the root because a lease names
// a pid.
// Ask the running supervisor to stop starting workers and leave once the ones
// running finish their items.
//
// A file, not a signal: the rig is usually started with `setsid` from a shell the
// person has since closed, so there is no terminal to send a signal from and no
// reliably discoverable pid. `out/loop/` is in the checkout, which every container
// and the host share, so the request reaches the supervisor wherever it is.
//
// The supervisor notices it on the pass after its next worker exits, and removes
// the file when the drain is honoured. `--cancel` withdraws the request before
// that happens, for a drain asked for by mistake.
function drainCmd
() {
  let file, sup, now, running

  file = Path.join(RunState.dir(root), 'drain')
  if (args.includes('--cancel')) {
    try {
      Fs.unlinkSync(file)
    }
    catch {
      return console.log('drain      no request to cancel')
    }
    return console.log('drain      request cancelled')
  }

  sup = RunState.all(root).filter(j => j.job == 'supervisor')[ 0 ]
  now = Date.now()
  if ((sup == undefined) || (RunState.live(sup, now, 300000) == 0))
    return console.log('drain      no live rig in this checkout; nothing to ask')

  Fs.mkdirSync(RunState.dir(root), { recursive: true })
  Fs.writeFileSync(file, new Date().toISOString() + '\n')
  RunState.log(root, { event: 'drain-requested' })
  running = sup.running || 0
  if (running == 0)
    return console.log('drain      asked; no worker is running, so it stops on its next pass')
  return console.log('drain      asked; waiting for ' + running + ' worker(s) to finish')
}

// Whether the run currently in the log is draining: the last `drain` event with no
// `stopped` after it. The log is the only state a reader in another container can
// see, and a drain in progress must not look like an ordinary run.
function draining
() {
  let events

  events = RunState.lines(root, 50).filter(e => ((e.event == 'drain') || (e.event == 'stopped')))
  return (events.length > 0) && (events[ events.length - 1 ].event == 'drain') ? 1 : 0
}

// A moment, not an age: `status` already prints ages where they help, and a run
// record read weeks later needs the date, not "844549s ago".
function stampOf
(at) {
  let t

  t = Date.parse(at || '')
  if (Number.isNaN(t))
    return 'at an unrecorded time'
  return new Date(t).toISOString().slice(0, 16).replace('T', ' ') + 'Z'
}

// Days past two, because "235h52m ago" is a number nobody converts in their head.
function agoOf
(ms) {
  let days

  days = Math.floor(ms / 86400000)
  return days >= 2 ? days + 'd' : Clock.duration(ms)
}

function runLines
() {
  let jobs, now, sup, workers

  jobs = RunState.all(root)
  now = Date.now()
  sup = jobs.filter(j => j.job == 'supervisor')[ 0 ]
  workers = jobs.filter(j => (j.job == 'supervisor') == 0)

  if ((jobs.length == 0) && (RunState.lines(root, 1).length == 0)) {
    console.log('run        none (no out/loop in this checkout)')
    return 0
  }

  if (sup == undefined)
    console.log('run        none (no supervisor record in out/loop)')
  else {
    let age

    age = RunState.age(sup, now)
    // A supervisor line plus a worker table is what a *live* rig looks like, so
    // a record that old printed that way reads as a run at a glance -- and the
    // run a session's first `status` describes is the one nobody is running.
    // Past an hour, say when it stopped in one line and where its log is.
    if ((RunState.live(sup, now, 300000) == 0) && (age > 3600000)) {
      console.log('run        none; last supervisor ' + (sup.step || 'gone') + ' ' + stampOf(sup.at) +
                  ' (' + agoOf(age) + ' ago), ' + (sup.workers || '?') + ' worker(s)' +
                  (sup.why ? ', ' + sup.why : ''))
      console.log('log        ' + Path.join(RunState.dir(root), 'log.jsonl'))
      return 0
    }
    console.log('supervisor ' + (RunState.live(sup, now, 300000) ? 'alive' : 'STALE') +
                '  ' + Math.round(age / 1000) + 's ago' +
                '  ' + (sup.workers || '?') + ' worker(s)' +
                (draining() ? '  DRAINING' : '') +
                (sup.until ? ', until ' + sup.until : ''))
  }

  console.log('workers    ' + (workers.length == 0 ? 'none' : ''))
  workers.forEach(w => console.log('           ' + w.job + '  ' +
                                    (RunState.live(w, now) ? 'up  ' : 'gone') + '  ' +
                                    Math.round(RunState.age(w, now) / 1000) + 's  ' +
                                    (w.item || '-') + '  ' + (w.step || '')))

  RunState.lines(root, 8).forEach(e => console.log('log        ' + (e.ts || '').slice(11, 19) + '  ' +
                                                    (e.event || '?') + (e.item ? '  ' + e.item : '') +
                                                    (e.text ? '  ' + e.text : '')))
  return 0
}

function clockJson
() {
  let b

  b = clockBudget()
  return (b == 0) ? 0 : b
}

// `status --json` for an agent that wants to reason rather than read a screen.
function statusJson
() {
  let q, jobs, now

  q = loadQueue()
  jobs = RunState.all(root)
  now = Date.now()
  return { root,
           main: git(root, 'log', '-1', '--format=%h %s', 'main'),
           state: RunState.dir(root),
           scratch: loopDir,
           verify: verifyInfo(),
           clock: clockJson(),
           queue: Queue.rows(q),
           // One place decides what counts as work, so the machine-readable
           // counts and the `queue` line cannot disagree about a retired row.
           counts: queueCounts(),
           claims: Claims.list(loopDir),
           supervisor: jobs.filter(j => j.job == 'supervisor')
                           .map(j => Object.assign({}, j, { live: RunState.live(j, now, 300000),
                                                            ageMs: RunState.age(j, now) }))[ 0 ] || 0,
           workers: jobs.filter(j => (j.job == 'supervisor') == 0)
                        .map(j => Object.assign({}, j, { live: RunState.live(j, now),
                                                         ageMs: RunState.age(j, now) })),
           log: RunState.lines(root, 40) }
}

function claimsSummary
() {
  let claims

  claims = Claims.list(loopDir)
  if (claims.length == 0)
    return '0'
  return claims.length + '  ' + claims.map(c => c.id + ' (' + holderOf(c) + ')').join(', ')
}

// One appended line per landed item. Appends with O_APPEND do not conflict, so
// workers never contend for it, and it is the record of what actually happened —
// `settle` derives the queue from it. `already` is carried because a line that
// claimed a merge that did not happen would be a record that lies.
function mergesFile
() {
  return Path.join(root, 'doc', 'loop', 'merges.jsonl')
}

function readMerges
() {
  let text

  try {
    text = Fs.readFileSync(mergesFile(), 'utf8')
  }
  catch {
    return []
  }
  return lines(text).map(l => {
                           try {
                             return JSON.parse(l)
                           }
                           catch {
                             return 0
                           }
                         }).filter(r => r)
}

// The ids the log records as merged. `pick` needs these because a row stays
// `ready` from its merge until `settle` derives the queue from the log, so the
// queue alone says there is work that is already on main.
function landedIds
() {
  return readMerges().map(r => r.id)
}

function countStatuses
(items) {
  let counts, i

  counts = {}
  i = 0

  while (i < items.length) {
    let item, key

    item = items[ i ]
    // `Queue.keyOf` is the one answer for what a row is read as: a landed row
    // is done even with a withdrawal note on it (ch225 was filed on a leased
    // lane, refiled, and landed), and a withdrawal is retired however it was
    // spelled -- the status now, the field or the notes prefix from before.
    key = Queue.keyOf(item)
    counts[ key ] = (counts[ key ] || 0) + 1
    i += 1
  }

  return counts
}

function queueCounts
() {
  let q

  try {
    q = loadQueue()
  }
  catch {
    return {}
  }
  return countStatuses(q.items)
}

// Whether the queue has rows to dispatch but none carrying a proof. That is the
// normal shape of a supervisor run -- triage writes the failing test, and the
// lanes borrow from `next` until it does -- but it is also the shape of a rig
// whose triage has stopped, and the two look identical from the counts alone.
// A first unattended night sat at `ready 0, next 8..15` for nine hours, so say it
// once rather than leave the reader to work out which one it is.
function queueDry
() {
  let counts

  counts = queueCounts()
  return ((counts.ready || 0) == 0) && ((counts.next || 0) > 0) ? 1 : 0
}

// No open row at all: not a starved triage (the line above) but a rig with
// nothing to hand out, which idles until somebody supplies work. The status line
// below names the two sources that are not the queue.
function queueEmpty
() {
  let counts

  counts = queueCounts()
  return ((counts.ready || 0) == 0) && ((counts.next || 0) == 0) &&
         ((counts.triage || 0) == 0) ? 1 : 0
}

function queueSummary
() {
  let counts

  counts = queueCounts()
  if (Object.keys(counts).length == 0)
    return 'missing ' + queueFile()

  return 'ready ' + (counts.ready || 0) + ', next ' + (counts.next || 0) +
         ', triage ' + (counts.triage || 0) + ', in-round ' + (counts[ 'in-round' ] || 0) +
         ', done ' + (counts.done || 0) + ', retired ' + (counts.retired || 0)
}

function dirtyPaths
() {
  return lines(git(root, 'status', '--porcelain')).map(p => p.slice(3).split(' -> ').pop())
}

// A commit this loop made. Its files are not "hot": the rule exists for work
// somebody else may be in the middle of.
//
// Two spellings, because the loop lands two ways. Every `merge`, `round`, `file`,
// `note` and `hunt` commit carries a `Loop-*` trailer; a hand landing during a run
// carries none, and on 2026-12-14 two of those (b83cc53c, 0fdd2471) made
// bin/loop.mjs and test/loop.mjs read as somebody else's work, so `pick` skipped
// every row on them for two hours. Every loop commit already starts `loop: `,
// hand-landed or not, so that is the second spelling.
function isOurs
(rev) {
  let body

  body = git(root, 'log', '-1', '--format=%B', rev)
  return /^Loop-(item|round|verify|file|hunt): /m.test(body) || /^loop: /m.test(body)
}

// `--hot 0` disables it. Until every lane commit carries a `Loop-item:`
// trailer, this loop's own recent commits look like somebody else's work, so
// the filter says everything is hot; the escape is honest about that.
function hotInfo
(minutes) {
  let out, blocks, i, ours, files

  if (minutes <= 0)
    return { files: [], ours: 0, total: 0 }
  out = git(root, 'log', '--since=' + minutes + ' minutes ago', '--name-only', '--format=%x1e%h', 'main')
  blocks = out.split('\x1e').filter(b => b.trim().length > 0)
  files = []
  ours = 0
  i = 0

  while (i < blocks.length) {
    let rev, names

    rev = lines(blocks[ i ])[ 0 ]
    names = lines(blocks[ i ]).slice(1)
    if (isOurs(rev))
      ours += 1
    else
      files = files.concat(names)
    i += 1
  }

  return { files, ours, total: blocks.length }
}

// One place decides what is dispatchable, so `pick` and `round` cannot
// disagree about it.
function choose
(n, minutes, queue, laneOpts) {
  let info, hot, area, opts

  minutes = minutes == undefined ? 120 : minutes
  info = hotInfo(minutes)
  hot = info.files

  // Before the first lane commit carries a trailer, every recent commit looks
  // like somebody else's work. Saying "nothing dispatchable" then would be a
  // lie: say what is happening and filter nothing.
  if ((info.total > 0) && (info.ours == 0)) {
    hot = []
    console.log('hot: no loop trailers in the last ' + minutes + ' minutes, not filtering')
  }

  area = option('--area')
  opts = { n,
           area,
           triage: flag('--triage'),
           dirty: dirtyPaths(),
           hot,
           // A landed item is not work, however its row reads. The log is the
           // truth between a merge and the settle that derives the queue from
           // it, and `pick` reads the queue -- so without this it re-offers what
           // is already on main, and the row's files stay reserved against rows
           // that are real (p59 starved a1's `js/man-parse.mjs` that way).
           landed: landedIds() }
  // Only the claim path knows which lanes are free, and only it needs the
  // queue to know: a row on a lane it cannot hand out must not reserve its files.
  if (laneOpts) {
    opts.lanes = laneOpts.lanes
    opts.laneWhy = laneOpts.laneWhy
  }
  return dedupeLanes(Queue.pick(queue || loadQueue(), opts))
}

// One lane is one worktree and one branch. Two items on one lane would share
// both, and `round` would treat the second branch as already merged and skip
// its gate, so `pick` never proposes it.
function dedupeLanes
(res) {
  let i, keep, lanes

  keep = []
  lanes = []
  i = 0

  while (i < res.picked.length) {
    let item

    item = res.picked[ i ]
    if (lanes.includes(item.lane))
      res.skipped.push({ id: item.id, why: 'lane ' + item.lane + ' already taken this round' })
    else
      takeLane(lanes, keep, item)
    i += 1
  }

  res.picked = keep
  return res
}

function takeLane
(lanes, keep, item) {
  lanes.push(item.lane)
  keep.push(item)
}

// `--items` is the scheduler's choice, so it is checked rather than filtered:
// a round that names one lane twice is a dispatch mistake, not a preference.
function uniqueLanes
(lanes) {
  let i, seen

  seen = []
  i = 0

  while (i < lanes.length) {
    if (seen.includes(lanes[ i ].lane))
      return 0
    seen.push(lanes[ i ].lane)
    i += 1
  }

  return 1
}

function pickCmd
() {
  let res, n, minutes, q

  n = Number(option('--n') || 3)
  minutes = option('--hot')
  q = loadQueue()

  if (flag('--claim'))
    return pickClaim(q)

  res = choose(n, minutes == undefined ? 120 : Number(minutes), q)

  res.picked.forEach(item => console.log(item.id + '  ' + item.lane + '  ' + item.title.slice(0, 90)))
  if (res.picked.length == 0) {
    let counts, area

    // A bare "nothing dispatchable" cannot be told from "the queue is empty"
    // when the rows are all `next`: `pick` opens only `ready`. Say which counts
    // produced the answer, scoped to --area like the pick itself.
    area = option('--area')
    counts = countStatuses(q.items.filter(item => (area == undefined) || (item.area == area)))
    console.log('nothing dispatchable: ready ' + (counts.ready || 0) +
                ', next ' + (counts.next || 0) + ', triage ' + (counts.triage || 0) +
                ' (--triage hands out `next` and `triage` rows)')
  }
  if (res.skipped.length == 0)
    return 0
  console.log('')
  res.skipped.forEach(s => console.log('skip  ' + s.id + '  ' + s.why + overlapNote(q, res.picked, s.id)))
  return 0
}

// Whether a recorded carry still points at something. A `commit` is there while
// its tip resolves and is not yet an ancestor of `main`; a `stashed` one while its
// `carry/...` ref resolves. Anything else is stale and must not be announced.
//
// `--is-ancestor` *exits nonzero* when the answer is no, so `tryGit` returns 0 for
// both "not an ancestor" and "the command failed" -- asking it and negating the
// result reads a live carry as stale, which is how announcing one silently
// stopped working. Ask the plain question instead: does `main..tip` have commits?
function carryAlive
(c, lane) {
  let wt

  wt = Path.join(laneRoot(), 'bred-' + String(lane))
  if (c.kind == 'commit')
    return (Number(tryGit(wt, 'rev-list', '--count', 'main..' + c.tip) || 0) > 0) ? 1 : 0
  return tryGit(wt, 'rev-parse', '--verify', '--quiet', c.ref) ? 1 : 0
}

// What the previous attempt on this lane left behind, so the worker adopts it
// rather than starting from scratch and then blaming itself for the diff.
//
// A carried commit is real work with a real proof run behind it and may already be
// the whole fix: the worker's job is to check it, not to redo it. A carried stash
// is uncommitted work -- look before deciding, and drop it only on purpose.
function sayCarry
(lane) {
  let c, all

  all = readCarry()
  c = all[ lane ]
  if (c == undefined)
    return
  // A carry describes a moment, not a lane for ever. Nothing used to clear it, so
  // an entry survived its work landing and the next worker was told to verify a
  // commit that no longer existed -- worse than silence, because it sends them
  // looking. Announce it once, to the worker that inherits the lane, then drop it.
  // A worker that does not finish writes a fresh one.
  delete all[ lane ]
  writeCarry(all)
  if ((carryAlive(c, lane) == 1) == 0)
    return
  if (c.kind == 'commit') {
    console.log('carry    a previous attempt left commit ' + String(c.tip).slice(0, 8) +
                (c.item ? ' for ' + c.item : '') + ' on this branch.')
    console.log('         It is unmerged work, not yours: verify it, then finish it (merge it)')
    console.log('         or reset it and say why. Do not ignore it, and do not redo it blind.')
  }
  else {
    console.log('carry    a previous attempt left uncommitted work in stash ' + c.ref + '.')
    console.log('         Inspect it (`git stash show -p`), use what is right, drop the rest.')
  }
  if (c.note)
    console.log('         last it said: ' + c.note)
}

// `pick --claim` is the worker's first step: choose one item, lease its lane, and
// print the worktree to work in. It is the only atomic part of the rig, because
// two workers must not take one item or one lane worktree.
//
// Exit codes are the supervisor's only signal: 0 took an item, 2 nothing
// available (not an error), 1 something is wrong.
// The lease is the lock, so this writes no queue status: a claim refuses a
// second claim on the item (EEXIST) and marks its lane busy, which is what
// stops two workers taking one thing. Writing `in-round` here would dirty
// doc/loop/queue.json in the canonical checkout and make `land` refuse the very
// merge the item was claimed for.
// The pid a claim can name, or undefined.
//
// A supervisor knows the pid of the worker it spawned and writes it to
// `out/loop/worker-<n>.pid`; the worker passes its number in `LOOP_WORKER`, so
// `pick` can name the process that will outlive this call. That makes the lease
// end when the worker does: without it, a killed worker holds its lane and its
// item out of `pick` for the whole ttl, which an unattended rig reads as "busy"
// for an hour.
//
// That is not, however, how a worker of the process rig reaches `pick`. The
// server runs every agent in one process, so neither `LOOP_WORKER` nor
// `LOOP_WORKER_PID` is in the agent's environment -- the tool call's pid is the
// server's, not the worker's. The identity it does have is its session, and the
// supervisor pairs that session with the pid it spawned in the slot's heartbeat.
// So `pick` names a pid by three roads and skips none of them: the pid the
// supervisor exported, the pid file `LOOP_WORKER` names, and the pid of this
// session. Without the last, every lease a process-rig worker wrote named no
// holder at all and its lane stayed busy for the whole ttl (th39).
function pidFromFile
(n) {
  let text, pid

  if (Number.isInteger(n) == 0)
    return undefined
  try {
    text = Fs.readFileSync(Path.join(root, 'out', 'loop', 'worker-' + n + '.pid'), 'utf8')
  }
  catch {
    return undefined
  }
  pid = Number(text.trim())
  return Number.isInteger(pid) && (pid > 0) ? pid : undefined
}

// The process the supervisor started for a session: a slot's heartbeat names the
// session running in it, and the slot's pid file names the process. A slot whose
// heartbeat names another session (or none, after it exited) is not this one.
// A pid the OS has since reused reads as live, which is the same bound the lease
// already carries: its expiry.
function pidForSession
(sessionID) {
  let dir, names, i

  if ((sessionID == undefined) || (sessionID == ''))
    return undefined
  dir = Path.join(root, 'out', 'loop')
  try {
    names = Fs.readdirSync(dir).filter(name => /^worker-\d+\.json$/.test(name))
  }
  catch {
    return undefined
  }
  i = 0
  while (i < names.length) {
    let rec, n

    n = Number(names[ i ].replace(/^worker-/, '').replace(/\.json$/, ''))
    try {
      rec = JSON.parse(Fs.readFileSync(Path.join(dir, names[ i ]), 'utf8'))
    }
    catch {
      rec = undefined
    }
    if ((rec == undefined) == 0 && (rec.sessionID == sessionID))
      return pidFromFile(n)
    i += 1
  }
  return undefined
}

function workerPid
() {
  let pid

  pid = Number(process.env.LOOP_WORKER_PID)
  if (Number.isInteger(pid) && (pid > 0))
    return pid
  return pidFromFile(Number(process.env.LOOP_WORKER)) || pidForSession(process.env.OPENCODE_SESSION_ID)
}

// A lease is live when its holder is: the pid it names, or the pid of the session
// it names, which the supervisor's records can answer.
function liveClaim
(claim) {
  return Claims.live(claim, { pidFor: rec => pidForSession(rec.sessionID) })
}

function pickClaim
(q) {
  let i, picked, reserved, res, ttl, lanes, laneWhy, n, free, reaped, area, filed, named

  ttl = Number(option('--ttl') || 60)
  // A dead lease is dry rot: `live()` already says it is dead, so `laneFree`
  // calls the lane free, and then `Claims.claim` refuses on the file the dead
  // lease left behind (`EEXIST`) -- so the row on that lane can never be taken
  // again. Nothing reaps it: `reap` is a command, and neither this path, the
  // supervisor nor the prompt rig runs it, so doc/Loop-workers.md's "its lease
  // expires, reap returns the row to ready" described a step no command ran.
  // Reaping here is the admission path's own answer, and it is global on
  // purpose: a dead lease blocks whichever lane holds it, and this is the one
  // command every worker runs first. The default max age is kept, so a lease
  // from another host is bounded exactly as `reap` bounds it.
  //
  // A lease is only removed when `live()` says it is dead -- the same answer
  // `laneFree` and `status` use -- so a peer that is genuinely working keeps
  // its lane. The line names the holder it had, so a reap is not silent.
  //
  // The resolver is what makes a lease that names only a session (which is every
  // lease a worker of the process rig wrote before this) die with its worker
  // instead of sitting on the lane for the whole ttl.
  reaped = Claims.reap(loopDir, { pidFor: rec => pidForSession(rec.sessionID) })
  reaped.removed.forEach(c => console.log('reaped   ' + c.id + '  lane ' + (c.lane || '?') +
                                         '  (dead lease, ' + holderOf(c) + ')'))
  // Which lanes can be handed a worker right now, and why each other lane
  // cannot. The picker needs this *before* it decides overlaps: a row on a lane
  // that is claimed or dirty cannot be dispatched, so it must not reserve its
  // files and hide the same file's work on a free lane. Without it the scan
  // drops a ready row as "overlap" because a row on the busy lane got there
  // first, and `pick --claim` exits 2 with work queued on an idle lane.
  //
  // A lane holding unmerged work is not free, but it is not out either: the one
  // row that work names can still take it and finish it. Any other row on that
  // lane would be merged on top of a diff it did not write (lh3), so the queue
  // below keeps the owner row and drops the rest.
  lanes = []
  laneWhy = {}
  reserved = {}
  n = 1
  while (n <= laneCount()) {
    free = laneFree(n)
    // A lane worktree missing in this container is one nobody has provisioned
    // here, not a lane that cannot be used. `lanes-up` makes them, and nothing
    // in the worker rig runs it: the supervisor spawns and settles, and the
    // prompt only names `pick`. A worker whose container has a fresh worktree
    // root therefore skipped a1-a3 as "no worktree at" and exited 2 for the
    // whole run, which reads as an empty queue. Provision the lane, then ask the
    // same claim/dirty/stranded questions again.
    if ((free.free == 0) && free.missing) {
      try {
        laneUp(n)
        console.log('provisioned  lane a' + n)
      }
      catch (err) {
        // A failed provision leaves the lane out with its own reason; it must
        // not turn a pick with work on another lane into a crash.
        console.log('skip  lane a' + n + ': cannot provision it: ' + err.message)
      }
      free = laneFree(n)
    }
    if (free.free)
      lanes.push('a' + n)
    else if (free.owner) {
      lanes.push('a' + n)
      reserved[ 'a' + n ] = { owner: free.owner, why: free.why }
      // A lane holding unmerged work is out only when the row that work names
      // cannot take it: a done or `next` row is never picked, so no worker can
      // take the commit off the branch, and the lane is out until someone does.
      if (canTake(q, free.owner) == 0)
        laneWhy[ 'a' + n ] = free.why
    }
    else
      laneWhy[ 'a' + n ] = free.why
    n += 1
  }
  // What the queue held before the reserved-lane filter below. The answer for a
  // pick that returned no candidate has to name which state produced it -- an
  // empty queue, rows not eligible without --triage, or rows out with their
  // lanes -- and after the filter the last two are indistinguishable from the
  // first.
  area = option('--area')
  filed = countStatuses(q.items.filter(item => (area == undefined) || (item.area == area)))
  // The queue as the pick may see it: on a reserved lane, only its own row, so a
  // stranger is never handed a diff it did not write and the row that owns the
  // commit still finds its lane.
  q = Object.assign({}, q,
                    { items: q.items.filter(item => {
                                                let owner

                                                owner = reserved[ item.lane || 'a1' ]
                                                return (owner == undefined) ||
                                                  (item.id == owner.owner)
                                              }) })
  // A `pick --claim` takes ONE item, so `--n` does not bound this scan: `n` is
  // how many a worker would take, and a worker takes one. It must not bound the
  // *look* either, because a candidate can be refused for a reason that has
  // nothing to do with the queue -- its lane is leased by another worker, or a
  // crashed one left the worktree dirty. Stopping the scan at `--n 1` made
  // `pick` choose that one candidate, skip it, and exit 2 with the rest of the
  // queue ready on free lanes: an idle rig with work queued, which is the
  // failure this rig exists to remove.
  res = choose(Infinity,
               option('--hot') == undefined ? 120 : Number(option('--hot')), q,
               { lanes, laneWhy })
  picked = res.picked
  // Name the lanes the queue refused rather than every row on them: a busy lane
  // can hold a dozen rows, and the reason the reader needs is why the lane is
  // out, once. The rows themselves are still counted, so "nothing available"
  // stays honest.
  Object.keys(laneWhy).forEach(lane => console.log('skip  lane ' + lane + ': ' + laneWhy[ lane ]))
  i = 0

  while (i < picked.length) {
    let claim, item, lane

    item = picked[ i ]
    i += 1
    lane = item.lane || 'a1'
    // The lane was already checked when the set was built; re-check because a
    // concurrent claim can take it between the two reads, and the claim below
    // is what actually decides.
    free = laneFree(Number(String(lane).replace(/^a/, '')))
    // A lane handed out for unmerged work says so, so the worker knows to look
    // before it commits on top.
    if (reserved[ lane ])
      console.log('note     ' + reserved[ lane ].why)
    // A reserved lane: another worker may have taken it, but if it is still
    // ahead of main it is still only this item's.
    if ((free.free == 0) && ((free.owner == item.id) == 0)) {
      console.log('skip  ' + item.id + '  lane ' + lane + ': ' + free.why)
      continue
    }
    // A free lane that is behind main measures an old tree. ch342's first red
    // run reported five dead names because the lane predated the rule fix that
    // found the other two, and only fast-forwarding it before writing the pin
    // showed the truth. Bring the lane to main first; `bringUp` only resets a
    // merged, clean lane, so a lane holding unmerged work is left for its owner.
    if (free.free)
      bringUp(free.wt, free.branch, revParse(root, free.branch), Number(String(lane).replace(/^a/, '')))
    // A worker started by `bin/loop-run.mjs` has a supervisor that knows its
    // pid, and passes it in `LOOP_WORKER_PID`. Naming it makes the lease end
    // when the worker does: without it, a killed worker keeps its lane and its
    // item out of `pick` for the whole ttl, which an unattended rig reads as
    // "the lane is busy" for an hour. An agent has no such pid, so it stays on
    // the ttl -- which is why this is an addition and not a replacement.
    claim = Claims.claim(loopDir, item.id,
                         { lane,
                           branch: free.branch,
                           // The worker's own session id, so a supervisor can renew
                           // this exact lease and no other.
                           sessionID: process.env.OPENCODE_SESSION_ID,
                           pid: workerPid(),
                           host: Os.hostname(),
                           expires: new Date(Date.now() + (ttl * 60000)).toISOString() })
    if (claim.ok == 0) {
      console.log('skip  ' + item.id + '  lane ' + lane + ': ' + claim.err)
      continue
    }
    console.log('claimed  ' + item.id + '  lane ' + lane + '  (' + holderOf(claim.claim) + ')')
    console.log('worktree ' + free.wt)
    console.log('branch   ' + free.branch)
    console.log('files    ' + (item.files || []).join(' '))
    if (item.proof)
      console.log('proof    ' + item.proof)
    // A triage row has no proof to print, and printing nothing there reads as
    // "nothing to do" when the truth is "write the test and name it on your
    // commit", which is the only way this row can merge: the worker cannot
    // write the queue, so the trailer is the promotion path.
    else
      console.log('proof    none yet: write the failing test and name its command on\n' +
                  '         your commit as `Loop-proof: <cmd>`, or merge parks the row')
    sayCarry(lane)
    return 0
  }

  if (picked.length > 0) {
    console.error('loop: nothing available: every candidate lane is taken or dirty')
    return 2
  }
  // The pick returned no candidate and the reason for each one it dropped was
  // thrown away: only the lane refusals above were printed, and the answer read
  // "no ready item" even with a triage row on a free lane. A worker read that as
  // an empty queue, went to the supply step, and found the row it should have
  // taken still sitting there (th54). Print the pick's own reasons, as `pick`
  // does, and say the queue was not empty -- the lane lines above already name
  // each unavailable lane once.
  //
  // An empty queue is the other half, and it needs its own answer: with nothing
  // filed, "every candidate was skipped" names skips nobody made, and a worker
  // went looking for the row the pick had "skipped" (th55). The three states read
  // differently now -- nothing filed, rows filed but not dispatchable, and rows
  // the pick refused -- because each sends the reader somewhere else.
  if (((filed.ready || 0) + (filed.next || 0) + (filed.triage || 0)) == 0) {
    console.error('loop: nothing available: no open row ' +
                  '(ready 0, next 0, triage 0); supply is `try` and a hunt')
    return 2
  }
  named = res.skipped.filter(s => s.why.startsWith('lane ') == 0)
  named.forEach(s => console.log('skip  ' + s.id + '  ' + s.why + overlapNote(q, res.picked, s.id)))
  if (named.length == 0) {
    console.error('loop: nothing available: no dispatchable row ' +
                  '(ready ' + (filed.ready || 0) + ', next ' + (filed.next || 0) +
                  ', triage ' + (filed.triage || 0) + '); the lane lines above say why')
    return 2
  }
  console.error('loop: nothing available: every candidate was skipped')
  return 2
}

// Name the file, not just "overlap": the item's own set is what the reader
// needs to decide whether the queue row is wrong or the pick was.
function overlapNote
(q, picked, id) {
  let item, i

  item = q.items.filter(x => x.id == id)[ 0 ]
  if (item == undefined)
    return ''
  i = 0

  while (i < picked.length) {
    let hit

    hit = picked[ i ].files.filter(f => item.files.includes(f))
    if (hit.length > 0)
      return ' (' + hit[ 0 ] + ' with ' + picked[ i ].id + ')'
    i += 1
  }

  return ''
}

function claimCmd
() {
  let id, lane, branch, res, ttl, expires, pid

  id = args[ 1 ]
  if (id == undefined)
    return usage()
  lane = option('--lane') || 'a1'
  branch = option('--branch') || ('agent/bred-' + workspace() + '-' + lane)
  ttl = option('--ttl')
  pid = option('--pid')

  // A lease must name a holder that can be checked. This CLI cannot be one:
  // the process exits when the command returns, so recording its pid makes the
  // lease dead on arrival. An agent sets a ttl instead; a supervisor that
  // started the worker passes its pid.
  if ((ttl == undefined) && (pid == undefined)) {
    console.error('loop: claim wants --pid <pid> (a supervisor\'s worker) or --ttl <minutes>')
    console.error('      this process exits immediately, so its own pid cannot hold a lease')
    if (flag('--force') == 0)
      return 1
  }
  if (ttl == undefined)
    ttl = 120
  ttl = Number(ttl)
  if (Number.isFinite(ttl) == 0)
    return complain('--ttl must be a number of minutes, got ' + option('--ttl'))
  expires = ttl > 0 ? new Date(Date.now() + (ttl * 60000)).toISOString() : undefined
  if ((expires == undefined) && (pid == undefined))
    return complain('--ttl 0 leaves the lease with nothing that can expire it')
  if ((typeof pid == 'string') && (Number.isInteger(Number(pid)) == 0))
    return complain('--pid must be a process id, got ' + pid)
  res = Claims.claim(loopDir, id, { lane,
                                    branch,
                                    pid: pid == undefined ? undefined : Number(pid),
                                    host: Os.hostname(),
                                    expires })

  if (res.ok == 0) {
    console.error('loop: cannot claim ' + id + ': ' + res.err)
    return 1
  }
  console.log('claimed  ' + id + '  ' + branch + '  (' + holderOf(res.claim) + ')')
  return 0
}

function complain
(msg) {
  console.error('loop: ' + msg)
  return 1
}

// Why a lease is considered live is the thing `status` used to hide: a count
// cannot distinguish a worker holding an item from a lease nobody will release.
function holderOf
(claim) {
  if (claim == undefined)
    return 'no record'
  if (Number.isInteger(claim.pid))
    return 'pid ' + claim.pid
  if (claim.expires)
    return 'expires ' + claim.expires
  return 'no holder'
}

function releaseCmd
() {
  let id

  id = args[ 1 ]
  if (id == undefined)
    return usage()
  Claims.release(loopDir, id)
  console.log('released ' + id)
  return 0
}

function reapCmd
() {
  let res, hours

  hours = Number(option('--max-age') || 6)
  res = Claims.reap(loopDir, { maxAgeMs: hours * 60 * 60 * 1000,
                               pidFor: rec => pidForSession(rec.sessionID) })
  res.removed.forEach(c => console.log('reaped   ' + c.id + '  ' + (c.lane || '?')))
  console.log('reaped ' + res.removed.length + ', kept ' + res.kept.length)
  return 0
}

// The queue against git: its own schema, then whether each done hash exists
// and is on main, then whether a trailer names an item the queue still calls
// open. A pre-trailer round has no `Loop-item:`, so that is not a problem.
// The tables are generated, so a difference between the file and the JSON means
// somebody hand-edited the generated block or forgot to regenerate it.
function queueDrift
() {
  let file, text, start, end, close, block

  file = Path.join(root, 'doc', 'Loop-queue.md')
  close = '<!-- /loop:queue -->'
  try {
    text = Fs.readFileSync(file, 'utf8')
  }
  catch {
    return 0
  }
  start = text.indexOf('<!-- loop:queue -->')
  end = text.indexOf(close)
  if ((start < 0) || (end < 0))
    return 0
  block = text.slice(start + '<!-- loop:queue -->'.length, end).trim()
  return block == Queue.report(loadQueue()).trim() ? 0 : 1
}

// A done hash must be the commit that did the work, not any ancestor. Round 57
// marked an item done with a peer's grooming commit while the lane never
// merged; the hash was on main, so an ancestry check was happy. A trailer check
// is too strict for the rounds before the trailer convention, so the rule is
// the commit's own diff: it must touch at least one file the row owns. A batch
// commit touches its members' files, and an old absorbed row with no files is
// exempt.
//
// The same rule is asked before a merge records a hash, not only after `settle`:
// a row with no file set is exempt there too, which is why this is one function.
function hashOwns
(item, hash) {
  let files

  if ((item.files || []).length == 0)
    return 1
  try {
    files = lines(git(root, 'show', '--name-only', '--format=', hash))
  }
  catch {
    return 0
  }
  return files.some(f => item.files.includes(f)) ? 1 : 0
}

function checkHash
(item, problems, ref) {
  if (ok(root, 'cat-file', '-e', item.doneHash) == 0)
    return problems.push(item.id + ': done:' + item.doneHash + ' does not exist')
  if (ok(root, 'merge-base', '--is-ancestor', item.doneHash, ref) == 0)
    return problems.push(item.id + ': done:' + item.doneHash + ' is not on ' + ref)
  if (item.files.length == 0)
    return
  if (hashOwns(item, item.doneHash) == 0)
    problems.push(item.id + ': done:' + item.doneHash + ' does not touch the item files')
}

// `land` can rewrite the commit a merge recorded: `absorbDocOnly` rebases the
// integration branch when main gained a doc-only commit while the gate ran, so
// the hash in `merges.jsonl` is no longer on main even though its patch is. The
// record is the truth about what happened, so `settle` maps the hash to the
// commit that landed rather than leaving work that is on main looking lost --
// which is how five done rows came to read "not on main" on main itself.
//
// A rebase preserves the author date and the patch, and git keeps both exactly,
// so the two together name the landing. The hash's diff alone is not enough (two
// rows can carry the same fix) and the subject is not either (it is prose). The
// row's files are the third check: `check` rejects a hash that touches none of
// them anyway, so a twin that does not touch them is not this row's.
//
// Returns `hash` unchanged when it is already on main, the landed commit's short
// hash when it can be found, and 0 when neither.
function landedCommit
(item, hash) {
  let cands, date, i, want

  if ((hash == undefined) || (hash.length == 0))
    return 0
  // The common case first: a hash the queue already names and main already has.
  if (ok(root, 'merge-base', '--is-ancestor', hash, 'main'))
    return hash
  if (ok(root, 'cat-file', '-e', hash) == 0)
    return 0
  want = patchText(hash)
  if (want.length == 0)
    return 0
  date = git(root, 'log', '-1', '--format=%aI', hash)
  cands = lines(git(root, 'log', 'main', '--format=%H %aI'))
  i = 0
  while (i < cands.length) {
    let parts

    parts = cands[ i ].split(' ')
    if ((parts[ 1 ] == date) && (patchText(parts[ 0 ]) == want) && hashOwns(item, parts[ 0 ]))
      return parts[ 0 ].slice(0, 8)
    i += 1
  }
  return 0
}

function patchText
(hash) {
  try {
    return git(root, 'diff-tree', '-p', '--no-commit-id', '--root', hash)
  }
  catch {
    return ''
  }
}

function checkCmd
() {
  let q, problems, t, i, ref

  q = loadQueue()
  problems = Queue.check(q)
  t = trailers()
  i = 0
  ref = option('--ref') || 'main'

  while (i < q.items.length) {
    let item

    item = q.items[ i ]
    if (item.status == 'done' && item.doneHash)
      checkHash(item, problems, ref)
    else if (t.items.includes(item.id))
      problems.push(item.id + ': a Loop-item trailer exists but the queue says ' + item.status)
    i += 1
  }

  if (queueDrift())
    problems.push('doc/Loop-queue.md does not match queue.json: run bin/loop.mjs report --write')

  problems.forEach(p => console.log('problem  ' + p))
  console.log(problems.length + ' problem(s); ' + q.items.length + ' item(s)')
  return problems.length > 0 ? 1 : 0
}

function reportCmd
() {
  let q

  q = loadQueue()

  if (flag('--write') == 0) {
    console.log(Queue.report(q))
    return 0
  }
  if (writeQueueView(q) == 0) {
    console.error('loop: no <!-- loop:queue --> markers in doc/Loop-queue.md')
    return 1
  }
  return 0
}

// Regenerate the generated block in doc/Loop-queue.md. A missing file or missing
// markers is a skipped view (a fresh checkout, a test fixture), not a failed
// queue write.
function writeQueueView
(q) {
  let block, file, text

  file = Path.join(root, 'doc', 'Loop-queue.md')
  try {
    text = Fs.readFileSync(file, 'utf8')
  }
  catch {
    return 0
  }
  if ((text.includes('<!-- loop:queue -->') == 0) || (text.includes('<!-- /loop:queue -->') == 0))
    return 0
  block = Queue.report(q)
  Fs.writeFileSync(file, replaceBlock(text, block))
  console.log('wrote    ' + file)
  return 1
}

function replaceBlock
(text, block) {
  let start, end, close

  close = '<!-- /loop:queue -->'
  start = text.indexOf('<!-- loop:queue -->')
  end = text.indexOf(close)
  if ((start < 0) || (end < 0)) {
    console.error('loop: no <!-- loop:queue --> markers in the file')
    return text
  }
  return text.slice(0, start) + '<!-- loop:queue -->\n' + block + '\n' + close + text.slice(end + close.length)
}

// Apply a helper's row proposals. The helper reads the code and proves the
// test; the scheduler is the queue's only writer, so it runs this rather than
// editing the JSON. Existing rows are updated in place, a new row needs
// "new": 1 with an id that is not taken, and `done` belongs to `mark`.
function applyCmd
() {
  let file, text, batch

  // A queue write must happen in the canonical checkout: `root` resolves from
  // the script, so from a lane this would edit the lane's queue and leave main's
  // untouched -- silently. Same trap `merge` refuses for.
  if (canonical() == 0) {
    console.error('loop: apply runs from the main checkout; the lanes have their own worktrees')
    return 1
  }

  file = args[ 1 ]
  if (file == undefined)
    return applyUsage()
  try {
    text = Fs.readFileSync(file, 'utf8')
  }
  catch (e) {
    console.error('loop: cannot read ' + file + ': ' + e.message)
    return 1
  }
  try {
    batch = JSON.parse(text)
  }
  catch (e) {
    console.error('loop: ' + file + ' is not JSON: ' + e.message)
    return 1
  }
  if (Array.isArray(batch.items) == 0) {
    console.error('loop: ' + file + ' must be { "items": [ ... ] }')
    return 1
  }

  acquireQueueLock()
  try {
    let q, changes, problems, i

    q = loadQueue()
    changes = []
    problems = []
    i = 0

    while (i < batch.items.length) {
      problems = problems.concat(applyRow(q, batch.items[ i ], changes))
      i += 1
    }

    problems = problems.concat(Queue.check(q))
    if (problems.length > 0) {
      problems.forEach(p => console.error('loop: ' + p))
      console.error('loop: nothing written (' + problems.length + ' problem(s))')
      return 1
    }

    commitQueue(q, 'loop: apply ' + changes.length + (changes.length == 1 ? ' row' : ' rows'))
    changes.forEach(c => console.log('applied  ' + c))
    return 0
  }
  finally {
    releaseQueueLock()
  }
}

// One proposal: validate its shape, find or create the row, apply the fields,
// then the row's own rules. Returns problems; the caller writes nothing until
// every proposal in the batch has passed.
function applyRow
(q, proposal, changes) {
  let problems, keys, item

  problems = []
  if ((typeof proposal == 'object') == 0)
    return [ 'a proposal is not an object' ]
  if ((typeof proposal.id == 'string') == 0 || proposal.id.length == 0)
    return [ 'a proposal has no id' ]

  keys = Object.keys(proposal).filter(k => (k == 'id' || k == 'new' || applyFields.includes(k)) == 0)
  keys.forEach(k => problems.push(proposal.id + ': unknown field ' + k))
  if (problems.length > 0)
    return problems

  item = q.items.find(x => x.id == proposal.id)
  if (item == undefined) {
    if ((proposal.new == 1) == 0)
      return [ proposal.id + ': no such row (add "new": 1 to create it)' ]
    item = { id: proposal.id }
    q.items.push(item)
  }
  else if (proposal.new == 1)
    return [ proposal.id + ': row exists; drop "new"' ]
  else if (item.status == 'done')
    return [ proposal.id + ': done rows stay closed; file a new row' ]
  else if (item.status == 'in-round')
    return [ proposal.id + ': a round owns it; release it first' ]

  applyFields.forEach(k => {
                        if (proposal[ k ] == undefined)
                          return
                        item[ k ] = proposal[ k ]
                      })

  if ((item.lane || '').length == 0)
    problems.push(item.id + ': no lane')
  if (item.status == 'ready' && ((item.proof || '').length == 0))
    problems.push(item.id + ': ready without a proof')
  if (item.status == 'done')
    problems.push(item.id + ': done belongs to mark')
  if (item.status == 'in-round')
    problems.push(item.id + ': in-round belongs to the dispatch')
  if (problems.length == 0)
    changes.push(item.id + '  ' + item.status)
  return problems
}

function applyUsage
() {
  console.error('loop: usage: bin/loop.mjs apply <proposals.json>')
  console.error('       the file is { "items": [ { "id": "p53", "status": "ready", ... } ] }')
  return 2
}

function measures
() {
  return loadQueue().measures || {}
}

// One interface, one implementation per kind: `man` is built in because its
// tools are two programs and a section list; anything else names a command that
// prints a JSON record. No per-area script under bin/.
// `--area all` is the cadence: every area in the queue, each in its own tip
// worktree, each within its own budget. One area failing does not stop the
// others — a stale area is visible, a silently skipped one is not.
function measureCmd
() {
  let area, tip

  area = option('--area') || 'man'
  // A symbolic tip (`main`, `HEAD`, a branch) becomes the commit: records are
  // keyed by tip string, so two runs at different commits must not both say
  // `main` and replace each other.
  tip = git(root, 'rev-parse', '--verify', (option('--tip') || 'main') + '^{commit}')

  if (area == 'all')
    return measureAll(tip)

  return measureArea(area, tip)
}

function measureAll
(tip) {
  let areas, failed, i

  areas = Object.keys(measures())
  failed = 0
  i = 0

  while (i < areas.length) {
    let fine

    console.log('== ' + areas[ i ] + ' at ' + tip.slice(0, 8))
    fine = measureArea(areas[ i ], tip, 1)
    if (fine)
      failed = 1
    i += 1
  }

  console.log('')
  console.log((failed ? 'some areas failed' : 'all areas measured') + ' at ' + tip.slice(0, 8))
  return failed
}

function measureArea
(area, tip, quiet) {
  let res, file, sections, dir, block

  block = measures()[ area ]

  if (block == undefined) {
    console.error('loop: no measure for area "' + area + '" in ' + queueFile())
    return 1
  }

  sections = option('--sections')
  dir = Path.join(loopDir, 'measure-' + area + '-' + tip.slice(0, 8))

  // The tools are part of what a round changes, so they have to come from the
  // tip, not from the checkout somebody happens to be measuring in.
  if (Fs.existsSync(dir) == 0)
    git(root, 'worktree', 'add', '--detach', dir, tip)
  else {
    git(dir, 'checkout', '--detach', tip)
    git(dir, 'reset', '--hard', '--quiet', tip)
  }
  Merge.provision(root, dir)

  if (block.kind == 'man')
    res = Measure.run(dir, { tip, sections: sections ? sections.split(',') : undefined })
  else {
    let out

    out = Merge.run(block.command, dir, { timeoutMs: typeof block.budget == 'number' ? block.budget * 1000 : 600000 })
    if (out.status) {
      console.error('loop: measure ' + area + ' failed: ' + out.out.slice(0, 400))
      return 1
    }
    try {
      res = JSON.parse(out.stdout)
    }
    catch {
      console.error('loop: measure ' + area + ' printed no JSON record')
      return 1
    }
  }

  res.area = area
  res.tip = res.tip || tip
  res.ts = res.ts || new Date().toISOString()
  file = Path.join(root, 'doc', 'loop', 'history.jsonl')
  Measure.append(file, res)
  if (block.kind == 'man')
    console.log(Measure.format(res))
  else if (quiet == 0)
    console.log(JSON.stringify(res))
  console.log('')
  console.log('written  ' + file + '  area ' + area + ' at ' + res.tip.slice(0, 8))
  return 0
}

function lastMeasure
(area) {
  let records, i, found

  try {
    records = Measure.load(Path.join(root, 'doc', 'loop', 'history.jsonl'))
  }
  catch {
    return 0
  }
  found = 0
  i = 0
  while (i < records.length) {
    if ((records[ i ].area || 'man') == area)
      found = records[ i ]
    i += 1
  }
  return found
}

function timeOf
(ts) {
  return String(ts || '').slice(11, 16) || 'unknown time'
}

function areaSummary
() {
  let q, areas, out, i

  try {
    q = loadQueue()
  }
  catch {
    return ''
  }

  areas = Object.keys(q.measures || {})
  i = 0

  while (i < q.items.length) {
    let item

    item = q.items[ i ]
    if (openWork(item) && (areas.includes(item.area) == 0))
      areas.push(item.area)
    i += 1
  }

  out = []
  i = 0

  while (i < areas.length) {
    let open, last

    open = q.items.filter(item => (item.area == areas[ i ]) && openWork(item)).length
    last = lastMeasure(areas[ i ])
    out.push(areas[ i ] + ': ' + open + ' open, ' + (last ? 'measured ' + timeOf(last.ts) +
                                                       ' at ' + String(last.tip).slice(0, 8) : 'no measure yet'))
    i += 1
  }
  return out.join('; ')
}

function lockPath
() {
  return Path.join(loopDir, 'round.lock')
}

// A hunt is a surface diffed against an oracle, and its deliverable is queue
// rows -- so a hunt that returns none files nothing and leaves no trace in the
// queue. That is the half worth keeping: the rig's supply rule is "find a hunt
// by running one", and without a record of the nil attempts the next session
// re-runs the surface somebody already diffed. One JSONL line per attempt, nil
// included; `hunts` reads it and `status` counts it.
function huntsFile
() {
  return Path.join(root, 'doc', 'loop', 'hunts.jsonl')
}

// Read defensively. A hand-edited line that will not parse is counted and
// skipped, never thrown: `status` is the command a session runs first, and a
// ledger it cannot read must not be the reason it cannot answer.
function loadHunts
() {
  let text, linesOf, records, bad, i

  records = []
  bad = 0
  i = 0
  try {
    text = Fs.readFileSync(huntsFile(), 'utf8')
  }
  catch {
    return { records: [], bad: 0, file: huntsFile() }
  }
  linesOf = lines(text)

  while (i < linesOf.length) {
    let record

    i += 1
    try {
      record = JSON.parse(linesOf[ i - 1 ])
    }
    catch {
      bad += 1
      continue
    }
    if ((record == undefined) || (Array.isArray(record)) || (typeof record == 'object') == 0 ||
        (String(record.surface || '').length == 0)) {
      bad += 1
      continue
    }
    records.push(record)
  }
  return { records, bad, file: huntsFile() }
}

function huntSummary
() {
  let hunts, counts, parts, i

  hunts = loadHunts()
  if (hunts.records.length == 0)
    return ''
  counts = {}
  i = 0

  while (i < hunts.records.length) {
    let verdict

    verdict = String(hunts.records[ i ].verdict || 'unjudged')
    counts[ verdict ] = (counts[ verdict ] || 0) + 1
    i += 1
  }
  parts = Object.keys(counts).sort().map(k => counts[ k ] + ' ' + k)
  return hunts.records.length + ' recorded (' + parts.join(', ') + ')' +
         (hunts.bad > 0 ? '; ' + hunts.bad + ' unreadable line(s)' : '')
}

// One attempt, four lines: when, verdict and how many rows it filed, then the
// oracle and population it was diffed against -- the two facts a reader needs to
// decide whether to run the surface again.
function huntLines
(r) {
  let rows, out

  rows = Array.isArray(r.rows) ? r.rows : []
  out = [ String(r.when || 'unknown').padEnd(11) + String(r.verdict || 'unjudged').padEnd(10) +
          String(rows.length).padStart(2) + ' row(s)  ' + r.surface,
          '           oracle      ' + (r.oracle || '-'),
          '           population  ' + (r.population || '-') ]
  if (rows.length > 0)
    out.push('           rows        ' + rows.join(' '))
  if (String(r.note || '').length > 0)
    out.push('           note        ' + r.note)
  return out.join('\n')
}

// The ledger's writer, because a ledger nobody writes is a ledger that lies
// about supply: the first nine records were transcribed by hand, and a worker
// that runs a surface and files nothing has every reason to skip the bookkeeping
// and go back to looking for rows.
//
// Append-only, and one JSON object per line: a single write under O_APPEND
// either lands whole or not at all, so two workers cannot interleave a line.
// Committed here, with `--no-verify` for the reason `commitQueue` gives -- this
// is one doc file and nothing else, so the code gate has nothing to say about
// it, and a red hook must not strand the record.
function huntsAdd
() {
  let surface, verdict, when, oracle, population, rows, note, record, text, q, problems, today

  if (canonical() == 0) {
    console.error('loop: hunts --add runs from the main checkout; a lane has its own doc tree')
    return 1
  }
  surface = String(option('--surface') || '').trim()
  if (surface.length == 0) {
    console.error('loop: hunts --add needs --surface "the thing that was enumerated"')
    console.error('      and --oracle "what said what should be true"')
    return 1
  }
  rows = String(option('--rows') || '').split(',').map(r => r.trim()).filter(r => r.length > 0)
  verdict = String(option('--verdict') || '').trim()
  if (verdict.length == 0)
    verdict = rows.length > 0 ? 'paid' : 'nil'
  if ([ 'paid', 'nil', 'unjudged', 'killed' ].includes(verdict) == 0) {
    console.error('loop: --verdict must be paid, nil, unjudged or killed, not ' + verdict)
    return 1
  }
  today = new Date().toISOString().slice(0, 10)
  when = option('--when') == undefined ? today : String(option('--when')).trim()
  if (when == 'none')
    when = null
  else if (/^\d{4}-\d{2}-\d{2}$/.test(when) == 0) {
    console.error('loop: --when must be YYYY-MM-DD or none (date not recorded)')
    return 1
  }
  // A ledger naming a row the queue does not hold is a claim nobody can check,
  // and the usual cause is a typo or a row that was never filed.
  try {
    q = loadQueue()
  }
  catch (err) {
    console.error('loop: cannot read the queue to check --rows: ' + (err?.message || err))
    return 1
  }
  problems = rows.filter(id => (q.items.find(i => i.id == id) == undefined))
  if (problems.length > 0) {
    console.error('loop: no such queue row(s): ' + problems.join(' '))
    return 1
  }
  oracle = String(option('--oracle') || '').trim()
  population = String(option('--population') || '').trim()
  note = String(option('--note') || '').trim()
  record = { when, surface, oracle, population, rows, verdict }
  if (note.length > 0)
    record.note = note
  text = JSON.stringify(record)

  try {
    Fs.mkdirSync(Path.dirname(huntsFile()), { recursive: true })
    Fs.appendFileSync(huntsFile(), text + '\n')
  }
  catch (err) {
    console.error('loop: cannot write ' + huntsFile() + ': ' + (err?.message || err))
    return 1
  }
  git(root, 'add', 'doc/loop/hunts.jsonl')
  if (ok(root, 'diff', '--cached', '--quiet')) {
    console.log('recorded ' + surface + '  (that exact line is already committed)')
    return 0
  }
  git(root, 'commit', '-q', '--no-verify', '-m',
      'loop: hunt ' + surface + '\n\nLoop-hunt: ' + (when || 'unknown') + '\n' +
      'Verdict: ' + verdict + (rows.length > 0 ? ' (' + rows.join(' ') + ')' : ' (no rows)'))
  console.log('recorded ' + surface)
  console.log('         ' + verdict + ', ' + rows.length + ' row(s)' + (when ? ', ' + when : ', date unknown'))
  return 0
}

function huntsCmd
() {
  let hunts

  if (flag('--add'))
    return huntsAdd()
  hunts = loadHunts()
  if (flag('--json')) {
    console.log(JSON.stringify(hunts, null, 2))
    return 0
  }
  if (hunts.records.length == 0) {
    console.log('hunts      none recorded in ' + hunts.file)
    return 0
  }
  hunts.records.forEach(r => console.log(huntLines(r)))
  console.log('')
  console.log(huntSummary())
  return 0
}

// The round's own duration, so the printed budget fits a measured round rather
// than a guessed one. `round` writes the start; `land` writes the duration.
function lastRoundFile
() {
  return Path.join(loopDir, 'last-round.json')
}

function lastRoundMs
() {
  try {
    return JSON.parse(Fs.readFileSync(lastRoundFile(), 'utf8')).durationMs || 0
  }
  catch {
    return 0
  }
}

function recordRoundDuration
() {
  let file, meta, ms, started

  file = lastRoundFile()
  try {
    meta = JSON.parse(Fs.readFileSync(file, 'utf8'))
  }
  catch {
    return 0
  }
  started = Date.parse(meta.started || '')
  if (Number.isNaN(started))
    return 0
  ms = Date.now() - started
  meta.durationMs = ms
  Fs.writeFileSync(file, JSON.stringify(meta))
  return ms
}

// The run's clock lives in the loop's untracked state directory, so a fresh
// session inherits it. A missing clock is not an open-ended run: `round` refuses
// it.
function clockBudget
() {
  let c

  c = Clock.load()
  if (c == 0)
    return 0
  return Clock.budget(c, Date.now(), lastRoundMs())
}

function clockCmd
() {
  let b

  b = clockBudget()
  if (b == 0) {
    console.error('loop: no run clock; arm one with `bin/hours N` (' + Clock.path() + ')')
    return 1
  }
  console.log(Clock.format(b))
  if (flag('--can-start'))
    return (b.canStart == 1) ? 0 : 1
  return 0
}

// Two rounds at once reset the integration branch under each other, which
// reads as a passing round that then fails with no change in between.
// The lock, and the fact that its holder can be dead.
//
// `wx` alone makes the lock permanent: a merge or round killed mid-flight leaves
// the file behind, and every later merge refuses with "a merge is already
// running" naming a pid nobody can act on. In an unattended run that is the whole
// rig, wedged until somebody deletes a file by hand -- which happened on the
// ten-hour run, and cost a worker its turn to diagnose.
//
// So an existing lock is checked before it is refused: a holder that is not alive
// on this host is a stale lock, and taking it over is the only useful answer. A
// holder on another host is left alone, the same way a claim is: this cannot tell
// whether it lives.
function acquireRound
(n) {
  let meta, holder

  meta = JSON.stringify({ pid: process.pid, host: Os.hostname(), round: n, started: new Date().toISOString() })
  Fs.mkdirSync(loopDir, { recursive: true })

  if (flag('--force')) {
    Fs.writeFileSync(lockPath(), meta)
    return 1
  }

  try {
    Fs.writeFileSync(lockPath(), meta, { flag: 'wx' })
    return 1
  }
  catch (e) {
    if ((e.code == 'EEXIST') == 0)
      throw e
  }

  holder = lockHolder()
  if ((holder.host == Os.hostname()) && (Claims.alive(holder.pid) == 0)) {
    // Take it over rather than unlocking-then-locking: that race would let two
    // mergers both believe they won.
    Fs.writeFileSync(lockPath(), meta)
    console.error('loop: took over a stale lock from dead pid ' + holder.pid +
                  ' since ' + holder.started)
    return 1
  }

  return 0
}

function lockHolder
() {
  try {
    return JSON.parse(Fs.readFileSync(lockPath(), 'utf8'))
  }
  catch {
    return {}
  }
}

// Every queue writer is a read-modify-write of one file: load the whole queue,
// change one row, save that snapshot and commit it. Two running at once lose a
// change -- ch446 was filed at 31a94212 and deleted by the settle 00a301e0 seven
// seconds later, because the settle had loaded its snapshot before the file
// landed. The merge lock is the wrong guard: it is held across a suite run,
// while a file or note is a millisecond edit that must not wait minutes for a
// merge gate. This lock is held only for the edit, from the load to the commit.
function queueLockPath
() {
  return Path.join(Path.resolve(root, git(root, 'rev-parse', '--git-common-dir')), 'loop-queue.lock')
}

function queueLockHolder
() {
  try {
    return JSON.parse(Fs.readFileSync(queueLockPath(), 'utf8'))
  }
  catch {
    return {}
  }
}

function acquireQueueLock
() {
  let deadline, meta

  meta = JSON.stringify({ pid: process.pid, host: Os.hostname(), started: new Date().toISOString() })
  deadline = Date.now() + 60000

  while (1) {
    let holder

    try {
      Fs.writeFileSync(queueLockPath(), meta, { flag: 'wx' })
      return 1
    }
    catch (e) {
      if ((e.code == 'EEXIST') == 0)
        throw e
    }
    holder = queueLockHolder()
    if ((holder.host == undefined) ||
        ((holder.host == Os.hostname()) && (Claims.alive(holder.pid) == 0))) {
      try {
        Fs.unlinkSync(queueLockPath())
      }
      catch {
        // another waiter removed it first; retry the exclusive create
      }
      continue
    }
    if (Date.now() > deadline)
      throw new Error('loop: queue lock timed out; held by pid ' + holder.pid)
    sleep(20)
  }
}

function releaseQueueLock
() {
  Fs.rmSync(queueLockPath(), { force: true })
}

// `--wait`: a merge that loses the lock race waits for it instead of refusing.
//
// Two lanes that finish together both call `merge`, and the loser ends its round
// with an unmerged commit: the next worker inherits it as a carry, or the worker
// writes its own `for i in $(seq 1 20)` retry loop in bash, which the first
// unattended night did for up to six minutes at a time -- a round that cost a
// whole item rather than the seconds a wait needs. Waiting belongs here, where
// the lock's holder is readable.
//
// The wait is bounded, and it reads the holder each time rather than trusting the
// file: `acquireRound` takes over a dead holder's lock itself, so a stale lock
// costs one poll instead of the whole timeout.
let lockPollMs

lockPollMs = 2000

let lockWaitMs

lockWaitMs = 15 * 60 * 1000

function sleep
(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}

function waitForRound
(ms) {
  let deadline, said

  deadline = Date.now() + ms

  while (Date.now() < deadline) {
    if (acquireRound(0) == 1)
      return 1
    if (said == undefined) {
      console.log('merge     waiting for the lock held by pid ' + lockHolder().pid +
                  ' since ' + lockHolder().started)
      said = 1
    }
    sleep(lockPollMs)
  }

  return 0
}

// The merge lock, with the wait `--wait` asks for. `--wait-timeout <s>` bounds it
// when a suite run is slower than the default.
function acquireMergeLock
() {
  let ms

  if (flag('--wait') == 0)
    return acquireRound(0)

  ms = Number(option('--wait-timeout') || 0) * 1000
  if (ms == 0)
    ms = lockWaitMs

  return waitForRound(ms)
}

// The dirty-lane question, in one place: both `lanes-up` and `pick --claim` ask
// "is this worktree safe to hand to a worker", so they must answer it the same
// way. Provisioned paths are excluded because a dangling link is not work.
function laneDirt
(wt) {
  let out

  try {
    out = git(wt, 'status', '--porcelain', '--', '.',
              ':(exclude)node_modules', ':(exclude)lib', ':(exclude)ext/*/lib')
  }
  catch {
    return { known: 0, paths: [] }
  }
  return { known: 1, paths: lines(out) }
}

// A lane is free when nothing is working in it and nothing is left in it.
// `live` is the lease question the pid/ttl fix made answerable; the dirt is the
// tree question a crashed worker leaves behind.
//
// "Nothing left in it" is also a question about the branch: a worker that
// committed and then timed out leaves a clean tree at an unmerged commit, and
// `lanes-up` refuses to reset that on purpose (an unmerged commit may be the
// whole fix). Handing the lane out anyway is worse than either: the next row's
// merge diffs `main..lane`, includes the stranded commit's files, and parks an
// item for a diff it did not write. So the branch is part of the answer, and
// `laneAhead` says whose commit is on it.
function laneFree
(n) {
  let ahead, br, claim, dirt, wt

  wt = Path.join(laneRoot(), 'bred-a' + n)
  if (exists(wt) == 0)
    return { free: 0, why: 'no worktree at ' + wt, missing: 1 }
  br = 'agent/bred-' + workspace() + '-a' + n
  claim = Claims.list(loopDir).filter(c => c.lane == ('a' + n) && liveClaim(c))
  if (claim.length > 0)
    return { free: 0, why: 'claimed by ' + claim[0].id + ' (' + holderOf(claim[0]) + ')' }
  dirt = laneDirt(wt)
  // An unreadable worktree is not a clean one: handing it to a worker is how a
  // broken lane gets worse.
  if (dirt.known == 0)
    return { free: 0, why: 'cannot read the tree at ' + wt }
  if (dirt.paths.length > 0)
    return { free: 0, why: 'dirty: ' + dirt.paths.slice(0, 3).join(', ') }
  ahead = laneAhead(wt, br, n)
  if (ahead.ahead) {
    let why

    // A commit whose row can never be picked again cannot be taken off the
    // branch by any worker, so reserving the lane to that row puts the lane out
    // for the rest of the run -- and `pick --triage` keeps offering the row that
    // cannot use it (th14, th27). Park the commit on a named branch, as
    // `lanes-up` does, and hand the lane out at main instead of refusing it.
    why = rowUnpickable(ahead.item)
    if (why) {
      parkLane(wt, br, n, ahead.item, why)
      return { free: 1, wt, branch: br }
    }
    return { free: 0,
             wt,
             branch: br,
             owner: ahead.item || 0,
             why: 'unmerged commit for ' + (ahead.item || 'an unknown item') +
                  '; only that row may take it' }
  }
  return { free: 1, wt, branch: br }
}

// The unmerged work a lane holds: whether it is ahead of main, and the item its
// tip says it belongs to.
//
// The item is the `Loop-item:` trailer every lane commit carries. Falling back to
// the lane's first unfinished row covers a commit written by hand (or by a
// test), which names nothing -- and is still most likely that row's work.
function laneAhead
(wt, br, n) {
  let body, item, m, tip

  tip = revParse(wt, br)
  if ((tip == 0) || ok(wt, 'merge-base', '--is-ancestor', br, 'main'))
    return { ahead: 0 }
  try {
    body = git(wt, 'log', '-1', '--format=%B', br)
  }
  catch {
    body = ''
  }
  m = body.match(/^Loop-item:[ \t]*(.+)$/m)
  item = m == undefined ? itemForLane(n) : m[ 1 ].trim()
  return { ahead: 1, tip, item }
}

// Whether a row can still be picked at all: `ready`, or `triage` when the picker
// asked for those. A lane reserved for a row that cannot be picked is out, not
// reserved, because nothing will ever take its commit off the branch.
function canTake
(q, id) {
  let open, item

  open = flag('--triage') ? [ 'ready', 'triage', 'next' ] : [ 'ready' ]
  item = (q.items || []).filter(x => x.id == id)[ 0 ]
  if (item == undefined)
    return 0
  // A lane can hand its unmerged commit to the row that names it; a withdrawn
  // row is not that row, however its status reads.
  if (Queue.isRetracted(item))
    return 0
  return open.includes(item.status) ? 1 : 0
}

// A lane a worker left behind, made usable again.
//
// A worker that times out does not lose its work, it strands it: the commit is on
// the lane, unmerged, and the tree may still be dirty. Nothing then uses it. The
// next worker's `pick` refuses the lane as dirty, or its `merge` diffs
// `main..lane` -- which now includes the stranded commit -- and parks the item as
// "outside its file set", blaming the wrong worker for work it did not do. On the
// ten-hour run that happened 18 times.
//
// So the handoff is explicit. Committed work stays where it is and is recorded as
// a carry: the item, the tip and what the worker's own log says it was doing, in
// `out/loop/carry.json`, keyed by lane. Uncommitted work is committed to a
// throwaway branch and stashed, so the lane is clean and free -- a stash rather
// than a reset, because the one thing this must never do is decide that somebody
// else's work is worthless.
//
// `pick --claim` reads the carries and tells the next worker on that lane what it
// inherited, so the work is adopted or deliberately dropped rather than ignored.
function carryPath
() {
  return Path.join(RunState.dir(root), 'carry.json')
}

function readCarry
() {
  try {
    return JSON.parse(Fs.readFileSync(carryPath(), 'utf8'))
  }
  catch {
    return {}
  }
}

function writeCarry
(all) {
  Fs.mkdirSync(RunState.dir(root), { recursive: true })
  Fs.writeFileSync(carryPath(), JSON.stringify(all, null, 2) + '\n')
}

// What the worker's own log says it was doing, as the last few lines it wrote.
// The log is the only account of intent that survives the turn.
function carryNote
(n) {
  let text

  try {
    text = Fs.readFileSync(Path.join(RunState.dir(root), 'prompt-' + n + '.log'), 'utf8')
  }
  catch {
    return ''
  }
  return lines(text).filter(l => l.startsWith('== ') == 0).slice(-3).join(' / ').slice(0, 400)
}

// A live claim is a worker's own lane, not spare work. `carry` stashes every
// lane whose tree is dirty, and a worker's lane is dirty by definition while it
// writes its failing test -- that is the state `pick` hands out. Running it took
// a live peer's edits into a stash twice in one run, and the second time its
// untracked test file was dropped outright. `lanes-up` has the same rule for the
// same reason: a reset is harmless only when nobody is working in the lane.
function liveLaneClaim
(lane) {
  let hit

  hit = Claims.list(loopDir).filter(c => (c.lane == lane) &&
                                         Claims.live(c, { pidFor: rec => pidForSession(rec.sessionID) }))
  return hit.length > 0 ? hit[ 0 ] : 0
}

function carryCmd
() {
  let all, i, lane, n, res

  lane = option('--lane')
  n = option('--worker')
  all = readCarry()
  res = carryLane(lane ? String(lane).replace(/^a/, '') : 0, n, all)
  writeCarry(all)
  if (res.length == 0) {
    console.log('carry      nothing to carry')
    return 0
  }
  i = 0
  while (i < res.length) {
    let r

    r = res[ i ]
    if (r.kind == 'claim')
      console.log('carry      ' + r.lane + '  kept     (live claim on ' + r.item + ')')
    else
      console.log('carry      ' + r.lane + '  ' + r.kind + '  ' + r.item +
                  (r.tip ? '  ' + r.tip.slice(0, 8) : ''))
    i += 1
  }
  return 0
}

// One lane, or every lane when `only` is 0. Returns what was recorded.
function carryLane
(only, worker, all) {
  let out, n

  out = []
  n = 1
  while (n <= laneCount()) {
    if ((only == 0) || (Number(only) == n))
      carryOne(n, worker, all, out)
    n += 1
  }
  return out
}

function carryOne
(n, worker, all, out) {
  let ahead, branch, claim, dirt, item, tip, wt

  wt = Path.join(laneRoot(), 'bred-a' + n)
  branch = 'agent/bred-' + workspace() + '-a' + n
  if (exists(wt) == 0)
    return
  dirt = laneDirt(wt)
  if (dirt.known == 0)
    return
  // Look before touching anything: the lane may be mid-item.
  claim = liveLaneClaim('a' + n)
  if (claim) {
    out.push({ lane: 'a' + n, kind: 'claim', item: claim.id })
    return
  }
  if (dirt.paths.length > 0) {
    // Keep the work on a branch of its own and leave the tree clean, because `pick`
    // refuses a dirty lane: the point of a carry is that the lane is usable again.
    //
    // Not `git stash branch`: that restores the edits into the tree, which is
    // exactly the state the carry has to clear (checked -- it leaves them
    // modified). Commit the stash's tree to a ref instead, then drop the stash.
    let commit, ref, stash

    stash = 'carry/' + workspace() + '-a' + n + '-' + Date.now()
    ref = 'refs/heads/' + stash
    if (tryGit(wt, 'stash', 'push', '--include-untracked', '-m',
               'loop carry: worker ' + (worker || '?') + ' left this in a' + n) == 0)
      return
    commit = tryGit(wt, 'commit-tree', 'stash@{0}^{tree}', '-p', 'HEAD',
                    '-m', 'loop carry: worker ' + (worker || '?') + ' left this in a' + n)
    if (commit == 0)
      return
    tryGit(wt, 'update-ref', ref, commit)
    tryGit(wt, 'stash', 'drop', 'stash@{0}')
    out.push({ lane: 'a' + n, kind: 'stashed', item: branch, tip: commit })
    all[ 'a' + n ] = { kind: 'stashed',
                       ref: stash,
                       tip: commit,
                       worker: worker || '',
                       note: carryNote(worker),
                       at: new Date().toISOString() }
    return
  }
  ahead = laneAhead(wt, branch, n)
  if (ahead.ahead == 0)
    return
  tip = ahead.tip
  item = ahead.item
  out.push({ lane: 'a' + n, kind: 'commit', item: item || branch, tip })
  all[ 'a' + n ] = { kind: 'commit',
                     ref: branch,
                     tip,
                     item,
                     worker: worker || '',
                     note: carryNote(worker),
                     at: new Date().toISOString() }
}

// The queue row whose lane this is and which is still unfinished: the commit on
// the lane is almost certainly that item's. Best effort -- a carry is useful even
// without knowing which row it belongs to.
function itemForLane
(n) {
  let q

  try {
    q = loadQueue()
  }
  catch {
    return 0
  }
  return (q.items.filter(i => (i.lane == 'a' + n) && openWork(i))
    .map(i => i.id)[ 0 ] || 0)
}

function roundCmd
() {
  let n, b

  n = Number(args[ 1 ])
  if (n == 0)
    return usage()

  if (canonical() == 0) {
    console.error('loop: round runs from the main checkout; the lanes have their own worktrees')
    return 1
  }

  // The stop condition is the tool's, not the scheduler's memory: a round that
  // starts after stopNew is a run that lies about its deadline.
  b = clockBudget()
  if (b == 0) {
    console.error('loop: no run clock; arm one with `bin/hours N` (' + Clock.path() + ')')
    if (flag('--force') == 0)
      return 1
  }
  else if ((b.canStart == 0) && (flag('--force') == 0)) {
    console.error('loop: round not started: ' + Clock.why(b))
    console.error(Clock.format(b))
    return 1
  }

  if (acquireRound(n) == 0) {
    console.error('loop: a round is already running: pid ' + lockHolder().pid + ' round ' +
                  lockHolder().round + ' since ' + lockHolder().started)
    console.error('      If that is dead, delete ' + lockPath() + ' or pass --force')
    return 1
  }

  try {
    return runRound(n)
  }
  finally {
    Fs.rmSync(lockPath(), { force: true })
  }
}

// The suite the gate runs at the integrated tip, in one place because `round`
// and `merge` must gate the same way.
//
// It is the repo's own runner, not `npx mocha --exit`: that ran every file in a
// single process at mocha's 2s default, so a green row parked on a test that
// `npm test` passes (`test/main-code-search.mjs` takes 2.2s) -- and it is the
// single-process shape the repo moved away from, because one process keeps every
// file's window and watcher and grows to ~1.6 GB (th50).
function gateSuite
() {
  return flag('--no-suite') ? 0 : 'npm test'
}

function runRound
(n) {
  let q, lanes, ids, res, opts

  q = loadQueue()
  ids = option('--items')
  lanes = []

  if (ids)
    ids.split(',').forEach(id => lanes.push(laneOf(q.items.filter(x => x.id == id)[ 0 ])))
  else
    choose(3).picked.forEach(item => lanes.push(laneOf(item)))

  lanes = lanes.filter(l => l)
  if (lanes.length == 0) {
    console.error('loop: no lanes to merge (--items, or a pick of the queue)')
    return 1
  }
  if (uniqueLanes(lanes) == 0) {
    console.error('loop: two items on one lane: one lane is one worktree and one branch')
    lanes.forEach(l => console.error('       ' + l.id + '  ' + l.lane))
    console.error('loop: move one item to a free lane in doc/loop/queue.json')
    return 1
  }

  opts = { lanes,
           work: 'loop/r' + n,
           base: 'main',
           laneRoot: laneRoot(),
           logDir: loopDir,
           round: n,
           allowNoProof: flag('--allow-no-proof'),
           allowRedSuite: flag('--allow-red-suite'),
           suite: gateSuite(),
           check: 'npm run check' }

  // The budget's ETA uses this round's own wall time once `land` records it.
  Fs.mkdirSync(loopDir, { recursive: true })
  Fs.writeFileSync(lastRoundFile(), JSON.stringify({ round: n, started: new Date().toISOString() }))

  res = Merge.mergeRound(root, opts)

  console.log('round ' + n + '  ' + opts.work + ' from ' + res.base.slice(0, 8))
  res.merged.forEach(id => console.log('merged   ' + id))
  res.parked.forEach(id => console.log('parked   ' + id))
  ;(res.notes || []).forEach(note => console.log('note     ' + note))
  res.problems.forEach(p => console.log('problem  ' + p))
  if (res.suite) {
    console.log('suite    ' + (res.suite.ok ? 'ok' : 'FAILED') + ' at ' + res.suite.tip.slice(0, 8) +
                '  (suite ' + res.suite.suite + ', check ' + res.suite.check + ')')
    console.log('log      ' + res.suite.log)
    if (res.suite.ok == 0)
      res.suite.out.split('\n').forEach(l => console.log('  | ' + l))
  }
  if (res.ok == 0) {
    console.error('loop: ' + opts.work + ' is not ready to land (' + res.tip.slice(0, 8) + ')')
    return 1
  }

  console.log('')
  console.log('next: measure at ' + res.tip.slice(0, 8) + ', write doc/loop/round-' + n + '.md on ' +
              opts.work + ',')
  console.log('      commit it with Loop-round: ' + n + ' and Loop-verify: ' + res.tip.slice(0, 8) + ',')
  console.log('      then: bin/loop.mjs land ' + n)
  return 0
}

// `merge <id>` is `round` for one lane: the same gate, one fast-forward. It is
// what makes a worker's item reach main without a scheduler waiting on it.
//
// The claim check is deliberately weak. A claim cannot identify an agent (an
// agent has no pid — see the lease fix), so a "does the caller hold it" test
// could never fail. What is checkable is that *somebody* live holds the claim
// for this lane, which is the fact that matters before touching its worktree.
// A row `doc/loop/merges.jsonl` records as landed has nothing left to merge. The
// log is the record of what `merge` actually landed, so a stray commit that
// happens to carry the trailer is still gated -- and the gate is what catches a
// hash that touches none of the row's files. ch346 was landed twice because the
// first worker's merge parked and a peer carried the row: its landing is in the
// log, so the replay stops here instead of writing a second note.
function landedOnMain
(id) {
  let hit

  hit = readMerges().filter(r => r.id == id).map(r => r.hash || r.tip).filter(h => h)[ 0 ]
  if (hit == undefined)
    return 0
  return ok(root, 'merge-base', '--is-ancestor', hit, 'main') ? hit : 0
}

function mergeCmd
() {
  let id, item, lane, landed, live

  // The guard `round` already has, and the reason is not symmetry: `root` is
  // resolved from the script, so a worker running this from its lane worktree
  // would fast-forward the LANE branch and land the queue there while printing
  // "landed" -- main keeps no work and the row stays ready. A worker has no way
  // to notice, because the output says it worked, which is exactly the failure
  // this rig exists to remove.
  if (canonical() == 0) {
    console.error('loop: merge runs from the main checkout; the lanes have their own worktrees')
    return 1
  }

  id = args[ 1 ]
  if (id == undefined)
    return usage()

  item = loadQueue().items.filter(x => x.id == id)[ 0 ]
  if (item == undefined) {
    console.error('loop: no queue item ' + id)
    return 1
  }
  lane = laneOf(item)
  live = Claims.list(loopDir).filter(c => c.id == id && liveClaim(c))
  if (live.length == 0) {
    console.error('loop: ' + id + ' has no live claim; run `bin/loop.mjs pick --claim` first')
    return 1
  }
  if ((live[0].lane == lane.lane) == 0) {
    console.error('loop: ' + id + ' is claimed on lane ' + live[0].lane + ', but the row says ' + lane.lane)
    return 1
  }

  // A row whose commit is already on main has nothing to gate. Working it twice
  // is how ch346 got two landings and two notes: the first worker's merge parked
  // on a doc/ conflict, a peer picked the row up as a carry and landed it, and
  // the first worker then landed its replay. Once main carries the trailer the
  // work is there; `settle` marks the row, and a second merge can only duplicate
  // the note. Say so and succeed: the worker did what it could.
  landed = landedOnMain(id)
  if (landed) {
    console.log('landed   ' + id + ' is already on main at ' + landed.slice(0, 8) +
                '; nothing to merge (settle marks the row)')
    return 0
  }

  if (acquireMergeLock() == 0) {
    console.error('loop: a merge is already running: pid ' + lockHolder().pid + ' since ' +
                  lockHolder().started)
    if (flag('--wait'))
      console.error('      waited ' + (Number(option('--wait-timeout') || 0) || (lockWaitMs / 1000)) +
                    's; a longer `--wait-timeout` waits longer')
    return 1
  }

  // The lock covers the record and the fast-forward, not just the gate. It used
  // to be released in a `finally` around the gate, so a worker waiting on it was
  // guaranteed to cut its integration branch from a main this one's `land` was
  // about to move -- and then park its own green gate, because `land` refused a
  // tip that did not contain main. Seven `merge ch203 --wait` runs died that way
  // between 19:01 and 19:39, each after a clean green, and the failure named a
  // rebase the worker had no reason to expect.
  try {
    let settled, res

    // Whoever merges next pays for the merges already logged. A worker never
    // settles (`settle` writes the queue and a worker sits in a lane, which
    // `canonical()` refuses), and the subagent rig has no supervisor to do it,
    // so without this the queue falls behind `merges.jsonl` and `check` reports
    // every landed row as drift. Inside the lock, because the queue is one file
    // and two settles must not interleave; before the rebase, because the gate
    // should cut from the tip that is about to land.
    settled = applyMerges()
    if (settled.applied > 0)
      console.log('settle   ' + settled.applied + ' of ' + settled.log + ' logged, before the merge')
    if (settled.corrected > 0)
      console.log('settle   ' + settled.corrected + ' recorded hash(es) mapped to the landed commit')
    settled.problems.forEach(p => console.log('problem  ' + p))

    res = Merge.mergeRound(root, { lanes: [ lane ],
                                   work: 'loop/i' + id,
                                   base: 'main',
                                   laneRoot: laneRoot(),
                                   logDir: loopDir,
                                   round: 0,
                                   allowNoProof: flag('--allow-no-proof'),
                                   allowRedSuite: flag('--allow-red-suite'),
                                   suite: gateSuite(),
                                   check: 'npm run check' })

    // A row can be closed by a commit that touches none of its files. That is what
    // `check` reports afterwards -- "done:<hash> does not touch the item files" --
    // and the merge path asked nothing, so the defect surfaced only once `settle`
    // wrote the bad hash and the next `check` saw it.
    //
    // It is reachable without a bug in the gate: `mergeOne`'s "already on <work>"
    // branch returns before the files gate (which diffs `work..lane`, empty on
    // that path), and `logMerge` records the LANE TIP as the row's done hash, so a
    // lane whose branch holds a commit belonging to another row -- or to no row --
    // closes this one with it.
    //
    // The rule is `check`'s own, asked where a merge can still refuse: the hash
    // must touch a file the row owns, and a row with no file set is exempt. It is
    // asked only on the already-integrated path, because that is the one the files
    // gate never sees: a lane that really merged was gated on `work..lane`, which
    // is the change that lands, and its tip may be a later test-only commit. A
    // merge that cannot name its own work is a dispatch failure, so it parks like
    // one -- the branch stays, the claim is released, and the row stays open
    // rather than being closed by work it never did.
    if ((res.ok == 1) && (res.already || []).includes(id)) {
      let laneTip

      laneTip = revParse(root, 'agent/bred-' + workspace() + '-' + item.lane)
      if ((laneTip == 0) || (hashOwns(item, laneTip) == 0)) {
        res.ok = 0
        // Move it out of `merged` as well as into `parked`: the line "already p1"
        // is the record of a merge, and this one did not happen.
        res.merged = res.merged.filter(x => (x == id) == 0)
        res.already = (res.already || []).filter(x => (x == id) == 0)
        res.parked.push(id)
        res.problems.push('the lane tip ' + String(laneTip).slice(0, 8) +
                          ' does not touch the row\'s files; the work on that branch is not this row\'s')
      }
    }

    // `land` folds a doc-only advance of main into the integration branch, and
    // that rebase rewrites the lane's commit: the hash `logMerge` recorded from
    // the lane branch is then a commit main does not contain, which is what
    // `check` reported as five done rows "not on main" (th42, ch211, ch213,
    // ch215, ch216). Fold here instead, before the record is written, so the
    // hash the row derives is the commit that actually lands. `absorbDocOnly`
    // accepts only a doc/ advance, so the gate's verdict still holds; a real
    // commit on main re-gates, which is a park, not a landing.
    if ((res.ok == 1) && ((res.already || []).includes(id) == 0)) {
      let folded

      folded = Merge.absorbDocOnly(root, 'loop/i' + id, { logDir: loopDir })
      if (folded.length > 0) {
        res.ok = 0
        res.merged = res.merged.filter(x => (x == id) == 0)
        res.parked.push(id)
        res.problems.push(folded)
      }
      else if ((revParse(root, 'loop/i' + id) == res.tip) == 0) {
        // main moved while the gate ran, so the lane's commit on the
        // integration branch is the new hash -- and it is the one that lands.
        res.tip = revParse(root, 'loop/i' + id)
        res.notes.push('folded a doc-only advance of main in before the record')
      }
    }

    console.log('merge ' + id + '  loop/i' + id + ' from ' + res.base.slice(0, 8))
    res.merged.forEach(x => console.log(((res.already || []).includes(x) ? 'already  ' : 'merged   ') + x))
    res.parked.forEach(x => console.log('parked   ' + x))
    ;(res.notes || []).forEach(note => console.log('note     ' + note))
    res.problems.forEach(p => console.log('problem  ' + p))
    if (res.suite)
      console.log('suite    ' + (res.suite.ok ? 'ok' : 'FAILED') + ' at ' + res.suite.tip.slice(0, 8))

    if (res.ok == 0) {
      // A park is a final answer for this worker, and this command already owns
      // the release on the success path. Leaving the claim held would keep a lane
      // that nobody is in out of `pick` for the whole ttl, and the failure is
      // silent -- the worker has exited. The parked branch and patch stay, so
      // nothing is lost by releasing.
      Claims.release(loopDir, id)
      console.error('loop: ' + id + ' did not reach main (' + res.tip.slice(0, 8) + '); claim released')
      return 1
    }

    if (flag('--no-land') == 0) {
      let much

      // The row is marked on the integration branch, before the fast-forward, so
      // main's commit carries it and nothing is left dirty for `land` to refuse.
      // It is doc-only, which is what `land` allows after the verified tip.
      logMerge(item, 'loop/i' + id, res, lane)
      much = Merge.land(root, { work: 'loop/i' + id, verify: res.tip })
      if (much.ok == 0) {
        // A refused land must leave no record: a log line for a merge that never
        // reached main is a record that lies, and settle would read it.
        tryGit(root, 'branch', '-f', 'loop/i' + id, res.tip)
        console.error('loop: land refused: ' + much.why)
        return 1
      }
      console.log('landed   main -> ' + much.tip.slice(0, 8) + '  (' + much.why + ')')
    }

    Claims.release(loopDir, id)
    console.log('released ' + id)
    return 0
  }
  finally {
    Fs.rmSync(lockPath(), { force: true })
  }
}

// The landed item is recorded in a log, not in the queue. Two reasons: appends
// do not conflict, so workers never contend for queue.json; and settle can then
// derive the queue from the log, so a crash or a double run changes nothing.
//
// The line is committed on the integration branch rather than left in the
// checkout, because `land` refuses a dirty doc tree. It is doc-only, which is
// what `docOnly` allows after the verified tip.
//
// `hash` is the commit on the integration branch that does the work, not main's
// tip: a done hash must be the commit that did the work, and `check` verifies
// that its diff touches the row's files. It is read from `res.tip` rather than
// from the lane branch because `mergeCmd` may have folded a doc-only advance of
// main in, which rebases the lane's commit onto the new main and so changes its
// hash; the branch still holds the old one.
//
// `proof` is set only when the gate ran a command the row did not have, which
// today means a `Loop-proof:` trailer on a triage lane. It travels with the
// record so `settle` can write it onto the row: a done row whose proof is
// missing is a row that cannot say how it was gated, and the trailer itself
// stays in `git log` either way.
function logMerge
(item, work, res, lane) {
  let hash, rec, scratch

  hash = String(res.tip).slice(0, 8)
  rec = { id: item.id,
          lane: item.lane,
          hash,
          tip: res.tip,
          proof: lane && lane.trailer ? lane.proof : undefined,
          already: (res.already || []).includes(item.id) ? 1 : undefined }
  scratch = Path.join(laneRoot(), 'bred-loop-mark')

  try {
    if (exists(scratch) == 0)
      git(root, 'worktree', 'add', '--detach', scratch, work)
    else {
      git(scratch, 'checkout', '--detach', work)
      git(scratch, 'reset', '--hard', '--quiet', work)
    }
    Fs.mkdirSync(Path.join(scratch, 'doc', 'loop'), { recursive: true })
    Fs.appendFileSync(Path.join(scratch, 'doc', 'loop', 'merges.jsonl'),
                      JSON.stringify(Object.assign({ ts: new Date().toISOString() }, rec)) + '\n')
    git(scratch, 'add', 'doc/loop/merges.jsonl')
    // `--no-verify`, for the reason `commitQueue` gives: this is one doc file and
    // nothing else, so the code gate has nothing to say. It also cannot run here
    // -- the scratch worktree is deliberately not provisioned, so `npm run check`
    // has no node_modules -- and the gate already ran the check and the suite at
    // the integrated tip before this commit exists.
    git(scratch, 'commit', '-q', '--no-verify',
        '-m', 'loop: record ' + item.id + '\n\nLoop-item: ' + item.id)
    git(root, 'branch', '-f', work, git(scratch, 'rev-parse', 'HEAD'))
  }
  finally {
    if (exists(scratch))
      tryGit(root, 'worktree', 'remove', '--force', scratch)
  }
  console.log('recorded ' + item.id + ' at ' + hash + (rec.already ? ' (already integrated)' : ''))
}

// A worker's one paragraph about what it did and what it measured. With per-item
// merging this is the only narrative a landed item has: the round record is
// written by `round`, which a worker does not run.
function noteCmd
() {
  let id, text

  // A queue write must happen in the canonical checkout. `root` is resolved
  // from the script's directory, so a worker running this from its lane
  // worktree would edit the LANE's queue -- committing a done row to a branch
  // that is about to be discarded, and leaving main's queue untouched. Silent,
  // and it is the same trap `merge` refuses for.
  if (canonical() == 0) {
    console.error('loop: note runs from the main checkout; the lanes have their own worktrees')
    return 1
  }

  id = args[ 1 ]
  text = args.slice(2).join(' ')
  if ((id == undefined) || (text.length == 0))
    return usage()

  acquireQueueLock()
  try {
    let item, q

    q = loadQueue()
    item = q.items.filter(x => x.id == id)[ 0 ]
    if (item == undefined) {
      console.error('loop: no queue item ' + id)
      return 1
    }
    item.note = text
    commitQueue(q, 'loop: note ' + id)
    console.log('noted    ' + id)
    return 0
  }
  finally {
    releaseQueueLock()
  }
}

// A worker's account of its own turn, which the process exit cannot carry.
//
// The supervisor classifies a finished worker by the exit status of the command
// it spawned. That command is `opencode run`, and it exits 0 whenever the turn
// completed -- an agent that took no item cannot make it 2 by saying so. Across
// three runs of the worker rig the log held 322 zeros, 17 ones and no twos, so
// every empty turn counted as "did work": `--idle-limit` never tripped, and the
// supervisor settled after turns with nothing to settle (which is what raced
// another worker's commit and took a settle down with an uncaught exception).
//
// The worker writes the answer where the supervisor can read it, before it
// exits. The process status stays the fallback for a worker that never got that
// far, which is exactly the crash case it is good at reporting.
function outcomeCmd
() {
  let code, dir, file, n, record, word

  // Where the supervisor keeps the run, not where this checkout keeps its
  // scratch: the worker runs `bin/loop.mjs` from the main checkout (or a lane,
  // where `canonicalRoot` still finds main), and the supervisor beats to
  // `<checkout>/out/loop`. `LOOP_STATE` is the supervisor's answer, set when it
  // spawns the worker, and it is what makes a lane worker and a --cmd fixture
  // agree with it.
  dir = process.env.LOOP_STATE || Path.join(canonicalRoot(), 'out', 'loop')
  n = workerSlot(dir)
  if (n == 0) {
    // The subsession rig (`bin/loop-prompt.mjs`) has no supervisor to report to,
    // and neither has a person running the prompt by hand. That is not an error.
    console.log('outcome  (no supervisor slot for this session; nothing to report)')
    return 0
  }
  code = Number(args[ 1 ])
  // `Number('')` is 0, so the argument has to be present as well as one of the
  // three answers. Anything else would be recorded as "did work" by accident,
  // which is the failure this command exists to remove.
  if ((args[ 1 ] == undefined) || ([ 0, 1, 2 ].includes(code) == 0)) {
    console.error('loop: outcome wants 0 (landed), 2 (nothing available) or 1 (failed)')
    return 2
  }
  word = (code == 0) ? 'did work' : ((code == 2) ? 'nothing available' : 'failed')
  record = { worker: n, code, why: option('--why') || '', at: new Date().toISOString() }
  file = Path.join(dir, 'worker-' + n + '.outcome.json')
  Fs.writeFileSync(file, JSON.stringify(record) + '\n')
  console.log('outcome  ' + code + '  (' + word + ')' + (record.why ? '  ' + record.why : ''))
  return 0
}

// The slot this turn runs in. `LOOP_WORKER` is set by the supervisor for its
// direct child, but the server runs every agent in one process, so a tool call
// does not inherit it -- the same reason `pick` resolves a lease by session.
// The session it does inherit names the slot in that slot's heartbeat, and the
// `LOOP_WORKER` road is kept for the `--cmd` fixture and a worker run outside
// the server.
function workerSlot
(dir) {
  let i, names, session, slot

  session = process.env.OPENCODE_SESSION_ID
  slot = process.env.LOOP_WORKER
  names = []
  try {
    names = Fs.readdirSync(dir).filter(name => /^worker-\d+\.json$/.test(name))
  }
  catch {
    return 0
  }
  // The fixture road: the supervisor exports the slot, and a `--cmd` worker has
  // no session at all. Trust it rather than re-reading the heartbeat: the slot's
  // record is written just after the child starts, and a fast stand-in can report
  // before it lands.
  if ((slot == undefined) == 0)
    return Number.isInteger(Number(slot)) ? Number(slot) : 0
  i = 0
  while (i < names.length) {
    let n, rec

    n = Number(names[ i ].replace(/^worker-/, '').replace(/\.json$/, ''))
    try {
      rec = JSON.parse(Fs.readFileSync(Path.join(dir, names[ i ]), 'utf8'))
    }
    catch {
      rec = undefined
    }
    if ((rec == undefined) == 0 && (rec.sessionID == undefined) == 0 && (rec.sessionID == session))
      return n
    i += 1
  }
  return 0
}

// A row can be repudiated by its own note -- superseded by work that landed
// first, or already fixed by another row -- and then no worker should be handed
// it. The queue had no way to say so: the row stayed `triage`, `pick --triage`
// kept offering it, and a lane holding its stranded commit kept the lane reserved
// to a row that could never take the commit off the branch (th27). Editing the
// queue by hand was the only answer, and a worker may not write the queue.
//
// So retirement is a verb. `next` is the status a pick never opens and may still
// promote, so the row is kept for the record; `retracted` carries the reason, and
// that field is what tells `rowUnpickable` the row will never be promoted -- which
// is what lets the next pick park its lane instead of refusing it.
function retractCmd
() {
  let id, why

  // A queue write must happen in the canonical checkout. `root` is resolved
  // from the script's directory, so a worker running this from its lane
  // worktree would edit the LANE's queue -- committing a retired row to a branch
  // that is about to be discarded, and leaving main's queue untouched.
  if (canonical() == 0) {
    console.error('loop: retract runs from the main checkout; the lanes have their own worktrees')
    return 1
  }

  id = args[ 1 ]
  if (id == undefined)
    return usage()
  // An empty reason reads as "somebody decided" when the truth is "nobody wrote
  // it down", and the reason is the whole point: it is what the next worker
  // checks the retraction against.
  why = option('--why')
  if ((why == undefined) || (why.trim().length == 0)) {
    console.error('loop: retract wants --why "what superseded it"')
    return 1
  }
  acquireQueueLock()
  try {
    let claim, force, item, q

    q = loadQueue()
    item = q.items.filter(x => x.id == id)[ 0 ]
    if (item == undefined) {
      console.error('loop: no queue item ' + id)
      return 1
    }
    if (item.status == 'done') {
      console.error('loop: retract refuses ' + id + ': it is done, and its hash is the record')
      return 1
    }
    // Retiring a row is deciding that its work must not land, so it is never a
    // stranger's call: a live lease makes the row its holder's, and `--force` is
    // the operator's override.
    force = flag('--force')
    claim = Claims.list(loopDir).filter(c => (c.id == id) && liveClaim(c))[ 0 ]
    if (claim && (ownClaim(claim) == 0) && (force == 0)) {
      console.error('loop: retract refuses ' + id + ': it is held by ' + holderOf(claim))
      console.error('      a row is its holder\'s to retire, or pass --force')
      return 1
    }
    item.retracted = why.trim()
    item.status = 'retired'
    item.notes = ((item.notes || '').replace(/\s+$/, '').length > 0
                    ? item.notes.replace(/\s+$/, '') + ' '
                    : '') + 'RETRACTED: ' + why.trim()
    commitQueue(q, 'loop: retract ' + id + '\n\nLoop-retract: ' + id)
    console.log('retracted ' + id + '  ' + item.retracted)
    return 0
  }
  finally {
    releaseQueueLock()
  }
}

// Whether this process is the one a lease names: the agent's session id, or the
// pid the supervisor recorded for it. `retract` asks, so a worker can retire its
// own lane's obsolete row without `--force` and cannot retire another's.
function ownClaim
(claim) {
  let pid, session

  session = process.env.OPENCODE_SESSION_ID
  pid = workerPid()
  if (session && (claim.sessionID == session))
    return 1
  if (pid && (claim.pid == pid))
    return 1
  return 0
}

// A queue edit is a doc edit, and `land` refuses a dirty doc tree -- so whoever
// writes the queue has to commit it, or the *next* worker's merge dies at the
// last step with a failure it did not cause. `merge` cannot be the one to commit
// it: a worker sits in a lane worktree and its checkout is not the canonical
// one, which is the guard that stops it landing the wrong branch.
//
// `--no-verify` because this commit is two doc files and nothing else: it
// cannot break code, so the code gate has nothing to say about it. Not skipping
// it is a real cost, measured twice: the pre-commit hook runs `check` and the
// fast suite, and either is red for a reason the queue write did not cause (a
// peer's merge in flight, or a container out of inotify instances, when the
// five watch tests fail). `file` then exits 1 with the row written and staged,
// and the next commit that sweeps the index -- `settle` starts with a `git add`
// of the queue it was given -- puts the row on main inside a change that does
// not name it. That is how th31 landed inside a worker's `loop: settle 1
// merge`, and th30's note records the watch rows failing the same way. The
// queue is still gated where a gate is possible: `merge` and `settle` check it
// (`check`), and the push gate runs the suite at the verified tip.
function commitQueue
(q, message) {
  Queue.save(queueFile(), q)
  writeQueueView(q)
  git(root, 'add', 'doc/loop/queue.json')
  if (exists(Path.join(root, 'doc', 'Loop-queue.md')))
    git(root, 'add', 'doc/Loop-queue.md')
  // Nothing staged means another settle (or a peer's note) already committed
  // this state, so there is nothing to say. `git commit` exits 1 there, and
  // before this guard that took a whole supervisor settle down with an uncaught
  // exception -- twice in one run, once as an `index.lock` crash and once as a
  // double settle. A write that changed nothing is not a failure.
  if (ok(root, 'diff', '--cached', '--quiet'))
    return 0
  git(root, 'commit', '-q', '--no-verify', '-m', message)
  return 1
}

// TRY.md is the user's own list of things noticed while using bred -- the
// symptom in the words it was noticed in, before anybody knows where it lives.
// It is the intake `doc/Loop-workers.md` said the rig lacked, and the one source
// that reports what no gate in the repository would ever find.
//
// The file is never written by the loop. The row is the record: `file --try <n>`
// files an entry and puts its own words on the row as `try: <text>`, and a
// verdict is the existing `retract --why`. `try` derives each entry's status
// from the queue, so there is no second place to keep in step -- and a
// re-worded entry reads as new, which is right, because it is a new report.
//
// One entry per line, because that is how the file is written. Blank lines and
// `#` headings are skipped, so it can grow sections.
function canonicalRoot
() {
  let first

  if (canonical())
    return root
  first = lines(tryGit(root, 'worktree', 'list', '--porcelain')).find(l => l.startsWith('worktree '))
  return first == undefined ? root : first.slice('worktree '.length)
}

// `try` is read-only, so unlike `file` it may run in a lane -- but TRY.md and
// the queue both live in the main checkout, and answering from a lane's stale
// copy would report a landed row as new. `root` follows the script, so it names
// the lane when the tool is run from one.
function tryPath
() {
  return Path.join(canonicalRoot(), 'TRY.md')
}

function tryEntries
() {
  let lines_

  if (exists(tryPath()) == 0)
    return undefined
  lines_ = Fs.readFileSync(tryPath(), 'utf8').split('\n').map(line => line.trim())
  return lines_.filter(text => (text.length > 0) && (text.startsWith('#') == 0))
}

// Case and spacing are what a re-typed entry gets wrong; the words are the key,
// so `file --try` and `try` always agree about which row an entry has.
function tryKey
(text) {
  return String(text).toLowerCase().replace(/\s+/g, ' ').trim()
}

function tryRow
(q, entry) {
  let key

  key = tryKey('try: ' + entry)
  // Rows are appended as the queue grows, so the last match is the newest: a
  // re-filed entry supersedes the row that filed it before.
  return q.items.filter(i => tryKey(i.repro || '') == key).pop()
}

function tryStatus
(row) {
  if (row == undefined)
    return 'new'
  if (row.retracted)
    return 'verdict ' + row.id + ': ' + row.retracted
  if (row.status == 'done')
    return 'landed ' + row.id + ' ' + (row.doneHash || '')
  return 'filed ' + row.id + ' (' + row.status + ')'
}

// One line of `try`: the entry, and the row the queue already has for it.
function tryStatusRow
(q, text, i) {
  let row

  row = tryRow(q, text)
  return { n: i + 1, id: row == undefined ? undefined : row.id, status: tryStatus(row), text }
}

// A verdict's reason is a paragraph, not a column: printing it after the entry
// would run the two together and the padding cannot help past 24 characters.
function sayTry
(e) {
  if (e.status.startsWith('verdict ')) {
    console.log(String(e.n).padStart(3) + '  ' + e.status)
    console.log('     ' + e.text)
    return
  }
  console.log(String(e.n).padStart(3) + '  ' + e.status.padEnd(24) + '  ' + e.text)
}

function tryCmd
() {
  let entries, q, out

  entries = tryEntries()
  if (entries == undefined) {
    console.error('loop: no TRY.md at ' + tryPath())
    return 1
  }
  q = Queue.load(Path.join(canonicalRoot(), 'doc', 'loop', 'queue.json'))
  out = entries.map((text, i) => tryStatusRow(q, text, i))
  if (flag('--json')) {
    console.log(JSON.stringify({ file: tryPath(), entries: out }, null, 2))
    return 0
  }
  console.log('try        ' + tryPath())
  out.forEach(sayTry)
  if (out.some(e => e.status == 'new')) {
    console.log('')
    console.log('file one: bin/loop.mjs file --try <n> --files a,b   (the entry is the repro)')
  }
  if (out.some(e => e.status.startsWith('filed ')))
    console.log('a verdict: bin/loop.mjs retract <id> --why "why it is not work"')
  return 0
}

// The door the rig never had: a symptom somebody noticed becomes a row. It files
// `triage`, not `ready`, because a symptom is not an item until a failing test
// pins it -- that is what triage means here, and a triage worker's job is to
// write that test and promote the row.
function fileCmd
() {
  // A queue write must happen in the canonical checkout. `root` is resolved
  // from the script's directory, so a worker running this from its lane
  // worktree would edit the LANE's queue -- committing a done row to a branch
  // that is about to be discarded, and leaving main's queue untouched. Silent,
  // and it is the same trap `merge` refuses for.
  if (canonical() == 0) {
    console.error('loop: file runs from the main checkout; the lanes have their own worktrees')
    return 1
  }

  acquireQueueLock()
  try {
    return fileLocked()
  }
  finally {
    releaseQueueLock()
  }
}

function fileLocked
() {
  let area, entry, entries, files, id, lane, n, notes, q, repro, source, title, tryN

  q = loadQueue()
  tryN = option('--try')
  entry = undefined
  entries = undefined
  if (tryN) {
    let existing

    entries = tryEntries()
    if (entries == undefined) {
      console.error('loop: --try wants TRY.md at ' + tryPath())
      return 2
    }
    n = Number(tryN)
    if ((Number.isInteger(n) == 0) || (n < 1) || (n > entries.length)) {
      console.error('loop: --try wants an entry number from 1 to ' + entries.length)
      return 2
    }
    entry = entries[ n - 1 ]
    // The entry is the reproduction -- it says what the user saw -- so the flag
    // that rewrites it would break the link `try` reads back. How the worker
    // reproduced it belongs in --notes.
    if ((option('--repro') == undefined) == 0) {
      console.error('loop: --try carries the entry as the repro; put what you saw in --notes')
      return 2
    }
    existing = tryRow(q, entry)
    if (existing) {
      console.log('already  ' + existing.id + '  ' + tryStatus(existing))
      console.log('nothing filed: an entry is filed once, so that row is its record')
      return 2
    }
    repro = 'try: ' + entry
  }
  else
    repro = option('--repro')
  title = option('--title')
  if (tryN && (title == undefined))
    title = entry
  if ((title == undefined) || (title.length == 0)) {
    console.error('loop: file wants --title "what is wrong", or --try <n> to file a TRY.md entry')
    return 1
  }
  // An empty reproduces field reads as "there is no reproduction" when the truth
  // is "nobody wrote it down", and it is what a triage worker starts from.
  if ((repro == undefined) == 0 && (repro.trim().length == 0)) {
    console.error('loop: --repro is empty; write the symptom, or leave the flag off')
    return 2
  }
  files = (option('--files') || '').split(',').map(f => f.trim()).filter(f => f.length > 0)
  if (files.length == 0) {
    console.error('loop: file wants --files a,b: a row with no file set cannot be gated')
    return 2
  }
  notes = option('--notes')
  source = option('--source') || (tryN == undefined ? 'human' : 'try')
  if ([ 'human', 'hunt', 'lane', 'triage', 'measure', 'try' ].includes(source) == 0) {
    console.error('loop: --source must be human, hunt, lane, triage, measure or try')
    return 2
  }
  area = option('--area') || suggestArea(files)
  lane = option('--lane') || suggestLane(files, q, leasedLanes())
  id = freeId(q, area)
  q.items.push({ id,
                 area,
                 lane,
                 type: 'triage',
                 status: 'triage',
                 source,
                 title,
                 files,
                 repro,
                 notes })
  // No `Loop-item:` trailer: that means "this commit did this item", which
  // `check` requires to be a done row. Filing a symptom is not doing it.
  commitQueue(q, 'loop: file ' + id + '\n\nLoop-file: ' + id)
  console.log('filed    ' + id + '  ' + area + '  ' + lane + '  triage')
  console.log('files    ' + files.join(' '))
  if (entry)
    console.log('try      entry ' + n + ' of ' + tryPath())
  if (repro)
    console.log('repro    ' + repro)
  console.log('next: a triage worker writes the failing test, then promotes it to ready with a proof')
  return 0
}

// An id unique within the area, so a human report does not collide with a
// generated one. Kept short because it is typed and read in a queue row.
function freeId
(q, area) {
  let n

  n = 1
  while (q.items.some(i => i.id == (area[0] + 'h' + n)))
    n += 1

  return area[0] + 'h' + n
}

// The area follows the files, since that is what the row's gating depends on.
function suggestArea
(files) {
  if (files.some(f => f.startsWith('js/man') || f.startsWith('test/man')))
    return 'man'
  if (files.some(f => f.startsWith('ext/code') || f.startsWith('test/code')))
    return 'code'
  if (files.some(f => f.startsWith('bin/') || f.startsWith('test/loop')))
    return 'tooling'
  // `core` is the catch-all: js/*.mjs and the extensions that have no area of
  // their own. Only `ext/code` is an area, so it is named above.
  return 'core'
}

// The lane follows the files too, and for the same reason: the lane is the
// worktree the row will be done in, so a filing that always took a1 reserved
// one lane and left the others idle. `doc/Loop-workers.md` says `file` defaults
// the lane from the files; it did not, and every human/hunt row landed on a1.
//
// Two steps, in the order that matters:
//
//  1. A file an open row already names has an owner -- the lane that row is on
//     -- so a report about that file goes there. This is the useful answer: the
//     work will be done beside the row that already knows the file.
//  2. Otherwise take the least loaded lane, so a filing cannot pile onto a busy
//     one. Load is the count of open rows (not `done`, so finished work does not
//     keep a lane looking busy), and an empty queue gives a1.
//
// A lane that does not exist is never suggested: the picker would then hand out
// a row no worktree can take.
//
// Nor is a lane a worker is in, while a lane that no worker holds exists. The
// row is useless until a worker can take it, and `pick --claim` refuses a lane
// with a live lease, so a report filed there waits for that lease to end -- and
// a report is filed most of all while somebody is working (th35).
function suggestLane
(files, q, leased) {
  let candidate, lanes, load, owners

  lanes = laneNames()
  load = laneLoads(lanes, q.items.filter(openWork))
  owners = ownerLanes(files, lanes, q)
  // Step 1: a file an open row already names has an owner.
  candidate = (owners.length > 0) ? owners : lanes
  if (leased) {
    let idle

    idle = candidate.filter(lane => (leased.includes(lane) == 0))
    if (idle.length > 0)
      candidate = idle
  }
  // Step 2: the least loaded of what is left, so a filing cannot pile onto a
  // busy lane. A tie is broken round-robin from the newest row's lane, because
  // an empty queue leaves every lane at load 0: taking the first candidate made
  // every report filed after a drain land on a1 (th52), and `pick` hands out one
  // item per lane, so the second report waited behind the first for nothing.
  return leastLoaded(afterLastRow(candidate, q), load)
}

// The candidates reordered to start just after the lane the newest row sits on.
// Rows are appended, so that row is the last one filed: the next filing takes
// the lane after it and wraps, which is a round-robin over filings that needs no
// open row to work from. With no row at all, or a lane that is not a candidate,
// the order stands and the first candidate takes it.
function afterLastRow
(candidate, q) {
  let i, last

  if (q.items.length == 0)
    return candidate
  last = q.items[ q.items.length - 1 ].lane || 'a1'
  i = candidate.indexOf(last)
  if (i == -1)
    return candidate
  return candidate.slice(i + 1).concat(candidate.slice(0, i + 1))
}

// The lanes a worker is in right now, by the same lease `pick --claim` refuses
// on. Only the lease is asked: dirt and a stranded commit are answered by
// refusing the lane at pick time, and moving another worker's commit is not a
// filing's job.
function leasedLanes
() {
  let leased

  leased = []
  Claims.list(loopDir).forEach(c => {
                                 if (liveClaim(c) && (leased.includes(c.lane) == 0))
                                   leased.push(c.lane)
                               })
  return leased
}

function laneNames
() {
  let lanes, n

  lanes = []
  n = 1
  while (n <= laneCount()) {
    lanes.push('a' + n)
    n += 1
  }
  return lanes
}

// How many open rows each lane already holds. `done` is left out: finished work
// must not keep a lane looking busy, or the next filing would avoid it forever.
function laneLoads
(lanes, open) {
  let load, i

  load = {}
  lanes.forEach(l => load[ l ] = 0)
  i = 0
  while (i < open.length) {
    let lane

    // A row on a lane the rig does not provision is not this lane's load.
    lane = open[ i ].lane || 'a1'
    if (lanes.includes(lane))
      load[ lane ] += 1
    i += 1
  }
  return load
}

// Whether a row is open work. `retract` leaves a row in the queue as the record
// of a decision -- `next`, so no pick offers it -- and that retirement is what
// makes its files and its lane free. Asking only "is it done?" made a retired
// row the owner of its files, so a refile of the same symptom was sent back to
// the lane it died on: ch183's verified fix was refiled as ch185 onto a3, which
// another worker held, and the two commits shared a branch until that lane reset
// and stranded it; ch189 did the same to a2 as ch190. It also counted retired
// rows as load, so a lane with nothing but them looked busy, and as `open` in
// `status`'s area line, which is how "core: 20 open" came to mean four.
function openWork
(item) {
  return ((item.status == 'done') == 0) && (Queue.isRetracted(item) == 0)
}

// The lanes that already hold an open row naming one of `files`.
function ownerLanes
(files, lanes, q) {
  let owners, i

  owners = []
  i = 0
  while (i < q.items.length) {
    let item

    item = q.items[ i ]
    if (openWork(item) && (item.files || []).some(f => files.includes(f)))
      addOwner(owners, lanes, item.lane || 'a1')
    i += 1
  }
  return owners
}

function addOwner
(owners, lanes, lane) {
  if ((lanes.includes(lane) == 0) || owners.includes(lane))
    return owners
  owners.push(lane)
  return owners
}

// The least loaded of `lanes`, with the earlier lane winning a tie so the answer
// is stable rather than whatever order the queue happened to be read in.
function leastLoaded
(lanes, load) {
  let best, i

  best = lanes[ 0 ]
  i = 1
  while (i < lanes.length) {
    if (load[ lanes[ i ] ] < load[ best ])
      best = lanes[ i ]
    i += 1
  }
  return best
}

// The body of `settle`, without the canonical checkout guard: `merge` runs it
// under the integration lock, where the checkout is already known to be main's.
// Returns the same shape the command reports, so the two cannot drift.
function applyMerges
() {
  let log

  log = readMerges()
  if (log.length == 0)
    return { log: 0, applied: 0, corrected: 0, problems: [] }

  acquireQueueLock()
  try {
    let applied, corrected, i, q

    q = loadQueue()
    applied = 0
    corrected = 0
    i = 0

    while (i < log.length) {
      let item, landed, rec

      rec = log[ i ]
      i += 1
      item = q.items.filter(x => x.id == rec.id)[ 0 ]
      if (item == undefined)
        continue
      // A done row is skipped, but its hash is still checked: a landing whose
      // commit `land` rewrote names a commit main does not contain, and the row is
      // done already -- so no later merge would ever correct it. That is the
      // state main was in when th44 was filed: five rows marked by today's merges.
      if (item.status == 'done') {
        landed = landedCommit(item, item.doneHash)
        if (landed && (landed == item.doneHash) == 0) {
          item.doneHash = landed
          corrected += 1
        }
        continue
      }
      // Idempotent: a line for an item already marked is skipped, so running
      // settle twice, or after a crash, changes nothing.
      landed = landedCommit(item, rec.hash)
      Queue.finish(q, rec.id, landed == 0 ? rec.hash : landed)
      // A triage row was gated on a `Loop-proof:` trailer, and the row had no
      // proof of its own. Write it here, once, so the derived queue says how the
      // item was gated: `finish` sets the status and hash but knows nothing about
      // where the gate came from.
      if (rec.proof && (item.proof == undefined))
        item.proof = rec.proof
      if (rec.already)
        item.note = (item.note ? item.note + ' ' : '') + 'already integrated; nothing merged'
      applied += 1
    }

    if ((applied == 0) && (corrected == 0))
      return { log: log.length, applied: 0, corrected: 0, problems: [] }

    commitQueue(q, 'loop: settle ' + applied + (applied == 1 ? ' merge' : ' merges') +
                   (corrected > 0 ? ', ' + corrected + (corrected == 1 ? ' hash' : ' hashes') : ''))
    return { log: log.length, applied, corrected, problems: Queue.check(q) }
  }
  finally {
    releaseQueueLock()
  }
}

function settleCmd
() {
  let res

  // A queue write must happen in the canonical checkout. `root` is resolved
  // from the script's directory, so a worker running this from its lane
  // worktree would edit the LANE's queue -- committing a done row to a branch
  // that is about to be discarded, and leaving main's queue untouched. Silent,
  // and it is the same trap `merge` refuses for.
  if (canonical() == 0) {
    console.error('loop: settle runs from the main checkout; the lanes have their own worktrees')
    return 1
  }

  res = applyMerges()
  if (res.log == 0) {
    console.log('settle   0 merges logged; nothing to do')
    return 0
  }
  if ((res.applied == 0) && (res.corrected == 0)) {
    console.log('settle   ' + res.log + ' logged, 0 to apply')
    return 0
  }
  res.problems.forEach(p => console.log('problem  ' + p))
  console.log('settle   applied ' + res.applied + ' of ' + res.log +
              (res.corrected > 0 ? ', ' + res.corrected + ' hash(es) corrected' : ''))
  return res.problems.length > 0 ? 1 : 0
}

function markCmd
() {
  let file, pairs

  file = queueFile()
  pairs = args.slice(1)

  if (pairs.length == 0) {
    console.error('loop: usage: bin/loop.mjs mark <id>=<hash> [<id>=<hash> ...]')
    return 2
  }

  acquireQueueLock()
  try {
    let i, q

    q = loadQueue()
    i = 0

    while (i < pairs.length) {
      let parts, pair

      parts = pairs[ i ].split('=')
      pair = (parts.length == 2) && (parts[ 1 ].length > 6)
      if (pair == 0) {
        console.error('loop: mark wants <id>=<hash>, got ' + pairs[ i ])
        return 1
      }
      Queue.finish(q, parts[ 0 ], parts[ 1 ])
      i += 1
    }

    Queue.save(file, q)
    console.log('marked   ' + i + ' item(s) done in ' + file)
    console.log('next: commit it on the round branch with the record, then: bin/loop.mjs land <n>')
    return 0
  }
  finally {
    releaseQueueLock()
  }
}

function landCmd
() {
  let n, work, tip, res, trailer, ms

  n = Number(args[ 1 ])
  if (n == 0)
    return usage()
  work = 'loop/r' + n
  tip = revParse(root, work)

  if (tip == 0) {
    console.error('loop: no ' + work)
    return 1
  }

  trailer = git(root, 'log', '-1', '--format=%B', work).match(/^Loop-verify: [0-9a-f]+$/m)
  if (trailer == undefined) {
    console.error('loop: ' + work + ' has no Loop-verify trailer.')
    console.error('      Write doc/loop/round-' + n + '.md on it and commit with')
    console.error('      Loop-round: ' + n + ' and Loop-verify: <the tip the suite passed>.')
    return 1
  }

  res = Merge.land(root, { work, verify: trailer[ 1 ] })
  if (res.ok == 0) {
    console.error('loop: land refused: ' + res.why)
    return 1
  }

  console.log('landed   main -> ' + res.tip.slice(0, 8) + '  (' + res.why + ')')
  ms = recordRoundDuration()
  if (ms > 0)
    console.log('round    ' + Clock.duration(ms) + ' from round start to land')
  console.log('next: mark each merged item done in doc/loop/queue.json with its lane hash')
  return 0
}

// `process.exit(code)` does not flush stdout: it ends the process now, and
// whatever is still queued for a pipe is dropped. `status --json` on a real
// queue is ~260KB, many times a pipe buffer, so the document arrived torn at
// exactly 64KiB and every machine reader got "Unterminated string in JSON".
// Setting `exitCode` instead lets node drain the stream and exit when it is
// empty, with the same status. Nothing in this tool keeps the loop alive (no
// timers, no servers), so the drain is the only outstanding work.
process.exitCode = main()
