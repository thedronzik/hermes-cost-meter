<p align="center">
  <img src="assets/banner.svg" alt="Hermes Cost Meter — DeepSeek spend for the Hermes desktop" width="100%">
</p>

<p align="center">
  <a href="https://github.com/thedronzik/hermes-cost-meter/releases"><img alt="version" src="https://img.shields.io/badge/version-1.0.0-4d6bfe?style=flat-square"></a>
  <img alt="license" src="https://img.shields.io/badge/license-MIT-39d3c3?style=flat-square">
  <img alt="platform" src="https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-6b7fa8?style=flat-square">
  <img alt="hermes" src="https://img.shields.io/badge/Hermes%20Desktop-plugin-8a5cf6?style=flat-square">
</p>

<p align="center">
  <b>Per-answer price, session total, and the DeepSeek peak / off-peak countdown — right in the Hermes desktop status bar.</b><br>
  <sub>Inspired by <a href="https://github.com/Han-1413141/dsh-cost-meter">dsh-cost-meter</a> for DeepSeek Harness.</sub>
</p>

---

## What it shows

| Surface | Readout |
|---|---|
| Status bar | `● ¥0.2300 · ¥0.0084` — session spend · last answer |
| Status bar | `● off-peak 5ч 12м` with a live progress bar — current DeepSeek tier and time to the next switch (amber during peak) |
| Above the composer | `Ответ ≈ ¥0.0084 · 4.7k ток · off-peak · Смена тарифа через 5ч 12м` after every reply, counting live while the answer streams |
| Cost popover | Session, last answer, token split, API calls, tier countdown, **DeepSeek balance**, quick settings |
| Answer strip popover | The last 10 answers with their times and prices |
| `⌘K` | **DeepSeek spend** — the same numbers as a toast |

<p align="center">
  <img src="assets/panel.svg" alt="Cost popover with balance, tier countdown and settings" width="640">
</p>

## Why

Hermes already estimates DeepSeek cost in `state.db` (off-peak rates, visible in `/usage`), but it never shows **what a single answer cost**, and it does not model DeepSeek's **peak ×2 pricing**. This plugin prices every token delta at the tier in force when it arrived, so a tier switch never rewrites money already spent.

- Prices follow the session's cumulative counters (`session.usage` ticks, `session.info`, `message.complete`).
- The session total is checked up front from the cumulative usage, then extended with priced deltas.
- The unit rates are the same official snapshot Hermes uses: `$0.15 / $0.60 / $0.003` per 1M tokens (input / output / cache read), `deepseek-v4-pro` at `$0.66 / $1.98 / $0.022`.
- Peak hours cost 2×. Peak = Beijing (UTC+8) weekdays **09:00–12:00** and **14:00–18:00** — the same windows Hermes' pricing comment lists in UTC (Mon–Fri 01–04 + 06–10).

## Currency

The DeepSeek console bills in **CNY**, so the plugin does too by default.

- `CNY` — prices converted from the USD estimate at the current USD→CNY rate (fetched daily from `open.er-api.com`, cached; editable in the popover).
- `USD` — raw estimate, same as `/usage`.

The **balance** is entered once in the cost popover (in ¥) and shown next to a link to the [DeepSeek console](https://platform.deepseek.com/usage). It is stored locally with `ctx.storage` — no keys, no network calls for it.

## Install

### Windows (PowerShell)

```powershell
irm https://raw.githubusercontent.com/thedronzik/hermes-cost-meter/main/install.ps1 | iex
```

### macOS / Linux

```bash
curl -fsSL https://raw.githubusercontent.com/thedronzik/hermes-cost-meter/main/install.sh | bash
```

### Manual

Copy `plugin.js` into a folder that matches the plugin id:

```
<HERMES_HOME>/desktop-plugins/hermes-cost-meter/plugin.js
```

`<HERMES_HOME>` is `~/.hermes` by default (`%LOCALAPPDATA%\hermes` on Windows), or `profiles/<name>/` under a named profile.

Then reload the app's plugins: **⌘K → “Reload desktop plugins”**. The plugin is enabled by default — no settings toggle needed.

## Settings

All in the cost popover (click the `¥ … · …` chip):

- **Currency** — `¥ CNY` / `$ USD`.
- **Rate** — ¥ per $, auto-filled daily, editable.
- **Balance** — your DeepSeek balance in ¥.
- **DeepSeek console** — opens `platform.deepseek.com/usage`.

## Notes & limitations

- **Simple interface mode** hides the status bar by policy — the composer strip and the `⌘K` command still work.
- The plugin API has no per-assistant-message slot, so the per-answer price is the strip **directly above the composer** (the end of the transcript), not a badge inside the bubble.
- Spend is counted from the moment the plugin sees the chat; lifetime totals stay in the app's own **Cost** column (session-list menu → Show → Cost).
- Balance is manual: DeepSeek's balance endpoint needs your API key, which a desktop plugin cannot read from Hermes' secrets. Enter the number once and update it when you top up.

## Русский

Плагин для Hermes Desktop: стоимость сессии, **цена каждого ответа** и **таймер пиковых/off-peak часов** DeepSeek.

- `● ¥0.2300 · ¥0.0084` — сессия и последний ответ в статус-баре.
- `● off-peak 5ч 12м` — текущий тариф с полоской-таймером до смены.
- Над полем ввода после каждого ответа: `Ответ ≈ ¥0.0084 · 4.7k ток · off-peak · Смена тарифа через …`, клик — история ответов.
- В поповере: баланс в юанях, курс, валюта и ссылка в кабинет DeepSeek.

Пиковые часы DeepSeek — пн–пт 09:00–12:00 и 14:00–18:00 по Пекину, тариф ×2; окна показываются в вашем местном времени.

## License

MIT © 2026 Andrey “thedronzik” Zaplotnikov
