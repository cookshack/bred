# Loop queue

The durable half of the unattended loop's state. `doc/Loop.md` is the protocol;
this file is the "do not redo" list, and it is tracked so that losing the
session's worktree root does not lose the queue again.

The loop owns this file. Lanes read it and never edit it.

    run     stopped after round 18 (one round on the new tool)
    round   18 done at c1562d7; no round is scheduled
    main    ba74ca6      green; the record names the tip it verified
    state   out/loop/ (clock, run records, logs; untracked) and
            $BRED_WORKTREE_ROOT/bred-loop/ (claims, round lock; untracked)
    sweep   1:16p/147w  3:0p/0w  5:0p/0w  7:2p/7w  8:2p/9w   (round 18, c1562d7)
    plans   doc/Loop-upgrade.md (the loop's) and doc/loop/plan-2026-11-24.md
    hot     none

`bin/loop.mjs status` derives the same facts from git and the queue; this block
is prose and is not worth trusting over the command. The tables below are
generated from `doc/loop/queue.json` by `bin/loop.mjs report --write`.

Statuses: `ready` (dispatchable), `next` (queued after a decision or another
item), `triage` (needs evidence before it can be called a bug), `done:<hash>`
(merged on `main`). An item that turned out to be a measurement error is `done`
too, with the verdict in its title.

`files` is the item's file set, and it is authoritative: the loop checks it for
two lanes overlapping, and against the dirty tree and the files touched in the
last two hours (not counting the loop's own commits, listed as `own` in
`state`). An item whose files are busy is `next`, whatever its status was
before.

<!-- loop:queue -->
## Backlog

| id | area | lane | status | title | files |
|----|------|------|--------|-------|-------|
| ch53 | core | a2 | next | the welcome page's Recent commands list is always empty: js/welcome.mjs indexes the command history with Hist.at(-i), which is plain array indexing, so every item is undefined | js/welcome.mjs, test/welcome.mjs |
| ch56 | core | a1 | next | RETRACTED: test probe filed by mistake, not a symptom -- the filer was checking whether `loop file` worked, then withdrew it. Do not pick. | js/css.mjs |
| ch59 | core | a2 | next | RETRACTED: the filed symptom was false -- saveWindowState does clear 'maximized' on unmaximize, and the window reopens unmaximized. Do not pick. | js/main-window-state.mjs, test/window-bounds.mjs |
| ch70 | code | a1 | next | code-msg-tab-link is a dead class: the word already reads as a link through data-run, so the name goes rather than gaining a rule | ext/code/ui.mjs |
| ch92 | core | a3 | next | x | a, b |
| ch93 | core | a3 | next | t | a |
| ch103 | core | a1 | next | the switch prompt hides one of two buffers that share a name: it moves the current buffer to the end by comparing names, so both twins leave the ring list and only the last one comes back | js/switch.mjs, test/switch.mjs |
| ch106 | core | a1 | next | a directory holding a symlink loop never lists: onGet's stat follows the link with statSync, so ELOOP escapes the readdir callback and no reply is sent | js/main-dir.mjs, test/main-dir.mjs |
| ch117 | core | a2 | next | the welcome page's two Recent sections share one budget: the every() that fills Recent dirs stops the scan, so ten recent local paths hide every recent link | js/welcome.mjs, test/welcome.mjs |
| th38 | tooling | a3 | next | a worker's lease can name no pid, so a dead worker keeps its lane for the whole ttl: th31's finished commit sat on a3 while pick said nothing available | bin/loop.mjs, bin/loop-run.mjs, bin/loop-claims.mjs, test/loop.mjs |
| ch129 | core | a1 | next | test/clock-timer.mjs re-inits Cmd and Em in beforeEach, wiping state later test files installed at load, so one mocha process fails test/vc.mjs and test/pane-dir-ops.mjs | test/clock-timer.mjs |
| ch149 | core | a2 | next | every pane switch and nested buffer writes nest-PANE/nest debug lines to the user's message log | js/buf.mjs, js/pane.mjs, js/bred.mjs, test/buf-nest.mjs |
| ch167 | core | a3 | next | undo and redo read the modified flag from the undo history instead of the text on disk: undo after a save leaves the buffer unmodified, and redo back to the saved text leaves it modified | js/wode.mjs, js/wode-view.mjs, test/ed-modified.mjs |
| ch170 | core | a1 | next | every keystroke writes five EM debug lines to the message log: Em.handle logs the event, view and buffer, and originalHandle logs again plus the binding it matched | js/Em.mjs, test/em-log.mjs |
| ch179 | core | a2 | next | the .darkButton icon is showing up as the missing image indicator (on the Welcome page) | js/icon.mjs, js/welcome.mjs, test/welcome.mjs, test/icon.mjs |
| ch182 | core | a3 | next | the Chmod prompt in Dir should also be nested | js/dir-ops.mjs, test/prompt-nest.mjs |
| ch183 | core | a3 | next | every start writes two debug lines per stylesheet to the message log | js/style.mjs, test/style-log.mjs |
| ch185 | core | a3 | next | every start writes two debug lines per stylesheet to the message log | js/style.mjs, test/style-log.mjs |
| ch189 | core | a1 | next | opening the context menu on a text buffer writes five vregion debug lines to the message log | js/wode.mjs, test/wode-region-log.mjs |
| ch214 | core | a2 | next | closing a text buffer writes a 'WODE handling remove of buf <name>' debug line to the message log | js/wode.mjs, test/wode-log.mjs |
| ch226 | core | a2 | next | stepping back through an incremental search writes two 'redecorate' debug lines to the message log | js/wode.mjs, test/wode-search-log.mjs |
| ch227 | core | a3 | next | flush lines asks in the float area and replaces the text buffer it is about to filter: js/ed.mjs calls Prompt.ask with no nest for a one-string prompt with nothing under it | js/ed.mjs, test/prompt-nest-flush.mjs |
| ch234 | core | a2 | next | the query extension's one-string prompts ask in the float area and replace the buffer you were reading | ext/query/query.mjs, test/prompt-nest.mjs |
| ch245 | core | a2 | next | Code Sessions search sessions cmd should use a nested prompt | js/ed.mjs, test/prompt-revert.mjs |
| ch256 | code | a1 | next | the "Open session in" dialog from Open Code Session should open in a nested prompt | ext/code/sessions.mjs, js/prompt.mjs, test/code-sessions.mjs |
| ch260 | core | a2 | next | the query extension's 'go' (web search) prompt opens as a float in bred-float and replaces the buffer you were reading instead of nesting in the pane | ext/query/query.mjs, test/prompt-nest-query.mjs |
| ch268 | code | a1 | next | left and right arrows do nothing in a Code Sessions buffer | ext/code/sessions.mjs |
| ch269 | code | a1 | next | a query chat whose message ends in ? gets Browse and External links for '??' | ext/query/query.mjs, test/query-path.mjs |
| ch270 | code | a2 | next | a query chat whose message ends in a question mark gets Browse and External links for a doubled mark | ext/query/query.mjs, test/query-path.mjs |
| ch272 | core | a1 | next | A-% is bound in the root map to 'query replace', which only Ed mode registers, so in every div buffer it resolves to a command Cmd.get cannot find | js/bred.mjs, test/root-bindings.mjs |
| ch282 | core | a2 | next | vc reset asks 'Reset Git dir?' in the float area, so the confirm replaces the VC buffer you are reading | js/vc.mjs, test/prompt-nest-reset.mjs |
| ch283 | core | a2 | next | the vc confirms ask in the float area and replace the log behind them: vc reset and the hub's mark done call Prompt.yn with no nest | js/vc.mjs, test/prompt-nest.mjs |
| ch286 | core | a1 | next | the welcome page's Home link is a dead click: it names 'home', which only the Dir mode registers, so Cmd.run warns and the page does not change | js/welcome.mjs, test/welcome.mjs |
| ch288 | core | a1 | next | four icon names in js/icon.mjs's `if (have)` block can never fire: the img/ returns above it answer assist, menu, shell and welcome first, so installing all-the-icons never upgrades them | js/icon.mjs, test/icon.mjs |
| ch302 | code | a1 | next | Subagent.setPrompt is exported with a comment but nothing calls it | ext/code/subagent.mjs |
| ch337 | core | a1 | next | cmd add | a |
| mh10 | man | a1 | next | js/man-char.mjs exports charByNumber and js/opt-util.mjs exports d, and neither is named anywhere outside its own file | js/man-char.mjs, js/opt-util.mjs, test/module-exports.mjs |
| ch353 | core | a1 | next | js/wode-view.mjs exports vonFocus and voffFocus, which nothing outside the module names: both are called only from the module's own init | js/wode-view.mjs, test/module-exports.mjs |
| ch356 | core | a2 | next | two functions are referenced only from a branch that cannot run: ext/core/lang.mjs's autocompleteTags sits behind '0 && (autocomplete = autocompleteTags)', and js/wode-view.mjs's ensureCursorVisible behind 'if (0)' | ext/core/lang.mjs, js/wode-view.mjs, test/dead-branch-exports.mjs |
| th48 | tooling | a1 | next | four exports of bin/loop-subagent.mjs are named only inside their own module: childPrefix, authHeaders, parent, modelRef and watch are dead surface | bin/loop-subagent.mjs, test/subagent-exports.mjs |

## Triage

| id | area | lane | status | title | files |
|----|------|------|--------|-------|-------|
| ch364 | core | a2 | triage | ext/assist/assist.mjs exports make, which nothing in the tree names: it is a dead helper with no caller | ext/assist/assist.mjs, test/assist-exports.mjs |

## Done

| id | area | lane | status | title | files |
|----|------|------|--------|-------|-------|
| l4 | tooling | a3 | done:4c4740c5 | batch: the pane that shows a view, and a dead lease reaped (p144, l3) | js/Pane.mjs, bin/loop-claims.mjs, test/pane-holding.mjs, test/loop.mjs |
| c17 | core | a3 | done:448a374b | batch: Em.seq keeps a space key, and Cmd.get agrees with getAll (p141, p142) | js/Em.mjs, js/cmd.mjs, test/em-seq-space.mjs, test/cmd-minors.mjs, test/ed.mjs |
| c15 | code | a2 | done:2f97b214 | the `Creating session...` placeholder is never removed, so it stays above the first turn and can receive an orphan delta | ext/code/code.mjs, test/code-prompt-e2e.mjs |
| c14 | code | a2 | done:835b9b00 | text and reasoning deltas take their part id from state, so after a dropped started event they are attributed to part 0 | ext/code/event.mjs, test/code-events.mjs, test/code-prompt-e2e.mjs |
| b8 | man | a1 | done:b8f0fabc | batch: a cell request and a dot-only line (p75, p128) | js/man-parse.mjs, test/man-parse.mjs |
| p130 | man | a1 | done:a0e05f0b | `\$@` interpolation does not quote its arguments: groff prints `["a" "b" "c"]`, bred `[a b c]` | js/man-parse.mjs, test/man-parse.mjs |
| b7 | man | a1 | done:d62483ed | batch: table spans, character names, and the \v paren form (p79, p83, p34) | js/man-parse.mjs, js/man-char.mjs, test/man-parse.mjs |
| b6 | man | a1 | done:d62483ed | batch: escapes and synopsis spacing (p102, p76, p77) | js/man-parse.mjs, test/man-parse.mjs |
| b5 | man | a1 | done:30263abb | batch: macro arguments, a bar, and a cut body line (p101, p118, p119) | js/man-parse.mjs, test/man-parse.mjs |
| p129 | man | a1 | done:fa903264 | .sp N loses its count: one space block whatever N is, and man-render draws one gap | js/man-parse.mjs, js/man-render.mjs, test/man-parse.mjs, test/man-render.mjs |
| p128 | man | a1 | done:b8f0fabc | a `.`-only line with no pending `\c` adds a space block; groff draws no gap | js/man-parse.mjs, test/man-parse.mjs |
| c13 | code | a2 | done:aa5130e6 | handlePartDelta draws a text delta as a thinking block when the assistant message element is missing (a reconnect that dropped session.text.started) | ext/code/code.mjs, test/code-prompt-e2e.mjs |
| b4 | man | a1 | done:f6b63ada | batch: joins and space blocks (p55, p73, p126) | js/man-parse.mjs, test/man-parse.mjs |
| p50 | core | a2 | done:9de793c3 | the peer-push test was reverted from main (b0b0afd; its commit fbdef92 is in main history). Both tests fail in the full suite (v1 !== v1X) while standing alone and under bounded c8 they pass; the first deliverable is a proof that fails at base, not only in suite order — until then the red gate parks it. Patch: $LOOP/p50-crash/a2-wip.patch | test/wode-view-e2e.mjs, js/wode*.mjs, js/view.mjs |
| p64 | man | a1 | done:cc7042c | `.Fn` in a SYNOPSIS also ends with `;` in groff; we do not print it (found in p61's report) | js/man-parse.mjs, test/man-parse.mjs |
| p65 | man | a3 | done:8f3eabee | verdict: the streaming decoder is already correct and a typed-array fake would be coverage-only, which the red gate cannot merge |  |
| p66 | man | a3 | done:c1562d7 | `flushPeer`'s `catch { return }` treats a throwing `sendableUpdates` as already flushed, so a broken collab field skips the wait silently (found in p50's report) | js/wode-view.mjs, test/wode-view-e2e.mjs |
| p47 | man | a3 | done:8c684ac | `strace-log-merge(1)`, `mendex(1)`, `gpg(1)`, `man(1)` residuals (1-2 words each) | bin/man-diff, test/man-diff.mjs |
| p57 | man | a2 | done:6e94402 | a colon list reports the last failing candidate; with a mode-000 part before a missing one it names the missing one | js/man.mjs, test/man-viewer.mjs |
| p44 | man | a1 | done:3f79ddf | `tbl(1)`/`gtbl(1)`'s example table prints `eleven;11` where man prints `eleven 11` | js/man-parse.mjs, test/man-parse.mjs |
| p53 | man | a1 | done:49156f7d | an `%A`-only `.Rs` ends with a period; groff ends with a comma (no corpus occurrence) | js/man-parse.mjs, test/man-parse.mjs |
| p54 | man | a1 | done:eac2c89c | a no-output request between a `\c` and the next line swallows the join (0 corpus occurrences) | js/man-parse.mjs |
| p55 | man | a1 | done:f6b63ada | a `\c` followed by a blank line: groff joins to the next text line, we make a paragraph break | js/man-parse.mjs, test/man-parse.mjs |
| p56 | man | a1 | done:889ce7c | a text line after `.br` starts with a space (`test/man-parse.mjs:2470` enshrines it); groff has none | js/man-parse.mjs, test/man-parse.mjs |
| p19 | man | a1 | done:1c115f6 | verdict: .Rv/.Ex have no -exit/-nop flags; only a leading -std is a flag, later args are names (p19 corrected the doc) | js/man-parse.mjs, test/man-parse.mjs |
| p33 | man | a1 | done:7846c1d0 | after a macro under `.Sm off`, a text line still gets a space (groff joins it) | js/man-parse.mjs |
| p34 | man | a1 | done:d62483ed | `\v(`-delimited arguments are read as a 2-char name (no corpus use found) | js/man-parse.mjs, test/man-parse.mjs |
| p45 | man | a1 | done:07e195dd | `.nr x +N` / `.nr x -N` set the register; groff adds/subtracts (found in p27) | js/man-parse.mjs |
| p59 | man | a1 | done:0f1668e6 | a man page with no `.TH` loads no macro package in groff: man(1) drops the `.SH` headings and prints U+2010; we render headings (pcre2demo(3)) — refuse or mimic? | js/man-parse.mjs, test/man-parse.mjs |
| p12 | man | a1 | done:3eb439b | `\c` joins forward only (ext2/3/4.5 `trackingfile`) |  |
| p13 | man | a1 | done:3eb439b | `\F` and `\m \M \k \S \v` take their own forms (kernel-install `THE TION`, git-subtree, mflua) |  |
| p14 | man | a1 | done:3eb439b | `.Sm off` starts suppressing at the second call (ssh_config `PermitRemoteOpen host:port`) |  |
| p16 | man | a1 | done:3eb439b | ssh(1) synopsis `-D [bind_address:]port`: fixed by p14 |  |
| p20 | man | a2 | done:546bfee | a readable whole `man -w` line wins over its split parts (Man.md gap 3) |  |
| p23 | man | a1 | done:8edfd43 | `.Lb` maps through groff's table (9 libcrypt pages) |  |
| p24 | man | a1 | done:8edfd43 | `.In` prints `#include <...>` in SYNOPSIS (47 pages) |  |
| p26 | man | a1 | done:8edfd43 | `.do` runs its remainder instead of printing it (11 pages) |  |
| p27 | man | a1 | done:8edfd43 | `\n+[reg]` steps then reads (sensible-editor 1-5, zlib 1-3) |  |
| p35 | man | a2 | done:d59ccf7 | a whole `man -w` line that stats as a file is settled by its read |  |
| p36 | man | a2 | done:d59ccf7 | one `Cannot read <path>: <reason>` shape |  |
| p28 | man | a3 | done:244c425 | `man-diff` joins at a `\:` the page marks, not at every "/" |  |
| p31 | man | a3 | done:244c425 | a justified paragraph is not a table (hgrc `forthe`) |  |
| p37 | man | a3 | done:244c425 | a bordered cell's continuation at the left edge (TIFFGetField 6 → 0) |  |
| p39 | man | - | done:7ce2ecf | a background subagent is launched, not finished (tick, routing, ⏳) |  |
| p25 | man | a1 | done:d5042d1 | `.Rs` quotes `%T` only in a `%B`/`%J` reference, and takes groff's serial comma (14 ssh references) |  |
| p40 | man | a1 | done:d5042d1 | a `\c` tag line stays open across a macro (paperconfig `--paperpapername`, 5 dmstats tags) |  |
| p46 | man | a2 | done:2261231 | a colon-list part with no read bits says `Permission denied` |  |
| p21 | man | a2 | done:2261231 | lzma verdict: the header bytes are destroyed by the UTF-8 decode, so no safe sniff; `lzcat` already last |  |
| p41 | man | a3 | done:a18cd1b | the truncated mdoc banner is a header (5 pages, 31 → 1 words) |  |
| p42 | man | a3 | done:a18cd1b | the `\:` join accepts ":" (`bash(1)` 4 → 2) |  |
| p43 | man | a3 | done:a18cd1b | the `\:` join accepts "@" (`troff(1)` 2 → 0) |  |
| p52 | man | a1 | done:d9906f4 | a bare `.Nm` in a `T{`/`T}` cell prints the document name (both crypt pages 0) |  |
| p48 | man | a3 | done:2c5b9df | `man-diff --page` prints `lost <n>` before the sample |  |
| p30 | man | a3 | done:2c5b9df | verdict: no mdoc U+2010 rule; `man-diff` folds U+2010/U+2011/U+2212 (pcre2demo 67 → 12) |  |
| p58 | man | a1 | done:9ba3175 | `.hla`/`.hpf` are no-output requests; both Czech pages parse (corpus back to 4123/27) |  |
| p51 | man | a2 | done:c2b32ec | the `cat` fallback keeps its bytes, so the renderer names a mislabelled page's format (the app half is p63) |  |
| p60 | man | a3 | done:f3f1539 | `man-diff` folds typographic quotes; pcre2demo 12 → 0 (U+2018 folds to a backtick) |  |
| p62 | man | a3 | done:f3f1539 | the hyphen join is decided from the page source and applied to both sides; section 3 14 → 0 |  |
| p49 | man | a3 | done:f3f1539 | coverage re-measured over the whole suite: 100/99.97/100/100/98.88 line, branch 94.56/98.75/97.18/90.28 |  |
| p61 | man | a1 | done:b601364 | `.Fc` ends a SYNOPSIS declaration with `;`, and only in SYNOPSIS |  |
| p63 | man | a3 | done:ec7eedf | the pty's bytes cross IPC as Buffers; one streaming decoder per run; the real-pty test names gzip |  |
| s17 | man | - | done:9b8958c | stabilisation after the red merge: `Opt.load` survives a payload-less response, the opt tests install their own fake; a2's peer-push test reverted (p50) |  |
| p67 | man | a1 | done:ba79104 | a .Ss subsection inside SYNOPSIS resets the section state, so .Fn and .Fc lose the ; (groff keeps doc-in-synopsis-section across .Ss; no installed page hits it) | js/man-parse.mjs, test/man-parse.mjs |
| p68 | man | a2 | done:74ba52d | a colon-list part with read bits whose read fails ranks with a missing part, so a later miss can still shadow it; no test covers that ordering | js/man.mjs, test/man-viewer.mjs |
| p69 | man | a1 | done:2e66879 | a .br before any text emits an extra blank line, and two consecutive .br are not collapsed (groff keeps one break) | js/man-parse.mjs, test/man-parse.mjs |
| p70 | man | a1 | done:d8a351c | strace-log-merge(1) prints strace\-log\-merge literally in the synopsis; synopsisStart pushes args[0] raw where handleFont/OP expand it | js/man-parse.mjs, test/man-parse.mjs |
| p71 | man | a3 | done:72e8ca4 | mendex(1) one "lost" word is a tab display difference ("" vs two quote tokens); decide whether man-diff should treat a tab as non-separating | bin/man-diff, test/man-diff.mjs |
| p72 | man | a3 | done:aae6139 | ps(1) is 103 of section 1's words: man(1) wraps a comma-separated option list, and man-diff does not join a line that ends at a comma in that list; find a rule that joins it without joining prose commas | bin/man-diff, test/man-diff.mjs |
| p73 | man | a1 | done:f6b63ada | toText ignores space blocks, so .sp/blank lines are invisible to asText while man-render draws them; measurement-neutral (normal() collapses), pre-existing | js/man-parse.mjs, test/man-parse.mjs |
| p74 | man | a1 | done:00dc308 | ps(1) loses 95 words because a macro line inside a T{ } tbl cell stays raw (.BR pcpu ). instead of pcpu).); every T{ } cell using a macro is affected; the ps(1) pin in test/man-diff.mjs must be updated with the fix | js/man-parse.mjs, test/man-parse.mjs, test/man-diff.mjs |
| p75 | man | a1 | done:b8f0fabc | .IP "" 2 inside ps(1) cells (and nested .TS value lists) stays raw cell text; .IP draws no text, so it may join tableRequests or need a no-op path (the 18-word surplus, not lost) | js/man-parse.mjs, test/man-parse.mjs |
| p76 | man | a1 | done:d62483ed | in mdoc mode the man(7) .SY/.OP pair renders with no separator (strace-log-merge[-a]); pre-existing, only reachable if an mdoc page uses them | js/man-parse.mjs, test/man-parse.mjs |
| p77 | man | a1 | done:d62483ed | the parser maps the \t escape and a literal tab to the same character, erasing groff's zero-width vs tab-stop distinction; man-diff works around it | js/man-parse.mjs, test/man-parse.mjs |
| p78 | man | a1 | done:ee005d2 | L\[tmu]C renders L™C; groff prints L×C: js/man-char.mjs maps tmu to ™ instead of ×, the last lost word on tbl/gtbl | js/man-char.mjs, test/man-parse.mjs |
| p79 | man | a1 | done:d62483ed | on tbl(1) a l ld / r ^ table orders foo before r; man prints r then foo (word order around a vertical span) | js/man-parse.mjs, test/man-parse.mjs |
| p80 | man | a1 | done:cbbe080 | hy prints ASCII - ; groff prints U+2010: page-visible, measurement-neutral because man-diff folds it | js/man-char.mjs, test/man-parse.mjs |
| p81 | man | a1 | done:c3ff554 | Greek capitals are shifted one letter: *H is Η but should be Θ, *Q Θ should be Ψ, *Y Ψ should be Η; lowercase is correct | js/man-char.mjs, test/man-parse.mjs |
| p82 | man | a1 | done:0385d60 | an unknown u-prefixed name (uA) falls through to a hex/bogus codepoint (U+000A) instead of groff's U+21D1 or a refusal | js/man-char.mjs, test/man-parse.mjs |
| p83 | man | a1 | done:d62483ed | about 110 groff_char(7) names are absent (box pieces, md, c*, r!, OK, Eu, fractions); expected for the corpus claim, but the fallback hides it | js/man-char.mjs, test/man-parse.mjs |
| p84 | man | a1 | done:5ea6105 | *G is missing from the char table; groff prints Γ (U+0393), so a page using \[*G] is refused today | js/man-char.mjs, test/man-parse.mjs |
| p85 | man | a1 | done:29665b6 | *f maps to φ (U+03C6); groff prints ϕ (U+03D5); *J/*j/*V/*v are absent from groff too, not gaps | js/man-char.mjs, test/man-parse.mjs |
| p86 | man | a1 | done:6943a15 | .. maps to ‥ (U+2025) but groff refuses it; \[char0x41] is accepted but groff takes decimal charNNN only; missing arrows/lines va/vA/an | js/man-char.mjs, test/man-parse.mjs |
| p87 | man | a1 | done:01f65ce | an ASCII u name is refused only when groff has a plain glyph for it; u0040/u007E and controls still resolve (done: the blanket <0x80 wording was too broad) | js/man-char.mjs, test/man-parse.mjs |
| p88 | man | a1 | done:50a83a6 | \N'0x41'/\N'1e2'/\N'0' are read with Number(), so hex and exponent forms become characters; groff reads digits only | js/man-char.mjs, js/man-parse.mjs, test/man-parse.mjs |
| p89 | man | a1 | done:690349a6 | \[char0] is accepted by groff (a NUL byte) but refused here | js/man-char.mjs, test/man-parse.mjs |
| p90 | man | a1 | done:786f593f | groff -Tutf8 -man renders \- as U+2212 MINUS SIGN while -mdoc prints ASCII; bred prints ASCII. p30's note was mdoc-only; needs evidence and a decision | js/man-char.mjs, test/man-parse.mjs |
| p91 | man | a1 | done:1219a56 | the \N[65] bracket form is unsupported (groff prints A); unquote only strips a matching first/last delimiter, so \N[65] refuses | js/man-char.mjs, js/man-parse.mjs, test/man-parse.mjs |
| p92 | man | a1 | done:e7b1a52 | an unpaired surrogate code point (\N'55296') is accepted as a JS string; groff emits invalid UTF-8; refuse surrogates as out of range | js/man-char.mjs, test/man-parse.mjs |
| p93 | man | a1 | done:50a83a6 | verdict: \N expression forms (65+1, 2*3, 1.5, leading space) stay refused by design; p88 measured groff's NUL-plus-tail output and the corpus has only plain decimals | js/man-parse.mjs, test/man-parse.mjs |
| p94 | man | a1 | done:091f8e5b | groff accepts \N[ 65] with a leading space; bred refuses it under the decimal-only rule | js/man-char.mjs, js/man-parse.mjs, test/man-parse.mjs |
| p95 | man | a1 | done:091f8e5b | groff's \[charN] is a glyph/table lookup, not a bare code point: char57344 warns and prints nothing, bred returns U+E000; char65/233/200 agree | js/man-char.mjs, test/man-parse.mjs |
| p96 | man | a1 | done:7183a0e | ttf2tfm(1) loses 10 words: a \c at the end of a text line whose next line is a .C macro call keeps the backtick glued to the macro text; groff joins them and we insert a space | js/man-parse.mjs, test/man-parse.mjs |
| p97 | man | a1 | done:d21a9d5 | four backslashes in a macro argument need two reduction rounds (copy mode then interpretation); we apply one, so c:\\fonts\\truetype keeps doubles: ttf2tfm's last two words | js/man-parse.mjs, test/man-parse.mjs |
| p98 | man | a1 | done:7846c1d0 | a \c before a macro whose body prints nothing (or before .ft/.ll) is still lost; the broad fix also glues across .PP/.RS/.sp, which needs a multi-macro sweep before changing | js/man-parse.mjs, test/man-parse.mjs |
| p99 | man | a1 | done:7032014 | built-in man requests (B, BR, SH, SS, SY, IP, OP) get one round here and two in groff, which implements them as tmac macros; .B a\\\\b is a\\b in groff and a\\b here | js/man-parse.mjs, test/man-parse.mjs |
| p100 | man | a1 | done:5b95c88e | copyMode() chains replacements and over-reduces \. and \  (groff copy mode leaves \. and an encoded space) | js/man-parse.mjs, test/man-parse.mjs |
| p101 | man | a1 | done:30263abb | a single-backslash body (\$1) is expanded at definition time in groff, not call time | js/man-parse.mjs, test/man-parse.mjs |
| p102 | man | a1 | done:d62483ed | an unknown escape (`\Q`) is printed by groff as its letter and refused here | js/man-parse.mjs, test/man-parse.mjs |
| p103 | man | a1 | done:66f38b3 | ttf2pk(1) loses 2 words: `.<resolution>pk' split on our side and `<namestem>@<sfd-filename>@') — quote/spacing placement, not a line join | js/man-parse.mjs, test/man-parse.mjs |
| p104 | man | a1 | done:f6aceef | hg(1) loses 2 words: man breaks at the \: between incoming and ), and man-diff's join whitelist does not accept ); our text is right, so the fix is the join | bin/man-diff, test/man-diff.mjs |
| p105 | man | a2 | done:de1718c | ssh-agent(1) loses 2 words: the synopsis -s] bracket | js/man-parse.mjs, test/man-parse.mjs |
| p106 | man | a3 | done:a3607bd | rpcgen(1)'s 0a is a footer page-string, not content: man-diff's isFooter must drop a right-aligned multi-page token (/^\s{10,}[0-9]+[a-z]$/) | bin/man-diff, test/man-diff.mjs |
| p107 | man | a1 | done:9612e96 | ssh-copy-id(1) loses 1 word: [user@]hostname in the synopsis | js/man-parse.mjs, test/man-parse.mjs |
| p108 | man | a1 | done:c1f2f38a | tex2aspc(1) loses 1 word: TransformNotes | js/man-parse.mjs, test/man-parse.mjs |
| p109 | man | a3 | done:9c9e1b12 | thumbpdf(1) mis-encoded byte folds to ©: section 1 reaches 0 lost words | bin/man-diff, test/man-diff.mjs |
| p110 | man | a1 | done:fc63c08c | tload(1) loses 1 word: and (a line join) | js/man-parse.mjs, test/man-parse.mjs |
| p111 | man | a1 | done:7032014a | xargs(1) loses 1 word: --show-limits (a hyphen join) | js/man-parse.mjs, test/man-parse.mjs |
| p112 | man | a1 | done:3d13d152 | editline(7) loses 5 words: a lone - in the text | js/man-parse.mjs, js/man-render.mjs, test/man-parse.mjs, test/man-render.mjs |
| p113 | man | a3 | done:6b36716 | gittutorial-2(7) loses 2 words: ways— and by (an em-dash join in man-diff) | bin/man-diff, test/man-diff.mjs |
| p114 | man | a3 | done:3bf287c | dmsetup(8) loses 5 words: long [a\|b] alternatives wrapped by man(1); decide a diff join or parser rule | bin/man-diff, test/man-diff.mjs |
| p116 | man | a1 | done:673c8b77 | .UE/.ME/.URL/.MTO trailing arguments lose a copy round: .UE a\\\\- prints a\- in groff, a\\- here | js/man-parse.mjs, test/man-parse.mjs |
| p117 | man | a1 | done:59b35d4b | a b box one character wide is that character: `\b'Q'` prints `Q`, a two-character box does not; no corpus occurrence, latent | js/man-parse.mjs, test/man-parse.mjs |
| p118 | man | a1 | done:30263abb | a \c inside an interpolated macro argument must cut the rest of the outer body line; groff does, we keep emitting (pre `a tailnext) | js/man-parse.mjs, test/man-parse.mjs |
| g1 | code | a1 | done:f6ff0e7 | second area: a recorder of real v2 event streams and a conformance measure over translate() (translated / dropped / malformed), plus one committed fixture | bin/oc-record.mjs, bin/oc-conformance.mjs, test/code-conformance.mjs, test/fixtures/oc-events/*, ext/code/event.mjs |
| c1 | code | a1 | done:c72362c | session.text.ended is dropped by translate; the deltas carry the text, but the finished part is unused — decide whether it must produce a legacy event (triage) | ext/code/event.mjs, test/code-events.mjs, test/code-conformance.mjs, test/fixtures/oc-events/* |
| c2 | code | a2 | done:41b79000 | session.step.streamed is dropped (seen live); decide whether it must translate | ext/code/event.mjs, test/code-events.mjs |
| c3 | code | a3 | done:8618283a | session.retry.scheduled is dropped; a retry is visible to the user, so decide what legacy event it should be | ext/code/event.mjs, test/code-events.mjs, test/code-conformance.mjs |
| c4 | code | a2 | done:30c4f380 | provider.updated / model.updated are dropped (session-less); decide whether the UI needs them | ext/code/event.mjs, test/code-events.mjs |
| c5 | code | a1 | done:f26a1d0 | session.reasoning.ended has the same authoritative text as text.ended and is still dropped; translate it the same way | ext/code/event.mjs, test/code-events.mjs, test/code-conformance.mjs, test/fixtures/oc-events/* |
| c6 | code | a2 | done:596bc1a7 | a finished part is not re-rendered when it is plain .code-msg-text or seen only after its step ended (code.mjs/ui.mjs) | ext/code/code.mjs, ext/code/ui.mjs, test/code-prompt-e2e.mjs |
| p119 | man | a1 | done:30263abb | a bar is a roman word inside a macro argument list; the words after it keep the macro font and role | js/man-parse.mjs, test/man-parse.mjs |
| c7 | code | a2 | done:fd65122 | the reasoning handler reads only event.properties.delta, so c5's translated part.text does not repair a truncated thinking block; reconcile it like text parts | ext/code/code.mjs, ext/code/ui.mjs, test/code-prompt-e2e.mjs |
| p120 | man | a1 | done:07e195dd | a valueless .nr X sets it to 0 here; groff leaves it undefined and reading \nX creates it (two register divergences, no corpus effect) | js/man-parse.mjs, test/man-parse.mjs |
| p121 | man | a1 | done:e7e0d671 | .if r X with a space is refused; groff accepts both spellings (zero occurrences, but an-old.tmac uses it) | js/man-parse.mjs, test/man-parse.mjs |
| c8 | code | a2 | done:e3e11414 | Ui.appendThinking decides create-vs-append from one view's out box and applies it to every box, so a delta can duplicate a thinking block in another tab (pre-existing) | ext/code/ui.mjs, test/code-prompt-e2e.mjs |
| p123 | man | a3 | done:4dd8ef83 | a .Bl -dash list still renders as an HTML ul disc; groff draws "-" per item (the text model now agrees, the renderer does not) | js/man-render.mjs, css/manpage.css, test/man-render.mjs |
| c9 | code | a2 | done:067cfca9 | handlePartDelta asks one view whether a delta is thinking text and returns before the per-box draw, so a view that lacks the block never gets it; appendThinking already draws per box and the reference client renders every part in every view | ext/code/code.mjs, test/code-prompt-e2e.mjs |
| p124 | man | a1 | done:00163c8a | copy mode still reduces \. to "."; a body line starting with \. becomes an unknown request and refuses the page where groff prints nothing | js/man-parse.mjs, test/man-parse.mjs |
| c10 | code | a2 | done:ab988598 | the four session.compaction events are dropped; the reference client draws a compaction item with a running status and streams its summary, bred shows nothing | ext/code/event.mjs, ext/code/code.mjs, test/code-events.mjs |
| c11 | code | a2 | done:57c1d58f | session.synthetic is dropped; the reference client inserts a synthetic transcript item with text and description | ext/code/event.mjs, ext/code/code.mjs, test/code-events.mjs |
| c12 | code | a2 | done:a79ec0a9 | session.tool.input.delta is dropped: translate() emits no legacy delta while a tool's input streams, so the preview appears only when .ended has parsed the whole JSON | ext/code/event.mjs, ext/code/code.mjs, test/code-events.mjs, test/code-conformance.mjs, test/fixtures/oc-events/tool-input.jsonl |
| p125 | man | a1 | done:eac2c89c | dmsetup(8) splits load\|reload into two words around a .BR line ending in \c | js/man-parse.mjs, test/man-parse.mjs, test/man-diff.mjs |
| l1 | tooling | a3 | done:9e2a821f | the loop has no clock it can enforce: put start/deadline/stopNew in the tracked queue, print the budget in status, and refuse a round after stopNew | bin/loop-clock.mjs, bin/loop.mjs, test/loop-clock.mjs, test/loop.mjs, doc/Loop.md, doc/Loop-prompt.md |
| b1 | man | a1 | done:07e195dd | batch: the man tail's register claims (p45, p120) | js/man-parse.mjs, test/man-parse.mjs |
| b2 | man | a1 | done:091f8e5b | batch: the character forms (p94, p95) | js/man-char.mjs, js/man-parse.mjs, test/man-parse.mjs |
| b3 | man | a1 | done:7846c1d0 | batch: a join through an empty macro, and Sm off before a text line (p98, p33) | js/man-parse.mjs, test/man-parse.mjs |
| p126 | man | a1 | done:f6b63ada | a no-output request that defines or removes still swallows a pending \c join (p54 covered only .ft) | js/man-parse.mjs, test/man-parse.mjs |
| p127 | man | a1 | done:8f3eabee | verdict: mdoc body text after .Sh is already roman (mdocHeading does restore c.font); not reproducible at 8f3eabee |  |
| l2 | tooling | a3 | done:ad68333e | check accepts any ancestor hash as a done hash, so a done item can point at an unrelated commit | bin/loop.mjs, bin/loop-queue.mjs, test/loop.mjs |
| p131 | man | a1 | done:dad8d3bf | a comment line at table-row level inside .TS/.TE is turned into a data row; tbl ignores it (ps(1) 9 of its surplus tokens, terminfo(5) 5) | js/man-parse.mjs, test/man-parse.mjs |
| p132 | man | a3 | done:c0ac82ce | doc/Man.md's Current state table and round history stop at round 50: it claims 16 pages/147 words on section 1 where every section now measures 0 | doc/Man.md |
| p133 | man | a1 | done:3fc48a88 | \h( and \l( read a 2-char name where groff takes the paren as a single ignored argument: b7 fixed \v(, these two still drop their tail | js/man-parse.mjs, test/man-parse.mjs |
| p134 | man | a2 | done:888271d2 | a vertical table span puts its text on the right row in the text model but js/man-render.mjs draws the cell above as a separate empty <td>, so the rendered borders differ from groff | js/man-render.mjs, css/manpage.css, test/man-render.mjs |
| p139 | core | a3 | done:9dbfaa9d | Mode.remove deletes with the raw key while the map is keyed lowercased, so a mixed-case mode survives its own removal | js/mode.mjs, test/mode-remove.mjs |
| p140 | core | a3 | done:061e225c | Em.seq never looks at buf.minors, so a command bound only in a minor mode is reported unbound and the context menu shows no key | js/Em.mjs, test/em-seq-minor.mjs |
| p141 | core | a3 | done:448a374b | Em.seq's answer for a space binding is '' and for 'C- ' is 'C-': it joins keys with a trailing space and then trims | js/Em.mjs, test/em-seq-space.mjs, test/ed.mjs |
| p142 | core | a3 | done:e4834309 | Cmd.get picks the first minor mode but Cmd.getAll and the Em stack put the last added minor first, so the key shown and the command run disagree | js/cmd.mjs, test/cmd-minors.mjs |
| p143 | core | a3 | done:f3bdd882 | a map's otherwise is skipped for any ctrl or alt key, contradicting doc/Em.md's lookup step 4 | js/em.mjs, test/em-otherwise.mjs |
| p144 | core | a3 | done:4c4740c5 | Pane.holdingView returns the frame's current pane instead of the pane that shows the view | js/Pane.mjs, test/pane-holding.mjs |
| b9 | man | a1 | done:d62483ed | batch: the man tail's escapes, spans, cells and copy-mode tabs (b7: p79 p83 p34, b6: p102 p76 p77, p145) | js/man-parse.mjs, js/man-char.mjs, test/man-parse.mjs |
| c16 | code | a2 | done:835b9b00 | a delta takes its part id from the event, not from state (c14) | ext/code/event.mjs, test/code-events.mjs, test/code-prompt-e2e.mjs |
| p135 | man | a2 | done:d16e84bc | js/man-roff.mjs still classifies the 27 escapes groff ignores as unknown and fails the static scan, so the inventory disagrees with the interpreter after b6 | js/man-roff.mjs, test/man-roff.mjs |
| p136 | man | a1 | done:43ca9ab1 | a literal tab in filled text is not modelled: groff advances to the next tab stop per line, b6 pinned only the .nf form and the zero-width \t | js/man-parse.mjs, test/man-parse.mjs |
| p145 | man | a1 | done:949bf23c | `\t` is zero width in a text line but a tab stop in copy mode (a macro argument or a .de body): b6 made both zero width and troff(1)/unzip(1) lost 78 words | js/man-parse.mjs, test/man-parse.mjs |
| p146 | core | a3 | done:fd9e38e5 | Mode.add accepts '' and stores it, but Mode.get/remove treat any falsy key as not-found, so the empty mode can be added and never removed | js/mode.mjs, test/mode.mjs |
| p147 | man | a2 | done:52d80e6d | b9 fixed copy-mode \t but for the wrong reason in one place: audit every escape whose copy-mode and text meanings differ, since b6/b9 proved the pair is not uniform | js/man-parse.mjs, test/man-parse.mjs |
| l3 | tooling | a3 | done:4c58d7d7 | Claims.live returns on a future expires before it looks at the pid, so a dead lane's lease survives reap and blocks its item until someone releases it by hand | bin/loop-claims.mjs, test/loop.mjs |
| p148 | man | a1 | done:ba49271e | \L( reads a 2-char name like \l( did; the same paren class as p133, found while grooming it | js/man-parse.mjs, test/man-parse.mjs |
| p149 | man | a1 | done:839b83ef | \o(2b is accepted and silently wrong: groff overstrikes `2` and `b`, bred prints `a( y` with ok 1 and no failure | js/man-parse.mjs, test/man-parse.mjs |
| p150 | man | a1 | done:e829f2839ba6dbb5f13f717a1bd409069ec9063d | \Z(2b prints its text in groff and is refused here; \b(2b and \D(2b print or stop the line and are refused too | js/man-parse.mjs, test/man-parse.mjs |
| p151 | man | a3 | done:a48e7e99 | a `\^`-only table row is a continuation of the row above but the model marks both its cells `cont` with the bar folded on, so a renderer that honours cont would draw a spare empty row | js/man-parse.mjs, js/man-render.mjs, test/man-parse.mjs, test/man-render.mjs |
| p152 | man | a3 | done:2437e5fb | tableFit builds a cell even when a row has fewer data cells than ncols, so rows can be short and tableCellAt can return undefined; a renderer that assumes a full grid throws | js/man-parse.mjs, js/man-render.mjs, test/man-parse.mjs, test/man-render.mjs |
| p153 | core | a3 | done:0c094d7d | test/em.mjs assumes a pristine Em.root, so it fails after em-seq-*.mjs in one mocha process (base: 11 failing, each file alone green) | test/em.mjs, test/em-order.mjs |
| p154 | core | a3 | done:1b09505c | Cmd.getMo's parentsForEm walk is commented out, so runMo never inherits a parent mode's commands | js/cmd.mjs, test/cmd-minors.mjs |
| p155 | core | a3 | done:dd15dc06 | whose `otherwise` applies after descending into a Control/Alt submap: the code uses the outer map's, doc/Em.md does not say, and js/ed.mjs gives emCtl/emAlt their own otherwise that is never read | js/em.mjs, js/ed.mjs, doc/Em.md, test/em-otherwise.mjs |
| ch1 | core | a1 | done:c0b3b250 | the buffer list's column classes have no rule | css/buffers.css, test/buf-css.mjs |
| ch2 | core | a1 | done:22aefde9 | options-name and options-type are grid children with no rule | css/options.css, css/bred.css, js/about.mjs, js/opt-ui.mjs |
| ch3 | core | a1 | done:187f0ddb | about.mjs writes five classes that nothing styles | js/about.mjs |
| ch4 | core | a1 | done:2fe003cf | float-f-path is written in three files and has no rule | js/bred.mjs, js/dir-common.mjs, js/dir-ops.mjs |
| ch5 | core | a1 | done:4a0db54a | browse-reload, dir-size-mil, dir-counts and bred-exts-buttons have no rule | js/browse.mjs, js/dir.mjs, js/ext.mjs |
| ch6 | core | a1 | done:32d5c6df | the code-sessions family has four classes with no rule | js/dir.mjs |
| mh1 | man | a1 | done:8c4f0c90 | man and welcome write five classes with no rule | js/man-render.mjs, js/man.mjs, js/welcome.mjs |
| ch7 | core | a1 | done:c5719efb | win-maximize, bred-timing-w, test_buffer-picker and assist-patch-files-file have no rule | js/win.mjs, js/bred.mjs, js/wode-lang.mjs |
| ch8 | core | a1 | done:4a10b215 | the step extension's six classes have no rule | ext/step/step.mjs, ext/step/stepper.mjs |
| ch9 | core | a1 | done:18f9e8d3 | the assist extension's four branch classes have no rule | ext/assist/assist.mjs |
| ch10 | core | a1 | done:411a8235 | the query extension's four classes have no rule | ext/query/query.mjs |
| ch11 | code | a1 | done:54fcd1a8 | code-option-label, assist-subagent-name and ascii-col-specifier have no rule | ext/code/code.mjs, ext/code/ui.mjs, ext/ascii/ascii.mjs |
| ch12 | code | a1 | done:372ef402 | code-sessions-del is the only unstyled column in a session row | ext/code/sessions.mjs, ext/code/code.css |
| ch13 | core | a1 | done:1bd12b53 | importing js/mode.mjs alone throws a TDZ ReferenceError: wode-mode calls Mode.setOnSeize at module top level while the mode.mjs cycle is still evaluating its let | js/mode.mjs, js/wode-mode.mjs, test/pane-dir-ops.mjs |
| lh1 | loop | a1 | done:daf3c315 | a second park of one lane cannot rename its branch: the -r<n>-aborted name is taken | bin/loop-merge.mjs, test/loop.mjs |
| th1 | tooling | a2 | done:7af83af1 | pick --claim --n 1 truncates candidates before checking lanes, so a claimed lane hides a free one and the worker exits 2 with work queued | bin/loop.mjs, test/loop.mjs |
| lh2 | loop | a1 | done:f2bb1f56 | the red gate cannot accept a test-only fix: it copies the lane's test file onto base, so base is green too | bin/loop-merge.mjs, test/loop.mjs |
| mh2 | man | a1 | done:cee06aed | a fractional .sp rounds at 0.5, but groff cuts at 0.525: .sp .52 draws a line where groff draws none | js/man-parse.mjs, test/man-parse.mjs |
| mh3 | man | a2 | done:5a716507 | an unknown .sp scale is lines, not one line: .sp 9q is nine gaps, the code draws one | js/man-parse.mjs, test/man-parse.mjs |
| mh4 | man | a1 | done | a fractional .sp rounds at 0.5 but groff cuts at 0.525: .sp .52 draws a line where groff draws none | js/man-parse.mjs, test/man-parse.mjs |
| th2 | tooling | a2 | done:927f3bfe | pick lets a row on an already-claimed lane reserve its files, hiding ready work on free lanes (the rig starves with work queued) | bin/loop-queue.mjs, bin/loop.mjs, test/loop.mjs, test/loop-state.mjs |
| th3 | tooling | a1 | done:4d48275c | pick hands out an item already recorded in doc/loop/merges.jsonl, so a landed-but-unsettled row shadows its whole file set | bin/loop-queue.mjs, bin/loop.mjs, test/loop-state.mjs |
| ch14 | code | a2 | done:5ff4254b | nothing declares Opt 'query.key' although two files read it, so it is undefined and getOpenrouterKey() returns undefined | ext/query/query.mjs, test/opt-read.mjs |
| ch15 | code | a2 | done:2f542099 | makeRelative treats a sibling dir as under the buffer dir: a path under /home/matt/src/bred2 or bred-backup becomes '2/...' or '-backup/...' in the transcript | ext/code/util.mjs, test/code-util.mjs |
| ch16 | code | a1 | done:6945a2b2 | updateDeepinfraCredits declares `key` and never assigns it, so `if (key)` cannot fire and DeepInfra credits never appear: `providers.data?.some(...)` computes a boolean and discards it | ext/code/code.mjs, test/code-events.mjs |
| ch17 | core | a2 | done:b2372f8a | updateMarks drifts every mark by one per edit: it subtracts 'end - start - 1' instead of the removed length, so an insert moves marks by length+1 and a mark inside a deleted range survives at a wrong offset | js/wode-view.mjs, test/wode-view-e2e.mjs |
| mh5 | man | a3 | done:b9ced031 | a .if/.el branch spelled with a leading \. prints as text instead of running the request; .if 1 . refuses the page | js/man-parse.mjs, test/man-parse.mjs |
| mh6 | man | a1 | done:d85b9d10 | a string or argument in column one forms the control line; bred prints it as prose | js/man-parse.mjs, test/man-parse.mjs |
| th4 | tooling | a2 | done:00387376 | file always files a row on lane a1, so every human/hunt filing reserves a1 and a2/a3 idle with work queued on them | bin/loop.mjs, test/loop.mjs |
| ch18 | core | a2 | done:da7e9edc | a closed view never closes its nested views: view.mjs declares nestedViews and reads it in close()/reopen(), but nothing assigns the local, so parentView.nestedViews is a property nobody reads | js/view.mjs, test/pane-views.mjs |
| ch19 | code | a2 | done:fcf96b2d | padTableText rebuilds the delimiter row as bare dashes, so every aligned markdown table in the transcript loses its alignment | ext/code/tables.mjs, test/code-md.mjs |
| th5 | tooling | a2 | done:3e1f2a8c | Queue.pick notes a row with no files as skipped and then picks it anyway; a row with no files field at all crashes the picker | bin/loop-queue.mjs, test/loop-state.mjs |
| th6 | tooling | a2 | done:f5e18ca2 | check crashes on a row whose files is missing or not an array, instead of reporting it | bin/loop-queue.mjs, test/loop-state.mjs |
| ch20 | core | a2 | done:2f9880e2 | the message log renders an object's value types instead of its values: simple() is called with no argument | js/mess.mjs, test/mess.mjs |
| th7 | tooling | a2 | done:9baa9246 | nothing settles the queue under the subagent supervisor, so main's queue falls behind merges.jsonl and check reports every landed row as drift | bin/loop.mjs, test/loop.mjs |
| ch21 | core | a2 | done:83e245cf | samples.enabled is declared and nothing ever reads it, so the 'enable samples' command toggles a switch with no effect | ext/samples/samples.mjs, test/opt-read.mjs |
| ch22 | core | a2 | done:fcfb69bf | Cut.nth(n) ignores its index and returns the head of the ring, and test/cut.mjs pins that as the contract | js/cut.mjs, test/cut.mjs |
| ch23 | core | a2 | done:110e739b | vregion's psns loop never terminates when the selection ends at the document end: lineNext returns 0 without moving, so 'indent rigidly' and 'count region' hang forever | js/wode.mjs, test/wode.mjs |
| ch24 | core | a2 | done:c4c2b7b2 | scroll render hoists a row's children out of the element that carries data-index/data-id, so no rendered row has an index: drawn is always false away from the top and toIndex returns null | js/scroll.mjs, test/scroll.mjs |
| ch25 | core | a3 | done:8f523599 | the ed mode's save command drops the callback the caller passes, so answering yes to "Save buffer before closing?" saves the file but leaves the buffer open | js/ed.mjs, test/ed.mjs |
| ch26 | core | a2 | done:ac4e1224 | chmod accepts '+x' and silently changes nothing, and 'u=rw,go=r' throws: the parser has no bare 'who' and no '=' operator, so two of chmod's three operators are unreachable from the UI | js/main-chmod.mjs, test/main-chmod.mjs |
| lh3 | loop | a1 | done:a7deedaa | pick --claim hands out a lane whose branch is ahead of main, so the next item's merge parks on the orphan commit's files | bin/loop.mjs, test/loop.mjs |
| lh4 | loop | a1 | done:10098735 | an expired lease is never reaped, so its item can never be claimed again: laneFree calls the lane free and Claims.claim then refuses on the dead file | bin/loop.mjs, test/loop.mjs |
| th8 | tooling | a2 | done:96d3b915 | status --json is truncated at 64KiB when piped, so the machine-readable status is unparseable | bin/loop.mjs, test/loop.mjs |
| th9 | tooling | a2 | done:63803161 | the File menu's Save As... is permanently disabled: its data-run is derived from the display name, so it is 'save as...', which no command registers | bin/check-dispatch.mjs, test/check-dispatch.mjs, js/menu.mjs |
| th10 | tooling | a2 | done:dfd9d324 | a triage row can never be landed by a worker: merge parks it for 'no proof command', and the only promotion path (apply) is forbidden to workers, so --triage hands out items that cannot merge | bin/loop.mjs, bin/loop-merge.mjs, test/loop.mjs |
| th11 | tooling | a2 | done:d3a01a2f | test/loop-stamp.mjs's hook() inherits GIT_INDEX_FILE, so a commit made with a pathspec fails its own pre-commit hook with 254 | test/loop-stamp.mjs |
| ch27 | core | a1 | done:22aefde9 | the options list's third column is a bare auto and the name/value/type cells have no rule, so the value column is squeezed and a long name wraps the row | css/options.css, css/bred.css, test/options-css.mjs |
| ch28 | core | a3 | done:d1c084fd | Cmd.remove cannot remove a mode's command: it deletes from the global registry and a keyed-by-object bucket, never from the mode's own cmds | js/cmd.mjs, test/cmd.mjs |
| lh5 | loop | a1 | done:a9b23f7c | merge's already-integrated path records the lane tip as the done hash without checking it touches the row's files, so a row closes with a hash check rejects | bin/loop.mjs, test/loop.mjs |
| ch29 | core | a2 | done:0e413ad3 | formatTime's 12-hour AM/PM marker comes from the host clock, not the tz it formatted, so the suite is red on a host where UTC+9h crosses noon | js/common-util.mjs, test/common-util.mjs |
| ch30 | core | a2 | done:a7d45526 | a missing comma in ext/assist/assist.css turns two retracted rules into one descendant rule: .assist-main-body.retracted and .assist-mode.retracted never hide anything | ext/assist/assist.css, test/assist-css.mjs |
| ch31 | core | a2 | done:489722b8 | initNewWindow never calls Timing.init(), so a new window dies on its first Timing.start with 'Cannot read properties of undefined (reading push)' | js/bred.mjs, test/bred-new-window.mjs |
| ch32 | core | a2 | done:165a266f | the test buffer's design sections write a 'light' class no rule defines and nothing reads | js/bred.mjs |
| ch33 | core | a2 | done:8233eb50 | Tab.current's fallback marks the tab's content element as current, but it and tab.show() read elBar, so the fallback never makes a tab current | js/tab.mjs, test/tab.mjs |
| ch34 | core | a2 | done:1a8963ac | a 'Prompt' mode no buffer can enter is still registered, and its run command reads a variable init() never assigns | js/prompt.mjs, test/prompt-mode.mjs |
| ch35 | code | a2 | done:372ef402 | code-sessions-del is the only unstyled column in a session row (ch12's own file set omitted the test it must add) | ext/code/code.css, test/code-css.mjs |
| ch36 | code | a2 | done:1b99daf9 | padTableText turns a cell's escaped pipe into a column break, so a table row gains a cell and the transcript draws one table as two | ext/code/tables.mjs, test/code-md.mjs |
| ch37 | core | a2 | done:3121909d | vc annotate prints the day after the commit: the date column formats with getDate() + 1, so a Jan 31 commit reads 2026-01-32 | js/vc.mjs, js/vc-common.mjs, test/vc-common.mjs |
| ch38 | core | a3 | done:b2e79132 | Cmd.get walks parentsForEm forward while Em and Cmd.getAll walk it in reverse, so a child mode with two parents runs the wrong parent's command | js/cmd.mjs, test/cmd-parents.mjs |
| th12 | tooling | a1 | done:6aa8dff2 | css-hunt reads hooks from js/ and ext/ only, so a class whose only reader is a test is reported dead: its last 3 rows are false | bin/css-hunt.mjs, test/loop.mjs |
| ch39 | core | a2 | done:772c0d74 | Em.seq walks parentsForEm in the opposite order from Em.mainGetActive, so a query-replace child reports a key that runs the wrong parent's command | js/Em.mjs, test/em-seq-parents.mjs |
| ch40 | core | a2 | done:fc52bce9 | test/opt-read.mjs misses the optional-chaining spelling of a buf opt read, so its 'every read is declared' half passes whatever the code does and hides a live undeclared read (query.model.search) | test/opt-read.mjs, ext/query/query.mjs |
| ch41 | core | a2 | done:8143ef90 | Opt.load throws on a nested null option value: load1 treats null as an object and Object.entries(null) kills the callback, so the window never starts | js/opt.mjs, test/opt.mjs |
| ch42 | core | a3 | done:c88c1774 | runMo's two diagnostics are swapped: a mode command with no cb reports 'missing', and a missing name reports "missing cb" | js/cmd.mjs, test/cmd.mjs |
| ch43 | core | a2 | done:f8d30e5c | Css.remove/toggle/has treat a multi-class name as one class, so a space-separated remove throws InvalidCharacterError and takes nothing off | js/css.mjs, test/dom-css.mjs |
| th13 | tooling | a1 | done:519919e6 | two js/*.mjs modules are never loaded: js/step.mjs is a stale copy of ext/step left by a rename, and js/worker.mjs imports a path that no longer resolves | bin/check-orphans.mjs, test/check-orphans.mjs, js/step.mjs, js/worker.mjs, Files.md |
| ch44 | code | a2 | done:f70b0920 | session.instructions.updated is dropped; the reference client inserts a system transcript item saying the instructions changed, bred shows nothing | ext/code/event.mjs, ext/code/code.mjs, test/code-events.mjs |
| ch45 | core | a3 | done:e4412760 | the init.js wrapper's first parameter C is always undefined: js/common-init-args.mjs lists it, but js/bred.mjs never puts it on window.bred | js/common-init-args.mjs, test/common-init-args.mjs |
| ch46 | core | a3 | done:ad872e03 | Em.look never descends into a bound plain key when Ctrl/Alt is held: a binding on 'a' in the same map shadows nothing, but 'C-a' with only 'a' bound and no Control submap is a miss, and a Control submap that misses swallows a plain binding that Em.seq reports | js/Em.mjs, test/em.mjs |
| ch47 | core | a2 | done:28a3637a | doc/Globals.md documents Em.root, which nothing exports, and names files that do not export Pane.current or Area.current | doc/Globals.md, test/globals-doc.mjs |
| ch48 | core | a3 | done:1b09505c | Cmd.getMo's parentsForEm walk is commented out, so runMo never inherits a parent mode's commands | js/cmd.mjs, test/cmd-minors.mjs |
| ch49 | core | a3 | done:64ed35c6 | shell-busy has no stylesheet rule and .shell-exit-w reads an undefined --clr-busy, so a busy command bar renders exactly like an idle one; --clr-transparent is read at four sites and defined only inside a commented-out block | css/bred.css, css/exec.css, css/switch.css, test/check-css-vars.mjs |
| th14 | tooling | a2 | done:286f7cff | a lane whose stranded commit names a done row is out for the rest of the run: pick says 'unmerged commit for ch47; only that row may take it', but ch47 is done and no command clears the lane | bin/loop.mjs, test/loop.mjs |
| ch50 | core | a3 | done:e0760f32 | a wext opt read by make() but absent from reconfOpts changes nothing: blankLines.includeActiveLine is declared and shown in the Options page, but toggling it never reconfigures a view | ext/blank-lines/blank-lines.mjs, test/check-reconf-opts.mjs |
| th15 | tooling | a2 | done:ad692a40 | RunState.all() reports out/loop/carry.json as a worker: status prints a bogus 'undefined gone NaNs' line and status --json counts one extra worker | bin/loop-run-state.mjs, test/loop.mjs |
| th16 | tooling | a2 | done:47b3af90 | the supervisor's park streak is never cleared: parks interleaved with successes stop a healthy run as 'N parks in a row' | bin/loop-run.mjs, test/loop.mjs |
| ch51 | core | a1 | done:7e9328df | Mess.d(null) and Mess.log(null) throw instead of logging: makeText's object branch calls Object.keys(null) | js/mess.mjs, test/mess.mjs |
| ch52 | core | a1 | done:c6923eac | Tron.cmd called without a callback rejects into nothing: its reject path does cb(err) unguarded, unlike cmd1 and the receive path | js/tron.mjs, test/tron.mjs |
| ch54 | core | a1 | done:d7455120 | a namespace reference names a method no module exports: Mess.throw is undefined at both of its call sites, Ed.save and Ed.use are gone, CMLint.hideTooltip is not exported by the vendored lib, so Cancelling an Agent/Model choose throws TypeError and C-x C-s on a hex buffer throws too | bin/check-namespaces.mjs, test/check-namespaces.mjs, package.json, js/ed.mjs, ext/hex/hex.mjs, ext/query/query.mjs, ext/code/code.mjs, ext/core/lint.mjs |
| ch55 | core | a2 | done:e0243cc4 | the core measure's population names js/save.mjs, a module that has never existed, so every core record's coverage.missing is permanently non-empty | bin/core-measure.mjs, test/core-measure.mjs |
| th17 | tooling | a3 | done:e67fde41 | Mess.yell takes one argument, so the two startup calls that pass a reason drop it: on a failed init load or paths fetch the message is 'Error loading init: ' and nothing else | js/bred.mjs, bin/check-mess-args.mjs, test/check-mess-args.mjs, package.json |
| th18 | tooling | a3 | done:baff6e2d | js/bred.mjs reads data.exist before checking err, so a failed init.load throws out of a timeout instead of reporting the failure (adjacent to th17, same block) | js/bred.mjs, bin/check-tron-callbacks.mjs, test/check-tron-callbacks.mjs, package.json |
| ch57 | core | a1 | done:ede6f974 | file.modify's remove branch clamps its end to length - 1, so deleting the last character of a file removes nothing (the query extension's removeText tool) | js/main-file.mjs, test/main-file.mjs, ext/query/query.mjs |
| th19 | tooling | a2 | done:aeccd5d9 | check-dispatch covers data-run, menus and Cmd.run but not Em.on(key, 'command'), so a renamed command leaves a dead key that nothing reports | bin/check-dispatch.mjs, test/check-dispatch.mjs |
| ch58 | code | a3 | done:fc3ae9b3 | a Tron call names a channel the matching main handler never dispatches: Tron.acmd('dir.make') resolves with {err} so code question's .then opens a buffer in a directory it never made, and Tron.cmd('browse.pass') drops the keyUp | js/main.mjs, ext/code/code.mjs, js/browse.mjs, bin/check-tron-channels.mjs, test/check-tron-channels.mjs, package.json |
| th20 | tooling | a1 | done:b7af87a0 | test/check-css-vars.mjs only reads css/, so a var an extension stylesheet reads and nothing defines is never reported | test/check-css-vars.mjs |
| th21 | tooling | a3 | done:a4c9e353 | check-dispatch does not scan data-after/data-afteraux, which Em.handle runs as commands, so a dead after-click command is silent | bin/check-dispatch.mjs, test/check-dispatch.mjs |
| ch60 | core | a1 | done:6461c882 | js/dir-ops.mjs's file.ln callback dereferences its payload before it looks at err, so a failed symlink throws a TypeError instead of reporting the failure | js/dir-ops.mjs, test/pane-dir-ops.mjs |
| ch61 | core | a3 | done:38c5371e | js/icon.mjs's whole `if (have)` block is unreachable, so Icon.setHave changes no path and the startup 'Checking for icons...' probe can only ever say 'found' | js/icon.mjs, test/icon.mjs, js/bred.mjs |
| ch62 | core | a1 | done:96225fc6 | js/main-files.mjs's onLines throws out of the files.lines reply when an LSP file has fewer lines than the caller's range: it maps every fromRange through one CMState text instead of guarding the line number | js/main-files.mjs, test/main-files.mjs |
| ch63 | core | a3 | done:2c041a02 | js/shell.mjs's Shell.run reports a failed run from an undefined err: the handler tests err first and returns, so the later 'if (data.err)' branch can never run, and both would message err.message from the wrong variable | js/shell.mjs, test/pane-shell.mjs |
| ch64 | core | a2 | done:42de4b0d | query's modifyFile schema declares the replacement as `with` but file.modify reads `text`, so a schema-conforming replace silently deletes the range | ext/query/query.mjs, test/query-subtool.mjs |
| th22 | tooling | a1 | done:66b21c9f | two dispatcher channels are named by nothing: `net.fingerprint` and `profile.save` are dead branches in js/main.mjs, so the check that every channel has a caller cannot exist yet | bin/check-tron-channels.mjs, test/check-tron-channels.mjs, js/main.mjs |
| ch65 | core | a3 | done:cab8991c297c145a251c49163919b3abb0c7f4a2 | doc/Dependencies.md's Init Order is a hand-copied list that has drifted from js/bred.mjs: it names Opt, which initPackages does not call (Opt.init runs earlier, in Bred.init), and omits View and Compare, which it does | doc/Dependencies.md, test/dependencies-doc.mjs |
| ch66 | core | a2 | done:489d89457bc126bcf71840b55b894ad4ee6ac092 | an extension's free() leaves its global commands live: disabling it unregisters the mode but not the command, so the command still runs against nothing | js/cmd.mjs, js/ext.mjs, test/ext-commands.mjs |
| ch67 | core | a1 | done:992c641ee0a612aeaa87baa5f35eb1aea79d407a | the loop tools cannot commit or provision in the agent container: git() has no maxBuffer (ENOBUFS on a commit whose hook prints the suite), and provision copies a lib/ symlink as a file (ENOENT or EISDIR) | bin/loop.mjs, bin/loop-merge.mjs, test/loop.mjs |
| th23 | tooling | a1 | done:9acb1b8af0ab90fb21ff4edefe00205234f9327e | bin/loop.mjs's git() keeps spawnSync's 1 MB maxBuffer, so a commit through note/file/apply dies with ENOBUFS when the pre-commit hook prints its mode list | bin/loop.mjs, test/loop.mjs |
| th24 | tooling | a1 | done:0877d851b0e40d54b8af7cedca7629d94fe632a3 | lane provisioning dies on a dangling symlink in lib/: copyMissing lstat's it as a non-directory, copies it, and ENOENT aborts lanes-up for the whole workspace | bin/loop-merge.mjs, test/loop.mjs |
| ch68 | code | a3 | done:ffac6cf077c766b91651fce25e21e29bf5e5c431 | the word on a lane's line in the transcript is a link that opens nothing | ext/code/code.mjs, test/code-prompt-e2e.mjs |
| ch69 | code | a2 | done:a70b3aeb | the word on a lane's line in the transcript is dressed by no rule: code-msg-tab-link is written on the Task:/Subsession: span and no stylesheet defines it, so the link the word is does not look like one | ext/code/code.css, test/code-css.mjs |
| th25 | tooling | a3 | done:3618915c | a worker in a fresh container can never pick: nothing provisions the lane worktrees, so pick --claim skips a1-a3 as 'no worktree at' and exits 2 while the queue holds ready work | bin/loop.mjs, test/loop.mjs |
| th26 | tooling | a3 | done:d058a4dc | carry names the lane's first open row, not the commit's Loop-item trailer, so a parked commit is announced as the wrong item | bin/loop.mjs, test/loop.mjs |
| ch71 | core | a2 | done:cc38ef7d | the editor theme asks fg() for two tokens no rule defines, so those parts of the syntax get no colour | js/theme-solarized.js, js/wode-theme.mjs, test/check-css-vars.mjs |
| ch72 | core | a2 | done:23a29c6f | welcome page's Recent dirs and links are the oldest visits, not the newest: profile.hist.get has no ORDER BY and Recent.get passes the rows straight through | js/recent.mjs, test/recent.mjs |
| ch73 | core | a2 | done:1f119fc8 | the editor theme asks fg() for two tokens no rule defines, so those parts of the syntax get no colour | js/theme-solarized.js, js/wode-theme.mjs, test/check-css-vars.mjs |
| ch74 | core | a3 | done:5126103c | three exported functions have no caller anywhere, one of them misspelled, and nothing notices a fourth | js/wode.mjs, js/vc.mjs |
| th27 | tooling | a1 | done:c7b4c785 | a row retracted in its own note is still offered by pick --triage and keeps its lane reserved to it | bin/loop.mjs, test/loop.mjs |
| ch75 | core | a3 | done:ddb34437 | the dir listing's sort-by-name does nothing: fill() calls co.sort() on file objects, so every comparison stringifies to '[object Object]' and the order never changes | js/dir.mjs, test/dir-sort.mjs |
| ch76 | core | a2 | done:cb455ba9 | the welcome page's Recent commands list shows the OLDEST commands, not the newest: it walks Cmd.hist.items with at(-i), which starts at the far end of a newest-first array | js/welcome.mjs, test/welcome.mjs |
| ch77 | core | a3 | done:9f16c413 | Hist.init() throws on a profile.prompt.load response with no prompts, so the window reports an unhandled rejection and loads no prompt history | js/hist.mjs, test/hist.mjs |
| ch78 | core | a3 | done:eec1aadb | closing a background tab makes its neighbour current | js/tab.mjs, test/tab-close.mjs |
| ch79 | core | a1 | done:28bc8802 | the 1-to-2 history migration stamps each url with its FIRST visit's time, not its latest, so a migrated Recent list sorts by the oldest visit | js/main-hist-migrate.mjs, test/main-hist-migrate.mjs |
| ch80 | core | a2 | done:ad37b22d | a failed profile.hist.get raises an unhandled rejection and never calls Recent's callback, so the welcome page's Recent dirs list silently stays empty | js/recent.mjs, test/recent.mjs |
| ch81 | code | a1 | done:ece6101f | a permission the server settles without bred's reply is never dropped, so the prompt stays blocked for good | ext/code/event.mjs, ext/code/code.mjs, test/code-events.mjs |
| ch82 | core | a3 | done:57bba410 | a failed profile.prompt.add is thrown at the window and never reported, so a command is silently missing from the saved history | js/hist.mjs, test/hist.mjs |
| ch83 | core | a2 | done:1d45530d | the Execute prompt's C-p at the first result highlights the needle line, so Enter runs nothing | js/exec.mjs, test/exec.mjs |
| ch84 | core | a1 | done:15339fc2 | a directory whose Recent save fails is reported, not dropped as an unhandled rejection: Recent.add sends profile.hist.add and keeps neither the promise nor its rejection | js/recent.mjs, test/recent.mjs |
| ch85 | code | a3 | done:e9d9a3b8 | an event for another directory is logged as skipped and then handled anyway | ext/code/event.mjs, test/code-events.mjs |
| th28 | tooling | a1 | done:ac185fd6 | a profile write whose rejection is dropped loses it silently: the query history's save, and its suggest read, are two live ones and no check sees the next | ext/query/query.mjs, bin/check-tron-promises.mjs, test/check-tron-promises.mjs, package.json |
| ch86 | core | a3 | done:717dc312 | closing a buffer never stops its file watch: main keeps one inotify watch per file ever opened, and keeps sending changes to a channel the renderer stopped listening to | js/wode-watch.mjs, js/main-file.mjs, js/main.mjs, test/watch.mjs |
| th29 | tooling | a3 | done:a591468e | check-namespaces is blind inside a template literal: the ${...} expression is blanked with the text, so a Ns.member there is never checked (js/shell.mjs:465 Ed.escapeForRe is one such reference) | bin/check-namespaces.mjs, test/check-namespaces.mjs |
| ch87 | core | a1 | done:bc242394 | closing a directory buffer never stops its watch: main keeps one inotify watch per directory ever listed and keeps sending changes to a channel the renderer stopped listening to | js/dir.mjs, js/main-dir.mjs, js/main.mjs, test/main-dir.mjs, test/dir-watch.mjs |
| ch88 | core | a1 | done:89d1a0db | an extension whose init() throws is registered as loaded, leaves an unhandled rejection, and never says why | js/ext.mjs, test/ext-load.mjs, test/fixtures/ext-bad/* |
| ch89 | core | a3 | done:d2ef895d | the watch tests fail the whole suite when the container's inotify budget is spent, so every lane's gate and every commit reads red for a reason outside the tree | test/watch.mjs, test/dir-watch.mjs, test/main-dir.mjs |
| th30 | tooling | a2 | done:7ddfcff8 | check-namespaces reports the wrong line after a multi-line block comment: stripComments drops the newlines inside /* */, so every reference below one is reported too high | bin/check-namespaces.mjs, test/check-namespaces.mjs |
| ch90 | core | a3 | done:410b2ddf | file.stat's symlink error replies carry no code across IPC, so a dangling symlink's ENOENT reads as an unknown failure | js/main-file.mjs, test/main-file.mjs |
| ch91 | core | a1 | done:7d29be4a | the query subtools' path guard is path.startsWith('.'), so it refuses paths inside the buffer's dir and accepts ones that escape it | ext/query/query.mjs, test/query-path.mjs |
| ch94 | core | a1 | done:77e1dd48 | file.modify's replace clamps from to length - 1, so a replace at or past the end overwrites the last character instead of appending: the twin of the remove bug in the same function | js/main-file.mjs, test/main-file.mjs |
| ch95 | core | a1 | done:edb144a4 | a file whose absolute path contains a colon cannot be opened: expand() reads the part before it as an alien scheme | js/loc.mjs, test/loc.mjs |
| ch96 | code | a2 | done:d2e9b4e7 | code: an unreadable session store makes the Code Sessions search hang on 'Searching...' and report nothing | js/main-code-search.mjs, test/main-code-search.mjs, ext/code/sessions.mjs |
| ch97 | core | a3 | done:515f978b | Open prompt Tab completion inserts the bare listing name: an absolute path never completes and a home path loses its ~/ prefix | js/prompt-file.mjs, test/prompt-file.mjs |
| ch98 | core | a1 | done:8fe3e1ea | the welcome page's Recent sections say 'Loading...' forever when the read fails | js/welcome.mjs, test/welcome.mjs |
| ch99 | core | a3 | done:d5c057d9 | a merged line cut is not written back to the system clipboard | js/cut.mjs, test/cut.mjs |
| ch100 | code | a2 | done:6e5ba81b | the Code Sessions list stays on 'Fetching...' when the session store cannot be read | ext/code/sessions.mjs, test/code-sessions.mjs |
| th31 | tooling | a3 | done:98746198 | step 4 of the workers rig is unbuilt: nothing checks that a data-run or Cmd.run name is a command Cmd.add registers, so a renamed command is a silent dead click | bin/check-cmd-names.mjs, test/check-cmd-names.mjs, package.json |
| th32 | tooling | a1 | done:b5619d39 | a failing pre-commit hook blocks a queue write: file/note/apply/settle/retract leave doc/loop/queue.json staged, and the row then lands in an unrelated commit | bin/loop.mjs, test/loop.mjs |
| th33 | tooling | a2 | done:99f45be1 | css-hunt reports a class read back through a selector argument as dead: ch98 moved bred-welcome-recent-files into repaint(selector), so the hunt's only finding is a false row | bin/css-hunt.mjs, test/css-hunt.mjs |
| th34 | tooling | a1 | done:68928c1a | loop-run dies with a raw EACCES stack when it cannot write its run log, instead of naming the file the way hours does | bin/loop-run.mjs, bin/loop-run-state.mjs, test/loop.mjs |
| ch101 | core | a2 | done:423548d8 | a frame divider drag aborts at the first retracted frame to its right, and counts the dragged frame among the frames that should absorb the change | js/frame.mjs, test/frame.mjs |
| ch102 | core | a1 | done:f859d37e | onGet can answer nothing at all: the reply is built after the read, and realpathSync there throws if the path vanishes mid-read, so the caller's file.get callback never runs | js/main-file.mjs, test/main-file.mjs |
| th35 | tooling | a2 | done:937b3d70 | loop file files a report onto the lane a worker is in right now: suggestLane counts open rows and never looks at live claims, so the new row cannot be picked until that lease ends | bin/loop.mjs, test/loop.mjs |
| mh7 | man | a1 | done:4beea3a9 | bin/man-audit --list over-reports refusals: the static tables refuse pc/cp/LINKSTYLE and every mso, which the interpreter accepts | js/man-roff.mjs, test/man-roff.mjs |
| ch104 | core | a2 | done:68f8356f | the switch prompt hides one of two buffers that share a name: it moves the current buffer to the end by comparing names, so both twins leave the ring list and only the last one comes back | js/switch.mjs, test/switch.mjs |
| ch105 | core | a1 | done:98c7ac00 | closing the only buffer leaves a dead buffer in its pane: remove() reads the ring after splicing, so the fallback is undefined and setBuf keeps the buffer it just removed | js/buf.mjs, js/pane.mjs, js/Pane.mjs, test/buf-make.mjs |
| ch107 | core | a2 | done:fe5cf425 | a directory holding a symlink loop never lists: onGet's stat follows the link with statSync, so ELOOP escapes the readdir callback and no reply is sent | js/main-dir.mjs, test/main-dir.mjs |
| ch108 | core | a2 | done:c6399961 | a listing still hangs when an entry cannot be stat-ed: onGet's lstat runs unguarded inside the readdir callback, so EACCES or ENAMETOOLONG escapes and no reply is sent | js/main-dir.mjs, test/main-dir.mjs |
| ch109 | core | a2 | done:28806943 | LSP Content-Length counts UTF-16 characters, not UTF-8 bytes, so any non-ASCII edit truncates a frame and desynchronises the language server | js/main-lsp.mjs, test/main-lsp.mjs, test/fixtures/lsp/fake-clangd |
| ch110 | core | a1 | done:b185eb88 | an extension's free() does not take back its modes: query leaves Chat/Chat Tool and step leaves Css Comp/Css Rules/Dom registered, so a disabled extension's modes and '<key> mode' commands survive the unload | test/ext-free.mjs, ext/query/query.mjs, ext/step/step.mjs |
| ch111 | code | a2 | done:99fbcab9 | removing the code extension leaves its three modes registered: ext/code defines no free(), and the free() scan reads seven hardcoded extension names so it cannot report it | ext/code/code.mjs, test/ext-free.mjs |
| ch112 | code | a2 | done:59347f00 | a prompt sent while the event stream is reconnecting can hang forever on the stream startup step: the step ignores its timeout signal and every retry replaces streamReady | ext/code/event.mjs, ext/code/code.mjs, test/code-stream.mjs |
| ch113 | code | a1 | done:7e883b13 | a decided drop is reported as dropped: the conformance measure never reads Ev.ignoredReason, and the four types translate maps to nothing on purpose are not named | bin/oc-conformance.mjs, ext/code/event.mjs, test/code-conformance.mjs, test/code-events.mjs |
| th36 | tooling | a1 | done:4dff5e3d | the status items line names every landed item twice: the lane's own commit and the `loop: record <id>` commit both carry `Loop-item` | bin/loop.mjs, test/loop.mjs |
| ch114 | code | a1 | done:51f344e6 | the Code Sessions list opens a session by its directory's buffer name, so a second session in the same directory opens the first one instead | ext/code/sessions.mjs, test/code-sessions.mjs |
| ch115 | core | a1 | done:9b891eb9 | the assist patch Files list marks the file under the cursor with assist-patch-files-current, but no stylesheet names it, so the current file looks like every other | ext/assist/assist.css, test/assist-css.mjs |
| ch116 | code | a2 | done:a34f81f0 | two rules in code.css name classes no source writes: code-patch-view survived the rename to code-patch-ed and code-msg-ts-agent was replaced by code-msg-foot | ext/code/code.css, test/code-css.mjs |
| th37 | tooling | a2 | done:e2b6fc3b | css-hunt counts Css.add/remove as readers, so two classes nothing styles are never reported: 'search' on #mini (about.mjs) and 'bred-blur' on cursors (wode-view.mjs) | bin/css-hunt.mjs, test/css-hunt.mjs, js/about.mjs, js/wode-view.mjs |
| ch118 | core | a1 | done:ecf1d635 | the welcome page's two Recent sections share one budget: the every() that fills Recent dirs stops the scan, so ten recent local paths hide every recent link | js/welcome.mjs, test/welcome.mjs |
| ch119 | core | a2 | done:db6d95c8 | three rules in css/vc.css dress classes nothing writes: the old log wrapper's vc_log-ww, vc_log-w and vc_log-line | css/vc.css, test/vc-css.mjs |
| ch120 | core | a1 | done:989c9ec0 | project.root answers the wrong repository root: get() matches a sibling whose path is a prefix and resolves a directory through its parent | js/main-project.mjs, test/main-project.mjs |
| ch121 | core | a2 | done:e0e6bd1d | three rules in css/exts.css dress classes nothing writes: bred-exts-val, bred-exts-bred-exts and bred-exts-note | css/exts.css, test/exts-css.mjs |
| th39 | tooling | a1 | done:90af0fda | a worker's lease can name no pid, so a dead worker keeps its lane for the whole ttl: th31's finished commit sat on a3 while pick said nothing available | bin/loop.mjs, bin/loop-run.mjs, bin/loop-claims.mjs, test/loop.mjs |
| ch122 | core | a2 | done:e7b0b97c | Open prompt Tab completion over-completes an unsorted listing: prefix() compares only the first and last name | js/prompt-file.mjs, test/prompt-file.mjs |
| ch123 | core | a3 | done:bc50f760 | clicking the x on a background tab closes the current tab instead: 'close tab' reads we.e.dataset.tabid, a property the DOM event never has | js/bred.mjs, test/tab-close.mjs |
| ch124 | code | a1 | done:88a91dcf | Subagent.finish matches the call by part.callID, which a stored part lacks: it misses its own lane and can end an adopted one | ext/code/subagent.mjs, test/code-events.mjs |
| ch125 | core | a2 | done:325c45b0 | Open prompt Tab completion drops a relative directory: `../pro` completes to `project` | js/prompt-file.mjs, test/prompt-file.mjs |
| ch126 | code | a1 | done:8932951f | the code UI drops form.replied, so a form answered by another client keeps its question on screen and blocks the prompt | ext/code/event.mjs, ext/code/code.mjs, test/code-events.mjs |
| ch127 | core | a2 | done:c68a23a9 | a Clock view's one-second interval is never stopped: closing the buffer leaves it writing to a detached node, and each viewInit adds another | ext/clock/clock.mjs, test/clock-timer.mjs |
| ch128 | core | a1 | done:a2ffc593 | closing a tab leaves every pane's view open: no view.onClose runs, so a browse view's BrowserView is never closed, and the buffer keeps a ready view with a detached element that anyView still returns | js/tab.mjs, test/tab-close.mjs |
| th40 | tooling | a3 | done:03e62c00 | a suite failure at the integrated tip is only a printed problem: merge still records and fast-forwards, so a red tip lands | bin/loop-merge.mjs, bin/loop.mjs, test/loop.mjs |
| ch130 | core | a2 | done:479f949f | a Search Buffers result line names its source buffer 'buffer', but select and the gutter read 'line.buf', so Enter on a result stays on the results buffer and the gutter marker throws | ext/search-buffers/search-buffers.mjs, test/search-buffers.mjs |
| ch131 | core | a1 | done:0fcf51fc | Opt.set discards the profile.set reply, so a changed option that cannot be persisted is lost with no message | js/opt.mjs, test/opt.mjs |
| ch132 | code | a3 | done:449fe345 | two handlers in code.mjs's events table have no producer in event.mjs, so they can never fire: permission.updated and command.executed are v1 leftovers, and a rename on the producing side silences a handler the same way | ext/code/code.mjs, test/code-events.mjs |
| ch133 | core | a2 | done:181b4c5c | the Search Buffers rerun command is a placeholder: g on a results buffer reaches Mess.toss('FIX') and throws, so results cannot be refreshed | ext/search-buffers/search-buffers.mjs, test/search-buffers.mjs |
| ch134 | core | a1 | done:f2d7ce3d | descending into a directory from a bare ~ in the open prompt produces ~name/, not ~/name/: the keep branch treats ~ as already ending in the separator, so the listing goes empty and Enter yells 'Please use full path instead of ~user' | js/prompt-file.mjs, test/prompt-file.mjs |
| ch135 | core | a1 | done:49d911ee | the Search Lines rerun command is a placeholder: g on a results buffer reaches Mess.toss('FIX') and throws, so results cannot be refreshed | ext/search-lines/search-lines.mjs, test/search-lines.mjs |
| ch136 | core | a3 | done:6132cd24 | seven rules in css/bred.css dress classes nothing writes: menu-panel, bred-devtools, showLink/lightLink, bred-filler, bred-zebra, bred-ed-link, and .float-ww.bred-qr | css/bred.css, test/bred-css.mjs |
| ch137 | core | a2 | done:77573bfb | the hex view reads every file as UTF-8 text: file.get's raw read only skips decompression, so a non-UTF-8 file shows replacement characters and saving it writes them back | js/main-file.mjs, ext/hex/hex.mjs, test/main-file.mjs, test/hex.mjs |
| ch138 | core | a2 | done:1f6c7c95 | welcome: recently opened directories fill Recent files with nameless rows, so ten browsed dirs empty the list | js/welcome.mjs, test/welcome.mjs |
| ch139 | core | a3 | done:202f0703 | the open prompt treats a home-scheme path (':' or 'home:') as a name to filter: typing ':' lists home and filters every row out, and Tab or descending drops the ':' so the path turns relative | js/prompt-file.mjs, test/prompt-file.mjs |
| ch140 | core | a3 | done:16f21068 | a malformed LSP frame throws out of the stdout handler and wedges the language server: parse() leaves the bad body in the buffer and dereferences undefined after JSON.parse fails | js/main-lsp.mjs, test/main-lsp.mjs, test/fixtures/lsp/fake-clangd |
| ch141 | core | a1 | done:d28097e4 | onGet never answers dir.get when getent cannot be spawned: the `proc.error` guard cannot fire and no 'error' listener is attached, so the reply is dropped and the throw is uncaught | js/main-dir.mjs, test/main-dir.mjs |
| ch142 | core | a3 | done:2cce86d3 | the Cuts view's newest entry inserts a truncated cut after consecutive Cut Lines: grow() updates the entry's text but not its data-cut, so clicking the entry inserts only the first fragment of the merged ring entry | js/cut.mjs, test/cut.mjs |
| ch143 | core | a2 | done:24664988 | the ascii and minesweeper commands look for their buffer by display name, so every open adds another one | ext/ascii/ascii.mjs, ext/minesweeper/minesweeper.mjs, test/ext-reopen.mjs |
| ch144 | core | a3 | done:ce7db3c0 | the syntax tree command looks for its buffer by display name, so it adds a new .leztree buffer every time | ext/syntax-tree/syntax-tree.mjs |
| ch145 | code | a2 | done:0b2c6f5c | closing the float area leaves its tabs' views open | js/area.mjs, test/area-close.mjs |
| ch146 | core | a1 | done:9618e4d3 | a mode that gives only viewInit logs a 'specify both of viewCopy and viewInit' ERR at start, 27 times per run, while the shape that actually breaks (viewCopy without viewInit) is not the one the guard names | js/mode.mjs, test/mode.mjs |
| ch147 | core | a2 | done:2be615e6 | a file: URL's percent escapes are not decoded, so a recent file whose name holds a space is shown and opened as My%20File.txt | js/loc.mjs, test/loc.mjs |
| ch148 | core | a3 | done:c2f78eb7 | seven rules in the sheets no css test covers dress classes nothing writes: buffers-h, options-setting, switch-hw, switch-h, test_buffer-des-two, assist-h and query-sug | css/buffers.css, css/options.css, css/switch.css, css/test-buffer.css, ext/assist/assist.css, ext/query/query.css, test/bred-css.mjs |
| ch150 | core | a2 | done:9b08e31c | every pane switch and nested buffer writes nest-View.make/nest-PANE/nest debug lines to the user's message log | js/buf.mjs, js/pane.mjs, js/view.mjs, js/bred.mjs, test/buf-nest.mjs |
| ch151 | core | a1 | done:2e004beb | the switch prompt writes SW debug lines to the message log on every keystroke | js/switch.mjs, test/switch.mjs |
| ch152 | core | a3 | done:ca181baa | a successful Make Link writes two file.ln debug lines to the message log | js/dir-ops.mjs, test/pane-dir-ops.mjs |
| ch153 | core | a2 | done:f47aa543 | one shell command writes seven SHELL/SC debug lines to the message log | js/shell.mjs, test/pane-shell.mjs |
| ch154 | core | a3 | done:eec17a8c | opening or refreshing a directory writes DIR debug lines to the message log | js/dir.mjs, test/dir-sort.mjs |
| ch155 | core | a3 | done:1d7ecf52 | the prompt loses the line being typed when you browse history: Up/Down call hist with no buffer, so Down empties the prompt | js/prompt.mjs, test/prompt-history.mjs |
| ch156 | core | a1 | done:1e4254b7 | indenting rigidly, transposing words and flushing lines write ED debug lines to the message log | js/ed.mjs, test/ed-log.mjs |
| ch157 | core | a2 | done:155e07b2 | renaming a file writes two debug lines to the message log: the file object and 'run from: <path>' | js/dir-ops.mjs, test/pane-dir-ops.mjs |
| ch158 | core | a3 | done:264ee675 | every command run from the prompt writes a 'HIST add <name>' debug line to the message log | js/hist.mjs, test/hist.mjs |
| ch159 | core | a2 | done:55c2e924 | opening a prompt writes 24 debug lines to the message log | js/prompt.mjs, js/pane.mjs, js/view.mjs, js/wode-view.mjs, test/prompt-log.mjs |
| ch160 | core | a1 | done:7f86f4a8 | typing in the Open prompt writes a 'refresh: <path>' debug line to the message log on every change | js/prompt-file.mjs, test/prompt-file-log.mjs |
| ch161 | core | a3 | done:0c7300ec | pressing a-/ writes a debug line per character the completion scan walks to the message log | js/wode-complete.mjs, test/wode-complete.mjs |
| ch162 | core | a2 | done:04a79387 | opening a choose prompt writes a stray 'function' debug line: Prompt.choose calls d(chooseCb) | js/prompt.mjs, test/prompt-log.mjs |
| ch163 | core | a1 | done:54378b34 | opening a text file writes five WODE debug lines to the message log | js/wode-view.mjs, test/wode-view-log.mjs |
| ch164 | core | a3 | done:37761886 | a failed LSP request deletes the callback of whichever request is newest in flight | js/lsp.mjs, test/lsp-req.mjs |
| ch165 | code | a1 | done:9cd237e7 | a code buffer writes a 'CO skip, for dir <path>' debug line to the message log for every event another directory's session sends | ext/code/event.mjs, test/code-events.mjs |
| ch166 | core | a3 | done:1e38f2f1 | moving the cursor writes a 'goalCol: <n>' debug line to the message log on every next-line, buffer-start and buffer-end | js/wode.mjs, test/wode-log.mjs |
| ch168 | core | a1 | done:1ac68fd2 | undo and redo read the modified flag from the undo history instead of the text on disk: undo after a save leaves the buffer unmodified, and redo back to the saved text leaves it modified | js/wode.mjs, js/wode-view.mjs, test/ed-modified.mjs |
| ch169 | core | a3 | done:82e4a415 | the find bar writes two 'vfind' debug lines to the message log on every keystroke | js/wode-find.mjs, test/wode-find.mjs |
| ch171 | core | a3 | done:a10c9b4e | Ed.posCol returns one less than the column for a Pos.make: the `column` accessor is 0-based (as is posToBep's use of it), but posCol subtracts 1, so savePoss stores poss.col one left of the cursor | js/wode.mjs, js/pos.mjs, test/pos.mjs |
| ch172 | core | a2 | done:e4831526 | switching a pane's buffer writes a 'VIEW <id>.<vid> closing' debug line to the message log | js/view.mjs, test/view-log.mjs |
| ch173 | core | a1 | done:6e4ea646 | every LSP request writes its method, path and params to the message log | js/lsp.mjs, test/lsp-log.mjs |
| ch174 | core | a2 | done:1000ee11 | choosing a file's mode writes three debug lines to the message log | js/wode-mode.mjs, test/wode-mode-log.mjs |
| ch175 | core | a1 | done:6451f4b3 | setting a buffer's mode or its on-disk flag writes BUF debug lines to the message log: every file open, mode switch and disk change logs 'BUF setMode' and 'modifiedOnDisk: <n>' | js/buf.mjs, test/buf-log.mjs |
| ch176 | core | a3 | done:6b07a31e | the prompt for Make Dir should be nested | js/open.mjs, test/prompt-nest.mjs |
| ch177 | core | a2 | done:c4143f66 | when i click the sha of a commit in log mode the first time it just sits, only the second time it goes | js/wode.mjs, test/wode-token.mjs |
| ch178 | code | a1 | done:75f316e4 | clicking the .code-nav-up in Code buf is taking me a small amount up (maybe 1 line) instead of up to previous msg (maybe to do with thinking on/off?) | ext/code/ui.mjs, ext/code/scroll.mjs, test/code-scroll.mjs |
| ch180 | core | a2 | done:427e5f96 | every icon built during startup embeds a lib/svg path that is not there, because js/bred.mjs turns the richer tree on before it asks whether it exists | js/bred.mjs, test/icon.mjs |
| ch181 | core | a1 | done:dbc5c162 | every icon name Icon.path cannot place answers a letter file that is not there, instead of the shipped letter-question.svg | js/icon.mjs, test/icon.mjs |
| ch184 | core | a3 | done:ab5ff0b1 | the Chmod prompt in Dir replaces the directory listing instead of nesting in the pane | js/dir-ops.mjs, test/prompt-nest.mjs, test/pane-dir-ops.mjs |
| ch186 | core | a1 | done:4ab25cda | every start writes two debug lines per stylesheet to the message log | js/style.mjs, test/style-log.mjs |
| ch187 | core | a3 | done:af053d82 | the single-entry Copy, Rename and Link prompts in Dir replace the listing instead of nesting in the pane | js/dir-ops.mjs, test/prompt-nest.mjs, test/pane-dir-ops.mjs |
| ch188 | core | a1 | done:c310f82f | dragging the main frame's separator resizes the left frame when the right column is retracted | js/frame.mjs, test/frame.mjs |
| ch190 | core | a2 | done:3027f7aa | opening the context menu on a text buffer writes five vregion debug lines to the message log | js/wode.mjs, test/wode-region-log.mjs |
| ch191 | core | a1 | done:dfaa2fa0 | opening a file writes a WODE watch debug line to the message log | js/wode-watch.mjs, test/watch.mjs |
| ch192 | core | a2 | done:12fcd619 | reopening a buffer writes a 'generic viewReopen' debug line to the message log | js/mode.mjs, test/mode.mjs |
| ch193 | core | a3 | done:3c883a1e | opening a link writes OPEN debug lines to the message log | js/open.mjs, test/open-log.mjs |
| ch194 | core | a1 | done:00eaa8be | vc review can never update main: ensureMainUpToDate builds the branch, local and remote from the outer fetch output, so it compares the fetch output with itself | js/vc.mjs, test/vc-main-up-to-date.mjs |
| ch195 | core | a3 | done:92eec2d3 | pressing C-l in a non-editor view writes a stray 'r' to the message log: the global recenter binding runs Pane.recenter, whose whole body is d('r') | js/Pane.mjs, test/pane-log.mjs |
| ch196 | core | a2 | done:67d11433 | searching a text buffer writes a 'vsetSel' debug line to the message log: every WodeCommon.vsetSel pushes the literal 'vsetSel' | js/wode-common.mjs, test/wode-common-log.mjs |
| ch197 | core | a2 | done:a8650730 | pressing C-l in a text buffer writes nine RECENTER debug lines to the message log | js/wode.mjs, test/wode-recenter-log.mjs |
| ch198 | core | a1 | done:12e65bb6 | every start writes seven ED debug lines to the message log, and every file open two more | js/ed.mjs, test/ed-log.mjs |
| ch199 | core | a3 | done:4b074edb | every start writes fifteen 'Loading lang' debug lines and the whole language list to the message log | js/wode-lang.mjs, test/wode-lang-log.mjs |
| th41 | tooling | a2 | done:9aeff7a9 | a retracted row keeps owning its lane and counting as load, so a refiled symptom is routed back to the lane the retired row was on | bin/loop.mjs, test/loop.mjs |
| ch200 | core | a1 | done:d4f3a72b | every start writes a stray '<div>' debug line to the message log: Menu.make builds the Places menu and menu.mjs logs the element | js/menu.mjs, test/menu-log.mjs |
| ch201 | core | a3 | done:e551674f | every start writes a stray WODE HI debug line to the message log: WodeHi.init logs the state-highlighters field | js/wode-hi.mjs, test/wode-hi-log.mjs |
| ch202 | core | a1 | done:67c9ecda | every start writes sixteen BRED debug lines to the message log | js/bred.mjs, test/bred-log.mjs |
| ch203 | core | a3 | done:1729f49b | indenting a line writes a '{ inserted: <object> }' debug line to the message log on every reindent | js/wode.mjs, test/wode-indent-log.mjs |
| ch204 | core | a2 | done:15c3ac4d | every start writes seven WIN debug lines to the message log: Win.make logs each area as it builds the window | js/win.mjs, test/win-log.mjs |
| ch205 | core | a1 | done:77831b60 | running a shell command in a buffer writes a '{ modes: ... }' debug line to the message log on every run | js/scib.mjs, test/scib-log.mjs |
| ch206 | core | a2 | done:37ef6b57 | closing the last buffer writes 'using boot buf' debug lines to the message log | js/pane.mjs, test/pane-boot-log.mjs |
| ch207 | core | a1 | done:6e9b9031 | every option change writes an 'ABOUT opt ...' debug line to the message log | js/about.mjs, test/about-log.mjs |
| ch208 | core | a2 | done:5fad420f | a keystroke during a view's load writes five PANE debug lines to the message log | js/pane.mjs, test/pane-input-log.mjs |
| ch209 | core | a1 | done:c3646895 | every language-server message writes LINT debug lines to the message log | ext/core/lint.mjs, test/lint-log.mjs |
| th42 | tooling | a3 | done:9ed799d7 | merge releases round.lock before land, and land refuses any advance of main, so another worker's loop: file commit during the suite parks a green gate | bin/loop.mjs, bin/loop-merge.mjs, test/loop.mjs |
| ch210 | core | a1 | done:7f201a29 | every start writes one BROWSE debug line to the message log: initWeb logs the Web mode object it just added | js/browse.mjs, test/bred-log.mjs |
| ch211 | core | a2 | done:f20a476f | Replace All writes a 'got one' debug line per replaced match to the message log, and "that's all 2" when the scan ends | js/wode.mjs, test/wode-replace-log.mjs |
| ch212 | core | a1 | done:2cb2b69a | opening the Extensions page writes the whole ext.all reply to the message log | js/ext.mjs, test/ext-log.mjs |
| ch213 | code | a3 | done:fade12b2 | opening a Code buffer writes debug lines to the message log: the spawn reply, 'CODE COMM code.spawn message', and a copy of every server log line | ext/code/comm.mjs, test/code-comm-log.mjs |
| ch215 | core | a1 | done:693be547 | closing a text buffer writes a 'WODE handling remove of buf <name>' debug line to the message log | js/wode.mjs, test/wode-log.mjs |
| ch216 | core | a2 | done:8c84214b | running equal on two marked files writes 'one:' and 'two:' debug lines to the message log | js/dir-ops.mjs, test/dir-equal-log.mjs |
| ch217 | core | a3 | done:206b83fb | File > Save As... does nothing: vsaveAs writes three debug lines and never asks where to save, so C-x C-w loses the new name | js/wode.mjs, js/buf.mjs, test/wode-save-as.mjs |
| th43 | tooling | a1 | done:8d221508 | the rig reports nothing available while 17 open backlog rows exist: pick --triage cannot hand out a `next` row, and no command promotes one | bin/loop-queue.mjs, bin/loop.mjs, test/loop-state.mjs, test/loop.mjs |
| th44 | tooling | a1 | done:71a1b901 | a merge that folds a doc-only advance of main records a lane hash that is no longer on main, so check reports done hashes not on main | bin/loop.mjs, bin/loop-merge.mjs, test/loop.mjs |
| ch218 | core | a2 | done:833d6e42 | jumping between hunks in a diff writes one debug line per skipped line, and applying a hunk dumps the whole parsed patch, into the user's message log | js/vc.mjs, test/vc-log.mjs |
| ch219 | core | a3 | done:f9f08fa5 | jumping to the first diagnostic writes the whole diagnostic object to the message log | js/wode.mjs, test/wode-diag-log.mjs |
| ch220 | code | a3 | done:919b0cec | when i'm scrolled up in a Code buf and a new "subsession:" msg appears it jumps me to the bottom of the pane | ext/code/ui.mjs, test/code-events.mjs |
| ch221 | code | a3 | done:9ed3986c | opening the Code Sessions list dumps every session into the message log: fetchSessionList calls d({ sessions: answer }) on its success path | ext/code/sessions.mjs, test/code-sessions.mjs |
| ch222 | core | a3 | done:478e1db4 | running complete in a text buffer writes 'bep: <bep> line: <n>' debug lines to the message log | js/wode.mjs, test/wode-complete-log.mjs |
| ch223 | core | a1 | done:83b89935 | a decorator ref that declines a line writes a 'decorate: ref missing mark' debug line to the message log: the shell decorator returns 0 for every $ output line after the first | js/wode-decor.mjs, test/wode-decor-log.mjs |
| ch224 | core | a3 | done:0a1fdcc4 | the JS Expr prompt asks in the float area and replaces the buffer you were reading: shell.mjs calls Prompt.ask with no nest, so a one-string prompt with nothing under it takes the pane | js/shell.mjs, test/prompt-nest.mjs |
| ch225 | core | a1 | done:1484e926 | stepping back through an incremental search writes two 'redecorate' debug lines to the message log | js/wode.mjs, test/wode-search-log.mjs |
| ch228 | core | a3 | done:6c1eb476 | flush lines asks in the float area and replaces the text buffer it is about to filter: js/ed.mjs calls Prompt.ask with no nest for a one-string prompt with nothing under it | js/ed.mjs, test/ed-log.mjs, test/prompt-nest-flush.mjs |
| ch229 | core | a3 | done:165612be | apt search asks in the float area and replaces the results you were reading: js/apt.mjs calls Prompt.ask with no nest for a one-string prompt with nothing under it | js/apt.mjs, test/apt-nest.mjs |
| ch230 | core | a1 | done:772fb74f | the VC log search prompt replaces the log instead of nesting in the pane | js/vc.mjs, test/prompt-nest.mjs |
| th45 | tooling | a3 | done:31c9881e | status reports a queue of retired rows as stocked: 'next 22' and 'the next pick hands out a row' when pick refuses every row | bin/loop.mjs, test/loop.mjs |
| ch231 | core | a1 | done:ec1b8e75 | on the rerun cmd dialog on g in an sc buf, the buttons are the same color as the bg | js/prompt.mjs, test/pane-shell.mjs |
| ch232 | core | a1 | done:65b170cf | when i select an item in a Vc Log One-line buf, so the item shows but the one-line buf is gone entirely | js/vc.mjs, test/vc-oneline.mjs |
| ch233 | core | a2 | done:3e23144b | the C-h w word prompt asks in the float area and replaces the buffer you were reading: js/about.mjs calls Prompt.ask with no nest for a one-string prompt with nothing under it | js/about.mjs, test/prompt-nest.mjs |
| ch235 | core | a2 | done:e88d8766 | the query extension's one-string prompts ask in the float area and replace the buffer you were reading | ext/query/query.mjs, test/prompt-nest-query.mjs |
| ch236 | core | a3 | done:b9662759 | the spell extension's word prompt asks in the float area and replaces the buffer you were reading | ext/spell/spell.mjs, test/prompt-nest-spell.mjs |
| ch237 | core | a1 | done:f25d2603 | the vc review PR number prompt asks in the float area and replaces the hub buffer you were reviewing | js/vc.mjs, test/prompt-nest-pr.mjs |
| ch238 | core | a2 | done:af9a76a5 | y or n at a choose prompt answers the previous yes/no prompt instead: the chooser's map binds y/n to the float YN commands, which run the module-level ynCb | js/prompt.mjs, test/prompt-choose.mjs |
| ch239 | core | a1 | done:e633105c | Up and Down in a nested prompt move the cursor instead of recalling history, though the float prompt's do | js/prompt.mjs, test/prompt-nest-keys.mjs |
| ch240 | core | a2 | done:86ff94bb | a new window never installs the renderer error handler, so an uncaught error in it is silent | js/bred.mjs, test/bred-new-window.mjs |
| ch241 | core | a1 | done:45f994f8 | a window opened with new window never saves its frame layout or buffer positions: init installs document.onvisibilitychange and initNewWindow does not | js/bred.mjs, test/bred-new-window.mjs |
| ch242 | core | a2 | done:5c6ce38c | C-c C-c submits a float prompt but not a nested one: initNest binds no key for it, so every prompt the nesting sweep moved into the pane ignores it | js/prompt.mjs, test/prompt-nest-keys.mjs |
| ch243 | core | a1 | done:1e9fa676 | a click at the buffer's first character does not move the point | js/wode.mjs, test/wode-goxy.mjs |
| ch244 | core | a1 | done:b9c11e91 | a fifo or socket in a dir listing is drawn as a directory | js/common-util.mjs, js/dir.mjs, js/dir-ops.mjs, js/ext.mjs, js/pane.mjs, js/prompt-file.mjs, test/dir-type.mjs |
| ch246 | core | a2 | done:f9acfec8 | in the REvert Buffer "Buffer is modified." dialog, the dialog is missing the bottom border. Compare the "Rerun command?"" dialog for sc bufs, which has a thin blue bottom border. | js/ed.mjs, test/ed-revert.mjs |
| ch247 | code | a1 | done:4c34c265 | in Code bufs started from Code Session, the .code-nav-up,down icons are missing | ext/code/sessions.mjs, test/code-sessions.mjs |
| ch248 | code | a2 | done:37658694 | in Code Sessions search output, the .code-session-snippet is being squashed, so i can only see the top half of the text | ext/code/code.css, test/code-css.mjs |
| ch249 | code | a2 | done:d8f0494e | in Code Sessions search output, a hit with a snippet makes the list overflow the pane and squash the title column | ext/code/code.css, test/code-css.mjs |
| ch250 | core | a1 | done:90b3361f | the Dir listing's date column uses a 12-hour hour with no AM/PM marker, so a file modified at 15:45 and one modified at 03:45 both read ' 3h45' | js/dir.mjs, test/dir-date.mjs |
| ch251 | code | a1 | done:0d01886f | the Code Sessions search sessions prompt opens in the float area and replaces the session list instead of nesting in the pane | ext/code/sessions.mjs, test/code-sessions.mjs |
| ch252 | core | a1 | done:9a6de67f | the Extensions list asks whether an entry is a directory with stat.mode & (1 << 15), which is S_IFREG's own bit: a fifo, char device or block device is listed as an extension, and a symlink to a directory is not | js/main-ext.mjs, test/main-ext.mjs |
| ch253 | core | a2 | done:6a008d36 | the v1→v2 history migration loses each url's visit count | js/main-hist-migrate.mjs, test/main-hist-migrate.mjs |
| ch254 | code | a3 | done:ddafe633 | the query subtools test the wrong permission bit: a fifo, char or block device is read as a directory, and a real directory that is a symlink is read as a file | ext/query/query.mjs, test/query-subtool.mjs |
| ch255 | code | a1 | done:6fe723fe | when i restart sessions with Open Code Session the model is "undefined:high" | ext/code/sessions.mjs, ext/code/util.mjs, test/code-util.mjs, test/code-prompt-e2e.mjs |
| ch257 | code | a2 | done:d0ca3438 | the "Open session in" dialog from Open Code Session should open in a nested prompt | ext/code/sessions.mjs, js/prompt.mjs, test/code-sessions.mjs |
| ch258 | core | a2 | done:80118e81 | dir: the single-entry Delete confirm replaces the listing | js/dir-ops.mjs, test/prompt-nest.mjs |
| ch259 | core | a2 | done:5281cf21 | every start writes six lines of paths and a backend name to the message log | js/bred.mjs, js/ed.mjs, test/bred-log.mjs |
| ch261 | core | a1 | done:d2c385bc | the query extension's 'go' (web search) prompt opens as a float in bred-float and replaces the buffer you were reading instead of nesting in the pane | ext/query/query.mjs, test/prompt-nest-query.mjs |
| ch262 | core | a2 | done:f5d525b0 | every boot writes two 'Loading extension ...' log lines per extension to the message log: js/ext.mjs logs the start and the end of each extension's load | js/ext.mjs, test/ext-load.mjs |
| ch263 | core | a1 | done:de77feff | a successful eslint load writes a log line to the message log on every start | ext/core/lint.mjs, test/lint-log.mjs |
| ch264 | code | a1 | done:8ec2902c | the Code Sessions delete confirm opens in the float area, replacing the session list, and then removes no row because View.current() is the prompt | ext/code/sessions.mjs, test/code-sessions.mjs |
| ch265 | core | a2 | done:f1837902 | Markdown/Text buffers: Left and Right arrows do nothing because View mode binds 'forward character'/'backward character', which only Hex registers | js/view-mode.mjs, test/view-mode-keys.mjs |
| th46 | tooling | a1 | done:6b26bc83 | the file search (Cmd.run('search files')) silently skips every path with a space: bin/sr pipes find into xargs with no -0, so a directory or file name with a space is split into words and grep never sees it | bin/sr, ext/search-files/search-files.mjs, test/search-files.mjs |
| ch266 | core | a1 | done:21f19ee7 | the welcome page reports a missing recently-used.xbel as a read failure: on a box with no desktop recents store the Recent sections say 'could not be read: ENOENT' instead of being empty | js/recent.mjs, js/welcome.mjs, test/recent.mjs |
| ch267 | code | a1 | done:9ceb54f3 | in a Code Sessions buf, ArrowRight and ArrowLeft resolve to Hex-only commands, so both keys do nothing | ext/code/sessions.mjs, test/code-sessions.mjs |
| ch271 | code | a2 | done:1a32c0ce | a query chat whose message ends in a question mark gets Browse and External links for a doubled mark | ext/query/query.mjs, test/query-question.mjs |
| ch273 | core | a2 | done:eb005516 | A-% is bound in the root map to 'query replace', which only Ed mode registers, so in every div buffer it resolves to a command Cmd.get cannot find | js/bred.mjs, js/ed.mjs, test/root-bindings.mjs |
| ch274 | code | a3 | done:b4dea375 | three custom properties are defined in css/bred.css's :root block and read by nothing | css/bred.css, test/check-css-vars.mjs |
| th47 | tooling | a2 | done:1171f003 | a lane whose worktree is dirty reads as 'at main' in status, so a lane that pick refuses looks usable | bin/loop.mjs, test/loop.mjs |
| ch275 | core | a1 | done:9696dfec | the completion popup rounds the wrong side: both autocomplete corner rules name .cm-tooltip-below, and nothing styles .cm-tooltip-above | css/bred.css, test/bred-css.mjs |
| ch276 | core | a2 | done:bc549cb2 | in a div buffer, C-e at the end of a line steps into the next line and C-a at the start steps into the previous one, and a line split by inline elements ends C-e at the first run | js/point.mjs, test/point.mjs |
| ch277 | core | a1 | done:84cf15bb | Looks like hunk is already applied. Reverse it? should be a nested prompt | js/vc.mjs, test/prompt-nest-reverse.mjs |
| ch278 | core | a2 | done:095c3774 | the dir listing's mode column never draws the sticky bit, and writes a lowercase setuid/setgid s with no execute bit | js/dir.mjs, test/dir-type.mjs |
| ch279 | core | a2 | done:f1860691 | File has changed on disk. Overwrite? asks in the float area, so saving replaces the buffer you are deciding about | js/ed.mjs, test/prompt-nest-save.mjs |
| ch280 | core | a3 | done:8837d735 | Save as over an existing file opens the Overwrite? confirm in the float area, replacing the buffer being saved | js/wode.mjs, test/prompt-nest-saveas.mjs |
| ch281 | core | a1 | done:e759cd04 | copying or moving a file over an existing one asks 'File exists. Overwrite?' in the float area, so the confirm replaces the Dir listing it is about | js/dir-ops.mjs, test/pane-dir-ops.mjs |
| ch284 | core | a3 | done:9fcbce49 | the vc confirms ask in the float area and replace the log behind them: vc reset and the hub's mark done call Prompt.yn with no nest | js/vc.mjs, test/prompt-nest.mjs |
| ch285 | core | a1 | done:1a818a47 | the close buffer save confirm asks in the float area and replaces the buffer it is asking about | js/bred.mjs, test/prompt-nest-close.mjs |
| ch287 | core | a1 | done:66a0ec38 | pressing ^ (up) in a Dir buffer at the filesystem root throws 'dir required' and leaves a backtrace in the message log: up() strips the root's only slash, then opens a Dir buf with no dir | js/dir.mjs, test/dir-up.mjs |
| ch289 | core | a2 | done:ae118a40 | four icon names in js/icon.mjs's `if (have)` block can never fire: the img/ returns above it answer assist, menu, shell and welcome first, so installing all-the-icons never upgrades them | js/icon.mjs, test/icon.mjs |
| ch290 | core | a1 | done:5e56d6be | the Execute prompt's click runs the highlighted command, not the one clicked: Cmd.add('select', () => select()) drops the we that carries the click target | js/exec.mjs, test/exec.mjs |
| ch291 | code | a1 | done:c6b386cf | a skill the model loads leaves no trace in the transcript: session.skill.activated is translated to nothing and has no recorded reason | ext/code/event.mjs, ext/code/code.mjs, test/code-events.mjs |
| ch292 | code | a1 | done:2656818a | the step extension's 'Dom' command throws: its viewInit splits vars('dom').id, which only Dom Right ever sets | ext/step/step.mjs, test/step-dom.mjs |
| ch293 | core | a1 | done:b793d50d | Enter in a Dom buffer runs the click handler and throws 'Missing id': Em binds Enter to 'expand', but expand() reads we.e.target.dataset.id off the click target | ext/step/step.mjs, test/step-dom.mjs |
| ch294 | core | a1 | done:14e4d7e8 | Enter in the Buffers list opens the buffer above when the point is on a marked row's icon cell | js/Buf.mjs, test/buffers-open.mjs |
| ch295 | core | a1 | done:59847fe1 | an ordinary language-server event fills the user's message log: js/lsp.mjs writes every id-less response (a publishDiagnostics push) and every main-side 'MAIN LSP edit/open' string into Messages, so one edit with clangd adds a line holding the whole diagnostics object | js/lsp.mjs, js/main-lsp.mjs, test/lsp-log.mjs |
| ch296 | core | a1 | done:3b6e9dc0 | vc annotate (C-x v g) makes a new 'Annotate:' buffer every run: the command declares its own 'let buf', so the module-level reuse check can never be true | js/vc.mjs, test/vc-annotate.mjs |
| ch297 | code | a1 | done:6dbc3cef | Mounts.defaultSelection is dead code: the renderer has its own Util.mountPaths, so the only caller of the main-process copy is its own test | js/main-code-mounts.mjs, test/main-code-mounts.mjs |
| ch298 | core | a2 | done:29013ead | every dir listing spawns two git subprocesses and stores their output in vars('dir').branch/.hash, which nothing reads: the assist sidebar draws the branch itself, and the dir-git extra that consumed them was deleted in 7506c251 | js/dir.mjs, test/dir-git.mjs |
| ch299 | core | a1 | done:3f723ace | js/panel.mjs's exported end() has no caller anywhere: Panel.start is the module's only consumer, so end is dead code whose only effect is three Mess.log lines on the ordinary start path | js/panel.mjs, test/panel.mjs |
| ch300 | core | a2 | done:31aeff0e | focusing a pane leaves the editor you left focused: the blur guard reads pane.ed, which no pane has | js/pane.mjs, test/pane-focus-blur.mjs |
| ch301 | code | a1 | done:4a30f5ed | seventeen session.* event types in the vendored client are dropped by translate with no reason in the ignored table, so an unhandled event and a decided one look the same | ext/code/event.mjs, bin/check-oc-events.mjs, test/check-oc-events.mjs, test/code-conformance.mjs, package.json |
| ch303 | code | a2 | done:d4bb6c72 | Subagent.setPrompt is exported with a comment but nothing calls it | ext/code/subagent.mjs, test/subagent-exports.mjs |
| ch304 | code | a1 | done:ba251c61 | the question markup writes data-qid and data-qi on every option and nothing reads either: the answer comes from the DOM order, so both are dead hooks | ext/code/code.mjs, test/code-question-attrs.mjs |
| ch305 | code | a2 | done:2599a720 | ext/assist writes data-col on every caller location and nothing reads it | ext/assist/assist.mjs, test/assist-attrs.mjs |
| ch306 | core | a1 | done:5743ad94 | js/Em.mjs reads a data-em attribute nothing ever writes, so targetEm is always undefined and its 'em is missing' warn can never fire | js/Em.mjs, test/em-attrs.mjs |
| ch307 | core | a1 | done:ad91fe25 | test/em-attrs.mjs's writer population includes test/, so a planted fixture excuses a data-* read that no production code writes: data-afteraux is read by js/Em.mjs:279 and written nowhere in js/, ext/ or bin/ | test/em-attrs.mjs, js/Em.mjs |
| ch308 | core | a2 | done:4de0f3b3 | js/tab.mjs's exported every() has no caller: Tab.forEach has 8 and Tab.every has none, so the promise-shaped sibling is dead code nothing can run | js/tab.mjs, test/tab-exports.mjs |
| ch309 | core | a3 | done:6b51a140 | js/opt.mjs exports `inherit` and `missing`, two empty objects nothing names, with a comment that says only 'using undefined instead of these' | js/opt.mjs, test/opt-exports.mjs |
| ch310 | core | a1 | done:10915d8c | js/Buf.mjs's exported clear() has no caller, and its only helper Pane.clearBuf exists only for it: the pair reads as a buffer-clearing API nothing can reach | js/Buf.mjs, js/Pane.mjs, test/buf-exports.mjs |
| ch311 | core | a1 | done:a9b80abc | an unloaded extension's Em.on key bindings survive: free() has no way to drop them and Ext.unload only walks commands and modes | ext/spell/spell.mjs, test/ext-free.mjs, js/Em.mjs |
| ch312 | core | a2 | done:1e1bce13 | js/frame.mjs's exported forEach has no caller: Pane.clearBuf was its only one and ch310 deleted it | js/frame.mjs, test/frame-exports.mjs |
| ch313 | core | a3 | done:60887636 | two namespace imports are kept alive only by an unreachable if (0) block: js/vc.mjs's Browse and ext/core/core.mjs's Css are named nowhere else, so the import and the dead branch are the same leftover | js/vc.mjs, ext/core/core.mjs, test/dead-branch-exports.mjs |
| ch314 | core | a2 | done:793f9b50 | Em.on binds Enter to 'Shrug' in the Vc Hub map and then to 'show' in the same map, so the Shrug binding can never fire | js/vc.mjs, test/em-dup-bindings.mjs |
| ch315 | core | a1 | done:548e688d | test/ext-free.mjs's Em.remove units build a fresh shared object per call, so it cannot hold an option and every co-loaded e2e test reads undefined | test/ext-free.mjs |
| ch316 | core | a1 | done:8ffbf9e1 | js/main-profile.mjs's hist.filter binds one value to a query with two placeholders, so it throws if it ever runs: nothing calls it | js/main-profile.mjs, test/main-profile.mjs |
| ch317 | core | a2 | done:fbbfa928 | js/Menu.mjs re-exports item/line/menu0 from menu-common, and nothing names any of them as Menu.x | js/Menu.mjs, test/menu-exports.mjs |
| ch318 | core | a3 | done:111127d2 | js/main-file.mjs's decompress has a .tgz arm that cannot fire: U.compressedExt only matches .gz, so onGet never takes the compressed branch for a .tgz and reads its gzip bytes as UTF-8 text | js/main-file.mjs, test/main-file.mjs |
| ch319 | core | a1 | done:8e42bfdf | js/common-util.mjs's compressedExt still names only .gz, so after ch318 a .tgz decompresses on read but the renderer routes it as an unknown suffix: a .md.tgz opens as plain text instead of markdown | js/common-util.mjs, js/main-file.mjs, test/common-util.mjs, test/main-file.mjs |
| ch320 | core | a1 | done:f34377d9 | an extension's key bound into a mode it does not own survives unload: A-q still resolves to 'fill to ruler' after Cmd.removeOwned has deleted that command | ext/ruler/ruler.mjs, ext/query/query.mjs, test/ext-free.mjs |
| ch321 | core | a1 | done:0e29dbd8 | js/point.mjs's scrollerOf returns the outermost scrollable ancestor, not the nearest, so sync scrolls the wrong containing pane | js/point.mjs, test/point.mjs |
| ch322 | core | a1 | done:519cf4b5 | Loc.make's needsDotExpand() has no caller: prepDir's guard was deleted with normalize, so the method is a surface nothing can reach | js/loc.mjs, test/loc.mjs |
| ch323 | core | a2 | done:06730f74 | a reversed WodeRange answers its accessors differently depending on read order: text and remove call order(), start/end/startBep/endBep/contains do not | js/wode-range.mjs, test/wode-range.mjs |
| ch324 | core | a3 | done:2a409394 | a shared file watch tells only the buffer that opened it: WodeWatch keeps one listener closing over the first buf, so the second buffer for the same path never learns the file changed on disk | js/wode-watch.mjs, test/watch.mjs |
| ch325 | core | a1 | done:6a028f04 | closing a directory buffer before main's watch reply lands leaves the watch running: Dir.watch records itself only in the reply, so stopWatching finds nothing to stop | js/dir.mjs, test/dir-watch.mjs |
| mh8 | man | a1 | done:b2cc7d0f | a man page that names an Object.prototype property as a string or register prints a function, and \*[constructor] crashes the parse | js/man-parse.mjs, test/man-parse.mjs |
| ch326 | core | a2 | done:09d4d78f | WodeView's per-view focus callback is never registered: _viewInit calls vonFocus(onFocus) with no view, so ev_onFocus is undefined and the editor's own focus path (Pane.focusView) is dead | js/wode-view.mjs, test/wode-view-e2e.mjs |
| mh9 | man | a1 | done:bfc702a2 | the man audit answers an Object.prototype name as known: \\*[constructor] is never reported unresolved though the parser refuses the page, and macroClass('constructor') returns a function | js/man-roff.mjs, test/man-roff.mjs |
| ch327 | core | a1 | done:f16e96b4 | the checkboxes in the Code "Open session in..." dialog should be under the question and buttons | js/prompt.mjs, css/bred.css, test/prompt-nest.mjs |
| ch328 | core | a1 | done:96dd1ce8 | a place added from init.js never appears in the Places menu: Menu.open only toggles a class and never refreshes the list Menu.make filled once | js/menu.mjs, test/places-menu.mjs |
| ch329 | core | a1 | done:8379405e | rich headings 5 and 6 render at body-text size: the ladder stops at h4 but the parser takes six depths | ext/rich/rich.css, ext/rich/rich.mjs, test/rich.mjs |
| ch330 | code | a1 | done:a50d7b07 | ext/code registers Pane.onSetBuf with no handle, so unloading the extension leaves its callback firing for every buffer shown | ext/code/code.mjs, test/ext-free.mjs |
| ch331 | core | a2 | done:e14bfa26 | test/buf-exports.mjs counts test/ as a caller population, so an export whose only caller is its own test passes the 'has a caller' rule: Buf.after and Buf.map are both test-only | js/Buf.mjs, test/buf-exports.mjs, test/buf-ring.mjs, test/buf-make.mjs |
| ch332 | core | a1 | done:42f83933 | a new tab ignores which right panes the current tab has collapsed: it asks only about framesRight[0] | js/tab.mjs, test/tab-frames.mjs |
| ch333 | core | a2 | done:eb1f5b31 | the export-surface rule counts test/ as a caller, so js/opt.mjs's forEach and map read as live while nothing in the app names them | js/opt.mjs, test/opt-exports.mjs, test/opt.mjs |
| ch334 | code | a1 | done:07b768cb | a GFM task list item's checkbox is drawn nowhere: rich.mjs renders a list item's tokens and drops token.task/token.checked, so '- [x] done' and '- [ ] done' both read 'done' | ext/rich/rich.mjs, ext/rich/rich.css, test/rich.mjs |
| ch335 | code | a1 | done:5ed4df05 | ext/code/subagent.mjs exports all(), which nothing in the app calls: the only Subagent.all uses outside the module are in test/code-events.mjs, so the export exists to be a test hook while every real caller is inside the module | ext/code/subagent.mjs, test/subagent-exports.mjs, test/code-events.mjs |
| ch336 | core | a1 | done:27c82ed5 | js/vc.mjs and js/ed.mjs export six names nothing outside the module can reach: initStash, initHub, initCommit, initEqual, emRevert and addCTags are written as exports but the only readers are inside their own file | js/vc.mjs, js/ed.mjs, test/module-exports.mjs |
| ch338 | core | a1 | done:9a278331 | 'pane close' on the only pane of a side column retracts the element but never tells the profile, hands the width to frame1, or hides the separators | js/bred.mjs, test/pane-close-frames.mjs |
| ch339 | core | a2 | done:4a4c096c | Files.md documents 12 functions no module in the tree declares: makeScratch, patchModeKey (3 sections), print, makePos, clearBuf, Tab.every, Mess.echo, defined, applyHunkTooPrecise and stringIsKnown/registerIsKnown | Files.md, test/files-doc.mjs |
| ch340 | core | a1 | done:ed44f073 | test/module-exports.mjs only reads the 'export' line form, so the 'export { ... }' block hides dead exports: bepGtEq, bepToPos and tokenRe are exported from js/ed.mjs and named by nothing outside it | js/ed.mjs, test/module-exports.mjs |
| ch341 | core | a1 | done:77bcfbb9 | js/main-profile.mjs exports onSave, which nothing can reach since th22 removed its profile.save channel, and exports initHist, which is only called from init | js/main-profile.mjs, test/main-profile.mjs |
| ch342 | core | a2 | done:5de64e6c | js/shell.mjs exports seven names nothing outside the module can reach: divW, nextCh, rerun, initJs, initShell, reErr and reFile | js/shell.mjs, test/module-exports.mjs |
| ch343 | core | a1 | done:49e5d274 | css/bred.css declares 'left' twice in one block, so the first value can never apply and the comment above it names a value nothing uses | css/bred.css, test/css-dup.mjs |
| ch344 | code | a3 | done:c8f094b4 | ext/code/ui.mjs exports five names nothing outside the module can reach: appendOut, laneModelText, subagentFilter, chunkThink and finalizeText | ext/code/ui.mjs, test/code-ui-exports.mjs |
| ch345 | core | a1 | done:c27a6c03 | js/man-parse.mjs's predefinedStrings literal names 'Aq' twice, so the second entry is dead | js/man-parse.mjs, test/js-dup-keys.mjs |
| ch346 | core | a2 | done:aa204ef5 | js/bred.mjs exports four names nothing outside the module names: initTest, initRecent, initShared and perf are each called only from its own start path | js/bred.mjs, test/module-exports.mjs |
| ch347 | core | a3 | done:807bb299 | js/about.mjs exports two names nothing outside the module names: initDescribeKey and initDescribeCmd are each called only from its own init | js/about.mjs, test/module-exports.mjs |
| ch348 | core | a1 | done:639bbbd5 | js/dir-ops.mjs exports three names nothing outside the module names: edit, editIfSupported and touch are each registered with Cmd.add from its own init | js/dir-ops.mjs, test/module-exports.mjs |
| ch349 | core | a3 | done:ba2f1ec1 | js/wode.mjs exports two names nothing outside the module names: 'version' returns the vendored CodeMirror version and no reader exists, and 'bepVisible' is used only inside the module | js/wode.mjs, test/wode-exports.mjs |
| mh11 | man | a2 | done:bb8bd207 | js/man-char.mjs exports charByNumber and js/opt-util.mjs exports d, and neither is named anywhere outside its own file | js/man-char.mjs, js/opt-util.mjs, test/module-exports.mjs |
| ch350 | core | a1 | done:11a59817 | js/Em.mjs, js/cut.mjs and js/mode.mjs each export one name nothing outside the module can reach: reset, shared and checkKey | js/Em.mjs, js/cut.mjs, js/mode.mjs, test/module-exports.mjs |
| ch351 | core | a2 | done:cde26982 | js/main-code-search.mjs exports openStore, which nothing outside the module can reach: its only caller is search in the same file | js/main-code-search.mjs, test/main-code-search-exports.mjs |
| ch352 | core | a1 | done:be6b7841 | the export-surface rule reads only .mjs, so js/theme-solarized.js -- a real ES module with exports -- is invisible to it, and toX there is exported with no caller | js/theme-solarized.js, test/module-exports.mjs |
| ch354 | core | a2 | done:023ff711 | js/wode-view.mjs exports vonFocus and voffFocus, which nothing outside the module names: both are called only from the module's own init | js/wode-view.mjs, test/wode-view-exports.mjs |
| ch355 | core | a1 | done:d24e8159 | ext/step/step.mjs builds the webview preload from a root preload.js that has not existed since f41faafb moved it to js/preload.js | ext/step/step.mjs, test/step-dom.mjs |
| ch357 | core | a3 | done:f120337d | three names in js/ and ext/ are referenced only from a branch that cannot run: ext/core/lang.mjs's autocompleteTags behind '0 && (autocomplete = autocompleteTags)', js/wode-view.mjs's ensureCursorVisible behind 'if (0)', and js/main-browse.mjs's imported U behind '0 && U.arrRm1(...)' | ext/core/lang.mjs, js/wode-view.mjs, js/main-browse.mjs, test/dead-branch-exports.mjs |
| ch358 | core | a1 | done:327e41c2 | js/wode-decor.mjs exports markFromDec and makeDecorator, which nothing outside the module names; ch350 excused makeDecorator with a re-export that does not exist | js/wode-decor.mjs, test/wode-decor-exports.mjs |
| ch359 | core | a1 | done:58076aeb | js/wode-lang-ini.mjs exports ini(), a getter for the module's language that nothing anywhere names | js/wode-lang-ini.mjs, test/wode-lang-ini-exports.mjs |
| ch360 | core | a1 | done:0d640a8a | js/ext.mjs exports unload, which nothing outside the module names: the test/module-exports.mjs rule has never covered js/ext.mjs | js/ext.mjs, test/module-exports.mjs |
| ch361 | code | a1 | done:8339585a | ext/code/util.mjs exports outBox, which nothing outside the module names: eachOut is its only caller | ext/code/util.mjs, test/code-util-exports.mjs |
| ch362 | core | a1 | done:2f7a404b | removing an extension leaves the menu entries its init() added: Menu.add appends to Menu.make's spec and nothing removes it, so a removed extension keeps a dead Help row and a re-add duplicates it | js/menu.mjs, js/Menu.mjs, ext/samples/samples.mjs, test/menu-remove.mjs |
| ch363 | code | a2 | done:b4548ebc | ext/code/code.mjs exports laneTab, which nothing outside the module names: the 'code lane tab' command is its only caller | ext/code/code.mjs, test/code-code-exports.mjs |
| ch365 | core | a3 | done:91ab05ed | css/bred.css dresses .filter-clr-emph, a class no source writes; the css test's filter-clr- exemption conflates the class with the --filter-clr-* custom property and hides it | css/bred.css, test/bred-css.mjs |
| ch366 | core | a1 | done:b76188e8 | five extension exports are named only inside their own module: ascii's make, hex's open, minimap's overCap and syntax-tree's isTree and make are dead surface | ext/ascii/ascii.mjs, ext/hex/hex.mjs, ext/minimap/minimap.mjs, ext/syntax-tree/syntax-tree.mjs, test/extension-exports.mjs |
| th49 | tooling | a3 | done:f62fe55a | five exports of bin/loop-subagent.mjs are named only inside their own module: childPrefix, authHeaders, parent, modelRef and watch say 'reach in' and nothing does | bin/loop-subagent.mjs, test/module-exports.mjs |

<!-- /loop:queue -->
