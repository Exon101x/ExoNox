import { useEffect, useState } from 'react';
import { Activity, MailCheck, RefreshCw, LogOut } from 'lucide-react';
import type { User } from 'firebase/auth';
import { formatUserError, resendVerificationEmail } from '../lib/firebase.ts';

interface VerifyEmailScreenProps {
  user: User;
  onVerified: () => Promise<void>;
  onSignOut: () => Promise<void>;
}

export function VerifyEmailScreen({ user, onVerified, onSignOut }: VerifyEmailScreenProps) {
  const [checking, setChecking] = useState(false);
  const [resending, setResending] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  async function handleCheckVerified() {
    setChecking(true);
    setError('');
    setMessage('');
    try {
      await user.reload();
      await user.getIdToken(true);
      if (user.emailVerified) {
        await onVerified();
      } else {
        setMessage('Not verified yet. Open the confirmation link in your inbox, then check again.');
      }
    } catch (err) {
      setError(formatUserError(err, 'Unable to refresh verification status.'));
    } finally {
      setChecking(false);
    }
  }

  async function handleResend() {
    if (cooldown > 0 || resending) return;
    setResending(true);
    setError('');
    setMessage('');
    try {
      await resendVerificationEmail();
      setCooldown(30);
      setMessage('A fresh verification email has been sent.');
    } catch (err) {
      setError(formatUserError(err, 'Unable to send verification email right now.'));
    } finally {
      setResending(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#07090D] ops-ambient-glow text-[#F8FAFC] flex flex-col items-center justify-center px-6 py-12">
      <div className="w-full max-w-md space-y-6">
        <div className="flex items-center justify-center gap-2.5">
          <span className="w-7 h-7 rounded-lg bg-[#141923] border border-white/[0.1] flex items-center justify-center">
            <Activity className="w-4 h-4 text-[#3B82F6]" />
          </span>
          <span className="font-display font-bold text-base tracking-tight text-white">
            PulseWatch
          </span>
        </div>

        <div className="ops-panel rounded-2xl p-7 space-y-5 text-center">
          <div className="w-11 h-11 mx-auto rounded-xl bg-[#141923] border border-white/[0.1] flex items-center justify-center">
            <MailCheck className="w-5 h-5 text-[#60A5FA]" />
          </div>
          <div className="space-y-2">
            <h1 className="font-display text-xl font-bold text-white">Verify your email</h1>
            <p className="text-sm text-[#94A3B8] leading-relaxed">
              We sent a confirmation link to{' '}
              <span className="font-mono text-[#E2E8F0]">{user.email}</span>. Click it to unlock
              your isolated monitoring workspace.
            </p>
          </div>

          {error && (
            <p className="text-xs text-[#FCA5A5]" role="alert">
              {error}
            </p>
          )}
          {message && <p className="text-xs text-[#93C5FD]">{message}</p>}

          <div className="space-y-2.5 pt-1">
            <button
              type="button"
              onClick={() => void handleCheckVerified()}
              disabled={checking}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white rounded-lg transition-colors"
            >
              <RefreshCw className={`w-4 h-4 ${checking ? 'animate-spin' : ''}`} />
              {checking ? 'Checking...' : "I've verified — continue"}
            </button>
            <button
              type="button"
              onClick={() => void handleResend()}
              disabled={resending || cooldown > 0}
              className="w-full px-4 py-2.5 text-xs font-medium bg-[#141923] hover:bg-[#1E2634] disabled:opacity-50 border border-white/[0.1] text-[#E2E8F0] rounded-lg transition-colors"
            >
              {cooldown > 0
                ? `Resend email (${cooldown}s)`
                : resending
                  ? 'Sending...'
                  : 'Resend verification email'}
            </button>
          </div>

          <div className="pt-3 border-t border-white/[0.08]">
            <button
              type="button"
              onClick={() => void onSignOut()}
              className="inline-flex items-center gap-1.5 text-xs text-[#64748B] hover:text-[#CBD5E1] transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign out and use another account
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
