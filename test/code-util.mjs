import { equal } from 'node:assert/strict'
import * as CodeUtil from '../ext/code/util.mjs'
import * as Opt from '../js/opt.mjs'

let tests, _shared

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

function bufFor
(vars, dir) {
  let v

  v = vars || { code: {} }
  return { dir: dir || '/a/b',
           vars: name => v[name] || (v[name] = {}),
           opts: { get: name => v['opts']?.[name] } }
}

globalThis.document = { dispatchEvent: () => {},
                        documentElement: { style: {} } }
globalThis.Element = class Element {}
globalThis.HTMLDocument = class HTMLDocument {}
_shared = globalThis.bred?._shared?.() || {}
_shared.opt = { values: {},
                types: {},
                onSets: {},
                onSetAlls: [],
                onSetBufs: {},
                onSetBufAlls: [] }
globalThis.bred = { _shared: () => _shared }
globalThis.tron = { cmd: async () => ({ err: 0, ch: 0 }),
                    receive: (ch, cb2) => cb2({ err: 0 }),
                    acmd: async () => ({}) }

tests = {}

test('iconAgent', 'returns bolt',
     () => {
       equal(CodeUtil.iconAgent(), '⚡')
     })

test('iconRightArrow', 'returns arrow',
     () => {
       equal(CodeUtil.iconRightArrow(), '➔')
     })

test('modelName', 'with variant',
     () => {
       equal(CodeUtil.modelName('deep', 'v1'), 'deep:v1')
     })

test('modelName', 'no variant',
     () => {
       equal(CodeUtil.modelName('deep', ''), 'deep')
       equal(CodeUtil.modelName('deep', 0), 'deep')
     })

test('fmtCost', 'zero is empty',
     () => {
       equal(CodeUtil.fmtCost(0), '')
     })

test('fmtCost', 'positive formats to 4 places',
     () => {
       equal(CodeUtil.fmtCost(0.5), '$0.5000')
       equal(CodeUtil.fmtCost(1.23456), '$1.2346')
     })

// The retry line is the under-bar's whole reason for being there: what the
// server is waiting for. The attempt has to be in it, or a second retry of the
// same error writes the same line and reads as one that never went away.
test('retryText', 'names the attempt and keeps the message whole',
     () => {
       equal(CodeUtil.retryText({ attempt: 1, message: 'rate limited' }),
             '🔁 retry 1: rate limited')
       equal(CodeUtil.retryText({ attempt: 3, message: 'Error 524: a timeout occurred' }),
             '🔁 retry 3: Error 524: a timeout occurred',
             'a message with a colon of its own keeps its words')
     })

test('retryText', 'draws whatever of the two it was given',
     () => {
       equal(CodeUtil.retryText({ message: 'rate limited' }), '🔁 retry: rate limited')
       equal(CodeUtil.retryText({ attempt: 2 }), '🔁 retry 2')
       equal(CodeUtil.retryText({}), '🔁 retry')
     })

test('fmtSleepTotal', 'states the wait in the unit it was asked for',
     () => {
       equal(CodeUtil.fmtSleepTotal(0), '0s')
       equal(CodeUtil.fmtSleepTotal(45 * 1000), '45s')
       equal(CodeUtil.fmtSleepTotal(90 * 1000), '1m 30s')
       equal(CodeUtil.fmtSleepTotal(120 * 1000), '2m')
       equal(CodeUtil.fmtSleepTotal(90 * 60 * 1000), '1h 30m')
       equal(CodeUtil.fmtSleepTotal(2 * 3600 * 1000), '2h')
     })

test('fmtSleepLeft', 'is a clock, rounded up so the last second is not 0:00',
     () => {
       equal(CodeUtil.fmtSleepLeft(0), '0:00')
       equal(CodeUtil.fmtSleepLeft(200), '0:01')
       equal(CodeUtil.fmtSleepLeft(92 * 1000), '1:32')
       equal(CodeUtil.fmtSleepLeft(61 * 60 * 1000), '1:01:00')
     })

