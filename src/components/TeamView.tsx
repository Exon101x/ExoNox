import { useState, type FormEvent } from 'react';
import { Users, UserPlus, Trash2, Shield } from 'lucide-react';
import { formatTimestampInTz } from '../lib/metrics.ts';
import { formatUserError } from '../lib/firebase.ts';
import { toTimestampMs } from '../lib/firestore-helpers.ts';
import type { TeamRole, UserProfile, WorkspaceInvite, WorkspaceMember } from '../types/pulsewatch.ts';
import { PulseBot } from './PulseBot.tsx';

interface TeamViewProps {
  profile: UserProfile;
  invites: WorkspaceInvite[];
  members?: WorkspaceMember[];
  timeZone: string;
  onCreateInvite: (email: string, role: Exclude<TeamRole, 'OWNER'>) => Promise<void>;
  onUpdateInvite: (
    invite: WorkspaceInvite,
    patch: { role?: Exclude<TeamRole, 'OWNER'>; status?: 'PENDING' | 'REVOKED' },
  ) => Promise<void>;
  onDeleteInvite: (invite: WorkspaceInvite) => Promise<void>;
  onUpdateMemberRole?: (member: WorkspaceMember, role: Exclude<TeamRole, 'OWNER'>) => Promise<void>;
  onRemoveMember?: (member: WorkspaceMember) => Promise<void>;
}

