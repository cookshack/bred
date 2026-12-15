import * as Ed from './ed.mjs'
import * as Mess from './mess.mjs'
import * as Timing from './timing.mjs'
import * as Tron from './tron.mjs'
import * as U from './common-util.mjs'
let id, cbs

function call
(lang, path, // absolute
 bufId, method, params, cb) { // (response)
  let reqId

  // The id has to be this request's own, not the module-level counter after the
  // fact: the error path below runs when the transport gives up, which can be
  // after another request has been sent, and `cbs[id]` would then be the newer
  // request's callback. Deleting that leaves its response with nothing to call,
  // so the newer caller -- a callers view, a completion list -- waits forever.
  reqId = ++id
  if (cb)
    cbs[reqId] = cb
  Tron.cmd1('lsp.req', [ lang, path, bufId, method, reqId, params || {} ], err => {
                                                                             if (err) {
                                                                               Mess.yell('ERR lsp.req: ' + err.message)
                                                                               delete cbs[reqId]
                                                                               if (cb) cb({ err })
                                                                               return
                                                                             }
                                                                           })
}

function avail
(lang) {
  return [ 'javascript', 'typescript', 'c' ].includes(lang)
}

export
function callers
(lang,
 file, // absolute
 bufId,
 word, // { view, from, to, text }
 cb, // ({ callers, def })
 cbSig) { // ({ sig })

  function empty
  () {
    cb()
    if (cbSig)
      cbSig()
  }

  if (avail(lang))
    call(lang,
         file,
         bufId,
         'textDocument/prepareCallHierarchy',
         { textDocument: { uri: U.fileUri(file) },
           // 0 based
           position: { line: word.row,
                       character: word.col } },
         response => {
           if (response.error)
             console.warn('LSP callers prep: ' + response.error.message)

           if (response?.result?.length) {
             let result

             result = response?.result[0]
             call(lang,
                  file,
                  bufId,
                  'callHierarchy/incomingCalls',
                  { item: result },
                  r2 => {
                    if (r2.error) {
                      console.warn('LSP callers incoming: ' + r2.error.message)
                      cb({ callers: r2.result, def: result })
                    }
                    else
                      Tron.cmd('files.lines', r2.result, (err, r4) => {
                                                           if (err) {
                                                             console.warn('LSP files.lines: ' + err.message)
                                                             cb({ callers: r2.result, def: result })
                                                             return
                                                           }
                                                           cb({ callers: r4, def: result })
                                                         })
                  })

             call(lang,
                  file,
                  bufId,
                  'textDocument/signatureHelp',
                  { textDocument: { uri: U.fileUri(file) },
                    position: { line: word.row,
                                character: word.col } },
                  r3 => {
                    if (r3.error)
                      console.warn('LSP callers sig: ' + r3.error.message)

                    cbSig({ sig: r3.result })
                  })
           }
           else
             empty()
         })
  else
    empty()
}

function kindName
(kind) {
  if (kind == 1)
    return 'text'
  if (kind == 2)
    return 'method'
  if (kind == 3)
    return 'function'
  if (kind == 4)
    return 'constructor'
  if (kind == 5)
    return 'field'
  if (kind == 6)
    return 'variable'
  if (kind == 7)
    return 'class'
  if (kind == 8)
    return 'interface'
  if (kind == 9)
    return 'module'
  if (kind == 10)
    return 'property'
  if (kind == 11)
    return 'unit'
  if (kind == 12)
    return 'value'
  if (kind == 13)
    return 'enum'
  if (kind == 14)
    return 'keyword'
  if (kind == 15)
    return 'snippet'
  if (kind == 16)
    return 'color'
  if (kind == 17)
    return 'file'
  if (kind == 18)
    return 'reference'
  if (kind == 19)
    return 'folder'
  if (kind == 20)
    return 'enummember'
  if (kind == 21)
    return 'constant'
  if (kind == 22)
    return 'struct'
  if (kind == 23)
    return 'event'
  if (kind == 24)
    return 'operator'
  if (kind == 25)
    return 'typeparameter'
  return 'ERR'
}

export
function complete
(lang,
 file, // absolute
 bufId,
 word, // { view, from, to, text }
 cb) { // (words)

  function clean
  (name) {
    // clangd prefixes with bullet or space, for some reason.
    if (name.startsWith('•'))
      name = name.slice(1)
    return name.trim()
  }
  call(lang,
       file,
       bufId,
       'textDocument/completion',
       { textDocument: { uri: U.fileUri(file) },
         // 0 based
         position: { line: Ed.bepRow(word.view, word.to),
                     character: Ed.bepCol(word.view, word.to) },
         context: { triggerKind: 1 } },
       response => {
         let words

         if (response.error)
           console.warn('LSP complete: ' + response.error.message)

         words = []
         if (response?.result?.items)
           for (let i = 0; i < Math.min(response.result.items.length, 100); i++) {
             let item

             item = response.result.items[i]
             words.push({ name: clean(item.label), kind: kindName(item.kind) })
           }
         cb(words)
       })

  //setTimeout(e => cb([{ name: 'a1', kind: 'function' }, { name: 'a2', kind: 'function' }]))
}

export
function init
() {
  function handleReqResponse
  (response) {
    let parsedId, cb

    parsedId = parseInt(response.id)
    cb = cbs[parsedId]
    if (cb) {
      delete cbs[parsedId]
      cb(response)
    }
  }

  Timing.start('lsp.init')

  cbs = []
  id = 1

  Tron.on('lsp', (err, data) => {
                   // The message log is what the user reads when something is
                   // wrong, so an ordinary language-server event adds nothing
                   // to it. Two paths here were not events but traffic: main's
                   // own `MAIN LSP edit/open` diagnostics, which belong in main's
                   // log (js/main-log.mjs, which js/main-lsp.mjs already uses for
                   // LSP STDERR), and an unsolicited server notification -- a
                   // push with no id, such as publishDiagnostics -- which
                   // ext/core/lint.mjs handles. Logging either put the object in
                   // Messages on the ordinary path (ch295).
                   if (data.response) {
                     if (data.response.id == '1')
                     // initialize
                       return
                     if (data.response.id)
                       handleReqResponse(data.response)
                   }
                 })

  Timing.stop('lsp.init')
}
