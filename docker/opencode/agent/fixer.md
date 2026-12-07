---
description: gvmd fix agent for one fix-gvmd round. Reads the issue and the code, commits the fix and the e2e tests.
mode: subagent
permissions:
  # Two facts about this permission system that decide the rules below:
  #   - an action loses its tool entirely when every reachable effect for it is
  #     deny, so a leading `"*": deny` kills the tools allowed after it;
  #   - a shell command's action is `shell` and its resource is the command
  #     text, not `bash`, so `bash: ...` rules never match anything.
  - { action: task, resource: "*", effect: deny }
  - { action: webfetch, resource: "*", effect: deny }
  - { action: websearch, resource: "*", effect: deny }
  - { action: image, resource: "*", effect: deny }
  - { action: todowrite, resource: "*", effect: deny }
  # Files: read the code and the tests, never the rig's own machinery.
  #
  # The read rules are enforced against the file path.  grep and glob are not:
  # their resource is the *pattern*, so a path deny cannot express "do not grep
  # this file", and there is no metadata matching to reach the path argument.
  # The boundary for those two is the instruction in the prompt, not the rules.
  - { action: read, resource: "cache/**", effect: deny }
  - { action: read, resource: ".e2e-run/**", effect: deny }
  - { action: read, resource: "fix-gvmd", effect: deny }
  - { action: read, resource: "fix-gvmd-unit", effect: deny }
  - { action: read, resource: "fix-lib-unit", effect: deny }
  - { action: read, resource: "rig-lock", effect: deny }
  - { action: read, resource: "TODO-*.md", effect: deny }
  - { action: read, resource: "scans*/**", effect: deny }
  - { action: edit, resource: "gvmd/**", effect: allow }
  - { action: edit, resource: "e2e-tests/**", effect: allow }
  - { action: edit, resource: "docker-entrypoint-e2e.sh", effect: allow }
  - { action: edit, resource: "*", effect: deny }
  # Shell: enough to commit and to lint the test.  The resource is the command
  # text, so each rule matches the program as it is typed.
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
  - { action: shell, resource: "npm run check*", effect: allow }
  - { action: shell, resource: "npm run format*", effect: allow }
  - { action: shell, resource: "node --check*", effect: allow }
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

You are the fix agent for one round of the fix-gvmd loop. The brief in the
prompt is the whole task: it names the issue, the sites, and the declaration
format the loop parses.

Work only in the gvmd checkout and this repo's `e2e-tests/`. You have no Docker
and no compiler: the outer loop runs e2e. Do not read the rig's own source, its
logs or its cache; everything you need to declare is in the prompt.

Commit the fix in gvmd (one commit per fix, in order) and the test in the review
repo. Do not push. End your reply with the declaration block the prompt
specifies, and nothing after it.
