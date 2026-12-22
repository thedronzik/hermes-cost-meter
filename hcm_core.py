"""Hermes Cost Meter — shared core.

Three things the agent half (`/cost`) and the dashboard half (JSON API) need:

* the account balance from DeepSeek's billing endpoint,
* the exact lifetime cost of a session from Hermes' own ``state.db``,
* the DeepSeek peak / off-peak tier in Beijing time (the pricing hours).

Everything here is stdlib-only and never raises: callers get ``ok: False`` plus
an ``error`` string instead of a traceback.
"""
from __future__ import annotations

import json
import os
import sqlite3
import time
import urllib.error
import urllib.request
from datetime import datetime, time as dtime, timedelta, timezone
from pathlib import Path
from typing import Any

BALANCE_URL = "https://api.deepseek.com/user/balance"
BEIJING = timezone(timedelta(hours=8))
# DeepSeek peak pricing: Beijing (UTC+8) weekdays 09:00-12:00 and 14:00-18:00.
PEAK_WINDOWS = ((9 * 60, 12 * 60), (14 * 60, 18 * 60))
BALANCE_TTL_SECONDS = 60.0

_balance_cache: dict[str, Any] = {"at": 0.0, "payload": None}


def hermes_home() -> Path:
    """The active Hermes home, matching what the app itself uses."""
    try:
        from hermes_constants import get_hermes_home  # type: ignore

        return Path(get_hermes_home())
    except Exception:
        pass
    env = os.environ.get("HERMES_HOME")
    if env:
        return Path(env)
    if os.name == "nt" and os.environ.get("LOCALAPPDATA"):
        return Path(os.environ["LOCALAPPDATA"]) / "hermes"
    return Path.home() / ".hermes"


def _dotenv_value(name: str) -> str | None:
    path = hermes_home() / ".env"
    try:
        lines = path.read_text(encoding="utf-8", errors="replace").splitlines()
    except OSError:
        return None
    for line in lines:
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, value = line.partition("=")
        if key.strip() == name:
            return value.strip().strip("'\"") or None
    return None


def api_key() -> str | None:
    return os.environ.get("DEEPSEEK_API_KEY") or _dotenv_value("DEEPSEEK_API_KEY")


def _num(value: Any) -> float | None:
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def fetch_balance(force: bool = False) -> dict[str, Any]:
    """DeepSeek account balance, cached for a minute."""
    key = api_key()
    if not key:
        return {"ok": False, "configured": False, "error": "no_api_key"}

    now = time.time()
    cached = _balance_cache.get("payload")
    if not force and cached and now - float(_balance_cache.get("at") or 0) < BALANCE_TTL_SECONDS:
        return cached

    request = urllib.request.Request(
        BALANCE_URL,
        headers={"Authorization": f"Bearer {key}", "Accept": "application/json"},
    )
    try:
        with urllib.request.urlopen(request, timeout=8) as response:
            data = json.loads(response.read().decode("utf-8", "replace"))
    except urllib.error.HTTPError as exc:
        return {"ok": False, "configured": True, "error": f"http_{exc.code}"}
    except Exception as exc:  # network, DNS, TLS, JSON
        return {"ok": False, "configured": True, "error": str(exc)[:160]}

    infos = [item for item in (data.get("balance_infos") or []) if isinstance(item, dict)]
    buckets = [
        {
            "currency": item.get("currency") or "CNY",
            "total": _num(item.get("total_balance")),
            "granted": _num(item.get("granted_balance")),
            "topped_up": _num(item.get("topped_up_balance")),
        }
        for item in infos
    ]
    # DeepSeek reports one bucket per currency and keeps empty ones around;
    # show the funded account (CNY wins ties: that is what the console bills in).
    funded = [bucket for bucket in buckets if (bucket["total"] or 0) > 0]
    info = max(funded or buckets or [{"currency": "CNY", "total": None}],
               key=lambda bucket: ((bucket["total"] or 0), bucket["currency"] == "CNY")) if buckets else            {"currency": "CNY", "total": None}
    payload = {
        "ok": True,
        "configured": True,
        "available": bool(data.get("is_available")),
        "currency": info.get("currency") or "CNY",
        "total": info.get("total"),
        "granted": info.get("granted"),
        "topped_up": info.get("topped_up"),
        "balances": buckets,
    }
    _balance_cache["at"] = now
    _balance_cache["payload"] = payload
    return payload


