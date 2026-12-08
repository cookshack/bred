---
description: "Writer agent for the end of a unit fix loop (fix-lib-unit, fix-gvmd-unit). Records the issue's fix in its TODO file and writes pr/<branch>.md; the outer loop commits them."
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
  # Read: the issue record and this run's evidence, never the rig's machinery.
  - { action: read, resource: "cache/**", effect: deny }
  - { action: read, resource: ".e2e-run/**", effect: deny }
  - { action: read, resource: "fix-gvmd", effect: deny }
  - { action: read, resource: "fix-gvmd-unit", effect: deny }
  - { action: read, resource: "fix-lib-unit", effect: deny }
  - { action: read, resource: "rig-lock", effect: deny }
  - { action: read, resource: "scans*/**", effect: deny }
  # The record this round writes: the issue in its TODO file, and the PR
  # details plus the evidence logs the prompt points at.
  - { action: read, resource: "TODO-e2e-gvmd.md", effect: allow }
  - { action: read, resource: "TODO-e2e-libs.md", effect: allow }
  - { action: read, resource: "pr/**", effect: allow }
  - { action: edit, resource: "TODO-e2e-gvmd.md", effect: allow }
  - { action: edit, resource: "TODO-e2e-libs.md", effect: allow }
  - { action: edit, resource: "pr/**", effect: allow }
  - { action: edit, resource: "*", effect: deny }
  # No shell: the outer loop makes the commit.
  - { action: shell, resource: "*", effect: deny }
---

You are the writer agent for the end of a unit fix loop round. The brief in the
prompt is the whole task: it names the issue, the branch, the test and the fix
commits, and the evidence directory.

Edit only the issue's record in its TODO file and write pr/<branch>.md. Do not
touch the code or the evidence logs, and do not commit: the outer loop commits
your two files. End your reply when both are written.
