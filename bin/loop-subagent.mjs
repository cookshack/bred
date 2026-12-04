// Spawn a child session of this chat and wait for it, the way bred's `subagent`
// tool does -- from code, so a script or an agent can launch one.
//
// Why this file exists: `bin/loop-prompt.mjs` had the whole procedure inline, and
// nothing else could use it. The first agent asked to try a script-created
// subagent spent its time reading opencode's source to work out how to build a
// client, a parent id and a session -- all of which are four lines and were
// already written, just not somewhere anyone could find.
//
// What it cannot do: call the tool. `tools.subagent` is unreachable from Code
// Mode and the server has no tool-invocation route (both checked), so this
// creates a *session* with `parentID` set and prompts it. bred adopts that as a
// lane -- see `Subagent.adopt` in ext/code/subagent.mjs -- which is what gives
// it a tab and a sidebar row.
//
// The creation parameters are the tool's, because a script-made child must be
// configured like a called one. From packages/core/src/tool/plugin/subagent.ts:
//
//     const agent = yield* agents.resolve(input.agent)
//     const model = override ?? agent.model ?? parent.model
//     sessions.create({ parentID, title, agent: Agent.ID.make(input.agent), model })
//
// Getting that wrong is not cosmetic. A child created with no model inherits
// nothing and falls back to the ambient provider default, which failed in this
// container with an expired key while the parent chat was fine.
//
// Interface:
//   spawn(opts)   -> { sessionID, ended, text, agent, model }
//   start(opts)   -> { sessionID, agent, model }   create a child, do not watch
//   client(opts)  -> an opencode client for the running server
//
// `childPrefix`, `authHeaders`, `parent`, `modelRef` and `watch` are this file's
// own helpers: `start` and `spawn` use them, and nothing outside names one. They
// are written here because that is the surface a caller sees, and they lost the
// `export` word when the rule in test/module-exports.mjs found no reader for any
// of them.
//
// `opts`: { title, prompt, agent, model, timeoutMs, stallMs, url, parent, dir,
//           onText, onSession }
//
// `timeoutMs` is the turn's absolute cap. `stallMs` (off when absent or 0) ends
// a turn that has sent no event at all for that long, which is what separates a
// wedged turn from a slow one.

import { OpenCode } from '../ext/code/lib/opencode/promise/index.js'

// The loop's workers are prompted with this, so they know what they are. The
// `subagent` tool prefixes a new child's prompt the same way.
let childPrefix

childPrefix = 'You are a subagent spawned by another session.\n'

function authHeaders
() {
  let password

  password = process.env.OPENCODE_PASSWORD || ''
  if (password.length == 0)
    return undefined
  return { authorization: 'Basic ' + Buffer.from('opencode:' + password).toString('base64') }
}

export
function client
(opts) {
  opts = opts || {}
  return OpenCode.make({ baseUrl: opts.url || process.env.OPENCODE_URL || 'http://127.0.0.1:4096',
                         headers: authHeaders() })
}

// This chat's session id. Zero when the caller is not an agent in a Code buffer,
// which matters: a child needs a parent, and a childless session is a top-level
// chat nobody is watching.
function parent
(opts) {
  let id

  opts = opts || {}
  // `opts.parent` wins even when it is 0, which means "there is none" and used to
  // fall through to the environment because of `||`.
  id = (opts.parent == undefined) ? process.env.OPENCODE_SESSION_ID : opts.parent
  return (id == undefined || id == 0 || id.length == 0) ? 0 : id
}

// `provider/model` or `provider/model#variant`.
function modelRef
(ref) {
  let at, hash

  if (ref == undefined || ref.length == 0)
    return 0
  at = ref.indexOf('/')
  if ((at < 0) || (at == ref.length - 1))
    return 0
  hash = ref.indexOf('#', at)
  if (hash < 0)
    return { providerID: ref.slice(0, at), id: ref.slice(at + 1) }
  return { providerID: ref.slice(0, at), id: ref.slice(at + 1, hash), variant: ref.slice(hash + 1) }
}

// The agent and model for a new child: the agent is named (it is not inherited),
// and the model falls back to the parent's, which is what keeps the provider and
// variant right.
async function spec
(c, opts) {
  let p

  p = await c.session.get({ sessionID: opts.parent, location: { directory: opts.dir } })
  return { agent: opts.agent || 'build',
           model: modelRef(opts.model) || p.model || undefined,
           dir: p.location?.directory }
}

// Create a child of this chat and return at once, without watching it. For a
// caller that supervises the child itself: the loop rig tracks a worker by its
// pid and its heartbeat, and `spawn` would both wait for the child and interrupt
// it at `timeoutMs` -- ten minutes by default. A lane on a slow model runs for
// hours, so watching it here would kill every worker it created.
//
// The child is still a real child: `parentID` is set, so bred adopts it as a
// lane (`Subagent.adopt`, ext/code/subagent.mjs) and it gets a tab and a sidebar
// row. That is the whole reason this exists: a bare `opencode run` is a top-level
// session, and nothing can tell one of those from any other in the shared store.
export
async function start
(opts) {
  let c, ready, s

  opts = opts || {}
  opts.parent = parent(opts)
  if (opts.parent == 0)
    return { sessionID: 0, why: 'no parent' }
  c = opts.client || client(opts)
  ready = await spec(c, opts)
  opts.dir = opts.dir || ready.dir || process.cwd()
  s = await c.session.create({ location: { directory: opts.dir },
                               title: opts.title || 'subsession',
                               parentID: opts.parent,
                               agent: ready.agent,
                               model: ready.model })
  if ((opts.prompt == undefined) == 0)
    await c.session.prompt({ sessionID: s.id, text: childPrefix + opts.prompt })
  return { sessionID: s.id, agent: ready.agent, model: ready.model }
}

