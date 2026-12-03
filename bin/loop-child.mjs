#!/usr/bin/env node

// Launch one subsession subagent and print what it said. Four lines, because
// that is all it is, and because the point is that nobody has to read opencode's
// source to do this.
//
//   subsession "Reply with exactly: OK"
//   subsession --agent explore "Summarise doc/Loop-prompt.md in one line"
//   subsession --title 'probe' --timeout 30 'Say hi'
//
// `subsession` is the name on PATH in the opencode container
// (docker/opencode/bin/subsession); this file is what it runs.
//
// It runs in this chat: `OPENCODE_SESSION_ID` is the parent, so a Code buffer
// shows the child in a tab and in the Assist sidebar while it works. Run it from
// a plain shell and there is no parent, so it refuses -- a childless session is
// a top-level chat nobody is watching.
//
// The mechanism, and why it is not a tool call, is in bin/loop-subagent.mjs.
//
// Interface:
//   main(argv) -> exit code

import { fileURLToPath } from 'node:url'

import * as Child from './loop-subagent.mjs'

let args

function flag
(name) {
  return args.includes(name) ? 1 : 0
}

function option
(name, fallback) {
  let i

  i = args.indexOf(name)
  if ((i < 0) || (args[ i + 1 ] == undefined))
    return fallback
  return args[ i + 1 ]
}

// The words that are not an option or an option's value.
function words
() {
  let out, i

  out = []
  i = 0
  while (i < args.length)
    if (args[ i ].startsWith('--'))
      i += (args[ i + 1 ] == undefined) ? 1 : 2
    else {
      out.push(args[ i ])
      i += 1
    }

  return out
}

export
async function main
(argv) {
  let res, prompt

  args = argv || process.argv.slice(2)
  if (flag('--help') || args.length == 0) {
    console.log('usage: subsession [--agent NAME] [--model ID] [--title TEXT] ' +
                '[--timeout SEC] [--stall SEC] [--dir DIR] [--parent ID] "<prompt>"')
    return (args.length == 0) ? 2 : 0
  }

  prompt = words().join(' ')
  if (prompt.length == 0) {
    console.error('loop-child: nothing to ask; put the prompt after the options')
    return 2
  }

  res = await Child.spawn({ prompt,
                            agent: option('--agent', 'build'),
                            model: option('--model'),
                            title: option('--title', prompt.slice(0, 40)),
                            dir: option('--dir'),
                            parent: option('--parent'),
                            timeoutMs: Number(option('--timeout', 600)) * 1000,
                            stallMs: Number(option('--stall', 0)) * 1000,
                            onText: chunk => process.stdout.write(chunk) })

  if (res.sessionID == 0) {
    console.error('loop-child: ' + res.ended + '; run this from inside a Code chat ' +
                  '(OPENCODE_SESSION_ID names the parent), or pass --parent')
    return 1
  }
  console.log('\nsession    ' + res.sessionID)
  console.log('agent      ' + res.agent + '  ' + JSON.stringify(res.model))
  console.log('ended      ' + res.ended)
  return res.ended == 'done' ? 0 : 1
}

function runCli
() {
  main(process.argv.slice(2)).then(code => process.exit(code), err => {
                                                                 console.error(err.stack || String(err))
                                                                 process.exit(1)
                                                               })
}

if (process.argv[ 1 ] == fileURLToPath(import.meta.url))
  runCli()
