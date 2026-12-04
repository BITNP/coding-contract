import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildLeaderboards, rankRecords } from '../src/leaderboard.js'

const record = ({ id, userId, score, question, language, durationMs = 20_000 }) => ({
  id,
  userId,
  score,
  durationMs,
  question: { id: question, title: question },
  language: { id: language, name: language },
  finishedAt: new Date(1_700_000_000_000).toISOString(),
})

test('每个榜单只保留用户的分类最佳成绩并正确排名', () => {
  const records = [
    record({ id: 'a1', userId: 'alice', score: 5, question: 'maze', language: 'cpp' }),
    record({ id: 'a2', userId: 'alice', score: 9, question: 'maze', language: 'cpp' }),
    record({ id: 'b1', userId: 'bob', score: 7, question: 'maze', language: 'python' }),
  ]
  assert.deepEqual(
    rankRecords(records).map(({ id, rank }) => [id, rank]),
    [
      ['a2', 1],
      ['b1', 2],
    ],
  )
})

test('题目榜和语言榜只包含实际有成绩的分类', () => {
  const records = [
    record({ id: 'a1', userId: 'alice', score: 5, question: 'max-rise', language: 'cpp' }),
    record({ id: 'b1', userId: 'bob', score: 7, question: 'maze', language: 'python' }),
  ]
  const boards = buildLeaderboards(records)
  assert.deepEqual(
    boards.map(({ key }) => key),
    ['global', 'question:max-rise', 'question:maze', 'language:cpp', 'language:python'],
  )
  const maze = boards.find(({ key }) => key === 'question:maze')
  assert.deepEqual(
    rankRecords(records, maze.filter).map(({ userId }) => userId),
    ['bob'],
  )
})
