# Workers: the rig after the loop

The rig that replaced the round-based loop, written after round 70.
`doc/Loop.md` is not rewritten: its 70 rounds are the reason for this file, and
it stays the record of what the loop did.

Status: **built, 2026-11-26, and in use.** Reviewed by the loop's scheduler in
`A102.md`; five disagreements raised, all accepted, and the supply section
rewritten with the measured yield of four candidate hunts (two of them nil).
Every step in "Order of work" is in `main`: the lease fix, `pick --claim`/
`merge <id>`, `note`/`merges.jsonl`/`settle`, `file`, the queue-write guards, the
run's state in `out/loop/`, `pick --triage`, and the supervisor
`bin/loop-run.mjs`. It is the authoritative description of what a worker is;
`doc/Loop.md` remains the round-based path, its history and the gate.

Supersedes `doc/Loop-upgrade.md`'s tracks B (lane lifecycle) and E (pipeline
cadence) — this is a simpler answer to the same problems — and its track D
(daemon), which is now a shell loop. `doc/loop/plan-agreed.md`'s kernel stands.

## Why

Round 68's lanes were briefed at 19:18Z and not dispatched until 22:26Z. During
those three hours the scheduler printed "waiting on p133 (a1) and p142 (a3)", the
queue said both rows were `in-round`, and `bin/loop.mjs status` reported no
error. `bred-a1` issued **no command at all** in that window, then 20 commands
from 22:26:32, and the round's record landed at 22:36.

