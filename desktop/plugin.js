/**
 * hermes-cost-meter — DeepSeek spend for the focused Hermes desktop chat.
 *
 * Shows the session total, the price of every answer, the DeepSeek peak /
 * off-peak window with a live countdown bar, and (when the agent half is
 * loaded) the exact lifetime cost and account balance from the backend.
 * Prices are shown in USD, CNY or RUB, converted from the token-priced USD
 * estimate at the current FX rate (refreshed every 6 hours).
 *
 * Surfaces:
 *   statusBar.right — session · last answer, popover with balance + settings
 *   statusBar.right — peak / off-peak chip with a progress bar
 *   palette         — "DeepSeek spend" toast
 *
 * Languages: ru / zh / en, following the app's <html lang>.
 * Plain ESM, loaded uncompiled: UI is jsx() calls, not JSX syntax.
 */

import { atom, host, Popover, PopoverContent, PopoverTrigger, useValue } from '@hermes/plugin-sdk'
import { useEffect, useRef, useState } from 'react'
import { jsx, jsxs } from 'react/jsx-runtime'

const ID = 'hermes-cost-meter'

// Official DeepSeek off-peak snapshot (agent/usage_pricing.py, deepseek-pricing-2026-09-10).
// USD per 1M tokens: input (cache miss), output, cache read.
const RATES = [
  { re: /deepseek[-_/ ]?v?4?\.?1?[-_ ]?pro|deepseek-v4-pro/i, input: 0.66, output: 1.98, cacheRead: 0.022 },
  { re: /deepseek[-_/ ]?(flash|chat|reasoner)|deepseek-v4\.1-flash|deepseek-v4-flash/i, input: 0.15, output: 0.6, cacheRead: 0.003 }
]

// DeepSeek peak = Beijing (UTC+8) weekdays 09:00–12:00 and 14:00–18:00,
// billed at 2× the off-peak rate above (Hermes' pricing comment lists the same
// windows in UTC: Mon–Fri 01–04 + 06–10).
const BJ_OFFSET_MS = 8 * 3600 * 1000
const PEAK_WINDOWS_MIN = [
  [9 * 60, 12 * 60],
  [14 * 60, 18 * 60]
]
const PEAK_MULTIPLIER = 2
const CABINET_URL = 'https://platform.deepseek.com/usage'

const DEFAULTS = { currency: 'CNY', fx: null }

const LOCALES = {
  ru: {
    title: 'Расход сессии',
    session: 'Сессия (с открытия)',
    sessionLifetime: 'Всего',
    today: 'Сегодня',
    prompt: 'Последний ответ',
    promptLive: 'Текущий ответ',
    tokens: 'Токены',
    input: 'вход',
    cacheRead: 'кэш',
    output: 'выход',
    calls: 'Вызовов API',
    none: 'Пока нет данных — отправьте сообщение.',
    empty: '—',
    estimate: '≈ оценка по токенам, тариф DeepSeek.',
    subagents: 'Сабагенты',
    chipTip: 'Расход DeepSeek: сессия · последний ответ',
    lifetime: 'Итог по всей сессии — колонка Cost в списке сессий.',
    peak: 'пик',
    offPeak: 'off-peak',
    peakTip: 'Пиковые часы DeepSeek: пн–пт 09:00–12:00 и 14:00–18:00 (Пекин), тариф ×2.',
    nextPeak: 'До пиковых часов',
    nextOffPeak: 'До off-peak',
    schedule: 'Пиковые часы',
    windows: 'Окна (ваше время)',
    localNote: 'В пиковые часы тариф ×2.',
    cabinet: 'Кабинет DeepSeek',
    history: 'История сессии',
    histRest: 'Ещё {n} ответов сегодня (не поместились в 50)',
    daily: 'Расход по дням',
    week: 'За 7 дней',
    todayLower: 'сегодня',
    approx: '≈ оценка по вызовам: контекст по cache-read + ответ, плоский тариф.',
    needBackend: 'Нужна серверная половина плагина — без неё данных нет.',
    settingsSub: 'Валюта, в которой считаются расходы и баланс.',
    fxNote: at => `Курс USD обновляется в фоне раз в 6 часов. Последнее обновление — ${at}.`,
    yesterday: 'вчера',
    currency: 'Валюта',
    balance: 'Баланс',
    paletteLine: (session, answer, tier, change, input, cache, output) =>
      `DeepSeek ≈ сессия ${session} · ответ ${answer} · ${tier}, смена через ${change} · ${input} in / ${cache} cache / ${output} out`,
  },
  en: {
    title: 'Session spend',
    session: 'Session (since open)',
    sessionLifetime: 'Total',
    today: 'Today',
    prompt: 'Last answer',
    promptLive: 'Current answer',
    tokens: 'Tokens',
    input: 'input',
    cacheRead: 'cache',
    output: 'output',
    calls: 'API calls',
    none: 'No data yet — send a message.',
    empty: '—',
    estimate: '≈ estimated from tokens at DeepSeek rates.',
    subagents: 'Subagents',
    chipTip: 'DeepSeek spend: session · last answer',
    lifetime: 'Lifetime total — the Cost column in the session list.',
    peak: 'peak',
    offPeak: 'off-peak',
    peakTip: 'DeepSeek peak hours: Mon–Fri 09:00–12:00 and 14:00–18:00 Beijing time, ×2 rate.',
    nextPeak: 'Until peak',
    nextOffPeak: 'Until off-peak',
    schedule: 'Peak hours',
    windows: 'Windows (your time)',
    localNote: 'Peak hours are billed at ×2.',
    cabinet: 'DeepSeek console',
    history: 'Session history',
    histRest: '{n} more answers today (beyond the last 50)',
    daily: 'Spend by day',
    week: 'Last 7 days',
    todayLower: 'today',
    approx: '≈ per-call estimate: context at cache-read + answer, flat rate.',
    needBackend: 'Needs the plugin backend half — the data is unavailable without it.',
    settingsSub: 'The currency every spend and balance figure is shown in.',
    fxNote: at => `The USD rate refreshes in the background every 6 hours. Last update — ${at}.`,
    yesterday: 'yesterday',
    currency: 'Currency',
    balance: 'Balance',
    paletteLine: (session, answer, tier, change, input, cache, output) =>
      `DeepSeek ≈ session ${session} · answer ${answer} · ${tier}, switches in ${change} · ${input} in / ${cache} cache / ${output} out`,
  },
  zh: {
    title: '会话花费',
    session: '会话（自打开以来）',
    sessionLifetime: '总计',
    today: '今天',
    prompt: '上次回复',
    promptLive: '当前回复',
    tokens: 'Token',
    input: '输入',
    cacheRead: '缓存',
    output: '输出',
    calls: 'API 调用',
    none: '暂无数据 — 发送消息后显示。',
    empty: '—',
    estimate: '≈ 按 token 与 DeepSeek 价位估算。',
    subagents: '子代理',
    chipTip: 'DeepSeek 花费：会话 · 上次回复',
    lifetime: '全部会话合计 — 会话列表中的 Cost 列。',
    peak: '高峰',
    offPeak: '非高峰',
    peakTip: 'DeepSeek 高峰时段：周一至周五 09:00–12:00、14:00–18:00（北京时间），价格 ×2。',
    nextPeak: '距高峰',
    nextOffPeak: '距非高峰',
    schedule: '高峰时段',
    windows: '时段（本地时间）',
    localNote: '高峰时段价格 ×2。',
    cabinet: 'DeepSeek 控制台',
    history: '会话历史',
    histRest: '今天另有 {n} 条回复（超出最近 50 条）',
    daily: '按天花费',
    week: '近 7 天',
    todayLower: '今天',
    approx: '≈ 按消息数把会话花费分摊到每天。',
    needBackend: '需要插件后端，否则没有数据。',
    settingsSub: '花费和余额使用的货币。',
    fxNote: at => `美元汇率每 6 小时在后台刷新一次。上次更新 — ${at}。`,
    yesterday: '昨天',
    currency: '货币',
    balance: '余额',
    paletteLine: (session, answer, tier, change, input, cache, output) =>
      `DeepSeek ≈ 会话 ${session} · 回复 ${answer} · ${tier}，${change}后切换 · ${input} 输入 / ${cache} 缓存 / ${output} 输出`,
  }
}

