// A throwaway extension for test/ext-load.mjs: the success path, so the test
// can prove a failed load's rollback did not break the one that works. It
// registers a command that belongs to it and leaves it there.

import * as Cmd from '../../../../js/cmd.mjs'

export
function init
() {
  globalThis.__extGoodInit = 1
  Cmd.add('good ext command', () => {})
}
