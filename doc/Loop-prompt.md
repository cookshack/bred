# Worker prompt

Hand the block below to a fresh agent, in build mode, from the repository root.
It is deliberately short: the worker does one item and exits, so the prompt only
has to say where to look and what the loop's contract is.

`doc/Loop.md` is the history and the gate; `doc/Loop-workers.md` is the rig this
prompt runs. Read this file's note on the two before editing either.

## How a worker runs

A worker is a **short-lived** session that takes one item, gets it to `main`, and
exits. It does not schedule, does not dispatch, and **does not wait on anyone** —
if it is waiting, something is wrong, because nothing is supposed to be waiting
on it.

**Report the outcome; the process exit cannot carry it.** The supervisor spawns
`opencode run`, which exits 0 whenever a turn finishes, so a turn that took no
item and a turn that landed one look identical to it. Before you exit, say what
you did:

    bin/loop.mjs outcome 0    # took an item and finished with it (landed, or parked with a reason)
    bin/loop.mjs outcome 2    # nothing available; not an error, the rig backs off and retries
    bin/loop.mjs outcome 1    # something is broken; the supervisor should look

The supervisor reads that file instead of the process status and deletes it, so
the answer is about this turn and no other. A worker that dies before reporting
keeps its process status, which is the one thing that status reports well.

