# Unattended agent loop

Status: **the round-based path, and its history.** This protocol ran seventy
rounds; `round` and `land` still work, but the rig in use since 2026-11-26 is
the worker loop in `doc/Loop-workers.md`, where one worker takes one item to
`main` by `merge`. That file names the sections below that stay authoritative
(the gate, "Rules that earned their place", the round table, and
`doc/Man.md`'s scoreboard). The queue is `doc/loop/queue.json` and
`bin/loop.mjs status` is the live account of a run -- neither is copied here.

At the handover after round 69 (2026-11-25) main was that round's tip, green,
with `doc/loop/plan-agreed.md` implemented through P6's cadence and P6's lane
pool and area-aware picks parked by the plan's own criterion. Man measured 0
lost words in every section and 19 of 20 event types were translated. The
bounded event-union hunt after round 47 filed three code triages (c10–c12),
recorded in `doc/loop/hunt-2026-11-25.md`. The designs this file and the worker
rig supersede are `doc/Loop-upgrade.md` and `doc/loop/plan-2026-11-24.md`, kept
for their reasoning. `doc/loop/round-<n>.md` is the per-round record; `out/loop/`
in a checkout holds a run's live state and `bred-loop/` in the session's
worktree root holds the leases and scratch.

The run is no longer the only thing moving `main`: other agents and the user
commit to it while the loop works. The protocol now assumes that (see "Working
on a moving main") instead of expecting a quiet tree.

Run 2, 2026-11-25: armed at 15:54Z for eight hours (stopNew 23:09Z), rounds 64
to 69. Six rounds used the tool's gate unchanged: red at base, green after the
rebase, one suite at the integrated tip, the record on `loop/r<n>`, one
fast-forward. Section 1 reached 0 lost words at round 64 and every section has
measured 0 since. Rounds 65 and 68 each caught a lane whose proof was green but
whose change was wrong in a way only the measurement or a second reading found
(b9's `\t` cost 78 words; p141's brief hid a test that enshrined the bug).

Run 1, 2026-11-25: the run armed at 15:15Z for eight hours (stopNew 22:30Z) was
stopped on the human's instruction after round 63, at 15:48Z — 6h42m before
stopNew, with that round landed and `check` clean, not at a named failure.
Nothing was left unlanded: both groom helpers' proposals are filed. A fresh
session needs an armed clock before its first round, because it is then
`stopped`; only the user arms it (`bin/hours N`), a session never does.

`$LOOP` below is the container-local scratch directory; `out/loop/` is the run
state every container and the host can read:

    LOOP=$BRED_WORKTREE_ROOT/bred-loop

The queue, the leases, the measurement history and the lease-aware `land` are
implemented; the durable driver and the pipeline cadence from
`doc/Loop-upgrade.md` are not, and the agreed plan parks the scheduling half
(lane pool, area-aware picks) as well. Do not re-derive those from the proposals:
read `doc/loop/plan-agreed.md` for what was dropped and why.

The queue is tracked because the previous run's `$LOOP` was keyed to a session
that ended, and its queue went with it. Claims, round logs and the rest of a
run's scratch stay untracked; the work, the round tips and this file survive
anything.

The loop is not a script. It is one agent acting as the scheduler: it writes a
brief per lane, dispatches the lanes in parallel, merges their branches one at a
time, and keeps the scoreboard. The lanes never talk to each other, so the
value depends on them owning disjoint files.

## The prompt

`doc/Loop-prompt.md` holds the prompt to hand a fresh agent (build mode, from
the repository root). It is short on purpose: it points at this file for the
protocol and at `doc/Loop-queue.md` for the work. The only thing it cannot
carry is the deadline — the clock in `out/loop/clock.json` is per-session and a
fresh session has none — so state the deadline when you hand it over, or the
agent will choose its own.

## Where state lives

There are two untracked directories, and they differ in what they cross. State a
reader in another container must see goes in `out/loop/` inside the checkout,
which every container and the host mount. State that means something only in the
container that wrote it — a lease, a lock — goes in `$LOOP`, the session's
worktree root. Two places that do **not** work: `/tmp` is container-local (a
`/tmp/opencode` state directory was wiped mid-run once), and `~` is
container-local too — only `src/bred`, `worktrees/<session>`, `sessions` and
`fresh/main` are shared with the host.

Tracked (the record, survives anything):

- `doc/Loop.md` — this file: protocol, prompt, round history, current numbers.
- `doc/loop/queue.json` — the queue and each item's proof; the only source.
- `doc/Loop-queue.md` — the queue view: every item, its files, its status and
  its `done:<hash>`, generated from `queue.json` by `bin/loop.mjs report
  --write`. Losing the session costs the briefs, not the queue.
- `doc/loop/round-<n>.md` — one short record per round: lanes, tips, parked
  branches, the measurement and what it was measured on.
- the commits themselves; every merged round is a fast-forward on `main`.

Untracked run state, `out/loop/` — `bin/loop.mjs status` prints it as `state`:

- `clock.json` — the run's clock: start, deadline, stopNew, state. A fresh
  session inherits it and `bin/loop.mjs clock` can refuse a round. It is written
  by `bin/hours N` and read by `bin/loop.mjs clock`, `round`, `bin/loop-run.mjs`
  and `bin/loop-prompt.mjs`, all of which resolve it from the *git common
  directory*, so a lane reads the live clock instead of the copy its branch
  happened to commit. Untracked on purpose: it was tracked in `queue.json` `run`
  until round 48's design was replaced, and that made every arming a commit.
- `supervisor.json`, `worker-<n>.json`, `worker-<n>.pid`, `worker-<n>.log` — the
  rig's heartbeats, each worker's pid and that worker's own output. A heartbeat
  is alive by its age, not its pid, so another container can read it.
- `log.jsonl` — the run's event log (spawn, exit, merge, drain, stopped), capped.
- `prompt-<n>.log` — the prompt a subsession worker was given; `status` prints
  its tail for a worker that has exited.
- `carry.json` — uncommitted lane work the next worker inherits, keyed by lane.
- `drain` — a stop request for a running supervisor, honoured after the workers
  running at the time finish their items.

Untracked container-local scratch, `$LOOP` — `status` prints it as `scratch`:

- `claims/<id>.json` — one lease per item an agent is working on, created with
  `O_EXCL` so two lanes cannot take the same item. It stays container-local
  because a lease names a pid, and only the container that wrote it can ask
  whether that pid is alive.
- `round.lock` — the merge lock, held by a round or an item merge; a holder that
  is dead on this host is taken over rather than refusing the merge forever.
- `last-round.json` — the round's start and its measured duration, which is what
  the budget's ETA uses.
- `round-<n>-suite.log` — the merge, suite and check output for round N.
- `<lane>.patch` — the uncommitted diff a parked lane left, so the work is there
  to read without knowing which branch to diff.
- `measure-<area>-<tip>/` — the worktree an area measurement ran in.
- `verify-red/`, `verify-round/` — throwaway worktrees at a tip, where the gate
  runs, so the user's checkout is untouched.

Losing `$LOOP` costs the leases and the round logs, not the work or the queue: the
commits, `doc/Loop-queue.md`, `doc/loop/round-<n>.md` and the suite are the
source of truth.

## Areas, measures and the queue

An **area** is a named module set plus a queue namespace: `man`, `code` (the
opencode UI in `ext/code`), `core` (the editor model) and `tooling`. Areas are
columns in one queue, not separate loops.

- `doc/loop/queue.json` is the source. `doc/Loop-queue.md` is generated from it
  by `bin/loop.mjs report --write`, and `check` fails when the two drift.
- Each area has a `measures` entry: `command`, `budget` in seconds and
  `population`. `bin/loop.mjs measure --area <name>` runs it in a worktree of
  the tip; `--area all` runs every area, each within its budget, and writes one
  record per tip and area into `doc/loop/history.jsonl`. A failing area does not
  hide the others: the run says `some areas failed` and keeps what it measured.
- An item carries `area`, `type`, `proof`, `files`, `exclusive`, and optionally
  `source` and `repro`. The `type`s are `fix`, `triage`, `verify`, `measure`,
  `hunt` and `infra`; `hunt` (a bounded generator run that files items) and
  `infra` (a harness whose proof is that it finds a planted failure) are
  scheduled deliberately and never handed out by `pick`.
- `source` records where an item came from — `measure`, `lane`, `triage`,
  `hunt` — so the question "is the measure still producing work" is answerable.
- Coverage is a floor and an alarm, not a target: an item filed on a coverage
  gap alone is parked by the red gate. `doc/loop/laws.md` records the one
  generator that was tried and found nothing, and why the harness is kept.
- `land` refuses while `doc/` is dirty: the aggregate docs belong in the round's
  record commit, and seventeen rounds once sat uncommitted behind their absence.

## How a round works

0. `bin/loop.mjs clock` first, every round. It prints the elapsed time, the
   round budget and `can-start`. Start a round only when it says `can-start
   1`; `round` refuses otherwise, and a run with no clock is a refusal too.
   Finishing before `stopNew` with dispatchable work is a failed run, not a
   short one.
1. `bin/loop.mjs status` is the re-entry point: tip, the last round record, lane
   tips, queue counts, claims, parked branches, dirty paths. `pick` returns
   the ready items whose files are disjoint and neither dirty nor hot.
2. Mark the chosen items `in-round` in `doc/loop/queue.json` (then
   `report --write`), and write `$LOOP/lane-<id>.md` for each: the worktree,
   the item, the files it owns and the proof already in its queue row. Run
   `bin/loop.mjs lanes-up`, then dispatch each lane as a background subagent:
   call the native `subagent` tool directly (agent `general`, `background`),
   not through `execute`. `subagent` is a native harness tool, so the
   `execute` catalog's "the catalog is complete" note says nothing about it.
   Each lane reads `rules.md`, works only in its worktree and files, commits
   once with a `Loop-item: <id>` trailer, and never merges, rebases or
   pushes. If dispatch is genuinely impossible, stop and name the tool you
   tried: doing the lanes' work in the scheduler's own context is a different
   run, not a slower one.
3. `bin/loop.mjs round <n> --items ...` builds `loop/r<n>` from main, rebases
   each lane onto it, and gates it: files inside the queue row, proof red at
   base with the lane's test files, proof green after the rebase. A failing
   lane is parked with its patch; the suite and `npm run check` run once at
   the integrated tip (`$LOOP/round-<n>-suite.log`).
4. `bin/loop.mjs measure --area <area> --tip <tip>` measures the areas the
   round touched and appends `doc/loop/history.jsonl`. Measure what the round
   changed: a man round that also sweeps core and code spends most of its
   fixed cost learning nothing. Run `--area all` at the final tip, and after
   a round that spans areas. Write `doc/loop/round-<n>.md` on `loop/r<n>` and
   commit it there with `Loop-round: <n>` and `Loop-verify: <tip>`.
5. `bin/loop.mjs land <n>` fast-forwards main once, refusing unless the
   recorded tip is on the branch and only docs follow it. Then mark the merged
   items `done` with their lane hashes in `queue.json` and `report --write`.
6. Check the clock with `bin/loop.mjs clock`; stop starting rounds at
   `stopNew`.

## Throughput

One item per round spends about five minutes of machine time before any lane
work. Measured on 2026-11-25 at rounds 51–52: `measure --area all` took 2m30
from the gate to its last record (man about 1m40, core 49s, code under a
second); the post-merge verify at `land` took 1m04 (check plus the full suite,
in the canonical checkout); and the round's own suite and check are the same
two commands again at the tip. The lane itself took 1–3 minutes. That is 8–9
items/hour, and the fixed cost, not the lane, sets the rate.

- **Batch one file's items.** `js/man-parse.mjs` is one lane, so the man tail
  cannot be parallel; it can only be batched. Take items on one lane whose
  `files` and `proof` are identical, add a queue row for the batch that owns
  the union and that one proof, and let one lane fix two or three of them in
  one commit. Each absorbed item keeps its own test and is marked `done` with
  the batch's hash and a note naming the batch. Three items in one round pay
  the fixed cost once instead of three times.
- **Measure what the round touched.** `--area all` every round is policy, not
  proof: a man round that also sweeps core and code learns nothing.
- **Groom while the lanes run.** Dispatch a groom helper (see "Helpers") after
  the round's lanes: waiting on a lane is the only free time in a run.

## Helpers

The scheduler's context is the run's scarcest resource: every file it reads,
every diff it prints and every log it keeps stays in the transcript, and the
transcript is what fills. The reading that only produces a small decision
belongs to a subagent.

- **Groom helper** — when fewer than three rows are `ready`, it reads the code
  and the page or fixture, proves the difference, writes a failing test, leaves
  it uncommitted in its own worktree, and writes `$LOOP/proposal-<n>.json`.
  Dispatch it after the round's lanes, so it works while they do.
- **Brief helper** — when the next round is already stocked, it reads the
  picked rows and writes `$LOOP/lane-<id>.md` for each, returning the paths and
  one line each.

A helper is a leaf: it does not dispatch, does not run `round`, `land` or
`mark`, does not touch the clock, and does not edit `doc/loop/queue.json`. The
scheduler applies its proposals with `bin/loop.mjs apply <file>` — validated,
atomic, and it regenerates the view. The scheduler keeps the clock, the pick,
the dispatch, the gate, the measurement, the land and `check`: those outputs are
small, and they are the invariants that catch a mis-merged round.

The scheduler does not read `js/`, `ext/` or `test/` to decide what to do. If
it is reading source, it is doing a lane's or helper's job: write a brief or a
proposal instead. Marks are audited with `check`, not by diffing commits.

### A proposal

One JSON file, `{ "items": [ ... ] }`, each item an id plus the fields to set:
`status`, `type`, `title`, `files`, `proof`, `notes`, `lane`, `area`, `source`,
`repro` or `exclusive`. A new row needs `"new": 1` and a free id. The tool
refuses unknown fields and ids, a `done` row (use `mark`), a `ready` row
without a proof, an absolute path and a missing lane, and writes nothing if any
item in the batch fails.

## Working on a moving main

`main` is not quiet: the user and other agents commit to it while the loop
works, so the loop must never assume that the tree it started from is the tree
it merges onto.

- **Pin the base, and re-test after the rebase.** A clean rebase proves the
  text did not clash, not that the code still agrees: two agents can rewrite
  the same function in different hunks. Each item ships one proof command in
  `queue.json`, and `round` runs it at the base (it must fail) and after the
  rebase (it must pass). A lane that fails either is parked, not merged.
- **Park, never reset, unmerged work.** `round` renames a lane branch that
  could not merge to `<branch>-r<n>-aborted`, writes its patch under `$LOOP`,
  and cuts a fresh branch from the integration tip. The commit stays reachable
  and is listed in the round record. A lane is reset only when its branch is
  an ancestor of `main` and its tree is clean; `lanes-up` checks that.
- **The suite runs at the integrated tip in its own worktree.** `round` builds
  `loop/r<n>`, adds a detached verify worktree at its tip, provisions
  `node_modules`, `lib/` and `ext/*/lib`, and runs mocha and `npm run check`
  there (`$LOOP/round-<n>-suite.log`). The user's checkout can be dirty,
  mid-edit or mid-checkout without affecting the round. If `main` moved,
  `land` refuses and the round is re-gated on the new base.
- **A failing suite is attributed, not accepted.** When the suite fails at
  `TIP`, run it at `base`; if `base` is green, merge the round's lane branches
  one at a time in a scratch worktree, running the suite after each, to name
  the lane. Only then write the round record.
- **Hot and dirty files are outside claims.** Before dispatch, list the paths
  in `git status --porcelain` and the paths touched by `git log --since='2
  hours ago'`, leaving out commits this loop made itself (recorded in `state`
  as `own`, so its own round tips do not freeze their files for the next
  round). An item whose files intersect the outside set is `next`, not
  `ready`, even if its lane is free. The `files` column in the queue makes
  this mechanical.
- **A locked index is "main busy".** The tool retries the fast-forward and a
  rebase once after the lock is gone. Only a real conflict parks a lane.
- **The record names its tip.** `doc/loop/round-<n>.md`, the measurement and
  the `Current state` block all say which commit and which page population
  they describe. A package update (the corpus page count moving) is a
  population change, not a parser regression.

## Lanes

- **a1 parser** — `js/man-parse.mjs`, `js/man-char.mjs`, `js/man-roff.mjs` and
  their tests.
- **a2 viewer** — `js/man.mjs`, `js/point.mjs`, `js/wode*.mjs`, `js/view.mjs`,
  `js/mode.mjs` and their tests.
- **a3 other** — everything else.

Never put two parser items in one round: `js/man-parse.mjs` is 3000 lines and two
correct patches can merge cleanly and still disagree. Lanes never edit this file;
the loop owns it, which removes the one line every lane would otherwise touch.

The lists above are the man defaults. The lane labels are worktree names, not
ownership: the authoritative ownership for an item is its `files` in
`doc/loop/queue.json`, and that is what the merge gate diffs against — a commit
outside the row parks, whichever lane made it. An item may move to a different
lane, or to another area, if its files are free.

## Rounds so far

| # | theme | tip | headline |
|---|-------|-----|----------|
| 1 | corpus + coverage | `421181e` | two escape hangs found by fuzzing; valid-page fuzz generator; colspan styling |
| 2 | links and formats | `9865dd4` | `Ex`/`Rv` need `-std`; compressed bytes refused by magic; `Scroll` cache event |
| 3 | claims and structures | `89c298a` | table with no format is refused; closed views cannot report ready; `man-diff` ignores sentence punctuation |
| 4 | mdoc arguments | `c6a9e71` | `.Ox`/`.Fx`/`.Nx`/`.Dx`/`.Ux` keep their version; `.At` table; one destroy listener |
| 5 | expansion | `4a16624` | `.Xr` name and `.URL` tail expanded; `.sp` in a table body is a request |
| 6 | names | `40eb65d` | bare `.Nm` prints the document name; peer sync and the message log |
| 7 | honesty | `2207c7c` | `.ie`/`.el` block text (bash RESTRICTED SHELL); doc audited against code; `Ev.post` no longer throws out of a timer |
| 8 | verification | `6ae555a` | the corpus gate now gates (181 constructs had been suppressed); `Lb`/`Lx`; raw groff templates skipped |
| 9 | tables | `e597ab2` | one tbl format line per row (324 blocks, 72 pages had multiplied columns); the container check says why it gave up |
| 10 | flake | `8e30e7c` | the `indent` flake reproduced under load: CodeMirror's 20 ms parse budget |
| 11 | finish | `afa6d6f` | per-row table styling; `indent buffer` parsed the whole document (was truncating at 3000 chars); health-check message |
| 12 | verification | `5e531f0` | `\c` joins forward only; `\F`/`\m`/`\M`/`\k`/`\S`/`\v` take their own forms; `.Sm off` starts at the second call; `man -w` stats the whole line first; `man-diff` says what it sampled |
| 13 | mdoc set | `244c425` | `.Lb` table, `.In` `#include`, `.do`, `\n+[reg]`; a background lane is launched, not finished; `man-diff` joins at a source `\:` and reads a cell as a cell |
| 14 | references | `a18cd1b` | `.Rs` quotes `%T` only in a `%B`/`%J` reference; a `\c` tag line stays open across a macro; `man-diff` knows the truncated mdoc banner and `\:` after ":" and "@" |
| 15 | moving main | `2c5b9df` | `.Nm` in a `T{` cell expands; `man-diff --page` prints the total and folds typographic hyphens; the flake hunt OOM'd, the two live lanes merged |
| 16 | bytes + joins | `f3f1539` | `.hla`/`.hpf` accepted; `runToString` can keep bytes (renderer half only); quote fold and source-decided hyphen joins clear section 3 |
| 17 | isolation | `9b8958c` | `.Fc` ends a SYNOPSIS declaration with `;`; the pty's bytes cross IPC; the merged suite was red (test isolation, a2 reverted) and stabilised |
| 18 | first tool round | `c1562d7` | `.Fn` ends a SYNOPSIS declaration with `;`; a colon list names the unreadable part; `flushPeer` reports instead of calling a throw flushed; the tool found two harness bugs on its first real round |
| 19 | subsection state | `74ba52d` | a `.Ss` keeps the top-level section, so `.Fn`/`.Fc` keep the `;` (and `.Nm`/`.In` their synopsis forms); a failed read outranks a later miss |
| 20 | breaks and cells | `8c684ac` | no separator space after `.br`; `man-diff` joins a wrapped cell at the left edge (`man(1)` 2 → 0) |
| 21 | marked commas | `aae6139` | `.br` adds no blank line and consecutive breaks collapse; `man-diff` joins a comma-marked `\:` list break (ps(1) 103 → 95, dmsetup 7 → 5) |
| 22 | cell macros | `00dc308` | a `T{ }` cell runs its text macros; ps(1) 95 → 0, section 1 137 → 42 words |
| 23 | names and quotes | `72e8ca4` | `.SY` expands its name; a quote-only token has an empty key; section 1 42 → 39 words |
| 24 | table options | `3f79ddf` | a `.T&` part inherits the table's global options (tbl/gtbl 7 → 1 each); the files gate parked the first attempt for a row that named one file too few |
| 25 | char table | `ee005d2` | `\[tmu]` is `×` (was `™`); tbl/gtbl clean; the whole table was audited against groff_char(7) |
| 26 | greek | `c3ff554` | `*H`/`*Q`/`*Y` follow groff; `*G` and `*f` queued |
| 27 | unicode names | `0385d60` | `u` names are arrows or canonical hex; non-canonical and unknown names refused |
| 28 | gamma | `5ea6105` | `*G` is `Γ`; the whole capital block matches groff (`*J`/`*V` are not groff names) |
| 29 | phi | `29665b6` | `*f` is `ϕ` (U+03D5); the lowercase Greek block is otherwise correct |
| 30 | strict names | `6943a15` | `..` refused, `char` decimal-only, `va`/`vA`/`an` added |
| 31 | hy | `cbbe080` | `\[hy]` is U+2010; literal `-` and `\-` stay ASCII |
| 32 | ascii u | `01f65ce` | a `u` name is refused only for a plain-glyph ASCII code point; special names resolve |
| 33 | \N | `50a83a6` | `\N` takes decimal digits; hex/exponent forms refuse the page; the row was widened after the gate parked it |
| 34 | \N[..] | `1219a56` | `\N[65]` reads as a bracket argument without widening `unquote()` |
| 35 | surrogates | `e7b1a52` | surrogate code points are refused; the boundaries stay valid |
| 36 | Ex/Rv | `1c115f6` | only a leading `-std` is a flag; the doc's `-exit`/`-nop` claim was wrong |
| 37 | continued lines | `7183a0e` | a `\c` glues to a macro body's first printing line (ttf2tfm 10 → 2); section 1 25 → 16 words |
| 38 | copy mode | `d21a9d5` | an argument is copied then interpreted (ttf2tfm 2 → 0); section 1 16 → 14 words |
| 39 | copy rounds | `6b36716` | each tmac request gets its measured copy rounds (xargs fixed); `man-diff` joins a glued em dash (gittutorial 0, ttf2pk 4 → 2); totals 23 words on 11 pages |
| 40 | arguments | `3bf287c` | a `\c` inside a macro argument continues its line (ttf2pk 0); `man-diff` joins a marked pipe/bracket break (dmsetup 5 → 1); totals 17 words on 10 pages |
| 41 | second area | `f6ff0e7` | `ext/code` recorder + conformance measure (10-event fixture, 9-event live recording, 0 malformed); the reviewer's `)` join (hg 2 → 0); totals 15 words on 9 pages |
| 42 | bars and parts | `c72362c` | a bar inside `.Op Fl` is another flag (ssh-agent 0); `session.text.ended` translates its authoritative text (code 17/2/0); man 13 words on 8 pages |
| 43 | reasoning | `f26a1d0` | `session.reasoning.ended` translates its complete text (code 18/2/0); rpcgen's last word proved to be a footer, not content |
| 44 | brackets and footers | `a3607bd` | `Ns` survives the closing bracket (ssh-copy-id 0); a right-aligned page-string is a footer (rpcgen 0); a thinking block is repaired from the ended text; man 11 words on 6 pages |
| 45 | dash and retry | `8618283` | `.Bl -dash` marks each item in the text model (editline 5 → 0, section 7 clean); `session.retry.scheduled` becomes a retry status (code 19/1); `appendThinking` decides the block per transcript box; man 6 words on 5 pages |
| 46 | copy mode and markers | `4dd8ef8` | copy mode keeps an escaped space (dmstats 2 → 0); a `-dash` list draws a hyphen; man 4 words on 4 pages |
| 47 | device name | `c1f2f38` | a bare `\T` is the letter (tex2aspc 1 → 0); man 3 words on 3 pages |
| 48 | the clock | `9e2a821` | the run clock moves into the tracked queue, `clock` prints the budget, `round` refuses after stopNew; 13 tests, man unchanged |
| 49 | link tails | `fc63c08` | `.UE`/`.ME` keep every trailing argument (tload 1 → 0); man 2 words on 2 pages |
| 50 | join through | `eac2c89` | a `\c` survives a request that draws nothing (dmsetup 1 → 0, section 8 clean); man 1 word on 1 page |
| 51 | compaction | `ab98859` | the four compaction events become a log line per phase; re-gated after an outside doc commit moved main mid-round |
| 64 | placeholder and byte | `40076ad8` | the startup lines are cleared when the prompt is accepted; `\$@` quotes its arguments; `man-diff` folds a mis-encoded byte, taking section 1 to 0 lost words |
| 65 | the man tail | `e219849d` | six batches (a vertical span, 21 char names, `\v(`, an unknown escape, mdoc `.SY`/`.OP`, a literal tab) plus copy-mode `\t`, which the round's own measurement caught as 78 lost words and p145 fixed; `doc/Man.md`'s scoreboard re-measured |
| 66 | a cell, a box, a mode | `df9df3d9` | an empty `.IP` in a `T{` cell and a `.`-only line; a delta drawn once per box, not once per view; `Mode.remove` deletes the stored key |
| 67 | streaming input | `e219849d` | `session.tool.input.delta` becomes a `field: 'input'` delta behind a streaming guard; `seqMode` walks `buf.minors`; a `.`-led table-row comment owns no row |
| 68 | a space key | `8fed11c0` | `Em.seq` joins between events so `' '` and `'C- '` round-trip (and `test/ed.mjs` stops enshrining the trim); `Cmd.get` agrees with `getAll`; `\h(`/`\l(` get their paren forms |
| 69 | a span and a modifier | `c199a505` | a vertical span is one cell with a `rowspan` (proven against a first-column span); a ctrl/alt key with no submap reaches `otherwise` |
| 63 | macro arguments | `aa5130e6` | a single-backslash `\$1` expands at definition time, a `\c` inside an interpolated argument cuts the body line, a bar does not end an mdoc argument list; a reconnect text delta no longer draws a thinking block; man unchanged |
| 70 | the clock is a file | `pending` | the clock moves out of `queue.json` `run` into untracked `out/loop/clock.json`: arming is a file write, so it cannot dirty `doc/` (which refuses every settle) and cannot fail on the pre-commit suite, which is flaky under load; `run.main`/`run.round` went, being read by nothing |
| 62 | joins and a finished part | `596bc1a7` | a `\c` survives one blank line and a define-only request; `toText` draws space blocks; a finished text part re-renders even without its step (re-gated after the helper commit moved main) |
| 61 | references | `49156f7` | an `%A`-only `.Rs` ends with a comma, as groff does |
| 60 | done hashes, again | `ad68333` | the rule is the commit's diff, not its trailer: a done hash must touch a file the row owns |
| 59 | done hashes | `6434838` | `check` requires a done hash to name the item, its absorbing item, or a batch; found by the round-57 mis-merge |
| 58 | synthetic notes, retried | `57c1d58` | `session.synthetic` becomes a log line; the merge line was checked this time |
| 57 | synthetic notes | (none) | bad record: a peer grooming commit moved c11 to a3 between dispatch and gate, so nothing merged; the claim was corrected in round 58 |
| 56 | joins and Sm (batch) | `7846c1d` | a `\c` survives an empty macro body, and `.Sm off` suppresses the space before a text line; p98/p33 batched |
| 55 | character forms (batch) | `091f8e5` | `\[charN]` is a glyph lookup and `\N[ 65]` takes leading spaces; p94/p95 batched; p89 is a NUL verdict |
| 54 | registers (batch) | `07e195d` | `.nr X +N`/`-N` are relative and `.nr X` alone leaves X undefined; p45 and p120 batched in one lane, measured man only |
| 53 | link copy | `673c8b7` | `.UE`/`.ME` copy their tail once before expanding it; no corpus change |
| 52 | conditions | `e7e0d67` | `.if r X` / `.if d XX` take their name from the next token; no corpus change, a latent tmac form |

## Current state

Measured at `f3bdd882` (round 69's tip), corpus `4150` pages:

    4123 parsed, 27 refused of 4150 installed pages
    4621 parsed, 1 refused, 9 templates of 4631 downloaded pages (round 11)
    whole sections after round 69: 1:0p/0w  3:0p/0w  5:0p/0w  7:0p/0w  8:0p/0w
    code events after round 69: 20 (19 translated, 1 dropped, 0 malformed)
    2117 passing, 2 pending, 0 failing; check clean; 0 queue problems

Section 1 reached 0 lost words at round 64, when p109 folded thumbpdf(1)'s
mis-decoded byte in `man-diff`'s comparison key. Every section has measured 0
since. `man-diff` counts *lost* words, so a page that prints a surplus still
reads 0: ps(1) printed 6701 against man(1)'s 6692 before p131 and b8, and those
two rows are what closed the gap.

The 27 refusals are upstream page bugs or eqn, not dialect gaps. Round 15
counted 29 because a package update added `.do hla`/`.do hpf` to the Czech
`passwd(5)` and `shadow(5)`; round 16 accepted both requests, so the count is
back to round 14's 27 and those two pages parse. The page count stayed 4150
throughout — a number has to name its page set as well as its commit.

The numbers above used to be a **sample**: `bin/man-diff --max 400` slices
sorted order and prints it as `400 of 1189 (sample; --max 0 for all)`, section
1 has 1189 pages and section 3 has 959. Measured whole, section 1 was 34 pages
/ 403 words short of man(1), not 2 / 5. Round 12 fixed the tool and the three
parser bugs the honest sweep exposed (`\c`, `\F`, `.Sm off`) plus the
colon-path shadowing in the viewer; round 13 took the mdoc set (`.Lb`, `.In`,
`.do`, `\n+`); round 14 took the reference set and the tag continuation, and
two more `man-diff` rules. Round 16 left section 1 at 147 words (ps(1) 103,
ttf2tfm(1) 10, tbl/gtbl 7 each, ttf2pk 5, hg 2, man 2), section 7 at editline 5
+ gittutorial-2 2 and section 8 at dmsetup 7 + dmstats 2. Rounds 17-69 worked
that list to zero, one mechanism at a time; `doc/Man.md` carries the per-round
history.

## Rules that earned their place

- **Prove the claim before fixing it.** Three rounds in a row the obvious
  diagnosis was wrong: `o3`'s literal "drop punctuation tokens" made the
  measurement worse; `p6` blamed an undefined register that the page defines;
  `p10` looked like a false alarm and was a 72-page bug. Ask for `groff -t` or
  `groff -Tutf8 -mdoc` evidence in every parser brief.
- **Never widen a timeout silently.** Five separate bugs were deferred work
  bounded by a wall clock that gave up without saying so. Wait on the real state,
  or make the expiry observable — and say which.
- **Bound the load you create.** The p50 flake hunt started unbounded CPU
  workers and OOM-killed the container, taking the lane and the whole agent
  server with it. Any load a lane starts is capped: `timeout`, at most
  `nproc-2` workers, no `while :` loops, and a reporter that says how many
  runs and how much load it used.
- **A test command has to exit.** `npx mocha test/man-viewer.mjs` printed 158
  passing and then hung on an open handle; the merge step waited 15 minutes
  for a command that had already passed. Every lane test ends in `--exit`, and
  the merge step puts a `timeout` around it, so a hang is a failure with a
  reason instead of a stalled round.
- **Lane-green is not suite-green.** Round 17's three lanes each passed their
  own tests and the merged suite still failed: a foreign test fake and two
  under-waited assertions only show in the full suite's order. The tip is the
  gate; a red tip is reverted (the commit stays on its branch) and the item
  goes back to the queue, not recorded as merged.
- **The tool's first real round finds what the unit tests cannot.** Round 18's
  gates passed and the suite "failed" twice for reasons outside any lane: a
  symlinked `ext/*/lib` loaded a second CodeMirror instance, then `spawnSync`'s
  1 MB buffer killed the suite with ENOBUFS. A scratch repository with a fake
  suite cannot see either. Run the tool on the real tree before trusting it,
  and print the log when a suite fails.
- **Red first.** Every behaviour change needs a test shown failing against the
  old code. A coverage-only test cannot fail, so prove it by mutating the code
  and say so.
- **One measurement per round.** `man-audit` and a section sweep are minutes of
  CPU and will make the timing-sensitive viewer tests flaky if lanes run them in
  parallel.
- **A sample is not a measurement.** `man-diff --max 400` was quoted as a
  section total for three rounds; section 1 was 80 times worse than the number
  in this file. A tool that samples must print what it sampled, and a number
  here must name its population.
- **A clean rebase is not a pass.** Two agents can rewrite the same function in
  different hunks and git will merge both. Every lane ships its proof command
  and the merge step re-runs it after rebasing; a lane that fails is parked,
  not merged.
- **A queue row's lane is where the work is.** Dispatch an item into the lane
  its row names, or change the row first: two items that claim one lane are
  caught by the tool and both are parked, and recovering them costs a round
  (round 42).
- **A lane is a subagent, not a second hat.** Rounds 45–50 did every lane's
  work in the scheduler's own context because the `execute` catalog was read
  as the whole tool list; `subagent` was native and callable throughout. Serial
  lane work is not a slower loop: it puts three lanes of code and tool output
  into one context, so a compaction or a crash costs more than the dispatch it
  was avoiding.
- **Never reset over unmerged work.** A `reset --hard main` on a lane branch
  that was parked for a conflict silently discards its commit. Reset only when
  the branch is an ancestor of `main`; otherwise park it and cut a fresh
  branch.
- **The suite runs where nobody is typing.** mocha and `npm run check` run in
  a throwaway worktree at a pinned tip, never in the checkout the user is
  editing. If `main` moved during the run, the numbers stay attributed to the
  tip they were measured on.
- **The clock is a command, not a feeling.** A run that set a stopNew and then
  declared it reached four hours early lost three rounds of work. `clock` is
  the only source and `round` enforces it. `out/loop/clock.json` carries it so a
  fresh session inherits the deadline rather than inventing one, and it is
  untracked so arming it is a file write rather than a commit.
- **A number names its tip and its population.** A package update changes the
  corpus (4150 pages here) without touching the parser; a number without the
  commit and the page count cannot be compared with the last one.
- **The record lives in the repo.** The queue was untracked and keyed to a
  session, so it disappeared with that session. `doc/Loop-queue.md` and
  `doc/loop/round-<n>.md` are now the durable half; the session keeps only the
  briefs.
- **A row is a claim to be proved, not an instruction to obey.** Round 66's
  `c9` brief named a red that no longer reproduced (c8 and c13 had fixed it);
  the lane said so and proved two *different* reachable defects instead. Round
  66's `b8` row called a 9-word surplus 18. A lane that measures and disagrees
  is more valuable than one that "fixes" the row's wording.
- **A green lane proof is not a green change.** Rounds 65 and 68 both had every
  lane's own proof pass and still needed the loop: b9's `\t` rule cost 78 words
  on troff(1) and unzip(1) and only the measurement at the merged tip saw it;
  p141's brief hid a test that enshrined the bug it fixed, which only a second
  reading of the suite found. Measure what the round touched, and read the
  tests a fix makes wrong.
- **Marking a row `in-round` is not dispatching a lane.** Round 68 briefed two
  lanes, marked their rows, and then ended the turn without calling `subagent`;
  the queue looked busy and nothing was running for three hours of the window.
  `status` shows a lane's tip, and a lane still sitting at the round base is the
  tell — check it after every dispatch, not after the first report.
- **A test that enshrines a bug is part of the fix.** `test/ed.mjs` asserted
  `Em.seq('mark set') === 'C-'`, a string that does not parse back through
  `lib/ev-parser.mjs`. The lane refused to widen its own file set, the row was
  widened, and the flip got its own commit. A lane must not quietly rewrite a
  test outside its row, and the scheduler must not leave a fix unable to land
  because a stale assertion is nobody's file.

## Stopping

The clock is `bin/loop.mjs clock`; nothing else is a clock. Start a round only
while it says `can-start 1`, and check it before every round. `round` refuses
after `stopNew` and refuses a run with no clock, so the stop condition cannot
be remembered wrong.

Stopping early is a failure of the run unless one of these holds, and the
reason is written in the record:

- main is red and the fix is not in hand;
- no lane is free (every worktree has unmerged or dirty work);
- every open row is `triage` — a decision for the human, not a lane;
- the native `subagent` tool cannot be called (name the tool you tried and the
  error; do not inline the lanes);
- the human says stop.

A thin queue and a long transcript are not reasons: grooming and a bounded
hunt are the round's work, and automatic compaction (about 90% of the model
window, 10% kept free) carries a session past a full window. A session that
cannot finish the run lands what is in flight and hands the tracked clock on;
it does not declare the run done. When `stopNew` passes, land or park what is
in flight and write the summary from `doc/loop/round-*.md`: what changed, what
was measured, what is left, and the clock line it stopped on. Do not start a
round that cannot be finished and verified.

A summary written before `stopNew` must quote `bin/loop.mjs clock` and name the
exception above. The 2026-11-25 run set stopNew for 14:21Z and summarised at
12:28Z with three of its four hours unspent; the record now says so.
