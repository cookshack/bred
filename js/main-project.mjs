import { spawnSync } from 'node:child_process'
import * as Lsp from './main-lsp.mjs'
import Fs from 'node:fs'
import Path from 'node:path'
import { d } from './main-log.mjs'

let projects

projects = []

function add
(dir) {
  let p

  function _add
  (lang) {
    if (lang) {
      if (p.lsps && p.lsps[lang])
        return
      p.lsps = p.lsps || []
      if ([ 'c', 'javascript' ].includes(lang))
        p.lsps[lang] = Lsp.make(lang, dir)
    }
  }

  function open
  (lang, path, bufId) {
    d('PROJ open ' + path)
    _add(lang)
    if (bufId) {
      let lsp

      lsp = p.lsps?.[lang]
      lsp?.open(lang, path, bufId)
    }
  }

  d('PROJ add ' + dir)

  dir = dir || ''

  p = { add: _add,
        dir,
        open }

  projects.push(p)
  return p
}

// A path belongs to a project when it is the project's dir or sits below it at
// a separator. A bare prefix let a project at /x/alpha claim /x/alpha2, and vc
// builds the file it patches from this answer.
function inside
(path, dir) {
  if (path == dir)
    return 1
  return path.startsWith(dir.endsWith('/') ? dir : dir + '/')
}

export
function get
(lang, path, bufId) {
  let p

  d('PROJ get ' + path)

  // search existing projects
  p = projects.find(p1 => {
                      if (p1.dir.length) {
                        d('  ' + p1.dir)
                        return inside(path, p1.dir)
                      }
                    })
  if (p)
    d('PROJ found in existing')
  else {
    let cwd, res

    // `path` is a file when a buffer asks (the LSP path) and a directory when
    // `project.root` does. Running git in `Path.dirname(path)` resolved a
    // directory from its parent, so a repo root was asked for from outside its
    // own repo and answered "not in a repo" -- `project.root` returned {} for a
    // directory that is a git toplevel.
    //
    // A stat that fails (EACCES, ELOOP) is not a reason to skip the lookup: this
    // runs inside a Tron handler, where a throw is a rejected read rather than
    // an answer, and the parent is what the lookup used before.
    try {
      cwd = Fs.statSync(path, { throwIfNoEntry: 0 })?.isDirectory() ? path : Path.dirname(path)
    }
    catch {
      cwd = Path.dirname(path)
    }

    // is it in a git repo?
    res = spawnSync('git',
                    [ 'rev-parse', '--show-toplevel' ],
                    { cwd,
                      encoding: 'utf-8' })
    if (res.error)
      d(res.error)
    if (res.error || (res.stdout.trim().length == 0))
      // fallback to the catchall project 'main'
      p = projects[0]
    else
      p = add(res.stdout.trim())
  }

  p.add(lang)

  // ensure path is open in lsp (in case init took too long for lsp.edit)
  p.open(lang, path, bufId)

  return p
}

export
function onRoot
(e, onArgs) {
  let [ dir ] = onArgs
  let p

  d('PROJ root')
  d(dir)
  p = get(0, dir)

  if (p.main)
    return {}
  return { dir: p.dir }
}

export
function init
() {
  let p

  p = add()
  p.main = 1
}
