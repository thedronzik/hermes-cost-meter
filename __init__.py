"""Hermes Cost Meter — agent half.

The desktop half does the live UI. This half adds the one thing only the
gateway process can do: the ``/cost`` slash command, backed by the exact
session totals in ``state.db`` and the account balance from DeepSeek.
"""
from __future__ import annotations

import sys
from pathlib import Path

_ROOT = Path(__file__).resolve().parent
if str(_ROOT) not in sys.path:
    sys.path.insert(0, str(_ROOT))

import hcm_core  # noqa: E402  (after the sys.path fix-up above)


def _handle_cost(raw_args: str = "") -> str:
    try:
        return hcm_core.cost_report(raw_args or "")
    except Exception as exc:  # never break the session over a cost report
        return f"DeepSeek: {type(exc).__name__}: {exc}"


def register(ctx) -> None:
    ctx.register_command(
        "cost",
        handler=_handle_cost,
        description="DeepSeek spend: session cost, peak tier and account balance.",
        args_hint="[session-id]",
    )
