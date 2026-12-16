# Điều Phối Podman (:7729), Phát Triển & Cô Lập Kiểm Thử

> Khi nâng cấp từ 019, trước hết hãy xem [UID đề bài, URL và quyền dự thi](/vi/site/problem-identity.md).

TYYOJ sử dụng kiến trúc container **Podman rootless** cho cả môi trường vận hành chính thức, Live IDE cô lập, container `tyyoj-cloudflared` và bộ kiểm thử tự động — tuyệt đối không phụ thuộc Docker.

> Để xem hướng dẫn chi tiết triển khai máy chủ thực tế (sizing, secrets, reverse proxy TLS, máy chấm từ xa và sao lưu), xem [Hướng dẫn Triển khai Production](../PRODUCTION_SETUP.md).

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
- **`nginx` (`tyyoj-nginx-prod`)**: Lắng nghe `127.0.0.1:7729:7729`, giữ nguyên `$http_host`, bật CSP `script-src 'self'`, phục vụ trực tiếp `/docs/`, `/static/`, `/logo.webp` và cache phản hồi KaTeX/Camo.
- **`tyyoj-backend-prod`**: Kết nối nội bộ PostgreSQL (`tyyoj_pg_data`) & Redis (`tyyoj_redis_data`), gắn volume `tyyoj_problems_data:/var/problems`, `tyyoj_media_data:/var/lib/tyyoj/media`, `tyyoj_avatars_data:/var/lib/tyyoj/media/avatars`, `tyyoj_cloudflared_data:/var/lib/tyyoj/cloudflared`, chạy với `TYYOJ_ENV=production`.
- **`tyyoj-ide-runner-prod`**: Dịch vụ HTTP Live IDE độc lập không đặc quyền (`cổng 8090`) trên mạng cô lập nội bộ `tyyoj-ide-net` (`internal: true`, `cap_drop: [ALL]`, `no-new-privileges: true`, `/work` `tmpfs`), xác thực bằng `IDE_RUNNER_SECRET` và không có truy cập mạng ngoài.
- **`tyyoj-judge-prod`**: Cô lập biên dịch/chấm bài bằng POSIX `rlimit`/`prlimit`, process group, đo RSS qua `/proc/<pid>/status`, `wait4` và gắn chung volume dữ liệu test `problems_data:/var/problems:ro,Z`.
- `tyyoj-realtime-prod` và `tyyoj-media-prod` chạy Node.js. `tyyoj-docs-prod` dùng Nginx tĩnh. Ingress phục vụ `/docs/` từ thư mục `tyyoj-docs/docs` gắn chỉ đọc.

---

## 3. Systemd và Compose

Dùng [dịch vụ tyyoj-stack](../operations/auto-startup.md) ở chế độ `prod` sau lần triển khai đầu tiên. Các Quadlet riêng thiếu IDE runner và dùng cùng cổng với Compose. Chỉ chạy một bộ điều phối trên mỗi máy.

---

## 4. Cô Lập Dữ Liệu Sản Xuất Tuyệt Đối Khi Kiểm Thử

Các kịch bản kiểm thử tự động **không bao giờ** chạy trực tiếp lên cơ sở dữ liệu sản xuất `tyyoj` hay thư mục `/var/*`:

1. **Hàng rào bảo vệ nhiều lớp :**
   - Lập tức hủy với mã thoát `1` nếu `TYYOJ_ENV=production` hoặc `NODE_ENV=production`.
   - Lập tức hủy nếu `TYYOJ_DATABASE_URL` / `DATABASE_URL` trỏ tới bất kỳ database nào khác `tyyoj_test`.
   - Kiểm tra `GET $TYYOJ_BASE_URL/api/health` và tự hủy nếu máy chủ phản hồi `"environment": "production"`.
   - Bản thân `tyyoj-backend` từ chối khởi động nếu `TYYOJ_ENV=test` nhưng chuỗi kết nối trỏ về database `tyyoj`.
2. **Môi trường kiểm thử cô lập (môi trường phát triển riêng):**
   - Tạo mới hoàn toàn database tạm `tyyoj_test`, xóa sạch chỉ Redis DB `1` (`redis-cli -n 1 FLUSHDB`), tạo thư mục tạm `/tmp/tyyoj_test_*`, khởi chạy Nginx cô lập trên cổng `17729` (backend `:18000`, bridge `:19999`, realtime `:13000`, media `:18081`, container test `tyyoj-cloudflared-test`), chạy toàn bộ các suite kiểm thử và dọn sạch khi kết thúc.
   - Tệp compose cô lập toàn phần bằng Podman nằm tại tài nguyên container tách biệt (`pg_test_data`, `redis_test_data`, `problems_test_data`, `media_test_data`, `cloudflared_test_data`).

---

## 5. Chuẩn bị máy kiểm thử riêng trên Debian 13 x86-64

Dùng checkout sạch của cả 9 kho, Node.js 24.24.0 và Podman rootless như mục 2–3 của [hướng dẫn production](../PRODUCTION_SETUP.md). Đặt `TYYOJ_ROOT` trỏ tới checkout kiểm thử trong phiên Bash mới. Không nạp `.env.production`. Dùng PostgreSQL và Redis cục bộ dành riêng cho kiểm thử. Bộ chạy mặc định xóa rồi tạo lại `tyyoj_test` và xóa Redis DB 1. Kiểm tra cổng trống và dữ liệu trước khi chạy. Bộ kiểm thử migration tạo thêm các database tạm `tyyoj_mig_*` trên cùng cụm thử nghiệm. Kiểm tra Cloudflared đọc các URL công khai trên 7729, gồm trang chủ, tài liệu, logo, health và danh sách bài tập.

