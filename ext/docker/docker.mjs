import { divCl, img, span } from '../../js/dom.mjs'
import * as Buf from '../../js/Buf.mjs'
import * as Cmd from '../../js/cmd.mjs'
import * as Ed from '../../js/ed.mjs'
import * as Em from '../../js/Em.mjs'
import * as Icon from '../../js/icon.mjs'
import * as Mess from '../../js/mess.mjs'
import * as Mode from '../../js/mode.mjs'
import * as Pane from '../../js/Pane.mjs'
import * as Shell from '../../js/shell.mjs'

function dockerMl
() {
  return divCl('ml edMl',
               [ divCl('edMl-type',
                       img(Icon.path('docker'), 'Docker', 'filter-clr-text'),
                       { 'data-run': 'describe buffer' }),
                 divCl('ml-name', 'Docker Containers'),
                 divCl('ml-close') ])
}

function dockerDetailsMl
(shortName) {
  return divCl('ml edMl',
               [ divCl('edMl-type',
                       img(Icon.path('docker'), 'Docker', 'filter-clr-text'),
                       { 'data-run': 'describe buffer' }),
                 divCl('ml-name',
                       [ span('Docker', 'onfill', { 'data-run': 'docker' }),
                         ' > ' + shortName ]),
                 divCl('ml-close') ])
}

function fmt
() {
  return '{{.ID}}\t{{.Names}}\t{{.Image}}'
}

function onPsResult
(view, str, code) {
  let ids, lines, i, maxId, maxName, text

  if (code)
    return
  ids = []
  str = str.trim()
  lines = str.split('\n').map(l => l.trim()).filter(l => l.length)
  for (i = 0; i < lines.length; i++)
    ids.push(lines[i].split('\t')[0])
  view.buf.vars('docker').ids = ids
  maxId = 2
  maxName = 4
  for (i = 0; i < lines.length; i++) {
    let fields

    fields = lines[i].split('\t')
    if (fields[0].slice(0, 12).length > maxId)
      maxId = fields[0].slice(0, 12).length
    if (fields[1].length > maxName)
      maxName = fields[1].length
  }
  text = 'ID' + ' '.repeat(maxId - 2) + '  NAME' + ' '.repeat(maxName - 4) + '  IMAGE\n'
  for (i = 0; i < lines.length; i++) {
    let fields, image

    fields = lines[i].split('\t')
    image = (fields[2] || '').trim()
    if (image.startsWith('sha256:'))
      image = image.slice(7, 19)
    text += fields[0].trim().slice(0, 12).padEnd(maxId) + '  ' + fields[1].trim().padEnd(maxName) + '  ' + image + '  ⏹\n'
  }
  view.buf.clear()
  view.buf.append(text)
  view.bufStart()
}

function dockerBuf
() {
  return Buf.find(b => b.mode.name == 'Docker')
}

function refresh
() {
  let found

  found = dockerBuf()
  if (found) {
    let view

    view = found.views.find(v => v.ele)
    if (view)
      psToView(view)
  }
}

function psToView
(view) {
  Shell.runToString(view.buf.dir,
                    'docker',
                    [ 'ps', '--no-trunc', '--format', fmt() ],
                    0,
                    (str, code) => onPsResult(view, str, code))
}

function onStopResult
(id, str, code, view, lineFrom) {
  if (code) {
    Mess.say('Failed to stop ' + id.slice(0, 12))
    refresh()
    return
  }
  Mess.say('Stopped ' + id.slice(0, 12))
  if (view?.ed) {
    let psn

    psn = Ed.Backend.makePsn(view, lineFrom)
    psn.lineEnd()
    Ed.makeRange(view, lineFrom, psn.bep + 1).remove()
  }
}

