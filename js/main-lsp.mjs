import { log } from './main-log.mjs'
import { fork, spawn } from 'node:child_process'
import Path from 'node:path'
import * as Peer from './main-peer.mjs'
import * as Project from './main-project.mjs'
import * as U from './common-util.mjs'

let win, bufIdToFile

bufIdToFile = new Map()

export
function setWin
(w) {
  win = w
}

// ASYNC: LSP - notify of buffer edit
export
function onEdit
(e, ch, onArgs) {
  let [ lang, path, bufId ] = onArgs

  // Main's own diagnostic, not the user's: it goes to main's log, the same
  // place dbg and the LSP STDERR lines go. It used to travel to the renderer as
  // `{ log }` and js/lsp.mjs wrote it into the user's Messages buffer, so every
  // buffer opened with a language server put 'MAIN LSP edit: ...' lines in the
  // log the user opens when something is wrong (ch295).
  function send
  (msg) {
    log('MAIN LSP edit: ' + msg)
  }

  if (path && lang) {
    let p

    send(lang + ', ' + path)
    p = Project.get(lang, path, bufId)
    send('project dir: ' + p.dir)
  }
  e.sender.send(ch, {})
}

// ASYNC: LSP - send request to language server (network)
export
function onReq
(e, ch, onArgs) {
  let [ lang, path, bufId, method, id, params ] = onArgs
  let lsp, p

  p = Project.get(lang, path, bufId)
  lsp = p?.lsps[lang]
  if (lsp)
    setTimeout(() => lsp.req(lang,
                             path,
                             { method,
                               ...(id ? { id } : {}),
                               params }))

  return {}
}

