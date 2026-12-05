"""Hermes Cost Meter — dashboard half, mounted at /api/plugins/hermes-cost-meter/.

Two read-only endpoints for the desktop chip:

* ``GET /summary?session_id=...`` — the exact lifetime cost of a session plus
  the account balance, in one round trip.
* ``GET /daily?days=7`` — spend per local day across every session.
* ``GET /balance`` — just the balance (handy for curl / debugging).

Nothing here writes, and the API key never leaves the gateway process.
"""
from __future__ import annotations

import sys
from pathlib import Path
from typing import Any

from fastapi import APIRouter

_ROOT = Path(__file__).resolve().parents[1]
if str(_ROOT) not in sys.path:
    sys.path.insert(0, str(_ROOT))

import hcm_core  # noqa: E402  (after the sys.path fix-up above)

router = APIRouter()


@router.get("/balance")
def get_balance(force: bool = False) -> dict[str, Any]:
    return hcm_core.fetch_balance(force=force)


@router.get("/daily")
def get_daily(days: int = 7) -> dict[str, Any]:
    return hcm_core.daily_spend(days=days)


@router.get("/summary")
def get_summary(session_id: str = "") -> dict[str, Any]:
    session = hcm_core.session_cost(session_id) if session_id else {"ok": False, "error": "no_session_id"}
    balance = hcm_core.fetch_balance()
    tier = hcm_core.peak_state()
    return {
        "session": session,
        "balance": balance,
        "tier": {
            "tier": tier["tier"],
            "switch_at": tier["switch_at"].isoformat() if tier["switch_at"] else None,
        },
    }
