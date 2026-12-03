const PREFIX = "data:"

// A frame that carries a string `error` is a provider failure in a shape
// opencode's OpenAI-compatible event schema rejects; the object form is what the
// schema (and the provider-error classifier behind it) accepts. Leave every
// other line exactly as it arrived, including [DONE] and malformed JSON.
export function fixLine
(line) {
  let spaced, payload, value

  if (!line.startsWith(PREFIX)) return line

  spaced = line[PREFIX.length] === " "
  payload = line.slice(PREFIX.length + (spaced ? 1 : 0))
  // Cheap gate: only object payloads can carry an `error` field, and skipping
  // [DONE] and keepalives avoids handing them to JSON.parse.
  if (!payload.startsWith("{")) return line

  try {
    value = JSON.parse(payload)
  }
  catch {
    return line
  }

  if (typeof value?.error !== "string") return line

  value.error = { message: value.error }

  return PREFIX + (spaced ? " " : "") + JSON.stringify(value)
}

// Frames can split anywhere, including inside the JSON, so process whole lines
// and keep the tail until its newline arrives. A final unterminated line is
// flushed as is, which matters for a stream that ends on the error frame.
export function rewrite
(body) {
  let buffer, decoder, encoder

  buffer = ""
  decoder = new TextDecoder()
  encoder = new TextEncoder()

  return body.pipeThrough(new TransformStream({
    transform (chunk, controller) {
      let at

      buffer += decoder.decode(chunk, { stream: true })
      while ((at = buffer.indexOf("\n")) >= 0) {
        controller.enqueue(encoder.encode(fixLine(buffer.slice(0, at)) + "\n"))
        buffer = buffer.slice(at + 1)
      }
    },
    flush (controller) {
      buffer += decoder.decode()
      if (buffer.length > 0) controller.enqueue(encoder.encode(fixLine(buffer)))
    },
  }))
}
