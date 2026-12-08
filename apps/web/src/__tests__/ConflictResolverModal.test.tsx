import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { ConflictResolverModal, ConflictPayload } from '@/components/ConflictResolverModal';

describe('ConflictResolverModal', () => {
  const sampleConflict: ConflictPayload = {
    taskId: 'task-1',
    expectedVersion: 1,
    actualVersion: 2,
    conflictingFields: ['status', 'priority'],
    currentTask: {
      title: 'Server Title',
      description: 'Server Desc',
      status: 'IN_PROGRESS',
      priority: 'CRITICAL',
      assigneeId: null,
      version: 2,
    },
    proposedChanges: {
      title: 'Server Title',
      status: 'DONE',
      priority: 'LOW',
    },
  };

  it('renders side-by-side draft vs server values and merges selected choices', async () => {
    const onResolve = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();

    render(
      <ConflictResolverModal conflict={sampleConflict} onClose={onClose} onResolve={onResolve} />
    );

    expect(screen.getByText(/409 Conflict — Concurrent Edit Detected/i)).toBeInTheDocument();
    expect(screen.getByText('IN_PROGRESS')).toBeInTheDocument();
    expect(screen.getByText('DONE')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Save Merged Version/i }));

    await waitFor(() => {
      expect(onResolve).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Server Title',
          status: 'DONE',
          priority: 'LOW',
        }),
        2
      );
    });
  });

  it('allows accepting server state cleanly', async () => {
    const onResolve = vi.fn().mockResolvedValue(undefined);
    render(
      <ConflictResolverModal conflict={sampleConflict} onClose={vi.fn()} onResolve={onResolve} />
    );

    fireEvent.click(screen.getByRole('button', { name: /Accept Server/i }));

    await waitFor(() => {
      expect(onResolve).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 'IN_PROGRESS',
          priority: 'CRITICAL',
        }),
        2
      );
    });
  });
});
