'use client';

import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/components/Providers';
import { apiFetch, ApiClientError } from '@/lib/api';

export default function TeamPage() {
  const { session } = useAuth();
  const orgId = session?.activeOrgId;
  const role = session?.memberships.find((m) => m.organizationId === orgId)?.role;

  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('MEMBER');
  const [teamName, setTeamName] = useState('');
  const [selectedTeamMembers, setSelectedTeamMembers] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);

  const membersQuery = useQuery({
    queryKey: ['members', orgId],
    queryFn: () => apiFetch<{ items: any[] }>(`/orgs/${orgId}/members`),
    enabled: Boolean(orgId),
  });

  const teamsQuery = useQuery({
    queryKey: ['teams', orgId],
    queryFn: () => apiFetch<{ items: any[] }>(`/orgs/${orgId}/teams`),
    enabled: Boolean(orgId),
  });

  async function sendInvite(e: React.FormEvent) {
    e.preventDefault();
    if (!orgId) return;
    setMessage(null);
    try {
      const res = await apiFetch<{ invitation: { token: string } }>(`/orgs/${orgId}/invitations`, {
        method: 'POST',
        body: JSON.stringify({ email: inviteEmail, role: inviteRole }),
      });
      setMessage(`Invitation created (token: ${res.invitation.token.slice(0, 12)}...)`);
      setInviteEmail('');
    } catch (err) {
      setMessage(err instanceof ApiClientError ? err.message : 'Failed to invite');
    }
  }

  async function updateRole(userId: string, newRole: string) {
    if (!orgId) return;
    try {
      await apiFetch(`/orgs/${orgId}/members/${userId}/role`, {
        method: 'PATCH',
        body: JSON.stringify({ role: newRole }),
      });
      await membersQuery.refetch();
    } catch (err) {
      setMessage(err instanceof ApiClientError ? err.message : 'Role update failed');
    }
  }

  async function createTeam(e: React.FormEvent) {
    e.preventDefault();
    if (!orgId || !teamName.trim()) return;

    setMessage(null);
    try {
      const res = await apiFetch<{ team: { name: string } }>(`/orgs/${orgId}/teams`, {
        method: 'POST',
        body: JSON.stringify({ name: teamName.trim() }),
      });

      setTeamName('');
      await teamsQuery.refetch();
      setMessage(`Team "${res.team.name}" created successfully.`);
    } catch (err) {
      setMessage(err instanceof ApiClientError ? err.message : 'Failed to create team.');
    }
  }

  async function addTeamMember(teamId: string) {
    if (!orgId) return;

    const userId = selectedTeamMembers[teamId];

    if (!userId) {
      setMessage("Please select an organization member.");
      return;
    }

    setMessage(null);

    try {
      await apiFetch(`/orgs/${orgId}/teams/${teamId}/members`, {
        method: "POST",
        body: JSON.stringify({ userId }),
      });

      await teamsQuery.refetch();
      setSelectedTeamMembers((current) => ({
        ...current,
        [teamId]: "",
      }));
      setMessage("Team member added successfully.");
    } catch (err) {
      setMessage(
        err instanceof ApiClientError
          ? err.message
          : "Failed to add team member."
      );
    }
  }
  return (
    <AppShell>
      <div className="max-w-5xl mx-auto space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Team, Invitations & RBAC</h1>
          <p className="text-sm text-slate-500">
            Manage organization members, teams, and server-enforced roles.
          </p>
        </div>

        {message && (
          <div className="rounded-lg bg-blue-50 border border-blue-200 px-4 py-2.5 text-sm text-blue-800">
            {message}
          </div>
        )}

        {(role === 'ORG_OWNER' || role === 'PROJECT_MANAGER') && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <form onSubmit={sendInvite} className="bg-white p-5 rounded-xl border border-slate-200 space-y-3">
              <h2 className="font-semibold text-sm">Invite Organization Member</h2>
              <input
                type="email"
                required
                placeholder="colleague@company.com"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                className="w-full rounded border border-slate-300 px-3 py-2 text-sm"
              />
              <div className="flex gap-2">
                <select
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value)}
                  className="rounded border border-slate-300 px-3 py-2 text-sm flex-1"
                >
                  <option value="MEMBER">MEMBER</option>
                  <option value="PROJECT_MANAGER">PROJECT_MANAGER</option>
                  <option value="ORG_OWNER">ORG_OWNER</option>
                </select>
                <button type="submit" className="px-4 py-2 rounded bg-blue-600 text-white text-sm font-semibold">
                  Send Invite
                </button>
              </div>
            </form>

            <form onSubmit={createTeam} className="bg-white p-5 rounded-xl border border-slate-200 space-y-3">
              <h2 className="font-semibold text-sm">Create Delivery Team</h2>
              <input
                type="text"
                required
                placeholder="e.g. Platform SRE"
                value={teamName}
                onChange={(e) => setTeamName(e.target.value)}
                className="w-full rounded border border-slate-300 px-3 py-2 text-sm"
              />
              <button type="submit" className="px-4 py-2 rounded bg-slate-900 text-white text-sm font-semibold">
                Create Team
              </button>
            </form>
          </div>
        )}

        <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
          <h2 className="font-semibold text-sm">Delivery Teams</h2>
          {teamsQuery.isLoading ? (
            <p className="text-sm text-slate-500">Loading teams...</p>
          ) : teamsQuery.isError ? (
            <p className="text-sm text-red-600">Could not load teams.</p>
          ) : (teamsQuery.data?.items || []).length === 0 ? (
            <p className="text-sm text-slate-500">No teams created yet.</p>
          ) : (
            <div className="space-y-2">
              {(teamsQuery.data?.items || []).map((team: any) => (
                <div key={team.id} className="rounded-lg border border-slate-200 p-4 space-y-3">
                  <div>
                    <p className="font-semibold text-sm text-slate-800">{team.name}</p>
                    <p className="text-xs text-slate-500 mt-1">
                      {team.members?.length || 0} team member(s)
                    </p>
                  </div>

                  {team.members?.length > 0 ? (
                    <div className="space-y-1">
                      {team.members.map((teamMember: any) => (
                        <div key={teamMember.id} className="text-xs text-slate-600">
                          {teamMember.user?.fullName || "Organization member"}
                          {teamMember.user?.email ? ` (${teamMember.user.email})` : ""}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-400">No members assigned yet.</p>
                  )}

                  {(role === "ORG_OWNER" || role === "PROJECT_MANAGER") && (
                    <div className="flex flex-col sm:flex-row gap-2 pt-2">
                      <select
                        value={selectedTeamMembers[team.id] || ""}
                        onChange={(e) =>
                          setSelectedTeamMembers((current) => ({
                            ...current,
                            [team.id]: e.target.value,
                          }))
                        }
                        className="flex-1 rounded border border-slate-300 px-3 py-2 text-xs"
                      >
                        <option value="">Select organization member</option>
                        {(membersQuery.data?.items || [])
                          .filter((member: any) =>
                            !team.members?.some((existing: any) => existing.userId === member.userId)
                          )
                          .map((member: any) => (
                            <option key={member.userId} value={member.userId}>
                              {member.fullName} ({member.email})
                            </option>
                          ))}
                      </select>
                      <button
                        type="button"
                        disabled={!selectedTeamMembers[team.id]}
                        onClick={() => addTeamMember(team.id)}
                        className="px-3 py-2 rounded bg-blue-600 text-white text-xs font-semibold disabled:opacity-50"
                      >
                        Add Member
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200">
            <h2 className="font-semibold text-sm">Organization Members</h2>
          </div>
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-5 py-3">Name</th>
                <th className="px-5 py-3">Email</th>
                <th className="px-5 py-3">Role</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(membersQuery.data?.items || []).map((m) => (
                <tr key={m.userId}>
                  <td className="px-5 py-3 font-medium">{m.fullName}</td>
                  <td className="px-5 py-3 text-slate-500">{m.email}</td>
                  <td className="px-5 py-3">
                    {role === 'ORG_OWNER' ? (
                      <select
                        value={m.role}
                        onChange={(e) => updateRole(m.userId, e.target.value)}
                        className="rounded border border-slate-300 px-2 py-1 text-xs font-medium"
                      >
                        <option value="ORG_OWNER">ORG_OWNER</option>
                        <option value="PROJECT_MANAGER">PROJECT_MANAGER</option>
                        <option value="MEMBER">MEMBER</option>
                      </select>
                    ) : (
                      <span className="text-xs font-semibold px-2 py-0.5 rounded bg-slate-100">
                        {m.role}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </AppShell>
  );
}



