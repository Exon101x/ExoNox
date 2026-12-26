# Status Badges & Brand Kit

PulseWatch includes both a customizable live SVG status badge endpoint (`/api/badge`) and a full brand asset kit under `public/brand/` (browseable at `/brand`).

## Live Status Badges

Embed live uptime badges inside READMEs, docs, or marketing pages using `/api/badge`:

```markdown
![API Status](https://your-pulsewatch-host/api/badge?slug=demo&metric=uptime30d&style=flat&theme=dark&dot=1)
```

For the complete query parameter table (`slug`, `monitor`, `metric`, `style`, `theme`, `color`, `dot`, `label`), see [API Reference](./api-reference.md#get-apibadge). You can also generate snippets interactively inside **Status Studio**.

## Brand Kit Assets (`public/brand/`)

Visit **`/brand`** in the running app to preview, download, and copy snippets for all brand assets.

| File | Format | Best Used For |
| --- | --- | --- |
| `favicon.svg` | SVG (32×32) | Browser tab icon, header/footer mark |
| `pulsewatch-mark.svg` | SVG (512×512) | Dark app emblem, crisp scalable icon |
| `pulsewatch-mark-light.svg` | SVG (512×512) | Light cards, emails, and PDFs |
| `pulsewatch-mono-white.svg` | SVG (512×512) | Single-color white stamp on dark backgrounds |
| `pulsewatch-mono-dark.svg` | SVG (512×512) | Single-color ink stamp on light/print surfaces |
| `pulsewatch-lockup-dark.svg` | SVG (460×112) | Horizontal logo for dark UI and GitHub dark mode |
| `pulsewatch-lockup-light.svg` | SVG (460×112) | Horizontal logo for light docs and GitHub light mode |
| `pulsewatch-repo-banner.svg` | SVG (1280×640) | Scalable vector GitHub repo & social banner |
| `pulsewatch-repo-banner.jpg` | JPG (16:9) | OpenGraph (`og:image`), Twitter cards, README header |
| `pulsewatch-icon-dark.jpg` | JPG (1:1) | Apple touch icon, social avatars |
| `pulsewatch-icon-mono.jpg` | JPG (1:1) | Monochrome raster avatar |
| `pulsewatch-logo-dark.jpg` | JPG (16:9) | High-res raster dark lockup |
| `pulsewatch-logo-light.jpg` | JPG (16:9) | High-res raster light lockup |

## Brand Color Palette

| Token | Hex | Usage |
| --- | --- | --- |
| Obsidian Canvas | `#07090D` | Primary dark background |
| Elevated Surface | `#0E1219` | Cards, panels, console chrome |
| Pulse Blue | `#2563EB` | Primary actions and active state |
| Electric Blue | `#3B82F6` | Waveform start and focus rings |
| Operational Emerald | `#22C55E` | Healthy uptime and pulse peak |
| Frost Ink | `#F8FAFC` | Primary text on dark surfaces |

## Adaptive GitHub README Logo

```html
<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./public/brand/pulsewatch-lockup-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="./public/brand/pulsewatch-lockup-light.svg" />
    <img alt="PulseWatch" src="./public/brand/pulsewatch-lockup-dark.svg" width="280" />
  </picture>
</p>
```
