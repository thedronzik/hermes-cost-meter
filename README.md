<p align="center">
  <img src="assets/banner.svg" alt="Hermes Cost Meter — DeepSeek spend for the Hermes desktop" width="100%">
</p>

<p align="center">
  <a href="https://github.com/thedronzik/hermes-cost-meter/releases"><img alt="version" src="https://img.shields.io/badge/version-1.2.0-4d6bfe?style=flat-square"></a>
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
| Status bar | `● ¥1.53 · ¥0.0080` — session spend · last answer |
| Status bar | `● off-peak 5ч 12м` with a live progress bar — current DeepSeek tier and time to the next switch (amber during peak) |
| Above the composer | `Ответ ≈ ¥0.0080 · 4.7k ток` after every reply, counting live while the answer streams |
| Spend popover | Session spend, last answer, token split, API calls, answer history, currency switch |
| Peak popover | Current tier, countdown, schedule in your local time, and a link to the DeepSeek console |
| `⌘K` | **DeepSeek spend** — the same numbers as a toast |

<p align="center">
  <img src="assets/panel.svg" alt="Spend popover and peak-hours popover" width="700">
</p>

## Why

Hermes already estimates DeepSeek cost in `state.db` (off-peak rates, visible in `/usage`), but it never shows **what a single answer cost**, and it does not model DeepSeek's **peak ×2 pricing**. This plugin prices every token delta at the tier in force when it arrived, so a tier switch never rewrites money already spent.

- Prices follow the session's cumulative counters, sampled from the same live usage the status bar reads.
- The session total is seeded from the cumulative usage on open, then extended with priced deltas.
- The unit rates are the same official snapshot Hermes uses: `$0.15 / $0.60 / $0.003` per 1M tokens (input / output / cache read), `deepseek-v4-pro` at `$0.66 / $1.98 / $0.022`.
- Peak hours cost 2×. Peak = Beijing (UTC+8) weekdays **09:00–12:00** and **14:00–18:00** — the same windows Hermes' pricing comment lists in UTC (Mon–Fri 01–04 + 06–10).

## Currency

Pick `$ USD`, `¥ CNY`, or `₽ RUB` in the spend popover. The default is CNY, matching the DeepSeek console.

- The estimate is computed in USD (the provider's published unit), then converted at the current rate.
- Rates come from `open.er-api.com` and refresh in the background **every 6 hours**; the last known values are kept on failure, with `6.7` / `80` as a cold-start fallback.
- Nothing to configure and no manual rate entry — the only network call is that FX request.

## Languages

Russian and English, following the Hermes UI language automatically:

- Hermes is in **Russian** → the plugin is Russian.
- Hermes is in **English** → the plugin is English.
- Any other Hermes language → Russian, the plugin's default.

Both bundles cover every string (chips, popovers, composer strip, palette command); the switch is live — no reload needed.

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

## Notes & limitations

- **Simple interface mode** hides the status bar by policy — the composer strip and the `⌘K` command still work.
- The plugin API has no per-assistant-message slot, so the per-answer price is the strip **directly above the composer** (the end of the transcript), not a badge inside the bubble.
- Spend is counted from the moment the plugin sees the chat; lifetime totals stay in the app's own **Cost** column (session-list menu → Show → Cost).
- No API keys, no account data: the plugin never talks to DeepSeek, only to the FX rate endpoint.

## Русский

Плагин для Hermes Desktop: стоимость сессии, **цена каждого ответа** и **таймер пиковых/off-peak часов** DeepSeek.

- `● ¥1.53 · ¥0.0080` — сессия и последний ответ в статус-баре.
- `● off-peak 5ч 12м` — текущий тариф с полоской-таймером до смены.
- Над полем ввода после каждого ответа: `Ответ ≈ ¥0.0080 · 4.7k ток`, клик — история ответов.
- В поповере расхода: сессия, последний ответ, токены, вызовы, история и переключатель `$ USD / ¥ CNY / ₽ RUB`.
- В поповере пиковых часов: состояние тарифа, обратный отсчёт, окна в вашем времени и ссылка в кабинет DeepSeek.
- Курс валют подтягивается в фоне каждые 6 часов, вручную ничего вводить не нужно.

Пиковые часы DeepSeek — пн–пт 09:00–12:00 и 14:00–18:00 по Пекину, тариф ×2; окна показываются в вашем местном времени.

## License

MIT © 2026 Andrey “thedronzik” Zaplotnikov