test('makeRelative', 'under dir is relative',
     () => {
       let buf

       buf = bufFor(0, '/a/b')
       equal(CodeUtil.makeRelative(buf, '/a/b/c.txt'), '/c.txt')
     })

test('makeRelative', 'outside dir unchanged',
     () => {
       let buf

       buf = bufFor(0, '/a/b')
       equal(CodeUtil.makeRelative(buf, '/x/y.txt'), '/x/y.txt')
     })

// A sibling whose name begins with the buffer dir's name is not inside it: the
// prefix has to end at a path separator.
test('makeRelative', 'a sibling dir that shares the prefix is outside',
     () => {
       let buf

       buf = bufFor(0, '/home/matt/src/bred')
       equal(CodeUtil.makeRelative(buf, '/home/matt/src/bred2/x'), '/home/matt/src/bred2/x')
     })

test('makeRelative', 'a sibling dir with a dash suffix is outside',
     () => {
       let buf

       buf = bufFor(0, '/home/matt/src/bred')
       equal(CodeUtil.makeRelative(buf, '/home/matt/src/bred-backup/x'), '/home/matt/src/bred-backup/x')
     })

// The dir itself is inside, with nothing left to show; that is the old answer
// and it stays, so the fix does not change a case nobody complained about.
test('makeRelative', 'the dir itself has no name to show',
     () => {
       let buf

       buf = bufFor(0, '/a/b')
       equal(CodeUtil.makeRelative(buf, '/a/b'), '')
     })

test('makeRelative', 'a trailing slash in the dir is not part of the name',
     () => {
       let buf

       buf = bufFor(0, '/a/b/')
       equal(CodeUtil.makeRelative(buf, '/a/b/c.txt'), '/c.txt')
     })

test('makeRelative', 'a missing path stays missing',
     () => {
       let buf

       buf = bufFor(0, '/a/b')
       equal(CodeUtil.makeRelative(buf, undefined), undefined)
     })

test('sameDir', 'trailing slash ignored',
     () => {
       equal(CodeUtil.sameDir('/a/b/', '/a/b'), true)
       equal(CodeUtil.sameDir('/a/b', '/a/b/'), true)
     })

test('sameDir', 'different dirs',
     () => {
       equal(CodeUtil.sameDir('/a/b', '/a/c'), false)
     })

test('sameDir', 'root only matches root',
     () => {
       equal(CodeUtil.sameDir('/', '/'), true)
       equal(CodeUtil.sameDir('/', '/a'), false)
     })

test('isSubagentId', 'in map',
     () => {
       let buf

       buf = bufFor({ code: { subagentIds: new Map([ [ 'sub1', 1 ] ]) } })
       equal(CodeUtil.isSubagentId(buf, 'sub1'), true)
       equal(CodeUtil.isSubagentId(buf, 'other'), false)
     })

test('isSessionMatch', 'session id or subagent',
     () => {
       let buf

       buf = bufFor({ code: { sessionID: 'ses1',
                              subagentIds: new Map([ [ 'sub1', 1 ] ]) } })
       equal(CodeUtil.isSessionMatch(buf, 'ses1'), true)
       equal(CodeUtil.isSessionMatch(buf, 'sub1'), true)
       equal(CodeUtil.isSessionMatch(buf, 'other'), false)
     })

test('getProvider', 'no fallback when unset',
     () => {
       delete _shared.opt.values['code.provider.agent']
       equal(CodeUtil.getProvider(0), undefined)
     })

test('getProvider', 'opt overridden by buf',
     () => {
       let buf

       Opt.set('code.provider.agent', 'opt-provider')
       buf = bufFor({ code: { provider: 'buf-provider' } })
       equal(CodeUtil.getProvider(buf), 'buf-provider')
       equal(CodeUtil.getProvider(0), 'opt-provider')
       delete _shared.opt.values['code.provider.agent']
     })

