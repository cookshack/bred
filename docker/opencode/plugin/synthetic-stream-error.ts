import { Plugin } from "@opencode/plugin"
import { rewrite } from "./synthetic-stream-rewrite.mjs"

// Synthetic sometimes ends an SSE stream with a valid provider error in a shape
// opencode's OpenAI-compatible event schema rejects:
//
//   data: {"error":"Completion request failed. Please try again."}
//
// `error` is a string there; the schema only accepts an error object, so the
// frame fails to decode as InvalidProviderOutput with no classification, which
// is not retryable, and the turn dies even though the provider just asked us to
// try again.
//
// Rewrite that one field to the object form the schema expects. The normal
// provider-error classifier then sees "try again", reports ProviderInternal and
// the existing retry policy re-runs the step. Nothing else is touched: every
// other frame, and every other provider, is passed through byte for byte.
const PROVIDER = "synthetic"

export default Plugin.define({
  id: "synthetic-stream-error",
  setup: async (ctx) => {
    await ctx.session.hook("http.response", (event) => {
      let response, body, type

      response = event.response
      type = response.headers.get("content-type") ?? ""
      body = response.body

      if (!type.includes("text/event-stream") || body === null) return
      // 204/205/304 must not carry a body; leave those responses alone.
      if (response.status === 204 || response.status === 205 || response.status === 304) return

      event.response = new Response(rewrite(body), {
        status: response.status,
        statusText: response.statusText,
        headers: response.headers,
      })
    }, { providerID: PROVIDER })
  },
})
