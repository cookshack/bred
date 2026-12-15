import { equal } from 'node:assert/strict'

import * as Buf from '../js/Buf.mjs'
import * as Cmd from '../js/cmd.mjs'
import * as Code from '../ext/code/code.mjs'
import * as CodePrompt from '../ext/code/prompt.mjs'
import * as Docker from '../ext/docker/docker.mjs'
import * as Ui from '../ext/code/ui.mjs'
import { setBuf, setupPanes } from './pane-helpers.mjs'

let inited, tests

inited = 0
tests = {}

function test
(name, cb) {
  tests[name] = cb
}

async function setup
() {
  let buf, panes

  panes = setupPanes()
  if (inited == 0) {
    Code.init()
    inited = 1
  }
  Docker.init()
  buf = Buf.add('CO /tmp', 'code', Ui.divW('/tmp', 'build'), '/tmp')
  await setBuf(panes.pB, buf)
  CodePrompt.nestBuf(buf)
  return { buf, panes }
}

test('copies the docker container id to the copied header',
     async () => {
       let buf, panes, srcDocker, copiedDocker, details, id

       ({ buf, panes } = await setup())
       id = '1234567890ab'
       buf.vars('code').containerName = 'bred-container'
       buf.vars('code').containerID = id
       Ui.updateDocker(buf)
       srcDocker = panes.pB.view.ele.querySelector('.code-docker')
       equal(srcDocker.dataset.id, id, 'the source header carries the id')

       await setBuf(panes.pA, buf)
       copiedDocker = panes.pA.view.ele.querySelector('.code-docker')
       equal(copiedDocker.dataset.id, id,
             'the copied header carries the container id')

       Cmd.run('docker details', buf, 0, { mouse: 1,
                                           name: 'Left',
                                           e: { button: 0,
                                                target: copiedDocker } })
       details = Buf.find(b => b.mode.key == 'docker details')
       equal(details?.vars('docker details').id, id,
             'the copied docker icon opens the container details')
     })

Object.entries(tests).forEach(t => globalThis.describe('viewCopy',
                                                       () => {
                                                         globalThis.it(t[0], t[1])
                                                       }))