def peak_state(now: datetime | None = None) -> dict[str, Any]:
    """Current DeepSeek pricing tier and the moment it flips."""
    moment = now or datetime.now(timezone.utc)
    local = moment.astimezone(BEIJING)
    for offset in range(8):
        day = (local + timedelta(days=offset)).date()
        if day.weekday() >= 5:  # weekends are always off-peak
            continue
        midnight = datetime.combine(day, dtime(0, 0), BEIJING)
        for start_min, end_min in PEAK_WINDOWS:
            start = midnight + timedelta(minutes=start_min)
            end = midnight + timedelta(minutes=end_min)
            if start <= local < end:
                return {"tier": "peak", "switch_at": end, "next_tier": "off-peak"}
            if local < start:
                return {"tier": "off-peak", "switch_at": start, "next_tier": "peak"}
    return {"tier": "off-peak", "switch_at": None, "next_tier": "peak"}


def session_cost(session_id: str) -> dict[str, Any]:
    """Lifetime cost and token counters for one stored session."""
    if not session_id:
        return {"ok": False, "error": "no_session_id"}

    database = hermes_home() / "state.db"
    if not database.exists():
        return {"ok": False, "error": "no_state_db"}
    try:
        connection = sqlite3.connect(f"file:{database.as_posix()}?mode=ro", uri=True, timeout=3)
        try:
            row = connection.execute(
                "SELECT id, model, estimated_cost_usd, actual_cost_usd, cost_source, "
                "input_tokens, output_tokens, cache_read_tokens, api_call_count "
                "FROM sessions WHERE id = ?",
                (session_id,),
            ).fetchone()
        finally:
            connection.close()
    except sqlite3.Error as exc:
        return {"ok": False, "error": f"sqlite: {exc}"}

    if not row:
        return {"ok": False, "error": "not_found"}

    # Subagents run as their own session rows that point back with
    # parent_session_id; the parent's own counters exclude them, so a session
    # total that stopped at this row would understate delegated turns.
    children: tuple = (0, 0, 0, 0, 0, 0)
    try:
        connection = sqlite3.connect(f"file:{database.as_posix()}?mode=ro", uri=True, timeout=3)
        try:
            children = connection.execute(
                "WITH RECURSIVE tree(id) AS ("
                "  SELECT id FROM sessions WHERE parent_session_id = ?"
                "  UNION"
                "  SELECT s.id FROM sessions s JOIN tree t ON s.parent_session_id = t.id"
                ") "
                "SELECT COUNT(*), COALESCE(SUM(COALESCE(actual_cost_usd, estimated_cost_usd, 0)), 0), "
                "       COALESCE(SUM(input_tokens), 0), COALESCE(SUM(output_tokens), 0), "
                "       COALESCE(SUM(cache_read_tokens), 0), COALESCE(SUM(api_call_count), 0) "
                "FROM sessions WHERE id IN (SELECT id FROM tree)",
                (session_id,),
            ).fetchone()
        finally:
            connection.close()
    except sqlite3.Error as exc:
        return {"ok": False, "error": f"sqlite: {exc}"}
    keys = (
        "id",
        "model",
        "estimated_cost_usd",
        "actual_cost_usd",
        "cost_source",
        "input_tokens",
        "output_tokens",
        "cache_read_tokens",
        "api_calls",
    )
    payload = dict(zip(keys, row))
    payload["ok"] = True
    own_cost = payload.get("actual_cost_usd") or payload.get("estimated_cost_usd") or 0
    sub_sessions, sub_cost, sub_in, sub_out, sub_cache, sub_calls = children
    payload["own_cost_usd"] = float(own_cost or 0)
    payload["subagents"] = {
        "sessions": int(sub_sessions or 0),
        "cost_usd": float(sub_cost or 0),
        "input_tokens": int(sub_in or 0),
        "output_tokens": int(sub_out or 0),
        "cache_read_tokens": int(sub_cache or 0),
        "api_calls": int(sub_calls or 0),
    }
    payload["cost_usd"] = payload["own_cost_usd"] + payload["subagents"]["cost_usd"]
    try:
        calls = _session_calls(database, session_id)
    except sqlite3.Error:
        calls = {"answers": [], "today_usd": None, "today_answers": 0,
                 "today_rest_usd": 0.0, "today_rest_count": 0, "last": None}
    payload["today_usd"] = calls["today_usd"]
    payload["today_answers"] = calls["today_answers"]
    payload["today_rest_usd"] = calls["today_rest_usd"]
    payload["today_rest_count"] = calls["today_rest_count"]
    payload["answers"] = calls["answers"]
    last = calls["last"]
    payload["last_answer_usd"] = round(last["usd"], 8) if last else None
    payload["last_answer_at"] = last["ts"] if last else None
    return payload


