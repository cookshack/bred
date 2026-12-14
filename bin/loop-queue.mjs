// The loop's queue: one JSON record per item, the source of truth for what
// is ready, what is running and what is done.
//
// Imported by bin/loop.mjs (the CLI) and test/loop-state.mjs. Pure except
// load/save: no git, no agent, no filesystem beyond the one file.
//
// Interface:
//   load(file), save(file, queue)             schema 1, atomic write
//   pick(queue, { n, dirty, hot })            -> { picked, skipped }
//   ready(queue)                              -> [ item ]
//   report(queue)                             -> markdown tables
//   finish(queue, id, hash), mark(queue, id, status)
//   check(queue)                              -> [ problem ]
//   rows(queue)                               -> { ready, next, triage, done }
//
// An item is { id, lane, status, title, files, exclusive?, proof?, doneHash?,
// notes?, note?, repro?, area?, type?, source? }. `note` is one paragraph from
// the worker that did it; `notes` is the row's accumulated record. `files` is the whole ownership set; `exclusive` names a path that
// only one picked item may touch even when the two file lists differ (the
// parser file is the reason it exists). Done rows keep `files`, so the merge
// gate can diff against what the item was allowed to own.
import Fs from 'node:fs'
import Path from 'node:path'

let schema, statuses, types, sources

schema = 1
statuses = [ 'ready', 'in-round', 'next', 'triage', 'done', 'retired' ]
types = [ 'fix', 'triage', 'verify', 'measure', 'hunt', 'infra' ]
sources = [ 'measure', 'lane', 'triage', 'hunt', 'human', 'try' ]

export
function empty
() {
  return { schema, items: [] }
}

export
function load
(file) {
  let queue

  queue = JSON.parse(Fs.readFileSync(file, 'utf8'))
  if (queue.schema == schema) {
    if (Array.isArray(queue.items) == 0)
      queue.items = []
    // `run` was the clock until it moved to the loop's own untracked state
    // (bin/loop-clock.mjs). Dropping it here means a queue written by the old
    // tool loses its stale clock on the next save instead of carrying a second,
    // contradicting one.
    delete queue.run
    return queue
  }
  throw new Error('queue schema ' + queue.schema + ', expected ' + schema)
}

// Write next to the file and rename, so a killed writer leaves the old queue
// rather than half of a new one.
export
function save
(file, queue) {
  let tmp

  tmp = file + '.tmp'
  Fs.mkdirSync(Path.dirname(file), { recursive: true })
  Fs.writeFileSync(tmp, JSON.stringify(queue, null, 2) + '\n')
  Fs.renameSync(tmp, file)
}

function itemOf
(queue, id) {
  return queue.items.find(item => item.id == id)
}

function touches
(item, paths) {
  let own

  own = item.files.concat(item.exclusive || [])
  return own.some(file => paths.some(other => file == other))
}