Cài các gói trên máy thử mới. Bộ chạy gọi trực tiếp `/usr/local/bin/nginx`. Tạo liên kết khi đường dẫn này còn trống. PostgreSQL cần vai trò tạo được database. Nhập hai lần giá trị `PGPASSWORD` dành riêng cho test trong `tyyoj-infra/scripts/run_isolated_tests.sh`. Chỉ tạo tài khoản này trên máy thử nghiệm cô lập.

```bash
sudo apt-get install -y rustup build-essential pkg-config libssl-dev \
  postgresql-17 redis-server nginx webp fp-compiler default-jdk-headless firefox-esr
if [[ ! -e /usr/local/bin/nginx ]]; then sudo ln -s /usr/sbin/nginx /usr/local/bin/nginx; fi
sudo systemctl start postgresql redis-server
sudo -u postgres createuser --createdb --pwprompt tyyoj
redis-cli -n 1 DBSIZE

export RUSTUP_HOME="$TYYOJ_ROOT/.tools/rustup"
export CARGO_HOME="$TYYOJ_ROOT/.tools/cargo"
export RUSTUP_TOOLCHAIN=1.100.0
rustup toolchain install 1.100.0 --profile minimal --component clippy --no-self-update
cd "$TYYOJ_ROOT"
for repo in tyyoj-frontend tyyoj-realtime tyyoj-media; do
  (cd "$repo" && npm ci --include=dev)
done
```

Suite 0b kiểm tra vệ sinh Git thuần trên toàn bộ 9 repository (đảm bảo không theo dõi `.env*`, tệp cơ sở dữ liệu, đường dẫn cá nhân hay tệp nháp nội bộ).

Các suite 26, 29 và 42 dùng image máy chấm đã dựng từ đúng phiên bản mã nguồn. Trên máy dành riêng, chạy sau khi triển khai thành công bản cài mới ở cổng 7729 và chỉ dùng dữ liệu mẫu. Không chạy trên máy có dữ liệu người dùng thật. Tải trước image Cloudflared bằng cùng tài khoản Podman để tránh hết thời gian chờ của API khi tải lần đầu. Kiểm tra biến môi trường trong shell thử nghiệm. Không đặt `NODE_ENV=production`.

```bash
podman image exists localhost/tyyoj-judge:latest
podman pull docker.io/cloudflare/cloudflared:latest
```

Chạy lần lượt `deploy_prod_port7729.sh` và unit tests. Hai lệnh dùng `flock` (gói `util-linux`) trên `~/.cache/tyyoj/podman-maintenance.lock` cho cùng tài khoản, kể cả khi chạy từ hai thư mục khác nhau. Mã thoát `75` nghĩa là cần đợi lệnh kia hoàn tất rồi thử lại. Đừng xóa tệp khóa. Tránh build hoặc tải image thủ công vào cùng kho Podman trong lúc kiểm thử.

Nếu suite 26 hết thời gian chờ khi đổi khóa hoặc xóa máy chấm, đối chiếu thời điểm thay container trong `podman events` với giới hạn 20 giây của client. Sau khi bộ kiểm thử thoát, kiểm tra `podman ps -a` để phát hiện máy chấm thử còn chạy. Chỉ dừng và xóa đúng container thử đã xác nhận từ nhật ký. Giữ nguyên thời gian chờ khi chạy lại.

Bộ chạy kiểm tra PostgreSQL và Redis trước khi đặt lại dữ liệu thử nghiệm. Nếu thiếu dịch vụ, bộ chạy yêu cầu systemd khởi động và dừng khi gặp lỗi. Trước tiên, xác nhận đúng cụm thử nghiệm ở cổng 5432 và Redis ở cổng 6379. Dừng nếu kiểm tra thất bại hoặc `tyyoj_test` đã tồn tại. Giữ nguyên dữ liệu sẵn có.

```bash
set -euo pipefail
systemctl is-active postgresql redis-server
pg_lsclusters
pg_isready -h 127.0.0.1 -p 5432
test "$(redis-cli ping)" = PONG
test "$(redis-cli -n 1 DBSIZE)" -eq 0
test -z "$(ss -H -lnt '( sport = :17729 )')"
existing_db=$(sudo -u postgres psql -p 5432 -Atc "SELECT datname FROM pg_database WHERE datname = 'tyyoj_test'")
test -z "$existing_db"
```

Chạy từ workspace thử nghiệm khi Redis DB 1 trống, cổng `17729` còn trống và không có database `tyyoj_test` cần giữ lại.

```bash
cd "$TYYOJ_ROOT"
export TYYOJ_ENV=test TYYOJ_BASE_URL=http://127.0.0.1:17729 TYYOJ_REDIS_DB=1
export TYYOJ_REDIS_URL=redis://127.0.0.1:6379/1 REDIS_URL=redis://127.0.0.1:6379/1
TYYOJ_COMPACT_LOG=1 ./tyyoj-infra/scripts/test_all.sh
```

Dùng `./scripts/deploy_port7729.sh` trong `tyyoj-infra` cho máy phát triển riêng. Xem [sao lưu và khôi phục production](../PRODUCTION_SETUP.md) trước khi bảo trì. Khôi phục sẽ thay thế dữ liệu.

> **Nâng cấp cơ sở dữ liệu cũ (`001..018`):** Hãy sao lưu trước rồi chạy `./scripts/rebaseline_sqlx_migrations.sh --yes` trước khi triển khai backend hợp nhất. Xem [Hướng dẫn Triển khai Production — Chuyển Đổi Database Cũ](../PRODUCTION_SETUP.md#chuyển-đổi-database-cũ).