The failure is not that a lane died — it is that **`in-round` with no lease and
no lane commit is indistinguishable, by inspection, from a lane that is
working**. The scheduler had nothing to check and so it believed the queue. Then
it did a lane's work itself: at 19:24 and 19:26 it committed into lane a3's
worktree, which `doc/Loop.md` forbids in as many words ("If it is reading
source, it is doing a lane's or helper's job").

That is the shape: one agent owns the dispatch, so it must also own the state of
everything it dispatched, and the state it can read is the queue's *intention*
rather than any fact. Every round since 48 paid for this in scheduler context —
reading diffs, hand-editing `queue.json` with an inline Python heredoc,
regenerating the view, writing the record.

An earlier draft of this file claimed a liveness problem, on the evidence that
a1 issued zero commands "for 78 minutes". That was the symptom of the dispatch
delay described as the cause of a stall, and it is recorded here because the
error is instructive: the evidence appeared to support the conclusion.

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
6. `bin/loop.mjs outcome <0|1|2>`, releases the claim and exits.

Short-lived. If a worker dies at step 2 or 3, its lease expires, `reap` returns
the row to `ready`, and the next worker takes it. Nobody is waiting, so nobody
can wait forever. That is the whole fix for round 68 — with one caveat that has
to land first: `bin/loop.mjs claim` currently records the *CLI's* pid, which is
dead the moment it returns, so a lease is destroyed by the next `reap` while a
worker is still editing. See step 1 of "Order of work".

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
`lanes-up` provisioning a1–a3, that bounds the rig at three workers at a time;
more *attempts* are harmless, because a worker with no free lane exits at once
(exit code 2) rather than idling.

`merge <id>` checks that the caller holds the item's claim, so a worker cannot
land somebody else's lane.

The worker **reports its own outcome**, because the process exit cannot carry
it: the supervisor spawns `opencode run`, which exits 0 whenever a turn finished,
so a turn that took no item and a turn that landed one were indistinguishable.
Across three runs the log held 322 zero exits and no twos, `--idle-limit` never
tripped, and every empty turn triggered a `settle` that had nothing to settle --
which is what raced a peer's commit and took a settle down with an uncaught
exception. So step 6 writes `out/loop/worker-<n>.outcome.json` through
`bin/loop.mjs outcome <0|1|2>`; the supervisor reads it once and deletes it, and
a worker that dies before reporting still keeps its process status. The answers
are the same three the prompt uses: **0** did work, **2** nothing available,
**1** failed.

Two lane commands only touch a lane nobody is working in. `carry` stashes a
dirty lane, and a worker's lane is dirty by definition while it writes its
failing test: running it took live peers' edits into stashes twice in one run,
dropping an untracked test file once. `lanes-up` resets a clean lane, and
"clean" is a moment -- a worker between `pick` and its first write is reset out
from under it. Both now read `claims/` and leave a lane with a live claim alone,
saying which claim kept it.

`pick --claim` fast-forwards a free lane to main before it hands it out, for the
same reason: a lane behind main measures an old tree. ch342's first red run
reported five dead names because the lane predated the rule fix that found the
other two.

The supervisor is then either the user opening three chats, or a dozen lines of
shell:

    for i in 1 2 3; do
      opencode run --agent general --prompt-file doc/Loop-prompt.md &
    done

`doc/Loop-prompt.md` becomes the worker prompt and gets shorter, not longer: it
currently describes a scheduler's job.

That supervisor is `bin/loop-run.mjs`, not a shell loop:

    bin/loop-run.mjs                    # three workers until stopNew
    bin/loop-run.mjs --once             # one round of the pool
    bin/loop-run.mjs --workers 2        # fewer lanes in flight
    bin/loop.mjs status                 # from any container, including Code

It fills every free slot, settles after a worker that did work (a worker cannot:
`settle` writes the queue, and a worker is in a lane), and stops on the clock, on
`--idle-limit` consecutive empty answers, or on `--fail-limit` consecutive
failures. Each worker's output goes to `out/loop/worker-<n>.log`, and the tail of
a failed one is copied into `out/loop/log.jsonl` with the exit, so "it kept
stopping" has an answer.

The worker model is `--model`, else `LOOP_MODEL`, else the parent session's model
when the rig is started from a Code chat (`OPENCODE_SESSION_ID`). There is no
built-in default and no ambient fallback: a plain-shell run with neither the flag
nor `LOOP_MODEL` (and no parent) refuses to start and says to specify the model,
because letting opencode choose its ambient default can land on a stale or
unusable provider.

The rig's own lines -- `start`, `worker 2  exit 0  15m48s`, `settle`, `stop` -- are
appended to `out/loop/run.log`, truncated at the start of each run. Tail that, not
`run.out`: workers' suites print through the same descriptor, so on the first
unattended night the rig's 102 lines were 71796 of them.

### Stopping a rig that is already running

    bin/hours 0                    # stopNew is now: no new work, the running ones finish
    bin/loop.mjs drain             # the same thing without touching the clock
    bin/loop.mjs drain --cancel    # take a drain request back

`bin/hours 0` writes `stopNew` as now, and a supervisor already running sees it:
the clock is re-read from `out/loop/clock.json` on every pass (`budget()` calls
`Clock.load` at the top of the loop), so a rig armed for twelve hours can be wound
down without restarting it. The clock's stop is a *drain*: it starts no new
worker and leaves once the ones in flight finish their items. It is not a kill,
because a worker killed mid-item leaves its lease holding the lane for the full
ttl and its patch in a worktree nobody will look at. `status` shows `DRAINING`
while it waits, and the run ends with `stopped ... (drained)`.

Arming a *new* run (`bin/hours 8`) under a live supervisor is still refused --
that would rewrite the start and deadline of a run already underway, which is
mutating a run rather than arming one.

`bin/loop.mjs drain` is the same request as a file, `out/loop/drain`, for a rig
you would rather not touch the clock for. It is a file and not a signal
because the rig is normally started with `setsid` from a shell that has since
closed: there is no terminal to signal from and no pid to find. `out/loop/` is in
the checkout, so the request reaches the supervisor from any container or from
the host. The supervisor records `drain` in the log, removes the file when it is
honoured, and exits. A drain that outlives its workers (a turn that never ends)
is abandoned after `--drain-limit` minutes (180 by default, measured from the
request and re-read while it waits) with a `<stop>` rather than a silent hang.
The workers are not killed on that path: the supervisor stops waiting and exits,
and a productive turn keeps its lane commit and its claim. The limit is longer
than a real turn on purpose -- one item took 1h39m -- so it is a backstop for a
wedged process, not a budget for work.

A signal (`SIGINT`/`SIGTERM`) still means stop now, and still kills.

### Subsessions, for watching one work

A worker started by `bin/loop-prompt.mjs` is a child session of the chat that
ran it, so it has a tab and a sidebar row instead of a file nobody reads. To try
one on its own, without the queue or the clock:

    subsession "Reply with exactly: OK"

That is the whole launcher -- a command on `PATH`, not a path into the checkout,
because an agent told to run `bin/loop-child.mjs` reads it as relative to wherever
it is standing and goes looking. It works because `OPENCODE_SESSION_ID` names the
chat, and the child is created in that chat's project directory rather than the
shell's cwd. Three facts worth having, because each cost a debugging round:

- **A script cannot call the `subagent` tool.** `tools.subagent` is unreachable
  from Code Mode and the server has no tool-invocation route. It creates a
  *session* with `parentID` set, and bred adopts that as a lane
  (`Subagent.adopt`, ext/code/subagent.mjs). That is why it needed a change on
  the bred side to be visible at all.
- **A child inherits no agent and no model.** Create it with both, the way the
  tool does: `agent` named, `model` falling back to the parent's. A child created
  with neither lands on the ambient provider default, and in this container that
  key had expired, so the child died in seconds while its parent was fine.
- **`session.idle` never arrives** for a created session. Its turn ends at
  `session.execution.succeeded`; waiting for an idle hangs for the whole timeout.

Its liveness is a heartbeat in `out/loop/`, inside the checkout, not in
`$BRED_WORKTREE_ROOT`: `bin/codesh` mints a fresh workspace per container, so
state in the worktree root is invisible to a Code buffer elsewhere. That is what
makes `bin/loop.mjs status` -- and `status --json` -- answer "how is the run
doing" from any container.

A worker's title is `Loop worker <slot>.<turn>` (`RunState.label`), because a
slot outlives the turn in it: both rigs reuse slot 1 all run, so a title that was
only the slot number gave the same name to every respawn -- a dozen identical
"Loop worker 1" tabs in a two-hour run. The turn count is monotonic per slot and
stored in `out/loop/labels.json`, so it survives a rig restart; sessions from an
earlier run are still listed, and counting from 1 again would reuse their names.

## Per-item integration

`merge <id>` is `round` with one lane, reusing `Merge.mergeOne` and `Merge.land`
unchanged:

- integration branch `loop/i<id>` from current `main`
- `mergeOne` does the rebase, the files gate, red at base, green after the
  rebase — the same five steps, in the same order, with the same park path
- `suiteAt` runs once at the integrated tip; `npm run check` the same
- `land` does the one fast-forward

Two workers merging at the same moment serialise on the existing integration
lock (`acquireRound`), which refuses rather than queues. `merge <id> --wait` is
the queueing half: it polls the lock, names the pid that holds it, and takes over
a dead holder's lock itself — which a worker's own `sleep` loop cannot do. The
bound is 15 minutes (`--wait-timeout <s>`), and the prompt asks workers to pass
`--wait` rather than write a retry loop: the first unattended night spent up to
six minutes per round polling in bash, and the losing lane ended its round with
the commit unlanded when it gave up.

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

### `TRY.md`: the same door, written by the user

`TRY.md` at the repository root is the user's scratch list of things noticed
while using bred -- one entry per line, in the words they were noticed in. It is
tracked so every checkout sees it, and the loop never writes it.

    bin/loop.mjs try                       # each entry and what became of it
    bin/loop.mjs file --try <n> --files a,b --notes "how you saw it"

`file --try` files one entry as a `triage` row with `source: try` and the
entry's own words on the row as `try: <text>`. That text is the link `try` reads
back, so the row is the only record and the file stays untouched -- which also
means a re-worded entry reads as `new`, correctly, because it is a new report.

Reading the checkout to find the code behind an entry is the work; editing a
tracked file there is not. The checkout is shared with every other worker, and a
dirty one blocks the next fast-forward (`land` now refuses it by name). So the
order is read, file, `pick --claim`, and then make the change and its failing
test in the lane. A worker that prototypes in the checkout has to move its work
into the lane before the merge, which is exactly the step this order removes.

A verdict is the existing `retract <id> --why`. Both answers a TRY entry can
have are recorded there: "not a defect" (works as designed, or the request is a
judgement the user should make) and "cannot verify unattended" (it needs a hand
on a real mouse). The second is the one worth insisting on: no row is filed with
a passing test dressed up as a failing one, and no lane spends a second turn on
a question the first worker already answered. The worker prompt's supply step
puts `try` ahead of every hunt, because a symptom the user actually hit outranks
anything a generator can propose.

## Where new work comes from

Drop man from the default supply, keeping it available. It is done: 0 lost words
on every section, which is the oracle saying so. What is left in man is one paren
class, escapes no installed page uses, and a handful of decisions.

The supply that *did* work was mechanical — enumerate a surface, diff it against
the implementation:

- the **event-union hunt** (`doc/loop/hunt-2026-11-25.md`): 94 event types in the
  vendored client against 29 `case` labels, found c10/c11/c12.
- the **core hunt**: `Em`/`Cmd`/`Mode`/`Pane` against their own written
  contracts, found p139–p144.

Nine rows, all done, for very little context. What those two share is what the
next ones must have: a **vendored reference** (the client's type union) or a
**written contract** to diff against — not merely a surface that looks plausible.

Five candidate surfaces were proposed in an earlier draft of this file, with
estimated populations. Four have now been run against the tree, and the estimates
were wrong:

| hunt | population | yield |
|---|---|---|
| `data-run` values vs `Cmd.add` names | 126 vs 513, after `canon()` | **0 dead** |
| `Cmd.run`/`Cmd.exec`/`Cmd.get` vs `Cmd.add` | 26 distinct uses | **0 missing** in `js/`/`ext/` |
| CSS classes written vs selectors | 530 written vs 690 selectors in 33 stylesheets | noisy without a rule |
| `Mode.add` hooks vs hooks read off a mode | 19 declared, 8 unread | needs judgement |
| `Opt.get` vs declared options | not run | unknown |

The `data-run` and command-name hunts measure nil *today* — the last real one was
already fixed — and the CSS one needs a rule module, because `bred-surface` is a
`querySelector` hook with no rule by design. So **the supply after man is
unproven, and the next supply must be found by running a hunt, not assumed.**
The lesson is the one `doc/loop/laws.md` records for laws: a mechanism can be
sound and still return nothing, and finding that out costs a day.

Every attempt is recorded in `doc/loop/hunts.jsonl`, one line per hunt with the
surface, the oracle it was diffed against, the population and the rows it filed
— nil included. `bin/loop.mjs hunts` prints them, `status` counts them, and
`bin/loop.mjs hunts --add` is the writer (no `--rows` records a nil and commits
it). The nil lines are the point: a hunt that fails files no queue row, so
without the ledger the queue cannot say a surface was tried, and the next
session pays for the same day a second time.

### `hunt` versus `check`

A nil result does not mean the *guard* is worthless; it means the supply is
exhausted. Two different things come out of these surfaces, and the queue should
distinguish them:

- **`check`** — a mechanical invariant whose deliverable is "still zero". It runs
  in `npm run check`, files nothing when it passes, and catches the *next*
  regression. The `data-run`/`Cmd.add` and command-name comparisons are checks:
  `Cmd.run` on an unknown name only `Mess.warn`s (`js/cmd.mjs`), so a renamed
  command is a silent dead click that no test notices. Two greps guard that
  forever, and they must fail loudly and name the value and file — a check that
  only prints a count stops being read.
- **`hunt`** — a generator whose deliverable is *rows*. Scheduled, and subject to
  a pre-committed yield threshold: built, run once over the current tree, and if
  it returns fewer than two rows that survive triage it is retired — the code
  stays if it is useful as a check, the schedule does not. A hunt that returns
  false positives is worse than a nil, because it spends a day of triage and
  teaches the queue to distrust `hunt` rows.

The CSS comparison is a hunt, because "a written class with no rule **and** not
used as a selector hook" is a rule someone has to write and defend. The options
comparison is unrun and unclassified.

Run a hunt until one pays, and keep the checks cheap enough to run always.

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
- per-round measurement as policy (my changed area, plus a timer)
- the round table as the primary narrative (`merges.jsonl` is; the table is
  generated from it)
- man from the queue's default supply
- the claim that the candidate hunts will supply work (see above: two of the
  four run so far measure nil)

**`round` survives, and not for the gate's sake.** The gate is per item either
way. `round` survives because it is the only unit that can say what a *set* of
changes achieved — the narrative a per-item note cannot hold, and the reason
`doc/loop/round-*.md` is worth reading a year later. So: `round` stays for
batched work (two items on one file, a parser change that must be gated as a
set) and for any change that needs a written record; single items merge on their
own.

**`main` gets about 3× the commits.** One fast-forward per item instead of one
per round, plus a settle commit. `doc/Loop.md`'s "one fast-forward per round"
stops being true, and that is the price of liveness — stated here so a later
reader does not read it as a regression.

Parked, not deleted: `doc/loop/laws.md`'s harness (proven, found nothing on two
toy suites — worth revisiting only with a real model, not toy invariants), and
`doc/Loop-upgrade.md`'s daemon (a supervisor is now a shell loop; a daemon is
only worth it if workers must survive the chat).

