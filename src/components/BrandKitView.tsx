import { useState } from 'react';
import { Check, Copy, Download, Image as ImageIcon, Palette, Sparkles } from 'lucide-react';

interface BrandAssetDownload {
  label: string;
  href: string;
  filename: string;
}

interface ColorSwatch {
  name: string;
  hex: string;
  usage: string;
  bgClass: string;
  borderClass: string;
}

const COLOR_SWATCHES: ColorSwatch[] = [
  {
    name: 'Obsidian Canvas',
    hex: '#07090D',
    usage: 'Primary dark background',
    bgClass: 'bg-[#07090D]',
    borderClass: 'border-white/[0.14]',
  },
  {
    name: 'Elevated Surface',
    hex: '#0E1219',
    usage: 'Cards, panels, console chrome',
    bgClass: 'bg-[#0E1219]',
    borderClass: 'border-white/[0.14]',
  },
  {
    name: 'Pulse Blue',
    hex: '#2563EB',
    usage: 'Primary actions & active state',
    bgClass: 'bg-[#2563EB]',
    borderClass: 'border-[#3B82F6]/40',
  },
  {
    name: 'Electric Blue',
    hex: '#3B82F6',
    usage: 'Waveform start & focus rings',
    bgClass: 'bg-[#3B82F6]',
    borderClass: 'border-[#60A5FA]/40',
  },
  {
    name: 'Operational Emerald',
    hex: '#22C55E',
    usage: 'Healthy uptime & pulse peak',
    bgClass: 'bg-[#22C55E]',
    borderClass: 'border-[#4ADE80]/40',
  },
  {
    name: 'Frost Ink',
    hex: '#F8FAFC',
    usage: 'Primary typography on dark',
    bgClass: 'bg-[#F8FAFC]',
    borderClass: 'border-white/[0.2]',
  },
];

const README_BANNER_MD = `![PulseWatch — Calm API Uptime & Status Pages](./public/brand/pulsewatch-repo-banner.jpg)`;

const README_PICTURE_HTML = `<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./public/brand/pulsewatch-lockup-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="./public/brand/pulsewatch-lockup-light.svg" />
    <img alt="PulseWatch" src="./public/brand/pulsewatch-lockup-dark.svg" width="280" />
  </picture>
</p>`;

const FAVICON_HTML = `<link rel="icon" type="image/svg+xml" href="/brand/favicon.svg" />
<link rel="apple-touch-icon" href="/brand/pulsewatch-icon-dark.jpg" />
<meta property="og:image" content="/brand/pulsewatch-repo-banner.jpg" />
<meta name="twitter:image" content="/brand/pulsewatch-repo-banner.jpg" />`;

