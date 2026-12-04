/**
 * hermes-cost-meter — DeepSeek spend for the focused Hermes desktop chat.
 *
 * Shows the session total, the price of every answer, and the DeepSeek
 * peak / off-peak window with a live countdown bar. Prices are shown in the
 * currency of your DeepSeek balance (CNY by default, USD optional), converted
 * from the token-priced USD estimate at the current rate.
 *
 * Surfaces:
 *   statusBar.right — session ≈ · last answer, popover with balance + settings
 *   statusBar.right — peak / off-peak chip with a progress bar
 *   composer.top    — per-answer strip after each reply (click → history)
 *   palette         — "DeepSeek spend" toast
 *
 * Plain ESM, loaded uncompiled: UI is jsx() calls, not JSX syntax.
 */

import { atom, host, Popover, PopoverContent, PopoverTrigger, usePluginI18n, useValue } from '@hermes/plugin-sdk'
import { useEffect, useState } from 'react'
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
const FALLBACK_CNY_RATE = 6.7
const CABINET_URL = 'https://platform.deepseek.com/usage'

const DEFAULTS = { currency: 'CNY', rate: null, rateAt: 0, balance: null }

const LOCALES = {
  ru: {
    title: 'Расход DeepSeek',
    session: 'Сессия (с открытия)',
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
    rateOff: 'Тариф (off-peak), за 1M: вход $0.15 · выход $0.60 · кэш $0.003',
    ratePeak: 'Тариф (пик ×2), за 1M: вход $0.30 · выход $1.20 · кэш $0.006',
    rateProOff: 'Тариф (off-peak), за 1M: вход $0.66 · выход $1.98 · кэш $0.022',
    rateProPeak: 'Тариф (пик ×2), за 1M: вход $1.32 · выход $3.96 · кэш $0.044',
    noPricing: 'Тариф для этой модели неизвестен — показаны только токены.',
    chipTip: 'Расход DeepSeek: сессия · последний ответ',
    lifetime: 'Итог по всей сессии — колонка Cost в списке сессий.',
    peak: 'пик',
    offPeak: 'off-peak',
    peakTip: 'Пиковые часы DeepSeek: пн–пт 09:00–12:00 и 14:00–18:00 (Пекин), тариф ×2.',
    untilSwitch: 'Смена тарифа через',
    nextPeak: 'До пиковых часов',
    nextOffPeak: 'До off-peak',
    schedule: 'Пиковые часы',
    windows: 'Окна (ваше время)',
    localNote: 'В пиковые часы тариф DeepSeek ×2, в остальное время — базовый.',
    balance: 'Баланс DeepSeek',
    balanceHint: 'Введите баланс в ¥',
    cabinet: 'Кабинет DeepSeek',
    currency: 'Валюта',
    rate: 'Курс, ¥ за $',
    answer: 'Ответ',
    history: 'История ответов',
    openHistory: 'Нажмите — история ответов'
  },
  en: {
    title: 'DeepSeek spend',
    session: 'Session (since open)',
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
    rateOff: 'Off-peak rate, per 1M: input $0.15 · output $0.60 · cache $0.003',
    ratePeak: 'Peak rate (×2), per 1M: input $0.30 · output $1.20 · cache $0.006',
    rateProOff: 'Off-peak rate, per 1M: input $0.66 · output $1.98 · cache $0.022',
    rateProPeak: 'Peak rate (×2), per 1M: input $1.32 · output $3.96 · cache $0.044',
    noPricing: 'No pricing for this model — showing tokens only.',
    chipTip: 'DeepSeek spend: session · last answer',
    lifetime: 'Lifetime total — the Cost column in the session list.',
    peak: 'peak',
    offPeak: 'off-peak',
    peakTip: 'DeepSeek peak hours: Mon–Fri 09:00–12:00 and 14:00–18:00 Beijing time, ×2 rate.',
    untilSwitch: 'Rate switches in',
    nextPeak: 'Until peak',
    nextOffPeak: 'Until off-peak',
    schedule: 'Peak hours',
    windows: 'Windows (your time)',
    localNote: 'Peak hours carry DeepSeek’s ×2 rate; all other hours use the base rate.',
    balance: 'DeepSeek balance',
    balanceHint: 'Enter balance in ¥',
    cabinet: 'DeepSeek console',
    currency: 'Currency',
    rate: 'Rate, ¥ per $',
    answer: 'Answer',
    history: 'Answer history',
    openHistory: 'Click for answer history'
  }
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
.ds-balance{font-size:14px;font-weight:600;color:var(--ui-text-primary)}
.ds-cost-hist{margin-top:6px;max-height:120px;overflow-y:auto}
.ds-cost-hist-row{display:flex;justify-content:space-between;gap:8px;font-size:10px;line-height:17px;color:var(--ui-text-tertiary)}
.ds-cost-hist-row>span:last-child{color:var(--ui-text-secondary)}
.ds-answer-strip{display:flex;align-items:center;justify-content:flex-end;gap:8px;width:100%;padding:1px 2px 3px;
  font-size:10.5px;line-height:16px;font-variant-numeric:tabular-nums;color:var(--ui-text-quaternary);
  background:transparent;border:0;cursor:default;text-align:right}
.ds-answer-strip[data-clickable=true]{cursor:pointer}
.ds-answer-strip[data-clickable=true]:hover{color:var(--ui-text-secondary)}
.ds-answer-strip .ds-answer-price{color:var(--ui-accent);font-weight:600}
.ds-answer-strip .ds-answer-tag{padding:0 5px;border-radius:999px;background:var(--chrome-action-hover);color:var(--ui-text-tertiary)}
.ds-answer-strip .ds-answer-tag[data-peak=true]{color:var(--ui-warning,#d97706)}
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

function fmtDuration(ms) {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return '—'
  const total = Math.max(0, Math.floor(ms / 1000))
  const days = Math.floor(total / 86_400)
  const hours = Math.floor((total % 86_400) / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  if (days > 0) return `${days}д ${hours}ч`
  if (hours > 0) return `${hours}ч ${String(minutes).padStart(2, '0')}м`
  if (minutes > 0) return `${minutes}м`
  return `${total % 60}с`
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

function normalizeTick(payload) {
  if (!payload || typeof payload !== 'object') return null
  if (payload.usage && typeof payload.usage === 'object') return payload.usage
  const out = {}
  if ('input_tokens' in payload) out.input = Number(payload.input_tokens) || 0
  if ('output_tokens' in payload) out.output = Number(payload.output_tokens) || 0
  if ('prompt_tokens' in payload) out.prompt = Number(payload.prompt_tokens) || 0
  if ('total_tokens' in payload) out.total = Number(payload.total_tokens) || 0
  if ('api_calls' in payload) out.calls = Number(payload.api_calls) || 0
  if (payload.model) out.model = String(payload.model)
  return Object.keys(out).length ? out : null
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

// Latest cumulative usage per session, fed by gateway events.
const usageBySession = new Map()
// Per-session ledger: last snapshot, priced spend, live/last answer, history.
const ledgers = new Map()
// Repaint signal for event-driven module state.
const $tick = atom(0)

// Display settings (currency, rate, balance) — persisted per plugin.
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

function cnyRate() {
  return Number(settings.rate) > 0 ? Number(settings.rate) : FALLBACK_CNY_RATE
}

function toDisplay(usd) {
  if (usd == null || !Number.isFinite(usd)) return null
  return settings.currency === 'CNY' ? usd * cnyRate() : usd
}

function money(usd) {
  const value = toDisplay(usd)
  const symbol = settings.currency === 'CNY' ? '¥' : '$'
  if (value == null) return '—'
  if (value <= 0) return `${symbol}0`
  if (value < 0.001) return symbol + value.toFixed(5)
  if (value < 0.01) return symbol + value.toFixed(4)
  if (value < 0.1) return symbol + value.toFixed(3)
  if (value < 100) return symbol + value.toFixed(2)
  return symbol + value.toFixed(value < 10_000 ? 2 : 0)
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
    ledger = { lastSnap: null, priced: 0, live: null, last: null, lastTokens: null, liveTokens: null, history: [], model: '' }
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
        lastTokens: saved.lastTokens && typeof saved.lastTokens === 'object' ? saved.lastTokens : null,
        history: Array.isArray(saved.history) ? saved.history : []
      }
    }
  } catch {
    /* storage is best-effort */
  }
  return { last: null, lastTokens: null, history: [] }
}

function saveLedger(ctx, sid, ledger) {
  try {
    ctx.storage.set('ledger:' + sid, {
      last: ledger.last,
      lastTokens: ledger.lastTokens,
      history: ledger.history.slice(-30)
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
  ledger.lastTokens = persisted.lastTokens
  ledger.history = persisted.history
}

/** Price the delta since the last snapshot at the tier in force now. */
function foldDelta(ctx, sid, usage, busy, model, rates) {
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
    // Rewind or a turn-scoped frame: re-anchor, never rewrite spent money.
    ledger.lastSnap = snap
    ledger.live = null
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
    ledger.liveTokens = deltaTokens
  }
  // Freeze on the first observation after the turn settles, even when the
  // final tick carried no new tokens (the streamed live value is already right).
  if (!busy && ledger.live != null) {
    ledger.last = ledger.live
    ledger.lastTokens = ledger.liveTokens
    ledger.live = null
    ledger.liveTokens = null
    ledger.history = [...(ledger.history || []), { ts: Date.now(), usd: ledger.last }].slice(-30)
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
  const fallbackUsage = useValue(host.state.focusedUsage)
  const sid = storedSid || runtimeSid || 'live'
  const usage =
    (storedSid && usageBySession.get(storedSid)) || (runtimeSid && usageBySession.get(runtimeSid)) || fallbackUsage || null
  const model = usage?.model || appModel || ''
  return { sid, runtimeSid, storedSid, busy, usage, model }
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

function CostChip({ ctx }) {
  const t = usePluginI18n(ID)
  const [open, setOpen] = useState(false)
  const now = useNow(20_000)
  const { sid, busy, usage, model } = useFocused()
  const tier = peakInfo(now)
  const rates = tierRates(ratesFor(model), tier.isPeak)
  seedLedger(ctx, sid, usage, model, rates)
  const ledger = ledgerFor(sid)

  const sessionCost = rates && ledger.lastSnap ? ledger.priced : null
  const promptCost = rates ? (busy ? numberOrNull(ledger.live) : numberOrNull(ledger.last)) : null
  const b = buckets(usage)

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
            jsxs('div', {
              className: 'ds-cost-row',
              children: [jsx('span', { children: t('session') }), jsx('span', { className: 'ds-cost-big', children: money(sessionCost) })]
            }),
            jsxs('div', {
              className: 'ds-cost-row',
              children: [
                jsx('span', { children: busy ? t('promptLive') : t('prompt') }),
                jsx('span', { className: 'ds-cost-big', children: money(promptCost) })
              ]
            }),
            jsxs('div', {
              className: 'ds-cost-row',
              children: [
                jsx('span', { children: t('tokens') }),
                jsx('span', {
                  children: usage
                    ? `${compact(b.input)} ${t('input')} · ${compact(b.cacheRead)} ${t('cacheRead')} · ${compact(b.output)} ${t('output')}`
                    : t('empty')
                })
              ]
            }),
            jsxs('div', {
              className: 'ds-cost-row',
              children: [jsx('span', { children: t('calls') }), jsx('span', { children: usage ? String(b.calls) : t('empty') })]
            }),
            jsxs('div', {
              className: 'ds-cost-row',
              children: [
                jsx('span', { children: tier.isPeak ? t('nextOffPeak') : t('nextPeak') }),
                jsx('span', { children: fmtDuration(tier.switchAt - now) })
              ]
            }),
            jsx(TimerBar, { tier, now }),
            jsx('div', {
              className: 'ds-cost-muted',
              children: rates
                ? /pro/i.test(model)
                  ? tier.isPeak ? t('rateProPeak') : t('rateProOff')
                  : tier.isPeak ? t('ratePeak') : t('rateOff')
                : t('noPricing')
            }),
            jsx('div', { className: 'ds-cost-muted', children: t('estimate') }),

            // Balance + console link
            jsxs('div', {
              className: 'ds-cost-div',
              children: [
                jsxs('div', {
                  className: 'ds-cost-row',
                  children: [
                    jsx('span', { children: t('balance') }),
                    jsx('span', {
                      className: 'ds-balance',
                      children: settings.balance == null ? t('empty') : `¥${Number(settings.balance).toFixed(2)}`
                    })
                  ]
                }),
                jsxs('div', {
                  className: 'ds-cost-row',
                  children: [
                    jsx('span', { children: t('balanceHint') }),
                    jsx('input', {
                      className: 'ds-input',
                      type: 'number',
                      step: '0.01',
                      min: '0',
                      defaultValue: settings.balance ?? '',
                      onBlur: event => {
                        const raw = event.target.value
                        settings.balance = raw === '' ? null : Math.max(0, Number(raw) || 0)
                        saveSettings(ctx)
                        $tick.set($tick.get() + 1)
                      },
                      onKeyDown: event => {
                        if (event.key === 'Enter') event.currentTarget.blur()
                      }
                    })
                  ]
                }),
                jsxs('div', {
                  className: 'ds-cost-row',
                  children: [
                    jsx('span', { children: t('currency') }),
                    jsxs('div', {
                      className: 'ds-seg',
                      children: ['CNY', 'USD'].map(code =>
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
                            children: code === 'CNY' ? '¥ CNY' : '$ USD'
                          },
                          code
                        )
                      )
                    })
                  ]
                }),
                settings.currency === 'CNY'
                  ? jsxs('div', {
                      className: 'ds-cost-row',
                      children: [
                        jsx('span', { children: t('rate') }),
                        jsx('input', {
                          className: 'ds-input',
                          type: 'number',
                          step: '0.01',
                          min: '0',
                          defaultValue: Number(cnyRate().toFixed(4)),
                          onBlur: event => {
                            const value = Number(event.target.value)
                            if (value > 0) {
                              settings.rate = value
                              settings.rateAt = Date.now()
                              saveSettings(ctx)
                              $tick.set($tick.get() + 1)
                            }
                          },
                          onKeyDown: event => {
                            if (event.key === 'Enter') event.currentTarget.blur()
                          }
                        })
                      ]
                    })
                  : null,
                jsxs('button', {
                  type: 'button',
                  className: 'ds-link',
                  onClick: () => ctx.os?.openExternal?.(CABINET_URL),
                  children: [
                    jsx('span', { children: t('cabinet') }),
                    jsx('span', { 'aria-hidden': true, children: '↗' })
                  ]
                })
              ]
            }),
            jsx('div', { className: 'ds-cost-muted', children: t('lifetime') }),
            (ledger.history || []).length
              ? jsx('div', {
                  className: 'ds-cost-hist',
                  children: ledger.history
                    .slice(-8)
                    .reverse()
                    .map((item, index) =>
                      jsxs(
                        'div',
                        {
                          className: 'ds-cost-hist-row',
                          children: [
                            jsx('span', {
                              children: new Date(item.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                            }),
                            jsx('span', { children: money(item.usd) })
                          ]
                        },
                        `${item.ts}-${index}`
                      )
                    )
                })
              : jsx('div', { className: 'ds-cost-muted', children: t('none') })
          ]
        })
      })
    ]
  })
}

