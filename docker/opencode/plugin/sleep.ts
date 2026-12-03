import { Plugin } from "@opencode/plugin"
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
    await ctx.tool.transform((tools) => {
      tools.add({
        name: "sleep",
        description,
        input: Input,
        options: { codemode: false },
        execute: async (input, context) => {
          const totalMs = Math.round(input.seconds * 1000)
          const startedAt = Date.now()
          let interrupted = false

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

            await pause(Math.min(1000, remaining), context.signal)
            if (context.signal.aborted) {
              interrupted = true
              break
            }
          }

          const elapsedMs = Math.min(totalMs, Date.now() - startedAt)

          return {
            content: interrupted
              ? "Sleep interrupted after " + Math.floor(elapsedMs / 1000) + "s"
              : "Slept " + input.seconds + "s",
            metadata: { totalMs, elapsedMs, interrupted },
          }
        },
      })
    })
  },
})
