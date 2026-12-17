# Điều Phối Podman (:7729) & Kiến Trúc Build Từ Mã Nguồn

> Cài đặt & biên dịch từ mã nguồn chỉ với 1 dòng lệnh HTTPS:
> `curl -fsSL https://raw.githubusercontent.com/toiyeuyuriiiiionlinejudge/tyyoj-installer/main/install.sh | bash -s -- --mode source`

TYYOJ sử dụng kiến trúc container **Podman rootless** cho cả môi trường vận hành chính thức, Live IDE cô lập và container `tyyoj-cloudflared` — tuyệt đối không phụ thuộc Docker.

> Để xem hướng dẫn chi tiết triển khai máy chủ thực tế (`.env.production`, đổi thương hiệu, SEO và sao lưu), xem [Hướng dẫn Triển khai Production](../PRODUCTION_SETUP.md) và [Tham chiếu `.env.production`, Thương hiệu & SEO](env-branding-seo.md).

---

## 1. Cổng Ingress Mặc Định `7729`

Mọi lưu lượng HTTP/WebSocket hợp nhất sau cổng Nginx **`7729`**:

| Môi trường | URL Ingress | Compose / Script | Cơ sở dữ liệu | Redis DB |
|---|---|---|---|---|
| Sản xuất (Podman) | `http://localhost:7729/` | `podman/podman-compose.prod.yml` / `scripts/deploy_prod_port7729.sh` | `tyyoj` | `0` |
| Phát triển cục bộ | `http://localhost:7729/` | `scripts/deploy_port7729.sh` | `tyyoj` | `0` |
| Kiểm thử cô lập CI | `http://127.0.0.1:17729/` | `cargo test` & `npm test` | `tyyoj_test` | `1` |

> **Mã nguồn vs. Product:** Tài liệu này hướng dẫn triển khai từ mã nguồn bằng `tyyoj-infra` + `tyyoj-src`. Nếu cài bản Product dựng sẵn Rust trên GHCR, hãy xem `tyyoj-docs` và `tyyoj`.

---

## 2. Triển Khai Sản Xuất Bằng Podman Compose

Thực hiện [hướng dẫn production](../PRODUCTION_SETUP.md) từ tài khoản triển khai. Tạo `.env.production` một lần. Script kiểm tra cấu hình, build frontend, chuẩn bị mạng và volume, chạy migration và seed trước khi mở ingress. Chạy trực tiếp `podman-compose up` bỏ qua các bước bootstrap của script.

### Thành Phần Chính
- **`nginx` (`tyyoj-nginx-prod`)**: Lắng nghe `127.0.0.1:${TYYOJ_HTTP_PORT:-7729}:7729`, bật CSP `script-src 'self'`, phục vụ tệp tĩnh nén sẵn `.gz` tại `/assets/` (`gzip_static on`), `/docs/`, đồng thời proxy HTML SSR, `/branding/`, `/robots.txt`, `/sitemap.xml`, `/site.webmanifest` và `/api/` qua `backend_api`.
- **`tyyoj-backend-prod`**: Kết nối nội bộ PostgreSQL (`tyyoj_pg_data`) & Redis (`tyyoj_redis_data`), nén phản hồi HTTP bằng Brotli/Gzip, nhúng sẵn dữ liệu khởi tạo SSR ẩn danh (`<script id="tyyoj-ssr-data" type="application/json">`) kèm preload theo Vite manifest, đệm Redis danh mục công khai và tự xóa cache khi có thay đổi; gắn volume `tyyoj_problems_data:/var/problems`, `tyyoj_media_data:/var/lib/tyyoj/media`, `tyyoj_avatars_data:/var/lib/tyyoj/media/avatars`, `tyyoj_cloudflared_data:/var/lib/tyyoj/cloudflared`, chạy với `TYYOJ_ENV=production`.
- **`tyyoj-ide-runner-<name>` (Container Quản Trị 1-1)**: Tạo động qua **Quản trị → Máy chấm & IDE Runners** (`0` mặc định khi mới cài), chạy trên mạng cô lập nội bộ `tyyoj-ide-net` (`internal: true`, `cap_drop: [ALL]`, `no-new-privileges: true`) với giới hạn tài nguyên riêng, cân bằng tải ít tải nhất + xoay vòng và tự chuyển dự phòng.
- **`tyyoj-judge-<name>` (Container Quản Trị 1-1)**: Tạo động từng máy chấm qua **Quản trị → Máy chấm & Ngôn ngữ** (`0` mặc định khi mới cài), cô lập bằng POSIX `rlimit`/`prlimit`, `wait4`, giới hạn CPU/RAM/PIDs tùy chỉnh và mount `problems_data:/var/problems:ro`. Được bảo toàn và tự động đồng bộ image mới khi chạy `./update.sh`.
- `tyyoj-realtime-prod` và `tyyoj-media-prod` chạy Node.js. `tyyoj-docs-prod` dùng Nginx tĩnh. Ingress phục vụ `/docs/` từ thư mục `tyyoj-docs/docs` gắn chỉ đọc.

---

## 3. Systemd và Compose

Dùng [dịch vụ tyyoj-stack](../operations/auto-startup.md) ở chế độ `prod` sau lần triển khai đầu tiên. Các Quadlet riêng thiếu IDE runner và dùng cùng cổng với Compose. Chỉ chạy một bộ điều phối trên mỗi máy.

---

## 4. Lược Đồ Database & Kiểm Chứng Chuẩn

Các bản cài đặt mới áp dụng duy nhất một bản migration hợp nhất (`001_initial_schema.sql`) và tự động seed tài khoản `owner` + ngôn ngữ lập trình mặc định.

Chạy các cổng kiểm tra không cảnh báo trước khi phát hành:
- Rust (`tyyoj-shared`, `tyyoj-backend`, `tyyoj-judge`): `cargo test`, `cargo clippy --all-targets --all-features -- -D warnings`, `RUSTDOCFLAGS="-D warnings" cargo doc --no-deps`
- Frontend (`tyyoj-frontend`): `npx tsc --noEmit`, `npx eslint . --max-warnings=0`, `npm test`, `npm run build`

Dùng `./scripts/deploy_prod_port7729.sh` trong `tyyoj-infra` cho lần build từ mã nguồn đầu tiên, hoặc `./tyyoj-src/update.sh` (và `./scripts/update_prod.sh`) khi nâng cấp. Đọc kỹ [Hướng dẫn Triển khai Production](../PRODUCTION_SETUP.md) trước khi khôi phục dữ liệu.
