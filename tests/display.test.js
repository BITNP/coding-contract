import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { openDatabase } from '../server/database.js'
import { displayRecords, personalRecordSummary } from '../server/display.js'
import { createOperation, finishOperation } from '../server/operations.js'

test('大屏数据只公开可展示的成绩字段，并覆盖不同题目和语言', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'pioneer-display-'))
  const db = openDatabase(dir)
  t.after(async () => {
    db.close()
    await rm(dir, { recursive: true, force: true })
  })

  const insert = db.prepare('INSERT INTO operations (id, user_id, data) VALUES (?, ?, ?)')
  const now = Date.now() - 120_000
  const records = [
    {
      id: 'display-cpp',
      user: { id: 'alice', name: 'Alice', avatar: null },
      language: 'cpp',
      question: 'max-rise',
      indicators: ['source-2'],
    },
    {
      id: 'display-python',
      user: { id: 'bob', name: 'Bob', avatar: 'https://example.test/bob.webp' },
      language: 'python',
      question: 'maze',
      indicators: ['source-1'],
    },
  ]
  for (const [index, item] of records.entries()) {
    const operation = createOperation({
      id: item.id,
      language: item.language,
      indicators: item.indicators,
      user: item.user,
      now: now + index * 1000,
    })
    operation.submission = {
      question: item.question,
      language: item.language,
      source: 'secret source',
      contracts: item.indicators,
      submittedAt: new Date(now + index * 1000 + 30_000).toISOString(),
      result: { verdict: 'AC', passed: true },
    }
    finishOperation(operation, 'passed', new Date(now + index * 1000 + 30_000).toISOString())
    insert.run(operation.id, item.user.id, JSON.stringify(operation))
  }

  const abandoned = createOperation({
    id: 'display-abandoned',
    language: 'cpp',
    indicators: ['source-1'],
    user: { id: 'carol', name: 'Carol', avatar: null },
    now,
  })
  finishOperation(abandoned, 'abandoned', new Date(now + 10_000).toISOString())
  insert.run(abandoned.id, 'carol', JSON.stringify(abandoned))

  const items = displayRecords(db)
  assert.equal(items.length, 2)
  assert.deepEqual(
    items.map(({ id, question, language }) => [id, question.id, language.id]),
    [
      ['display-cpp', 'max-rise', 'cpp'],
      ['display-python', 'maze', 'python'],
    ],
  )
  assert.ok(items.every((item) => item.eventId && item.userId && item.name))
  assert.equal(JSON.stringify(items).includes('secret source'), false)
  assert.equal(JSON.stringify(items).includes('display-abandoned'), false)
})

test('个人纪录汇总按全局、题目和语言返回最佳记录及词条组合', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'pioneer-personal-'))
  const db = openDatabase(dir)
  t.after(async () => {
    db.close()
    await rm(dir, { recursive: true, force: true })
  })
  const insert = db.prepare('INSERT INTO operations (id, user_id, data) VALUES (?, ?, ?)')
  const now = Date.now() - 120_000
  const records = [
    { id: 'alice-global', question: 'max-rise', language: 'cpp', indicators: ['source-2'] },
    { id: 'alice-maze', question: 'maze', language: 'python', indicators: ['source-1'] },
  ]
  for (const [index, item] of records.entries()) {
    const operation = createOperation({
      id: item.id,
      language: item.language,
      indicators: item.indicators,
      user: { id: 'alice', name: 'Alice', avatar: null },
      now: now + index * 1000,
    })
    operation.submission = {
      question: item.question,
      language: item.language,
      source: 'private source',
      contracts: item.indicators,
      submittedAt: new Date(now + index * 1000 + 20_000).toISOString(),
      result: { verdict: 'AC', passed: true },
    }
    finishOperation(operation, 'passed', new Date(now + index * 1000 + 20_000).toISOString())
    insert.run(operation.id, 'alice', JSON.stringify(operation))
  }

  const summary = personalRecordSummary(db, 'alice')
  assert.equal(summary.global.id, 'alice-global')
  assert.deepEqual(summary.global.contracts, ['source-2'])
  assert.deepEqual(
    summary.questions.map(({ id, record }) => [id, record.id]),
    [
      ['max-rise', 'alice-global'],
      ['maze', 'alice-maze'],
    ],
  )
  assert.deepEqual(
    summary.languages.map(({ id, record }) => [id, record.id]),
    [
      ['cpp', 'alice-global'],
      ['python', 'alice-maze'],
    ],
  )
  assert.equal(JSON.stringify(summary).includes('private source'), false)
  assert.deepEqual(personalRecordSummary(db, 'nobody'), { global: null, questions: [], languages: [] })
})