test('getModel', 'no fallback when unset',
     () => {
       delete _shared.opt.values['code.model.agent']
       equal(CodeUtil.getModel(0), undefined)
     })

test('getVariant', 'default empty',
     () => {
       equal(CodeUtil.getVariant(0), '')
     })

test('getAgent', 'buf opts then opt',
     () => {
       let buf

       Opt.set('code.agent', 'agent-opt')
       buf = bufFor({ opts: { 'code.agent': 'agent-buf' } })
       equal(CodeUtil.getAgent(buf), 'agent-buf')
       equal(CodeUtil.getAgent(0), 'agent-opt')
       delete _shared.opt.values['code.agent']
     })

test('ensureThinkChunks', 'creates and caches',
     () => {
       let buf, a, b

       buf = bufFor()
       a = CodeUtil.ensureThinkChunks(buf)
       equal(typeof a, 'object')
       b = CodeUtil.ensureThinkChunks(buf)
       equal(a, b)
     })

test('ensureTextChunks', 'creates and caches',
     () => {
       let buf, a, b

       buf = bufFor()
       a = CodeUtil.ensureTextChunks(buf)
       equal(typeof a, 'object')
       b = CodeUtil.ensureTextChunks(buf)
       equal(a, b)
     })

test('sumTokens', 'sums all categories',
     () => {
       let tokens

       tokens = { input: 1, output: 2, reasoning: 3, cache: { read: 4, write: 5 } }
       equal(CodeUtil.sumTokens(tokens), 15)
     })

test('sumTokens', 'missing categories are zero',
     () => {
       equal(CodeUtil.sumTokens({ input: 1 }), 1)
       equal(CodeUtil.sumTokens({}), 0)
     })

test('fmtSessionStart', 'formats date and time',
     () => {
       equal(CodeUtil.fmtSessionStart(new Date(2026, 0, 5, 9, 30).getTime()), '2026-01-05 09h30')
     })

// The session list's age column: one compact token for the last activity, in
// the largest whole unit. `now` is passed rather than read so the test cannot
// straddle a minute and fail on the clock.
test('fmtAge', 'formats the largest whole unit',
     () => {
       let now

       now = new Date(2026, 11, 5, 12, 0, 0).getTime()
       equal(CodeUtil.fmtAge(now - 1000, now), 'now')
       equal(CodeUtil.fmtAge(now - (5 * 60000), now), '5m')
       equal(CodeUtil.fmtAge(now - (3 * 3600000), now), '3h')
       equal(CodeUtil.fmtAge(now - (4 * 86400000), now), '4d')
       equal(CodeUtil.fmtAge(now - (90 * 86400000), now), '3mo')
       equal(CodeUtil.fmtAge(now - (400 * 86400000), now), '1y')
     })

test('fmtAge', 'a missing timestamp draws nothing',
     () => {
       equal(CodeUtil.fmtAge(undefined, 1), '')
     })

test('calculateTokenPercentage', 'tokens and percent',
     () => {
       let buf

       buf = bufFor({ code: { lastTokens: 50, modelContextLimit: 100 } })
       equal(CodeUtil.calculateTokenPercentage(buf), 'T:50 50%')
     })

test('calculateTokenPercentage', 'no limit just tokens',
     () => {
       let buf

       buf = bufFor({ code: { lastTokens: 50 } })
       equal(CodeUtil.calculateTokenPercentage(buf), 'T:50')
     })

test('calculateTokenPercentage', 'a known limit shows 0% before usage',
     () => {
       let buf

       buf = bufFor({ code: { modelContextLimit: 100 } })
       equal(CodeUtil.calculateTokenPercentage(buf), '0%')
     })

test('calculateTokenPercentage', 'no tokens empty',
     () => {
       let buf

       buf = bufFor()
       equal(CodeUtil.calculateTokenPercentage(buf), '')
     })

