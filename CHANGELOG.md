# Changelog

## 2.6.1 — 2026-12-06

- Popover row `Вызовов API` → **`Промтов`** (en `Prompts`, zh `提问数`), and the number is now the count of the session's user prompts (`prompts` from `/summary`, i.e. the same turns the history lists — `api_call_count` is no longer shown).

## 2.6.0 — 2026-12-06

- **`Последний ответ` → `Последний промт`** (en `Last prompt`, zh `上次提问`), and it now means exactly what its name says: the last user prompt's turn — every model call it took, summed — i.e. the last row of the history list. Before, the chip showed the live ledger's price of a *single* answer while history showed the whole prompt, so the two could differ by an order of magnitude (¥0.026 vs ¥1.57).
- The chip, the popover rows and the history now all read `/summary` (single source); the live ledger is only a fallback when the backend is unreachable. `/summary` is polled every 15 s (5 s while the popover is open) so the chip stops drifting between opens.
- Backend: `last_answer_usd/at` → `last_prompt_usd/at/calls`; `_session_calls` → `_session_turns`. UI: `promptCost` → `lastPromptUsd`, `backendTurns` → `historyRows`, `lifetimeUsd` → `sessionTotalUsd`, `callsCount` → `apiCallsLabel`, `b` → `tokenBuckets`, dead `promptLive` keys removed.

## 2.5.2 — 2026-12-06

- History rows spell out the count: `14:05 (6 ходов)` (ru, plural-aware: ход / хода / ходов; en `(6 turns)`; zh `(6 步)`).

## 2.5.1 — 2026-12-06

- History rows read `14:05 (6)  ¥0.0034` — the call count sits in parentheses right after the prompt's stamp; the separate middle column is gone.

## 2.5.0 — 2026-12-06

- **History is grouped by your prompt, not by model call.** Each row is one prompt: `Число/время` of the prompt, how many model calls it took, and the total price of all those calls. The backend builds `turns` (messages are split on `role = user`), so multi-step tool loops collapse into a single line; the sum of today's rows equals `Сегодня`.
- Removed the "Ещё N ответов сегодня" line.

## 2.4.9 — 2026-12-06