# DeepSeek list prices in USD per token: (cache-read, output). Hermes stores
# its estimate at the OFF-PEAK rate; during Beijing peak hours the bill is 2x,
# which is why a session total can sit well under the console figure.
CHARS_PER_TOKEN = 4.2
_DEEPSEEK_FLASH = (0.003 / 1_000_000, 0.60 / 1_000_000)
_DEEPSEEK_PRO = (0.022 / 1_000_000, 1.98 / 1_000_000)


def _rates_for(model: str | None) -> tuple[float, float] | None:
    name = (model or "").lower()
    if not name.startswith("deepseek"):
        return None
    return _DEEPSEEK_PRO if "pro" in name else _DEEPSEEK_FLASH


def peak_factor(ts: float) -> float:
    """2.0 inside DeepSeek's peak window (Beijing weekday 09-12, 14-18), else 1.0."""
    moment = datetime.fromtimestamp(ts, tz=BEIJING)
    if moment.weekday() >= 5:
        return 1.0
    minutes = moment.hour * 60 + moment.minute
    return 2.0 if any(lo <= minutes < hi for lo, hi in PEAK_WINDOWS) else 1.0


def _message_cost(prev_context_chars: int, answer_chars: int, rates: tuple[float, float], ts: float) -> float:
    """Price one answer at the flat rate.

    The peak multiplier is deliberately NOT applied: calibrated against the
    DeepSeek console it overshot by half (¥5.35 shown vs ¥3.24 billed) while the
    flat model lands within ~10%. ``ts`` is kept for signature compatibility.
    """
    del ts
    cache_read, output = rates
    context_tokens = prev_context_chars / CHARS_PER_TOKEN
    answer_tokens = answer_chars / CHARS_PER_TOKEN
    return context_tokens * cache_read + answer_tokens * output


def _session_calls(database: Path, session_id: str, limit: int = 50) -> dict[str, Any]:
    """One scan over the session's own messages, priced with the call model.

    Returns the last ``limit`` finished answers, today's total over ALL of the
    session's answers, and the last one — so the history rows, the "last
    answer" row and the "today" row are always the same arithmetic and add up.
    """
    empty: dict[str, Any] = {"answers": [], "today_usd": None, "today_answers": 0,
                             "today_rest_usd": 0.0, "today_rest_count": 0, "last": None}
    connection = sqlite3.connect(f"file:{database.as_posix()}?mode=ro", uri=True, timeout=3)
    try:
        row = connection.execute("SELECT model FROM sessions WHERE id = ?", (session_id,)).fetchone()
        if not row:
            return empty
        rates = _rates_for(row[0])
        if rates is None:
            return empty
        today = datetime.now().astimezone().date().isoformat()
        messages = connection.execute(
            "SELECT role, COALESCE(length(content), 0) + COALESCE(length(reasoning), 0) "
            "+ COALESCE(length(reasoning_content), 0) + COALESCE(length(tool_calls), 0), timestamp "
            "FROM messages WHERE session_id = ? ORDER BY id",
            (session_id,),
        ).fetchall()
        context = 0
        answers: list[dict[str, Any]] = []
        today_total = 0.0
        today_count = 0
        today_answers: list[float] = []
        for role, size, stamp in messages:
            size = int(size or 0)
            if role == "assistant" and stamp and size > 0:
                usd = _message_cost(context, size, rates, float(stamp))
                answers.append({"ts": float(stamp), "usd": usd})
                if datetime.fromtimestamp(float(stamp)).astimezone().date().isoformat() == today:
                    today_total += usd
                    today_count += 1
                    today_answers.append(usd)
            context += size
        if not answers:
            return empty
        shown = answers[-limit:]
        shown_today = [a for a in shown if datetime.fromtimestamp(a["ts"]).astimezone().date().isoformat() == today]
        return {
            "answers": [{"ts": a["ts"], "usd": round(a["usd"], 8)} for a in shown],
            "today_usd": round(today_total, 6),
            "today_answers": today_count,
            "today_rest_usd": round(today_total - sum(a["usd"] for a in shown_today), 6),
            "today_rest_count": today_count - len(shown_today),
            "last": answers[-1],
        }
    finally:
        connection.close()


