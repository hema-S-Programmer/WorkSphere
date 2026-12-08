'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Activity,
  AlertTriangle,
  Bell,
  Download,
  FolderKanban,
  LayoutDashboard,
  LogOut,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { API_BASE, apiFetch } from '@/lib/api';
import { useAuth } from './Providers';

interface NotificationItem {
  id: string;
  title: string;
  message: string;
  readAt: string | null;
  createdAt: string;
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const { session, setSession, switchOrg, ready } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [notifOpen, setNotifOpen] = useState(false);

  const activeMembership = session?.memberships.find(
    (m) => m.organizationId === session.activeOrgId
  );

  useEffect(() => {
    if (ready && !session) {
      router.replace('/login');
    }
  }, [ready, session, router]);

  useEffect(() => {
    if (!session?.activeOrgId || !session?.accessToken) return;

    apiFetch<{ items: NotificationItem[] }>(`/orgs/${session.activeOrgId}/notifications`)
      .then((res) => setNotifications(res.items))
      .catch(() => undefined);

    const es = new EventSource(
      `${API_BASE}/orgs/${session.activeOrgId}/stream?token=${encodeURIComponent(session.accessToken)}`
    );

    es.addEventListener('notification.created', (event) => {
      try {
        const item = JSON.parse((event as MessageEvent).data) as NotificationItem;
        setNotifications((prev) => [item, ...prev]);
      } catch {
        // ignore parse errors
      }
    });

    return () => es.close();
  }, [session?.activeOrgId, session?.accessToken]);

  if (!ready || !session) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-500">
        Loading WorkSphere workspace...
      </div>
    );
  }

  const unreadCount = notifications.filter((n) => !n.readAt).length;

  const navItems = [
    { href: '/dashboard', label: 'Analytics & Overview', icon: LayoutDashboard },
    { href: '/projects', label: 'Projects & Kanban', icon: FolderKanban },
    { href: '/team', label: 'Team & Roles', icon: Users },
    { href: '/notifications', label: 'Notifications', icon: Bell },
    { href: '/audit', label: 'Audit Explorer', icon: Activity },
    { href: '/exports', label: 'Streaming Exports', icon: Download },
    { href: '/drills', label: 'Incident Drills', icon: AlertTriangle },
  ];

  async function handleLogout() {
    if (session?.refreshToken) {
      await apiFetch('/auth/logout', {
        method: 'POST',
        body: JSON.stringify({ refreshToken: session.refreshToken }),
        skipAuth: true,
      }).catch(() => undefined);
    }
    setSession(null);
    router.replace('/login');
  }

  async function markAllRead() {
    if (!session) return;
    await apiFetch(`/orgs/${session.activeOrgId}/notifications/read-all`, { method: 'POST' });
    setNotifications((prev) => prev.map((n) => ({ ...n, readAt: n.readAt ?? new Date().toISOString() })));
  }

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      {/* Sidebar */}
      <aside className="w-64 bg-slate-900 text-slate-100 flex flex-col shrink-0">
        <div className="p-5 border-b border-slate-800">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-6 h-6 text-blue-400" />
            <span className="text-lg font-bold tracking-tight">WorkSphere</span>
          </div>
          <p className="text-xs text-slate-400 mt-1">Multi-Tenant Delivery OS</p>
        </div>

        {/* Tenant Switcher */}
        <div className="p-4 border-b border-slate-800">
          <label className="block text-[11px] uppercase tracking-wider text-slate-400 mb-1">
            Organization Tenant
          </label>
          <select
            aria-label="Active Organization"
            value={session.activeOrgId}
            onChange={(e) => switchOrg(e.target.value)}
            className="w-full rounded-md bg-slate-800 border border-slate-700 px-2.5 py-1.5 text-sm text-white"
          >
            {session.memberships.map((m) => (
              <option key={m.organizationId} value={m.organizationId}>
                {m.organizationName}
              </option>
            ))}
          </select>
          {activeMembership && (
            <span className="inline-block mt-2 text-[11px] font-medium px-2 py-0.5 rounded bg-blue-950 text-blue-300 border border-blue-800">
              Role: {activeMembership.role}
            </span>
          )}
        </div>

        {/* Navigation */}
        <nav className="flex-1 p-3 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-2.5 px-3 py-2 rounded-md text-sm font-medium transition ${
                  active
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4" />
                {item.label}
              </Link>
            );
          })}
        </nav>

        {/* User Footer */}
        <div className="p-4 border-t border-slate-800 flex items-center justify-between">
          <div className="min-w-0">
            <p className="text-sm font-medium truncate">{session.user.fullName}</p>
            <p className="text-xs text-slate-400 truncate">{session.user.email}</p>
          </div>
          <button
            onClick={handleLogout}
            title="Sign out"
            className="p-2 text-slate-400 hover:text-white rounded-md hover:bg-slate-800"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-14 bg-white border-b border-slate-200 px-6 flex items-center justify-between">
          <div className="text-sm text-slate-500">
            Tenant: <span className="font-semibold text-slate-800">{activeMembership?.organizationName}</span>
          </div>
          <div className="relative flex items-center gap-4">
            <button
              onClick={() => setNotifOpen((v) => !v)}
              aria-label="Notifications"
              className="relative p-2 rounded-full hover:bg-slate-100 text-slate-600"
            >
              <Bell className="w-5 h-5" />
              {unreadCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 bg-red-600 text-white text-[10px] font-bold w-4 h-4 rounded-full flex items-center justify-center">
                  {unreadCount}
                </span>
              )}
            </button>

            {notifOpen && (
              <div className="absolute right-0 top-11 w-80 bg-white border border-slate-200 rounded-lg shadow-xl z-50 overflow-hidden">
                <div className="px-4 py-2.5 border-b border-slate-100 flex items-center justify-between">
                  <span className="font-semibold text-sm">Real-Time Notifications</span>
                  <button onClick={markAllRead} className="text-xs text-blue-600 hover:underline">
                    Mark all read
                  </button>
                </div>
                <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
                  {notifications.length === 0 ? (
                    <p className="p-4 text-xs text-slate-500 text-center">No notifications yet</p>
                  ) : (
                    notifications.slice(0, 12).map((n) => (
                      <div key={n.id} className={`p-3 text-xs ${n.readAt ? 'bg-white' : 'bg-blue-50/50'}`}>
                        <p className="font-semibold text-slate-800">{n.title}</p>
                        <p className="text-slate-600 mt-0.5">{n.message}</p>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        </header>

        <main className="flex-1 p-6 overflow-y-auto">{children}</main>
      </div>
    </div>
  );
}