test('promptBlocked', 'ready returns undefined',
     () => {
       let buf

       buf = bufFor({ code: { sessionID: 's1',
                              provider: 'goat',
                              model: 'deepseek/deepseek-v4.1-flash' } })
       equal(CodeUtil.promptBlocked(buf), undefined)
     })

test('promptBlocked', 'no model selected',
     () => {
       equal(CodeUtil.promptBlocked(bufFor({ code: { sessionID: 's1' } })),
             'No model selected')
     })

test('promptBlocked', 'busy',
     () => {
       equal(CodeUtil.promptBlocked(bufFor({ code: { sessionID: 's1', busy: 1 } })),
             'Agent is busy')
     })

// Busy before the prompt went out is the startup chain (container, session
// create, model switch): there is no turn yet, and a steer admitted then would
// land before the prompt it means to correct.
test('promptBlocked', 'a turn that has prompted takes the prompt as a steer',
     () => {
       equal(CodeUtil.promptBlocked(bufFor({ code: { sessionID: 's1', busy: 1, promptSent: 1 } })),
             undefined)
     })

test('promptBlocked', 'a turn the server started takes a steer',
     () => {
       equal(CodeUtil.promptBlocked(bufFor({ code: { sessionID: 's1', turnActive: 1 } })),
             undefined)
     })

test('steerTarget', 'only a turn that is running is a target',
     () => {
       equal(CodeUtil.steerTarget(bufFor({ code: { sessionID: 's1' } })), 0)
       equal(CodeUtil.steerTarget(bufFor({ code: { sessionID: 's1', busy: 1, turnActive: 1 } })), 0)
       equal(CodeUtil.steerTarget(bufFor({ code: { sessionID: 's1', promptSent: 1 } })), 's1')
       equal(CodeUtil.steerTarget(bufFor({ code: { sessionID: 's1', turnActive: 1 } })), 's1')
       equal(CodeUtil.steerTarget(bufFor({ code: {} })), 0)
     })

test('promptBlocked', 'questions pending',
     () => {
       equal(CodeUtil.promptBlocked(bufFor({ code: { sessionID: 's1', questions: [ {} ] } })),
             'Question pending')
     })

test('promptBlocked', 'permissions pending',
     () => {
       equal(CodeUtil.promptBlocked(bufFor({ code: { sessionID: 's1', permissions: [ {} ] } })),
             'Permission check pending')
     })

test('promptBlocked', 'missing session',
     () => {
       equal(CodeUtil.promptBlocked(bufFor({ code: {} })),
             'ERR session missing')
     })

test('promptBlocked', 'deferred spawn allows the first prompt',
     () => {
       equal(CodeUtil.promptBlocked(bufFor({ code: { deferSpawn: 1,
                                                     provider: 'goat',
                                                     model: 'm' } })),
             undefined)
     })

test('apiDir', 'strips a trailing slash but keeps root',
     () => {
       equal(CodeUtil.apiDir({ dir: '/a/b/' }), '/a/b')
       equal(CodeUtil.apiDir({ dir: '/a/b' }), '/a/b')
       equal(CodeUtil.apiDir({ dir: '/' }), '/')
     })

test('subagentPrompt', 'reads the prompt, with aliases',
     () => {
       equal(CodeUtil.subagentPrompt({ state: { input: { prompt: 'go' } } }), 'go')
       equal(CodeUtil.subagentPrompt({ state: { input: { message: 'm' } } }), 'm')
       equal(CodeUtil.subagentPrompt({ state: { input: { task: 't' } } }), 't')
     })

test('subagentPrompt', 'missing prompt or input',
     () => {
       equal(CodeUtil.subagentPrompt({ state: { input: { description: 'd' } } }), '')
       equal(CodeUtil.subagentPrompt({ state: {} }), '')
       equal(CodeUtil.subagentPrompt({}), '')
     })