## Risks, and the bounds that answer them

- **Load.** Three workers plus a suite is how the container was OOM-killed in
  the p50 flake hunt. Bound: one worker per lane, three lanes, every command
  under `timeout`, no unbounded generators, and the suite runs under the
  integration lock so two never run at once. More *attempts* than lanes are
  fine, because a worker with no free lane exits immediately.
- **Queue conflicts.** Removed by design: workers never write `queue.json`,
  only `claims/` and `merges.jsonl`.
- **A worker that hangs.** It holds a lease with an expiry. The row returns to
  `ready` when the lease lapses, and `status` says which items are leased, by
  what, and **why it considers the lease live** (a pid, a heartbeat, or an
  expiry) — a count without a reason is what made a broken lease invisible.
- **Two workers on one file.** `pick` returns disjoint sets, `pick --claim`
  refuses a lane already claimed *and* a lane whose worktree has uncommitted
  work (excluding `node_modules`, `lib/` and `ext/*/lib`, which are
  provisioned), and the files gate re-checks against the row at merge time; a
  lane outside its set parks with a patch, as it does today. The two checks
  answer different questions: the gate asks "did this lane stay inside its
  row"; `pick --claim` asks "is this worktree safe to hand to another worker".
- **A weaker narrative.** The round record was good prose. `merges.jsonl` is
  structured but terse; the replacement for prose is the note field, one
  paragraph per item, which is the part that was actually worth reading.
