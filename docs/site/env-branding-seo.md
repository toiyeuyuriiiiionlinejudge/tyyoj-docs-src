# `.env.production` Reference, Custom Branding & SEO Guide

TYYOJ centralizes platform networking, visual branding, search engine optimization, feature toggles, gameplay limits, secrets, and backup scheduling in one single file: `.env.production`.

---

## 1. Complete `.env.production` Reference

### Domain, HTTPS, Ports & Ingress

| Variable | Default | Purpose |
|---|---|---|
| `TYYOJ_PUBLIC_DOMAIN` | `127.0.0.1:7729` | Primary public hostname (or host:port) used for canonical URLs, sitemaps, and CORS |
| `TYYOJ_PUBLIC_SCHEME` | `https` *(or `http` for localhost)* | Scheme prepended when `TYYOJ_PUBLIC_BASE_URL` is unset |
| `TYYOJ_PUBLIC_BASE_URL` | *auto-derived* | Explicit canonical origin override (e.g. `https://oj.example.com`) |
| `TYYOJ_HTTP_PORT` | `7729` | Host HTTP port exposed by Nginx ingress |
| `TYYOJ_BRIDGE_PORT` | `9999` | Host TCP bridge port for remote judges |
| `TYYOJ_TRUST_PROXY` | `true` | Honor `X-Forwarded-*` headers from upstream reverse proxy / tunnel |
| `TYYOJ_ALLOWED_ORIGINS` | `${TYYOJ_PUBLIC_BASE_URL}` | Comma-separated CORS origin allowlist |

### Site Branding & Identity

| Variable | Default | Purpose |
|---|---|---|
| `TYYOJ_ENV_LOCK_BRANDING` | `false` | When `true`, `.env.production` overwrites branding & SEO keys at every boot and locks `/admin` branding controls read-only |
| `TYYOJ_SITE_NAME` | `Toi Yêu Yuri Online Judge` | Full platform name shown in HTML `<title>`, PDFs, WebAuthn, and UI banners |
| `TYYOJ_SITE_SHORT_NAME` | `TYYOJ` | Compact brand name in manifest and title suffixes |
| `TYYOJ_NAVBAR_TITLE` | `TYYOJ` | Line 1 brand title in Navbar & Footer (falls back to `TYYOJ_SITE_SHORT_NAME`; preserves exact casing) |
| `TYYOJ_NAVBAR_SUBTITLE` | `Online Judge` | Line 2 brand subtitle in Navbar & Footer (set `""` or clear in Admin to hide Line 2 and vertically center Line 1) |
| `TYYOJ_SITE_TAGLINE` | *default tagline* | Hero & title tagline |
| `TYYOJ_SITE_DESCRIPTION` | *120–160 char default* | Default meta description across public pages & manifest |
| `TYYOJ_SITE_KEYWORDS` | `online judge,...` | Comma-separated default `<meta name="keywords">` |
| `TYYOJ_SITE_LOGO_URL` | `/logo.webp` | Primary logo URL or `/branding/logo.webp` |
| `TYYOJ_SITE_FAVICON_URL` | `/favicon.ico` | Browser favicon path |
| `TYYOJ_SITE_OG_IMAGE_URL` | `/og-image.png` | OpenGraph social preview banner (`1200x630`) |
| `TYYOJ_SITE_THEME_COLOR` | `#ec4899` | Browser chrome theme color (`#RRGGBB`) & PWA manifest color |
| `TYYOJ_DEFAULT_LOCALE` | `vi` | Initial UI/SSR HTML `lang` (`vi` or `en`) for new visitors |
| `TYYOJ_DEFAULT_THEME` | `system` | Initial UI color mode (`light`, `dark`, or `system`) |
| `TYYOJ_DEFAULT_MATH_ENGINE` | `katex` | Default math renderer for guests & new users (`katex`, `mathjax`, or `svg`) |
| `TYYOJ_MEDIA_MATH_ENGINE` | `mathjax` | Server-side SVG renderer used by `tyyoj-media` at `/math` (`mathjax`, `katex`, or `auto`) |
| `TYYOJ_FOOTER_TEXT` | `© 2026 Toi Yêu Yuri Online Judge (TYYOJ)` | Copyright/attribution line in global footer |
| `TYYOJ_CONTACT_EMAIL` | *(empty)* | Optional public contact `mailto:` address shown in footer |
| `TYYOJ_GITHUB_URL` | Org URL | Optional repository/community link in footer |
| `TYYOJ_DISCORD_URL` | *(empty)* | Optional Discord invite link |

### SEO & Search Console