// Language resolution: Hermes sets <html lang>, so observe it and pick a
// bundle. Russian only for a Russian UI, Chinese for a Chinese one; every
// other language (including English) gets the English default.
function normalizeLang(value) {
  const lang = String(value || '').toLowerCase()
  if (lang.startsWith('ru')) return 'ru'
  if (lang.startsWith('zh')) return 'zh'
  return 'en'
}

const $appLang = atom(normalizeLang(typeof document === 'undefined' ? 'en' : document.documentElement.lang))

function translate(lang, key, ...args) {
  const table = lang === 'ru' ? LOCALES.ru : lang === 'zh' ? LOCALES.zh : LOCALES.en
  const value = table[key] ?? LOCALES.en[key] ?? key
  return typeof value === 'function' ? value(...args) : String(value)
}

function useT() {
  const lang = useValue($appLang)
  return (key, ...args) => translate(lang, key, ...args)
}

const CSS = `
.ds-cost-chip{display:inline-flex;align-items:center;gap:6px;height:100%;padding:0 6px;font-size:0.6875rem;
  font-variant-numeric:tabular-nums;color:var(--ui-text-tertiary);white-space:nowrap}
.ds-cost-chip:hover{background:var(--chrome-action-hover);color:var(--ui-text-primary)}
.ds-cost-chip .ds-cost-session{color:var(--ui-text-secondary)}
.ds-cost-chip .ds-cost-sep{opacity:.45}
.ds-cost-chip .ds-cost-dot{width:5px;height:5px;border-radius:50%;background:var(--ui-accent);opacity:.7;flex-shrink:0}
.ds-cost-chip[data-busy=true] .ds-cost-dot{opacity:1;animation:ds-cost-pulse 1.2s ease-in-out infinite}
@keyframes ds-cost-pulse{0%,100%{opacity:.35}50%{opacity:1}}
.ds-peak-chip{position:relative;display:inline-flex;align-items:center;gap:5px;height:100%;padding:0 6px 2px;
  font-size:0.6875rem;font-variant-numeric:tabular-nums;color:var(--ui-text-tertiary);white-space:nowrap;overflow:hidden}
.ds-peak-chip:hover{background:var(--chrome-action-hover);color:var(--ui-text-primary)}
.ds-peak-chip .ds-peak-dot{width:5px;height:5px;border-radius:50%;background:var(--ui-success,#22c55e);flex-shrink:0}
.ds-peak-chip[data-peak=true]{color:var(--ui-warning,#d97706)}
.ds-peak-chip[data-peak=true] .ds-peak-dot{background:var(--ui-warning,#d97706)}
.ds-peak-mini{position:absolute;left:6px;right:6px;bottom:2px;height:2px;border-radius:999px;
  background:var(--chrome-action-hover);overflow:hidden;pointer-events:none}
.ds-peak-mini>span{display:block;height:100%;background:var(--ui-success,#22c55e);transition:width .4s linear}
.ds-peak-chip[data-peak=true] .ds-peak-mini>span{background:var(--ui-warning,#d97706)}
.ds-cost-panel{width:290px;font-variant-numeric:tabular-nums}
.ds-cost-head{display:flex;align-items:baseline;justify-content:space-between;gap:8px;padding:2px 0 6px}
.ds-cost-head-title{font-size:12px;font-weight:600;color:var(--ui-text-primary)}
.ds-cost-head-model{font-size:10px;color:var(--ui-text-quaternary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:140px}
.ds-cost-row{display:flex;align-items:baseline;justify-content:space-between;gap:8px;padding:3px 0;font-size:11px;color:var(--ui-text-secondary)}
.ds-cost-row>span:last-child{color:var(--ui-text-primary)}
.ds-cost-big{font-size:13px;font-weight:600;color:var(--ui-text-primary)}
.ds-cost-muted{font-size:10px;line-height:15px;color:var(--ui-text-quaternary);padding-top:4px}
.ds-cost-div{margin-top:7px;border-top:1px solid var(--ui-stroke-secondary);padding-top:6px}
.ds-bar{height:4px;border-radius:999px;background:var(--chrome-action-hover);overflow:hidden;margin:5px 0 3px}
.ds-bar>span{display:block;height:100%;background:var(--ui-success,#22c55e);transition:width .4s linear}
.ds-bar[data-peak=true]>span{background:var(--ui-warning,#d97706)}
.ds-input{width:74px;height:20px;padding:0 4px;font-size:11px;text-align:right;color:var(--ui-text-primary);
  background:var(--chrome-action-hover);border:1px solid var(--ui-stroke-secondary);border-radius:4px;font-variant-numeric:tabular-nums}
.ds-input:focus{outline:1px solid var(--ui-accent);border-color:var(--ui-accent)}
.ds-seg{display:inline-flex;gap:2px}
.ds-seg button{height:20px;padding:0 7px;font-size:10.5px;border-radius:4px;border:1px solid transparent;
  color:var(--ui-text-tertiary);background:transparent;cursor:pointer}
.ds-seg button:hover{background:var(--chrome-action-hover)}
.ds-seg button[data-active=true]{background:var(--chrome-action-hover);color:var(--ui-text-primary);border-color:var(--ui-stroke-secondary)}
.ds-link{display:flex;align-items:center;justify-content:space-between;gap:6px;width:100%;margin-top:6px;
  padding:4px 6px;font-size:11px;color:var(--ui-accent);background:transparent;border:0;border-radius:4px;cursor:pointer;text-align:left}
.ds-link:hover{background:var(--chrome-action-hover)}
.ds-link-cabinet{margin-top:8px;padding:6px 8px;background:var(--chrome-action-hover);
  border:1px solid var(--ui-stroke-secondary);border-radius:6px;font-size:11px}
.ds-cost-hist{margin-top:4px;max-height:161.5px;overflow-y:auto;overscroll-behavior:contain;
  scrollbar-width:thin;scrollbar-color:var(--ui-stroke-secondary) transparent}
.ds-cost-hist::-webkit-scrollbar{width:6px}
.ds-cost-hist::-webkit-scrollbar-thumb{background:var(--ui-stroke-secondary);border-radius:999px}
.ds-cost-hist::-webkit-scrollbar-track{background:transparent}
.ds-cost-hist-head{display:flex;align-items:baseline;justify-content:space-between;gap:8px;margin-top:8px;
  padding-top:6px;border-top:1px solid var(--ui-stroke-secondary);font-size:10px;color:var(--ui-text-quaternary)}
.ds-cost-hist-row{display:flex;justify-content:space-between;gap:8px;font-size:10px;line-height:17px;color:var(--ui-text-tertiary)}
.ds-cost-hist-row>span:first-child{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ds-cost-hist-row>span:last-child{flex-shrink:0;font-variant-numeric:tabular-nums;color:var(--ui-text-secondary)}
.ds-cost-hist-row[data-peak=true]>span:last-child{color:var(--ui-warning,#d97706)}
.ds-cost-hist-row[data-peak=false]>span:last-child{color:var(--ui-success,#22c55e)}
.ds-section{margin-top:10px;padding-top:7px;border-top:1px solid var(--ui-stroke-secondary);
  font-size:10px;color:var(--ui-text-quaternary)}
.ds-day{display:grid;grid-template-columns:46px 1fr 58px;align-items:center;gap:7px;font-size:10px;
  line-height:16px;color:var(--ui-text-tertiary)}
.ds-day-bar{height:4px;border-radius:999px;background:var(--chrome-action-hover);overflow:hidden}
.ds-day-bar>span{display:block;height:100%;background:var(--ui-accent);opacity:.75}
.ds-day-usd{text-align:right;color:var(--ui-text-secondary);font-variant-numeric:tabular-nums}
.ds-day[data-today=true] .ds-day-usd{color:var(--ui-text-primary)}
.ds-set{max-width:520px;font-size:12px;color:var(--ui-text-secondary)}
.ds-set-sub{font-size:11.5px;color:var(--ui-text-quaternary);margin:2px 0 14px;line-height:1.5}
.ds-set-row{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:8px 0;
  border-top:1px solid var(--ui-stroke-secondary);font-size:12px}
.ds-set-row>span:first-child{color:var(--ui-text-secondary)}
.ds-set-row>span:last-child{color:var(--ui-text-primary);font-variant-numeric:tabular-nums}
.ds-set-note{font-size:11px;color:var(--ui-text-quaternary);margin-top:10px;line-height:1.55}
.ds-tier-peak,.ds-cost-head-model.ds-tier-peak,.ds-cost-row>span.ds-tier-peak{color:var(--ui-warning,#d97706)}
.ds-tier-off,.ds-cost-head-model.ds-tier-off,.ds-cost-row>span.ds-tier-off{color:var(--ui-success,#22c55e)}
`

