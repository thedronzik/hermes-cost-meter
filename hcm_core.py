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
    return payload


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


def _format_duration(seconds: float) -> dict[str, str]:
    total = max(0, int(seconds // 60))
    words = {
        "ru": ("ч", "м", "меньше минуты"),
        "zh": ("小时", "分", "不到一分钟"),
        "en": ("h", "m", "under a minute"),
    }[_language()]
    if total <= 0:
        return {"compact": words[2], "hours": "0", "minutes": "00"}
    return {
        "compact": f"{total // 60}{words[0]} {total % 60:02d}{words[1]}",
        "hours": str(total // 60),
        "minutes": f"{total % 60:02d}",
    }


def cost_report(raw_args: str = "") -> str:
    """Text behind the /cost slash command."""
    language = _language()
    symbols = {"CNY": "¥", "USD": "$"}
    session_id = raw_args.strip() or latest_session_id() or ""
    info = session_cost(session_id)
    balance = fetch_balance()
    tier = peak_state()

    label = {"ru": "DeepSeek", "zh": "DeepSeek", "en": "DeepSeek"}[language]
    tier_text = {
        "ru": ("пик ×2" if tier["tier"] == "peak" else "off-peak"),
        "zh": ("高峰 ×2" if tier["tier"] == "peak" else "非高峰"),
        "en": ("peak ×2" if tier["tier"] == "peak" else "off-peak"),
    }[language]
    if tier["switch_at"] is not None:
        seconds = (tier["switch_at"] - datetime.now(timezone.utc)).total_seconds()
        duration = _format_duration(seconds)["compact"]
        switch = {
            "ru": f", смена через {duration}",
            "zh": f"，{duration}后切换",
            "en": f", switches in {duration}",
        }[language]
    else:
        switch = ""

    lines = [f"{label} · {tier_text}{switch}"]
    if info.get("ok"):
        cost = info.get("actual_cost_usd")
        if cost is None:
            cost = info.get("estimated_cost_usd")
        tokens = f'{int(info.get("input_tokens") or 0):,} in · ' \
                 f'{int(info.get("cache_read_tokens") or 0):,} cache · ' \
                 f'{int(info.get("output_tokens") or 0):,} out'
        head = {
            "ru": "Сессия",
            "zh": "会话",
            "en": "Session",
        }[language]
        calls = {
            "ru": "вызовов",
            "zh": "次调用",
            "en": "API calls",
        }[language]
        lines.append(f"{head}: ${float(cost or 0):.4f} · {tokens} · {int(info.get('api_calls') or 0)} {calls}")
    else:
        missing = {
            "ru": "нет данных о сессии",
            "zh": "没有会话数据",
            "en": "no session data",
        }[language]
        lines.append(f"{missing}: {info.get('error')}")

    if balance.get("ok"):
        symbol = symbols.get(balance.get("currency") or "CNY", "")
        total = balance.get("total")
        head = {"ru": "Баланс", "zh": "余额", "en": "Balance"}[language]
        lines.append(f"{head}: {symbol}{total:.2f}" if total is not None else f"{head}: —")
    elif balance.get("configured"):
        head = {"ru": "Баланс", "zh": "余额", "en": "Balance"}[language]
        lines.append(f"{head}: —")
    return "\n".join(lines)
