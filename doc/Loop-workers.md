# Workers: the rig after the loop

A design for the next rig, written after round 70. `doc/Loop.md` is not
rewritten: its 70 rounds are the reason for this file. `doc/Loop.md` stays the
record of what the loop did; this file is the proposal for what replaces it.

Status: proposed, 2026-11-26. Not agreed, not implemented.

Supersedes `doc/Loop-upgrade.md`'s tracks B (lane lifecycle) and E (pipeline
cadence) — this is a simpler answer to the same problems — and its track D
(daemon), which is now a shell loop. `doc/loop/plan-agreed.md`'s kernel stands.

## Why

Round 68 stalled with the scheduler printing "waiting on p133 (a1) and p142
(a3)". Lane a1 had issued **zero commands in 78 minutes** — its last activity
was the previous round — and a3 had committed one of its two items and exited.
The scheduler waited anyway, because a dispatched lane has no lease it can
check: `bin/loop-claims.mjs` leases *claims*, and a lane subagent never made
one. There was a `timeout` on the merge proof and none on the lane.

That is not a bug in a line of code. It is the shape: one agent owns the
dispatch, so it must also own the liveness of everything it dispatched, and it
has no way to observe it. Every round since 48 has paid for this in scheduler
context — reading diffs, hand-editing `queue.json` with an inline Python
heredoc, regenerating the view, writing the record — and in round 68 it paid
twice: at 19:24 and 19:26 the scheduler itself committed into lane a3's
worktree, which `doc/Loop.md` forbids in as many words ("If it is reading
source, it is doing a lane's or helper's job").

Second reason: **the only dense oracle is exhausted.** The man measure reads
0 lost words on every whole section, against 4150 pages, and 132 of the 165
queue rows are man. Of the 21 open rows, 14 are man tail items and four of
those say in their own notes that no installed page exercises them. The rig is
not short of machinery. It is short of work it can discover.

## What stays

The kernel from `doc/loop/plan-agreed.md` is right and does not change:

| part | today | survives? |
|---|---|---|
| an oracle that says "the reference does X, we do Y" | `man -Tutf8`, an event fixture, laws | yes, per area |
| a measure over a population, cheap enough to repeat | `bin/man-audit`, `man-diff`, `oc-conformance`, `core-measure` | yes, run on a timer |
| pins: a test that fails at base for the defect being fixed | the lane's own test file | yes |
| ownership by file set | `files` + `exclusive` in the row | yes |
| the gate: rebase → files → proof red at base → proof green → integrate → suite → one fast-forward | `bin/loop.mjs round`/`land` | **yes, and it is the valuable part** |

The gate parked seven lanes in 70 rounds, and round 57 is the reason `check`
exists in its current form: a peer commit moved an item's lane between dispatch
and gate, and nothing merged. Round 59 tried a trailer rule that reported 36
problems on main; round 60 replaced it with "the done hash's own diff must
touch a file the row owns", which catches round 57 and reports 0 on main. Those
are the payoffs and they do not depend on who dispatches.

## The change: a worker takes one item

A **worker** is one agent session with its own chat. It does not dispatch, it
does not schedule, and nothing waits on it:

1. `bin/loop.mjs pick --n 1 --claim` — chooses and leases in one step.
2. Reads its brief, works only in its lane worktree and its `files`.
3. Commits once with `Loop-item: <id>`.
4. `bin/loop.mjs merge <id>` — the gate, then one fast-forward of main.
5. `bin/loop.mjs note <id> "<one paragraph>"` — what it did and what it
   measured, appended to the run log.
6. Releases the claim and exits.

Short-lived. If a worker dies at step 2 or 3, its lease expires, `reap` returns
the row to `ready`, and the next worker takes it. Nobody is waiting, so nobody
can wait forever. That is the whole fix for round 68.

`pick --claim` is the only new atomic operation: `Queue.pick` already returns
disjoint items, `Claims.claim` already refuses a live lease, so the command
picks, then claims, and if the claim fails it picks again with that item
excluded.

It also has to gate the **lane**, not just the item. `pick`'s `dedupeLanes`
only stops two items on one lane *within one pick*, and claims are keyed by
item, so two workers could otherwise take different items on lane a1 and share
its worktree — corrupting it for both. `pick --claim` therefore skips any lane
that already has a live claim, which it can read straight from `claims/` since
each claim records its `lane`. **One lane is one worktree, so one worker.** With
`lanes-up` provisioning a1–a3, that bounds the rig at three workers, which is
the same bound the load rule asks for.

`merge <id>` checks that the caller holds the item's claim, so a worker cannot
land somebody else's lane.

The supervisor is then either the user opening three chats, or a dozen lines of
shell:

    for i in 1 2 3; do
      opencode run --agent general --prompt-file doc/Loop-prompt.md &
    done

`doc/Loop-prompt.md` becomes the worker prompt and gets shorter, not longer: it
currently describes a scheduler's job.

## Per-item integration

`merge <id>` is `round` with one lane, reusing `Merge.mergeOne` and `Merge.land`
unchanged:

- integration branch `loop/i<id>` from current `main`
- `mergeOne` does the rebase, the files gate, red at base, green after the
  rebase — the same five steps, in the same order, with the same park path
- `suiteAt` runs once at the integrated tip; `npm run check` the same
- `land` does the one fast-forward

Two workers merging at the same moment serialise on the existing integration
lock (`acquireRound`), which is already written to refuse rather than queue. A
worker that finds the lock taken waits a few seconds and retries, with a bound
and a message saying which pid holds it. That is the only place order matters,
and it already exists.

`round` stays for batched items and for a change that has to be gated as a set
(two parser patches that merge cleanly and still disagree — `doc/Loop.md`'s
"never put two parser items in one round"). It stops being the only road to
`main`.

## Bookkeeping without a commit per item

This is the part the current rig does worst: of the loop's 352 commits, 201
touch nothing but loop bookkeeping (`queue.json`, a round record, the protocol)
and 10 touch only `queue.json`. With N workers it gets worse, because every
done-mark is a queue write and two workers writing the same JSON file conflict.

Two changes:

- **One appended log per merge.** `doc/loop/merges.jsonl`, one line per landed
  item: `{ ts, id, area, tip, itemHash, note }`. Appends with `O_APPEND` do not
  conflict, so workers never contend. This is the record of *what happened*.
- **`settle` derives the queue.** One command marks each logged merge `done`
  with its hash and regenerates `doc/Loop-queue.md`, in a single commit named
  `loop: settle N merges`. It runs when a worker notices `merges.jsonl` is
  ahead of the queue, or on a timer, or by hand. The queue stops being written
  by every worker and starts being derived from the log.

The queue keeps what git cannot tell us — titles, notes, triage verdicts,
`files` — and loses nothing: `check` already verifies every done hash against
git, and now the hashes come from the log rather than from a hand edit.

If a run dies before `settle`, nothing is lost: the trailers are in `git log`,
the log lines are in `merges.jsonl`, and `settle` is idempotent.

## Intake: the thing that was missing

The highest-yield hour of the whole project was yesterday evening, when two
real bugs were found and fixed in bred — an italic hourglass and a subagent
tick that never ticked — neither of which any gate in this repository would
ever have found. The rig has no way to accept that input, which is why the
queue filled up with man tail items instead.

`bin/loop.mjs file`:

    bin/loop.mjs file --area code --title "the Task line's mark is slanted" \
                      --files ext/code/code.css,ext/code/ui.mjs \
                      --repro "a running subagent shows an oblique hourglass"

It writes a `triage` row with `source: human`. Not `ready`: a symptom is not an
item until a failing test pins it, and the existing triage status already means
exactly that. A triage worker's job is to turn a report into a red test, then
promote the row to `ready` with a `proof`. `sources` gains `human`.

The cheap path matters as much as the command: an agent should file one from a
sentence in chat, without being asked twice, and `file` should default `area`
and `lane` from the files named.

## Where new work comes from

Drop man. It is done: 0 lost words, and the tail is one paren class and
escapes no installed page uses. What is left in man is worth a day and buys
little.

The supply that *did* work was mechanical — enumerate a surface, diff it
against the implementation:

- the **event-union hunt** (`doc/loop/hunt-2026-11-25.md`): 94 event types in
  the vendored client vs 29 `case` labels, found c10/c11/c12.
- the **core hunt**: `Em`/`Cmd`/`Mode`/`Pane` vs their own documented contracts,
  found p139–p144.

Those produced nine rows (c10/c11/c12 and p139–p144), every one of them done,
for very little context. bred has more surfaces of the same shape, and the best
of them are UI surfaces, which is where the recent defects have been:

1. **`data-run` values.** bred dispatches every UI action through a `data-run`
   attribute string, and `Cmd.run` on an unknown name only `Mess.warn`s
   (`js/cmd.mjs`), so a typo'd or renamed value is a dead click that no test
   notices. There are 125 distinct values written and 514 registered command
   names; the comparison is mechanical and the population is bigger than the
   event union's.
2. **CSS classes.** 163 multi-class strings are written in `mjs` against 364
   distinct selectors in `css/` and `ext/code/code.css`. A class with no rule
   is a style that silently does nothing; a rule with no class is dead weight.
   Yesterday's work was entirely in this space.
3. **Command names.** Every `Cmd.run('x')` and `Em.on(seq, 'x')` against every
   name registered by `Cmd.add`. A renamed command becomes a silent no-op
   inside a keybinding, which surfaces as a key that does nothing.
4. **Mode hooks.** Every hook name a mode registers (`viewInit`, `append`,
   `insert`, …) against the names the core calls. A hook spelled differently is
   dead code that looks alive.
5. **Options and globals.** Every `Opt.get('k')` against a declared option; the
   `doc/Globals.md` singletons against what the modules export.

Each hunt is a `hunt`-type row whose deliverable is more rows, run on a
schedule rather than as a round, exactly as the event-union hunt was. They are
cheap, they need no oracle beyond the code itself, and their failures are
user-visible.

## Measurement goes periodic

The per-round measurement was right when a round changed the parser. A worker
that fixes a click handler changes no measurement, and paying the fixed cost
each time is what `doc/Loop.md`'s throughput section already complains about.

- Measure on a timer (nightly) and before a push, not per merge.
- Keep `code` and `core` records so drift is visible; retire the `man` measure
  to a single whole-corpus pass when the parser changes, which it will rarely.
- `history.jsonl` keeps one line per run, so "when did this move" stays
  answerable.

## What is dropped, and what is parked

Dropped:

- the scheduler as the only dispatcher; `round`'s round barrier as the only
  merge road
- per-round measurement
- the round table as the primary narrative (`merges.jsonl` is; the table is
  generated from it)
- man from the queue's default supply

Parked, not deleted: `doc/loop/laws.md`'s harness (proven, found nothing on two
toy suites — worth revisiting only with a real model, not toy invariants), and
`doc/Loop-upgrade.md`'s daemon (a supervisor is now a shell loop; a daemon is
only worth it if workers must survive the chat).

