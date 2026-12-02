import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createLogStore, exportFileName, stamp } from '../lib/logs.js'

const NOW = new Date(2026, 11, 2, 1, 10, 22, 482).getTime()

function makeStore(overrides = {}) {
  const dir = overrides.dir ?? mkdtempSync(join(tmpdir(), 'zsearch-logs-'))
  return { dir, store: createLogStore({ dir, now: () => NOW, ...overrides }) }
}

// The ring is bounded and keeps the newest entries.
{
  const { store } = makeStore({ maxEntries: 10, level: 'info' })
  for (let i = 1; i <= 25; i += 1) store.record('info', 'test.entry', { i })
  assert.equal(store.stats().entries, 10)
  const recent = store.recent(10)
  assert.deepEqual(recent.map((entry) => entry.fields.i), [16, 17, 18, 19, 20, 21, 22, 23, 24, 25])
}

// Level filtering keeps the configured threshold.
{
  const { store } = makeStore({ level: 'warn' })
  assert.equal(store.record('info', 'test.info'), null)
  assert.equal(store.record('debug', 'test.debug'), null)
  assert.ok(store.record('warn', 'test.warn'))
  assert.ok(store.record('error', 'test.error'))
  const events = store.recent(10).map((entry) => entry.event)
  assert.deepEqual(events, ['test.warn', 'test.error'])
}

// Credential-looking fields never reach the ring or the export.
{
  const { store } = makeStore()
  store.record('error', 'auth.failed', {
    source: 'zhihu',
    secret: 'super-secret-value',
    Authorization: 'Bearer abc123',
    access_token: 'tok_live_1',
    message: 'Authorization failed',
  })
  const exported = await store.exportText({ version: '0.0.0-test' })
  assert.ok(!exported.includes('super-secret-value'))
  assert.ok(!exported.includes('abc123'))
  assert.ok(!exported.includes('tok_live_1'))
  assert.match(exported, /message="Authorization failed"/)
  assert.match(exported, /source=zhihu/)
}

// The same entry is exported once even though it lives in ring and disk.
{
  const { store } = makeStore()
  store.record('info', 'retrieve.sources', { queries: 2, ms: 180 })
  store.record('warn', 'retrieve.error', { source: 'web', code: 'NETWORK_ERROR', count: 1 })
  await store.flush()
  const exported = await store.exportText({ version: '0.0.0-test' })
  assert.equal(exported.match(/retrieve\.sources/g).length, 1, 'ring and disk dedupe to one line')
  // The failing entry is summarized once and appears once in the timeline.
  assert.equal(exported.match(/retrieve\.error/g).length, 2, 'one timeline row plus the failure summary')
  assert.match(exported, /^=== ZSearch 日志 ===/m)
  assert.match(exported, /--- 时间线 ---/)
  assert.match(exported, /NETWORK_ERROR/)
}

// Disk history survives an empty process and is merged ahead of the ring.
{
  const dir = mkdtempSync(join(tmpdir(), 'zsearch-logs-'))
  const first = createLogStore({ dir, now: () => NOW })
  first.record('error', 'retrieve.error', { source: 'zhihu', code: 'Code 20001' })
  await first.flush()
  const second = createLogStore({ dir, now: () => NOW + 1000 })
  const exported = await second.exportText({ version: '0.0.0-test' })
  assert.match(exported, /Code 20001/)
  assert.match(exported, /--- 最近一次失败 ---/)
}

// Files older than the retention window are pruned on the first write.
{
  const dir = mkdtempSync(join(tmpdir(), 'zsearch-logs-'))
  writeFileSync(join(dir, '2020-01-01.jsonl'), '{"event":"old"}\n')
  const store = createLogStore({ dir, now: () => NOW, retentionDays: 7 })
  store.record('info', 'fresh')
  await store.flush()
  const names = readdirSync(dir)
  assert.ok(!names.includes('2020-01-01.jsonl'), 'expired log file removed')
  assert.ok(names.includes('2026-12-02.jsonl'), 'today log file written')
}

// An unwritable location degrades to memory only and never throws.
{
  const dir = mkdtempSync(join(tmpdir(), 'zsearch-logs-'))
  const blocker = join(dir, 'not-a-dir')
  writeFileSync(blocker, 'x')
  const store = createLogStore({ dir: blocker, now: () => NOW })
  assert.doesNotThrow(() => store.record('error', 'disk.broken'))
  await store.flush()
  assert.equal(store.stats().entries, 1)
  const exported = await store.exportText({ version: '0.0.0-test' })
  assert.match(exported, /disk\.broken/)
}

// Header, filename and local-time formatting are stable for support.
{
  const { store } = makeStore()
  store.record('info', 'retrieve.done', { cached: false, candidates: 0 })
  const exported = await store.exportText({
    version: '0.4.0',
    dsh: '0.2.2-rc.5',
    platform: 'darwin',
    arch: 'arm64',
    cli: 'zhihu-cli 0.6.3',
    skill: '0.7.5',
    skillPath: '/tmp/zhihu',
    lastRun: { query: 'DeepSeek', candidates: 0 },
  })
  assert.match(exported, /dsh-zsearch 0\.4\.0/)
  assert.match(exported, /DSH 0\.2\.2-rc\.5 · darwin arm64/)
  assert.match(exported, /CLI zhihu-cli 0\.6\.3 · Skill 0\.7\.5 \(\/tmp\/zhihu\)/)
  assert.match(exported, /--- 最近一次检索 ---/)
  assert.match(exported, /"candidates": 0/)
  assert.match(exported, /提示      导出包含搜索词，不包含 Access Secret。/)
  assert.equal(exportFileName(NOW), 'zsearch-log-20261202-0110.txt')
  assert.match(stamp(NOW), /^2026-12-02 01:10:22\.482$/)
}

// onRecord mirrors every accepted entry exactly once.
{
  const seen = []
  const dir = mkdtempSync(join(tmpdir(), 'zsearch-logs-'))
  const store = createLogStore({ dir, now: () => NOW, onRecord: (entry) => seen.push(entry.event) })
  store.record('info', 'a')
  store.record('debug', 'b')
  assert.deepEqual(seen, ['a'])
}

console.log('log store ok')
console.log('  ring bound, level filter, redaction, dedupe, retention, disk failure, export header')