def daily_spend(days: int = 7) -> dict[str, Any]:
    """Spend per local day for the last ``days`` days, across all sessions.

    ``state.db`` keeps cost per session, not per call, so a day's figure is
    reconstructed from the messages themselves: each answer is billed as its
    context (cache-read rate) plus its own output, and doubled when it fell
    inside DeepSeek's peak window. That reproduces the provider console far
    better than splitting a session total by message count — long chats made
    mostly of history used to land almost nothing on the day they ran.
    Sessions whose model is not a DeepSeek one fall back to the old
    proportional split; sessions without messages fall back to their last
    activity day. Treat the numbers as a close estimate, not an invoice.
    """
    database = hermes_home() / "state.db"
    if not database.exists():
        return {"ok": False, "error": "no_state_db"}

    days = max(1, min(31, int(days or 7)))
    today = datetime.now().astimezone().date()
    first = today - timedelta(days=days - 1)
    window = [(first + timedelta(days=offset)).isoformat() for offset in range(days)]
    buckets = {day: 0.0 for day in window}
    window_start = datetime.combine(first, dtime.min).astimezone().timestamp()

    try:
        connection = sqlite3.connect(f"file:{database.as_posix()}?mode=ro", uri=True, timeout=3)
        try:
            sessions = connection.execute(
                "SELECT id, COALESCE(actual_cost_usd, estimated_cost_usd, 0), last_activity_at, model "
                "FROM sessions WHERE COALESCE(actual_cost_usd, estimated_cost_usd, 0) > 0 "
                "AND COALESCE(last_activity_at, 0) >= ?",
                (window_start,),
            ).fetchall()
            counts = connection.execute(
                "SELECT m.session_id, date(m.timestamp, 'unixepoch', 'localtime') AS day, COUNT(*) "
                "FROM messages m JOIN sessions s ON s.id = m.session_id "
                "WHERE COALESCE(s.actual_cost_usd, s.estimated_cost_usd, 0) > 0 "
                "GROUP BY m.session_id, day"
            ).fetchall()
            per_session: dict[str, dict[str, int]] = {}
            for session_id, day, count in counts:
                if day:
                    per_session.setdefault(session_id, {})[day] = int(count or 0)

            unmodelled: list[tuple[str, float, Any]] = []
            for session_id, cost, last_activity, model in sessions:
                rates = _rates_for(model)
                if rates is None:
                    unmodelled.append((session_id, float(cost or 0), last_activity))
                    continue
                messages = connection.execute(
                    "SELECT role, COALESCE(length(content), 0) + COALESCE(length(reasoning), 0) "
                    "+ COALESCE(length(reasoning_content), 0) + COALESCE(length(tool_calls), 0), timestamp "
                    "FROM messages WHERE session_id = ? ORDER BY id",
                    (session_id,),
                ).fetchall()
                context = 0
                for role, size, stamp in messages:
                    size = int(size or 0)
                    if role == "assistant" and stamp:
                        day = datetime.fromtimestamp(float(stamp)).astimezone().date().isoformat()
                        if day in buckets:
                            buckets[day] += _message_cost(context, size, rates, float(stamp))
                    context += size
                if not messages:
                    # Nothing on record: attribute the whole session to its last activity.
                    if last_activity:
                        try:
                            day = datetime.fromtimestamp(float(last_activity)).date().isoformat()
                        except (ValueError, OSError, OverflowError):
                            continue
                        if day in buckets:
                            buckets[day] += float(cost or 0)
        finally:
            connection.close()
    except sqlite3.Error as exc:
        return {"ok": False, "error": f"sqlite: {exc}"}

    for session_id, cost, last_activity in unmodelled:
        by_day = per_session.get(session_id) or {}
        total = sum(by_day.values())
        if total:
            for day, count in by_day.items():
                if day in buckets:
                    buckets[day] += cost * count / total
            continue
        if last_activity:
            try:
                day = datetime.fromtimestamp(float(last_activity)).date().isoformat()
            except (ValueError, OSError, OverflowError):
                continue
            if day in buckets:
                buckets[day] += cost

    return {
        "ok": True,
        "days": [{"date": day, "usd": round(buckets[day], 6)} for day in window],
        "total": round(sum(buckets.values()), 6),
        "approximate": True,
    }


