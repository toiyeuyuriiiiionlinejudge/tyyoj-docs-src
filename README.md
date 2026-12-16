# tyyoj-docs-src

Dedicated **Build-From-Source** Offline Technical Documentation Portal for **Toi Yêu Yuri Online Judge (`TYYOJ`)** (`tyyoj-src`).

> 🚀 **Want fast production installation without compiling Rust?** See the **Prebuilt Product Guide**:
> - Docs Repo: [**`tyyoj-docs`**](https://github.com/toiyeuyuriiiiionlinejudge/tyyoj-docs)
> - Product Repo: [**`tyyoj`**](https://github.com/toiyeuyuriiiiionlinejudge/tyyoj)

Start with the [build-from-source setup guide](docs/PRODUCTION_SETUP.md) or [hướng dẫn biên dịch từ mã nguồn](docs/vi/PRODUCTION_SETUP.md).

- **Portal URL**: Served locally behind Nginx at `http://localhost:7729/docs/` and behind Cloudflare Tunnel / TLS at `https://your-domain.example/docs/`.
- **Zero External CDNs**: Docsify core scripts, themes, and all PrismJS language grammars are bundled locally under `docs/vendor/`.
- **Bilingual Coverage (`en` + `vi`)**: Full parity across English (`docs/`) and Vietnamese (`docs/vi/`), covering Rust + Node source builds, initial PostgreSQL schema (`001_initial_schema.sql`), immutable 64-char `{type}id` entity IDs, Podman Port `7729` deployment, Cloudflared Tunnel provisioning, and automated least-privilege container backups (`tyyoj-backup-prod`).