- **A stale queue.** The queue is derived by `settle`, so between a merge and
  the next settle it is behind `merges.jsonl` and `git log`. Those are the
  truth; `settle` is idempotent, tolerates lines for items already `done`, and
  takes the integration lock so two settles cannot interleave with a `round`.

## Order of work

Each step is independently useful, and each has a proof:

1. **The lease fix** (`bin/loop-claims.mjs`, `test/loop.mjs`) — *before
   anything else*. `bin/loop.mjs claim` records `pid: process.pid`, the CLI's own
   pid, and `live()` treats a dead pid as dead whatever `expires` says, so every
   CLI-made lease is dead on arrival and one `reap` frees an item whose worker is
   still editing. `live()` already handles a record with no pid by falling back
   to `expires`, so the fix is to stop writing the default pid and require
   either `--pid` (the supervisor shape, where the caller has a real pid) or
   `--ttl`. A flipped test uses a short-lived child that claims and exits, then
   asserts the lease is live and survives a `reap`.
2. **`pick --claim`** and **`merge <id>`** — *built*. `pick --claim` chooses one
   item, refuses a lane that is claimed or dirty, leases by `--ttl` (an agent has
   no pid), and prints the worktree, the branch, the files and the proof. Exit
   0 took it, 2 nothing available, 1 broken. `merge <id>` runs the same gate as
   `round` for one lane, commits the row's done mark on the merge branch (so the
   checkout is never left dirty for `land`), fast-forwards once and releases the
   claim. Eight tests, four of which fail without the guard they cover.