test('subagentResult', 'output wins, then string or object error',
     () => {
       equal(CodeUtil.subagentResult({ state: { output: 'done',
                                                error: 'ignored' } }),
             'done')
       equal(CodeUtil.subagentResult({ state: { error: 'bad' } }), 'bad')
       equal(CodeUtil.subagentResult({ state: { error: { message: 'worse' } } }), 'worse')
     })

test('subagentResult', 'nothing finished yet',
     () => {
       equal(CodeUtil.subagentResult({ state: {} }), '')
       equal(CodeUtil.subagentResult({}), '')
     })

test('subagentResult', 'stored parts carry content instead of output',
     () => {
       equal(CodeUtil.subagentResult({ state: { content: [ { type: 'text', text: 'a' },
                                                           { type: 'file', uri: 'x' },
                                                           { type: 'text', text: 'b' } ] } }),
             'a\nb')
     })

test('subagentAgent', 'agent, subagent_type, default',
     () => {
       equal(CodeUtil.subagentAgent({ state: { input: { agent: 'explore' } } }), 'explore')
       equal(CodeUtil.subagentAgent({ state: { input: { subagent_type: 'plan' } } }), 'plan')
       equal(CodeUtil.subagentAgent({ state: {} }), 'general')
     })

test('subagentLabel', 'task line with status marks',
     () => {
       let part

       part = { state: { input: { description: 'Look around', subagent_type: 'explore' } } }
       equal(CodeUtil.subagentLabel(part), 'Task: Look around (explore agent) ◌')
       part.state.status = 'completed'
       equal(CodeUtil.subagentLabel(part), 'Task: Look around (explore agent) ✔')
       part.state.status = 'error'
       equal(CodeUtil.subagentLabel(part), 'Task: Look around (explore agent) ✘')
     })

test('refModelName', 'a stored ModelRef names its model, with or without a provider',
     () => {
       equal(CodeUtil.refModelName({ id: 'deepseek/x', providerID: 'goat', variant: 'max' }),
             'deepseek/x:max')
       equal(CodeUtil.refModelName({ id: 'deepseek/x', providerID: 'goat' }), 'deepseek/x')
       equal(CodeUtil.refModelName({ modelID: 'old-shape', variant: 'fast' }), 'old-shape:fast',
             'a stored ref may still use modelID')
       equal(CodeUtil.refModelName({ providerID: 'goat' }), '',
             'a ref that names no model says nothing, rather than "undefined"')
       equal(CodeUtil.refModelName(undefined), '')
     })

test('laneModelName', 'the model a lane runs on, as a tab head draws it',
     () => {
       equal(CodeUtil.laneModelName({ id: 'test-model', providerID: 'goat' }), 'goat/test-model')
       equal(CodeUtil.laneModelName({ id: 'test-model', providerID: 'goat', variant: 'fast' }),
             'goat/test-model:fast')
       equal(CodeUtil.laneModelName({ modelID: 'old-shape', providerID: 'goat' }), 'goat/old-shape',
             'a stored ref may use modelID')
       equal(CodeUtil.laneModelName({ id: 'bare' }), 'bare', 'no provider is still a name')
       equal(CodeUtil.laneModelName(), '', 'a lane whose creation we never saw says nothing')
       equal(CodeUtil.laneModelName({}), '', 'nor does a ref that names no model')
     })

test('subagentMark', 'one mono glyph per lane state',
     () => {
       equal(CodeUtil.subagentMark('running'), '◌')
       equal(CodeUtil.subagentMark('done'), '✔')
       equal(CodeUtil.subagentMark('completed'), '✔')
       equal(CodeUtil.subagentMark('error'), '✘')
       equal(CodeUtil.subagentMark('stopped'), '▪')
       equal(CodeUtil.subagentMark(undefined), '◌', 'a lane with no status is still going')
     })

