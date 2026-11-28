import assert from 'node:assert/strict'
import { json } from 'node:stream/consumers'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import maze from '../questions/maze.js'
import { METRICS_CONTENT_TYPE } from '../metrics.js'
import { listen, startApi } from './http.js'

const answers = new Map(maze.cases.map(({ input, answer }) => [input, answer]))

function parseMetrics(text) {
  const values = new Map()
  for (const line of text.split('\n')) {
    if (!line || line.startsWith('#')) continue
    const space = line.lastIndexOf(' ')
    values.set(line.slice(0, space), Number(line.slice(space + 1)))
  }
  return values
}

test('/metrics 记录并发、排队等待、编译运行耗时与内存，并在评测异常时归零在途计数', async (t) => {
  const compileMemory = 48 * 1024 * 1024
  const runMemory = 6 * 1024 * 1024
  const compileEntered = Promise.withResolvers()
  const compileRelease = Promise.withResolvers()
  let failNext = false

  const judge = await listen(t, async (req, res) => {
    if (req.method === 'DELETE' && req.url?.startsWith('/file/')) {
      res.end('{}')
      return
    }
    if (failNext) {
      failNext = false
      res.statusCode = 500
      res.end('boom')
      return
    }
    const {
      cmd: [cmd],
    } = await json(req)
    if (cmd.args.includes('analyze.py')) {
      res.end(
        JSON.stringify([
          {
            status: 'Accepted',
            time: 2_000_000,
            runTime: 3_000_000,
            memory: 4 * 1024 * 1024,
            files: { stdout: JSON.stringify({ bytes: 32, codeLines: 1 }), stderr: '' },
          },
        ]),
      )
      return
    }
    if (cmd.copyOutCached?.length) {
      compileEntered.resolve()
      await compileRelease.promise
      await delay(30)
      res.end(
        JSON.stringify([
          {
            status: 'Accepted',
            time: 5_000_000,
            runTime: 5_000_000,
            memory: compileMemory,
            fileIds: { main: 'bin-1' },
            files: { stdout: '', stderr: '' },
          },
        ]),
      )
      return
    }
    const stdout = answers.get(cmd.files[0].content) ?? 'wrong'
    res.end(
      JSON.stringify([
        {
          status: 'Accepted',
          time: 1_500_000,
          runTime: 2_000_000,
          memory: runMemory,
          files: { stdout, stderr: '' },
        },
      ]),
    )
  })

  const { base } = await startApi(t, { ALLOW_GUEST: '1', JUDGE_URL: judge })

  const initialResponse = await fetch(`${base}/metrics`)
  assert.equal(initialResponse.status, 200)
  assert.equal(initialResponse.headers.get('content-type'), METRICS_CONTENT_TYPE)
  assert.equal(initialResponse.headers.get('cache-control'), 'no-store')
  const initial = parseMetrics(await initialResponse.text())
  assert.equal(initial.get('pioneer_judge_inflight{mode="submit"}'), 0)
  assert.equal(initial.get('pioneer_sandbox_inflight{stage="compile"}'), 0)

  const created = await fetch(`${base}/api/operations`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ language: 'c', indicators: ['source-1'] }),
  }).then((r) => r.json())
  const op = await fetch(`${base}/api/operations/${created.id}`).then((r) => r.json())

  const submitPromise = fetch(`${base}/api/operations/${created.id}/submit`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      version: op.version,
      question: maze.id,
      source: 'int main(void) { return 0; }',
    }),
  })

  await compileEntered.promise
  const inflight = parseMetrics(await (await fetch(`${base}/metrics`)).text())
  assert.equal(inflight.get('pioneer_judge_inflight{mode="submit"}'), 1)
  assert.equal(inflight.get('pioneer_sandbox_inflight{stage="compile"}'), 1)

  compileRelease.resolve()
  const submitted = await submitPromise
  assert.equal(submitted.status, 200)

  const after = parseMetrics(await (await fetch(`${base}/metrics`)).text())
  assert.equal(after.get('pioneer_judge_inflight{mode="submit"}'), 0)
  assert.equal(after.get('pioneer_sandbox_inflight{stage="compile"}'), 0)
  assert.equal(after.get('pioneer_judge_evaluations_total{mode="submit",language="c",verdict="AC"}'), 1)
  assert.equal(after.get('pioneer_sandbox_requests_total{stage="analyze",language="c",status="Accepted"}'), 1)
  assert.equal(after.get('pioneer_sandbox_requests_total{stage="compile",language="c",status="Accepted"}'), 1)
  assert.equal(
    after.get('pioneer_sandbox_requests_total{stage="run",language="c",status="Accepted"}'),
    maze.cases.length,
  )
  assert.equal(after.get('pioneer_judge_compile_memory_bytes_sum{language="c"}'), compileMemory)
  assert.equal(after.get('pioneer_judge_run_memory_bytes_sum{language="c"}'), runMemory)
  assert.equal(after.get('pioneer_judge_stage_duration_seconds_count{stage="analyze",language="c"}'), 1)
  assert.equal(after.get('pioneer_judge_stage_duration_seconds_count{stage="compile",language="c"}'), 1)
  assert.equal(after.get('pioneer_judge_stage_duration_seconds_count{stage="run",language="c"}'), 1)
  assert.equal(
    after.get('pioneer_judge_total_duration_seconds_count{mode="submit",language="c",verdict="AC"}'),
    1,
  )
  assert.ok(after.get('pioneer_sandbox_queue_wait_seconds_sum{stage="compile",language="c"}') >= 0.02)

  // 制造一次 go-judge 500 错误，验证在途计数归零并记录 ERROR。
  const nextOp = await fetch(`${base}/api/operations`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ language: 'c', indicators: ['source-1'] }),
  }).then((r) => r.json())
  const nextDetail = await fetch(`${base}/api/operations/${nextOp.id}`).then((r) => r.json())
  failNext = true
  const failed = await fetch(`${base}/api/operations/${nextOp.id}/sample`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      version: nextDetail.version,
      question: maze.id,
      source: 'int main(void) { return 0; }',
    }),
  })
  assert.equal(failed.status, 500)

  const afterError = parseMetrics(await (await fetch(`${base}/metrics`)).text())
  assert.equal(afterError.get('pioneer_judge_inflight{mode="sample"}'), 0)
  assert.equal(afterError.get('pioneer_sandbox_inflight{stage="analyze"}'), 0)
  assert.equal(
    afterError.get('pioneer_judge_evaluations_total{mode="sample",language="c",verdict="ERROR"}'),
    1,
  )
  assert.equal(
    afterError.get('pioneer_sandbox_requests_total{stage="analyze",language="c",status="http_500"}'),
    1,
  )
})
