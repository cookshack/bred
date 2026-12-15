import Fs from 'node:fs'
import * as CMState from '@codemirror/state'
import * as U from './common-util.mjs'

// An LSP file URI is percent-encoded, so a path with a space arrives as `%20`;
// read that as the path it names. A plain path is left alone so a file whose
// own name holds `%20` still opens, and a malformed escape falls back to the
// raw text rather than throwing out of a reply.
function uriPath
(uri) {
  let path

  path = U.stripFilePrefix(uri)
  if (path == uri)
    return path
  try {
    return decodeURIComponent(path)
  }
  catch {
    return path
  }
}

export
function onLines
(e, ch, onArgs) {
  let files

  files = onArgs

  files.forEach(file => {
                  let state, text

                  state = CMState.EditorState.create()
                  try {
                    let content

                    content = Fs.readFileSync(uriPath(file.from.uri),
                                              { encoding: 'utf8' })
                    text = state.toText(content || '')
                  }
                  catch (err) {
                    file.err = { message: err.message }
                  }
                  if (text)
                    // A range comes from the LSP, whose index can be a version
                    // behind the file read here, so a stale one points past the
                    // end and `text.line()` throws. That is one range's problem:
                    // drop it, keep the ones that still map, and never let the
                    // throw answer the whole request -- `wrapOn` turns it into an
                    // error reply and the callers list renders nothing.
                    file.fromRanges = file.fromRanges.filter(range => {
                                                               if ((range.start.line + 1) > text.lines)
                                                                 return 0
                                                               range.line = text.line(range.start.line + 1)
                                                               return 1
                                                             })
                })

  e.sender.send(ch, files)
}
