import { equal } from 'node:assert/strict'
import { resolveTz } from '../js/main-oc-tz.mjs'

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

// TZ wins when set, because that is how a single session is run in another zone
// without changing anything permanent.
test('resolveTz', 'TZ wins when the host has it set',
     () => {
       equal(resolveTz({ TZ: 'Africa/Johannesburg' }), 'Africa/Johannesburg')
     })

test('resolveTz', 'surrounding whitespace is trimmed',
     () => {
       equal(resolveTz({ TZ: ' Europe/Paris ' }), 'Europe/Paris')
     })

// An empty TZ must not be returned as one: the launchers pass nothing at all in
// that case rather than `-e TZ=`, which would resolve to UTC.
test('resolveTz', 'a blank TZ falls through to the host zone',
     () => {
       let tz

       tz = resolveTz({ TZ: '   ' })
       equal(tz.length > 0, true)
       equal(tz.trim(), tz, 'no surrounding whitespace')
       equal(tz.startsWith('TZ='), false)
     })

test('resolveTz', 'no env at all still gives a zone',
     () => {
       let tz

       tz = resolveTz({})
       equal(typeof tz, 'string')
       equal(tz.includes('/') || tz.length > 0, true)
     })

// The result is handed to `docker run -e TZ=...`, so it must be a zone name, not
// a path or an empty string.
test('resolveTz', 'the resolved zone is a bare name',
     () => {
       let tz

       tz = resolveTz({})
       equal(tz.startsWith('/'), false, 'not a path')
       equal(tz.includes('zoneinfo'), false, 'not a zoneinfo path')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
