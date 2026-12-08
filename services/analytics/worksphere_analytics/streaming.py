from __future__ import annotations

import csv
import io
import json
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Dict, Iterable, Iterator, List, Optional


class ActivityRecordError(ValueError):
    """Raised when a streamed activity record fails schema validation."""


@dataclass
class StreamingSummary:
    total_events: int = 0
    malformed_events: int = 0
    actions_breakdown: Dict[str, int] = field(default_factory=dict)
    actors_breakdown: Dict[str, int] = field(default_factory=dict)
    entities_breakdown: Dict[str, int] = field(default_factory=dict)
    first_event_at: Optional[str] = None
    last_event_at: Optional[str] = None


def iter_ndjson_lines(lines: Iterable[str]) -> Iterator[dict]:
    """Yield parsed JSON dicts line-by-line without loading the entire stream into memory."""
    for idx, raw in enumerate(lines, start=1):
        stripped = raw.strip()
        if not stripped:
            continue
        try:
            obj = json.loads(stripped)
        except json.JSONDecodeError as exc:
            raise ActivityRecordError(f"Line {idx}: invalid JSON ({exc.msg})") from exc
        if not isinstance(obj, dict):
            raise ActivityRecordError(f"Line {idx}: expected JSON object")
        yield obj


def iter_validated_events(
    lines: Iterable[str],
    skip_malformed: bool = True,
    errors_out: Optional[List[str]] = None,
) -> Iterator[dict]:
    """Validate streamed activity events one by one in O(1) memory."""
    required_fields = ("entityType", "entityId", "action")
    for idx, raw in enumerate(lines, start=1):
        stripped = raw.strip()
        if not stripped:
            continue
        try:
            record = json.loads(stripped)
            if not isinstance(record, dict):
                raise ActivityRecordError(f"Line {idx}: expected object")
            for req in required_fields:
                if not record.get(req):
                    raise ActivityRecordError(f"Line {idx}: missing required field '{req}'")
            yield record
        except (json.JSONDecodeError, ActivityRecordError) as exc:
            if not skip_malformed:
                raise
            if errors_out is not None:
                errors_out.append(str(exc))


def summarize_activity_stream(lines: Iterable[str]) -> StreamingSummary:
    """Aggregate metrics over an arbitrary-size NDJSON activity stream in O(1) memory."""
    summary = StreamingSummary()
    errors: List[str] = []

    for record in iter_validated_events(lines, skip_malformed=True, errors_out=errors):
        summary.total_events += 1
        action = str(record["action"])
        entity = str(record["entityType"])
        actor = str(record.get("actorEmail") or "system")
        ts = record.get("createdAt")

        summary.actions_breakdown[action] = summary.actions_breakdown.get(action, 0) + 1
        summary.entities_breakdown[entity] = summary.entities_breakdown.get(entity, 0) + 1
        summary.actors_breakdown[actor] = summary.actors_breakdown.get(actor, 0) + 1

        if isinstance(ts, str):
            if summary.first_event_at is None or ts < summary.first_event_at:
                summary.first_event_at = ts
            if summary.last_event_at is None or ts > summary.last_event_at:
                summary.last_event_at = ts

    summary.malformed_events = len(errors)
    return summary


def stream_csv_chunks(lines: Iterable[str]) -> Iterator[str]:
    """Transform an NDJSON activity stream into CSV chunks using constant memory."""
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["id", "createdAt", "actorEmail", "entityType", "entityId", "action", "requestId"])
    yield buf.getvalue()
    buf.seek(0)
    buf.truncate(0)

    for record in iter_validated_events(lines, skip_malformed=True):
        writer.writerow(
            [
                record.get("id", ""),
                record.get("createdAt", ""),
                record.get("actorEmail", "system"),
                record["entityType"],
                record["entityId"],
                record["action"],
                record.get("requestId", ""),
            ]
        )
        yield buf.getvalue()
        buf.seek(0)
        buf.truncate(0)


def parse_iso_utc(raw: Optional[str]) -> Optional[datetime]:
    if not raw:
        return None
    normalized = raw.replace("Z", "+00:00")
    dt = datetime.fromisoformat(normalized)
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)
