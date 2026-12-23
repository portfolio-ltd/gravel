"""Token usage ledger: record every LLM call, estimate cost, summarize."""
from dataclasses import dataclass

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from db.base import new_uuid
from models.task import Task
from models.token_usage import TokenUsage

# USD per 1M tokens: model → (input, output). Prefix-matched in order, so
# list specific ids before their family prefix; unknown models cost 0.
# Edit freely — this is the single pricing edit point.
#
# Work done by an AI CLI on this computer is recorded as "runner/<model>" and
# priced the same way: what it would cost at API prices. A subscription
# sign-in is not billed per token, so for it the figure is a measure of usage,
# not a charge. When the CLI reports its own cost, that figure is used instead
# (it knows about cached tokens, which this table does not).
MODEL_PRICES: dict[str, tuple[float, float]] = {
    "claude-fable-5": (10.00, 50.00),
    "claude-opus-5-5": (4.00, 20.00),
    "claude-opus-5": (5.00, 25.00),
    "claude-opus-4-8": (5.00, 25.00),
    "claude-opus-4-7": (5.00, 25.00),
    "claude-opus-4-6": (5.00, 25.00),
    "claude-opus": (15.00, 75.00),
    "claude-sonnet-5": (2.00, 10.00),
    "claude-sonnet-4-6": (3.00, 15.00),
    "claude-sonnet": (3.00, 15.00),
    "claude-haiku-5-5": (0.10, 0.50),
    "claude-haiku": (1.00, 5.00),
    "claude": (4.00, 20.00),
    "gpt-5": (1.25, 10.00),
    "gpt-4o-mini": (0.15, 0.60),
    "gpt-4o": (2.50, 10.00),
    "gpt": (2.50, 10.00),
    # xAI list prices for prompts under 200k tokens (longer prompts cost double)
    "grok-4.3": (1.25, 2.50),
    "grok-4.20": (1.25, 2.50),
    "grok": (2.00, 6.00),
}


RUNNER_PREFIX = "runner/"


def estimate_cost(model: str, tokens_in: int, tokens_out: int) -> float:
    model = model.removeprefix(RUNNER_PREFIX)
    for prefix, (price_in, price_out) in MODEL_PRICES.items():
        if model.startswith(prefix):
            return (tokens_in * price_in + tokens_out * price_out) / 1_000_000
    return 0.0


async def record_usage(
    db: AsyncSession,
    *,
    model: str,
    tokens_in: int | None,
    tokens_out: int | None,
    user_id: str | None = None,
    organization_id: str | None = None,
    task_id: str | None = None,
    task_run_id: str | None = None,
    prd_id: str | None = None,
    cost_usd: float | None = None,
) -> TokenUsage | None:
    """`cost_usd` is the cost the caller already knows (an AI CLI's own figure); without it the cost is estimated."""
    tokens_in = tokens_in or 0
    tokens_out = tokens_out or 0
    known_cost = cost_usd if cost_usd is not None and cost_usd >= 0 else None
    if not tokens_in and not tokens_out and not known_cost:
        return None
    row = TokenUsage(
        id=new_uuid(),
        user_id=user_id,
        organization_id=organization_id,
        task_id=task_id,
        task_run_id=task_run_id,
        prd_id=prd_id,
        model=model,
        tokens_in=tokens_in,
        tokens_out=tokens_out,
        cost_usd=known_cost if known_cost is not None else estimate_cost(model, tokens_in, tokens_out),
    )
    db.add(row)
    await db.flush()
    return row


@dataclass
class TokenSummary:
    tokens_in: int
    tokens_out: int
    cost_usd: float
    calls: int


_SUMS = (
    func.coalesce(func.sum(TokenUsage.tokens_in), 0),
    func.coalesce(func.sum(TokenUsage.tokens_out), 0),
    func.coalesce(func.sum(TokenUsage.cost_usd), 0.0),
    func.count(),
)


def _to_summary(row) -> TokenSummary:
    return TokenSummary(tokens_in=row[0], tokens_out=row[1], cost_usd=round(row[2], 4), calls=row[3])


async def summary_for_task(db: AsyncSession, task_id: str) -> TokenSummary:
    row = (await db.execute(select(*_SUMS).where(TokenUsage.task_id == task_id))).one()
    return _to_summary(row)


async def summary_for_project(db: AsyncSession, project_id: str) -> TokenSummary:
    task_ids = select(Task.id).where(Task.project_id == project_id).scalar_subquery()
    row = (await db.execute(select(*_SUMS).where(TokenUsage.task_id.in_(task_ids)))).one()
    return _to_summary(row)


async def summary_for_org(db: AsyncSession, organization_id: str) -> TokenSummary:
    row = (await db.execute(select(*_SUMS).where(TokenUsage.organization_id == organization_id))).one()
    return _to_summary(row)


async def summary_for_prd(db: AsyncSession, prd_id: str) -> TokenSummary:
    row = (await db.execute(select(*_SUMS).where(TokenUsage.prd_id == prd_id))).one()
    return _to_summary(row)
