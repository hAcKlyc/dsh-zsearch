import { appendFile, mkdir, readdir, readFile, stat, unlink } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

const LEVEL_ORDER = { error: 0, warn: 1, info: 2, debug: 3 }
const LEVELS = ['error', 'warn', 'info', 'debug']
// Never persist anything that could carry a credential, even by accident.
const SECRET_KEY = /secret|token|authorization|password|passwd|credential|cookie|api[-_]?key/i
const DAY_MS = 86_400_000
const MAX_STRING = 240
const MAX_FIELDS = 24
const MAX_EVENT = 80
const MAX_EXPORT_BYTES = 5 * 1024 * 1024
const MAX_EXPORT_ENTRIES = 20_000
const FILE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})\.jsonl$/

export function defaultLogDir() {
  return join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'zsearch', 'logs')
}

function pad(value, length = 2) {
  return String(value).padStart(length, '0')
}

/** Local-time stamp: `2026-12-02 01:10:22.482`. */
export function stamp(ts) {
  const d = new Date(ts)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
    + ` ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`
}

function dayName(ts) {
  const d = new Date(ts)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.jsonl`
}

/** Download filename for one export: `zsearch-log-20261202-0110.txt`. */
export function exportFileName(ts) {
  const d = new Date(ts)
  return `zsearch-log-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.txt`
}

function timezoneName() {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || '' } catch { return '' }
}

function normalizeValue(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : String(value)
  if (typeof value === 'boolean') return value
  if (typeof value === 'string') return value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}…` : value
  try {
    const text = JSON.stringify(value)
    if (typeof text !== 'string') return String(value)
    return text.length > MAX_STRING ? `${text.slice(0, MAX_STRING)}…` : text
  } catch {
    return String(value)
  }
}

function normalizeFields(fields) {
  if (!fields || typeof fields !== 'object') return {}
  const out = {}
  let count = 0
  for (const [rawKey, value] of Object.entries(fields)) {
    if (count >= MAX_FIELDS) {
      out.truncated = true
      break
    }
    if (SECRET_KEY.test(rawKey)) continue
    if (value === undefined || value === null || value === '') continue
    const key = String(rawKey).slice(0, 40)
    out[key] = normalizeValue(value)
    count += 1
  }
  return out
}

function normalizeEntry(value) {
  if (!value || typeof value !== 'object' || typeof value.event !== 'string') return null
  const level = LEVEL_ORDER[value.level] === undefined ? 'info' : value.level
  const ts = Number(value.ts)
  if (!Number.isFinite(ts)) return null
  return {
    sn: Number.isFinite(Number(value.sn)) ? Number(value.sn) : 0,
    ts,
    level,
    event: value.event.slice(0, MAX_EVENT),
    fields: normalizeFields(value.fields),
  }
}

function parseLines(text) {
  const out = []
  for (const line of String(text).split('\n')) {
    if (!line) continue
    try {
      const entry = normalizeEntry(JSON.parse(line))
      if (entry) out.push(entry)
    } catch { /* a half-written line is not worth failing an export */ }
  }
  return out
}

function formatFields(fields) {
  return Object.entries(fields ?? {})
    .map(([key, value]) => {
      if (typeof value === 'string') {
        return `${key}=${/[\s"=]/.test(value) ? JSON.stringify(value) : value}`
      }
      return `${key}=${value}`
    })
    .join(' ')
}

function formatEntry(entry) {
  const head = `${stamp(entry.ts)} ${entry.level.toUpperCase().padEnd(5)} ${entry.event}`
  const tail = formatFields(entry.fields)
  return tail ? `${head} ${tail}` : head
}

/**
 * A bounded, credential-scrubbing log timeline.
 *
 * Two layers keep the most recent evidence available without unbounded growth:
 * an in-memory ring for the live session, and one append-only JSONL file per
 * day with a retention window. Every disk operation is best-effort: logging
 * must never break a search.
 */
