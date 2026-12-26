import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { ArrowRight, Globe, Search } from 'lucide-react';
import { fetchShowcasePages } from '../lib/pulsewatch-api.ts';
import { formatUserError } from '../lib/firebase.ts';
import { slugify } from '../lib/metrics.ts';
import type { OverallStatus, PublicRoute, PublicStatusPage } from '../types/pulsewatch.ts';

interface ShowcaseViewProps {
  onOpenStatusSlug: (slug: string) => void;
  onNavigate: (route: PublicRoute) => void;
  isSignedIn?: boolean;
}

function overallLabel(status: OverallStatus): { text: string; color: string } {
  switch (status) {
    case 'OUTAGE':
      return { text: 'Major outage', color: 'text-[#F87171]' };
    case 'DEGRADED':
      return { text: 'Degraded', color: 'text-[#FBBF24]' };
    case 'MAINTENANCE':
      return { text: 'Maintenance', color: 'text-[#60A5FA]' };
    default:
      return { text: 'Operational', color: 'text-[#4ADE80]' };
  }
}

export function ShowcaseView({ onOpenStatusSlug, onNavigate, isSignedIn = false }: ShowcaseViewProps) {
  const [pages, setPages] = useState<PublicStatusPage[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [slugInput, setSlugInput] = useState('');
  const [slugError, setSlugError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    void fetchShowcasePages()
      .then((rows) => {
        if (active) setPages(rows);
      })
      .catch((err) => {
        if (active) setError(formatUserError(err, 'Unable to load public showcase pages.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return pages;
    return pages.filter(
      (p) => p.title.toLowerCase().includes(q) || p.slug.toLowerCase().includes(q),
    );
  }, [pages, search]);

  function handleSlugSubmit(e: FormEvent) {
    e.preventDefault();
    setSlugError('');
    const clean = slugify(slugInput);
    if (clean.length < 3) {
      setSlugError('Enter a status page slug with at least 3 letters or numbers.');
      return;
    }
    onOpenStatusSlug(clean);
  }

  return (
    <div className="max-w-6xl w-full mx-auto px-6 py-14 sm:py-16 space-y-12">
      <div className="flex flex-wrap items-end justify-between gap-6">
        <div className="space-y-2.5 max-w-2xl">
          <p className="text-xs font-medium text-[#60A5FA]">Public Showcase</p>
          <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-white [text-wrap:balance]">
            Live status pages built with PulseWatch
          </h1>
          <p className="text-sm sm:text-base text-[#94A3B8] leading-relaxed">
            Browse the interactive sample page or explore workspaces whose owners chose to list their public status broadsheet here.
          </p>
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter showcase pages..."
            aria-label="Filter showcase pages"
            className="w-full ops-input rounded-lg pl-9 pr-3 py-2 text-sm"
          />
        </div>
      </div>

      {/* Featured Interactive Demo */}
      <section className="ops-panel rounded-2xl p-6 sm:p-8 flex flex-col md:flex-row md:items-center md:justify-between gap-6">
        <div className="space-y-2 max-w-xl">
          <p className="text-xs font-mono text-[#60A5FA]">Featured preview · /status/demo</p>
          <h2 className="font-display text-xl sm:text-2xl font-semibold text-white">
            Northwind API Status
          </h2>
          <p className="text-sm text-[#94A3B8] leading-relaxed">
            Inspect a complete light-mode broadsheet with component-grouped 30-day uptime bars, p50/p95/p99 latency summaries, scheduled maintenance notices, and a resolved incident postmortem.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => onOpenStatusSlug('demo')}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] text-white rounded-lg transition-colors whitespace-nowrap shadow-[inset_0_1px_0_rgba(255,255,255,0.2)]"
          >
            Open live demo
            <ArrowRight className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => onNavigate('signup')}
            className="px-4 py-2.5 text-sm font-medium bg-[#141923] hover:bg-[#1E2634] border border-white/[0.1] text-[#E2E8F0] rounded-lg transition-colors whitespace-nowrap"
          >
            {isSignedIn ? 'Manage status page' : 'Publish yours'}
          </button>
        </div>
      </section>

      {/* Community Opt-In Directory */}
      <section className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] pb-3">
          <h2 className="text-base font-semibold text-white">Opted-in community pages</h2>
          <span className="text-xs font-mono tabular-nums text-[#64748B]">
            {loading ? 'Loading...' : `${filtered.length} listed`}
          </span>
        </div>

        {loading ? (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-32 ops-panel rounded-xl animate-pulse" />
            ))}
          </div>
        ) : error ? (
          <div className="ops-panel rounded-xl p-6 text-sm text-[#FCA5A5]" role="alert">
            {error}
          </div>
        ) : filtered.length === 0 ? (
          <div className="ops-panel rounded-xl p-10 text-center space-y-2.5">
            <Globe className="w-5 h-5 text-[#64748B] mx-auto" />
            <h3 className="text-sm font-semibold text-white">
              {search.trim() ? 'No listed pages match that search' : 'No community pages listed yet'}
            </h3>
            <p className="text-xs text-[#94A3B8] max-w-md mx-auto leading-relaxed">
              Workspaces stay unlisted by default for privacy. Owners can opt in to the public showcase anytime from onboarding or Settings.
            </p>
          </div>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {filtered.map((item) => {
              const status = overallLabel(item.overallStatus);
              return (
                <button
                  key={item.slug}
                  type="button"
                  onClick={() => onOpenStatusSlug(item.slug)}
                  className="ops-panel rounded-xl p-5 text-left hover:border-white/[0.18] hover:bg-[#141923]/60 transition-colors flex flex-col justify-between gap-4 group"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className={`text-xs font-medium ${status.color}`}>{status.text}</span>
                      <ArrowRight className="w-3.5 h-3.5 text-[#64748B] group-hover:text-white transition-colors" />
                    </div>
                    <h3 className="font-display text-base font-semibold text-white line-clamp-1">
                      {item.title}
                    </h3>
                    <p className="text-xs font-mono text-[#64748B] truncate">/status/{item.slug}</p>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Direct Slug Lookup */}
      <section className="ops-panel rounded-2xl p-6 sm:p-7 max-w-2xl space-y-4">
        <div className="space-y-1">
          <h2 className="font-display text-lg font-semibold text-white">Open an unlisted page by slug</h2>
          <p className="text-sm text-[#94A3B8]">
            Have a direct status slug from a team? Open it without signing in.
          </p>
        </div>
        <form onSubmit={handleSlugSubmit} noValidate className="flex flex-col sm:flex-row gap-3">
          <div className="flex-1 flex items-center ops-input rounded-lg px-3.5">
            <span className="text-xs font-mono text-[#64748B] shrink-0">/status/</span>
            <input
              type="text"
              value={slugInput}
              onChange={(e) => setSlugInput(e.target.value)}
              placeholder="your-team-slug"
              className="w-full bg-transparent py-2.5 pl-1 text-sm font-mono text-white placeholder-[#475569] focus:outline-none"
            />
          </div>
          <button
            type="submit"
            className="px-5 py-2.5 text-sm font-medium bg-[#141923] hover:bg-[#1E2634] border border-white/[0.12] text-white rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            Open page
          </button>
        </form>
        {slugError && (
          <p className="text-xs text-[#FCA5A5]" role="alert">
            {slugError}
          </p>
        )}
      </section>
    </div>
  );
}
