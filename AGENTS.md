# Code Extension

You and I are improving the Bred editor.

See Specification.md for a general overview.
See Files.md for an overview of the source files.
See doc/Man.md for the manual page viewer and parser, and its current scoreboard.
See doc/Loop-workers.md for the unattended loop rig that runs today, doc/Loop.md
for the previous rig's protocol and round history, doc/Loop-queue.md for the
queue, and `bin/loop.mjs help` for the commands. `doc/Loop-prompt.md` is the
worker prompt; a run's state lives in `out/loop/` (cross-container) and
`$BRED_WORKTREE_ROOT/bred-loop/` (container-local scratch), both untracked.

## The loop rig

    bin/loop.mjs status        # queue, clock, lanes, claims, workers; any container
    bin/loop.mjs lanes-up      # provision bred-a1..a3; a fresh container has none
    bin/loop-run.mjs           # supervisor: workers until stopNew (--once, --workers N)
    bin/loop.mjs drain         # stop starting workers; the ones in flight finish
    bin/hours N                # arm the clock -- only the user runs this

Run `lanes-up` first: without it a worker's pick finds no lane, exits 2, and the
rig reads that as an empty queue. `pick` hands out `ready` rows only; `--triage`
also hands out `next` and `triage` (the worker writes the failing test). A queue
of only retired rows is dry, and a rig on it will idle: the supply then is
`bin/loop.mjs try` and a hunt, both described in `doc/Loop-workers.md`.

The supervisor never does an item. A worker does: `pick --n 1 --claim`, work in
the lane worktree it prints, one commit with `Loop-item: <id>`, `merge <id>
--wait`, `note <id> "..."`, `release <id>`. `bin/loop-prompt.mjs` is the same
loop with workers as subsessions of this chat (visible tabs, one at a time).

## Context

Bred is my personal project, used daily. Focus on improvements for me, not accessibility.

Bred runs out of a git checkout — always a development build. No packaging.

Portability is extremely low priority. Assume Debian-derived distro.

## Commits

Always commit changes once they're done and verified. Don't wait to be asked.

Hooks are configured with an **absolute** `core.hooksPath` by `bin/set-hooks.mjs`
(which `npm run prepare` runs after `husky`). A relative `.husky/_` does not
exist in a linked worktree and git runs no hook there silently, which is where
every loop lane and every agent branch commits. `bin/check-hooks.mjs` is part of
`npm run check` and names the fix if the setting is missing or relative.

A worktree therefore needs its `node_modules` (and `lib/`, `ext/*/lib`) before
it can commit, because the hook runs `npm run check` there; `bin/loop.mjs
lanes-up` provisions the lanes, and a session worktree needs the same links.

## opencode container (`docker/opencode/`)

Built with `make oc` (image `opencode-bred`), run via `bin/code` / `bin/codesh`. It bakes a
headless render helper (system Chromium + puppeteer-core) at `$HOME/tools/render.mjs` and a
global `render-web-page` skill, so agents can screenshot or measure local pages. See the skill for
usage. It also bakes TeX Live (`pdflatex`, latex-base + latex-recommended) so agents can compile
LaTeX documents, and `man-db` with `groff-base` so agents can read and test manual pages
(`man -w`, `man -Tutf8`, `./bin/man-audit --parse`). Rebuild the image after changing the Dockerfile,
`tools/`, or `skills/`.

**Skills live in `docker/opencode/skills/`** -- that directory is the docker build *context*, so
its `COPY skills ...` refers to itself and a skill anywhere else (a repo-root `skills/`, say) is
never baked and never seen. A Code buffer now runs `bin/oc-ensure` before spawning, so a skill
edit needs no manual `make oc`, but it does need to be in that directory.

The container user is `matt` with home `/home/matt`, matching the host so that
`~/src/...` means the same thing inside and outside; `/home/node` is a symlink to it for
older scripts.

## Linting

Run `npm run check` to verify code style before you're done. This calls eslint with
`@cookshack/eslint-config` across `js/*.mjs`, `js/*.js`, `ext/*/*.mjs`, `test/*.mjs`.

## Testing

Run `npm test` to run every test file, one mocha process per file
(`bin/run-tests`). It defaults to 3 workers, a 768 MB heap per file and a 5 s
per-test timeout; `JOBS=n`, `HEAP=n` and `TIMEOUT=n` override them. Separate
processes bound what a leaked window,
editor or watcher can hold: the old single process kept every file's state and
grew to ~1.6 GB, enough to get the machine OOM-killed while the editor was open.

The commit hook runs `npm run check` only. The suite moved to the push gate: it
is slow, and part of it reads the host (installed man pages render differently
with a newer page or groff; a Code test can start a real container), so a red
suite at commit time was too often the environment and not the change.