- **Calibrated against the console.** The peak ×2 multiplier is gone (it made the key total ¥5.35 against ¥3.24 billed) and the chars-per-token factor moved 3.6 → 4.2 (calibrated on single-day sessions against Hermes' own token counts). Key-wide today now reads ≈¥3.6–3.7 vs the console's ¥3.24.
- **The history adds up to `Сегодня`.** When a day has more than 50 answers, the rows alone can't sum to the day's total, so the popover shows one extra line — `Ещё N ответов сегодня` with their money — under the list. `visible rows + that line = Сегодня`.

## 2.4.8 — 2026-12-06

- Fixed the spend chip crashing (`Cannot access 'b' before initialization`) and being replaced by the plugin name: the call-count fallback read `b` before the token buckets were computed. `b` is now defined first.

## 2.4.7 — 2026-12-06

- **History, `Последний ответ` and `Сегодня` now come from one arithmetic.** The history rows were the live ledger's own prices (Hermes off-peak, only turns the plugin watched); `Сегодня` was a separate backend model that also counted subagents — they could not agree. The backend now returns the session's per-answer list (`answers`) priced with the same call model, `Сегодня` counts the session's own answers, and the popover renders those rows. Sum of today's visible rows = `Сегодня`.
- With more than 50 answers in a day only the last 50 are listed; a note under history says how many there are today (`today_answers`).
- `Вызовы` stays the number of API requests in `state.db` (`api_call_count`) — one answer can be several requests, so it is not the number of history rows.

## 2.4.6 — 2026-12-06

- **Opening an older session no longer shows empty `Вызовы` / `Последний ответ`.** The live ledger only knows turns the desktop plugin watched, so a session opened later (or after a restart) had nothing. The popover now falls back to `/summary`: `api_calls` for the call count, and a new `last_answer_usd` — the price of the last finished answer, rebuilt from the messages with the same call model as the daily block.

## 2.4.5 — 2026-12-06

- `Последний ответ` keeps the last finished answer's price while a new turn is streaming instead of showing `—` (the streaming live value is still tracked internally for the ledger, just not displayed in that row). An empty `—` now means only that the session has no finished answer yet.

## 2.4.4 — 2026-12-06

- The answer row keeps one label, `Последний ответ`, whether or not a turn is running. While streaming, the same row just shows the running amount.

## 2.4.3 — 2026-12-06

- Fixed the `Сегодня` label rendering lowercase: the day-list key `today` (lowercase, for the bar rows) was declared twice in the same locale object and overwrote the row label. The day-list key is now `todayLower`; the popover row is `Сегодня` again.
- The "≈" note under the daily block now describes the per-call model instead of the old message-count split.

## 2.4.2 — 2026-12-06

- **The session popover is now strictly about the current session.** `Сегодня` was key-wide (all sessions); it is now this session's own spend for today, including its subagents (`today_usd` from `/summary`, same call model as the daily block). The `Токены` row is gone.
- The off-peak popover keeps the key-wide view: next window, timer, spend by day, week total, balance.

## 2.4.1 — 2026-12-06

- Popover labels are short now: **Всего / Сегодня / Последний ответ** (`Total / Today / Last answer`).
- **Session history scrolls.** It keeps the last 50 answers (was 30), shows at most 9.5 rows and is always pinned to the bottom — the newest call stays in view when the popover opens and when a new answer lands.

## 2.4.0 — 2026-12-06

- **A `Сегодня` row in the spend popover**, between the session total and the last answer.
- **Spend by day is now rebuilt from the messages, not split by message count.** A long chat's total used to be divided evenly over its messages, so a day where the context was already huge landed almost nothing on it (¥1.0 instead of ¥2.63 on the console). Each answer is now billed as its context at the cache-read rate plus its own output, and doubled inside DeepSeek's peak window (Beijing weekday 09–12, 14–18) — the multiplier Hermes' stored estimate does not apply. Checked against the provider console: ¥2.89 vs ¥2.63 for the same day.
- Session totals are unchanged: they remain Hermes' own figures from `state.db` (off-peak rates), so a session that ran through peak hours will still read below the bill; `Сегодня` and the 7-day block are the ones that track the console.

## 2.3.2 — 2026-12-06

- **Repository hygiene for the install scanner.** Committed `__pycache__/*.pyc` files are gone and ignored, so the scan verdict is `safe` instead of `caution` (caution = HIGH finding = blocked from the web UI on a server install). README: the shell one-liner no longer pipes curl into bash, and a "What it touches" section lists every file and network endpoint.

## 2.3.1 — 2026-12-06

- «Сессия (всего)» now includes delegated subagents. They run as their own session rows linked by `parent_session_id`, and the parent's counters exclude them, so the figure understated every delegated turn. The backend rolls up all descendants (`cost_usd`) and the popover adds a `Сабагенты · N` row with their share.
- The per-answer price and history stay per focused session — subagent ticks arrive under their own session ids. The 7-day block already summed every session, so it needed no change.

## 2.3.0 — 2026-12-05

- **The UI survives reinstall and repair.** The installer now ships the desktop half as a STANDALONE plugin (`desktop-plugins/hermes-cost-meter/`, no opt-in marker) and moves the package source to `desktop.off`, so the Electron shell cannot re-stamp it off after an app restart. The UI is on by default; there is nothing to toggle.
- Two rows in Capabilities → Plugins by design: `hermes-cost-meter` (the package: version, description, update) and `Cost Meter` (the standalone UI).
- README: what each row is, how to update (re-run the installer so the UI copy refreshes too).

## 2.2.3 — 2026-12-05

- A fresh session no longer inherits the previous chat's total: the runtime id is trusted only once the new session reports usage of its own, and an answer whose session id does not match the request is discarded.
- The popover clears its state when the focus moves, so switching chats can't leave the old session's numbers on screen.

## 2.2.2 — 2026-12-05

- The settings page is mounted **after** the status-bar chips and inside a guard: a failure there can no longer take the whole plugin down (that is what made the chips disappear while the package still looked installed).
- README: the opt-in rule for a unified package's desktop half (Capabilities → Plugins switch, reset by a reinstall or repair) and the two plugin lists, side by side.

## 2.2.1 — 2026-12-05

- Session history no longer scrolls: the latest answers fit the panel as a plain list.
- The spend popover is titled by scope — **«Расход сессии» / Session spend** — since the model is named on the right.
- The balance sits directly under the 7-day total; the separate «Аккаунт» section header is gone.
- The peak-hours note is one line: «В пиковые часы тариф ×2.»

## 2.2.0 — 2026-12-05

- The spend popover is session-scoped: its history is now **«История сессии» / Session history**, and the balance moved out of it.
- The peak popover became the account view: tariff block first, then **balance** and a **7-day spend chart** across all sessions, with the 7-day total and the DeepSeek console link as a proper button.
- New `GET /daily?days=7` endpoint: daily spend is allocated from each session's stored estimate by that day's share of its messages.
- Daily rows are labelled «сегодня», «вчера» and short weekdays in the system locale.

## 2.1.1 — 2026-12-05

- The plugin now has a **Settings ▸ Plugins** page (`DeepSeek`): currency switch, the live USD→CNY / USD→RUB rates and their last refresh. Plugins without a settings page were invisible in that list.
- The page title follows the Hermes UI language live, like the rest of the plugin.

## 2.1.0 — 2026-12-05

- Peak popover: the `off-peak` / `peak ×2` label, the countdown and the peak windows are tinted by the tariff — green for off-peak, amber for peak.
- Answer history: a section header, oldest at the top and newest at the bottom, prices tinted by the tariff they were billed at.
- History stamps follow the system locale and stay compact: `14:32` today, `вчера 14:32` yesterday, `12 нояб. 14:32` for older answers.
- Tier for an existing history row is derived from its timestamp, so stored ledgers need no migration.
- README screenshot refreshed.

## 2.0.1 — 2026-12-04

- Removed the composer strip: it duplicated the status-bar chip (last answer, live price) and the chip popover (history).
- Dropped the token bookkeeping that only existed for that strip.

## 2.0.0 — 2026-12-04

- **Hybrid package**: agent half (`plugin.yaml`, `__init__.py`, `dashboard/`) + desktop half (`desktop/plugin.js`).
- `/cost` command and `GET /summary`, `GET /balance` endpoints.
- Exact lifetime session cost from `state.db` and the DeepSeek account balance in the spend popover.
- Chinese UI; languages follow the app (`<html lang>`): ru / zh, English otherwise.
- Peak countdown in hours and minutes only (no day rollover).
- `hermes plugins install` support; installers rewritten.

## 1.2.0

- Russian and English, resolved from the Hermes UI language.

## 1.1.0

- USD / CNY / RUB switch with a 6-hour FX refresh; no manual rate entry.
- Spend popover and peak popover split by purpose; DeepSeek console link.

## 1.0.0

- First release: session spend, per-answer price, peak / off-peak timer.
