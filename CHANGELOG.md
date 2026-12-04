# Changelog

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
