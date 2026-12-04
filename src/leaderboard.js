const questionOrder = new Map([
  ['max-rise', 0],
  ['channel-schedule', 1],
  ['maze', 2],
])

const compareRecords = (left, right) =>
  right.score - left.score ||
  left.durationMs - right.durationMs ||
  Date.parse(left.finishedAt) - Date.parse(right.finishedAt) ||
  String(left.id).localeCompare(String(right.id))

export function rankRecords(records, filter = () => true) {
  const users = new Set()
  return records
    .filter(filter)
    .sort(compareRecords)
    .filter((record) => {
      if (users.has(record.userId)) return false
      users.add(record.userId)
      return true
    })
    .slice(0, 50)
    .map((record, index) => ({ ...record, rank: index + 1 }))
}

export function buildLeaderboards(records) {
  const boards = [
    {
      key: 'global',
      scope: 'global',
      title: '全局最高分榜',
      shortTitle: '全局',
      filter: () => true,
    },
  ]
  const questions = new Map()
  const languages = new Map()
  for (const record of records) {
    questions.set(record.question.id, record.question)
    languages.set(record.language.id, record.language)
  }
  for (const question of [...questions.values()].sort(
    (left, right) =>
      (questionOrder.get(left.id) ?? Number.MAX_SAFE_INTEGER) -
        (questionOrder.get(right.id) ?? Number.MAX_SAFE_INTEGER) ||
      left.title.localeCompare(right.title, 'zh-CN'),
  )) {
    boards.push({
      key: `question:${question.id}`,
      scope: 'question',
      title: `${question.title}最高分榜`,
      shortTitle: question.title,
      filter: (record) => record.question.id === question.id,
    })
  }
  for (const language of [...languages.values()].sort((left, right) =>
    left.name.localeCompare(right.name, 'zh-CN'),
  )) {
    boards.push({
      key: `language:${language.id}`,
      scope: 'language',
      title: `${language.name}最高分榜`,
      shortTitle: language.name,
      filter: (record) => record.language.id === language.id,
    })
  }
  return boards
}
