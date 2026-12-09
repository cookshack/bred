import { Plugin, Rpc } from "@opencode/plugin"
import { Schema } from "effect"

// Waiting gets a tool of its own instead of `shell: sleep N`, so the client has
// a call to draw: the line says how long the wait is, and the metadata it
// publishes once a second carries the time left for the countdown and its bar.
// Any length is allowed — the caller asked for exactly this many seconds — and
// the signal ends the wait early when the turn is stopped.
const Input = Schema.Struct({
  seconds: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)).annotate({
    description: "How long to wait, in seconds. Any positive whole number.",
  }),
  reason: Schema.optionalKey(Schema.String).annotate({
    description: "Short label shown beside the countdown, such as the run being waited for. Keep it to one line.",
  }),
})

const description = [
  "Wait for a number of seconds.",
  "Use this instead of running `sleep` in the shell: the client shows the time left while it runs.",
  "Only sleep when waiting is the next step; do not use it to poll for work that will notify you.",
].join(" ")

// The client's stop control ends one wait early. The turn's own stop cannot say
// that: it is all-or-nothing, and it settles the call as interrupted. This RPC
// is the other answer — the wait ends and the call settles completed, so the
// turn carries on, while the result says the user ended it. The handler trips
// the gate the call registered under its own id.
const Stop = Rpc.define({
  id: "sleep",
  methods: {
    stop: {
      input: Schema.toStandardSchemaV1(Schema.Struct({ callID: Schema.String })),
      output: Schema.toStandardSchemaV1(Schema.Struct({ stopped: Schema.Boolean })),
    },
  },
  events: {},
})

// A duration as the client's line states it: `2m`, `1m 30s`, `45s`. The client
// has the same rule for the wait it draws.
function fmtDuration
(ms: number) {
  let secs, h, m, s

  secs = Math.max(0, Math.round(ms / 1000))
  h = Math.floor(secs / 3600)
  m = Math.floor((secs % 3600) / 60)
  s = secs % 60
  if (h > 0)
    return h + "h" + (m > 0 ? " " + m + "m" : "")
  if (m > 0)
    return m + "m" + (s > 0 ? " " + s + "s" : "")
  return s + "s"
}

function pause
(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    let timer: ReturnType<typeof setTimeout>

    function done
    () {
      clearTimeout(timer)
      signal.removeEventListener("abort", done)
      resolve()
    }

    if (signal.aborted) {
      resolve()
      return
    }

    timer = setTimeout(done, ms)
    signal.addEventListener("abort", done, { once: true })
  })
}

export default Plugin.define({
  id: "sleep",
  setup: async (ctx) => {
    let stops: Map<string, () => void>

    stops = new Map()
    await ctx.rpc.register(Stop, {
      // Async on purpose: the promise adapter wraps a handler in
      // `Effect.tryPromise`, which calls `.then` on the result. A plain object
      // dies there, and the call reaches the client as "RPC call failed".
      stop: async (input) => {
        let stop

        stop = stops.get(input.callID)
        if (stop)
          stop()
        return { stopped: Boolean(stop) }
      },
    })
    await ctx.tool.transform((tools) => {
      tools.add({
        name: "sleep",
        description,
        input: Input,
        options: { codemode: false },
        execute: async (input, context) => {
          const totalMs = Math.round(input.seconds * 1000)
          const startedAt = Date.now()
          // The wait ends early two ways, and they are not the same: the turn
          // being stopped, and the client's stop control. The second settles the
          // call completed so the turn carries on, and the result names the user.
          const stop = new AbortController()
          const signal = AbortSignal.any([ context.signal, stop.signal ])
          let interrupted = false
          let stopped = false

          stops.set(context.id, () => stop.abort())

          try {
            // Report before the first second so the line shows the countdown at
            // once, then after each second so it stays honest.
            for (;;) {
              const remaining = totalMs - (Date.now() - startedAt)

              await context.progress({ totalMs, remainingMs: Math.max(0, remaining) })
              if (remaining <= 0)
                break
              if (context.signal.aborted) {
                interrupted = true
                break
              }
              if (stop.signal.aborted) {
                stopped = true
                break
              }

              await pause(Math.min(1000, remaining), signal)
              if (context.signal.aborted) {
                interrupted = true
                break
              }
              if (stop.signal.aborted) {
                stopped = true
                break
              }
            }
          }
          finally {
            stops.delete(context.id)
          }

          const elapsedMs = Math.min(totalMs, Date.now() - startedAt)

          return {
            content: interrupted
              ? "Sleep interrupted after " + Math.floor(elapsedMs / 1000) + "s"
              : stopped
                ? "The user stopped this sleep after " + fmtDuration(elapsedMs) + " of " + fmtDuration(totalMs) +
                  ", so the wait did not finish. This was the user's choice, not a tool failure; continue with the next step."
                : "Slept " + input.seconds + "s",
            metadata: { totalMs, elapsedMs, interrupted, stopped },
          }
        },
      })
    })
  },
})