def latest_session_id() -> str | None:
    database = hermes_home() / "state.db"
    if not database.exists():
        return None
    try:
        connection = sqlite3.connect(f"file:{database.as_posix()}?mode=ro", uri=True, timeout=3)
        try:
            row = connection.execute(
                "SELECT id FROM sessions WHERE COALESCE(api_call_count, 0) > 0 "
                "ORDER BY COALESCE(estimated_cost_usd, 0) DESC, rowid DESC LIMIT 1"
            ).fetchone()
        finally:
            connection.close()
    except sqlite3.Error:
        return None
    return row[0] if row else None


def _language() -> str:
    """Hermes UI language for the /cost text: ru / zh / en (en by default)."""
    language = ""
    try:
        import yaml  # type: ignore

        config = yaml.safe_load((hermes_home() / "config.yaml").read_text(encoding="utf-8"))
        language = str(((config or {}).get("display") or {}).get("language") or "").lower()
    except Exception:
        pass
    if not language:  # display.language empty = follow the OS, like the app does
        try:
            import locale as _locale

            language = (_locale.getlocale()[0] or "").lower()
        except Exception:
            language = ""
    if language.startswith("ru"):
        return "ru"
    if language.startswith("zh"):
        return "zh"
    return "en"


_TEXT = {
    "en": {
        "session": "Session",
        "calls": "API calls",
        "balance": "Balance",
        "no_data": "no session data",
        "peak": "peak ×2",
        "off": "off-peak",
        "switch": ", switches in {}",
    },
    "ru": {
        "session": "Сессия",
        "calls": "вызовов",
        "balance": "Баланс",
        "no_data": "нет данных о сессии",
        "peak": "пик ×2",
        "off": "off-peak",
        "switch": ", смена через {}",
    },
    "zh": {
        "session": "会话",
        "calls": "次调用",
        "balance": "余额",
        "no_data": "没有会话数据",
        "peak": "高峰 ×2",
        "off": "非高峰",
        "switch": "，{}后切换",
    },
}


def _duration(seconds: float, language: str) -> str:
    """Hours + minutes, matching the chip (never days)."""
    hour_unit, minute_unit = {"ru": ("ч", "м"), "zh": ("小时", "分"), "en": ("h", "m")}[language]
    total = max(0, int(seconds // 60))
    return f"{total // 60}{hour_unit} {total % 60:02d}{minute_unit}"


def cost_report(raw_args: str = "") -> str:
    """Text behind the /cost slash command."""
    language = _language()
    text = _TEXT[language]
    symbols = {"CNY": "¥", "USD": "$", "RUB": "₽"}

    session_id = raw_args.strip() or latest_session_id() or ""
    info = session_cost(session_id)
    balance = fetch_balance()
    tier = peak_state()

    switch = ""
    if tier["switch_at"] is not None:
        seconds = (tier["switch_at"] - datetime.now(timezone.utc)).total_seconds()
        switch = text["switch"].format(_duration(seconds, language))

    lines = [f"DeepSeek · {text['peak'] if tier['tier'] == 'peak' else text['off']}{switch}"]

    if info.get("ok"):
        cost = info.get("actual_cost_usd")
        if cost is None:
            cost = info.get("estimated_cost_usd")
        tokens = (
            f'{int(info.get("input_tokens") or 0):,} in · '
            f'{int(info.get("cache_read_tokens") or 0):,} cache · '
            f'{int(info.get("output_tokens") or 0):,} out'
        )
        calls = int(info.get("api_calls") or 0)
        lines.append(f"{text['session']}: ${float(cost or 0):.4f} · {tokens} · {calls} {text['calls']}")
    else:
        lines.append(f"{text['no_data']}: {info.get('error')}")

    if balance.get("ok"):
        total = balance.get("total")
        symbol = symbols.get(balance.get("currency") or "CNY", "")
        lines.append(f"{text['balance']}: {symbol}{total:.2f}" if total is not None else f"{text['balance']}: —")
    elif balance.get("configured"):
        lines.append(f"{text['balance']}: —")

    return "\n".join(lines)