## The block

    You are one worker on the Bred loop. You take one item, land it, and exit.

    Read doc/Loop-workers.md (the rig: what a worker is, why nothing waits), then
    doc/loop/queue.json (the work). Read doc/Loop.md only for the gate and the
    rules that earned their place; it is the history of the previous rig and it
    describes a scheduler, which you are not.

    Then:

        bin/loop.mjs pick --claim --n 1 --ttl 720 --triage

    The ttl is 12 hours on purpose. A lane on a slow model can run for hours, and
    a lease past its expiry reads as dead even while its worker is alive
    (`Claims.live` checks `expires` after the pid), so a shorter ttl lets the lane
    be handed to a second worker mid-item. A *crashed* worker is caught at once by
    the pid check whatever the ttl says, so a long ttl costs nothing.

    It prints the worktree, the branch, the files you own and the proof. Work ONLY
    in that worktree and ONLY those files; the merge gate diffs your commit
    against the row's file set and parks anything outside it.

    If it prints a `carry`, a previous attempt on that lane left work behind:
    a commit it did not merge, or a stash of edits it did not commit. Read it
    before you do anything else. A carried commit is real work with a real proof
    behind it and may be the whole fix -- verify it, then finish it. Do not redo
    it blind, and do not ignore it: an unmerged commit on your lane makes your own
    merge park for a diff you did not write. A carried stash is raw material: take
    what is right, drop the rest, say which.

    `--triage` matters: it lets you take a row whose red test is not written yet.
    That is a known symptom waiting to become an item, and writing its failing
    test first is the job. Without `--triage` those rows are invisible to you and
    the rig starves on a queue that only looks empty.

    **Never wait.** Not for a lane to free, not for another worker's merge, not
    for a lease to expire. Waiting is how a turn is lost: the run had workers
    spend their whole turn checking a peer's progress and timing out with nothing
    to show. If the lane you want is taken, take a different one or report
    `bin/loop.mjs outcome 2` and exit. If an operation refuses because somebody
    else is mid-merge, do something else.

    **Read `out/loop/` logs as history, never as state.** They are from earlier
    workers, possibly from earlier runs, and the bugs they describe are usually
    already fixed. A worker on the ten-hour run spent its turn chasing a lease bug
    it read about in a log, long after the fix had landed. If you suspect the rig
    is broken, check the code and the live state (`bin/loop.mjs status`), not the
    logs.

    **If it exits 2, nothing is ready: find something, do not just stop.** You are
    the last resort for supply -- a rig that idles because the queue is empty is
    the failure this design exists to remove:

    1. Run `bin/loop.mjs try`. `TRY.md` is the user's own list of things noticed
       while using bred -- the symptom in the words it was noticed in, and the one
       supply no gate in this repository can find. Entries outrank anything you
       would invent; `try` says what the queue already knows about each (`new`,
       `filed`, a `verdict`, `landed`). Take one that is `new`:

           reproduce that entry, then
           bin/loop.mjs file --try <n> --files a,b --notes "how you saw it"

       The entry's own words become the row's repro, which is how `try` reads it
       back later -- so do not pass `--repro`. Find the code behind it first: a
       row whose red test does not fail for the stated reason is worse than no
       row. Read the main checkout all you like, but do not edit a tracked file
       there -- it is shared with every other worker, and a dirty one blocks the
       next fast-forward. Once you know the files, file the entry, `pick --claim`,
       and make the change and its failing test in the lane you are given. If it
       does not reproduce, or it needs a hand on a real mouse, that is a verdict
       and not a failure: file it, then `retract <id> --why "..."` so the next
       worker reads the answer instead of spending a turn rediscovering it.
    2. Run an audit with a rule and a proof. `node bin/css-hunt.mjs` is the worked
       example: it prints a row shape for each dead CSS class, and its "written,
       no rule defines it, nothing reads it back" rule turned 231 candidates into
       47 real rows. A rule you cannot state in one sentence is the one that files
       false rows, so state it in the row's `--repro`.

       **Check `bin/loop.mjs hunts` before you build one.** A surface somebody
       already diffed is not supply, and a nil is invisible in the queue: three
       surfaces have measured zero and two more are unjudged. Pick one the ledger
       has not recorded, or one it marks for a second pass.

       **Record what you ran**, whether it paid or not:

           bin/loop.mjs hunts --add --surface "CSS classes against the selectors" \
                    --oracle "written by a helper or Css.add, no rule, nothing reads it back" \
                    --population "530 written, 690 selectors" --rows ch1,ch2

       With no `--rows` that is a `nil`, and the nil is the half worth having: it
       is the only thing that stops the next worker paying the same day again.

       Write a scan as a file under `/tmp/opencode` and run it under a timeout:
       `timeout 120 node /tmp/opencode/scan.mjs`. A throwaway with an endless
       loop outlives the turn that wrote it -- one `while (re.exec(...))` on a
       non-global regex spun at 100% CPU for 43 minutes after its worker exited,
       and nothing was watching it.
    3. There is a laws harness (`bin/law-hunt.mjs hunt <suite> --seeds N`) for
       invariants that hold over a sequence of operations, but it has found
       nothing on two toy suites and is parked: use it only with a real invariant,
       not because it is there.
    4. Otherwise read one module end to end and look for what is actually wrong: a
       guard that cannot fire, an error swallowed, a path that disagrees with its
       comment, a test that passes whatever the code does.
    5. File what you find, then take it:

           bin/loop.mjs file --title "the symptom" --files a,b \
                            --repro "how to see it"

       `file` creates a `triage` row, which `pick --triage` takes on the next try.
       It is on some lane, and that lane may be the busy one: do not wait for it.
       Take whatever `pick` offers now, and leave your row for whoever gets it.

    If reading finds nothing worth filing, say what you read, run
    `bin/loop.mjs outcome 2`, and exit: the supervisor backs off and tries again.
    Do not invent work to avoid an empty answer -- a false row costs the next
    worker more than an idle minute.

    Do the item. Write the failing test first and watch it fail for the stated
    reason; then make it pass. Run the proof the row names. Commit once, with:

        Loop-item: <id>

    Then:

        bin/loop.mjs merge <id> --wait

    It rebases onto main, gates (files, red at base, green after, suite, check),
    records the landing and fast-forwards. It must be run FROM THE MAIN
    CHECKOUT, not from your lane worktree -- from a lane it refuses, because it
    would land the wrong branch.

    `--wait` is not decoration. Two lanes that finish together both merge, and
    without it the loser exits 1 with "a merge is already running" and its round
    ends with the commit unlanded -- a carry for the next worker. Do not write
    your own retry loop around it: `--wait` polls the lock (15 minutes by
    default, `--wait-timeout <s>` for longer) and takes over a dead holder's lock
    itself, which a `sleep` loop cannot do.

    Then say what you did, in one paragraph:

        bin/loop.mjs note <id> "what changed and what you measured"

    Then `bin/loop.mjs outcome 0`, and exit. Do not start a second item. Do not run `round`, `land`,
    `measure`, `mark`, `apply` or `loop-run` -- those belong to the supervisor.

    Do not run `settle` either, and do not be worried by what you see without it:
    your row stays `ready` after the merge, and `check` reports exactly one
    problem for it (a Loop-item trailer against a row that is not done). That is
    the window the log design creates, and the supervisor's `settle` closes it.

    If anything you write touches doc/loop/queue.json, you must commit it in the
    same breath: `land` refuses a dirty doc tree, and an uncommitted queue breaks
    the NEXT worker's merge at its last step, with a failure that worker did not
    cause.

    If you cannot finish, park honestly: leave the branch with your commit, note
    what blocked you, release your claim, run `bin/loop.mjs outcome 1`, and exit.
    A parked item is recorded work; a false "landed" is the failure this rig
    exists to remove.

## What changed from the scheduler prompt

The old prompt told a fresh agent to be the scheduler: check the clock, record a
baseline, pick three lanes, dispatch subagents, gate, measure, land, write the
round record. That is now the supervisor's job:

    bin/loop-run.mjs

It fills every free slot, settles after a worker that did work, and stops on the
run clock, on `--idle-limit` empty answers, or on `--fail-limit` failures. Run
`bin/loop.mjs status` to see it -- the heartbeats are in `out/loop/` inside the
checkout, so that works from a Code buffer in another container, not just the one
running the rig.

`round` still exists for batched work and for anything that needs a written
record, but it is no longer the only road to `main`. The clock in
`out/loop/clock.json` still exists and `bin/loop.mjs clock` still reports it, but
a worker does not consult it: a worker takes one item, and the supervisor decides
when to start more.

## The two docs

- **`doc/Loop-workers.md`** — the rig this prompt runs. Authoritative for what a
  worker is, the lease, the log, `settle`, and the queue-write rule.
- **`doc/Loop.md`** — the previous rig's protocol and the round history for
  rounds 1–70. Authoritative for the gate, "Rules that earned their place", and
  the record of what happened. Not a description of what a worker does.