test('toolMark', 'a tool marks only an end',
     () => {
       equal(CodeUtil.toolMark('completed'), '✔')
       equal(CodeUtil.toolMark('done'), '✔')
       equal(CodeUtil.toolMark('error'), '✘')
       equal(CodeUtil.toolMark('running'), '')
       equal(CodeUtil.toolMark(undefined), '')
     })

test('subagentChildId', 'both metadata spellings',
     () => {
       equal(CodeUtil.subagentChildId({ state: { metadata: { sessionID: 'child1' } } }), 'child1')
       equal(CodeUtil.subagentChildId({ state: { metadata: { sessionId: 'child2' } } }), 'child2')
       equal(CodeUtil.subagentChildId({ state: {} }), '')
     })

test('goatUsage', '5h and 1w come from used/cap',
     () => {
       let usage

       usage = CodeUtil.goatUsage({ windowLimits: { fiveHour: { used: 7, cap: 14, resetAt: 1000 },
                                                    weekly: { used: 14, cap: 35, resetAt: 2000 } } },
                                  '', '')
       equal(usage.length, 2)
       equal(usage[0].key, '5h')
       equal(usage[0].pct, 50)
       equal(usage[1].key, '1w')
       equal(usage[1].pct, 40)
     })

test('goatUsage', 'monthly is what is spent of the plan grant',
     () => {
       let usage

       usage = CodeUtil.goatUsage({ credits: { monthlyCredits: 52.5 },
                                    windowLimits: {} },
                                  'individual-goat',
                                  '2026-11-15T10:48:46.000Z')
       equal(usage.length, 1)
       equal(usage[0].key, '1m')
       equal(usage[0].pct, 25)
       equal(usage[0].resetAt, '2026-11-15T10:48:46.000Z')
     })

test('goatUsage', 'a spent monthly pool is 100%',
     () => {
       let usage

       usage = CodeUtil.goatUsage({ credits: { monthlyCredits: 0 } }, 'individual-goat', '')
       equal(usage[0].pct, 100)
     })

test('goatUsage', 'unknown plan omits monthly',
     () => {
       equal(CodeUtil.goatUsage({ credits: { monthlyCredits: 5 } }, 'nope', '').length, 0)
     })

test('goatUsage', 'missing data yields no windows',
     () => {
       equal(CodeUtil.goatUsage({}, 'individual-goat', '').length, 0)
       equal(CodeUtil.goatUsage(0, 'individual-goat', '').length, 0)
     })

test('syntheticUsage', 'weekly remaining and the next tick',
     () => {
       let usage

       usage = CodeUtil.syntheticUsage({ planWeeklyLimit:
                                           { percentRemaining: 95.42032165714286,
                                             nextRegenPercent: 2,
                                             nextRegenAt: '2026-12-02T00:18:45.000Z' } })
       equal(usage.length, 1)
       equal(usage[0].key, 'wk')
       equal(usage[0].pct, 95)
       equal(usage[0].low, 1)
       equal(usage[0].nextPct, 2)
       equal(usage[0].nextAt, Date.parse('2026-12-02T00:18:45.000Z'))
     })

test('syntheticUsage', 'old accounts spell the window weeklyTokenLimit',
     () => {
       equal(CodeUtil.syntheticUsage({ weeklyTokenLimit: { percentRemaining: 4.4 } })[0].pct, 4)
     })

test('syntheticUsage', 'rounds to nearest',
     () => {
       equal(CodeUtil.syntheticUsage({ planWeeklyLimit: { percentRemaining: 95.5 } })[0].pct, 96)
     })

test('syntheticUsage', 'a full pool has no tick to wait for',
     () => {
       let usage

       usage = CodeUtil.syntheticUsage({ planWeeklyLimit:
                                           { percentRemaining: 100,
                                             nextRegenPercent: 2,
                                             nextRegenAt: '2026-12-02T00:18:45.000Z' } })
       equal(usage[0].pct, 100)
       equal(usage[0].nextAt, 0)
     })