function PeakChip() {
  const t = usePluginI18n(ID)
  const [open, setOpen] = useState(false)
  const now = useNow(15_000)
  const tier = peakInfo(now)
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
                jsx('span', { className: 'ds-cost-head-model', children: tier.isPeak ? `${t('peak')} ×2` : t('offPeak') })
              ]
            }),
            jsxs('div', {
              className: 'ds-cost-row',
              children: [
                jsx('span', { children: tier.isPeak ? t('nextOffPeak') : t('nextPeak') }),
                jsx('span', { children: fmtDuration(tier.switchAt - now) })
              ]
            }),
            jsx(TimerBar, { tier, now }),
            jsx('div', {
              className: 'ds-cost-row',
              children: [jsx('span', { children: t('windows') }), jsx('span', { children: localWindows() })]
            }),
            jsx('div', { className: 'ds-cost-muted', children: t('localNote') })
          ]
        })
      })
    ]
  })
}

function AnswerStrip({ ctx }) {
  const t = usePluginI18n(ID)
  const [open, setOpen] = useState(false)
  const now = useNow(20_000)
  const { sid, busy, usage, model } = useFocused()
  const tier = peakInfo(now)
  const rates = tierRates(ratesFor(model), tier.isPeak)
  seedLedger(ctx, sid, usage, model, rates)
  const ledger = ledgerFor(sid)

  const cost = busy ? numberOrNull(ledger.live) : numberOrNull(ledger.last)
  const tokens = busy ? ledger.liveTokens : ledger.lastTokens
  if (!usage || !rates || cost == null) return null

  const totalTokens = tokens ? tokens.input + tokens.cacheRead + tokens.output : 0
  const history = ledger.history || []

  const strip = jsxs('button', {
    type: 'button',
    className: 'ds-answer-strip',
    'data-clickable': history.length ? 'true' : 'false',
    'aria-label': t('openHistory'),
    children: [
      jsx('span', { children: busy ? t('promptLive') : t('answer') }),
      jsx('span', { className: 'ds-answer-price', children: `≈ ${money(cost)}` }),
      totalTokens ? jsx('span', { children: `${compact(totalTokens)} ток` }) : null,
      jsx('span', {
        className: 'ds-answer-tag',
        'data-peak': tier.isPeak ? 'true' : 'false',
        children: tier.isPeak ? `${t('peak')} ×2` : t('offPeak')
      }),
      jsx('span', { children: `${t('untilSwitch')} ${fmtDuration(tier.switchAt - now)}` })
    ]
  })

  return jsx(Popover, {
    open,
    onOpenChange: setOpen,
    children: [
      jsx(PopoverTrigger, { asChild: true, children: strip }),
      jsx(PopoverContent, {
        side: 'top',
        align: 'end',
        className: 'ds-cost-panel',
        'aria-label': t('history'),
        children: jsxs('div', {
          children: [
            jsxs('div', {
              className: 'ds-cost-head',
              children: [
                jsx('span', { className: 'ds-cost-head-title', children: t('history') }),
                jsx('span', { className: 'ds-cost-head-model', children: model })
              ]
            }),
            history.length
              ? jsx('div', {
                  className: 'ds-cost-hist',
                  children: history
                    .slice(-10)
                    .reverse()
                    .map((item, index) =>
                      jsxs(
                        'div',
                        {
                          className: 'ds-cost-hist-row',
                          children: [
                            jsx('span', {
                              children: new Date(item.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                            }),
                            jsx('span', { children: money(item.usd) })
                          ]
                        },
                        `${item.ts}-${index}`
                      )
                    )
                })
              : jsx('div', { className: 'ds-cost-muted', children: t('none') })
          ]
        })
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
    ctx.i18n.register(LOCALES)
    const style = document.createElement('style')
    style.textContent = CSS
    document.head.append(style)
    ctx.onDispose(() => style.remove())

    // Refresh the USD→CNY rate once a day (open.er-api.com is CORS-friendly);
    // a manual rate in the popover always wins.
    if (!settings.rateAt || Date.now() - settings.rateAt > 86_400_000) {
      fetch('https://open.er-api.com/v6/latest/USD', { credentials: 'omit' })
        .then(response => response.json())
        .then(data => {
          const rate = Number(data?.rates?.CNY)
          if (rate > 0 && !settings.rate) {
            settings.rate = Math.round(rate * 10_000) / 10_000
            settings.rateAt = Date.now()
            saveSettings(ctx)
            $tick.set($tick.get() + 1)
          }
        })
        .catch(() => {
          /* keep the fallback rate */
        })
    }

    const feed = event => {
      const payload = event?.payload || {}
      const eventSid = event?.session_id || payload.session_id || payload.stored_session_id
      const tick = normalizeTick(payload)
      if (!eventSid || !tick) return
      const merged = { ...(usageBySession.get(eventSid) || {}), ...tick }
      usageBySession.set(eventSid, merged)

      const stored = host.state.focusedStoredSessionId.get()
      const runtime = host.state.focusedSessionId.get()
      if (eventSid === stored || eventSid === runtime) {
        const model = merged.model || host.state.model.get()
        const rates = tierRates(ratesFor(model), peakInfo().isPeak)
        foldDelta(ctx, eventSid, merged, host.state.busy.get(), model, rates)
      }
      $tick.set($tick.get() + 1)
    }
    ctx.onEvent('session.usage', feed)
    ctx.onEvent('session.info', feed)
    ctx.onEvent('message.complete', feed)

    ctx.register({ id: 'cost-chip', area: 'statusBar.right', order: 116, render: () => jsx(CostChip, { ctx }) })
    ctx.register({ id: 'peak-chip', area: 'statusBar.right', order: 117, render: () => jsx(PeakChip, {}) })
    ctx.register({ id: 'answer-strip', area: 'composer.top', render: () => jsx(AnswerStrip, { ctx }) })

    ctx.register({
      id: 'show-spend',
      area: 'palette',
      data: {
        id: `${ID}.show-spend`,
        label: 'DeepSeek spend',
        keywords: ['deepseek', 'cost', 'spend', 'usage', 'tokens', 'расход', 'пик', 'баланс'],
        run: () => {
          const stored = host.state.focusedStoredSessionId.get()
          const runtime = host.state.focusedSessionId.get()
          const sid = stored || runtime || 'live'
          const usage =
            (stored && usageBySession.get(stored)) || (runtime && usageBySession.get(runtime)) || host.state.focusedUsage.get()
          const model = usage?.model || host.state.model.get()
          const tier = peakInfo()
          const rates = tierRates(ratesFor(model), tier.isPeak)
          seedLedger(ctx, sid, usage, model, rates)
          const ledger = ledgerFor(sid)
          const b = buckets(usage)
          host.notify({
            kind: 'info',
            message:
              `DeepSeek ≈ сессия ${money(ledger.lastSnap ? ledger.priced : null)} · ответ ${money(numberOrNull(ledger.last))} · ` +
              (settings.balance == null ? '' : `баланс ¥${Number(settings.balance).toFixed(2)} · `) +
              `${tier.isPeak ? 'пик ×2' : 'off-peak'}, смена через ${fmtDuration(tier.switchAt - Date.now())} · ` +
              `${compact(b.input)} in / ${compact(b.cacheRead)} cache / ${compact(b.output)} out`
          })
        }
      }
    })
  }
}