| Variable | Default | Purpose |
|---|---|---|
| `TYYOJ_SEO_ALLOW_INDEXING` | `true` | `true`: emit `Allow: /` + `Sitemap:` in `/robots.txt` and `index, follow`. `false`: emit `Disallow: /` + `noindex, nofollow` |
| `TYYOJ_SEO_GOOGLE_VERIFICATION` | *(empty)* | Token for `<meta name="google-site-verification" ...>` |
| `TYYOJ_SEO_BING_VERIFICATION` | *(empty)* | Token for `<meta name="msvalidate.01" ...>` |
| `TYYOJ_SEO_TWITTER_HANDLE` | *(empty)* | Optional `@handle` emitted in `twitter:site` |
| `TYYOJ_SEO_SITEMAP_CACHE_SECS` | `300` | In-memory cache TTL in seconds (`30`–`86400`) for `/sitemap.xml` |

### Feature Toggles, Quotas & Gameplay Defaults

- **Feature Flags (`true` / `false`):** `TYYOJ_FEATURE_REGISTRATION`, `TYYOJ_FEATURE_PVP`, `TYYOJ_FEATURE_CHAT`, `TYYOJ_FEATURE_CHECKIN`, `TYYOJ_FEATURE_LIVE_IDE`, `TYYOJ_FEATURE_PUBLIC_MEDIA`, `TYYOJ_FEATURE_DOCS`, `TYYOJ_FEATURE_LEADERBOARD`, `TYYOJ_FEATURE_BLOG`.
- **Media & Chat Limits:** `TYYOJ_MEDIA_VERIFIED_QUOTA_MB` (`50`), `TYYOJ_MEDIA_MAX_UPLOAD_MB` (`20`), `TYYOJ_CHAT_MAX_MESSAGE_LEN` (`4000`), `TYYOJ_CHAT_RATE_LIMIT_COUNT` (`5`), `TYYOJ_CHAT_RATE_LIMIT_WINDOW_SECS` (`5`).
- **PvP & Check-In:** `TYYOJ_PVP_STAKE_POINTS` (`20`), `TYYOJ_PVP_DRAW_PENALTY_POINTS` (`5`), `TYYOJ_PVP_DURATION_SECS` (`3600`), `TYYOJ_PVP_DISCONNECT_GRACE_SECS` (`300`), `TYYOJ_PVP_WRONG_SUB_PENALTY_SECS` (`300`), `TYYOJ_PVP_READY_CHECK_SECS` (`15`), `TYYOJ_PVP_READY_PENALTY_BASE_SECS` (`15`), `TYYOJ_PVP_READY_PENALTY_MAX_SECS` (`86400`), `TYYOJ_CHECKIN_REWARDS_7D` (`10,15,20,25,30,40,60`).

### Security Secrets & Backup Schedule

- **Security Secrets & Backup:**
  - `TYYOJ_PG_PASSWORD`, `TYYOJ_REDIS_PASSWORD`, `TYYOJ_JWT_SECRET`, `TYYOJ_BRIDGE_SECRET`, `TYYOJ_CAMO_KEY`, `TYYOJ_INTERNAL_BROADCAST_SECRET`, `IDE_RUNNER_SECRET`, `TYYOJ_CLOUDFLARED_ENCRYPTION_KEY`.
- **Initial Owner:** `TYYOJ_OWNER_USERNAME`, `TYYOJ_OWNER_EMAIL`, `TYYOJ_OWNER_PASSWORD`.
- **Chunked Uploads:** `TYYOJ_UPLOAD_TMP_DIR` (`/tmp/tyyoj_uploads`), `TYYOJ_UPLOAD_MAX_CONCURRENCY` (`6`, clamped `1`–`8`), `TYYOJ_UPLOAD_SESSION_TTL_HOURS` (`6`, clamped `1`–`72`).
- **Operations & Backups:** `TZ` (`Asia/Ho_Chi_Minh`), `TYYOJ_BACKUP_SCHEDULE_HOUR` (`3`), `TYYOJ_BACKUP_SCHEDULE_MINUTE` (`0`), `TYYOJ_BACKUP_RETENTION_DAYS` (`7`), `TYYOJ_BACKUP_HOST_DIR`, `TYYOJ_ENABLE_AUTOSTART` (`true`).

---

## 5. Seasonal Holiday Effects & Built-In Lunar Calendar