// ASYNC: LSP - spawn language server process (network to server)
export
function make
(lang, dir) {
  let lsp, initialized, buffer // u8
  let clen // in bytes
  let capabilities, valueSet
  let files, tsproc, encoder, decoder, bcl, crnlLen, codeCr, codeNl

  function dbg
  (msg) {
    if (1)
      log(msg)
  }

  function bconcat
  (b1, b2) {
    let b3

    b3 = new (b1.constructor)(b1.length + b2.length)
    b3.set(b1, 0)
    b3.set(b2, b1.length)
    return b3
  }

  function bstartsWith
  (b1, b2) {
    if (b1.length >= b2.length) {
      for (let i = 0; i < b2.length; i++) {
        if (b1.at(i) == b2.at(i))
          continue
        return 0
      }
      return 1
    }
    return 0
  }

  function _req
  (json) {
    let str, full

    str = JSON.stringify({ jsonrpc: '2.0',
                           ...json })

    // Content-Length is a count of bytes, and the body is written as UTF-8, so
    // a JavaScript string length (UTF-16 code units) names too few bytes as
    // soon as the text holds a non-ASCII character: the server reads a
    // truncated message and every frame after it is offset by the leftover.
    full = 'Content-Length: ' + Buffer.byteLength(str) + '\r\n\r\n' + str

    if (1)
      tsproc.stdin.write(full)
  }

  function initialize
  () {
    _req({ method: 'initialize',
           id: 1,
           params: { processId: -1,
                     capabilities,
                     rootPath: '.',
                     rootUri: null,
                     workspaceFolders: dir ? [ { name: dir, url: U.fileUri(dir) } ] : [],
                     initializationOptions: { tsserver: { logDirectory: '/tmp/',
                                                          logVerbosity: 'verbose',
                                                          trace: 'off' } }, // off/messages/verbose delivered through LSP messages
                     trace: 'verbose' } })
  }

  function req
  (language, file, json) {
    if (initialized && files.includes(file))
      _req(json)
  }

  function doOpen
  (language, file, text) {
    if (initialized)
      _req({ method: 'textDocument/didOpen',
             params: { textDocument: { uri: U.fileUri(file),
                                       // ids listed under interface here
                                       // https://microsoft.github.io/language-server-protocol/specifications/lsp/3.17/specification/#textDocumentItem
                                       languageId: language,
                                       version: 0,
                                       text } } })
  }

  function doChange
  (language, file, text) {
    if (initialized)
      _req({ method: 'textDocument/didChange',
             params: { textDocument: { uri: U.fileUri(file),
                                       version: 0 },
                       contentChanges: [ { text } ] } })
  }

  function change
  (language, file, text) {
    if (initialized && files.includes(file))
      doChange(language, file, text)
  }

  function open
  (language, file, // absolute
   bufId) {
    if (initialized) {
      let buf

      if (files.includes(file))
        return
      files.push(file)
      bufIdToFile.set(bufId, { language, file, lsp })
      // Main's diagnostic, for main's log; js/lsp.mjs no longer forwards a
      // `{ log }` message to the user's Messages buffer (ch295).
      log('MAIN LSP ' + language + ': open file ' + file)

      buf = Peer.get(bufId)
      if (buf && buf.text)
        doOpen(language, file, buf.text.toString())
    }
  }

  function parse
  () {
    dbg('LSP PARSE')
    while (1) {
      if (bstartsWith(buffer, bcl)) {
        let crI

        // Content-Length: ...\r\n
        dbg('LSP STARTSWITH: cl')
        crI = buffer.indexOf(codeCr)
        if (crI > 0) {
          let nlI

          dbg('LSP FOUND: cr')
          nlI = buffer.indexOf(codeNl)
          if (nlI == crI + 1) {
            let bnum

            dbg('LSP FOUND: nl')
            bnum = buffer.slice(bcl.length, crI)
            if (bnum.length) {
              clen = parseInt(decoder.decode(bnum))
              dbg('LSP CLEN: ' + clen + ' bytes')
              buffer = buffer.slice(nlI + 1)
            }
          }
        }
      }

      if ((buffer.length >= 2)
          && (buffer.at(0) == codeCr)
          && (buffer.at(1) == codeNl)) {
        // empty line between Content-Length: and content.
        buffer = buffer.slice(crnlLen)
        if (0)
          dbg('LSP BETWEEN: ' + buffer)
      }

      if (clen && buffer.length && (buffer.length >= clen)) {
        let str, json

        str = decoder.decode(buffer.slice(0, clen))
        try {
          json = JSON.parse(str)
        }
        catch (err) {
          console.error('JSON.parse: ' + err.message)
          json = null
        }
        if (json == null) {
          // A body that is not a JSON-RPC message. Throwing here left it at the
          // head of the buffer -- the slice below never ran -- so every later
          // frame started with the bad body and the server never answered
          // again. Drop it and keep reading.
          dbg('LSP DROPPED: [' + str + ']')
          buffer = buffer.slice(clen)
        }
        else {
          dbg('LSP RESPONSE:')
          // if id call any handler
          dbg(JSON.stringify(json, null, 2))
          if (json.id == 1) {
            if (json.error) {
              console.error('LSP: initialize FAILED: ' + json.error.message)
              return
            }
            initialized = 1
          }
          else if (win)
            win.webContents.send('lsp', { response: json })
          else
            console.error('LSP MISSING: win')
          buffer = buffer.slice(clen)
        }
        clen = undefined
      }
      else
        break
    }
  }

  files = []

  valueSet = [ 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25 ]

  capabilities = { textDocument: { synchronization: { dynamicRegistration: true },
                                   completion: { completionItem: { commitCharactersSupport: false,
                                                                   documentationFormat: [ 'markdown', 'plaintext' ],
                                                                   snippetSupport: false },
                                                 completionItemKind: { valueSet },
                                                 contextSupport: true,
                                                 dynamicRegistration: false } } }

  if (lang == 'javascript')
    tsproc = fork(Path.join(import.meta.dirname,
                            '../lib/typescript-language-server/lib/cli.mjs'),
                  [ '--stdio', '--log-level', '4' ],
                  { cwd: import.meta.dirname,
                    stdio: [ 'pipe', 'pipe', 'pipe', 'ipc' ] })
  else if (lang == 'c')
    tsproc = spawn('clangd',
                   [ '--log', 'verbose' ],
                   { cwd: import.meta.dirname,
                     stdio: [ 'pipe', 'pipe', 'pipe', 'ipc' ] })
  else
    throw new Error('Missing LSP support for lang: ' + lang)

  lsp = { open,
          req,
          change }

  tsproc.on('exit', code => log('LSP EXIT ' + code))
  tsproc.on('error', code => log('LSP ERROR ' + code))
  tsproc.stdout && tsproc.stdout.setEncoding('utf-8')

  tsproc.stdout.on('data',
                   data => {
                     dbg('LSP DATA: [' + data + ']')
                     buffer = bconcat(buffer, encoder.encode(data))
                     dbg('LSP BUFFER: [' + decoder.decode(buffer) + ']')

                     parse()
                   })

  tsproc.stderr.on('data',
                   data => {
                     log('LSP STDERR: ')
                     process.stderr.write(data)
                     if (data && String(data).trim().endsWith('Warning: Missing Content-Length header, or zero-length message.'))
                       if (win)
                         win.webContents.send('lsp', { response: { err: String(data) } })
                       else
                         console.error('LSP MISSING: win')
                   })

  encoder = new TextEncoder()
  decoder = new TextDecoder()

  buffer = encoder.encode('')
  bcl = encoder.encode('Content-Length: ')
  crnlLen = encoder.encode('\r\n').length
  codeCr = '\r'.charCodeAt(0)
  codeNl = '\n'.charCodeAt(0)

  initialize()

  return lsp
}

Peer.setBufUpdateHook((bufId, text) => {
                        let info

                        info = bufIdToFile.get(bufId)
                        if (info)
                          info.lsp.change(info.language, info.file, text)
                      })