function ratesFor(model) {
  const name = String(model || '')
  for (const entry of RATES) if (entry.re.test(name)) return entry
  return null
}

function tierRates(base, isPeak) {
  if (!base) return null
  const k = isPeak ? PEAK_MULTIPLIER : 1
  return { input: base.input * k, output: base.output * k, cacheRead: base.cacheRead * k }
}

/** Current DeepSeek tier, the window bounds, and the next switch timestamp. */
function peakInfo(now = Date.now()) {
  const bj = now + BJ_OFFSET_MS
  const dayStart = Math.floor(bj / 86_400_000) * 86_400_000
  const bounds = []
  let inPeak = false
  for (let d = -2; d <= 8; d += 1) {
    const startOfDay = dayStart + d * 86_400_000
    const weekday = new Date(startOfDay).getUTCDay()
    if (weekday === 0 || weekday === 6) continue
    for (const [from, to] of PEAK_WINDOWS_MIN) {
      const start = startOfDay + from * 60_000 - BJ_OFFSET_MS
      const end = startOfDay + to * 60_000 - BJ_OFFSET_MS
      bounds.push(start, end)
      if (start <= now && now < end) inPeak = true
    }
  }
  bounds.sort((a, b) => a - b)
  const startAt = bounds.filter(b => b <= now).pop() ?? now
  const switchAt = bounds.find(b => b > now) ?? now + 86_400_000
  return { isPeak: inPeak, startAt, switchAt }
}

