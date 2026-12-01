// A throwaway extension for test/ext-load.mjs: its `init` registers a command
// and then throws, which is the half-initialised shape `Ext.load` has to undo.
// It sets a flag first, so the test knows init ran without polling the loader's
// private state.

import * as Cmd from '../../../../js/cmd.mjs'

export
function init
() {
  globalThis.__extBadInit = 1
  Cmd.add('bad ext command', () => {})
  throw new Error('boom: init failed')
}
