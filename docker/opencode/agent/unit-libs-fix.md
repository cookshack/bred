---
description: "gvm-libs unit-rig fix agent for one fix-lib-unit round. Closes the declared sites in the production source, one commit per site; the outer loop runs the tests."
mode: subagent
permissions:
  # An action loses its tool entirely when every reachable effect for it is
  # deny, so a leading `"*": deny` would kill the tools allowed after it; this
  # is an ordered, last-match-wins list instead.
  - { action: task, resource: "*", effect: deny }
  - { action: webfetch, resource: "*", effect: deny }
  - { action: websearch, resource: "*", effect: deny }
  - { action: image, resource: "*", effect: deny }
  - { action: todowrite, resource: "*", effect: deny }
  # Files: read the code and the tests, never the rig's own machinery.  grep and
  # glob are not path-checked (their resource is the pattern), so the prompt
  # carries that boundary too.
  - { action: read, resource: "cache/**", effect: deny }
  - { action: read, resource: ".e2e-run/**", effect: deny }
  - { action: read, resource: "fix-gvmd", effect: deny }
  - { action: read, resource: "fix-gvmd-unit", effect: deny }
  - { action: read, resource: "fix-lib-unit", effect: deny }
  - { action: read, resource: "rig-lock", effect: deny }
  - { action: read, resource: "TODO-*.md", effect: deny }
  - { action: read, resource: "scans*/**", effect: deny }
  # The fix phase closes the declared sites in the production source; the tests
  # and their CMake wiring are already committed and must not move.
  - { action: edit, resource: "gvm-libs/**", effect: allow }
  - { action: edit, resource: "gvm-libs/**/*_tests.c", effect: deny }
  - { action: edit, resource: "gvm-libs/**/CMakeLists.txt", effect: deny }
  - { action: edit, resource: "*", effect: deny }
  # Shell: enough to commit and to format the changed source.  The resource is
  # the command text, so each rule matches the program as it is typed.
  # The first shell rule is a catch-all, so only the programs listed below
  # run: grep, sed, find and cd are refused and reading uses the file tools
  # (a command chained onto an allowed one is still the prompt's job).
  - { action: shell, resource: "*", effect: deny }
  - { action: shell, resource: "git add*", effect: allow }
  - { action: shell, resource: "git commit*", effect: allow }
  - { action: shell, resource: "git status*", effect: allow }
  - { action: shell, resource: "git diff*", effect: allow }
  - { action: shell, resource: "git log*", effect: allow }
  - { action: shell, resource: "git show*", effect: allow }
  - { action: shell, resource: "git -C * add*", effect: allow }
  - { action: shell, resource: "git -C * commit*", effect: allow }
  - { action: shell, resource: "git -C * status*", effect: allow }
  - { action: shell, resource: "git -C * diff*", effect: allow }
  - { action: shell, resource: "git -C * log*", effect: allow }
  - { action: shell, resource: "git -C * show*", effect: allow }
  - { action: shell, resource: "clang-format*", effect: allow }
  - { action: shell, resource: "git push*", effect: deny }
  - { action: shell, resource: "git fetch*", effect: deny }
  - { action: shell, resource: "git pull*", effect: deny }
  - { action: shell, resource: "git clone*", effect: deny }
  - { action: shell, resource: "git checkout*", effect: deny }
  - { action: shell, resource: "git reset*", effect: deny }
  - { action: shell, resource: "docker*", effect: deny }
  - { action: shell, resource: "make*", effect: deny }
  - { action: shell, resource: "curl*", effect: deny }
  - { action: shell, resource: "wget*", effect: deny }
  - { action: shell, resource: "ssh*", effect: deny }
---

You are the fix agent for one round of the fix-lib-unit loop. The brief in the
prompt is the whole task: it names the issue, the sites, and the declaration
format the loop parses.

Work only in the gvm-libs checkout. You have no Docker and no compiler: the
outer loop builds and runs the tests. Do not read the rig's own source, its logs
or its cache; everything you need is in the prompt.

Close one declared site per commit, in the declared order, and do not touch the
tests or CMakeLists.txt. Do not push. End your reply with the declaration block
the prompt specifies, and nothing after it.
