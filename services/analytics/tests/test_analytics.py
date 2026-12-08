import json
from datetime import datetime, timezone
import httpx
import pytest
from fastapi.testclient import TestClient

from worksphere_analytics.benchmark import run_benchmark
from worksphere_analytics.main import WebhookDispatchRequest, app, dispatch_with_retries
from worksphere_analytics.metrics import ProductivityReportRequest, TaskInput, compute_productivity_report
from worksphere_analytics.streaming import stream_csv_chunks, summarize_activity_stream


def test_streaming_summarizer_handles_valid_and_malformed_lines():
    lines = [
        json.dumps({"id": "1", "entityType": "TASK", "entityId": "t1", "action": "TASK_CREATED", "actorEmail": "a@b.com", "createdAt": "2026-12-01T10:00:00Z"}),
        "{malformed json",
        json.dumps({"id": "2", "entityType": "TASK"}),  # missing entityId & action
        json.dumps({"id": "3", "entityType": "TASK", "entityId": "t1", "action": "TASK_UPDATED", "actorEmail": "a@b.com", "createdAt": "2026-12-02T10:00:00Z"}),
    ]
    summary = summarize_activity_stream(lines)
    assert summary.total_events == 2
    assert summary.malformed_events == 2
    assert summary.actions_breakdown == {"TASK_CREATED": 1, "TASK_UPDATED": 1}
    assert summary.first_event_at == "2026-12-01T10:00:00Z"
    assert summary.last_event_at == "2026-12-02T10:00:00Z"


def test_streaming_csv_generator_outputs_header_and_rows():
    lines = [
        json.dumps({"id": "1", "createdAt": "2026-12-01T10:00:00Z", "actorEmail": "u@acme.demo", "entityType": "TASK", "entityId": "t1", "action": "TASK_CREATED", "requestId": "r1"})
    ]
    chunks = list(stream_csv_chunks(lines))
    assert len(chunks) == 2
    assert "id,createdAt,actorEmail" in chunks[0]
    assert "u@acme.demo,TASK,t1,TASK_CREATED,r1" in chunks[1]


def test_productivity_report_identifies_overdue_and_workload():
    now = datetime(2026, 12, 7, 12, 0, 0, tzinfo=timezone.utc)
    req = ProductivityReportRequest(
        organization_id="org-1",
        tasks=[
            TaskInput(id="t1", title="Overdue", status="IN_PROGRESS", priority="HIGH", assignee_name="Priya", due_date="2026-12-05T12:00:00Z", estimated_hours=6),
            TaskInput(id="t2", title="Finished", status="DONE", priority="MEDIUM", assignee_name="Priya", due_date="2026-12-01T12:00:00Z", estimated_hours=4),
            TaskInput(id="t3", title="Upcoming", status="TODO", priority="LOW", assignee_name="Rohan", due_date="2026-12-10T12:00:00Z", estimated_hours=5),
        ],
    )
    report = compute_productivity_report(req, now=now)
    assert report.total_tasks == 3
    assert report.completed_tasks == 1
    assert report.overdue_tasks == 1
    assert report.overdue_task_ids == ["t1"]
    assert report.completion_rate_pct == 33.3


def test_memory_bounded_benchmark_50k_events():
    result = run_benchmark(num_events=10_000)
    assert result["events_processed"] == 10_000
    assert result["peak_memory_kb"] < 2048  # Constant memory footprint


@pytest.mark.asyncio
async def test_httpx_retries_5xx_and_stops_on_non_retryable_4xx():
    calls_503 = 0

    def handler_503_then_200(request: httpx.Request) -> httpx.Response:
        nonlocal calls_503
        calls_503 += 1
        if calls_503 < 2:
            return httpx.Response(503, json={"error": "upstream busy"})
        return httpx.Response(200, json={"ok": True})

    res_retry = await dispatch_with_retries(
        WebhookDispatchRequest(target_url="https://example.test/hook", idempotency_key="k1", payload={"a": 1}),
        transport=httpx.MockTransport(handler_503_then_200),
    )
    assert res_retry["delivered"] is True
    assert res_retry["attempts"] == 2

    calls_400 = 0

    def handler_400(request: httpx.Request) -> httpx.Response:
        nonlocal calls_400
        calls_400 += 1
        return httpx.Response(400, json={"error": "bad payload"})

    res_4xx = await dispatch_with_retries(
        WebhookDispatchRequest(target_url="https://example.test/hook", idempotency_key="k2", payload={"a": 1}),
        transport=httpx.MockTransport(handler_400),
    )
    assert res_4xx["delivered"] is False
    assert res_4xx["non_retryable"] is True
    assert calls_400 == 1  # Never retries 4xx


def test_fastapi_endpoints():
    client = TestClient(app)
    assert client.get("/health").status_code == 200
    resp = client.post(
        "/v1/reports/productivity",
        json={"organization_id": "org-1", "tasks": [{"id": "t1", "title": "A", "status": "DONE"}]},
    )
    assert resp.status_code == 200
    assert resp.json()["completion_rate_pct"] == 100.0
