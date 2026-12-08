"""Benchmark script demonstrating constant-memory streaming over large NDJSON task-activity exports."""

import json
import time
import tracemalloc
from typing import Iterator
from worksphere_analytics.streaming import summarize_activity_stream


def generate_synthetic_events(count: int) -> Iterator[str]:
    actions = ("TASK_CREATED", "TASK_UPDATED", "COMMENT_ADDED", "TASK_DELETED")
    for i in range(count):
        yield json.dumps(
            {
                "id": f"evt-{i}",
                "createdAt": "2026-12-07T12:00:00Z",
                "actorEmail": f"user{i % 10}@acme.demo",
                "entityType": "TASK",
                "entityId": f"task-{i % 500}",
                "action": actions[i % len(actions)],
                "requestId": f"req-{i}",
            }
        )


def run_benchmark(num_events: int = 50_000) -> dict:
    tracemalloc.start()
    start = time.perf_counter()
    summary = summarize_activity_stream(generate_synthetic_events(num_events))
    elapsed = time.perf_counter() - start
    _, peak_bytes = tracemalloc.get_traced_memory()
    tracemalloc.stop()

    return {
        "events_processed": summary.total_events,
        "elapsed_seconds": round(elapsed, 3),
        "peak_memory_kb": round(peak_bytes / 1024, 2),
        "actions_breakdown": summary.actions_breakdown,
    }


if __name__ == "__main__":
    print(json.dumps(run_benchmark(), indent=2))