const DURATION_UNITS = { ru: ['ч', 'м'], en: ['h', 'm'], zh: ['小时', '分'] }

/** Hours + minutes only — no day rollover, even across a weekend gap. */
function fmtDuration(ms) {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return '—'
  const [hourUnit, minuteUnit] = DURATION_UNITS[$appLang.get()] || DURATION_UNITS.en
  const totalMinutes = Math.floor(ms / 60_000)
  return `${Math.floor(totalMinutes / 60)}${hourUnit} ${String(totalMinutes % 60).padStart(2, '0')}${minuteUnit}`
}

function localWindows() {
  const offsetMin = -new Date().getTimezoneOffset()
  const shift = offsetMin - 480
  const fmt = totalMinutes => {
    const m = (((totalMinutes + shift) % 1440) + 1440) % 1440
    return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
  }
  return PEAK_WINDOWS_MIN.map(([from, to]) => `${fmt(from)}–${fmt(to)}`).join(', ')
}

function buckets(usage) {
  const output = Math.max(0, Number(usage?.output) || 0)
  const input = Math.max(0, Number(usage?.input) || 0)
  let prompt = Math.max(0, Number(usage?.prompt) || 0)
  const total = Math.max(0, Number(usage?.total) || 0)
  if (!prompt && total) prompt = Math.max(0, total - output)
  if (!prompt) prompt = input
  const cacheRead = Math.max(0, prompt - input)
  return { input, cacheRead, output, prompt, total: total || prompt + output, calls: Number(usage?.calls) || 0 }
}

function priceTokens(tokens, rates) {
  if (!rates) return 0
  return (tokens.input * rates.input + tokens.cacheRead * rates.cacheRead + tokens.output * rates.output) / 1_000_000
}

function costOf(usage, rates) {
  if (!rates || !usage) return null
  if (typeof usage.cost_usd === 'number' && usage.cost_usd >= 0) return usage.cost_usd
  return priceTokens(buckets(usage), rates)
}

function numberOrNull(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

// Per-session ledger: last snapshot, priced spend, live/last answer, history.
const ledgers = new Map()
// Repaint signal for event-driven module state.
const $tick = atom(0)

// Display settings (currency + cached FX rates) — persisted per plugin.
let settings = { ...DEFAULTS }

function loadSettings(ctx) {
  try {
    const saved = ctx.storage.get('settings')
    if (saved && typeof saved === 'object') settings = { ...DEFAULTS, ...saved }
  } catch {
    /* storage is best-effort */
  }
}

function saveSettings(ctx) {
  try {
    ctx.storage.set('settings', settings)
  } catch {
    /* storage is best-effort */
  }
}

const SYMBOLS = { USD: '$', CNY: '¥', RUB: '₽' }
const FX_FALLBACK = { CNY: 6.7, RUB: 80 }
const FX_TTL_MS = 6 * 3600 * 1000

function fxRate(code) {
  const rate = Number(settings.fx?.[code])
  return rate > 0 ? rate : FX_FALLBACK[code] || 1
}

function toDisplay(usd) {
  if (usd == null || !Number.isFinite(usd)) return null
  if (settings.currency === 'USD') return usd
  return usd * fxRate(settings.currency)
}

function money(usd) {
  const value = toDisplay(usd)
  const symbol = SYMBOLS[settings.currency] || '$'
  if (value == null) return '—'
  if (value <= 0) return `${symbol}0`
  if (value < 0.001) return symbol + value.toFixed(5)
  if (value < 0.01) return symbol + value.toFixed(4)
  if (value < 0.1) return symbol + value.toFixed(3)
  if (value < 100) return symbol + value.toFixed(2)
  return symbol + value.toFixed(value < 10_000 ? 2 : 0)
}

/** Refresh USD→CNY/RUB once every 6 hours; the oldest value is kept on failure. */
function refreshFx(ctx, force) {
  const at = Number(settings.fx?.at) || 0
  if (!force && Date.now() - at < FX_TTL_MS) return
  fetch('https://open.er-api.com/v6/latest/USD', { credentials: 'omit' })
    .then(response => response.json())
    .then(data => {
      const cny = Number(data?.rates?.CNY)
      const rub = Number(data?.rates?.RUB)
      if (cny > 0 && rub > 0) {
        settings.fx = { CNY: cny, RUB: rub, at: Date.now() }
        saveSettings(ctx)
        $tick.set($tick.get() + 1)
      }
    })
    .catch(() => {
      /* keep the last known / fallback rates */
    })
}

function compact(n) {
  const value = Number(n) || 0
  if (value >= 1_000_000) return (value / 1_000_000).toFixed(value >= 10_000_000 ? 0 : 1) + 'M'
  if (value >= 1_000) return (value / 1_000).toFixed(value >= 100_000 ? 0 : 1) + 'k'
  return String(value)
}

function ledgerFor(sid) {
  let ledger = ledgers.get(sid)
  if (!ledger) {
    ledger = { lastSnap: null, priced: 0, live: null, last: null, history: [], model: '' }
    ledgers.set(sid, ledger)
  }
  return ledger
}

function loadLedger(ctx, sid) {
  try {
    const saved = ctx.storage.get('ledger:' + sid)
    if (saved && typeof saved === 'object') {
      return {
        last: numberOrNull(saved.last),
        history: Array.isArray(saved.history) ? saved.history : []
      }
    }
  } catch {
    /* storage is best-effort */
  }
  return { last: null, history: [] }
}

function saveLedger(ctx, sid, ledger) {
  try {
    ctx.storage.set('ledger:' + sid, {
      last: ledger.last,
        history: ledger.history.slice(-50)
    })
  } catch {
    /* storage is best-effort */
  }
}

function seedLedger(ctx, sid, usage, model, rates) {
  const ledger = ledgerFor(sid)
  if (ledger.lastSnap || !usage) return
  const persisted = loadLedger(ctx, sid)
  ledger.lastSnap = buckets(usage)
  ledger.priced = costOf(usage, rates) || 0
  ledger.model = model
  ledger.last = persisted.last
  ledger.history = persisted.history
}

// Fold once per distinct (usage snapshot, busy, model) tuple, so every surface
// can call this during render without double-counting.
const reconciled = new Map()

function reconcileLedger(ctx, sid, usage, busy, model, rates) {
  if (!usage) return
  const previous = reconciled.get(sid)
  if (previous && previous.usage === usage && previous.busy === busy && previous.model === model) return
  reconciled.set(sid, { usage, busy, model })
  seedLedger(ctx, sid, usage, model, rates)
  foldDelta(ctx, sid, usage, busy, model, rates, false)
}

/** Price the delta since the last snapshot at the tier in force now. */
function foldDelta(ctx, sid, usage, busy, model, rates, final = false) {
  const ledger = ledgerFor(sid)
  const snap = buckets(usage)
  if (!ledger.lastSnap || ledger.model !== model) {
    ledger.lastSnap = snap
    ledger.priced = costOf(usage, rates) || 0
    ledger.model = model
    ledger.live = null
    return
  }
  const prev = ledger.lastSnap
  if (prev.total <= 0 && snap.total > 0) {
    // First real counters after an empty snapshot: the session's opening
    // balance, not one answer's price.
    ledger.lastSnap = snap
    ledger.priced = costOf(usage, rates) || 0
    ledger.live = null
    return
  }
  if (snap.total < prev.total - 1) {
    // A turn-scoped frame (some completion payloads) or a rewind. On a turn
    // completion, price it directly as this answer; otherwise just re-anchor.
    if (final) {
      const answerCost = priceTokens(snap, rates)
      if (answerCost > 0) {
        ledger.last = answerCost
        ledger.live = null
        ledger.history = [...(ledger.history || []), { ts: Date.now(), usd: answerCost }].slice(-50)
        saveLedger(ctx, sid, ledger)
      }
    } else {
      ledger.live = null
    }
    return
  }
  const deltaTokens = {
    input: Math.max(0, snap.input - prev.input),
    cacheRead: Math.max(0, snap.cacheRead - prev.cacheRead),
    output: Math.max(0, snap.output - prev.output)
  }
  ledger.lastSnap = snap
  const delta = priceTokens(deltaTokens, rates)
  if (delta > 1e-9) {
    ledger.priced += delta
    ledger.live = delta
  }
  // Freeze on the turn's completion frame or the first passive observation
  // after the turn settles (the streamed live value is already right).
  if ((final || !busy) && ledger.live != null) {
    ledger.last = ledger.live
    ledger.live = null
    ledger.history = [...(ledger.history || []), { ts: Date.now(), usd: ledger.last }].slice(-50)
    saveLedger(ctx, sid, ledger)
  }
}

function useNow(intervalMs) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(timer)
  }, [intervalMs])
  return now
}