3. **`note` + `merges.jsonl` + `settle`** — *built*. A landing appends one line
   to `doc/loop/merges.jsonl` on the merge branch instead of writing the queue,
   so workers never contend for `queue.json` and a crash costs a settle rather
   than a row. `settle` derives the queue from the log, is idempotent, tolerates
   a torn line (a worker killed mid-append), carries an `already` flag so a line
   cannot claim a merge that did not happen, and regenerates the view in the
   same commit. `note <id> <text>` writes the paragraph that is now the only
   narrative a worker-landed item has. A queue edit is a doc edit, so `settle`,
   `note` and `apply` each commit their own change: `land` refuses a dirty doc
   tree, and leaving it dirty breaks the *next* worker's merge at its last step,
   with a failure it did not cause.

   Between a merge and its settle, `check` reports exactly one problem — "a
   `Loop-item` trailer exists but the queue says ready" — because the lane's
   commit carries the trailer while the row is still unmarked. That is the
   window the log design creates, and `settle` is what closes it. Do not skip
   the settle on the belief that a merge leaves `check` clean; it does not, by
   design.
4. **The two `check`s** (`data-run`/`Cmd.add`, `Cmd.run`/`Cmd.add`) beside
   `bin/check-layering.mjs`, failing loudly and naming the value and file.