function showDetails
(split, we) {
  let p

  p = Pane.current()
  if (p.buf.mode.name == 'Docker') {
    let id

    id = we?.e?.target?.closest?.('[data-id]')?.dataset?.id || we?.e?.target?.dataset?.id
    if (id == undefined) {
      let row, ids

      row = Ed.bepRow(p.view, p.view.bep)
      if (row == 0)
        return Mess.say('That is the header')

      ids = p.buf.vars('docker').ids
      id = ids?.[row - 1]
    }
    if (id)
      showDetailsInner(id, p.dir, split)
    else
      Mess.say('Container missing')
  }
  else
    Mess.say('Must be in a docker buffer')
}

function showDetailsFromClick
(we) {
  let el, id

  el = we?.e?.target
  id = el?.dataset?.id
  if (id) {
    let p

    p = Pane.current()
    showDetailsInner(id, p.dir, 0)
    return
  }
  Mess.yell('Missing container id')
}

function showDetailsInner
(id, dir, split) {
  let shortName, name, buffer

  shortName = id.slice(0, 12)
  name = 'Docker > ' + shortName
  buffer = Buf.find(b => b.name == name)
  if (split)
    Pane.nextOrSplit()
  if (buffer) {
    Pane.current().setBuf(buffer)
    return
  }
  buffer = Buf.add(name, 'Docker Details',
                   Ed.divW(0, name, { ml: dockerDetailsMl(shortName) }),
                   dir)
  buffer.vars('docker details').id = id
  buffer.addMode('view')
  buffer.opts.set('core.lint.enabled', 0)
  buffer.opts.set('minimap.enabled', 0)
  Pane.current().setBuf(buffer)
}

function onDetailsPs
(v, cb, str, code) {
  let parts, labels, maxW, i

  if (code) {
    v.buf.append('Failed to get container details\n')
    if (cb)
      cb(v)
    return
  }
  parts = str.trim().split('\t')
  if (parts.length < 2) {
    v.buf.append('Empty\n')
    if (cb)
      cb(v)
    return
  }
  labels = [ 'ID', 'Name', 'Image', 'Status', 'Ports', 'Created', 'Command' ]
  maxW = 0
  for (i = 0; i < labels.length; i++)
    if (labels[i].length > maxW)
      maxW = labels[i].length
  v.buf.append(labels[0].padEnd(maxW) + '  ' + parts[0] + '\n')
  v.buf.append(labels[1].padEnd(maxW) + '  ' + parts[1] + '\n')
  v.buf.append(labels[2].padEnd(maxW) + '  ' + parts[2] + '\n')
  v.buf.append(labels[3].padEnd(maxW) + '  ' + parts[3] + '\n')
  v.buf.append(labels[4].padEnd(maxW) + '  ' + (parts[4] || '-') + '\n')
  v.buf.append(labels[5].padEnd(maxW) + '  ' + parts[5] + '\n')
  v.buf.append(labels[6].padEnd(maxW) + '  ' + (parts[6] || '-') + '\n')
  v.bufStart()
  if (cb)
    cb(v)
}

function detailsViewInit
(view, spec, cb) {
  Ed.viewInit(view, spec, v => onDetailsViewInit(v, cb))
}

function onDetailsViewInit
(v, cb) {
  let id

  id = v.buf.vars('docker details').id
  if (id)
    Shell.runToString(v.buf.dir, 'docker', [ 'ps', '--no-trunc', '--filter', 'id=' + id, '--format', '{{.ID}}\t{{.Names}}\t{{.Image}}\t{{.Status}}\t{{.Ports}}\t{{.CreatedAt}}\t{{.Command}}' ], 0, (str, code) => onDetailsPs(v, cb, str, code))
  else
    v.buf.append('Container id missing\n')
  if (cb)
    cb(v)
}

