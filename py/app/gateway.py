import asyncio
import json
import os
import re
import time
from typing import Any, AsyncIterator

import httpx
from fastapi import HTTPException


def estimate_tokens(text: str) -> int:
    return max(1, int(len(text.split()) * 1.35))


def calculate_cost_cents(total_tokens: int, provider: str) -> float:
    rate_per_1k = 0.020 if provider == "openai" else 0.015
    return round((total_tokens / 1000.0) * rate_per_1k, 4)


def _deterministic_plan(prompt: str, context: str, available_tools: list[str]) -> dict[str, Any]:
    lower = prompt.lower()

    # Check if user explicitly asks for an order or ticket write action
    order_match = re.search(r"(ORD-\d+)", prompt, re.IGNORECASE)
    amount_match = re.search(r"\$?(\d{2,5})", prompt)

    if ("ticket" in lower or "refund" in lower or "credit" in lower) and "create_support_ticket" in available_tools:
        order_id = order_match.group(1).upper() if order_match else "ORD-1001"
        amount_cents = int(amount_match.group(1)) * 100 if amount_match else 5000
        return {
            "action": "tool_call",
            "tool_name": "create_support_ticket",
            "tool_arguments": {
                "orderId": order_id,
                "reason": prompt[:120],
                "amountCents": min(max(amount_cents, 100), 500000),
            },
            "answer": f"Prepared support ticket escalation for {order_id}.",
        }

    if ("order" in lower or "status" in lower or "warranty" in lower) and order_match and "lookup_order_status" in available_tools:
        order_id = order_match.group(1).upper()
        return {
            "action": "tool_call",
            "tool_name": "lookup_order_status",
            "tool_arguments": {"orderId": order_id},
            "answer": f"Checking order {order_id} warranty and delivery status.",
        }

    # Grounded summary using retrieved context
    snippet = ""
    if context and "No verified tenant knowledge matches found" not in context:
        lines = [ln.strip() for ln in context.splitlines() if ln.strip() and not ln.startswith("<<<") and not ln.startswith("[Source")]
        if lines:
            snippet = lines[0][:280]

    if snippet:
        answer = f"Based on your organization's verified knowledge base: {snippet}"
    else:
        answer = "Processed your request within your organization's policy boundaries. No external write actions were required."

    return {
        "action": "final_answer",
        "tool_name": None,
        "tool_arguments": None,
        "answer": answer,
    }


async def call_openai_compatible(
    api_key: str,
    base_url: str,
    model: str,
    system_prompt: str,
    user_prompt: str,
    temperature: float,
    timeout_seconds: float,
) -> dict[str, Any]:
    url = f"{base_url.rstrip('/')}/chat/completions"
    headers = {"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"}
    body = {
        "model": model,
        "temperature": temperature,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ],
    }
    async with httpx.AsyncClient(timeout=timeout_seconds) as client:
        resp = await client.post(url, headers=headers, json=body)
        resp.raise_for_status()
        data = resp.json()

    choice = data["choices"][0]["message"]["content"]
    usage = data.get("usage") or {}
    prompt_tokens = int(usage.get("prompt_tokens") or estimate_tokens(system_prompt + user_prompt))
    completion_tokens = int(usage.get("completion_tokens") or estimate_tokens(choice))
    return {
        "action": "final_answer",
        "tool_name": None,
        "tool_arguments": None,
        "answer": choice,
        "prompt_tokens": prompt_tokens,
        "completion_tokens": completion_tokens,
    }


async def generate_with_policy(
    provider: str,
    model: str,
    system_prompt: str,
    user_prompt: str,
    context: str,
    available_tools: list[str],
    temperature: float = 0.2,
    timeout_seconds: float = 4.0,
    max_retries: int = 1,
    fallback_provider: str = "mock-fallback",
    simulate_outage: bool = False,
    api_key: str | None = None,
) -> dict[str, Any]:
    start = time.perf_counter()
    attempts = 0
    last_error: str | None = None
    fallback_triggered = False
    active_provider = provider

    for attempt in range(max_retries + 1):
        attempts += 1
        try:
            if simulate_outage and active_provider != fallback_provider:
                raise RuntimeError(f"Simulated outage on provider {active_provider}")

            if active_provider == "openai":
                resolved_key = api_key or os.getenv("OPENAI_API_KEY", "")
                if not resolved_key:
                    raise RuntimeError("OpenAI API key not configured; falling back.")
                base_url = os.getenv("OPENAI_BASE_URL", "https://api.openai.com/v1")
                res = await call_openai_compatible(
                    resolved_key, base_url, model, system_prompt, f"{user_prompt}\n\nContext:\n{context}", temperature, timeout_seconds
                )
            else:
                await asyncio.sleep(0.01)
                plan = _deterministic_plan(user_prompt, context, available_tools)
                res = {
                    **plan,
                    "prompt_tokens": estimate_tokens(system_prompt + "\n" + context + "\n" + user_prompt),
                    "completion_tokens": estimate_tokens(plan["answer"]),
                }

            total_tokens = res["prompt_tokens"] + res["completion_tokens"]
            latency_ms = int((time.perf_counter() - start) * 1000)
            return {
                **res,
                "total_tokens": total_tokens,
                "cost_cents": calculate_cost_cents(total_tokens, active_provider),
                "latency_ms": latency_ms,
                "provider_used": active_provider,
                "attempts": attempts,
                "fallback_triggered": fallback_triggered,
            }
        except Exception as exc:  # noqa: BLE001
            last_error = str(exc)
            if attempt < max_retries:
                await asyncio.sleep(0.05 * (attempt + 1))

    # Fallback provider execution
    if fallback_provider and fallback_provider != provider:
        fallback_triggered = True
        active_provider = fallback_provider
        attempts += 1
        plan = _deterministic_plan(user_prompt, context, available_tools)
        p_tok = estimate_tokens(system_prompt + "\n" + context + "\n" + user_prompt)
        c_tok = estimate_tokens(plan["answer"])
        tot = p_tok + c_tok
        latency_ms = int((time.perf_counter() - start) * 1000)
        return {
            **plan,
            "prompt_tokens": p_tok,
            "completion_tokens": c_tok,
            "total_tokens": tot,
            "cost_cents": calculate_cost_cents(tot, active_provider),
            "latency_ms": latency_ms,
            "provider_used": active_provider,
            "attempts": attempts,
            "fallback_triggered": True,
            "primary_error": last_error,
        }

    raise HTTPException(status_code=503, detail=f"Model gateway unavailable: {last_error}")


async def stream_generation_events(
    provider: str,
    model: str,
    system_prompt: str,
    user_prompt: str,
    context: str,
    available_tools: list[str],
    simulate_outage: bool = False,
) -> AsyncIterator[str]:
    result = await generate_with_policy(
        provider=provider,
        model=model,
        system_prompt=system_prompt,
        user_prompt=user_prompt,
        context=context,
        available_tools=available_tools,
        simulate_outage=simulate_outage,
    )
    words = result["answer"].split(" ")
    for i, word in enumerate(words):
        chunk = word + (" " if i < len(words) - 1 else "")
        yield f"data: {json.dumps({'type': 'delta', 'content': chunk})}\n\n"
        await asyncio.sleep(0.01)
    yield f"data: {json.dumps({'type': 'done', 'usage': {'total_tokens': result['total_tokens'], 'cost_cents': result['cost_cents'], 'provider_used': result['provider_used'], 'fallback_triggered': result['fallback_triggered']}})}\n\n"