export function createLogStore(options = {}) {
  const dir = options.dir || defaultLogDir()
  const minLevel = LEVEL_ORDER[options.level] ?? LEVEL_ORDER.info
  const maxEntries = Math.max(10, Number(options.maxEntries) || 2000)
  const maxBytes = Math.max(4096, Number(options.maxBytes) || 2 * 1024 * 1024)
  const retentionDays = Math.max(1, Number(options.retentionDays) || 7)
  const fileMaxBytes = Math.max(64 * 1024, Number(options.fileMaxBytes) || 5 * 1024 * 1024)
  const now = typeof options.now === 'function' ? options.now : Date.now

  const createdAt = now()
  const ring = []
  let ringBytes = 0
  let serial = 0
  let queue = Promise.resolve()
  let prunedDay = ''
  let diskTruncated = false

  const record = (level, event, fields) => {
    const rank = LEVEL_ORDER[level]
    if (rank === undefined || rank > minLevel) return null
    const entry = {
      sn: ++serial,
      ts: now(),
      level,
      event: String(event ?? '').slice(0, MAX_EVENT),
      fields: normalizeFields(fields),
    }
    ring.push(entry)
    ringBytes += JSON.stringify(entry).length
    while (ring.length > maxEntries || ringBytes > maxBytes) {
      const dropped = ring.shift()
      if (!dropped) break
      ringBytes -= JSON.stringify(dropped).length
    }
    if (typeof options.onRecord === 'function') {
      try { options.onRecord(entry) } catch { /* a host logger must not break logging */ }
    }
    queue = queue.then(() => writeEntry(entry)).catch(() => {})
    return entry
  }

  async function ensureDir() {
    await mkdir(dir, { recursive: true, mode: 0o700 })
  }

  async function pruneOnce(day) {
    if (prunedDay === day) return
    prunedDay = day
    const cutoff = now() - retentionDays * DAY_MS
    const names = await readdir(dir)
    for (const name of names) {
      const match = FILE_PATTERN.exec(name)
      if (!match) continue
      const fileDay = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
      if (fileDay + DAY_MS < cutoff) {
        await unlink(join(dir, name)).catch(() => {})
      }
    }
  }

  async function writeEntry(entry) {
    try {
      await ensureDir()
      const name = dayName(entry.ts)
      await pruneOnce(name)
      const file = join(dir, name)
      const line = `${JSON.stringify(entry)}\n`
      let size = 0
      try { size = (await stat(file)).size } catch { size = 0 }
      if (size + Buffer.byteLength(line) > fileMaxBytes) {
        diskTruncated = true
        return
      }
      await appendFile(file, line, { mode: 0o600 })
    } catch { /* disk is optional; the ring still holds the session */ }
  }

  async function readDisk() {
    const names = []
    try {
      for (const name of await readdir(dir)) {
        if (FILE_PATTERN.test(name)) names.push(name)
      }
    } catch { return [] }
    names.sort()
    const cutoff = now() - retentionDays * DAY_MS
    const kept = names.filter((name) => {
      const match = FILE_PATTERN.exec(name)
      const day = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
      return day + DAY_MS >= cutoff
    })
    const entries = []
    let budget = MAX_EXPORT_BYTES
    for (let index = kept.length - 1; index >= 0 && budget > 0; index -= 1) {
      let text
      try { text = await readFile(join(dir, kept[index]), 'utf8') } catch { continue }
      if (text.length > budget) {
        text = text.slice(-budget)
        diskTruncated = true
      }
      budget -= text.length
      for (const entry of parseLines(text)) entries.push(entry)
    }
    return entries
  }

  async function collect() {
    // Each export reports only its own truncation, not a past one.
    diskTruncated = false
    const seen = new Map()
    for (const entry of await readDisk()) {
      seen.set(`${entry.sn}|${entry.ts}|${entry.event}`, entry)
    }
    for (const entry of ring) {
      seen.set(`${entry.sn}|${entry.ts}|${entry.event}`, entry)
    }
    const entries = [...seen.values()].sort((a, b) => a.ts - b.ts || a.sn - b.sn)
    return entries.slice(-MAX_EXPORT_ENTRIES)
  }

  function render(entries, meta = {}) {
    const tz = meta.timezone || timezoneName()
    // Retrieval failures are warnings (the request still completes) but they are
    // still what support looks for first, so the summary accepts both.
    const isFailure = (entry) => entry.level === 'error' || /(?:^|\.)(?:error|fail|failed)$/.test(entry.event)
    const lastFailure = [...entries].reverse().find(isFailure) ?? null
    const lines = [
      '=== ZSearch 日志 ===',
      `插件      dsh-zsearch ${meta.version || '未知版本'}`,
      `宿主      DSH${meta.dsh ? ` ${meta.dsh}` : ''} · ${meta.platform || process.platform} ${meta.arch || process.arch}`
        + (tz ? ` · ${tz}` : ''),
      `知乎      CLI ${meta.cli || '未检测到'} · Skill ${meta.skill || '未检测到'}`
        + (meta.skillPath ? ` (${meta.skillPath})` : ''),
      `导出      ${stamp(now())} · 本次会话 ${ring.length} 条 · 时间线 ${entries.length} 条`,
      '提示      导出包含搜索词，不包含 Access Secret。',
    ]
    if (diskTruncated) lines.push('注意      日志超过导出上限，较早的记录已截断。')
    if (meta.lastRun) {
      lines.push('', '--- 最近一次检索 ---', JSON.stringify(meta.lastRun, null, 2))
    }
    if (lastFailure) {
      lines.push('', '--- 最近一次失败 ---', formatEntry(lastFailure))
    }
    lines.push('', '--- 时间线 ---')
    if (!entries.length) lines.push('（暂无日志）')
    for (const entry of entries) lines.push(formatEntry(entry))
    return `${lines.join('\n')}\n`
  }

  return {
    dir,
    record,
    error: (event, fields) => record('error', event, fields),
    warn: (event, fields) => record('warn', event, fields),
    info: (event, fields) => record('info', event, fields),
    debug: (event, fields) => record('debug', event, fields),
    recent: (count = 50) => ring.slice(-Math.max(1, count)),
    stats: () => ({ entries: ring.length, bytes: ringBytes, createdAt, dir, truncated: diskTruncated }),
    flush: () => queue,
    exportText: async (meta = {}) => render(await collect(), meta),
  }
}

export const logLevels = LEVELS
