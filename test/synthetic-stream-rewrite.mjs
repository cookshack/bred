import { equal } from 'node:assert/strict'
import { fixLine, rewrite } from '../docker/opencode/plugin/synthetic-stream-rewrite.mjs'

// Synthetic ends a failed generation with an SSE frame whose `error` is a
// string: `data: {"error":"Completion request failed. Please try again."}`.
// opencode's OpenAI-compatible schema accepts only an error object, so the frame
// fails to decode as InvalidProviderOutput and the turn stops instead of being
// retried. The plugin rewrites that one field; these tests pin the rewrite and
// the line buffering that keeps it working when the frame is split across
// chunks.

let tests, bad, good

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

bad = 'data: {"error":"Completion request failed. Please try again."}'
good = 'data: {"error":{"message":"Completion request failed. Please try again."}}'

function encode
(text) {
  return new TextEncoder().encode(text)
}

function body
(chunks) {
  return ReadableStream.from(chunks.map(chunk => encode(chunk)))
}

function read
(stream) {
  return new Response(stream).text()
}

test('frame', 'a string error becomes the object form', () => {
                                                          equal(fixLine(bad), good)
                                                          equal(fixLine('data:{"error":"x"}'), 'data:{"error":{"message":"x"}}')
                                                        })

test('frame', 'everything else is left alone', () => {
                                                 let keep

                                                 keep = [ 'data: [DONE]',
                                                          'data: {"choices":[{"delta":{"content":"hi"}}]}',
                                                          'data: {"error":{"message":"x"}}',
                                                          'data: {"error":42}',
                                                          'data: {oops',
                                                          'event: message',
                                                          '' ]
                                                 keep.forEach(line => equal(fixLine(line), line))
                                               })

test('stream', 'a frame split across chunks is still rewritten', async () => {
                                                                   let chunks

                                                                   chunks = [ 'data: {"err', 'or":"Completion request failed. Please try again."}\n\n' ]
                                                                   equal(await read(rewrite(body(chunks))), good + '\n\n')
                                                                 })

test('stream', 'other frames keep their bytes and order', async () => {
                                                            let content

                                                            content = 'data: {"choices":[{"delta":{"content":"hi"}}]}\n\n'
                                                            equal(await read(rewrite(body([ content, bad, '\n\n', 'data: [DONE]\n\n' ]))),
                                                                  content + good + '\n\n' + 'data: [DONE]\n\n')
                                                          })

test('stream', 'a final line without a newline is flushed', async () => {
                                                              equal(await read(rewrite(body([ bad ]))), good)
                                                            })

Object.entries(tests).forEach(group => globalThis.describe(group[ 0 ],
                                                           () => group[ 1 ].forEach(t => globalThis.it(t.name,
                                                                                                       t.cb))))
