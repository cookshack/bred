---
name: subsession
description: Use when the user says "run a subsession", "try a subsession", "spawn a subagent", or wants to watch an agent work in a visible tab. Launches a child session of this chat with bin/loop-child.mjs - and do NOT research the opencode client to do it.
---

# Run a subsession

A **subsession** is a child session of the chat it is launched from. bred adopts
it as a subagent lane, so it appears as a tab **and** in the Assist sidebar while
it works — unlike `bin/loop-run.mjs` workers, which are `opencode run` processes
whose output goes to a file nobody reads until something breaks.

## The command

```
bin/loop-child.mjs "<the task>"
```

Options: `--agent NAME` (default `build`), `--model ID` (`provider/model` or
`provider/model#variant`), `--title TEXT`, `--timeout SEC`, `--dir DIR`.

It prints `session`, `agent`/`model` and `ended` (`done`, `timeout`, or an error).
Run it from a Code chat — `OPENCODE_SESSION_ID` names the parent. From a plain
shell there is no parent, so pass `--parent <sessionID>` or it refuses.

## Do not write your own

This was researched from opencode's source once already, at the cost of a round.
`bin/loop-subagent.mjs` is the implementation: it creates the client, resolves the
parent, creates the child with the agent and model the `subagent` tool would use,
prompts it, and waits for the turn to end. Use it.

## Three facts, each of which cost a round

- **A script cannot call the `subagent` tool.** `tools.subagent` is unreachable
  from Code Mode and the server has no tool-invocation route (both checked). It
  creates a *session* with `parentID` set; bred adopts that as a lane
  (`Subagent.adopt`, `ext/code/subagent.mjs`). That adoption is why a script-made
  child is visible at all.
- **A child inherits no agent and no model.** Create it with both, as the tool
  does (`agent` named, `model` falling back to the parent's). A child with
  neither lands on the ambient provider default — in this container that key had
  expired, so the child died in seconds while its parent chat was fine.
- **`session.idle` never arrives** for a created session. Its turn ends at
  `session.execution.succeeded`. Waiting for an idle hangs for the whole timeout
  while the child works perfectly.

## The loop rig

`bin/loop-prompt.mjs` is this same mechanism driving the work queue: each worker
is a subsession of the chat that runs it, so the whole rig is visible.

```
bin/loop-prompt.mjs --workers 1 --once      # one worker, then stop
bin/loop-prompt.mjs --dry                   # what it would create
```

For a single agent doing one thing, use `bin/loop-child.mjs` directly.
