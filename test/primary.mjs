import { equal } from 'node:assert/strict'
import * as Primary from '../js/primary.mjs'

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

function fakeDoc
(focus) {
  let doc

  doc = { focus,
          text: '',
          listener: null,
          addEventListener
          (name, cb) {
            doc.listener = cb
          },
          hasFocus
          () {
            return doc.focus
          },
          getSelection
          () {
            return { toString: () => doc.text }
          } }
  return doc
}

function change
(doc, text) {
  doc.text = text
  doc.listener()
}

function wait
(ms) {
  return new Promise(r => setTimeout(r, ms))
}

tests = {}

test('watch', 'publishes where a drag settles',
     async () => {
       let doc, got

       doc = fakeDoc(1)
       got = []
       Primary.watch(doc, str => got.push(str), 5)

       change(doc, 'h')
       change(doc, 'he')
       change(doc, 'hello')
       await wait(20)

       equal(got.join(','), 'hello')
     })

test('watch', 'publishes nothing for an empty selection',
     async () => {
       let doc, got

       doc = fakeDoc(1)
       got = []
       Primary.watch(doc, str => got.push(str), 5)

       change(doc, '')
       await wait(20)

       equal(got.length, 0)
     })

test('watch', 'publishes nothing when the selection is gone by the time it fires',
     async () => {
       let doc, got

       doc = fakeDoc(1)
       got = []
       Primary.watch(doc, str => got.push(str), 5)

       change(doc, 'hello')
       change(doc, '')
       await wait(20)

       equal(got.length, 0)
     })

test('watch', 'publishes nothing while the window is unfocused',
     async () => {
       let doc, got

       doc = fakeDoc(0)
       got = []
       Primary.watch(doc, str => got.push(str), 5)

       change(doc, 'hello')
       await wait(20)

       equal(got.length, 0)
     })

test('watch', 'publishes nothing when focus moved before it fires',
     async () => {
       let doc, got

       doc = fakeDoc(1)
       got = []
       Primary.watch(doc, str => got.push(str), 5)

       change(doc, 'hello')
       doc.focus = 0
       await wait(20)

       equal(got.length, 0)
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