5. **`file`** with `source: human`, and triage → `ready` promotion — *`file`
   built*. `bin/loop.mjs file --title "…" --files a,b [--area x] [--repro "…"]`
   writes a `triage` row with `source: human`, derives the area from the files,
   and commits it by the queue-write rule. It refuses a missing title, a row
   with no files (it cannot be gated) and an empty `--repro` (which reads as
   "there is no reproduction" when the truth is "nobody wrote it down"). It does
   not promote the row: a symptom is not an item until a failing test pins it,
   which is the triage worker's job.
6. **The first hunt** — the CSS selector rule (built: `bin/css-hunt.mjs`). The
   rule is a class is dead when it is written as a DOM helper's *class* argument,
   no stylesheet defines it, and nothing reads it back as a hook. Without all
   three the first scan reported 231 dead classes of which most were text labels
   and element names; with them it reports **48**, and the ones checked by hand
   are real (`code-sessions-del` has three call sites and no rule while its
   siblings do; `options-name`/`options-type` are grid children with no rule
   while `options-val` has padding).

   So the hunt clears the two-row threshold and is worth scheduling, unlike the
   two that measured nil. Its remaining work is the 48 rows themselves, which is
   ordinary queue work: each is either a missing rule or a class that should be
   deleted.
7. **Retire the man supply**, and make measurement periodic.

Steps 1–3 are the ones that make round 68's failure impossible. They are also
the smallest, and they need no new oracle.

## Open questions

- ~~Does `settle` belong to a worker, a timer, or the person pushing?~~ Settled:
  it runs at the start of `merge`, for the merges already logged, and commits
  `queue.json` and the generated view itself. Whoever merges next pays for it,
  and there is no separate schedule.
- Should a worker run the full suite at all, or only its proof plus `check`,
  with the full suite gated once at settle? Per-item suites are the honest
  answer and the expensive one.
- Is `triage` the right home for a human report, or does it need a `reported`
  status so "someone noticed this" is distinguishable from "a hunt filed this"?
  `source` already distinguishes them; a status does not seem worth it.

## Three things this rig cost to learn

Written down because each was learned twice, by two agents, in one session, and
none of the three is obvious from the code.

**A finding and its fix are separate claims.** Every blocker found in the review
of this rig was real, and three of the explanations for them were wrong: a
lease that could use a pid, a test that would catch a dirty tree, a hunt that
would make its own files hot. The way to tell the two apart is to plant the
break and watch the test fail; if it passes, the fix may be right and the
reason is not, and only the second one teaches you anything.

**Assert the observable state, not the mechanism.** One test asserted a working
tree was clean after a settle, but ran `note` afterwards, whose own commit swept
up the dirt — so it passed with the bug present. Another asserted a consequence
that could not occur, and passed whatever the code did. Both looked like tests
and neither could fail. Assert the thing the command claims: `main` moved, the
claim list is empty, the patch exists.

**The count is the last thing to trust.** `data-run` was 124 before the variants
were found and 126 after; dead CSS classes were 231, then 205, then 48. Each
error was the same shape — a pattern that missed a spelling — and each was
found by running the check against the real tree rather than reasoning about the
pattern. A number in this file that was produced by a regex has probably not
been verified; one produced by a command in `bin/` has.

## Relation to `doc/Loop.md`

This file sits beside the loop's protocol, not in place of it: `round` and
`land` still work, and `doc/Loop.md`'s round table is the only narrative of
rounds 1–70 and what makes `doc/loop/round-*.md` findable. The difference is
what a run does -- a worker takes one item to `main` by `merge`, where a
scheduler used to dispatch a round.

Sections of `doc/Loop.md` that remain authoritative as written:

- the gate (step 3 of "How a round works"), because it does not change;
- "Rules that earned their place", which are about lanes, load and evidence
  rather than about who dispatches;
- the round table and `doc/Man.md`'s scoreboard, as history;
- the queue's field semantics and `doc/loop/plan-agreed.md`'s kernel.

Everything in `doc/Loop.md` about the scheduler — the dispatch step, the clock,
`round` as the only road to `main`, the helper/groom cadence — is what this rig
replaced; the round path stays available.
