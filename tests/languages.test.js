import assert from 'node:assert/strict'
import { test } from 'node:test'
import { languages, templates } from '../shared/languages.js'
import {
  indicators,
  checksFor,
  selectionErrors,
  manualContracts,
  requiresReferee,
  automaticPoints,
} from '../shared/contracts.js'
import { checkContracts } from '../shared/checks.js'
import { sourceFacts } from '../src/sourceFacts.js'
import { evaluate } from '../server/judge.js'

test('每种可选语言都有起始模板且支持通用指标', () => {
  for (const language of languages) {
    assert.ok(templates[language.id]?.trim(), language.id)
    assert.deepEqual(
      selectionErrors(['ancient-3', 'source-1', 'lines-1', 'memory-1', 'brackets-1'], language.id),
      [],
    )
  }
  assert.match(templates.java, /BufferedReader/)
  assert.match(templates.java, /StringTokenizer/)
  assert.match(templates.java, /static int nextInt/)
  assert.match(templates.java, /static long nextLong/)
})

test('语法指标及继承规则仅开放给具备精确分析器的语言', () => {
  for (const indicator of indicators) {
    if (!checksFor(indicator.id).some((rule) => ['names', 'syntax', 'operators'].includes(rule.type)))
      continue
    for (const language of languages) {
      if (!language.analysis) {
        assert.ok(
          selectionErrors(['ancient-3', indicator.id], language.id).length,
          `${language.id}: ${indicator.id}`,
        )
      }
    }
  }
  assert.deepEqual(selectionErrors(['ancient-3', 'arithmetic-3', 'memory-3'], 'c'), [])
  assert.deepEqual(selectionErrors(['ancient-3', 'memory-3'], 'rust'), [])
  assert.ok(selectionErrors(['ancient-3', 'memory-3'], 'java').length)
})

test('无效语言、词条、重复组和缺失依赖由服务端拒绝', async () => {
  for (const language of ['__proto__', 'constructor', '../../bin/sh', '', null]) {
    await assert.rejects(evaluate({ source: 'anything', language, indicators: [] }), { status: 400 })
  }
  for (const ids of [['unknown'], ['source-1', 'source-2'], ['linear-2'], 'source-1']) {
    assert.ok(selectionErrors(ids, 'javascript').length)
  }
  await assert.rejects(evaluate({ source: '  ', language: 'c', indicators: [] }), { status: 400 })
})

test('古法编程仍需线下监督，但不再锁闭或传染其他指标', () => {
  const formerlyLockedGroups = new Set(['shrink', 'memory', 'linear', 'vowels', 'arithmetic'])
  const formerlyLocked = indicators.filter((item) => formerlyLockedGroups.has(item.group))
  assert.ok(formerlyLocked.length)
  assert.ok(formerlyLocked.every((item) => item.requires.length === 0 && !item.locked))
  assert.deepEqual(
    selectionErrors(['shrink-3', 'memory-1', 'linear-1', 'vowels-1', 'arithmetic-1'], 'cpp'),
    [],
  )

  const mixed = ['ancient-3', 'shrink-3', 'memory-1']
  assert.equal(requiresReferee(mixed), true)
  assert.deepEqual(manualContracts(mixed), ['ancient-3'])
  assert.equal(automaticPoints(mixed), 4)
  assert.equal(requiresReferee(['shrink-3', 'memory-1']), false)
  assert.equal(automaticPoints(['shrink-3', 'memory-1']), 4)
  assert.equal(requiresReferee(['ancient-1']), true)
  assert.equal(automaticPoints(['ancient-1']), 0)
})

test('非 C 系语法不会误用 C++ 的本地行数分析', () => {
  assert.equal(sourceFacts('print("中文")\n# comment\n', 'python').codeLines, 1)
  const facts = sourceFacts('puts "中文"\n', 'ruby')
  assert.equal(facts.bytes, Buffer.byteLength('puts "中文"\n'))
  assert.equal(facts.codeLines, undefined)
})

test('缺失分析数据保持待验证，不计为指标通过', () => {
  const checks = checkContracts(['lines-1', 'source-3', 'memory-1'], { bytes: 300 }, '')
  assert.equal(checks[0].status, 'pending')
  assert.equal(checks[1].status, 'failed')
  assert.equal(checks[2].status, 'pending')
})
