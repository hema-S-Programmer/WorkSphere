'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/components/Providers';
import { apiFetch } from '@/lib/api';
import { Bell, CheckCheck, ExternalLink, Loader2 } from 'lucide-react';

interface NotificationItem {
  id: string;
  title: string;
  message: string;
  entityType: string | null;
  entityId: string | null;
  readAt: string | null;
  createdAt: string;
}

type FilterType = 'ALL' | 'UNREAD' | 'READ';

export default function NotificationsPage() {
  const { session } = useAuth();
  const queryClient = useQueryClient();
  const orgId = session?.activeOrgId;
  const [filter, setFilter] = useState<FilterType>('ALL');
  const [message, setMessage] = useState('');

  const notificationsQuery = useQuery({
    queryKey: ['notifications', orgId],
    queryFn: () =>
      apiFetch<{ items: NotificationItem[] }>(
        `/orgs/${orgId}/notifications`
      ),
    enabled: Boolean(orgId),
    refetchInterval: 15000,
  });

  const markReadMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/orgs/${orgId}/notifications/${id}/read`, {
        method: 'POST',
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ['notifications', orgId],
      });
      setMessage('Notification marked as read.');
    },
    onError: () => setMessage('Unable to update notification. Please try again.'),
  });

  const markAllMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/orgs/${orgId}/notifications/read-all`, {
        method: 'POST',
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ['notifications', orgId],
      });
      setMessage('All notifications marked as read.');
    },
    onError: () => setMessage('Unable to update notifications. Please try again.'),
  });

  const items = notificationsQuery.data?.items ?? [];
  const unreadCount = items.filter((item) => !item.readAt).length;

  const filteredItems = items.filter((item) => {
    if (filter === 'UNREAD') return !item.readAt;
    if (filter === 'READ') return Boolean(item.readAt);
    return true;
  });

  function getNotificationHref(item: NotificationItem) {
    if (item.entityType === 'TASK' && item.entityId) {
      return `/tasks/${item.entityId}`;
    }
    return null;
  }

  async function openNotification(item: NotificationItem) {
    if (!item.readAt) {
      markReadMutation.mutate(item.id);
    }
  }

  return (
    <AppShell>
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">
              Notifications
            </h1>
            <p className="text-sm text-slate-500 mt-1">
              Stay updated on task assignments and project activity.
            </p>
          </div>

          <button
            onClick={() => markAllMutation.mutate()}
            disabled={unreadCount === 0 || markAllMutation.isPending}
            className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700 disabled:opacity-40"
          >
            {markAllMutation.isPending ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <CheckCheck className="w-4 h-4" />
            )}
            Mark all as read
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs text-slate-500">Total notifications</p>
            <p className="text-2xl font-bold mt-1">{items.length}</p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs text-slate-500">Unread notifications</p>
            <p className="text-2xl font-bold text-blue-600 mt-1">
              {unreadCount}
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs text-slate-500">Read notifications</p>
            <p className="text-2xl font-bold text-emerald-600 mt-1">
              {items.length - unreadCount}
            </p>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-semibold text-slate-900">
              Activity Inbox
            </h2>

            <div className="flex gap-2">
              {(['ALL', 'UNREAD', 'READ'] as FilterType[]).map((value) => (
                <button
                  key={value}
                  onClick={() => setFilter(value)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                    filter === value
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {value === 'ALL' ? 'All' : value === 'UNREAD' ? 'Unread' : 'Read'}
                </button>
              ))}
            </div>
          </div>

          {message && (
            <p role="status" className="px-4 py-2 text-xs text-blue-700 bg-blue-50">
              {message}
            </p>
          )}

          {notificationsQuery.isLoading ? (
            <div className="p-10 text-center text-sm text-slate-500">
              Loading notifications...
            </div>
          ) : notificationsQuery.isError ? (
            <div className="p-10 text-center text-sm text-red-600">
              Could not load notifications. Please refresh and try again.
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="p-12 text-center">
              <Bell className="w-9 h-9 mx-auto text-slate-300" />
              <p className="font-semibold text-slate-700 mt-3">
                No notifications found
              </p>
              <p className="text-xs text-slate-500 mt-1">
                New task notifications will appear here.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {filteredItems.map((item) => {
                const href = getNotificationHref(item);

                return (
                  <div
                    key={item.id}
                    className={`p-4 flex flex-wrap items-start justify-between gap-3 ${
                      item.readAt ? 'bg-white' : 'bg-blue-50/50'
                    }`}
                  >
                    <div className="flex gap-3 min-w-0 flex-1">
                      <div className={`p-2 rounded-full ${
                        item.readAt
                          ? 'bg-slate-100 text-slate-500'
                          : 'bg-blue-100 text-blue-700'
                      }`}>
                        <Bell className="w-4 h-4" />
                      </div>

                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-sm font-semibold text-slate-900">
                            {item.title}
                          </h3>
                          {!item.readAt && (
                            <span className="rounded-full bg-blue-100 text-blue-700 px-2 py-0.5 text-[10px] font-bold">
                              UNREAD
                            </span>
                          )}
                        </div>

                        <p className="text-sm text-slate-600 mt-1">
                          {item.message}
                        </p>

                        <p className="text-xs text-slate-400 mt-2">
                          {new Date(item.createdAt).toLocaleString()}
                        </p>

                        {href && (
                          <Link
                            href={href}
                            onClick={() => openNotification(item)}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:underline mt-2"
                          >
                            Open task
                            <ExternalLink className="w-3 h-3" />
                          </Link>
                        )}
                      </div>
                    </div>

                    {!item.readAt && (
                      <button
                        onClick={() => markReadMutation.mutate(item.id)}
                        disabled={markReadMutation.isPending}
                        className="text-xs font-semibold text-blue-600 hover:underline disabled:opacity-50"
                      >
                        Mark as read
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </AppShell>
  );
}