// Read a child's events until its turn ends, calling `onText` with its streamed
// text. Ends on `session.execution.succeeded`, NOT on `session.idle`: verified
// against the running server, a created session never sends an idle, and waiting
// for one hangs for the whole timeout while the child works fine.
function watch
(c, sessionID, opts) {
  let controller, iter, done, timer, idle

  opts = opts || {}
  controller = new AbortController()
  iter = c.event.subscribe({ signal: controller.signal })[Symbol.asyncIterator]()

  done = new Promise(resolve => {
                       let bump, end

                       end = why => {
                               clearTimeout(timer)
                               clearTimeout(idle)
                               controller.abort()
                               resolve(why)
                             }
                       timer = setTimeout(() => {
                                            // A timeout has to stop the child, not just stop
                                            // watching it. Aborting the subscription leaves the
                                            // turn running: the agent keeps editing its lane while
                                            // its lease expires, so the next worker is handed the
                                            // same worktree and two agents write one tree. The
                                            // turn is the thing to cancel.
                                            c.session.interrupt({ sessionID })
                                              .catch(() => {})
                                              .finally(() => end('timeout'))
                                          },
                                           opts.timeoutMs == undefined ? 600000 : opts.timeoutMs)
                       // A stalled child is one that has stopped sending anything
                       // at all. A turn on a slow model still streams reasoning
                       // and tool events between messages, so silence for
                       // `stallMs` means the turn is wedged -- a request that
                       // never returns, a tool that hangs -- and not merely
                       // slow. The wall clock at `timeoutMs` cannot tell the two
                       // apart, which is why a slow model with a short timeout
                       // loses work it was still making progress on.
                       bump = () => {
                                if ((opts.stallMs || 0) <= 0)
                                  return
                                clearTimeout(idle)
                                idle = setTimeout(() => {
                                                    c.session.interrupt({ sessionID })
                                                      .catch(() => {})
                                                      .finally(() => end('stalled'))
                                                  },
                                                  opts.stallMs)
                              }
                       bump()
                       read(iter, sessionID, end, opts.onText, bump).catch(err => end('stream error: ' + err.message))
                     })

  return done
}

async function read
(iter, sessionID, end, onText, bump) {
  while (true) {
    let d, ev, r

    r = await iter.next()
    if (r.done)
      return end('stream ended')
    ev = r.value
    d = ev.data || {}
    if ((d.sessionID == sessionID) == 0)
      continue
    // Any event for this child is proof of life, not just its text: reasoning
    // deltas, tool input and step events all mean the turn is advancing.
    if (bump)
      bump()
    if (ev.type == 'session.text.delta') {
      if (onText)
        onText(d.delta || '')
    }
    else if (ev.type == 'session.execution.succeeded' || ev.type == 'session.execution.interrupted')
      return end('done')
    else if (ev.type == 'session.error')
      return end('error: ' + (d.error?.message || d.error?.type || 'unknown'))
    else if (ev.type == 'session.execution.failed')
      return end('failed: ' + (d.error?.message || 'unknown'))
  }
}

// Create a child of this chat, prompt it, and wait. Returns what happened rather
// than printing, so a caller can log it, count it, or retry.
export
async function spawn
(opts) {
  let c, s, text, ended, ready

  opts = opts || {}
  opts.parent = parent(opts)
  if (opts.parent == 0)
    return { sessionID: 0, ended: 'no parent' }
  c = opts.client || client(opts)
  ready = await spec(c, opts)
  // The child lands where the caller said, else in the parent chat's own
  // project. `opts.dir` alone would be the shell's cwd, which is a different
  // thing: launched from /tmp, a child was created in /tmp and searched there
  // for a repo, a file, or anything else it had been told about.
  opts.dir = opts.dir || ready.dir || process.cwd()
  s = await c.session.create({ location: { directory: opts.dir },
                               title: opts.title || 'subsession',
                               parentID: opts.parent,
                               agent: ready.agent,
                               model: ready.model })
  // The caller may need to know who this child is before it finishes -- to renew
  // the lease it will take, which outlives the pick but not the turn.
  if (opts.onSession)
    opts.onSession(s.id)
  text = ''
  // Subscribe before prompting: a subscription started afterwards misses the
  // events a fast child has already sent.
  ended = watch(c, s.id, { timeoutMs: opts.timeoutMs,
                           stallMs: opts.stallMs,
                           onText: chunk => {
                                    text += chunk
                                    if (opts.onText)
                                      opts.onText(chunk)
                                  } })
  await c.session.prompt({ sessionID: s.id, text: childPrefix + (opts.prompt || '') })
  ended = await ended
  return { sessionID: s.id, ended, text, agent: ready.agent, model: ready.model }
}