test('syntheticUsage', 'missing quota yields no rows',
     () => {
       equal(CodeUtil.syntheticUsage({}).length, 0)
       equal(CodeUtil.syntheticUsage(0).length, 0)
       equal(CodeUtil.syntheticUsage({ planWeeklyLimit: {} }).length, 0)
     })

test('usageFor', 'picks the normaliser by provider tag',
     () => {
       equal(CodeUtil.usageFor({ provider: 'synthetic',
                                 quotas: { planWeeklyLimit: { percentRemaining: 50 } } })[0].key, 'wk')
       equal(CodeUtil.usageFor({ provider: 'goat',
                                 credits: { windowLimits: { weekly: { used: 1, cap: 2 } } } })[0].key, '1w')
       equal(CodeUtil.usageFor({}).length, 0)
       equal(CodeUtil.usageFor(0).length, 0)
     })

test('fmtDurShort', 'hours and minutes, never days',
     () => {
       equal(CodeUtil.fmtDurShort(179 * 60000), '2h59m')
       equal(CodeUtil.fmtDurShort(202 * 60000), '3h22m')
       equal(CodeUtil.fmtDurShort(59 * 60000), '59m')
       equal(CodeUtil.fmtDurShort(120 * 60000), '2h')
       equal(CodeUtil.fmtDurShort(0), '0m')
       equal(CodeUtil.fmtDurShort(-5), '0m')
     })

test('usageCls', 'warn above 80, crit above 90',
     () => {
       equal(CodeUtil.usageCls(0), '')
       equal(CodeUtil.usageCls(80), '')
       equal(CodeUtil.usageCls(81), 'code-usage-warn')
       equal(CodeUtil.usageCls(90), 'code-usage-warn')
       equal(CodeUtil.usageCls(91), 'code-usage-crit')
       equal(CodeUtil.usageCls(100), 'code-usage-crit')
     })

test('usageCls', 'a remaining percentage flips the ramp',
     () => {
       equal(CodeUtil.usageCls(95, 1), '')
       equal(CodeUtil.usageCls(20, 1), '')
       equal(CodeUtil.usageCls(19, 1), 'code-usage-warn')
       equal(CodeUtil.usageCls(10, 1), 'code-usage-warn')
       equal(CodeUtil.usageCls(9, 1), 'code-usage-crit')
     })

test('fmtResetIn', 'duration shapes',
     () => {
       let now

       now = Date.UTC(2026, 10, 2, 12, 0, 0)
       equal(CodeUtil.fmtResetIn(now + (2 * 3600000) + (14 * 60000), now), 'resets in 2h 14m')
       equal(CodeUtil.fmtResetIn(now + (3 * 86400000) + (4 * 3600000), now), 'resets in 3d 4h')
       equal(CodeUtil.fmtResetIn(now + 30000, now), 'resets in 1m')
       equal(CodeUtil.fmtResetIn(now - 30000, now), 'resets now')
       equal(CodeUtil.fmtResetIn(0, now), '')
       equal(CodeUtil.fmtResetIn('nonsense', now), '')
     })

test('fmtResetIn', 'accepts ISO strings',
     () => {
       let now

       now = Date.UTC(2026, 10, 2, 12, 0, 0)
       equal(CodeUtil.fmtResetIn(new Date(now + 3600000).toISOString(), now), 'resets in 1h')
     })

test('usageHover', 'labels, percentages and countdowns in columns',
     () => {
       let now, usage

       now = Date.UTC(2026, 10, 2, 12, 0, 0)
       usage = [ { key: '5h', pct: 1, resetAt: now + 3600000 },
                 { key: '1w', pct: 2, resetAt: 0 },
                 { key: '1m', pct: 25, resetAt: new Date(now + 86400000).toISOString() } ]
       equal(CodeUtil.usageHover(usage, now),
             '<table style="border-collapse: collapse; white-space: nowrap; width: max-content;">'
               + '<tr><td>5h</td><td style="padding: 0 0.75rem; text-align: right;">1%</td><td>resets in 1h</td></tr>'
               + '<tr><td>1w</td><td style="padding: 0 0.75rem; text-align: right;">2%</td><td></td></tr>'
               + '<tr><td>1m</td><td style="padding: 0 0.75rem; text-align: right;">25%</td><td>resets in 1d</td></tr>'
               + '</table>')
     })

