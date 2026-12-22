<p align="center">
  <img src="assets/banner.svg" alt="Hermes Cost Meter — DeepSeek spend for the Hermes desktop" width="100%">
</p>

<p align="center">
  <a href="https://github.com/thedronzik/hermes-cost-meter/releases"><img alt="version" src="https://img.shields.io/badge/version-2.4.6-4d6bfe?style=flat-square"></a>
  <img alt="license" src="https://img.shields.io/badge/license-MIT-39d3c3?style=flat-square">
  <img alt="platform" src="https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-6b7fa8?style=flat-square">
  <img alt="hermes" src="https://img.shields.io/badge/Hermes%20Desktop-plugin-8a5cf6?style=flat-square">
  <a href="CHANGELOG.md"><img alt="changelog" src="https://img.shields.io/badge/changelog-2.4.6-6b7fa8?style=flat-square"></a>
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
| Spend popover | Exact session total, last answer, token split, API calls, **session history** (oldest first, dated, tariff-tinted), currency switch |
| Peak popover | Current tier, countdown and windows tinted by the tariff; **spend per day for the last 7 days** with a 7-day total, **account balance**, link to the DeepSeek console |
| `/cost` | The same numbers as a chat command (agent half) |
| `⌘K` | **DeepSeek spend** — a toast with the same figures |
| Settings ▸ Plugins | **DeepSeek** page — currency switch and the live USD→CNY / USD→RUB rates |

<p align="center">
  <img src="assets/panel.svg" alt="Spend popover and peak-hours popover" width="700">
</p>

## How it works

The repo is a **hybrid Hermes plugin** — two halves, one install:

| Half | Where it runs | What it adds |
|---|---|---|
| `desktop/plugin.js` | Hermes desktop renderer | Chips, popovers, per-answer price, FX conversion, peak timer |
| `__init__.py` + `dashboard/` | Hermes gateway | `/cost` command, exact lifetime session cost from `state.db`, DeepSeek account balance |