// Ready items whose files are free: disjoint from each other, from the dirty
// tree and from the files another agent touched recently. `skipped` says why,
// so the caller can print it instead of wondering.
//
// `lanes` is the set of lanes a worker can be handed right now. Without it every
// lane is assumed dispatchable, which is right for `round` (it takes a whole
// set) but wrong for `pick --claim`, where one lane is one worktree and one
// worker. Passing it is what makes the overlap test honest: a row on a lane that
// is claimed, dirty, or already carrying this pick's item cannot be dispatched,
// so it must not reserve its files. Letting it do so hides the same file's work
// on a free lane -- `pick --claim` then exits 2 with a ready row on an idle lane,
// the starvation this rig exists to remove. `laneWhy` carries the reason each
// unavailable lane was refused, so the skip line names it.
//
// Which statuses a worker may take. `ready` has its red test already; `triage`
// does not, and taking one means writing the test before the fix -- which is the
// job that turns a symptom into an item, and without it a queue of triage rows
// is a queue of blockers. `triage: 1` opts in; it is off by default so `pick`
// stays a "there is finished work" signal for anything that wants one.
//
// `next` is open to the same opt-in because it is where a row that is blocked on
// a proof waits, and a proof is exactly what a triage worker writes. A
// withdrawal is `retired`, which is never in `open`; the `isRetracted` check
// below still matters for a hand-edited row or a queue written before the status
// existed, where the marker is only in the field or the notes.
//
// `landed` is the ids that `doc/loop/merges.jsonl` already records. A merge is
// landed and logged before the queue is derived from it, so between the two the
// row still reads `ready`, and `pick` -- which reads the queue -- would hand it
// out again. Worse than wasted work: the row still reserves its files, so it
// hides every other row that shares them (p59's `js/man-parse.mjs` starved a1
// for a whole run). A logged merge is not a candidate for either, whatever the
// queue says, until `settle` catches the row up.
export
function pick
(queue, opts) {
  let n, dirty, hot, area, open, landed, picked, skipped, taken, lanes, laneWhy, lanesTaken

  opts = opts || {}
  n = opts.n == undefined ? 3 : opts.n
  dirty = opts.dirty || []
  hot = opts.hot || []
  area = opts.area
  open = opts.triage ? [ 'ready', 'triage', 'next' ] : [ 'ready' ]
  landed = opts.landed || []
  lanes = opts.lanes
  laneWhy = opts.laneWhy || {}
  picked = []
  skipped = []
  taken = []
  lanesTaken = []

  queue.items.forEach(item => {
                        let lane

                        if ((open.includes(item.status) == 0) || ((area == undefined || item.area == area) == 0))
                          return
                        lane = laneOf(item)
                        if (isRetracted(item))
                          skipped.push({ id: item.id, why: 'retracted' })
                        // A row with no file set cannot be gated: `file` refuses to
                        // create one, `check` reports it and `merge` can only park
                        // it. It is not work, so it heads the chain below instead
                        // of pushing a note and falling through to be picked. The
                        // list is read defensively because a helper's proposal or
                        // a hand-edited queue can leave `files` off, and `pick`
                        // runs before `check` does.
                        else if ((Array.isArray(item.files) == 0) || (item.files.length == 0))
                          skipped.push({ id: item.id, why: 'no files' })
                        else if (landed.includes(item.id))
                          skipped.push({ id: item.id, why: 'landed' })
                        else if (lanes && (lanes.includes(lane) == 0))
                          skipped.push({ id: item.id, why: 'lane ' + lane + ': ' + (laneWhy[ lane ] || 'unavailable') })
                        else if (lanes && lanesTaken.includes(lane))
                          skipped.push({ id: item.id, why: 'lane ' + lane + ' already taken by this pick' })
                        else if (touches(item, dirty))
                          skipped.push({ id: item.id, why: 'dirty' })
                        else if (touches(item, hot))
                          skipped.push({ id: item.id, why: 'hot' })
                        else if (touches(item, taken))
                          skipped.push({ id: item.id, why: 'overlap' })
                        else if (picked.length < n) {
                          picked.push(item)
                          taken = taken.concat(item.files, item.exclusive || [])
                          lanesTaken.push(lane)
                        }
                      })
  return { picked, skipped }
}

// A withdrawal the queue keeps for its reason but no worker may take. The
// status is `retired`, and the older spellings are still read: `retract` used to
// leave the row `next` and mark it with the `retracted` field, before that with a
// `RETRACTED` marker at the front of its notes. The marker is anchored on
// purpose: a live row's note may talk about a retraction without becoming one.
//
// The three spellings exist because the status alone did not say it. `next` is
// also where a row blocked on a proof waits, so every reader had to ask this
// function, and the generated view did not: 40 dead rows rendered as `Backlog`
// while `status` counted them retired.
export
function isRetracted
(item) {
  return ((item.status == 'retired') || item.retracted ||
          /^\s*RETRACTED\b/i.test(item.notes || '')) ? 1 : 0
}

// The lane a row is dispatched on. A row with no lane is on a1, which is the
// default `file` gives a report, so the queue and the picker agree on it.
function laneOf
(item) {
  return item.lane || 'a1'
}

export
function finish
(queue, id, hash) {
  let item

  item = itemOf(queue, id)
  if (item == undefined)
    throw new Error('no queue item ' + id)
  item.status = 'done'
  item.doneHash = hash
  return item
}

export
function mark
(queue, id, status) {
  let item

  item = itemOf(queue, id)
  if (item == undefined)
    throw new Error('no queue item ' + id)
  item.status = status
  return item
}

