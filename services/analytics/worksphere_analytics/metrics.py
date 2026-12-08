from __future__ import annotations

from datetime import datetime, timezone
from typing import Dict, List, Optional
from pydantic import BaseModel, Field
from .streaming import parse_iso_utc


class TaskInput(BaseModel):
    id: str
    title: str
    status: str
    priority: str = "MEDIUM"
    assignee_name: str = "Unassigned"
    due_date: Optional[str] = None
    estimated_hours: float = 4.0
    updated_at: Optional[str] = None


class ProductivityReportRequest(BaseModel):
    organization_id: str
    tasks: List[TaskInput] = Field(default_factory=list)


class WorkloadEntry(BaseModel):
    assignee: str
    total_tasks: int
    completed_tasks: int
    overdue_tasks: int
    estimated_hours: float


class ProductivityReportResponse(BaseModel):
    organization_id: str
    generated_at: str
    total_tasks: int
    completed_tasks: int
    overdue_tasks: int
    completion_rate_pct: float
    status_breakdown: Dict[str, int]
    priority_breakdown: Dict[str, int]
    overdue_task_ids: List[str]
    workload: List[WorkloadEntry]


def compute_productivity_report(
    req: ProductivityReportRequest, now: Optional[datetime] = None
) -> ProductivityReportResponse:
    ref_now = now or datetime.now(timezone.utc)
    status_counts: Dict[str, int] = {"TODO": 0, "IN_PROGRESS": 0, "IN_REVIEW": 0, "DONE": 0}
    priority_counts: Dict[str, int] = {"LOW": 0, "MEDIUM": 0, "HIGH": 0, "CRITICAL": 0}
    overdue_ids: List[str] = []
    workload_map: Dict[str, WorkloadEntry] = {}

    for task in req.tasks:
        status_counts[task.status] = status_counts.get(task.status, 0) + 1
        priority_counts[task.priority] = priority_counts.get(task.priority, 0) + 1

        due_dt = parse_iso_utc(task.due_date)
        is_overdue = bool(due_dt is not None and due_dt < ref_now and task.status != "DONE")
        if is_overdue:
            overdue_ids.append(task.id)

        entry = workload_map.get(task.assignee_name)
        if entry is None:
            entry = WorkloadEntry(
                assignee=task.assignee_name,
                total_tasks=0,
                completed_tasks=0,
                overdue_tasks=0,
                estimated_hours=0.0,
            )
            workload_map[task.assignee_name] = entry

        entry.total_tasks += 1
        if task.status == "DONE":
            entry.completed_tasks += 1
        if is_overdue:
            entry.overdue_tasks += 1
        entry.estimated_hours = round(entry.estimated_hours + task.estimated_hours, 2)

    total = len(req.tasks)
    completed = status_counts.get("DONE", 0)
    completion_pct = round((completed / total) * 100, 1) if total > 0 else 0.0

    return ProductivityReportResponse(
        organization_id=req.organization_id,
        generated_at=ref_now.isoformat(),
        total_tasks=total,
        completed_tasks=completed,
        overdue_tasks=len(overdue_ids),
        completion_rate_pct=completion_pct,
        status_breakdown=status_counts,
        priority_breakdown=priority_counts,
        overdue_task_ids=overdue_ids,
        workload=sorted(workload_map.values(), key=lambda w: w.total_tasks, reverse=True),
    )
