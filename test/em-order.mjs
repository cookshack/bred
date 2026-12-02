// The full suite loads test/em.mjs and the em-seq-*.mjs files into one process,
// and the order decides whether it is green: every em-seq file calls Em.init()
// while loading, and Em.init() replaces the root map, so an em.mjs loaded first
// loses the three bindings its tests need and nine of them fail. Each file alone
// is green, which is why the defect only showed in the suite that happened to
// order them that way.
//
// This file is that order made explicit -- the suite, then a file that re-inits
// the root -- so the row's proof is the run itself: `npx mocha --exit
// test/em-order.mjs` is red (nine failures) against a test/em.mjs that binds its
// root only at load, and green once it binds before each test. No assertion is
// needed here: the failures this order produces are the assertion, and a file
// that only imports registers no tests of its own.
import './em.mjs'
import './em-seq-space.mjs'