function DownloadButton({ label, href, filename, light }: BrandAssetDownload & { light?: boolean }) {
  return (
    <a
      href={href}
      download={filename}
      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
        light
          ? 'bg-[#0F172A] hover:bg-[#1E293B] text-white'
          : 'bg-[#141923] hover:bg-[#1E2634] border border-white/[0.1] text-[#E2E8F0]'
      }`}
    >
      <Download className="w-3.5 h-3.5" />
      {label}
    </a>
  );
}

export function BrandKitView() {
  const [bannerFormat, setBannerFormat] = useState<'jpg' | 'svg'>('jpg');
  const [lockupFormat, setLockupFormat] = useState<'svg' | 'jpg'>('svg');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  function handleCopy(key: string, value: string) {
    if (!navigator.clipboard) return;
    void navigator.clipboard.writeText(value).then(() => {
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 2000);
    });
  }

  return (
    <div className="max-w-6xl w-full mx-auto px-6 py-12 sm:py-16 space-y-14">
      {/* Header */}
      <header className="max-w-2xl space-y-3">
        <div className="inline-flex items-center gap-2 text-xs font-mono uppercase tracking-[0.14em] text-[#60A5FA]">
          <Sparkles className="w-3.5 h-3.5" />
          Identity &amp; Press Kit
        </div>
        <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-white">
          PulseWatch Logos &amp; Repo Banner
        </h1>
        <p className="text-sm sm:text-base text-[#94A3B8] leading-relaxed">
          Ready-to-use vector SVG and high-resolution JPG assets for the website header, favicons,
          social previews, documentation, and GitHub repositories.
        </p>
      </header>

      {/* Section 1: Repository & OpenGraph Banner */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1">
            <h2 className="font-display text-lg font-semibold text-white">
              GitHub Repository &amp; Social Banner
            </h2>
            <p className="text-xs text-[#94A3B8]">
              Sized for README headers, OpenGraph previews, and Twitter/X cards. Currently active on this site.
            </p>
          </div>
          <div className="inline-flex items-center rounded-lg border border-white/[0.1] bg-[#0B0F16] p-0.5 self-start sm:self-auto">
            <button
              type="button"
              onClick={() => setBannerFormat('jpg')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                bannerFormat === 'jpg'
                  ? 'bg-[#1E2634] text-white'
                  : 'text-[#94A3B8] hover:text-white'
              }`}
            >
              JPG Raster
            </button>
            <button
              type="button"
              onClick={() => setBannerFormat('svg')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                bannerFormat === 'svg'
                  ? 'bg-[#1E2634] text-white'
                  : 'text-[#94A3B8] hover:text-white'
              }`}
            >
              SVG Vector
            </button>
          </div>
        </div>

        <div className="ops-panel overflow-hidden">
          <div className="bg-[#07090D] aspect-[16/9] sm:aspect-[2/1] w-full flex items-center justify-center overflow-hidden border-b border-white/[0.08]">
            <img
              src={
                bannerFormat === 'jpg'
                  ? '/brand/pulsewatch-repo-banner.jpg'
                  : '/brand/pulsewatch-repo-banner.svg'
              }
              alt="PulseWatch repository and social preview banner"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>
          <div className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="text-xs text-[#94A3B8] font-mono">
              {bannerFormat === 'jpg'
                ? 'pulsewatch-repo-banner.jpg · 16:9 high-res social preview'
                : 'pulsewatch-repo-banner.svg · 1280×640 lossless vector'}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <DownloadButton
                label="Download SVG"
                href="/brand/pulsewatch-repo-banner.svg"
                filename="pulsewatch-repo-banner.svg"
              />
              <DownloadButton
                label="Download JPG"
                href="/brand/pulsewatch-repo-banner.jpg"
                filename="pulsewatch-repo-banner.jpg"
              />
              <button
                type="button"
                onClick={() => handleCopy('banner-md', README_BANNER_MD)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[#2563EB] hover:bg-[#1D4ED8] text-white transition-colors whitespace-nowrap"
              >
                {copiedKey === 'banner-md' ? (
                  <Check className="w-3.5 h-3.5" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                {copiedKey === 'banner-md' ? 'Copied Markdown' : 'Copy README Markdown'}
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Section 2: Horizontal Lockups */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1">
            <h2 className="font-display text-lg font-semibold text-white">Horizontal Lockups</h2>
            <p className="text-xs text-[#94A3B8]">
              Primary wordmark paired with the pulse emblem for website headers, docs, slide decks, and READMEs.
            </p>
          </div>
          <div className="inline-flex items-center rounded-lg border border-white/[0.1] bg-[#0B0F16] p-0.5 self-start sm:self-auto">
            <button
              type="button"
              onClick={() => setLockupFormat('svg')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                lockupFormat === 'svg'
                  ? 'bg-[#1E2634] text-white'
                  : 'text-[#94A3B8] hover:text-white'
              }`}
            >
              SVG Vector
            </button>
            <button
              type="button"
              onClick={() => setLockupFormat('jpg')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                lockupFormat === 'jpg'
                  ? 'bg-[#1E2634] text-white'
                  : 'text-[#94A3B8] hover:text-white'
              }`}
            >
              JPG Raster
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {/* Dark Lockup */}
          <div className="ops-panel overflow-hidden flex flex-col">
            <div className="h-52 bg-[#07090D] flex items-center justify-center p-8 border-b border-white/[0.08]">
              <img
                src={
                  lockupFormat === 'svg'
                    ? '/brand/pulsewatch-lockup-dark.svg'
                    : '/brand/pulsewatch-logo-dark.jpg'
                }
                alt="PulseWatch dark horizontal lockup"
                referrerPolicy="no-referrer"
                className={
                  lockupFormat === 'svg'
                    ? 'max-h-20 w-auto'
                    : 'w-full h-full object-contain rounded-lg'
                }
              />
            </div>
            <div className="p-4 flex items-center justify-between gap-3">
              <div>
                <div className="text-sm font-semibold text-white">Dark Surface Lockup</div>
                <div className="text-xs text-[#64748B]">For obsidian &amp; dark UI</div>
              </div>
              <div className="flex items-center gap-2">
                <DownloadButton
                  label="SVG"
                  href="/brand/pulsewatch-lockup-dark.svg"
                  filename="pulsewatch-lockup-dark.svg"
                />
                <DownloadButton
                  label="JPG"
                  href="/brand/pulsewatch-logo-dark.jpg"
                  filename="pulsewatch-logo-dark.jpg"
                />
              </div>
            </div>
          </div>

          {/* Light Lockup */}
          <div className="rounded-xl border border-white/[0.12] bg-white overflow-hidden flex flex-col">
            <div className="h-52 bg-[#FFFFFF] flex items-center justify-center p-8 border-b border-slate-200">
              <img
                src={
                  lockupFormat === 'svg'
                    ? '/brand/pulsewatch-lockup-light.svg'
                    : '/brand/pulsewatch-logo-light.jpg'
                }
                alt="PulseWatch light horizontal lockup"
                referrerPolicy="no-referrer"
                className={
                  lockupFormat === 'svg'
                    ? 'max-h-20 w-auto'
                    : 'w-full h-full object-contain rounded-lg'
                }
              />
            </div>
            <div className="p-4 flex items-center justify-between gap-3 bg-[#F8FAFC]">
              <div>
                <div className="text-sm font-semibold text-[#0F172A]">Light Surface Lockup</div>
                <div className="text-xs text-[#64748B]">For white docs &amp; light mode</div>
              </div>
              <div className="flex items-center gap-2">
                <DownloadButton
                  light
                  label="SVG"
                  href="/brand/pulsewatch-lockup-light.svg"
                  filename="pulsewatch-lockup-light.svg"
                />
                <DownloadButton
                  light
                  label="JPG"
                  href="/brand/pulsewatch-logo-light.jpg"
                  filename="pulsewatch-logo-light.jpg"
                />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Section 3: App Icons & Monochrome Marks */}
      <section className="space-y-4">
        <div className="space-y-1">
          <h2 className="font-display text-lg font-semibold text-white">
            App Icons, Marks &amp; Favicon
          </h2>
          <p className="text-xs text-[#94A3B8]">
            Square marks for browser tabs, Apple touch icons, avatars, CLI badges, and single-color print.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* Dark Shield Icon */}
          <div className="ops-panel overflow-hidden flex flex-col">
            <div className="h-44 bg-[#07090D] flex items-center justify-center p-6 border-b border-white/[0.08]">
              <img
                src="/brand/pulsewatch-icon-dark.jpg"
                alt="PulseWatch dark app icon"
                referrerPolicy="no-referrer"
                className="w-28 h-28 rounded-2xl object-cover shadow-[0_8px_30px_rgba(37,99,235,0.2)]"
              />
            </div>
            <div className="p-4 space-y-3 flex-1 flex flex-col justify-between">
              <div>
                <div className="text-sm font-semibold text-white">App Icon (Dark)</div>
                <div className="text-xs text-[#64748B]">Avatars, mobile &amp; apple-touch</div>
              </div>
              <div className="flex items-center gap-2">
                <DownloadButton
                  label="SVG"
                  href="/brand/pulsewatch-mark.svg"
                  filename="pulsewatch-mark.svg"
                />
                <DownloadButton
                  label="JPG"
                  href="/brand/pulsewatch-icon-dark.jpg"
                  filename="pulsewatch-icon-dark.jpg"
                />
              </div>
            </div>
          </div>

          {/* Light Emblem Mark */}
          <div className="ops-panel overflow-hidden flex flex-col">
            <div className="h-44 bg-[#F1F5F9] flex items-center justify-center p-6 border-b border-white/[0.08]">
              <img
                src="/brand/pulsewatch-mark-light.svg"
                alt="PulseWatch light icon mark"
                referrerPolicy="no-referrer"
                className="w-28 h-28"
              />
            </div>
            <div className="p-4 space-y-3 flex-1 flex flex-col justify-between">
              <div>
                <div className="text-sm font-semibold text-white">Emblem Mark (Light)</div>
                <div className="text-xs text-[#64748B]">Light cards, PDFs &amp; email</div>
              </div>
              <div className="flex items-center gap-2">
                <DownloadButton
                  label="SVG"
                  href="/brand/pulsewatch-mark-light.svg"
                  filename="pulsewatch-mark-light.svg"
                />
              </div>
            </div>
          </div>

          {/* Mono White */}
          <div className="ops-panel overflow-hidden flex flex-col">
            <div className="h-44 bg-[#000000] flex items-center justify-center p-6 border-b border-white/[0.08]">
              <img
                src="/brand/pulsewatch-mono-white.svg"
                alt="PulseWatch white monochrome mark"
                referrerPolicy="no-referrer"
                className="w-24 h-24"
              />
            </div>
            <div className="p-4 space-y-3 flex-1 flex flex-col justify-between">
              <div>
                <div className="text-sm font-semibold text-white">Mono White</div>
                <div className="text-xs text-[#64748B]">Dark stamps &amp; watermarks</div>
              </div>
              <div className="flex items-center gap-2">
                <DownloadButton
                  label="SVG"
                  href="/brand/pulsewatch-mono-white.svg"
                  filename="pulsewatch-mono-white.svg"
                />
                <DownloadButton
                  label="JPG"
                  href="/brand/pulsewatch-icon-mono.jpg"
                  filename="pulsewatch-icon-mono.jpg"
                />
              </div>
            </div>
          </div>

          {/* Mono Dark + Favicon check */}
          <div className="ops-panel overflow-hidden flex flex-col">
            <div className="h-44 bg-[#FFFFFF] flex items-center justify-center p-6 border-b border-white/[0.08]">
              <img
                src="/brand/pulsewatch-mono-dark.svg"
                alt="PulseWatch dark monochrome mark"
                referrerPolicy="no-referrer"
                className="w-24 h-24"
              />
            </div>
            <div className="p-4 space-y-3 flex-1 flex flex-col justify-between">
              <div>
                <div className="text-sm font-semibold text-white">Mono Ink</div>
                <div className="text-xs text-[#64748B]">Print, invoices &amp; light stamps</div>
              </div>
              <div className="flex items-center gap-2">
                <DownloadButton
                  label="SVG"
                  href="/brand/pulsewatch-mono-dark.svg"
                  filename="pulsewatch-mono-dark.svg"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Browser Favicon Scale Preview */}
        <div className="ops-panel p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-5">
            <div className="flex items-end gap-4">
              <div className="flex flex-col items-center gap-1.5">
                <img
                  src="/brand/favicon.svg"
                  alt="PulseWatch favicon at 16px"
                  referrerPolicy="no-referrer"
                  className="w-4 h-4"
                />
                <span className="text-[10px] font-mono text-[#64748B]">16px</span>
              </div>
              <div className="flex flex-col items-center gap-1.5">
                <img
                  src="/brand/favicon.svg"
                  alt="PulseWatch favicon at 32px"
                  referrerPolicy="no-referrer"
                  className="w-8 h-8"
                />
                <span className="text-[10px] font-mono text-[#64748B]">32px</span>
              </div>
              <div className="flex flex-col items-center gap-1.5">
                <img
                  src="/brand/favicon.svg"
                  alt="PulseWatch favicon at 48px"
                  referrerPolicy="no-referrer"
                  className="w-12 h-12"
                />
                <span className="text-[10px] font-mono text-[#64748B]">48px</span>
              </div>
            </div>
            <div className="h-10 w-px bg-white/[0.08] hidden sm:block" />
            <div>
              <div className="text-sm font-semibold text-white">Active SVG Favicon</div>
              <div className="text-xs text-[#94A3B8]">
                Served at <span className="font-mono text-[#CBD5E1]">/brand/favicon.svg</span> — sharp on retina and standard displays.
              </div>
            </div>
          </div>
          <DownloadButton
            label="Download favicon.svg"
            href="/brand/favicon.svg"
            filename="favicon.svg"
          />
        </div>
      </section>

      {/* Section 4: Ready-to-Paste Snippets */}
      <section className="space-y-4">
        <div className="flex items-center gap-2">
          <ImageIcon className="w-4 h-4 text-[#3B82F6]" />
          <h2 className="font-display text-lg font-semibold text-white">
            GitHub README &amp; HTML Snippets
          </h2>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="ops-panel p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-sm font-semibold text-white">Adaptive Dark/Light README Logo</div>
                <div className="text-xs text-[#64748B]">Auto-switches with viewer&apos;s GitHub theme</div>
              </div>
              <button
                type="button"
                onClick={() => handleCopy('readme-picture', README_PICTURE_HTML)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[#141923] hover:bg-[#1E2634] border border-white/[0.1] text-[#E2E8F0] transition-colors"
              >
                {copiedKey === 'readme-picture' ? (
                  <Check className="w-3.5 h-3.5 text-[#22C55E]" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                {copiedKey === 'readme-picture' ? 'Copied' : 'Copy'}
              </button>
            </div>
            <pre className="p-3.5 rounded-lg bg-[#05070A] border border-white/[0.06] text-[11px] leading-relaxed font-mono text-[#CBD5E1] overflow-x-auto">
              <code>{README_PICTURE_HTML}</code>
            </pre>
          </div>

          <div className="ops-panel p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-sm font-semibold text-white">Website &lt;head&gt; Meta Tags</div>
                <div className="text-xs text-[#64748B]">Favicon, Apple touch icon, and social cards</div>
              </div>
              <button
                type="button"
                onClick={() => handleCopy('head-meta', FAVICON_HTML)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[#141923] hover:bg-[#1E2634] border border-white/[0.1] text-[#E2E8F0] transition-colors"
              >
                {copiedKey === 'head-meta' ? (
                  <Check className="w-3.5 h-3.5 text-[#22C55E]" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                {copiedKey === 'head-meta' ? 'Copied' : 'Copy'}
              </button>
            </div>
            <pre className="p-3.5 rounded-lg bg-[#05070A] border border-white/[0.06] text-[11px] leading-relaxed font-mono text-[#CBD5E1] overflow-x-auto">
              <code>{FAVICON_HTML}</code>
            </pre>
          </div>
        </div>
      </section>

      {/* Section 5: Color Palette */}
      <section className="space-y-4">
        <div className="flex items-center gap-2">
          <Palette className="w-4 h-4 text-[#22C55E]" />
          <h2 className="font-display text-lg font-semibold text-white">Brand Palette</h2>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5">
          {COLOR_SWATCHES.map((swatch) => (
            <button
              key={swatch.hex}
              type="button"
              onClick={() => handleCopy(swatch.hex, swatch.hex)}
              className="ops-panel p-3 text-left hover:border-white/[0.2] transition-colors group"
            >
              <div
                className={`h-14 w-full rounded-lg border ${swatch.bgClass} ${swatch.borderClass} mb-3`}
              />
              <div className="flex items-center justify-between gap-1">
                <span className="text-xs font-mono font-medium text-white">{swatch.hex}</span>
                {copiedKey === swatch.hex ? (
                  <Check className="w-3 h-3 text-[#22C55E]" />
                ) : (
                  <Copy className="w-3 h-3 text-[#64748B] opacity-0 group-hover:opacity-100 transition-opacity" />
                )}
              </div>
              <div className="text-xs font-medium text-[#E2E8F0] mt-0.5 truncate">{swatch.name}</div>
              <div className="text-[11px] text-[#64748B] mt-0.5 line-clamp-2">{swatch.usage}</div>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