export function TeamView({
  profile,
  invites,
  members = [],
  timeZone,
  onCreateInvite,
  onUpdateInvite,
  onDeleteInvite,
  onUpdateMemberRole,
  onRemoveMember,
}: TeamViewProps) {
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Exclude<TeamRole, 'OWNER'>>('MEMBER');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  async function handleInvite(e: FormEvent) {
    e.preventDefault();
    setError('');
    setFeedback('');
    setSaving(true);
    try {
      await onCreateInvite(email, role);
      setEmail('');
      setFeedback('Invite recorded in workspace directory. Share your workspace URL manually — email dispatch is not configured.');
    } catch (err) {
      setError(formatUserError(err, 'Unable to record invite.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display fluid-page-title font-bold text-white">Team &amp; Roles</h1>
        <p className="text-sm text-[#94A3B8] mt-1">
          Manage your workspace roster and planned collaborator role assignments.
        </p>
      </div>

      <div className="ops-panel rounded-xl p-4 border border-[#3B82F6]/25 bg-[#3B82F6]/[0.05] text-xs text-[#93C5FD] flex items-start gap-2.5">
        <Shield className="w-4 h-4 shrink-0 mt-0.5 text-[#60A5FA]" />
        <p className="leading-relaxed">
          Shared workspace access is live. <strong>MEMBER</strong> teammates can view all monitors and acknowledge/resolve incidents; <strong>VIEWER</strong> teammates have read-only access. Alert webhooks, API keys, and account settings stay owner-only. Invite emails are not configured yet — ask teammates to sign in with their invited verified email to see and accept the invite banner.
        </p>
      </div>

      <div className="ops-panel rounded-xl p-5 flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-white truncate">{profile.displayName}</p>
          <p className="text-xs font-mono text-[#64748B] truncate">{profile.email}</p>
        </div>
        <span className="text-[11px] font-mono font-semibold text-[#60A5FA] shrink-0">OWNER</span>
      </div>

      <form onSubmit={handleInvite} className="ops-panel rounded-xl p-5 flex flex-wrap items-end gap-3">
        <div className="flex-1 min-w-[220px] space-y-1.5">
          <label htmlFor="invite-email" className="block text-xs font-medium text-[#CBD5E1]">
            Collaborator email
          </label>
          <input
            id="invite-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="teammate@company.com"
            className="w-full ops-input rounded-lg px-3 py-2 text-sm"
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="invite-role" className="block text-xs font-medium text-[#CBD5E1]">
            Role
          </label>
          <select
            id="invite-role"
            value={role}
            onChange={(e) => setRole(e.target.value as Exclude<TeamRole, 'OWNER'>)}
            className="ops-input rounded-lg px-3 py-2 text-sm font-mono"
          >
            <option value="MEMBER">MEMBER</option>
            <option value="VIEWER">VIEWER</option>
          </select>
        </div>
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white rounded-lg"
        >
          <UserPlus className="w-3.5 h-3.5" />
          {saving ? 'Saving...' : 'Add invite'}
        </button>
      </form>

      {error && <p className="text-xs text-[#F87171]" role="alert">{error}</p>}
      {feedback && <p className="text-xs text-[#4ADE80]">{feedback}</p>}

      <div className="ops-panel rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-white/[0.08]">
          <h2 className="text-sm font-semibold text-white">Active members ({members.length})</h2>
        </div>
        {members.length === 0 ? (
          <div className="p-7 text-center flex flex-col items-center gap-2">
            <PulseBot mood="waving" size="md" trackCursor label="PulseBot — Invite your teammates" />
            <p className="text-xs text-[#64748B]">No teammates have accepted an invite yet.</p>
          </div>
        ) : (
          <div className="divide-y divide-white/[0.06]">
            {members.map((member) => (
              <div key={member.id} className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 space-y-0.5">
                  <p className="text-sm font-medium text-white truncate">{member.email}</p>
                  <p className="text-xs font-mono text-[#64748B]">
                    Joined {formatTimestampInTz(toTimestampMs(member.createdAt), timeZone)}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {onUpdateMemberRole ? (
                    <select
                      value={member.role}
                      aria-label={`Member role for ${member.email}`}
                      onChange={(e) =>
                        void onUpdateMemberRole(member, e.target.value as Exclude<TeamRole, 'OWNER'>)
                      }
                      className="ops-input rounded-lg px-2 py-1 text-xs font-mono"
                    >
                      <option value="MEMBER">MEMBER</option>
                      <option value="VIEWER">VIEWER</option>
                    </select>
                  ) : (
                    <span className="text-xs font-mono text-[#94A3B8]">{member.role}</span>
                  )}
                  {onRemoveMember && (
                    <button
                      type="button"
                      onClick={() => void onRemoveMember(member)}
                      aria-label={`Remove member ${member.email}`}
                      className="p-1.5 text-[#64748B] hover:text-[#F87171]"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="ops-panel rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-white/[0.08]">
          <h2 className="text-sm font-semibold text-white">Invites ({invites.length})</h2>
        </div>
        {invites.length === 0 ? (
          <div className="p-8 text-center">
            <Users className="w-5 h-5 text-[#64748B] mx-auto mb-2" />
            <p className="text-xs text-[#64748B]">No collaborator invites added yet.</p>
          </div>
        ) : (
          <div className="divide-y divide-white/[0.06]">
            {invites.map((inv) => {
              const isAccepted = inv.status === 'ACCEPTED';
              return (
                <div key={inv.id} className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <p className="text-sm font-medium text-white break-anywhere">{inv.email}</p>
                      <span
                        className={`text-[11px] font-mono shrink-0 ${
                          isAccepted
                            ? 'text-[#4ADE80]'
                            : inv.status === 'REVOKED'
                              ? 'text-[#F87171]'
                              : 'text-[#FBBF24]'
                        }`}
                      >
                        {inv.status}
                      </span>
                    </div>
                    <p className="text-xs font-mono text-[#64748B]">
                      {inv.role} · Added {formatTimestampInTz(toTimestampMs(inv.createdAt), timeZone)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {!isAccepted && (
                      <>
                        <select
                          value={inv.role}
                          aria-label={`Role for ${inv.email}`}
                          onChange={(e) =>
                            void onUpdateInvite(inv, { role: e.target.value as Exclude<TeamRole, 'OWNER'> })
                          }
                          className="ops-input rounded-lg px-2 py-1 text-xs font-mono"
                        >
                          <option value="MEMBER">MEMBER</option>
                          <option value="VIEWER">VIEWER</option>
                        </select>
                        <button
                          type="button"
                          onClick={() =>
                            void onUpdateInvite(inv, { status: inv.status === 'PENDING' ? 'REVOKED' : 'PENDING' })
                          }
                          className="px-2.5 py-1 text-xs border border-white/[0.12] hover:bg-[#141923] text-[#CBD5E1] rounded-lg"
                        >
                          {inv.status === 'PENDING' ? 'Revoke' : 'Restore'}
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => void onDeleteInvite(inv)}
                      aria-label={`Remove ${inv.email}`}
                      className="p-1.5 text-[#64748B] hover:text-[#F87171]"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