function useFocused() {
  useValue($tick)
  const runtimeSid = useValue(host.state.focusedSessionId)
  const storedSid = useValue(host.state.focusedStoredSessionId)
  const busy = useValue(host.state.busy)
  const appModel = useValue(host.state.model)
  const usage = useValue(host.state.focusedUsage)
  // A fresh draft ("Новый сеанс") has no stored id yet, while the runtime id
  // can still point at the session the user just left. Trust the runtime id
  // only once the draft reports usage of its own, or the panel would show the
  // PREVIOUS session's lifetime on an empty chat.
  const sid = storedSid || (usage ? runtimeSid : null) || 'live'
  const model = usage?.model || appModel || ''
  return { sid, runtimeSid, storedSid, busy, usage: usage || null, model }
}

function TimerBar({ tier, now }) {
  const total = Math.max(1, tier.switchAt - tier.startAt)
  const pct = Math.max(0, Math.min(100, ((now - tier.startAt) / total) * 100))
  return jsx('div', {
    className: 'ds-bar',
    'data-peak': tier.isPeak ? 'true' : 'false',
    children: jsx('span', { style: { width: pct.toFixed(2) + '%' } })
  })
}

function Row({ label, value, big, title, tone }) {
  const tint = tone === 'peak' ? ' ds-tier-peak' : tone === 'off' ? ' ds-tier-off' : ''
  return jsxs('div', {
    className: 'ds-cost-row',
    children: [
      jsx('span', { children: label }),
      jsx('span', { className: (big ? 'ds-cost-big' : '') + tint, title, children: value })
    ]
  })
}

const DAY_MS = 86_400_000