test('mountPaths', 'skips candidates whose start value is 0',
     () => {
       equal(CodeUtil.mountPaths([ { path: '/a' }, { path: '/b', value: 0 } ]).join(','),
             '/a')
     })

test('mountPaths', 'a missing start value counts as 1',
     () => {
       equal(CodeUtil.mountPaths([ { path: '/a' }, { path: '/b', value: 1 } ]).join(','),
             '/a,/b')
     })

test('subagent', 'the active filter keeps only running lanes',
     () => {
       let subs

       subs = new Map([ [ 'a', { status: 'running' } ],
                        [ 'b', { status: 'done' } ],
                        [ 'c', { status: 'error' } ],
                        [ 'd', { status: 'running', idle: 1 } ] ])
       equal(CodeUtil.subagentsShown(subs, 0).length, 4)
       equal(CodeUtil.subagentsShown(subs, 1).length, 1)
       equal(CodeUtil.subagentsShown(subs, 1)[0].status, 'running')
       equal(CodeUtil.subagentsShown(undefined, 1).length, 0)
       equal(CodeUtil.isSubagentActive({ status: 'running', busy: 1 }), 1)
       equal(CodeUtil.isSubagentActive({ status: 'running', idle: 1 }), 0)
     })

// Streaming is a different question from liveness, and the one a lane's own
// status line answers. A lane can be live and between steps -- on a slow model
// that gap is minutes -- so "still going" must not light the wave, or the mark
// means nothing.
test('subagents', 'busy is streaming, not merely alive',
     () => {
       equal(CodeUtil.isSubagentBusy({ status: 'running', busy: 1 }), 1, 'a child that is answering')
       equal(CodeUtil.isSubagentBusy({ status: 'running', busy: 1, idle: 1 }), 0,
             'an idle child is not streaming, whatever busy said before')
       equal(CodeUtil.isSubagentBusy({ status: 'running' }), 0,
             'a live lane between steps says nothing')
       equal(CodeUtil.isSubagentBusy({ status: 'done' }), 0, 'a finished lane says nothing')
       equal(CodeUtil.isSubagentBusy(undefined), 0, 'and no lane at all is not streaming')
     })

// The quit confirm asks one question of every buffer on the way out: is there
// agent work a quit would throw away. The flags are the ones the header's stop
// control reads, and a live lane counts even when Main is idle.
test('isAgentBusy', 'a send, a turn or a live lane is work in flight',
     () => {
       equal(CodeUtil.isAgentBusy({ vars: () => ({}) }), 0,
             'a buffer with no code state is not busy')
       equal(CodeUtil.isAgentBusy({ vars: () => ({ code: {} }) }), 0, 'an idle buffer is not busy')
       equal(CodeUtil.isAgentBusy({ vars: () => ({ code: { busy: 1 } }) }), 1,
             'the startup chain is work in flight')
       equal(CodeUtil.isAgentBusy({ vars: () => ({ code: { promptSent: 1 } }) }), 1,
             'a turn this buffer sent')
       equal(CodeUtil.isAgentBusy({ vars: () => ({ code: { turnActive: 1 } }) }), 1,
             'a turn the server started')
       equal(CodeUtil.isAgentBusy({ vars: () => ({ code: { subagents: new Map([ [ 's1', { status: 'running' } ] ]) } }) }), 1,
             'a live lane outlives the turn that made it')
       equal(CodeUtil.isAgentBusy({ vars: () => ({ code: { subagents: new Map([ [ 's1', { status: 'running', idle: 1 } ] ]) } }) }), 0,
             'a lane that went idle is finished')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