Run `npm run verify` to run the checks and the full suite by hand and stamp the
tree, so the pre-push hook skips that tree on the next push. The pre-push hook
itself runs `bin/pre-push-check` in full (check + `npm test`) unless the tree is
stamped; `--e2e` narrows it to `bin/run-tests test/*e2e*.mjs`. When a systemd
user session is available the gate runs in a transient scope with
`MemoryMax=3G` (`PRE_PUSH_MEMORY_MAX`, `PRE_PUSH_MEMORY_HIGH` and
`PRE_PUSH_MEMORY_SWAP_MAX` override it), so a runaway test is killed inside the
scope instead of taking bred with it; without one it logs `bounded: no` and
runs unbounded. A post-merge hook runs it automatically when an `agent/*` branch
is merged into the main checkout; the merge happens there, not in the worktree,
so the worktree's own hooks do not run. The loop's `merge` gates its own work at
the integrated tip.

Run `npm run test-indent` for a single test file. Adapt this pattern for others:
`npx mocha test/<name>.mjs`

## Code Style

**Before making any changes, read `node_modules/@cookshack/eslint-config/index.js`.**

Key rules enforced by the config:

- **No semicolons**, single quotes only
- **Stroustrup brace style** — opening brace on same line, else/catch on new line
- **No curly braces for single statements** — omit `{}` for if/for/else
- **Space after `[` and before `]`**, space around `{` in objects: `[ a, b ]`, `{ a: 1 }`
- **No linebreaks in arrays/function calls**: `fn([ { a: 1 }, { b: 2 } ])`
- **`let` with blank line before code** — group all `let`s at block top, then blank line
- **No logical negation** — `!condition`, `!=`, `!==` are blocked. Use positive sense.
- **Prefer `==` to `===`**
- **Booleans use `1`/`0`**, not `true`/`false`
- **No explicit `0` for falsy** — leave undefined variables alone
- **Files must end in a newline**
- 2-space indent, no tabs

### Conventions

- **`d()` takes single arg**: `d('msg')` or `d({ obj })`, never multiple args
- **String formatting**: `'xxx' + var`, not template literals `` `xxx${var}` ``
- **Variable naming**: no capitals — `textBuffer`, not `TextBuffer`
- **Event structure**: `event.properties.part`, not `event.data.properties.part`
- **Permission prompts**: `Prompt.yn()` for yes/no, not `Prompt.ask()` with options
- **Colors**: use CSS variables — `--clr-emph` (emphasis), `--clr-fill` (backgrounds), `--clr-nb3` (important text)
- **Clickable things**: mark them with `data-run`, don't style them. `css/bred.css`
  already gives every `[data-run]` element `cursor: pointer` and
  `color: var(--clr-emph)`, plus a hover fill. Emph colour *is* how the app says
  "you can click this", so an extra `text-decoration: underline` is a second,
  competing signal — don't add one.
- **Hover text**: use `data-hover`, or let `data-run` supply the command's name,
  never the browser's `title` attribute. `js/bred.mjs`'s mouse handler sends
  `[data-hover]` and `[data-run]` to Bred's own hover view (`hover.on`), while
  `title` draws a browser bubble that does not match the app.

## Debugging

```javascript
import { d } from '../../js/mess.mjs'

let a

a = 1
d('some message')
d({ a }) // single arg only
```

## Architecture

Read `doc/Dependencies.md` for the module dependency graph:
- Init order: `Opt → Scroll → Hist → Area → Cmd → Em → Win → Buf → Frame → Pane → ...`
- Module hierarchy: `Win → Area → Tab → Frame → Pane → View → Buf`
- One Buf can have multiple Views (split panes), one View belongs to one Pane

Read `js/README.md` for the core model:
- **Buf**: pure data, no DOM. `b.co` for content, `b.views` for views, `b.mode` for mode.
- **View**: connects Buf to DOM. Has `view.ed` (codemirror) or is a div view (pure DOM, `view.point`).
- **Editor vs Div views**: `Ed` mode creates editor views; `Div` mode creates div views.
- **Mode system**: `Mode.add(key, spec)` with hooks (`viewInit`, `append`, `insert`, etc.), `parentsForEm` for keybinding inheritance.

## Event System

Read `doc/Em.md` for the key binding system:
- Event maps form trees for `C-x C-f` style sequences
- `Em.on(seq, cmd)` registers bindings
- Active maps stack determines precedence: `[ minor, ..., mode, parentEms..., root ]`
- `Em.handle(we, view)` is the main entry point for DOM events
- Mouse events use names: `Left`, `Aux`, `Right`

## Async Boundaries

All file system and subprocess operations cross IPC to main process.

Key files (look for `// ASYNC:` markers):
- `js/tron.mjs` — IPC bridge to Electron main process
- `js/main-file.mjs` — file operations (read, write, stat, watch)
- `js/main-dir.mjs` — directory operations
- `js/main-shell.mjs` — shell execution with pty
- `js/main-lsp.mjs` — LSP client
- `js/main-browse.mjs` — browser views

