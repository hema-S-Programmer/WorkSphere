from __future__ import annotations

import asyncio
import hmac
import hashlib
import os
from typing import Any, Dict, List, Optional

import httpx
from fastapi import FastAPI, Header, HTTPException, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from .metrics import (
    ProductivityReportRequest,
    ProductivityReportResponse,
    compute_productivity_report,
)
from .streaming import stream_csv_chunks, summarize_activity_stream

app = FastAPI(
    title="WorkSphere Analytics & Integration Service",
    version="1.0.0",
    description="Bounded Python FastAPI service for streaming task-activity reports, CSV exports, and resilient HTTPX webhook integrations.",
)

INTERNAL_TOKEN = os.getenv("ANALYTICS_INTERNAL_TOKEN", "dev_internal_token")
WEBHOOK_SECRET = os.getenv("WEBHOOK_SIGNING_SECRET", "dev_webhook_hmac_secret")
_email_sink_log: List[Dict[str, Any]] = []


class WebhookDispatchRequest(BaseModel):
    target_url: str
    idempotency_key: str
    payload: Dict[str, Any]
    max_retries: int = 3


async def dispatch_with_retries(
    req: WebhookDispatchRequest,
    transport: Optional[httpx.AsyncBaseTransport] = None,
) -> Dict[str, Any]:
    """Dispatch outbound webhook using HTTPX with exponential backoff; never retries non-retryable 4xx errors."""
    body_bytes = httpx._content.json_dumps(req.payload).encode("utf-8") if hasattr(httpx, "_content") else None
    import json

    raw = json.dumps(req.payload)
    signature = hmac.new(WEBHOOK_SECRET.encode("utf-8"), raw.encode("utf-8"), hashlib.sha256).hexdigest()
    headers = {
        "Content-Type": "application/json",
        "X-Idempotency-Key": req.idempotency_key,
        "X-WorkSphere-Signature": signature,
    }

    async with httpx.AsyncClient(timeout=3.0, transport=transport) as client:
        last_error = ""
        for attempt in range(1, req.max_retries + 1):
            try:
                resp = await client.post(req.target_url, content=raw, headers=headers)
                if 200 <= resp.status_code < 300:
                    return {"delivered": True, "attempts": attempt, "status_code": resp.status_code}
                if 400 <= resp.status_code < 500:
                    # Non-retryable client error
                    return {
                        "delivered": False,
                        "attempts": attempt,
                        "status_code": resp.status_code,
                        "non_retryable": True,
                    }
                last_error = f"HTTP {resp.status_code}"
            except httpx.HTTPError as exc:
                last_error = str(exc)

            if attempt < req.max_retries:
                await asyncio.sleep(0.05 * (2 ** (attempt - 1)))

        return {"delivered": False, "attempts": req.max_retries, "error": last_error}


@app.get("/health")
def health() -> Dict[str, str]:
    return {"status": "ok", "service": "worksphere-analytics"}


@app.get("/ready")
def ready() -> Dict[str, str]:
    return {"status": "ready", "service": "worksphere-analytics"}


@app.post("/v1/reports/productivity", response_model=ProductivityReportResponse)
def productivity_report(
    payload: ProductivityReportRequest,
    x_internal_token: Optional[str] = Header(default=None),
) -> ProductivityReportResponse:
    if x_internal_token and x_internal_token != INTERNAL_TOKEN:
        raise HTTPException(status_code=401, detail="Invalid internal service token")
    return compute_productivity_report(payload)


@app.post("/v1/exports/summarize-ndjson")
async def summarize_ndjson(request: Request) -> Dict[str, Any]:
    raw_bytes = await request.body()
    lines = raw_bytes.decode("utf-8").splitlines()
    summary = summarize_activity_stream(lines)
    return {
        "total_events": summary.total_events,
        "malformed_events": summary.malformed_events,
        "actions_breakdown": summary.actions_breakdown,
        "entities_breakdown": summary.entities_breakdown,
        "actors_breakdown": summary.actors_breakdown,
        "first_event_at": summary.first_event_at,
        "last_event_at": summary.last_event_at,
    }


@app.post("/v1/exports/stream-csv")
async def stream_csv(request: Request) -> StreamingResponse:
    raw_bytes = await request.body()
    lines = raw_bytes.decode("utf-8").splitlines()
    return StreamingResponse(
        stream_csv_chunks(lines),
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="activity-export.csv"'},
    )


@app.post("/v1/integrations/webhook-dispatch")
async def webhook_dispatch(req: WebhookDispatchRequest) -> Dict[str, Any]:
    return await dispatch_with_retries(req)


@app.post("/v1/integrations/mock-email-sink")
def mock_email_sink(
    payload: Dict[str, Any],
    x_idempotency_key: Optional[str] = Header(default=None),
) -> Dict[str, Any]:
    if not payload.get("toUserId") or not payload.get("subject"):
        raise HTTPException(status_code=400, detail="Missing toUserId or subject")
    if x_idempotency_key and any(e.get("key") == x_idempotency_key for e in _email_sink_log):
        return {"status": "DEDUPLICATED", "key": x_idempotency_key}
    entry = {"key": x_idempotency_key, "payload": payload}
    _email_sink_log.append(entry)
    return {"status": "SENT_SANDBOX", "count": len(_email_sink_log)}


@app.get("/v1/integrations/mock-email-sink")
def list_mock_emails() -> Dict[str, Any]:
    return {"items": _email_sink_log[-50:]}
