# Toi Yêu Yuri Online Judge (TYYOJ) Documentation

Welcome to the **Build-From-Source** technical documentation (`tyyoj-docs-src`) for **Toi Yêu Yuri Online Judge (`TYYOJ`)**.

> **[!TIP]** **Prefer prebuilt Rust images from GitHub Actions?** Follow the [**Prebuilt Product Docs (`tyyoj-docs`)**](https://github.com/toiyeuyuriiiiionlinejudge/tyyoj-docs) and [**Product Repo (`tyyoj`)**](https://github.com/toiyeuyuriiiiionlinejudge/tyyoj) — zero Cargo/Rust installation needed on the target host.

### One-Line Build-From-Source Installer (`curl`)

```bash
curl -fsSL https://raw.githubusercontent.com/toiyeuyuriiiiionlinejudge/tyyoj-installer/main/install.sh | bash -s -- --mode source
```

TYYOJ is a production-grade, distributed, high-performance competitive programming platform and online judge designed for informatics olympiads, university contests, and high-load algorithmic training.

---

## Key Highlights

- **Multi-Repository Architecture**: Unbounded, optimally partitioned workspace across 9 modular repositories.
- **Rust Backend & Sandboxed Judge**: High-concurrency asynchronous runtime powered by Tokio, Axum, SQLx, and Linux `ptrace`/cgroups sandbox.
- **Instant Memory Limit Enforcement (`MLE`)**: Real-time kernel accounting (`wait4` `ru_maxrss` and `/proc/<pid>/status` `VmHWM`/`VmPeak`) with instant `SIGKILL` on exceeding limits.
- **Standard Competitive Programming Compilers**: Strict support for C++14, C11, Free Pascal, Python 3, and Java with exact competitive compiler flags and stack expansion.
- **Zero External CDNs**: 100% locally bundled frontend, KaTeX & lazy-loaded MathJax SVG typesetting, and documentation assets.
- **Podman-First Infrastructure**: Rootless container orchestration, systemd auto-startup & Quadlet integration, customizable 2-line Navbar branding, one-command `./tyyoj-src/update.sh` upgrades, and automated database backups.

---

## Quick Navigation

- [Production Setup Guide](PRODUCTION_SETUP.md)
- [`.env.production` Reference, Branding & SEO](site/env-branding-seo.md)
- [Full-System Auto-Startup & Reboot Recovery](operations/auto-startup.md)
- [Podman Orchestration (:7729) & Test Isolation](site/deployment.md)
- [Cloudflared Tunnel (Web UI)](site/cloudflared.md)

---

## Lineage and Acknowledgements

TYYOJ is proudly inspired by and evolved from the heritage of **VNOI Online Judge** and the open-source **DMOJ** ecosystem. See [Credits & Lineage](about/CREDITS.md) for full attribution.