## Global State

Read `doc/Globals.md` for singleton modules:
- `Win.current()` — current window
- `Pane.current()` — focused pane in current frame
- `Buf.shared()` — all buffers, MRU ring
- `Em.root` — global event map
- `Area.current()` — current area
- `globalThis.bred._shared()` returns shared state

## ext/code: Opencode UI

Uses opencode v2 via `@opencode/client` (copied into `ext/code/lib/opencode/` by
`ext/code/bin/postinstall`, which also writes `version.json`). Generated types live at
`ext/code/lib/opencode/promise/generated/types.d.ts`.

### Files
- `ext/code/code.mjs` — main extension
- `ext/code/code.css` — styles
- `ext/code/comm.mjs` — client creation (`OpenCode.make`)
- `ext/code/event.mjs` — v2 event subscription + translation to legacy events
- `ext/code/stop.mjs` — `session.interrupt`
- `ext/code/subagent.mjs` — subagent state and the tabs their output goes to

### Conventions
- Match events by `sessionID` from `buf.vars('code')`
- Subagent output is split into its own tab, not the main transcript. Route a
  part by its `sessionID` with `Util.outBox` / `Util.eachOut`; the tabs are
  created and listed by `subagent.mjs`.
- `event.mjs` translates v2 events (`{ type, data, location }`) into the legacy
  `{ type, properties }` shapes the handlers in `code.mjs` consume. Prefer adding
  a translation there over changing every handler.
- v2 client methods return parsed output and **reject** on error (no `{ data, error }`).
- Session methods take `location: { directory }`; prompts take `{ sessionID, text }`
  and model/agent are set with `session.switchModel` / `session.switchAgent`.
- Test the extension offline with `test/fake-oc.mjs` + `test/code-events.mjs`.

### Subsessions ("run a subsession")

Two different things spawn an agent, and the words decide which:

| the user says | mechanism | what it is |
| --- | --- | --- |
| **"subagent"**, **"task"**, "spawn an agent" | the `subagent` tool | an agent you spawn inside your turn |
| **"subsession"** | `subsession "<the task>"` | a session you create from code |

**"Subagent" means the tool**, if you have it. A primary agent does; a subagent
does not (its toolset is `execute, edit, glob, grep, read, shell, skill,
webfetch, websearch, write` -- checked). So: call `subagent` when you have it. If
you do not, say you cannot nest rather than silently substituting -- a subsession
is not a fallback for a subagent, it is a different thing that exists because
some contexts (a script, a nested agent) have no tool to call.

**"Subsession" means the script.** Then run:

```
subsession "<the task>"
```

It is on `PATH` in the container, so do not go looking for a file first. Do not
research the opencode client or write a script of your own: that is the launcher,
and the how is in the bred checkout's `bin/loop-subagent.mjs`. Options: `--agent
NAME` (default `build`), `--model ID`, `--title TEXT`, `--timeout SEC`, `--dir
DIR`. It needs `OPENCODE_SESSION_ID`, which every agent has; from a plain shell
pass `--parent`. The child works in this chat's project directory, not in the
shell's cwd.

A subsession is a child session of this chat, so it appears as a tab and in the
Assist sidebar while it works. What it gives up in exchange for being scriptable
is that nothing in the transcript ties it to the turn that made it -- `Task:` is
a tool call, `Subsession:` did not come from one.

Three facts that each cost a round, so do not rediscover them:

- A script **cannot call the `subagent` tool**. `tools.subagent` is unreachable
  from Code Mode and the server has no tool-invocation route (both checked). It
  creates a session with `parentID` instead, and bred adopts that as a lane
  (`Subagent.adopt` in `ext/code/subagent.mjs`). That is why observable things
  need a change on the bred side.
- A child **inherits no agent and no model**. Pass both, the way the tool does;
  `bin/loop-subagent.mjs` already resolves them, including the parent-model
  fallback. A child with neither lands on the ambient provider and dies there.
- **`session.idle` never arrives** for a created session. Its turn ends at
  `session.execution.succeeded`; waiting for an idle hangs for the whole timeout.

### Key SDK Methods
- `OpenCode.make({ baseUrl, headers })` — create client
- `client.session.create({ location: { directory }, title, agent, model })`
- `client.session.switchModel({ sessionID, model: { id, providerID, variant } })`
- `client.session.switchAgent({ sessionID, agent })`
- `client.session.prompt({ sessionID, text })`
- `client.message.list({ sessionID })`
- `client.event.subscribe()` — async iterable of v2 events
- `client.permission.reply({ sessionID, requestID, decision })`
- `client.session.form.reply({ sessionID, formID, answer })` / `.cancel(...)`
- `client.provider.list({ location })` / `client.model.list({ location })`

### Known Issues
- Event stream must be started before sending prompts
- Each buffer needs its own event subscription
- v2 event subscriptions are live-only (no replay); bred reconnects on drop