- **Zero External APIs:** `holidayDetector` embeds a self-contained Solar + Vietnamese Astronomical Lunar Calendar converter (`GMT+7`) supporting 10 holidays (`Tết Nguyên Đán`, `Tết Nguyên Tiêu`, `Tết Trung Thu`, `30/04–01/05`, `02/09`, `20/11`, `New Year`, `Valentine`, `Halloween`, `Christmas`).
- **Lazy Canvas & User Control:** The Canvas particle layer is strictly lazy-loaded ONLY on active holiday dates or when previewed in `/settings` → **Appearance** (persisted via `holiday_effects_enabled` and paused automatically on hidden tabs or `prefers-reduced-motion`). Prebuilt stacks track `:latest` GHCR images automatically.

---

## 2. Custom Branding Workflow (`.env.production` vs `/admin`)

1. **First-Boot Seeding (`TYYOJ_ENV_LOCK_BRANDING=false`, default):**
   - On first start, `.env.production` populates branding, SEO, and feature keys in PostgreSQL (`misc_config`).
   - Afterwards, `owner` and `super_admin` administrators can upload custom **Logo**, **Favicon**, and **OpenGraph (`1200x630`)** images directly under `/admin` → **Branding & SEO** (`PUT /api/v2/admin/branding` and `POST /api/v2/admin/branding/upload`), and customize the **2-line Navbar brand** (`navbar_title` + optional `navbar_subtitle` with live preview; clearing Line 2 hides it and vertically centers Line 1 across Navbar, Footer, and `/docs/`).
   - Uploaded favicons are resized locally into `favicon.ico` (`16x16` + `32x32`), `favicon-32.png`, `apple-touch-icon.png` (`180x180`), `icon-192.png`, and `icon-512.png`, served from persistent storage at `/branding/*` with content-hashed cache busting.
   - Changes persist across redeploys and synchronize live across the React SPA, Olympiad PDF exports, WebAuthn prompts, `/site.webmanifest`, and `/docs/`.
2. **Infrastructure-Locked Mode (`TYYOJ_ENV_LOCK_BRANDING=true`):**
   - Forces `.env.production` values on every startup and blocks UI/API branding writes (`403 BRANDING_LOCKED_BY_ENV`) for GitOps-managed deployments.

---

## 3. SEO, SSR Meta Injection & Search Console

- **Zero-JS Crawler Readiness:** Nginx routes HTML page requests, `/robots.txt`, `/sitemap.xml`, `/site.webmanifest`, `/favicon.ico`, and `/branding/*` through `tyyoj-backend`, which injects route-specific `<title>`, `<meta name="description">`, `<link rel="canonical">`, `hreflang` alternates (`vi`, `en`, `x-default`), OpenGraph/Twitter Card tags, and Schema.org JSON-LD (`WebSite`, `Organization`, `LearningResource`, `Event`, `BlogPosting`, `ProfilePage`, `BreadcrumbList`).
- **Privacy Guard:** `/admin*`, `/login`, `/register`, `/settings`, `/chat*`, `/media`, `/pvp/match/*`, `/submission/*`, and non-public/missing items automatically emit `noindex, nofollow`.
- **Search Console Verification:** Set `TYYOJ_SEO_GOOGLE_VERIFICATION` or `TYYOJ_SEO_BING_VERIFICATION` (either in `.env.production` or `/admin` → **Branding & SEO**), verify your property in Google Search Console, and submit `${TYYOJ_PUBLIC_BASE_URL}/sitemap.xml`.

---

## 4. Math Rendering Engines (KaTeX, MathJax & Server Vector SVG)

- **Three User-Selectable Engines (`/settings` & `/admin`):**
  1. **Browser — Fast (`katex`, default):** Zero-overhead instant client rendering; MathJax chunks are never downloaded unless needed.
  2. **Browser — Full LaTeX (`mathjax`):** Lazy-loaded offline `mathjax-full` SVG renderer supporting extended math & science packages (`base`, `ams`, `boldsymbol`, `cancel`, `color`, `configmacros`, `mathtools`, `newcommand`, `physics`, `mhchem`) with per-formula `\newcommand` isolation and strict macro sanitization.
  3. **Server — Vector SVG (`svg` / `mathoid`):** Renders formulas via `tyyoj-media` (`GET /math` or `/api/media/math/svg`) controlled by `TYYOJ_MEDIA_MATH_ENGINE` (`mathjax`, `katex`, or `auto` fallback) and cached cleanly in Redis.
- **Supported Math Delimiters:** `$...$`, `$$...$$`, `\(...\)`, and `\[...\]` work uniformly across all three renderers without altering code spans or fenced code blocks.
- **Olympiad A4 PDF Export:** Problem and Contest PDF buttons include an explicit math engine selector (`Auto`, `KaTeX`, `MathJax`) that pre-renders MathJax formulas into crisp theme-neutral vector SVGs prior to print layout.
