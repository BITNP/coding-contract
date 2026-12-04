import { Router } from 'express'
import { languageById } from '../shared/languages.js'
import { questions } from './questions/index.js'

const compareRecords = (left, right) =>
  right.score - left.score ||
  left.durationMs - right.durationMs ||
  Date.parse(left.finishedAt) - Date.parse(right.finishedAt) ||
  String(left.id).localeCompare(String(right.id))

function displayRecord(operation, durationMs) {
  const submission = operation.submission
  const question = submission && questions[submission.question]
  const language = submission && languageById[submission.language]
  if (!question || !language || !Number.isFinite(operation.score)) return null
  const reviewedAt = operation.review?.at ?? null
  return {
    id: operation.id,
    eventId: `${operation.id}:${operation.score}:${reviewedAt ?? operation.finishedAt}`,
    userId: operation.user.id,
    name: operation.user.name,
    avatar: operation.user.avatar ?? null,
    score: operation.score,
    durationMs,
    question: { id: question.id, title: question.title },
    language: { id: language.id, name: language.name },
    contracts: operation.contracts,
    submittedAt: submission.submittedAt ?? operation.finishedAt,
    finishedAt: operation.finishedAt,
    reviewedAt,
  }
}

export function displayRecords(db) {
  const records = db.prepare(`
    SELECT data, duration_ms
    FROM operations
    WHERE finished_at IS NOT NULL AND score > 0
    ORDER BY finished_at, id
  `)

  return records
    .all()
    .map(({ data, duration_ms }) => displayRecord(JSON.parse(data), duration_ms))
    .filter(Boolean)
}

export function personalRecordSummary(db, userId) {
  const rows = db
    .prepare(`
      SELECT data, duration_ms
      FROM operations
      WHERE user_id = ? AND finished_at IS NOT NULL AND score > 0
      ORDER BY finished_at, id
    `)
    .all(userId)
  const records = rows
    .map(({ data, duration_ms }) => displayRecord(JSON.parse(data), duration_ms))
    .filter(Boolean)
    .sort(compareRecords)
  const bestBy = (identify) => {
    const best = new Map()
    for (const record of records) {
      const id = identify(record)
      if (!best.has(id)) best.set(id, record)
    }
    return best
  }
  const questionBest = bestBy((record) => record.question.id)
  const languageBest = bestBy((record) => record.language.id)
  return {
    global: records[0] || null,
    questions: Object.values(questions).flatMap((question) => {
      const record = questionBest.get(question.id)
      return record ? [{ id: question.id, title: question.title, record }] : []
    }),
    languages: [...languageBest.values()]
      .sort((left, right) => left.language.name.localeCompare(right.language.name))
      .map((record) => ({
        id: record.language.id,
        name: record.language.name,
        record,
      })),
  }
}

export function displayBoard(db) {
  return Router().get('/', (_req, res) => {
    res.set('Cache-Control', 'no-store').json({ serverTime: Date.now(), records: displayRecords(db) })
  })
}
