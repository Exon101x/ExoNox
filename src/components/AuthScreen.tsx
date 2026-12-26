import { useEffect, useState, type FormEvent } from 'react';
import { ArrowLeft, Eye, EyeOff, CheckCircle2 } from 'lucide-react';
import {
  formatUserError,
  requestPasswordReset,
  signInWithEmail,
  signInWithGoogle,
  signUpWithEmail,
} from '../lib/firebase.ts';
import type { PublicRoute } from '../types/pulsewatch.ts';
import { PulseBot, type PulseBotMood } from './PulseBot.tsx';
import authPortalArtwork from '../assets/images/pulsebot_auth_portal_1798276052728.jpg';

type AuthMode = 'login' | 'signup' | 'reset';

interface AuthScreenProps {
  initialMode: 'login' | 'signup' | 'reset';
  onSwitchRoute: (route: PublicRoute) => void;
}

export function AuthScreen({ initialMode, onSwitchRoute }: AuthScreenProps) {
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [portalFailed, setPortalFailed] = useState(false);

  // Sync mode when top-bar route switches between /login, /signup, and /reset-password
  useEffect(() => {
    setMode(initialMode);
    setError('');
    setNotice('');
  }, [initialMode]);

  function switchMode(next: AuthMode) {
    setMode(next);
    setError('');
    setNotice('');
    if (next === 'reset') {
      onSwitchRoute('reset-password');
    } else {
      onSwitchRoute(next);
    }
  }

  async function handleGoogle() {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await signInWithGoogle();
    } catch (err) {
      setError(formatUserError(err, 'Unable to sign in with Google.'));
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    const cleanEmail = email.trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setError('Enter a valid email address.');
      return;
    }

    setBusy(true);
    try {
      if (mode === 'reset') {
        await requestPasswordReset(cleanEmail);
        setNotice('If an account exists for that email, a password reset link has been sent.');
      } else if (mode === 'login') {
        if (!password) {
          setError('Enter your password.');
          setBusy(false);
          return;
        }
        await signInWithEmail(cleanEmail, password);
      } else {
        if (password.length < 6) {
          setError('Choose a password with at least 6 characters.');
          setBusy(false);
          return;
        }
        if (displayName.trim().length < 2) {
          setError('Enter your name or workspace label.');
          setBusy(false);
          return;
        }
        await signUpWithEmail(cleanEmail, password, displayName);
      }
    } catch (err) {
      setError(formatUserError(err, 'Authentication failed. Please try again.'));
    } finally {
      setBusy(false);
    }
  }

  const heading =
    mode === 'signup'
      ? 'Create your PulseWatch account'
      : mode === 'reset'
        ? 'Reset your password'
        : 'Sign in to PulseWatch';

  const subtitle =
    mode === 'signup'
      ? 'Start monitoring your APIs in an isolated workspace with a public status page.'
      : mode === 'reset'
        ? 'Enter your account email and we will send a password recovery link.'
        : 'Access your monitors, incidents, webhooks, and public status page.';

  const authBotMood: PulseBotMood = busy
    ? 'checking'
    : error
      ? 'degraded'
      : notice
        ? 'happy'
        : 'calm';

  return (
    <div className="max-w-5xl w-full mx-auto px-4 sm:px-6 py-8 sm:py-12 lg:py-16">
      <div className="grid lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
        {/* Left editorial portal scene on desktop */}
        <div className="hidden lg:flex lg:col-span-5 relative rounded-2xl overflow-hidden border border-white/[0.1] bg-[#07090D] min-h-[520px] motion-reveal">
          {!portalFailed ? (
            <img
              src={authPortalArtwork}
              alt="PulseBot floating calmly in front of a dark obsidian glass security portal"
              referrerPolicy="no-referrer"
              onError={() => setPortalFailed(true)}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full bg-gradient-to-b from-[#0E1626] via-[#07090D] to-[#07090D] flex items-center justify-center">
              <PulseBot mood={authBotMood} size="xl" trackCursor />
            </div>
          )}
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#07090D]/95 via-[#07090D]/20 to-transparent" />
          <div className="absolute inset-x-0 bottom-0 p-7 space-y-2">
            <p className="text-xs font-mono text-[#60A5FA]">Isolated workspaces</p>
            <p className="font-display text-xl font-semibold text-white leading-snug">
              Calm uptime monitoring built for focused teams.
            </p>
            <p className="text-xs text-[#94A3B8] leading-relaxed">
              Verified accounts, SHA-256 hashed API keys, and unlisted public status pages by default.
            </p>
          </div>
        </div>

        {/* Right authentication card */}
        <div className="lg:col-span-7 flex flex-col justify-center">
          <div className="w-full max-w-md mx-auto space-y-6 motion-reveal motion-reveal-delay-1">
            <div className="space-y-2 text-center">
              <div className="flex justify-center pb-1">
                <PulseBot
                  mood={authBotMood}
                  size="lg"
                  trackCursor
                  label={
                    busy
                      ? 'PulseBot — Checking credentials'
                      : error
                        ? 'PulseBot — Please check the form'
                        : notice
                          ? 'PulseBot — All set'
                          : 'PulseBot — Welcome'
                  }
                />
              </div>
              <h1 className="font-display fluid-page-title font-bold text-white">
                {heading}
              </h1>
              <p className="text-sm text-[#94A3B8] leading-relaxed">{subtitle}</p>
            </div>

            <div className="ops-panel rounded-2xl p-6 sm:p-7 space-y-5">
          {mode !== 'reset' && (
            <>
              <button
                type="button"
                onClick={() => void handleGoogle()}
                disabled={busy}
                className="w-full flex items-center justify-center gap-2.5 px-4 py-2.5 text-sm font-medium bg-[#141923] hover:bg-[#1E2634] disabled:opacity-60 border border-white/[0.12] text-white rounded-lg transition-colors"
              >
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#EA4335"
                    d="M12 10.2v3.9h5.5c-.2 1.3-1.5 3.7-5.5 3.7-3.3 0-6-2.7-6-6.1s2.7-6.1 6-6.1c1.9 0 3.1.8 3.9 1.5l2.6-2.5C16.8 3 14.6 2 12 2 6.5 2 2 6.5 2 12s4.5 10 10 10c5.8 0 9.6-4.1 9.6-9.8 0-.7-.1-1.2-.2-1.7H12z"
                  />
                </svg>
                Continue with Google
              </button>

              <div className="flex items-center gap-3 text-[11px] text-[#64748B]">
                <span className="flex-1 h-px bg-white/[0.08]" />
                <span>or with email</span>
                <span className="flex-1 h-px bg-white/[0.08]" />
              </div>
            </>
          )}

          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            {mode === 'signup' && (
              <div className="space-y-1.5">
                <label htmlFor="auth-name" className="block text-xs font-medium text-[#CBD5E1]">
                  Name or workspace
                </label>
                <input
                  id="auth-name"
                  type="text"
                  autoComplete="name"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  maxLength={100}
                  placeholder="Ada Lovelace"
                  className="w-full ops-input rounded-lg px-3.5 py-2.5 text-sm"
                />
              </div>
            )}

            <div className="space-y-1.5">
              <label htmlFor="auth-email" className="block text-xs font-medium text-[#CBD5E1]">
                Email address
              </label>
              <input
                id="auth-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                maxLength={254}
                placeholder="you@example.com"
                className="w-full ops-input rounded-lg px-3.5 py-2.5 text-sm"
              />
            </div>

            {mode !== 'reset' && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label htmlFor="auth-password" className="block text-xs font-medium text-[#CBD5E1]">
                    Password
                  </label>
                  {mode === 'login' && (
                    <button
                      type="button"
                      onClick={() => switchMode('reset')}
                      className="text-xs text-[#60A5FA] hover:text-[#93C5FD] transition-colors"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={mode === 'signup' ? 'At least 6 characters' : 'Enter password'}
                    className="w-full ops-input rounded-lg pl-3.5 pr-10 py-2.5 text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[38px] min-h-[38px] inline-flex items-center justify-center rounded-md text-[#8294AC] hover:text-[#E2E8F0]"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            )}

            {error && (
              <p className="text-xs text-[#FCA5A5] leading-relaxed" role="alert">
                {error}
              </p>
            )}

            {notice && (
              <div className="flex items-start gap-2 text-xs text-[#86EFAC] leading-relaxed">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{notice}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full px-4 py-2.5 text-sm font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white rounded-lg transition-colors shadow-[inset_0_1px_0_rgba(255,255,255,0.2)]"
            >
              {busy
                ? 'Working...'
                : mode === 'signup'
                  ? 'Create account'
                  : mode === 'reset'
                    ? 'Send reset link'
                    : 'Sign in'}
            </button>
          </form>

          <div className="pt-3 border-t border-white/[0.08] text-center text-xs text-[#94A3B8]">
            {mode === 'login' ? (
              <>
                New to PulseWatch?{' '}
                <button
                  type="button"
                  onClick={() => switchMode('signup')}
                  className="text-[#60A5FA] hover:text-[#93C5FD] font-medium"
                >
                  Create an account
                </button>
              </>
            ) : mode === 'signup' ? (
              <>
                Already have an account?{' '}
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className="text-[#60A5FA] hover:text-[#93C5FD] font-medium"
                >
                  Sign in
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="inline-flex items-center gap-1.5 text-[#60A5FA] hover:text-[#93C5FD] font-medium"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back to sign in
              </button>
            )}
          </div>
        </div>

        <p className="text-center text-[11px] text-[#64748B] leading-relaxed">
          By continuing, you agree to PulseWatch&apos;s{' '}
          <button
            type="button"
            onClick={() => onSwitchRoute('security')}
            className="text-[#94A3B8] hover:text-white underline underline-offset-2"
          >
            Security, Privacy &amp; Terms
          </button>
          . Each account gets its own isolated monitoring workspace.
        </p>
          </div>
        </div>
      </div>
    </div>
  );
}
