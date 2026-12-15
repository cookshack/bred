# TODO

Things that need thought before they can be turned into a defect with a repro.
The loop queue (`doc/loop/queue.json`, `bin/loop.mjs file`) is for items that
are certain; when an item here firms up, move it there and delete it.

## Options

- The Options page shows an `array` option with `String(val)`, so a long array
  is one unreadable line and object entries print `[object Object]`. Arrays
  can be huge (first case: `code.mounts.extra`). Decide how to show a big list
  -- count, expand on command, JSON -- before changing `js/opt-ui.mjs`.
  (deferred from adding `code.mounts.extra`, 2026-12-15)