/** System-locale clock; the history never overrides the reader's own locale. */
function clockOf(ts) {
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

/** Today → 14:32, yesterday → «вчера 14:32», older → «12 нояб. 14:32». */
function historyStamp(ts, t) {
  const date = new Date(ts)
  const dayStart = value => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime()
  const days = Math.round((dayStart(new Date()) - dayStart(date)) / DAY_MS)
  const clock = clockOf(ts)
  if (days <= 0) return clock
  if (days === 1) return `${t('yesterday')} ${clock}`
  return `${date.toLocaleDateString([], { day: 'numeric', month: 'short' })} ${clock}`
}

/** «сегодня», «вчера», then the short weekday — compact, locale-driven. */
function dayLabel(date, t) {
  const value = new Date(date + 'T00:00:00')
  const startOf = d => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const diff = Math.round((startOf(new Date()) - startOf(value)) / DAY_MS)
  if (diff === 0) return t('todayLower')
  if (diff === 1) return t('yesterday')
  return value.toLocaleDateString([], { weekday: 'short' })
}

/** Account-level numbers for the peak popover: balance + the last 7 days. */
function useAccount(ctx, open) {
  const [account, setAccount] = useState({ balance: null, daily: null })
  useEffect(() => {
    if (!ctx.rest || !open) return undefined
    let alive = true
    Promise.all([
      ctx.rest('/balance').catch(() => null),
      ctx.rest('/daily?days=7').catch(() => null)
    ]).then(([balance, daily]) => {
      if (alive) setAccount({ balance, daily })
    })
    return () => {
      alive = false
    }
  }, [open])
  return account
}

/** Oldest first, newest last; each price carries the tier it was billed at. */
function HistoryList({ items, limit }) {
  const t = useT()
  const rows = [...items].sort((a, b) => a.ts - b.ts).slice(-limit)
  const listRef = useRef(null)
  const tail = rows.length ? rows[rows.length - 1].ts : 0
  // Pin to the newest row: on open and whenever a new answer lands. The list
  // never hides the last call, even after the user scrolled up.
  useEffect(() => {
    const el = listRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [tail, rows.length])
  return jsxs('div', {
    children: [
      jsx('div', { className: 'ds-cost-hist-head', children: jsx('span', { children: t('history') }) }),
      jsx('div', {
        className: 'ds-cost-hist',
        ref: listRef,
        children: rows.map((item, index) => {
          const peak = peakInfo(item.ts).isPeak
          return jsxs(
            'div',
            {
              className: 'ds-cost-hist-row',
              'data-peak': peak ? 'true' : 'false',
              title: peak ? t('peak') : t('offPeak'),
              children: [
                jsx('span', { children: historyStamp(item.ts, t) }),
                jsx('span', { children: money(item.usd) })
              ]
            },
            `${item.ts}-${index}`
          )
        })
      })
    ]
  })
}

/**
 * The agent half's exact totals: lifetime session cost (state.db) and the
 * account balance. Silent when the backend is not loaded (desktop plugin
 * installed on its own), so every surface degrades to the local estimate.
 */
function useSummary(ctx, sid, open) {
  const [summary, setSummary] = useState(null)
  useEffect(() => {
    if (!ctx.rest || !sid || sid === 'live') {
      setSummary(null)
      return undefined
    }
    let alive = true
    ctx
      .rest(`/summary?session_id=${encodeURIComponent(sid)}`)
      .then(data => {
        if (!alive) return
        // Never render another session's numbers: the backend answers for the id
        // it was asked about, and a mismatch means this frame is stale.
        const answered = data?.session?.ok ? data.session.id : null
        setSummary(answered && answered !== sid ? null : data || null)
      })
      .catch(() => {
        if (alive) setSummary(null)
      })
    return () => {
      alive = false
    }
  }, [sid, open])
  return summary
}

/** Balance arrives in its own currency (CNY on DeepSeek); bring it to USD. */
function balanceUsd(balance) {
  const total = Number(balance?.total)
  if (!Number.isFinite(total)) return null
  const currency = balance.currency || 'CNY'
  if (currency === 'USD') return total
  const rate = fxRate(currency)
  return rate > 0 ? total / rate : null
}

/** Shared frame for the chip and the strip: focus, tier, rates, ledger. */
function useCostState(ctx) {
  const now = useNow(20_000)
  const { sid, busy, usage, model } = useFocused()
  const tier = peakInfo(now)
  const rates = tierRates(ratesFor(model), tier.isPeak)
  reconcileLedger(ctx, sid, usage, busy, model, rates)
  return { now, sid, busy, usage, model, tier, rates, ledger: ledgerFor(sid) }
}

function CostChip({ ctx }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const { busy, usage, model, tier, rates, ledger, sid } = useCostState(ctx)
  const summary = useSummary(ctx, sid, open)
  // The session panel is strictly about THIS session: today's figure is its own.
  const todayUsd = summary?.session?.ok ? numberOrNull(summary.session.today_usd) : null

  const lifetimeUsd = summary?.session?.ok
    ? numberOrNull(summary.session.cost_usd != null ? summary.session.cost_usd : summary.session.estimated_cost_usd)
    : null
  const subagents = summary?.session?.ok ? summary.session.subagents : null
  const sessionCost = lifetimeUsd != null ? lifetimeUsd : rates && ledger.lastSnap ? ledger.priced : null
  // «Последний ответ» is the last answer that actually finished: keep showing
  // it while a new turn streams. When the live ledger never saw this session
  // (opened later, or the plugin was restarted), fall back to the backend's
  // price for that answer, so only a session with no finished answer is «—».
  const summaryLast = summary?.session?.ok ? numberOrNull(summary.session.last_answer_usd) : null
  const promptCost = numberOrNull(ledger.last) != null ? numberOrNull(ledger.last) : summaryLast
  const b = buckets(usage)
  const callsCount = usage
    ? String(b.calls)
    : summary?.session?.ok && summary.session.api_calls != null
      ? String(summary.session.api_calls)
      : t('empty')
  // Rows come from the backend when it has them: same per-answer model as the
  // «Сегодня» row, so their sum matches it. The live ledger is only a fallback.
  const backendAnswers =
    summary?.session?.ok && Array.isArray(summary.session.answers) && summary.session.answers.length
      ? summary.session.answers.map(a => ({ ts: Number(a.ts) * 1000, usd: a.usd }))
      : null
  const history = backendAnswers || ledger.history || []
  const shownToday = backendAnswers
    ? history.filter(a => new Date(a.ts).toDateString() === new Date().toDateString()).length
    : null
  const restCount = summary?.session?.ok ? Number(summary.session.today_rest_count) || 0 : 0
  const restUsd = summary?.session?.ok ? numberOrNull(summary.session.today_rest_usd) : null
  const historyRest = restCount > 0 && restUsd != null

  const chip = jsxs('button', {
    type: 'button',
    className: 'ds-cost-chip',
    'data-busy': busy ? 'true' : 'false',
    'aria-label': t('chipTip'),
    children: [
      jsx('span', { className: 'ds-cost-dot', 'aria-hidden': true }),
      jsx('span', { className: 'ds-cost-session', children: money(sessionCost) }),
      jsx('span', { className: 'ds-cost-sep', 'aria-hidden': true, children: '·' }),
      jsx('span', { children: money(promptCost) })
    ]
  })

  return jsx(Popover, {
    open,
    onOpenChange: setOpen,
    children: [
      jsx(PopoverTrigger, { asChild: true, children: chip }),
      jsx(PopoverContent, {
        side: 'top',
        align: 'end',
        className: 'ds-cost-panel',
        'aria-label': t('title'),
        children: jsxs('div', {
          children: [
            jsxs('div', {
              className: 'ds-cost-head',
              children: [
                jsx('span', { className: 'ds-cost-head-title', children: t('title') }),
                jsx('span', { className: 'ds-cost-head-model', title: model, children: model })
              ]
            }),
            jsx(Row, { label: lifetimeUsd != null ? t('sessionLifetime') : t('session'), value: money(sessionCost), big: true }),
            subagents && subagents.sessions > 0 && subagents.cost_usd > 0
              ? jsx(Row, { label: `${t('subagents')} · ${subagents.sessions}`, value: money(subagents.cost_usd) })
              : null,
            jsx(Row, { label: t('today'), value: money(todayUsd) }),
            jsx(Row, { label: t('prompt'), value: money(promptCost), big: true }),
            jsx(Row, { label: t('calls'), value: callsCount }),
            jsx('div', { className: 'ds-cost-muted', children: t('estimate') }),
            jsxs('div', {
              className: 'ds-cost-row',
              children: [
                jsx('span', { children: t('currency') }),
                jsxs('div', {
                  className: 'ds-seg',
                  children: ['USD', 'CNY', 'RUB'].map(code =>
                    jsx(
                      'button',
                      {
                        type: 'button',
                        'data-active': settings.currency === code ? 'true' : 'false',
                        onClick: () => {
                          settings.currency = code
                          saveSettings(ctx)
                          $tick.set($tick.get() + 1)
                        },
                        children: `${SYMBOLS[code]} ${code}`
                      },
                      code
                    )
                  )
                })
              ]
            }),
            lifetimeUsd == null ? jsx('div', { className: 'ds-cost-muted', children: t('lifetime') }) : null,
            history.length ? jsx(HistoryList, { items: history, limit: 50 }) : jsx('div', { className: 'ds-cost-muted', children: t('none') }),
            historyRest
              ? jsx(Row, { label: t('histRest').replace('{n}', String(restCount)), value: money(restUsd) })
              : null
          ]
        })
      })
    ]
  })
}

function PeakChip({ ctx }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const now = useNow(15_000)
  const tier = peakInfo(now)
  const account = useAccount(ctx, open)
  const balance = account.balance?.ok ? balanceUsd(account.balance) : null
  const daily = account.daily?.ok ? account.daily : null
  const peakDay = Math.max(0.000001, ...(daily ? daily.days.map(day => Number(day.usd) || 0) : [0]))
  const total = Math.max(1, tier.switchAt - tier.startAt)
  const pct = Math.max(0, Math.min(100, ((now - tier.startAt) / total) * 100))

  const chip = jsxs('button', {
    type: 'button',
    className: 'ds-peak-chip',
    'data-peak': tier.isPeak ? 'true' : 'false',
    'aria-label': t('peakTip'),
    children: [
      jsx('span', { className: 'ds-peak-dot', 'aria-hidden': true }),
      jsx('span', { children: tier.isPeak ? t('peak') : t('offPeak') }),
      jsx('span', { children: fmtDuration(tier.switchAt - now) }),
      jsx('span', { className: 'ds-peak-mini', 'aria-hidden': true, children: jsx('span', { style: { width: pct.toFixed(1) + '%' } }) })
    ]
  })

  return jsx(Popover, {
    open,
    onOpenChange: setOpen,
    children: [
      jsx(PopoverTrigger, { asChild: true, children: chip }),
      jsx(PopoverContent, {
        side: 'top',
        align: 'end',
        className: 'ds-cost-panel',
        'aria-label': t('schedule'),
        children: jsxs('div', {
          children: [
            jsxs('div', {
              className: 'ds-cost-head',
              children: [
                jsx('span', { className: 'ds-cost-head-title', children: t('schedule') }),
                jsx('span', {
                  className: `ds-cost-head-model ${tier.isPeak ? 'ds-tier-peak' : 'ds-tier-off'}`,
                  children: tier.isPeak ? `${t('peak')} ×2` : t('offPeak')
                })
              ]
            }),
            jsx(Row, {
              label: tier.isPeak ? t('nextOffPeak') : t('nextPeak'),
              value: fmtDuration(tier.switchAt - now),
              tone: tier.isPeak ? 'off' : 'peak'
            }),
            jsx(TimerBar, { tier, now }),
            jsx(Row, { label: t('windows'), value: localWindows(), tone: 'peak' }),
            jsx('div', { className: 'ds-cost-muted', children: t('localNote') }),
            jsx('div', { className: 'ds-section', children: t('daily') }),
            daily
              ? jsxs('div', {
                  children: [
                    ...daily.days.map(day =>
                      jsxs(
                        'div',
                        {
                          className: 'ds-day',
                          'data-today': dayLabel(day.date, t) === t('todayLower') ? 'true' : 'false',
                          title: money(day.usd),
                          children: [
                            jsx('span', { children: dayLabel(day.date, t) }),
                            jsx('span', {
                              className: 'ds-day-bar',
                              children: jsx('span', {
                                style: { width: Math.max(0, Math.min(100, (Number(day.usd) || 0) / peakDay * 100)).toFixed(1) + '%' }
                              })
                            }),
                            jsx('span', { className: 'ds-day-usd', children: money(day.usd) })
                          ]
                        },
                        day.date
                      )
                    ),
                    jsx(Row, { label: t('week'), value: money(daily.total), big: true }),
                    balance != null ? jsx(Row, { label: t('balance'), value: money(balance) }) : null,
                    jsx('div', { className: 'ds-cost-muted', children: t('approx') })
                  ]
                })
              : jsx('div', { className: 'ds-cost-muted', children: t('needBackend') }),
            jsxs('button', {
              type: 'button',
              className: 'ds-link ds-link-cabinet',
              onClick: () => ctx.os?.openExternal?.(CABINET_URL),
              children: [jsx('span', { children: t('cabinet') }), jsx('span', { 'aria-hidden': true, children: '↗' })]
            })
          ]
        })
      })
    ]
  })
}

/** Settings ▸ Plugins page: the same currency switch as the popover, plus the live FX rates. */
function SettingsPanel({ ctx }) {
  const t = useT()
  useValue($tick)
  const fx = settings.fx || {}
  const stamp = fx.at
    ? new Date(fx.at).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
    : t('empty')
  const rate = code => (Number(fx[code]) > 0 ? Number(fx[code]).toFixed(4) : '—')
  return jsxs('div', {
    className: 'ds-set',
    children: [
      jsx('div', { className: 'ds-set-sub', children: t('settingsSub') }),
      jsxs('div', {
        className: 'ds-set-row',
        children: [
          jsx('span', { children: t('currency') }),
          jsxs('div', {
            className: 'ds-seg',
            children: ['USD', 'CNY', 'RUB'].map(code =>
              jsx(
                'button',
                {
                  type: 'button',
                  'data-active': settings.currency === code ? 'true' : 'false',
                  onClick: () => {
                    settings.currency = code
                    saveSettings(ctx)
                    $tick.set($tick.get() + 1)
                  },
                  children: `${SYMBOLS[code]} ${code}`
                },
                code
              )
            )
          })
        ]
      }),
      jsxs('div', {
        className: 'ds-set-row',
        children: [jsx('span', { children: 'USD → CNY' }), jsx('span', { children: rate('CNY') })]
      }),
      jsxs('div', {
        className: 'ds-set-row',
        children: [jsx('span', { children: 'USD → RUB' }), jsx('span', { children: rate('RUB') })]
      }),
      jsx('div', { className: 'ds-set-note', children: t('fxNote', stamp) }),
      jsxs('button', {
        type: 'button',
        className: 'ds-link',
        onClick: () => ctx.os?.openExternal?.(CABINET_URL),
        children: [jsx('span', { children: t('cabinet') }), jsx('span', { 'aria-hidden': true, children: '↗' })]
      })
    ]
  })
}

export default {
  id: ID,
  name: 'Hermes Cost Meter',
  defaultEnabled: true,
  register(ctx) {
    loadSettings(ctx)
    const style = document.createElement('style')
    style.textContent = CSS
    document.head.append(style)
    ctx.onDispose(() => style.remove())

    // Follow the app language: Russian for a Russian Hermes, Chinese for a
    // Chinese one, English everywhere else (the default).
    let settingsPageDisposer = null
    function mountSettingsPage() {
      if (typeof ctx.registerSettingsPage !== 'function') return
      // A settings page is a nice-to-have: it must never be able to take the
      // chips down with it, so it is mounted after them and stays inside a guard.
      try {
        settingsPageDisposer?.()
        settingsPageDisposer = ctx.registerSettingsPage({
          id: 'spend',
          title: translate($appLang.get(), 'title'),
          icon: 'credit-card',
          order: 60,
          render: () => jsx(SettingsPanel, { ctx })
        })
      } catch (error) {
        console.warn('[hermes-cost-meter] settings page not registered:', error)
      }
    }

    let currentLang = normalizeLang(document.documentElement.lang || navigator.language)
    $appLang.set(currentLang)
    const syncLang = () => {
      const next = normalizeLang(document.documentElement.lang || navigator.language)
      if (next === currentLang) return
      currentLang = next
      $appLang.set(next)
      mountSettingsPage()
    }
    const languageObserver = new MutationObserver(syncLang)
    languageObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] })
    ctx.onDispose(() => languageObserver.disconnect())

    // FX rates (USD base → CNY/RUB) refresh every 6 hours in the background.
    refreshFx(ctx)
    ctx.setInterval(() => refreshFx(ctx), 30 * 60 * 1000)

    // Recalculate the answer on every focused usage snapshot (the atoms the
    // status bar itself reads). Kept out of the event feed on purpose: the
    // snapshot identity + busy flag are all the fold needs, and this way a
    // resumed tile and the primary chat behave identically.
    ctx.register({ id: 'cost-chip', area: 'statusBar.right', order: 116, render: () => jsx(CostChip, { ctx }) })
    ctx.register({ id: 'peak-chip', area: 'statusBar.right', order: 117, render: () => jsx(PeakChip, { ctx }) })

    mountSettingsPage()

    ctx.register({
      id: 'show-spend',
      area: 'palette',
      data: {
        id: `${ID}.show-spend`,
        label: 'DeepSeek spend',
        keywords: ['deepseek', 'cost', 'spend', 'usage', 'tokens', 'расход', 'пик', 'баланс', '花费', '余额'],
        run: () => {
          const stored = host.state.focusedStoredSessionId.get()
          const runtime = host.state.focusedSessionId.get()
          const sid = stored || runtime || 'live'
          const usage = host.state.focusedUsage.get()
          const model = usage?.model || host.state.model.get()
          const tier = peakInfo()
          const rates = tierRates(ratesFor(model), tier.isPeak)
          reconcileLedger(ctx, sid, usage, host.state.busy.get(), model, rates)
          const ledger = ledgerFor(sid)
          const b = buckets(usage)
          const t = (key, ...args) => translate($appLang.get(), key, ...args)
          host.notify({
            kind: 'info',
            message: t(
              'paletteLine',
              money(ledger.lastSnap ? ledger.priced : null),
              money(numberOrNull(ledger.last)),
              tier.isPeak ? `${t('peak')} ×2` : t('offPeak'),
              fmtDuration(tier.switchAt - Date.now()),
              compact(b.input),
              compact(b.cacheRead),
              compact(b.output)
            )
          })
        }
      }
    })
  }
}
