<p align="center">
  <img src="assets/banner.svg" alt="Hermes Cost Meter — DeepSeek spend for the Hermes desktop" width="100%">
</p>

<p align="center">
  <a href="https://github.com/thedronzik/hermes-cost-meter/releases"><img alt="version" src="https://img.shields.io/badge/version-2.0.0-4d6bfe?style=flat-square"></a>
  <img alt="license" src="https://img.shields.io/badge/license-MIT-39d3c3?style=flat-square">
  <img alt="platform" src="https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-6b7fa8?style=flat-square">
  <img alt="hermes" src="https://img.shields.io/badge/Hermes%20Desktop-plugin-8a5cf6?style=flat-square">
</p>

<p align="center">
  <b>Per-answer price, session total, account balance and the DeepSeek peak / off-peak countdown — right in the Hermes desktop status bar.</b><br>
  <sub>Inspired by <a href="https://github.com/Han-1413141/dsh-cost-meter">dsh-cost-meter</a> for DeepSeek Harness.</sub>
</p>

---

## What it shows

| Surface | Readout |
|---|---|
| Status bar | `● ¥4.07 · ¥0.0084` — session spend · last answer |
| Status bar | `● off-peak 57ч 14м` with a live progress bar — current DeepSeek tier and time to the next switch (amber during peak) |
| Above the composer | `Ответ ≈ ¥0.0084 · 4.7k ток` after every reply, counting live while the answer streams |
| Spend popover | Exact session total, last answer, **account balance**, token split, API calls, answer history, currency switch |
| Peak popover | Current tier, countdown, schedule in your local time, and a link to the DeepSeek console |
| `/cost` | The same numbers as a chat command (agent half) |
| `⌘K` | **DeepSeek spend** — a toast with the same figures |

<p align="center">
  <img src="assets/panel.svg" alt="Spend popover and peak-hours popover" width="700">
</p>

## How it works

The repo is a **hybrid Hermes plugin** — two halves, one install:

| Half | Where it runs | What it adds |
|---|---|---|
| `desktop/plugin.js` | Hermes desktop renderer | Chips, popovers, per-answer strip, FX conversion, peak timer |
| `__init__.py` + `dashboard/` | Hermes gateway | `/cost` command, exact lifetime session cost from `state.db`, DeepSeek account balance |

The desktop half alone is fully usable: it prices token deltas live. The backend upgrades two numbers — the session row becomes the **true lifetime total** (Hermes' own estimate, not "since open"), and the popover gains the **balance**.

- Peak hours cost 2×; every token delta is priced at the tier in force when it arrived, so a tier switch never rewrites money already spent.
- Unit rates are Hermes' own official snapshot: `$0.15 / $0.60 / $0.003` per 1M tokens (input / output / cache read); `deepseek-v4-pro` at `$0.66 / $1.98 / $0.022`.
- Peak = Beijing (UTC+8) weekdays **09:00–12:00** and **14:00–18:00**. Weekends are off-peak.
- The balance comes from `GET https://api.deepseek.com/user/balance` with `DEEPSEEK_API_KEY` from your Hermes `.env`. No key → the balance row simply stays hidden.

## Install

```bash
hermes plugins install thedronzik/hermes-cost-meter --enable
```

Then **restart Hermes once** (the backend half loads at gateway start) and make sure the desktop half is on in **Capabilities → Plugins** — desktop plugins ship opt-in.

<details>
<summary>Manual / no CLI</summary>

Copy the package into `<HERMES_HOME>/plugins/hermes-cost-meter/` (`plugin.yaml`, `__init__.py`, `hcm_core.py`, `dashboard/`, `desktop/`), enable it in `plugins.enabled`, place `desktop/plugin.js` in `<HERMES_HOME>/desktop-plugins/hermes-cost-meter/`, then restart Hermes.

The old one-liners still work and install the desktop half only:

```powershell
irm https://raw.githubusercontent.com/thedronzik/hermes-cost-meter/main/install.ps1 | iex
```
```bash
curl -fsSL https://raw.githubusercontent.com/thedronzik/hermes-cost-meter/main/install.sh | bash
```
</details>

## Currency

Pick `$ USD`, `¥ CNY` or `₽ RUB` in the spend popover. The default is CNY, matching the DeepSeek console.

- Estimates are computed in USD (the provider's published unit) and converted at the current rate.
- Rates come from `open.er-api.com`, refreshed in the background **every 6 hours**; the last known values are kept on failure, with `6.7` / `80` as a cold-start fallback.
- The balance is converted the same way, so all the money on screen is in one currency.

## Languages

Russian, English and Chinese, following the Hermes UI language automatically:

- Hermes in **Russian** → Russian
- Hermes in **Chinese** → Chinese
- Anything else (including English) → **English**, the default

All three bundles cover every string — chips, popovers, composer strip, palette toast, `/cost` text. Switching the language in Hermes updates the plugin live.

## Notes & limitations

- **Simple interface mode** hides the status bar — the composer strip, `/cost` and the `⌘K` command still work.
- The plugin API has no per-assistant-message slot, so the per-answer price is the strip **directly above the composer**, not a badge inside the bubble.
- Time to the next tier switch is shown in **hours and minutes only** — a weekend gap reads `57ч 14м`, never `2д 5ч`.
- The plugin never talks to DeepSeek except for the balance call, and the API key never leaves the gateway process.

## Русский

Плагин для Hermes Desktop: стоимость сессии, **цена каждого ответа**, **баланс DeepSeek** и **таймер пиковых/off-peak часов**.

- `● ¥4.07 · ¥0.0084` — сессия и последний ответ в статус-баре.
- `● off-peak 57ч 14м` — текущий тариф с полоской-таймером до смены (часы и минуты, без дней).
- Над полем ввода после каждого ответа: `Ответ ≈ ¥0.0084 · 4.7k ток`, клик — история ответов.
- В поповере расхода: **точный расход за всю сессию** (из `state.db`), последний ответ, **баланс**, токены, вызовы, история и переключатель `$ USD / ¥ CNY / ₽ RUB`.
- В поповере пиковых часов: состояние тарифа, обратный отсчёт, окна в вашем времени и ссылка в кабинет DeepSeek.
- Команда `/cost` в чате — те же цифры текстом.
- Курс валют подтягивается в фоне каждые 6 часов, вручную ничего вводить не нужно.

Пиковые часы DeepSeek — пн–пт 09:00–12:00 и 14:00–18:00 по Пекину, тариф ×2; окна показываются в вашем местном времени.

## License

MIT © 2026 Andrey “thedronzik” Zaplotnikov
