import { readFileSync } from 'node:fs'
import { performance } from 'node:perf_hooks'
import { selectionErrors } from '../shared/contracts.js'
import { checkContracts, memoryLimit } from '../shared/checks.js'
import { languageById } from '../shared/languages.js'
import { judgeMetrics } from './metrics.js'
import { runtimes } from './runtimes.js'

const analyzer = readFileSync(new URL('./analyze.py', import.meta.url), 'utf8')
const MiB = 1024 * 1024
const statusCodes = {
  'Time Limit Exceeded': 'TLE',
  'Memory Limit Exceeded': 'MLE',
  'Output Limit Exceeded': 'OLE',
  'Nonzero Exit Status': 'RE',
  Signalled: 'RE',
}

const environment = ['PATH=/usr/bin:/bin', 'LANG=C.UTF-8', 'HOME=/w', 'TMPDIR=/tmp']
const roundMs = (seconds) => Math.round(seconds * 1000 * 100) / 100

function caseVerdict(run, answer, limit) {
  if (run.memory > limit) return 'MLE'
  if (run.status !== 'Accepted') return statusCodes[run.status] || 'ERROR'
  return run.files.stdout.trim() === answer ? 'AC' : 'WA'
}

async function sandbox(cmd, { stage, language }) {
  judgeMetrics.sandboxInflight.inc({ stage })
  const started = performance.now()
  let recorded = false
  try {
    const response = await fetch(`${process.env.JUDGE_URL || 'http://127.0.0.1:5050'}/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        cmd: [
          {
            env: environment,
            cpuLimit: 5e9,
            clockLimit: 10e9,
            memoryLimit: 512 * MiB,
            procLimit: 64,
            files: [{ content: '' }, { name: 'stdout', max: MiB }, { name: 'stderr', max: MiB }],
            ...cmd,
          },
        ],
      }),
    })
    if (!response.ok) {
      judgeMetrics.sandboxRequests.inc({ stage, language, status: `http_${response.status}` })
      recorded = true
      throw new Error(`评测服务响应 ${response.status}`)
    }
    const [result] = await response.json()
    const wallSeconds = (performance.now() - started) / 1000
    const execNs = Number.isFinite(result.runTime)
      ? result.runTime
      : Number.isFinite(result.time)
        ? result.time
        : 0
    const queueWaitSeconds = Math.max(0, wallSeconds - execNs / 1e9)
    judgeMetrics.sandboxRequests.inc({ stage, language, status: result.status || 'unknown' })
    judgeMetrics.sandboxQueueWait.observe({ stage, language }, queueWaitSeconds)
    recorded = true
    return { result, wallSeconds, queueWaitSeconds }
  } catch (error) {
    if (!recorded) judgeMetrics.sandboxRequests.inc({ stage, language, status: 'error' })
    throw error
  } finally {
    judgeMetrics.sandboxInflight.dec({ stage })
  }
}

export async function evaluate({ source, language, indicators, question, mode = 'submit', onSummary }) {
  const errors = selectionErrors(indicators, language)
  if (errors.length) throw Object.assign(new Error(errors.join('；')), { status: 400 })
  if (typeof source !== 'string' || !source.trim())
    throw Object.assign(new Error('请填写源码'), { status: 400 })

  const { filename } = languageById[language]
  const runtime = runtimes[language]
  const copyIn = { [filename]: { content: source } }
  const cachedFiles = []
  const started = performance.now()
  let verdict = 'ERROR'
  let passed = false
  let executedCases = 0
  let totalCases = 0
  let queueWaitSeconds = 0
  let analyzeSeconds = 0
  let compileSeconds = 0
  let compileMemoryBytes = 0
  let runWallSeconds = 0
  let maxCaseCpuMs = 0
  let peakMemoryBytes = 0

  judgeMetrics.judgeInflight.inc({ mode })
  try {
    const analyzedCall = await sandbox(
      {
        args: ['/usr/bin/python3', 'analyze.py', language, filename],
        copyIn: { ...copyIn, 'analyze.py': { content: analyzer } },
      },
      { stage: 'analyze', language },
    )
    const analyzed = analyzedCall.result
    analyzeSeconds = analyzedCall.wallSeconds
    queueWaitSeconds += analyzedCall.queueWaitSeconds
    judgeMetrics.stageDuration.observe({ stage: 'analyze', language }, analyzeSeconds)
    if (analyzed.status !== 'Accepted')
      throw new Error(analyzed.files?.stderr || analyzed.error || '源码分析未完成')
    const facts = JSON.parse(analyzed.files.stdout)
    const inputs = mode === 'sample' ? question.cases.slice(0, 1) : question.cases
    totalCases = inputs.length
    const result = {
      mode,
      verdict: 'CE',
      passed: false,
      checks: [],
      cases: [],
      totalCases: inputs.length,
      timeMs: 0,
      memoryBytes: 0,
      sourceBytes: facts.bytes,
      codeLines: facts.codeLines,
      message: facts.error || '',
    }
    if (facts.error) {
      verdict = result.verdict
      return result
    }

    let runFiles = copyIn
    if (runtime.compile) {
      const compiledCall = await sandbox(
        {
          args: runtime.compile,
          env: [...environment, ...(runtime.compileEnv || [])],
          cpuLimit: 60e9,
          clockLimit: 90e9,
          memoryLimit: 1536 * MiB,
          copyIn,
          copyOutCached: runtime.artifact ? [runtime.artifact] : [],
        },
        { stage: 'compile', language },
      )
      const compiled = compiledCall.result
      compileSeconds = compiledCall.wallSeconds
      queueWaitSeconds += compiledCall.queueWaitSeconds
      judgeMetrics.stageDuration.observe({ stage: 'compile', language }, compileSeconds)
      if (Number.isFinite(compiled.memory)) {
        compileMemoryBytes = compiled.memory
        judgeMetrics.compileMemory.observe({ language }, compiled.memory)
      }
      cachedFiles.push(...Object.values(compiled.fileIds || {}))
      if (compiled.status !== 'Accepted') {
        result.verdict = compiled.status === 'Internal Error' ? 'ERROR' : 'CE'
        result.message = compiled.files?.stderr || compiled.files?.stdout || compiled.error || compiled.status
        result.checks = checkContracts(indicators, facts, source)
        verdict = result.verdict
        return result
      }
      if (runtime.artifact) {
        const fileId = compiled.fileIds?.[runtime.artifact]
        if (!fileId) throw new Error('评测服务未返回编译产物')
        runFiles = { [runtime.artifact]: { fileId } }
      }
    }

    result.verdict = 'AC'
    const limit = memoryLimit(indicators, question.memoryLimitBytes)
    for (const [index, item] of inputs.entries()) {
      const runCall = await sandbox(
        {
          args: runtime.run,
          copyIn: runFiles,
          cpuLimit: question.timeLimitMs * 1e6,
          clockLimit: question.timeLimitMs * 3e6,
          // 固定运行环境，合约预算在运行后判定，避免限额改变内核回收行为。
          memoryLimit: question.memoryLimitBytes,
          files: [{ content: item.input }, { name: 'stdout', max: 4096 }, { name: 'stderr', max: 4096 }],
        },
        { stage: 'run', language },
      )
      const run = runCall.result
      runWallSeconds += runCall.wallSeconds
      queueWaitSeconds += runCall.queueWaitSeconds
      const caseOutcome = caseVerdict(run, item.answer, limit)
      const timeMs = run.time / 1e6
      result.timeMs = Math.max(result.timeMs, timeMs)
      result.memoryBytes = Math.max(result.memoryBytes, run.memory)
      result.cases.push({ number: index + 1, verdict: caseOutcome, timeMs, memoryBytes: run.memory })
      if (caseOutcome !== 'AC') {
        result.verdict = caseOutcome
        const diagnostic = mode === 'sample' && (run.files?.stderr || run.error)
        result.message = diagnostic || `第 ${index + 1} 组数据：${caseOutcome}`
        break
      }
    }
    if (result.cases.length) {
      judgeMetrics.stageDuration.observe({ stage: 'run', language }, runWallSeconds)
      if (Number.isFinite(result.memoryBytes)) {
        judgeMetrics.runMemory.observe({ language }, result.memoryBytes)
      }
    }
    result.checks = checkContracts(
      indicators,
      { ...facts, memoryBytes: result.memoryBytes, memoryExceeded: result.verdict === 'MLE' },
      source,
    )
    result.passed =
      result.verdict === 'AC' && result.checks.every(({ status }) => status === 'passed' || status === 'manual')
    verdict = result.verdict
    passed = result.passed
    executedCases = result.cases.length
    maxCaseCpuMs = result.timeMs
    peakMemoryBytes = result.memoryBytes
    return result
  } finally {
    if (cachedFiles.length) {
      await Promise.allSettled(
        cachedFiles.map((fileId) =>
          fetch(`${process.env.JUDGE_URL || 'http://127.0.0.1:5050'}/file/${encodeURIComponent(fileId)}`, {
            method: 'DELETE',
          }),
        ),
      )
    }
    const totalSeconds = (performance.now() - started) / 1000
    judgeMetrics.judgeInflight.dec({ mode })
    judgeMetrics.evaluations.inc({ mode, language, verdict })
    judgeMetrics.totalDuration.observe({ mode, language, verdict }, totalSeconds)
    onSummary?.({
      mode,
      question: question.id,
      language,
      verdict,
      passed,
      cases: executedCases,
      totalCases,
      queueWaitMs: roundMs(queueWaitSeconds),
      analyzeMs: roundMs(analyzeSeconds),
      compileMs: roundMs(compileSeconds),
      compileMemoryBytes,
      runWallMs: roundMs(runWallSeconds),
      maxCaseCpuMs: Math.round(maxCaseCpuMs * 100) / 100,
      peakMemoryBytes,
      totalMs: roundMs(totalSeconds),
    })
  }
}
