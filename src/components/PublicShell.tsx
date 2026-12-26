import { useState, type ReactNode } from 'react';
import { ArrowLeft, Menu, X } from 'lucide-react';
import type { PublicRoute } from '../types/pulsewatch.ts';

export const PUBLIC_CONTACT_EMAIL = 'support@pulsewatch.app';

interface PublicShellProps {
  activeRoute: PublicRoute;
  onNavigate: (route: PublicRoute) => void;
  onOpenDemo: () => void;
  isSignedInOverlay?: boolean;
  onBackToConsole?: () => void;
  children: ReactNode;
}

export function PublicShell({
  activeRoute,
  onNavigate,
  onOpenDemo,
  isSignedInOverlay = false,
  onBackToConsole,
  children,
}: PublicShellProps) {
  const [menuOpen, setMenuOpen] = useState(false);

  const isLegalRoute =
    activeRoute === 'security' || activeRoute === 'privacy' || activeRoute === 'terms';

  const navLinks: { label: string; route?: PublicRoute; action?: () => void; active: boolean }[] = [
    {
      label: 'Showcase',
      route: 'showcase',
      active: activeRoute === 'showcase',
    },
    {
      label: 'Pricing',
      route: 'pricing',
      active: activeRoute === 'pricing',
    },
    {
      label: 'Docs',
      route: 'docs',
      active: activeRoute === 'docs',
    },
    {
      label: 'Demo',
      action: onOpenDemo,
      active: false,
    },
    {
      label: 'Security',
      route: 'security',
      active: isLegalRoute,
    },
  ];

  function handleNavClick(item: (typeof navLinks)[number]) {
    setMenuOpen(false);
    if (item.action) {
      item.action();
    } else if (item.route) {
      onNavigate(item.route);
    }
  }

  return (
    <div className="min-h-screen bg-[#07090D] ops-ambient-glow text-[#F8FAFC] flex flex-col">
      {/* Clean Single-Row Sticky Header */}
      <header className="sticky top-0 z-30 bg-[#07090D]/90 backdrop-blur-md border-b border-white/[0.08]">
        <div className="max-w-6xl w-full mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3 sm:gap-8">
          <button
            type="button"
            onClick={() => {
              setMenuOpen(false);
              if (isSignedInOverlay && onBackToConsole) {
                onBackToConsole();
              } else {
                onNavigate('home');
              }
            }}
            className="font-display font-bold text-base tracking-tight text-white whitespace-nowrap shrink-0 flex items-center gap-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6] rounded-md"
          >
            <img
              src="/brand/favicon.svg"
              alt="PulseWatch"
              referrerPolicy="no-referrer"
              className="w-7 h-7 rounded-lg shrink-0"
            />
            PulseWatch
          </button>

          <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-7 h-full text-sm">
            {navLinks.map((item) => (
              <button
                key={item.label}
                type="button"
                aria-current={item.active ? 'page' : undefined}
                onClick={() => handleNavClick(item)}
                className={`relative h-full inline-flex items-center whitespace-nowrap shrink-0 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6] rounded-sm ${
                  item.active
                    ? 'text-white font-medium'
                    : 'text-[#94A3B8] hover:text-white'
                }`}
              >
                {item.label}
                {item.active && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0 h-[2px] bg-[#3B82F6] rounded-t-full"
                  />
                )}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            {isSignedInOverlay && onBackToConsole ? (
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onBackToConsole();
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#141923] hover:bg-[#1E2634] border border-white/[0.12] text-white rounded-lg transition-colors duration-150 whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back to Console
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onNavigate('login');
                  }}
                  className={`hidden sm:inline-flex px-3 py-2 text-xs font-medium rounded-lg transition-colors duration-150 whitespace-nowrap shrink-0 ${
                    activeRoute === 'login'
                      ? 'text-white'
                      : 'text-[#CBD5E1] hover:text-white'
                  }`}
                >
                  Sign in
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onNavigate('signup');
                  }}
                  className="px-4 py-2 text-xs font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] text-white rounded-lg transition-colors duration-150 whitespace-nowrap shrink-0 shadow-[inset_0_1px_0_rgba(255,255,255,0.18)]"
                >
                  Get started
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => setMenuOpen((o) => !o)}
              className="md:hidden min-w-[40px] min-h-[40px] inline-flex items-center justify-center -mr-1.5 text-[#94A3B8] hover:text-white rounded-lg"
              aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={menuOpen}
            >
              {menuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Drawer */}
        {menuOpen && (
          <div className="md:hidden border-t border-white/[0.08] bg-[#090C12] px-4 sm:px-6 py-3 max-h-[calc(100dvh-4rem)] overflow-y-auto flex flex-col gap-1">
            {navLinks.map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={() => handleNavClick(item)}
                className={`text-left px-2 min-h-[44px] inline-flex items-center rounded-lg text-sm transition-colors ${
                  item.active ? 'text-white font-medium bg-white/[0.04]' : 'text-[#94A3B8] hover:text-white hover:bg-white/[0.03]'
                }`}
              >
                {item.label}
              </button>
            ))}
            {!isSignedInOverlay && (
              <div className="pt-3 mt-2 border-t border-white/[0.08] flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onNavigate('login');
                  }}
                  className="flex-1 px-4 min-h-[44px] text-xs font-medium bg-[#141923] border border-white/[0.1] text-[#E2E8F0] rounded-lg"
                >
                  Sign in
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onNavigate('signup');
                  }}
                  className="flex-1 px-4 min-h-[44px] text-xs font-semibold bg-[#2563EB] text-white rounded-lg"
                >
                  Get started
                </button>
              </div>
            )}
          </div>
        )}
      </header>

      <main className="flex-1 w-full min-w-0">{children}</main>

      {/* Minimal Two-Line Footer */}
      <footer className="border-t border-white/[0.08] bg-[#07090D]">
        <div className="max-w-6xl w-full mx-auto px-4 sm:px-6 py-7 space-y-4">
          {/* Line 1: Brand + Grouped Navigation & Legal Links */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="flex items-center gap-2.5 min-w-0">
              <img
                src="/brand/favicon.svg"
                alt="PulseWatch"
                referrerPolicy="no-referrer"
                className="w-6 h-6 rounded-md shrink-0"
              />
              <span className="font-display font-semibold text-sm text-white whitespace-nowrap">
                PulseWatch
              </span>
              <span className="hidden lg:inline text-xs text-[#64748B] truncate">
                · Calm API uptime &amp; status pages
              </span>
            </div>

            <nav
              aria-label="Footer navigation"
              className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-[#94A3B8]"
            >
              <button
                type="button"
                onClick={() => onNavigate('showcase')}
                className="hover:text-white transition-colors whitespace-nowrap"
              >
                Showcase
              </button>
              <button
                type="button"
                onClick={() => onNavigate('pricing')}
                className="hover:text-white transition-colors whitespace-nowrap"
              >
                Pricing
              </button>
              <button
                type="button"
                onClick={() => onNavigate('changelog')}
                className="hover:text-white transition-colors whitespace-nowrap"
              >
                Changelog
              </button>
              <button
                type="button"
                onClick={onOpenDemo}
                className="hover:text-white transition-colors whitespace-nowrap"
              >
                Live Demo
              </button>
              <button
                type="button"
                onClick={() => onNavigate('docs')}
                className="hover:text-white transition-colors whitespace-nowrap"
              >
                Docs
              </button>
              <button
                type="button"
                onClick={() => onNavigate('brand')}
                className="hover:text-white transition-colors whitespace-nowrap"
              >
                Brand Kit
              </button>
              <button
                type="button"
                onClick={() => onNavigate('contact')}
                className="hover:text-white transition-colors whitespace-nowrap"
              >
                Contact
              </button>
              <button
                type="button"
                onClick={() => onNavigate('security')}
                className="hover:text-white transition-colors whitespace-nowrap"
              >
                Security
              </button>
              <button
                type="button"
                onClick={() => onNavigate('privacy')}
                className="hover:text-white transition-colors whitespace-nowrap"
              >
                Privacy
              </button>
              <button
                type="button"
                onClick={() => onNavigate('terms')}
                className="hover:text-white transition-colors whitespace-nowrap"
              >
                Terms
              </button>
            </nav>
          </div>

          {/* Line 2: Copyright + Contact Email + Product Note */}
          <div className="pt-4 border-t border-white/[0.06] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs text-[#64748B]">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span>© 2026 PulseWatch</span>
              <span aria-hidden="true">·</span>
              <a
                href={`mailto:${PUBLIC_CONTACT_EMAIL}`}
                className="text-[#94A3B8] hover:text-white transition-colors"
              >
                {PUBLIC_CONTACT_EMAIL}
              </a>
            </div>
            <span className="text-[#64748B]">
              Isolated workspaces · Unlisted status pages by default
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}
