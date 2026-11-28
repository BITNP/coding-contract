const MiB = 1024 * 1024
const QUEUE_WAIT_BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60]
const DURATION_BUCKETS = [0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 20, 45, 90]
const COMPILE_MEMORY_BUCKETS = [1, 4, 16, 32, 64, 128, 256, 512, 1024, 1536].map((n) => n * MiB)
const RUN_MEMORY_BUCKETS = [1, 4, 16, 32, 64, 128, 256, 512].map((n) => n * MiB)

export const METRICS_CONTENT_TYPE = 'text/plain; version=0.0.4; charset=utf-8'

function escapeLabelValue(value) {
  return String(value).replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/"/g, '\\"')
}

function labelKey(labelNames, labels) {
  return labelNames.map((name) => `${name}="${escapeLabelValue(labels[name] ?? '')}"`).join(',')
}

function formatSeries(name, key, value, extra = '') {
  const merged = key && extra ? `${key},${extra}` : key || extra
  return merged ? `${name}{${merged}} ${value}` : `${name} ${value}`
}

function createCounter(name, help, labelNames) {
  const values = new Map()
  return {
    inc(labels, delta = 1) {
      const key = labelKey(labelNames, labels)
      values.set(key, (values.get(key) || 0) + delta)
    },
    render(lines) {
      lines.push(`# HELP ${name} ${help}`, `# TYPE ${name} counter`)
      for (const [key, value] of [...values.entries()].sort(([a], [b]) => a.localeCompare(b))) {
        lines.push(formatSeries(name, key, value))
      }
    },
  }
}

function createGauge(name, help, labelNames) {
  const values = new Map()
  return {
    inc(labels, delta = 1) {
      const key = labelKey(labelNames, labels)
      values.set(key, (values.get(key) || 0) + delta)
    },
    dec(labels, delta = 1) {
      const key = labelKey(labelNames, labels)
      values.set(key, (values.get(key) || 0) - delta)
    },
    set(labels, value) {
      values.set(labelKey(labelNames, labels), value)
    },
    render(lines) {
      lines.push(`# HELP ${name} ${help}`, `# TYPE ${name} gauge`)
      for (const [key, value] of [...values.entries()].sort(([a], [b]) => a.localeCompare(b))) {
        lines.push(formatSeries(name, key, value))
      }
    },
  }
}

function createHistogram(name, help, labelNames, buckets) {
  const entries = new Map()
  return {
    observe(labels, value) {
      if (!Number.isFinite(value) || value < 0) return
      const key = labelKey(labelNames, labels)
      let entry = entries.get(key)
      if (!entry) {
        entry = { counts: new Array(buckets.length).fill(0), sum: 0, count: 0 }
        entries.set(key, entry)
      }
      for (let i = 0; i < buckets.length; i++) {
        if (value <= buckets[i]) entry.counts[i]++
      }
      entry.sum += value
      entry.count++
    },
    render(lines) {
      lines.push(`# HELP ${name} ${help}`, `# TYPE ${name} histogram`)
      for (const [key, entry] of [...entries.entries()].sort(([a], [b]) => a.localeCompare(b))) {
        for (let i = 0; i < buckets.length; i++) {
          lines.push(formatSeries(`${name}_bucket`, key, entry.counts[i], `le="${buckets[i]}"`))
        }
        lines.push(formatSeries(`${name}_bucket`, key, entry.count, 'le="+Inf"'))
        lines.push(formatSeries(`${name}_sum`, key, entry.sum))
        lines.push(formatSeries(`${name}_count`, key, entry.count))
      }
    },
  }
}

export function createJudgeMetrics() {
  const judgeInflight = createGauge(
    'pioneer_judge_inflight',
    'Number of evaluations currently in flight.',
    ['mode'],
  )
  const sandboxInflight = createGauge(
    'pioneer_sandbox_inflight',
    'Number of go-judge /run requests currently in flight.',
    ['stage'],
  )
  const sandboxRequests = createCounter(
    'pioneer_sandbox_requests_total',
    'Total go-judge /run requests by stage, language, and status.',
    ['stage', 'language', 'status'],
  )
  const sandboxQueueWait = createHistogram(
    'pioneer_sandbox_queue_wait_seconds',
    'Estimated go-judge queue and dispatch wait time in seconds.',
    ['stage', 'language'],
    QUEUE_WAIT_BUCKETS,
  )
  const stageDuration = createHistogram(
    'pioneer_judge_stage_duration_seconds',
    'Wall-clock duration of each evaluation stage in seconds.',
    ['stage', 'language'],
    DURATION_BUCKETS,
  )
  const compileMemory = createHistogram(
    'pioneer_judge_compile_memory_bytes',
    'Peak memory reported by go-judge during compilation in bytes.',
    ['language'],
    COMPILE_MEMORY_BUCKETS,
  )
  const runMemory = createHistogram(
    'pioneer_judge_run_memory_bytes',
    'Peak memory across executed test cases in bytes.',
    ['language'],
    RUN_MEMORY_BUCKETS,
  )
  const totalDuration = createHistogram(
    'pioneer_judge_total_duration_seconds',
    'End-to-end wall-clock evaluation duration in seconds.',
    ['mode', 'language', 'verdict'],
    DURATION_BUCKETS,
  )
  const evaluations = createCounter(
    'pioneer_judge_evaluations_total',
    'Total completed evaluations by mode, language, and verdict.',
    ['mode', 'language', 'verdict'],
  )

  for (const mode of ['sample', 'submit']) judgeInflight.set({ mode }, 0)
  for (const stage of ['analyze', 'compile', 'run']) sandboxInflight.set({ stage }, 0)

  const collectors = [
    judgeInflight,
    sandboxInflight,
    sandboxRequests,
    sandboxQueueWait,
    stageDuration,
    compileMemory,
    runMemory,
    totalDuration,
    evaluations,
  ]

  return {
    judgeInflight,
    sandboxInflight,
    sandboxRequests,
    sandboxQueueWait,
    stageDuration,
    compileMemory,
    runMemory,
    totalDuration,
    evaluations,
    render() {
      const lines = []
      for (const collector of collectors) collector.render(lines)
      return `${lines.join('\n')}\n`
    },
  }
}

export const judgeMetrics = createJudgeMetrics()