// The things a stale or hand-edited queue gets wrong. `load` and `save` cannot
// catch these: a duplicate id parses fine and only bites at claim time.
export
function check
(queue) {
  let problems, ids, names, i

  problems = []
  ids = []
  if (queue.schema == schema)
    queue.items.forEach(item => {
                          if (ids.includes(item.id))
                            problems.push(item.id + ': duplicate id')
                          ids.push(item.id)
                          if (statuses.includes(item.status) == 0)
                            problems.push(item.id + ': unknown status ' + item.status)
                          // A retirement without its reason is a row nobody can
                          // judge later: the reason is the whole record, and
                          // `retract` is the only thing that writes the status.
                          if ((item.status == 'retired') &&
                              (String(item.retracted || '').trim().length == 0) &&
                              (/^\s*RETRACTED\b/i.test(item.notes || '') == 0))
                            problems.push(item.id + ': retired without a reason')
                          if (item.area == undefined || String(item.area).length == 0)
                            problems.push(item.id + ': no area')
                          if (types.includes(item.type || 'fix') == 0)
                            problems.push(item.id + ': unknown type ' + item.type)
                          if (item.source && sources.includes(item.source) == 0)
                            problems.push(item.id + ': unknown source ' + item.source)
                          if (item.repro && (typeof item.repro == 'string') == 0)
                            problems.push(item.id + ': repro is not a string')
                          // A try row's repro is its link to the TRY.md entry it
                          // came from, and `try` reads it back to answer "filed
                          // already" -- a row that lost the text is a duplicate
                          // waiting to be filed on the next idle worker.
                          if (item.source == 'try' && (/^try: /i.test(item.repro || '') == 0))
                            problems.push(item.id + ': a try row\'s repro must name its entry as "try: ..."')
                          if (item.status == 'done' && item.doneHash == undefined)
                            problems.push(item.id + ': done without a hash')
                          if (item.status == 'done')
                            return
                          // `files` is read defensively because a helper's
                          // proposal or a hand-edited queue can leave it off, or
                          // leave it as a bare string, and this scan runs before
                          // anyone else notices. Guarding the shape and then
                          // dereferencing it anyway is how this threw TypeError
                          // out of `check`: a validator that dies on the queue it
                          // was asked to validate, reporting none of the rest.
                          if (Array.isArray(item.files) == 0 || item.files.length == 0) {
                            problems.push(item.id + ': no files')
                            return
                          }
                          item.files.forEach(file => {
                                               if (file.startsWith('/'))
                                                 problems.push(item.id + ': absolute file ' + file)
                                             })
                        })

  else
    problems.push('schema ' + queue.schema + ', expected ' + schema)

  names = Object.keys(queue.measures || {})
  i = 0

  while (i < names.length) {
    let area, measure

    area = names[ i ]
    measure = queue.measures[ area ]
    if ((measure == undefined) || ((typeof measure == 'object') == 0))
      problems.push('measure ' + area + ': not an object')
    else if ((measure.budget == undefined) || (String(measure.population || '').length == 0))
      problems.push('measure ' + area + ': needs a budget and a population')
    i += 1
  }

  return problems
}

export
function rows
(queue) {
  let out

  out = { ready: [], next: [], triage: [], done: [] }
  queue.items.forEach(item => {
                        if (out[item.status] == undefined)
                          out[item.status] = []
                        out[item.status].push(item)
                      })
  return out
}

export
function ready
(queue) {
  return queue.items.filter(item => item.status == 'ready')
}

function escapeCell
(text) {
  return String(text).replace(/\|/g, '\\|')
}

// The markdown view of the queue, generated so the table and the json cannot
// disagree. Done rows print their hash, which is the cross-check against git.
export
function report
(queue) {
  let groups, out

  groups = [ [ 'ready', 'Ready' ], [ 'in-round', 'In round' ], [ 'next', 'Backlog' ],
             [ 'triage', 'Triage' ], [ 'done', 'Done' ], [ 'retired', 'Retired' ] ]
  out = []
  groups.forEach(group => {
                   let items

                   // The group is the status the row is read as, not always the
                   // status it stores: a withdrawal is `retired` however it was
                   // spelled, and a landed row is `done` even if a later
                   // withdrawal note sits on it. Grouping by the raw field put
                   // the retired rows in Backlog, which reads as supply.
                   items = queue.items.filter(item => keyOf(item) == group[0])
                   if (items.length == 0)
                     return
                   out.push('## ' + group[1])
                   out.push('')
                   out.push('| id | area | lane | status | title | files |')
                   out.push('|----|------|------|--------|-------|-------|')
                   items.forEach(item => {
                                   let status

                                   status = item.status == 'done' && item.doneHash ? 'done:' + item.doneHash : keyOf(item)
                                   out.push('| ' + [ item.id, item.area || 'man', item.lane, status,
                                                     item.title,
                                                     (item.files || []).join(', ') ].map(escapeCell).join(' | ') + ' |')
                                 })
                   out.push('')
                 })
  return out.join('\n').trimEnd() + '\n'
}

// The status a row is read as. One place, because `status`'s counts, this view
// and `openWork` have to agree about a row: a landed row is done, a withdrawal is
// retired, and only then does the stored status speak.
export
function keyOf
(item) {
  if (item.status == 'done')
    return 'done'
  return isRetracted(item) ? 'retired' : item.status
}