function stop
(we) {
  let p, id, row

  p = Pane.current()
  if (p.buf.mode.name == 'Docker') {
    let ids

    ids = p.buf.vars('docker').ids
    if (we?.e && (we.e.button == 0)) {
      id = we.e.target.dataset.id
      row = ids?.indexOf(id)
      row = (row >= 0) ? row + 1 : -1
    }
    else {
      row = Ed.bepRow(p.view, p.view.bep)
      id = ids?.[row - 1]
    }
    if (id) {
      let bep, psn, lineFrom, lineTo

      if (row < 0)
        row = Ed.bepRow(p.view, p.view.bep)
      bep = Ed.Backend.makeBep(p.view, row, 0)
      psn = Ed.Backend.makePsn(p.view, bep)
      psn.lineEnd()
      lineTo = psn.bep
      lineFrom = bep
      Ed.makeRange(p.view, lineTo - 1, lineTo).remove()
      p.buf.insert('Stopping...', lineTo - 1)
      Shell.runToString(p.buf.dir, 'docker', [ 'stop', id ], 0,
                        (str, code) => onStopResult(id, str, code, p.view, lineFrom))
    }
    else
      Mess.say('Missing container')
  }
  else
    Mess.say('Must be in a Docker buffer')
}

function onViewInit
(v, cb) {
  psToView(v)
  if (cb)
    cb(v)
}

function viewInit
(view, spec, cb) {
  Ed.viewInit(view, spec, v => onViewInit(v, cb))
}

function make
(p) {
  let b

  b = Buf.add('Docker', 'Docker',
              Ed.divW(0, 'Docker Containers', { ml: dockerMl() }),
              p.dir)
  b.addMode('view')
  b.opts.set('core.lint.enabled', 0)
  b.opts.set('minimap.enabled', 0)
  p.setBuf(b)
}

function openDocker
() {
  let found, p

  p = Pane.current()
  found = dockerBuf()
  if (found)
    p.setBuf(found)
  else
    make(p)
}

export
function init
() {
  let mo

  mo = Mode.add('Docker',
                { viewInit,
                  viewCopy: Ed.viewCopy,
                  initFns: Ed.initModeFns,
                  parentsForEm: 'ed',
                  decorators: [ { regex: /^[0-9a-f]{12}  (\S+)  /d,
                                  decor: [ { ref
                                             (view, match, line) {
                                               return Ed.makeDecor({ attr: { 'data-run': 'show details',
                                                                             'data-id': line.text.slice(0, 12) } })
                                             } } ] },
                                 { regex: /(⏹)$/d,
                                   decor: [ { ref
                                              (view, match, line) {
                                                let id

                                                id = line.text.trim().split(' ')[0]
                                                return Ed.makeDecor({ attr: { 'data-run': 'stop container',
                                                                              'data-id': id } })
                                              } } ] },
                                { regex: /^(ID\s{2,}NAME\s{2,}IMAGE)/d,
                                  decor: [ { attr: { style: 'color: var(--rule-clr-comment);' } } ] } ] })

  Mode.add('Docker Details',
           { viewInit: detailsViewInit,
             viewCopy: Ed.viewCopy,
             initFns: Ed.initModeFns,
             parentsForEm: 'ed',
             decorators: [ { regex: /^([A-Z][A-Za-z]+)  /d,
                             decor: [ { attr: { style: 'color: var(--rule-clr-comment);' } } ] } ] })

  Cmd.add('stop container', (u, we) => stop(we), mo)
  Em.on('s', 'stop container', mo)

  Cmd.add('show details', (u, we) => showDetails(0, we), mo)
  Em.on('Enter', 'show details', mo)

  Cmd.add('show details other pane', (u, we) => showDetails(1, we), mo)
  Em.on('o', 'show details other pane', mo)

  Cmd.add('refresh docker', () => refresh(), mo)
  Em.on('g', 'refresh docker', mo)

  Cmd.add('docker', () => openDocker())

  Cmd.add('docker details', (u, we) => showDetailsFromClick(we))
}

export
function free
() {
  Cmd.remove('docker')
  Cmd.remove('docker details')
  Cmd.remove('stop container')
  Cmd.remove('show details')
  Cmd.remove('show details other pane')
  Cmd.remove('refresh docker')
  Mode.remove('Docker')
  Mode.remove('Docker Details')
}
