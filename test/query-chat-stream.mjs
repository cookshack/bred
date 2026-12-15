import { equal } from 'node:assert/strict'

import * as Buf from '../js/Buf.mjs'
import * as Cmd from '../js/cmd.mjs'
import * as Mode from '../js/mode.mjs'
import * as Pane from '../js/Pane.mjs'
import * as Query from '../ext/query/query.mjs'
import { fileBuf, setBuf, setupPanes, wait, waitFor } from './pane-helpers.mjs'

// The chat stream reads SSE lines with reader.read().then(...), and the fetch
// chain's catch only covers the call that starts it: the read promise is not
// returned. A frame that is not JSON, or an error frame with no choices array,
// throws inside that callback and becomes an unhandled rejection, which stops
// the read loop before cbEnd -- leaving the buffer busy forever and dropping
// every frame after it.

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

function ensureInit
() {
  if (Cmd.get('chat buffer') == undefined)
    Query.init()
  // The real app loads richdown from WodeLang at startup; here the chat
  // buffer's mode is the editor mode's methods under the name query uses.
  if (Mode.get('richdown')?.append == undefined) {
    let ed, rd

    ed = Mode.get('ed')
    rd = Mode.add('richdown', { parentsForEm: 'ed' })
    Object.keys(ed).forEach(k => {
                              if (typeof ed[ k ] == 'function' && [ 'start', 'stop', 'getParentEms' ].includes(k) == 0)
                                rd[ k ] = ed[ k ]
                            })
  }
}

function frames
(list) {
  let enc, stream

  enc = new TextEncoder()
  stream = new ReadableStream({ start
                                (controller) {
                                  list.forEach(chunk => controller.enqueue(enc.encode(chunk)))
                                  controller.close()
                                } })
  return new Response(stream, { status: 200 })
}

async function runChat
(chunks) {
  let fetched, prevFetch, rejected, prevUnhandled

  setupPanes()
  ensureInit()
  rejected = []
  prevUnhandled = process.listeners('unhandledRejection')
  process.removeAllListeners('unhandledRejection')
  process.on('unhandledRejection', err => rejected.push(err))
  fetched = []
  prevFetch = globalThis.fetch
  globalThis.fetch = async url => {
                       fetched.push(String(url))
                       if (String(url).includes('/auth/key'))
                         return new Response(JSON.stringify({ data: { limit_remaining: 5 } } ),
                                             { status: 200,
                                               headers: { 'content-type': 'application/json' } })
                       return frames(chunks)
                     }
  try {
    let buf, input, p

    p = Pane.current()
    input = fileBuf('input.txt')
    await setBuf(p, input)
    input.append('describe this')
    Cmd.run('chat buffer')
    await waitFor(() => Buf.find(b => b.name.startsWith('Chat:') && b.name.includes('describe this')), 1000)
    buf = Buf.find(b => b.name.startsWith('Chat:') && b.name.includes('describe this'))
    await waitFor(() => fetched.some(url => url.includes('chat/completions')), 1000)
    await wait(150)
    return { buf, fetched, rejected }
  }
  finally {
    globalThis.fetch = prevFetch
    process.removeAllListeners('unhandledRejection')
    prevUnhandled.forEach(fn => process.on('unhandledRejection', fn))
  }
}

test('chat stream', 'a malformed SSE frame does not stop the stream or leave it busy',
     async () => {
       let res, text

       res = await runChat([ 'data: {"choices":[{"delta":{"content":"alpha"}}]}\n\n',
                             'data: {oops\n\n',
                             'data: {"choices":[{"delta":{"content":"omega"}}]}\n\n',
                             'data: [DONE]\n\n' ])
       equal(res.rejected.length, 0, 'the malformed frame threw: ' + res.rejected[0])
       equal(res.buf.vars('query').busy, 0, 'the chat stayed busy after the stream ended')
       text = res.buf.text()
       equal(text.includes('alpha'), true, 'the frame before the bad one was lost')
       equal(text.includes('omega'), true, 'the frame after the bad one was lost')
     })

test('chat stream', 'an SSE error frame completes the chat instead of stopping it',
     async () => {
       let res

       res = await runChat([ 'data: {"error":{"message":"boom"}}\n\n',
                             'data: [DONE]\n\n' ])
       equal(res.rejected.length, 0, 'the error frame threw: ' + res.rejected[0])
       equal(res.buf.vars('query').busy, 0, 'the chat stayed busy after the error frame')
       equal(res.buf.text().includes('boom'), true, 'the error frame was not reported')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