The desktop half alone is fully usable: it prices token deltas live. The backend upgrades two numbers — the session row becomes the **true lifetime total** (Hermes' own estimate, not "since open"), and the popover gains the **balance**.

```
hermes-cost-meter/
  plugin.yaml              agent-half manifest
  __init__.py              /cost slash command
  hcm_core.py              balance, session totals, peak-window math
  dashboard/               GET /summary, /daily and /balance (plugin host API)
  desktop/plugin.js        the UI, loaded uncompiled
```

- Peak hours cost 2×; every token delta is priced at the tier in force when it arrived, so a tier switch never rewrites money already spent.
- Unit rates are Hermes' own official snapshot: `$0.15 / $0.60 / $0.003` per 1M tokens (input / output / cache read); `deepseek-v4-pro` at `$0.66 / $1.98 / $0.022`.
- Peak = Beijing (UTC+8) weekdays **09:00–12:00** and **14:00–18:00**. Weekends are off-peak.
- Spend per day covers every session: Hermes stores cost per session, so a session that spans several days is split by how many of its messages fall on each day. It is an allocation of the estimate, not a bill.
- The answer history is oldest-first; each price is tinted green (off-peak) or amber (peak) by the tariff it was billed at, and its stamp follows your system locale — `14:32`, `вчера 14:32`, `12 нояб. 14:32`.
- The balance comes from `GET https://api.deepseek.com/user/balance` with `DEEPSEEK_API_KEY` from your Hermes `.env`, and the funded currency bucket is picked automatically (CNY on most accounts). No key → the balance row simply stays hidden.

`/cost` looks like this:

```
DeepSeek · off-peak, смена через 52ч 09м
Сессия: $0.6655 · 545,886 in · 134,715,392 cache · 299,107 out · 520 вызовов
Баланс: ¥247.42
```

## Install

```bash
hermes plugins install thedronzik/hermes-cost-meter --enable
```

Then **restart Hermes once** (the backend half loads at gateway start) and make sure the desktop half is on in **Capabilities → Plugins** — desktop plugins ship opt-in.

Two different lists, both real:

| Where | What it lists |
|---|---|
| **Capabilities → Plugins** | Every package you can install, toggle or rescan. This is the switch that turns the desktop half on. |
| **Settings → Plugins** | Only plugins that expose a settings page. This one has «Расход сессии» — currency and FX rates. |

**Installed with `install.ps1` / `install.sh`?** The installer ships the UI as a **standalone** desktop plugin (`desktop-plugins/hermes-cost-meter/`, no opt-in marker) and moves the package source to `desktop.off`. Result: two rows — `hermes-cost-meter` (package: version, description, update) and `Cost Meter` (the UI) — and the UI is on by default after every restart, with nothing to toggle. Updating means re-running the installer so the UI copy is refreshed too.

**Why the switch stays put.** The on/off choice is stored in the app profile (`hermes.desktop.pluginDecisions.v2`) and survives restarts, package updates and `hermes plugins update`; only a wipe of the app's data (repair / reinstall) clears it. The row itself is built from the package on disk, so it stays listed even with the switch off — the plugin can be off, but it does not vanish.

<details>
<summary>If the plugin is missing</summary>

0. A unified package's **desktop half ships off**: the switch in **Capabilities → Plugins** is what turns it on, and reinstalling or repairing the app resets that switch. Turn it on first.
1. **Capabilities → Plugins → Rescan** — the app re-reads `<HERMES_HOME>/desktop-plugins`.
2. Reinstall with `--force`, then restart Hermes:
   ```bash
   hermes plugins install thedronzik/hermes-cost-meter --enable --force
   ```
3. Balance and «Расход по дням» need the backend half: check `hermes plugins list` shows it `enabled`, and that the gateway has been restarted since the install.
</details>

<details>
<summary>Manual / no CLI</summary>

Copy the package into `<HERMES_HOME>/plugins/hermes-cost-meter/` (`plugin.yaml`, `__init__.py`, `hcm_core.py`, `dashboard/`, `desktop/`), enable it in `plugins.enabled`, place `desktop/plugin.js` in `<HERMES_HOME>/desktop-plugins/hermes-cost-meter/`, then restart Hermes.

The one-liners install the desktop half only (no balance, local session total):

```powershell
irm https://raw.githubusercontent.com/thedronzik/hermes-cost-meter/main/install.ps1 | iex
```
```bash
curl -fsSL -o install.sh https://raw.githubusercontent.com/thedronzik/hermes-cost-meter/main/install.sh
less install.sh   # read it before running
bash install.sh
```
</details>

## What it touches

For reviewers (including Hermes' install scanner):

- `<HERMES_HOME>/state.db` — opened **read-only**; only `sessions`, `messages`, `usage_events` are read.
- DeepSeek API — the balance lookup, using the key already in your Hermes config.
- `open.er-api.com` — exchange rates for the currency switcher (cached 6 h, with a static fallback).
- No telemetry, no uploads, no writes outside its own settings keys.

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

All three bundles cover every string — chips, popovers, palette toast, `/cost` text. Switching the language in Hermes updates the plugin live.

## Notes & limitations

- **Simple interface mode** hides the status bar — `/cost` and the `⌘K` command still work.
- The per-answer price lives in the status-bar chip (live while streaming, frozen when the turn settles); the full list is in its popover.
- Time to the next tier switch is shown in **hours and minutes only** — a weekend gap reads `57ч 14м`, never `2д 5ч`.
- The plugin never talks to DeepSeek except for the balance call, and the API key never leaves the gateway process.
- Backend numbers appear after the gateway restart; before that the chip falls back to the local estimate silently.

## Русский

Плагин для Hermes Desktop: стоимость сессии, **цена каждого ответа**, **баланс DeepSeek** и **таймер пиковых/off-peak часов**.

- `● ¥4.07 · ¥0.0084` — сессия и последний ответ в статус-баре.
- `● off-peak 57ч 14м` — текущий тариф с полоской-таймером до смены (часы и минуты, без дней).
- В поповере расхода: **точный расход за всю сессию** (из `state.db`), последний ответ, **баланс**, токены, вызовы, история и переключатель `$ USD / ¥ CNY / ₽ RUB`.
- В поповере пиковых часов: состояние тарифа, обратный отсчёт, окна в вашем времени и ссылка в кабинет DeepSeek.
- Команда `/cost` в чате — те же цифры текстом.
- Курс валют подтягивается в фоне каждые 6 часов, вручную ничего вводить не нужно.

Пиковые часы DeepSeek — пн–пт 09:00–12:00 и 14:00–18:00 по Пекину, тариф ×2; окна показываются в вашем местном времени.

## License

MIT © 2026 Andrey “thedronzik” Zaplotnikov