## Risks, and the bounds that answer them

- **Load.** Three workers plus a suite is how the container was OOM-killed in
  the p50 flake hunt. Bound: one worker per lane, three lanes, every command
  under `timeout`, no unbounded generators, and the suite runs under the
  integration lock so two never run at once.
- **Queue conflicts.** Removed by design: workers never write `queue.json`,
  only `claims/` and `merges.jsonl`.
- **A worker that hangs.** It holds a lease with an expiry. The row returns to
  `ready` when the lease lapses, and `status` says which items are leased and
  by what. Its lane stays blocked until the lease goes, which is the same
  expiry — a hung worker therefore costs one round, not the run.
- **Two workers on one file.** `pick` returns disjoint sets, `pick --claim`
  refuses a lane already claimed, and the files gate re-checks against the row
  at merge time; a lane outside its set parks with a patch, as it does today.
- **A weaker narrative.** The round record was good prose. `merges.jsonl` is
  structured but terse; the replacement for prose is the note field, one
  paragraph per item, which is the part that was actually worth reading.

## Order of work

Each step is independently useful, and each has a proof:

1. **`pick --claim`** and **`merge <id>`**: a test that two picks in one process
   take different items and different lanes, that a live lane claim makes its
   items unpickable, and that a merge of a one-item branch lands one
   fast-forward with the suite green. Reuses `test/loop.mjs`'s existing
   scaffolding, which already covers `claim`/`reap`.
2. **`note` + `merges.jsonl` + `settle`**: a test that settle is idempotent,
   that a killed worker's line survives, and that `check` still passes after
   settlement.
3. **`file`** with `source: human`, and triage → `ready` promotion.
4. **The first hunt** — `data-run` values, because it is the biggest surface and
   the closest to the defects that have actually bitten.
5. **Retire the man supply**, and make measurement periodic.

Steps 1 and 2 are the ones that make round 68's failure impossible. They are
also the smallest, and they need no new oracle.

## Open questions

- Does `settle` belong to a worker, a timer, or the person pushing? A timer is
  simplest but needs somewhere to run; a worker that notices is free but makes
  the log's age unpredictable.
- Should a worker run the full suite at all, or only its proof plus `check`,
  with the full suite gated once at settle? Per-item suites are the honest
  answer and the expensive one.
- Is `triage` the right home for a human report, or does it need a `reported`
  status so "someone noticed this" is distinguishable from "a hunt filed this"?
  `source` already distinguishes them; a status does not seem worth it.
