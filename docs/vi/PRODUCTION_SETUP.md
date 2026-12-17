# Hướng dẫn Triển khai Production — Toi Yêu Yuri Online Judge (TYYOJ)

> **[!NOTE]** Đây là tài liệu **Biên dịch từ mã nguồn** (`tyyoj-src` + Rust/Cargo + Node.js). Nếu muốn cài nhanh từ **GitHub Actions Rust build sẵn + local npm**, hãy dùng [**`tyyoj-docs`**](https://github.com/toiyeuyuriiiiionlinejudge/tyyoj-docs) và [**`tyyoj`**](https://github.com/toiyeuyuriiiiionlinejudge/tyyoj).

### Cách Nhanh Nhất — Trình Cài Đặt 1 Dòng (`curl`)

```bash
curl -fsSL https://raw.githubusercontent.com/toiyeuyuriiiiionlinejudge/tyyoj-installer/main/install.sh | bash -s -- --mode source
```

Xem chi tiết toàn bộ biến cấu hình, đổi logo/favicon/OpenGraph, `TYYOJ_ENV_LOCK_BRANDING`, SSR meta SEO, `/robots.txt` và `/sitemap.xml` tại [Tham chiếu `.env.production`, Thương hiệu & SEO](site/env-branding-seo.md).

> Tài liệu này hướng dẫn triển khai TYYOJ trên máy chủ Linux thực tế bằng **Podman không cần quyền root (rootless)** trên cổng `7729`.
> Để phát triển cục bộ và chạy kiểm thử cô lập, xem [Triển khai Podman (:7729) & Cô lập Test](site/deployment.md).

---

## Mục lục

1. [Thông số máy chủ & Chuẩn bị Kernel](#1-thông-số-máy-chủ--chuẩn-bị-kernel)
2. [Cài đặt Podman, Socket Rootless & Firewall](#2-cài-đặt-podman-socket-rootless--firewall)
3. [Clone Repository, Tạo Secrets & Bootstrap](#3-clone-repository-tạo-secrets--bootstrap)
4. [Truy cập Công khai: Cloudflare Tunnel (A) hoặc Reverse Proxy trực tiếp (B)](#4-truy-cập-công-khai)
5. [Mở rộng Worker Chấm Từ Xa](#5-mở-rộng-worker-chấm-từ-xa)
6. [Systemd Quadlet, Sao lưu, Nâng cấp & Xử lý sự cố](#6-systemd-quadlet-sao-lưu-nâng-cấp--xử-lý-sự-cố)

---

<a id="1-thông-số-máy-chủ--chuẩn-bị-kernel"></a>

## 1. Thông số máy chủ & Chuẩn bị Kernel

### Phân loại cấu hình phần cứng

| Mức độ | vCPU | RAM | NVMe | Phù hợp cho |
|--------|------|-----|------|-------------|
| Tối thiểu | 2 | 4 GB | 40 GB | Cá nhân / kỳ thi nhỏ |
| Tiêu chuẩn | 4 | 8 GB | 80 GB | Đến ~500 người dùng đồng thời |
| Lớn | 8 | 16 GB | 200 GB | Đa kỳ thi, lưu lượng cao |
| Chỉ máy chấm | 4 | 8 GB | 40 GB | Node chấm từ xa độc lập |

> **[!NOTE]** Container `tyyoj-judge` sử dụng `SYS_PTRACE` + `SYS_ADMIN` cho sandbox `cptbox`.
> Hãy chạy `tyyoj-judge` trên **máy chủ hoặc VM riêng biệt** khi yêu cầu mức độ cô lập bảo mật tối đa.

### Yêu cầu Kernel & cgroup v2

```bash
# Kernel tối thiểu: 5.15 LTS (bắt buộc cgroup v2)
uname -r

# Xác nhận cgroup v2 đang hoạt động
mount | grep cgroup2
# Kết quả mong đợi: cgroup2 on /sys/fs/cgroup type cgroup2 ...

# Nếu chưa kích hoạt, thêm vào /etc/default/grub:
# GRUB_CMDLINE_LINUX="systemd.unified_cgroup_hierarchy=1"
# Sau đó: sudo update-grub && sudo reboot
```

### Tinh chỉnh sysctl khuyến nghị

```bash
# /etc/sysctl.d/99-tyyoj.conf
sudo tee /etc/sysctl.d/99-tyyoj.conf >/dev/null <<'EOF'
# Hiệu năng mạng
net.core.somaxconn = 65535
net.ipv4.tcp_max_syn_backlog = 65535
net.ipv4.ip_local_port_range = 1024 65535
net.ipv4.tcp_fin_timeout = 15

# File descriptor
fs.file-max = 1048576
fs.inotify.max_user_watches = 524288

# Virtual memory
vm.overcommit_memory = 1
vm.swappiness = 10
EOF

sudo sysctl --system
```

---

<a id="2-cài-đặt-podman-socket-rootless--firewall"></a>

## 2. Cài đặt Podman, Socket Rootless & Firewall

### Cài đặt Podman, podman-compose & Công cụ

```bash
# Fedora / RHEL 9+
sudo dnf install -y podman podman-compose postgresql zstd curl git jq python3 python3-pip xz openssl nftables iproute

# Ubuntu 22.04+ / Debian 12+
sudo apt-get update && sudo apt-get install -y podman podman-compose postgresql-client zstd curl git jq openssl python3 xz-utils ca-certificates nftables iproute2 python3-venv
```

### Cấu hình Podman Rootless & User Socket

```bash
# Bật lingering cho user triển khai để container tiếp tục chạy sau khi đăng xuất
sudo loginctl enable-linger "$USER"

# Kiểm tra ánh xạ subuid/subgid
grep "^$USER:" /etc/subuid
grep "^$USER:" /etc/subgid

# Nếu chưa có, cấp dải subuid/subgid và migrate:
# Ví dụ khi cả hai dải đều trống và chưa cấp cho tài khoản khác
# sudo usermod --add-subuids 100000-165535 --add-subgids 100000-165535 "$USER"
# podman system migrate

# Bật và xác minh Podman API socket cho user (mặc định với deploy rootless)
systemctl --user enable --now podman.socket
systemctl --user status podman.socket --no-pager
ls -la "/run/user/$(id -u)/podman/podman.sock"

# Tùy chọn Podman API socket mức hệ thống (chỉ khi chạy Compose với rootful)
# sudo systemctl enable --now podman.socket
# ls -la /run/podman/podman.sock
```

> **[!NOTE]** **Socket Podman Rootless và Rootful cho Web UI Auto-Provisioning:**
> Cả **Admin → Judges** (`tyyoj-judge-<name>`) và **Admin → Cloudflared** (`tyyoj-cloudflared`) giao tiếp với Podman qua socket được mount vào `tyyoj-backend` (`CONTAINER_HOST=unix:///run/podman/podman.sock`).
> - **Rootless (mặc định):** Bật `systemctl --user enable --now podman.socket` và giữ `TYYOJ_PODMAN_SOCK=/run/user/1000/podman/podman.sock` (hoặc `/run/user/$(id -u)/podman/podman.sock`).
> - **Rootful:** Bật `sudo systemctl enable --now podman.socket` và đặt `TYYOJ_PODMAN_SOCK=/run/podman/podman.sock` trong `.env` / `.env.production`.
> `podman-compose.yml` và `podman-compose.prod.yml` mount `${PODMAN_SOCK}` vào `/run/podman/podman.sock` kèm `security_opt: [label=disable]` và dùng client `podman-remote` tích hợp sẵn trong `Containerfile.backend`.

### Cấu hình Registry

```bash
# Thiết lập registry mặc định (tất cả base image kéo từ docker.io; tài nguyên ứng dụng không dùng CDN ngoài)
mkdir -p ~/.config/containers
test ! -e ~/.config/containers/registries.conf && cat > ~/.config/containers/registries.conf <<'EOF'
unqualified-search-registries = ["docker.io"]

[[registry]]
location = "docker.io"
EOF
```

### Quy tắc Firewall (`nftables`)

Mặc định Compose chỉ mở hai cổng trên địa chỉ IPv4 loopback của máy chủ. Giữ `TYYOJ_HTTP_BIND=127.0.0.1` khi dùng proxy TLS hoặc tunnel cục bộ và `TYYOJ_BRIDGE_BIND=127.0.0.1` khi chạy máy chấm cùng máy chủ. Khi nâng cấp, đặt địa chỉ IPv4 riêng cần dùng trong `.env.production` **trước khi triển khai lại**. Nếu đổi địa chỉ HTTP, hãy sửa cả URL kiểm tra cục bộ và địa chỉ đích của proxy. Thiết lập tường lửa thường trực trước khi mở cổng ra ngoài loopback. Bảng tạm tùy chọn dưới đây chặn mọi kết nối từ bên ngoài, kể cả máy chấm từ xa và các cổng kiểm thử. Chỉ áp dụng một lần trên máy chuyên kiểm tra cục bộ.

```bash
sudo nft -f - <<'EOF'
table inet tyyoj_local {
    chain input {
        type filter hook input priority -5; policy accept;
        iifname != "lo" tcp dport { 7729, 9999, 13000, 17729, 18000, 18081, 18090, 19999 } drop
    }
}
EOF
sudo nft list table inet tyyoj_local
```

> **[!IMPORTANT]** Không bao giờ mở cổng PostgreSQL (`5432`) hay Redis (`6379`) ra firewall máy chủ; `podman-compose.prod.yml` giữ cả hai hoàn toàn nội bộ trong mạng `tyyoj-net-prod`.

---

<a id="3-clone-repository-tạo-secrets--bootstrap"></a>

## 3. Clone Repository, Tạo Secrets & Bootstrap

### Workspace sạch và phiên bản mã nguồn

Dùng Bash và tài khoản triển khai riêng trên Linux. Các lệnh dưới đây dùng Debian 13 x86-64, cgroup v2, Podman 5.4.2 và podman-compose 1.6.0. Chạy trong cùng phiên shell. Kiểm tra cổng và kho Podman trước khi tạo tài nguyên. Nếu có cổng đang dùng, container, mạng hay volume TYYOJ có sẵn, hãy chọn máy ảo sạch. Script triển khai tạo lại các container ứng dụng theo tên cố định.

Đặt thư mục hiện tại là thư mục cha có quyền ghi. Clone các repository qua HTTPS (không cần khóa SSH). Nếu đã clone riêng kho tài liệu, đặt `TYYOJ_ROOT` trỏ tới thư mục cha của kho đó.

```bash
set -euo pipefail
ss -lnt '( sport = :7729 or sport = :9999 or sport = :17729 )'
podman ps -a
podman network ls
podman volume ls
export TYYOJ_ROOT="${TYYOJ_ROOT:-$PWD/tyyoj-workspace}"
mkdir -p "$TYYOJ_ROOT"
cd "$TYYOJ_ROOT"
for repo in tyyoj-docs-src tyyoj-src tyyoj-shared tyyoj-backend tyyoj-judge \
            tyyoj-realtime tyyoj-frontend tyyoj-media tyyoj-infra; do
  if [[ "$repo" == tyyoj-docs-src && -d tyyoj-docs-src/.git ]]; then
    git -C tyyoj-docs-src remote get-url origin
  else
    git clone "https://github.com/toiyeuyuriiiiionlinejudge/${repo}.git"
  fi
done
for repo in tyyoj-docs-src tyyoj-src tyyoj-shared tyyoj-backend tyyoj-judge \
            tyyoj-realtime tyyoj-frontend tyyoj-media tyyoj-infra; do
  printf '%s %s\n' "$repo" "$(git -C "$repo" rev-parse HEAD)"
done > ../tyyoj-revisions.txt
```

Lưu `tyyoj-revisions.txt` ngoài workspace để đối chiếu SHA. Dùng một thư mục cha mới cho mỗi lần cài.

Để dựng lại từ các SHA đã ghi, thay phần clone ở trên bằng đoạn dưới. Bắt đầu trong thư mục mới chỉ có bản `tyyoj-revisions.txt` đáng tin cậy. Dùng tài khoản Podman sạch, không có volume hoặc image cũ. Checkout tách HEAD, không dùng vòng lặp `git pull` của phần nâng cấp.

```bash
set -euo pipefail
manifest="$PWD/tyyoj-revisions.txt"
export TYYOJ_ROOT="$PWD/tyyoj-workspace"
mkdir "$TYYOJ_ROOT"
cd "$TYYOJ_ROOT"
while read -r repo revision; do
  git clone "https://github.com/toiyeuyuriiiiionlinejudge/${repo}.git"
  git -C "$repo" checkout --detach "$revision"
  test "$(git -C "$repo" rev-parse HEAD)" = "$revision"
  printf '%s %s\n' "$repo" "$revision"
done < "$manifest"
```

### Công cụ build frontend trên máy chủ

Script gọi npm trên máy chủ. Dùng bản Linux x64 dưới đây và kiểm tra SHA-256. Trong phiên shell mới hãy thiết lập lại `TYYOJ_ROOT` và `PATH`.

```bash
set -euo pipefail
mkdir -p "$TYYOJ_ROOT/.tools"
cd "$TYYOJ_ROOT/.tools"
archive=node-v24.24.0-linux-x64.tar.xz
curl -fSLO "https://nodejs.org/dist/v24.24.0/$archive"
echo "e18f625c59096773a08eabc889e41a9b44a265478ca3ad36441b66f8216dde17  $archive" | sha256sum -c -
tar -xJf "$archive"
export PATH="$TYYOJ_ROOT/.tools/node-v24.24.0-linux-x64/bin:$PATH"
node -v
npm -v
python3 -m venv "$TYYOJ_ROOT/.tools/compose"
"$TYYOJ_ROOT/.tools/compose/bin/pip" install podman-compose==1.6.0
export PATH="$TYYOJ_ROOT/.tools/compose/bin:$PATH"
podman-compose --version
```

Dùng `podman-compose` 1.6.0 trong môi trường Python riêng cho mọi lệnh production. Bản 1.3.0 của Debian 13 đã thử tạo lại PostgreSQL và Redis dù có `--no-deps`, đồng thời đặt giới hạn PID của IDE là 2048 thay vì 128. Trong shell mới, khôi phục đường dẫn trước khi deploy.

```bash
export PATH="$TYYOJ_ROOT/.tools/compose/bin:$TYYOJ_ROOT/.tools/node-v24.24.0-linux-x64/bin:$PATH"
```

### Tạo `.env.production` một lần

Đoạn lệnh sau dành cho lần cài mới trên máy chỉ truy cập qua loopback. Trước khi công bố dịch vụ, thay URL bằng địa chỉ HTTPS thật (không có dấu / cuối), đặt tên và email của chủ hệ thống trước khi seed. Dùng giá trị an toàn cho Bash vì script nạp tệp bằng `source`. Bảo vệ mật khẩu khởi tạo trong trình quản lý mật khẩu. Tệp được tạo với quyền `0600` và lệnh dừng nếu tệp đã tồn tại.

```bash
cd "$TYYOJ_ROOT/tyyoj-infra"
python3 - <<'PY'
import os
import re
import secrets
from pathlib import Path

os.umask(0o077)
template = Path(".env.production.example").read_text()
fields = dict(line.split("=", 1) for line in template.splitlines()
              if line and not line.startswith("#"))
for key in ("TYYOJ_SESSION_SECRET", "TYYOJ_BRIDGE_AUTH_KEY",
            "TYYOJ_INTERNAL_BROADCAST_SECRET", "IDE_RUNNER_SECRET",
            "TYYOJ_CLOUDFLARED_ENCRYPTION_KEY", "CAMO_KEY",
            "TYYOJ_PG_PASSWORD", "REDIS_PASSWORD", "INITIAL_OWNER_PASSWORD"):
    fields[key] = secrets.token_hex(32)
fields["TYYOJ_DATABASE_URL"] = f"postgres://tyyoj:{fields['TYYOJ_PG_PASSWORD']}@postgres:5432/tyyoj"
fields["TYYOJ_REDIS_URL"] = f"redis://:{fields['REDIS_PASSWORD']}@redis:6379/0"
fields["TYYOJ_PODMAN_SOCK"] = f"/run/user/{os.getuid()}/podman/podman.sock"
fields["TYYOJ_PUBLIC_URL"] = fields["MEDIA_BASE_URL"] = "http://localhost:7729"
fields["INITIAL_OWNER_USERNAME"] = "owner"
fields["INITIAL_OWNER_EMAIL"] = "owner@example.invalid"
if not Path(fields["TYYOJ_PODMAN_SOCK"]).is_socket():
    raise SystemExit("Check podman.socket")
output = re.sub(r"^([A-Z0-9_]+)=.*$", lambda m: f"{m[1]}={fields[m[1]]}",
                template, flags=re.MULTILINE)
if re.search("CHANGE_ME|REPLACE_WITH|your-domain", output):
    raise SystemExit("Check template placeholders")
with open(".env.production", "x") as env:
    env.write(output)
PY
```

Giữ `TYYOJ_ENV`, `APP_ENV` và `NODE_ENV` ở giá trị `production`. Compose dùng DNS nội bộ `postgres:5432/tyyoj` và `redis:6379/0`. Mật khẩu trong hai URL phải khớp với `TYYOJ_PG_PASSWORD` và `REDIS_PASSWORD`. Tạo khóa riêng cho phiên, bridge, realtime, IDE, Cloudflared và Camo. Không chạy lại bước này khi nâng cấp.

Giữ các giá trị mặc định trong mẫu cho cụm Compose một máy. Một số đường dẫn và cổng nội bộ được cố định trong `podman-compose.prod.yml`. Bỏ biến `PODMAN_SOCK` cũ trong shell nếu có vì nó được ưu tiên hơn `TYYOJ_PODMAN_SOCK`.

| Biến | Giá trị cho Compose |
|---|---|
| `TYYOJ_PORT`, `TYYOJ_API_PORT` | Nginx `7729`, backend `8000` |
| `TYYOJ_HTTP_BIND`, `TYYOJ_BRIDGE_BIND` | `127.0.0.1`, `127.0.0.1` |
| `TYYOJ_BRIDGE_HOST`, `TYYOJ_BRIDGE_PORT`, `TYYOJ_JUDGE_NAME` | `tyyoj-backend`, `9999`, `tyyoj-judge-prod-1` |
| `TYYOJ_REALTIME_INTERNAL_URL` | `http://tyyoj-realtime:3000/internal/broadcast` |
| `IDE_RUNNER_URL` | `http://tyyoj-ide-runner:8090` |
| `TYYOJ_PROBLEMS_DIR`, `TYYOJ_UPLOAD_TMP_DIR` | `/var/problems`, `/tmp/tyyoj_uploads` |
| `TYYOJ_MEDIA_DIR`, `TYYOJ_AVATARS_DIR` | `/var/lib/tyyoj/media`, `/var/lib/tyyoj/media/avatars` |
| `TYYOJ_CLOUDFLARED_DIR`, `TYYOJ_CLOUDFLARED_NETWORK` | `/var/lib/tyyoj/cloudflared`, `tyyoj-net-prod` |

> **[!IMPORTANT]** Khóa Bootstrap `.env` Nghiêm Ngặt Một Lần Duy Nhất:
> Các biến `INITIAL_OWNER_USERNAME`, `INITIAL_OWNER_EMAIL` và `INITIAL_OWNER_PASSWORD` (cũng như biến cũ `ADMIN_*`) chỉ được đọc **duy nhất một lần** bên trong transaction PostgreSQL có khóa `misc_config('initial_owner_bootstrapped') = 'true'` HOẶC `EXISTS(SELECT 1 FROM users WHERE admin_tier = 'owner')`. Sau khi khởi tạo xong, mọi lần khởi động lại container hay chạy `--seed-only` đều bỏ qua thông tin `.env` — tuyệt đối không tạo lại tài khoản đã đổi tên/xóa và không đặt lại mật khẩu đã thay đổi. Bạn có thể xóa `INITIAL_OWNER_*` khỏi `.env.production` sau lần triển khai đầu tiên.

> **[!CAUTION]** Không bao giờ commit file `.env.production` vào Git. File này đã được gitignore trên toàn bộ các kho mã nguồn.

### Build Image & Triển khai lần đầu

Mỗi lần dựng, script triển khai chạy `npm ci --include=dev` trong kho frontend để cài cả TypeScript và Vite ngay cả khi đặt `NODE_ENV=production`. Giữ tệp khóa phiên bản đã commit và quyền chạy script cài đặt giới hạn theo phiên bản esbuild. Chạy riêng `npm audit` và `npm audit --omit=dev` trong từng kho frontend, realtime và media.

```bash
cd "$TYYOJ_ROOT/tyyoj-infra/scripts"
chmod +x deploy_prod_port7729.sh backup_prod.sh restore_prod.sh

./deploy_prod_port7729.sh
```

Script `./deploy_prod_port7729.sh` thực hiện tuần tự các bước:
1. Kiểm tra `TYYOJ_ENV=production` và xác thực toàn bộ secrets (từ chối nếu còn placeholder `REPLACE_WITH` hoặc `CHANGE_ME`; `INITIAL_OWNER_*` chỉ bắt buộc khi database chưa từng bootstrap `owner`).
2. Build `dist/` cho frontend và các image Podman, tạo mạng `tyyoj-net-prod` / `tyyoj-ide-net` cùng các named volume (`tyyoj_pg_data`, `tyyoj_redis_data`, `tyyoj_problems_data`, `tyyoj_media_data`, `tyyoj_avatars_data`, `tyyoj_cloudflared_data`).
3. Khởi động PostgreSQL (`17-alpine`) và Redis (`7.4-alpine`), chờ PostgreSQL sẵn sàng qua `pg_isready`.
4. Áp dụng các bản di trú SQLx nhúng sẵn (`001_initial_schema.sql`, qua `sqlx::migrate!("./migrations")`) với `--migrate-only`.
5. Chạy `--seed-only`: tạo tài khoản chủ hệ thống ban đầu đúng một lần (`INITIAL_OWNER_*` + `misc_config('initial_owner_bootstrapped') = 'true'`), danh sách ngôn ngữ mặc định và các mục điều hướng nền — **tuyệt đối không tạo user mẫu, bài tập mẫu hay kỳ thi mẫu**.
6. Khởi chạy toàn bộ stack `podman-compose.prod.yml` (bao gồm container sao lưu tối thiểu quyền `tyyoj-backup-prod`) trên cổng `7729`.

### Kiểm tra stack

Chờ đủ 10 container đang chạy (bao gồm `tyyoj-backup-prod`). Hai API health phải trả `true` qua jq. Kết quả SQL ở phiên bản này là `1|1|t`, Redis trả `PONG`, ba dịch vụ nội bộ và mạng IDE trả `true`, giới hạn PID là `128`. Lệnh `cmp` thành công khi nội dung trả về trùng khớp từng byte. Kiểm tra cả nhật ký triển khai vì Compose có thể báo lỗi dù script trả 0.
Với bản cài mới, kiểm tra thêm 1 owner, khóa bootstrap `true`, socket trả `OK`, UID `10001`, quota CPU `200000 100000`, RAM `1073741824` byte và mount máy chấm `/var/problems false` (chỉ đọc).

```bash
set -euo pipefail
cd "$TYYOJ_ROOT/tyyoj-infra"
podman ps --filter "name=tyyoj-" --format "table {{.Names}}\t{{.Status}}\t{{.Ports}}"
for route in /api/health /api/v2/health; do
  curl -fsS "http://127.0.0.1:7729$route" | jq -e '
    .environment == "production" and .status == "ok" and
    .database == "up" and .redis == "up" and .ide_runner == "up" and
    (.online_judges | type == "number" and . >= 1)'
done
podman exec tyyoj-postgres-prod psql -U tyyoj -d tyyoj -Atc \
  'SELECT count(*), max(version), bool_and(success) FROM _sqlx_migrations'
podman exec tyyoj-redis-prod redis-cli ping
for service in tyyoj-realtime:3000 tyyoj-media:8081 tyyoj-ide-runner:8090; do
  podman exec tyyoj-backend-prod curl -fsS "http://$service/health" | jq -e '.status == "ok"'
done
podman network inspect tyyoj-ide-net --format '{{.Internal}}'
podman exec tyyoj-ide-runner-prod cat /sys/fs/cgroup/pids.max
curl -fsS http://127.0.0.1:7729/docs/ | cmp - ../tyyoj-docs/docs/index.html
curl -fsS http://127.0.0.1:7729/ | cmp - ../tyyoj-frontend/dist/index.html
for asset in ../tyyoj-frontend/dist/assets/index-*.js; do
  curl -fsS "http://127.0.0.1:7729/assets/${asset##*/}" | cmp - "$asset"
done
podman exec tyyoj-postgres-prod psql -U tyyoj -d tyyoj -Atc \
  "select count(*) from users where admin_tier='owner'; select value from misc_config where key='initial_owner_bootstrapped';"
podman exec tyyoj-backend-prod curl -fsS --unix-socket /run/podman/podman.sock http://localhost/_ping
echo
podman exec tyyoj-backend-prod curl -fsS http://tyyoj-docs/docs/ | cmp - ../tyyoj-docs/docs/index.html
podman exec tyyoj-ide-runner-prod sh -c 'id -u; cat /sys/fs/cgroup/cpu.max /sys/fs/cgroup/memory.max'
podman inspect tyyoj-judge-prod --format '{{range .Mounts}}{{.Destination}} {{.RW}}{{end}}'
```

### Xác minh chức năng trên bản cài mới dùng riêng

Chỉ tạo dữ liệu mẫu bên dưới trên bản cài trống, tách biệt. Giữ bộ kiểm thử tự động trên cổng 17729. Dùng địa chỉ gốc `http://127.0.0.1:7729` và một phiên HTTP riêng. Không ghi cookie hay token vào log.

1. Gọi `GET /api/v2/admin/settings` khi chưa đăng nhập, chờ HTTP 401. Gửi JSON `username` và `password` của chủ hệ thống tới `POST /api/v2/login`. Dùng cookie phiên cho các bước sau. Kiểm tra `user.admin_tier=owner` và gọi lại settings, chờ HTTP 200.
2. Gửi tệp `tyyoj-docs/docs/logo.webp` dạng byte thô tới `POST /api/v2/admin/media/upload` với `Content-Type: image/webp` và `x-filename: docs-logo.webp`. Tải `GET /media/{id}` bằng ID trả về và so sánh SHA-256 với tệp gốc.
3. Dùng hai JSON bên dưới, theo thứ tự. Tạo bài qua `POST /api/v2/admin/problems`. Trước khi nộp bài, gửi multipart tới `POST /api/v2/admin/problems/auditplus/data/build-zip` với `format=auto`, `auto_populate=true` và bốn phần `files` kiểu văn bản. Các tệp `1.in`, `1.out`, `2.in`, `2.out` lần lượt chứa một dòng `10 20`, `30`, `50 60`, `110`. Kiểm tra có hai phần tử trong `data.testcases`.
4. Từ client Socket.IO kết nối cùng origin qua WebSocket, gửi `join_room` cho `submissions_feed` và `judge_status_public`. Gửi JSON thứ hai tới `POST /api/v2/submission/submit`. Chờ `AC`, 100 điểm, sự kiện `submission_update` từ `QU` đến `AC` và `judge_status_update`.
5. Để kiểm tra IDE, gửi `language`, `source_code` của JSON thứ hai và `stdin` là `10 20` tới `POST /api/v2/ide/run`. Chờ `status=OK` và `stdout` là 30.

```json
{"code":"auditplus","name":"Audit addition","description":"Read two integers and print their sum.","time_limit":2.0,"memory_limit":65536,"points":100,"is_public":true,"partial_points":true,"short_circuit":false}
```

```json
{"problem_code":"auditplus","language":"CPP14","source_code":"#include <iostream>\nint main(){long long a,b;std::cin>>a>>b;std::cout<<a+b<<std::endl;}"}
```

---

<a id="4-truy-cập-công-khai"></a>

## 4. Truy cập Công khai

Truy cập TYYOJ cục bộ qua `127.0.0.1:7729` (và cổng `7729` trong mạng Podman). Bạn có thể mở HTTPS công khai qua **Lựa chọn A (Cloudflare Tunnel)** hoặc **Lựa chọn B (Reverse Proxy TLS trực tiếp)**.

### Lựa chọn A — Cloudflare Tunnel (`cloudflared` Web UI)

Cloudflare Tunnel cung cấp TLS miễn phí, chống DDoS và ẩn hoàn toàn IP thật của máy chủ mà không cần mở cổng `80`/`443`.

1. **Tạo Tunnel** trên Cloudflare Zero Trust dashboard và sao chép Tunnel Token (hoặc tệp JSON chứng thực + Tunnel ID).
2. **Đăng nhập TYYOJ** bằng tài khoản `owner` tại `http://localhost:7729`.
3. **Mở Admin → Cloudflared** (`/admin?tab=cloudflared`).
4. Nhập **Tunnel Token** (hoặc JSON credentials), kiểm tra quy tắc ingress mặc định trỏ về `http://tyyoj-nginx:7729` (trên mạng `tyyoj-net-prod`), rồi nhấn **Lưu & Khởi động Tunnel**.

> **[!TIP]** **Mã hóa khi lưu trữ:** Tunnel token và JSON chứng thực được mã hóa trong PostgreSQL bằng **HMAC-SHA256 CTR + Encrypt-then-MAC** dùng khóa `TYYOJ_CLOUDFLARED_ENCRYPTION_KEY` / `TYYOJ_SESSION_SECRET`. API không bao giờ trả khóa gốc ra ngoài và tự động che (`[REDACTED]`) trong `/logs`.

> **[!IMPORTANT]** **Yêu cầu `podman.socket` khi backend chạy trong container:**
> Tính năng tự động khởi tạo từ Web UI dùng `podman` (`podman-remote` trong `Containerfile.backend`) qua `/run/podman/podman.sock` (`CONTAINER_HOST=unix:///run/podman/podman.sock`) để điều khiển `tyyoj-cloudflared` và các worker `tyyoj-judge-*`.
> - Nếu `tyyoj-backend` chạy trực tiếp trên **host**, lệnh `podman` luôn sẵn sàng.
> - Nếu `tyyoj-backend` chạy **trong Compose** (`podman-compose.yml` / `podman-compose.prod.yml`), hãy bật `podman.socket` trên host (rootless `/run/user/$(id -u)/podman/podman.sock` hoặc rootful `/run/podman/podman.sock` qua `TYYOJ_PODMAN_SOCK`) và mount vào container backend với `security_opt: [label=disable]`.
> - Nếu không mount socket, hãy dùng nút **Export `config.yml`** trong Web UI (hoặc lấy tại `/var/lib/tyyoj/cloudflared/config.yml`) và chạy `cloudflared` trực tiếp bằng Podman / systemd Quadlet gắn vào mạng `tyyoj-net-prod` trỏ tới `http://tyyoj-nginx:7729`:
> ```bash
> podman run -d --name tyyoj-cloudflared \
>   --restart=unless-stopped --cap-drop=ALL --security-opt=no-new-privileges --read-only \
>   --network tyyoj-net-prod \
>   -v tyyoj_cloudflared_data:/etc/cloudflared:ro,Z \
>   -e TUNNEL_TOKEN="YOUR_CLOUDFLARE_TUNNEL_TOKEN" \
>   docker.io/cloudflare/cloudflared:latest tunnel --no-autoupdate run
> ```

### Lựa chọn B — Reverse Proxy TLS trực tiếp (Host Nginx & Caddy 2)

Nếu bạn tự quản lý chứng chỉ TLS trên máy chủ (ví dụ Let's Encrypt):

#### Cách B1: Host Nginx + Certbot

Mẫu dành cho Nginx 1.26 trên máy chủ. Thay `your-domain.example.com` bằng tên miền đã trỏ DNS tới máy chủ. Cần cấp chứng chỉ trước khi bật cấu hình TLS. Kiểm tra các tệp chứng chỉ và khóa mà Certbot cấp đã tồn tại tại các đường dẫn bên dưới.

```nginx
# /etc/nginx/conf.d/tyyoj.conf
server {
    listen 80;
    server_name your-domain.example.com;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl;
    http2 on;
    server_name your-domain.example.com;

    ssl_certificate     /etc/letsencrypt/live/your-domain.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/your-domain.example.com/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_prefer_server_ciphers on;

    # Khớp giới hạn upload chunk/media 256 MB của TYYOJ + phần dư header
    client_max_body_size 260M;

    # Nâng cấp WebSocket cho Socket.IO
    location /socket.io/ {
        proxy_pass         http://127.0.0.1:7729;
        proxy_http_version 1.1;
        proxy_set_header   Upgrade $http_upgrade;
        proxy_set_header   Connection "upgrade";
        proxy_set_header   Host $host;
        proxy_set_header   X-Real-IP $remote_addr;
        proxy_set_header   X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header   X-Forwarded-Proto $scheme;
        proxy_read_timeout 86400s;
    }

    location / {
        proxy_pass         http://127.0.0.1:7729;
        proxy_http_version 1.1;
        proxy_set_header   Upgrade $http_upgrade;
        proxy_set_header   Connection "upgrade";
        proxy_set_header   Host $host;
        proxy_set_header   X-Real-IP $remote_addr;
        proxy_set_header   X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header   X-Forwarded-Proto $scheme;
        proxy_read_timeout 86400s;
    }
}
```

```bash
sudo nginx -t && sudo systemctl reload nginx
```

#### Cách B2: Caddy 2 (HTTPS tự động)

```caddyfile
# /etc/caddy/Caddyfile
your-domain.example.com {
    request_body {
        max_size 260MB
    }

    reverse_proxy 127.0.0.1:7729 {
        header_up Host {host}
        header_up X-Real-IP {remote_host}
        header_up X-Forwarded-Proto {scheme}
    }
}
```

```bash
sudo caddy validate --config /etc/caddy/Caddyfile && sudo systemctl reload caddy
```

---

<a id="5-mở-rộng-worker-chấm-từ-xa"></a>

## 5. Mở rộng Worker Chấm Từ Xa

Mỗi worker `tyyoj-judge` kết nối về `tyyoj-backend` qua cổng TCP bridge `9999`. Vì `tyyoj-infra/podman/Containerfile.judge` biên dịch cả `tyyoj-shared` và `tyyoj-judge`, bạn bắt buộc phải clone **đủ cả 3 kho mã nguồn** vào cùng một thư mục cha.

### Tự khởi chạy cục bộ & Triển khai Node Chấm Từ Xa

1. **Tạo máy chấm trong Web UI**: Vào **Admin → Judges** (`/admin?tab=judges`), chọn **Tạo máy chấm mới** và giữ tùy chọn **Tự động khởi chạy container Podman cục bộ** để tự động bật `tyyoj-judge-<name>` qua `podman.socket` bằng image `localhost/tyyoj-judge:latest` cùng network và volume `problems_data` được dò tự động.
2. **Khởi chạy thủ công & Chẩn đoán**: Nếu chưa bật socket hoặc chưa có image, bản ghi DB vẫn được lưu và hộp thoại sẽ hiển thị trạng thái **Cần khởi chạy thủ công**, thông báo lỗi cụ thể, nút **Thử khởi chạy lại** (`POST /api/v2/admin/judges/:id/provision-container`) và lệnh `podman run` có `--network=host`.
3. **Bridge từ xa**. Đặt `TYYOJ_BRIDGE_BIND` trên máy chủ chính thành địa chỉ IPv4 riêng của máy, chỉ cho phép IP của các máy chấm kết nối TCP `9999` rồi triển khai lại. Các quy tắc chỉ cho phép truy cập cục bộ ở mục 2 sẽ chặn máy chấm từ xa. Kiểm tra `podman port tyyoj-backend-prod 9999/tcp` sau khi triển khai.
4. **Clone, đồng bộ dữ liệu bài tập, build & chạy** trên máy chấm cục bộ hoặc từ xa:

```bash
# 1. Clone đủ 3 repository bắt buộc vào cùng thư mục workspace
mkdir -p ~/tyyoj-judge-node && cd ~/tyyoj-judge-node
git clone https://github.com/toiyeuyuriiiiionlinejudge/tyyoj-shared.git
git clone https://github.com/toiyeuyuriiiiionlinejudge/tyyoj-judge.git
git clone https://github.com/toiyeuyuriiiiionlinejudge/tyyoj-infra.git

# 2. Build từ thư mục workspace cha với tag đầy đủ `localhost/tyyoj-judge:latest`
podman build -f tyyoj-infra/podman/Containerfile.judge -t localhost/tyyoj-judge:latest .

# 3. Đồng bộ /var/problems (qua rsync/NFS/volume chỉ đọc) rồi khởi chạy:
# Khi chạy thủ công trên cùng máy chủ, dùng `--network=host` + `TYYOJ_BRIDGE_HOST=127.0.0.1`;
# trên node từ xa, đổi thành `-e TYYOJ_BRIDGE_HOST=IP_MAY_CHINH`.
podman run -d \
  --name tyyoj-judge-worker-2 \
  --restart=unless-stopped \
  --pull=never \
  --network=host \
  --cap-drop=ALL \
  --cap-add=SYS_PTRACE \
  --cap-add=SYS_ADMIN \
  --security-opt seccomp=unconfined \
  -e TYYOJ_ENV=production \
  -e TYYOJ_BRIDGE_HOST=127.0.0.1 \
  -e TYYOJ_BRIDGE_PORT=9999 \
  -e TYYOJ_JUDGE_NAME=worker-2 \
  -e TYYOJ_BRIDGE_AUTH_KEY=YOUR_BRIDGE_AUTH_KEY \
  -e TYYOJ_PROBLEMS_DIR=/var/problems \
  -v tyyoj_problems_data:/var/problems:ro \
  localhost/tyyoj-judge:latest
```

> **[!IMPORTANT]** Luôn truyền `TYYOJ_ENV=production`, mount thư mục testdata ở chế độ chỉ đọc (`:ro,Z`), và giới hạn cổng TCP bridge `9999` theo IP tin cậy.

---

<a id="6-systemd-quadlet-sao-lưu-nâng-cấp--xử-lý-sự-cố"></a>

## 6. Systemd Quadlet, Sao lưu, Nâng cấp & Xử lý sự cố

### Tự khởi động với Compose

Với stack ở mục 3, xem [quy trình systemd cho Compose](operations/auto-startup.md). Sau khi triển khai thành công, kiểm tra unit trước khi cài đặt.

```bash
cd "$TYYOJ_ROOT/tyyoj-infra"
./scripts/install_autostart.sh --user --mode prod --dry-run
```

### Sao lưu tự động (Container `tyyoj-backup-prod` & `backup_prod.sh`)

Cụm Compose production chạy container sao lưu độc lập theo nguyên tắc tối thiểu quyền (`tyyoj-backup-prod`, dựng từ `tyyoj-infra/podman/Containerfile.backup`):
- **Bảo mật:** Chạy `read_only: true`, `cap_drop: ALL` (chỉ thêm `DAC_READ_SEARCH`), gắn cả sáu volume trạng thái ở chế độ chỉ đọc (`:ro,Z`) và **không gắn `podman.sock`**.
- **Lịch chạy & Lưu giữ:** Tự động chạy lúc **`03:00` hàng ngày (`TZ=Asia/Ho_Chi_Minh`, UTC+7)** và tự dọn các bản sao lưu quá `${TYYOJ_BACKUP_RETENTION_DAYS:-7}` ngày.
- **Thư mục đích:** Ghi nguyên tử vào `${TYYOJ_BACKUP_HOST_DIR:-$HOME/backups/tyyoj}/<YYYYMMDD_HHMMSS>/` (mount tại `/backups`), tương thích 100% với `restore_prod.sh --verify-only`.

```bash
# Chạy sao lưu tức thì ngay trong container backup đang hoạt động
podman exec tyyoj-backup-prod /usr/local/bin/tyyoj-backup-now

# Hoặc chạy script sao lưu trực tiếp trên host
umask 077
"$TYYOJ_ROOT/tyyoj-infra/scripts/backup_prod.sh"
```

Bản sao lưu được lưu tại `~/backups/tyyoj/<YYYYMMDD_HHMMSS>/` (tùy chỉnh qua `TYYOJ_BACKUP_DIR`) gồm:
- `tyyoj_db_*.dump` — Dump PostgreSQL định dạng custom (`pg_dump -Fc`, tương thích `pg_restore`)
- `tyyoj_*.tar.zst` — Archive nén `zstd` của toàn bộ Podman volume bền vững (`pg_data`, `redis_data`, `problems_data`, `media_data`, `avatars_data`, `cloudflared_data`)
- `SHA256SUMS` — Mã kiểm tra toàn vẹn cho mọi tệp sao lưu
- Tự động xoay vòng giữ 7 ngày gần nhất (cấu hình qua `TYYOJ_BACKUP_RETENTION_DAYS`)

Script yêu cầu `tyyoj-postgres-prod` đang chạy và đủ sáu volume. Thư mục riêng chỉ xuất hiện tại đường dẫn cuối khi cả bảy mã kiểm tra đều khớp. Xác minh bản sao lưu trong thư mục có dấu thời gian do script in ra. Thay đường dẫn ví dụ và dùng `pg_restore` của PostgreSQL 17. Phải có 7 tệp khớp. Lệnh liệt kê chỉ kiểm tra mục lục dump. Khi cần quay lại bản cũ, giữ nguyên volume, dựng lại các SHA trước trong môi trường riêng rồi kiểm tra schema trước khi chuyển lưu lượng.

```bash
cd ~/backups/tyyoj/20260101_030000
sha256sum -c SHA256SUMS
pg_restore -l tyyoj_db_*.dump
zstd -tq ./*.tar.zst
```

Trong cùng thư mục đã xác minh, thử khôi phục dump vào một PostgreSQL mới không nối mạng. Đối chiếu số bản di trú thành công, số tài khoản và kết quả chấm với bản gốc. Container tạm tự xóa khi kết thúc.

```bash
(
set -euo pipefail
name=tyyoj-check-dump-$$
export POSTGRES_PASSWORD="$(openssl rand -hex 32)"
podman run --name "$name" --network none -d --rm -e POSTGRES_USER=tyyoj -e POSTGRES_DB=tyyoj_restore -e POSTGRES_PASSWORD docker.io/library/postgres:17-alpine >/dev/null
trap 'podman stop "$name" >/dev/null' EXIT
for n in {1..40}; do
 if podman exec "$name" pg_isready -q -U tyyoj -h 127.0.0.1 -d tyyoj_restore; then break; fi
 sleep 1
done
podman exec -i "$name" pg_restore --exit-on-error -U tyyoj -d tyyoj_restore < tyyoj_db_*.dump
podman exec "$name" psql -U tyyoj -d tyyoj_restore -Atc 'select count(*) from _sqlx_migrations where success; select count(*) from users; select verdict,points from submissions order by id desc limit 5;'
)
```

### Khôi phục từ bản sao lưu (`restore_prod.sh`)
Trên máy khôi phục riêng, dựng cụm với các volume ứng dụng sạch và Redis mới. Giữ lưu lượng bên ngoài và tunnel ở trạng thái ngắt kết nối. Chỉ dùng bản sao lưu đáng tin cậy. Lệnh diễn tập dưới đây kiểm tra bảy tệp, phục hồi dump vào container PostgreSQL 17 tách mạng, nhập cả sáu archive vào volume tạm và thử chuyển đổi cơ sở dữ liệu. Cần đủ chỗ cho cơ sở dữ liệu và archive lớn nhất. Hai archive dữ liệu thô của cơ sở dữ liệu và bộ nhớ đệm có thể thiếu nhất quán vì được xuất khi dịch vụ đang chạy.

```bash
"$TYYOJ_ROOT/tyyoj-infra/scripts/restore_prod.sh" --verify-only ~/backups/tyyoj/20260101_030000
```

Lệnh khôi phục sau đây chờ mười giây, dùng `pg_restore --exit-on-error` để nạp vào cơ sở dữ liệu tạm và kiểm tra lược đồ trước khi dừng các ứng dụng. Lệnh nhập đè tệp đề bài, media, ảnh đại diện và Cloudflared, giữ lại các tệp thừa và bỏ qua dữ liệu thô `pg_data` và `redis_data`. Nếu nhập lỗi, một phần tệp có thể đã thay đổi. Tiếp tục ngắt lưu lượng và thử lại trên máy sạch. Khi chuyển đổi, hệ thống giữ cơ sở dữ liệu trước đó với tên `tyyoj_before_*`. Đối chiếu dữ liệu, kiểm tra cấu hình tunnel và lặp lại các bước ở mục 3 trước khi mở lưu lượng.

```bash
# CẢNH BÁO: thay cơ sở dữ liệu đang dùng và nhập đè bốn volume ứng dụng
"$TYYOJ_ROOT/tyyoj-infra/scripts/restore_prod.sh" ~/backups/tyyoj/20260101_030000
```

### Lược Đồ Database Hợp Nhất

Mọi bản cài đặt mới đều khởi tạo sạch từ duy nhất tệp `001_initial_schema.sql` và tự seed ngôn ngữ chấm bài + tài khoản `owner`. Xem thêm tại [Tham chiếu `.env.production`, Thương hiệu & SEO](site/env-branding-seo.md).

### Nâng cấp trong thời gian bảo trì (Script hợp nhất `update.sh`)

Chạy `./update.sh` từ `tyyoj-src/` (hoặc `./scripts/update_prod.sh` trong `tyyoj-infra/scripts/`) sau khi đã `git pull` thủ công, hoặc dùng `--pull-all` để cập nhật nhanh toàn bộ kho sạch cùng lúc:

```bash
cd "$TYYOJ_ROOT"

# Cách A: tự pull từng kho rồi chạy update hợp nhất
for repo in tyyoj-src tyyoj-docs-src tyyoj-shared tyyoj-backend tyyoj-judge \
            tyyoj-realtime tyyoj-frontend tyyoj-media tyyoj-infra; do
  git -C "$repo" pull --ff-only
done
./tyyoj-src/update.sh

# Cách B: tự pull mọi kho + ghép biến .env.production mới + sao lưu + rebuild + dọn image dư
./tyyoj-src/update.sh --pull-all
```

Quy trình `update.sh` / `update_prod.sh` tự động thực hiện:
1. Giữ khóa bảo trì `O_CLOEXEC`.
2. Tạo bản sao lưu `.env.production.bak.*` (`chmod 600`) khi phát hiện biến mới và **chỉ chèn bổ sung** khóa mới từ `tyyoj-infra/.env.production.example` (không ghi đè khóa bí mật hiện có).
3. Chạy sao lưu an toàn trước khi migrate qua `tyyoj-backup-prod` (bỏ qua bằng `--skip-backup`).
4. Gọi `tyyoj-infra/scripts/deploy_prod_port7729.sh` và kiểm tra `/api/v2/health`.
5. Tự động dọn image dư qua `podman image prune -f` sau khi hệ thống `ok` (bỏ qua bằng `--no-prune`).

Các cờ hỗ trợ: `--pull-all`, `--skip-backup`, `--skip-migrate`, `--fast`, `--no-prune`, `--compact`.

### Xử lý sự cố thường gặp

| Triệu chứng | Lệnh kiểm tra | Nguyên nhân có thể |
|-------------|---------------|---------------------|
| Container backend thoát | `podman logs tyyoj-backend-prod --tail 100` | Thiếu secret trong `.env.production`, sai chuỗi DB (`@postgres` vs `@localhost`), hoặc lỗi migration |
| Nginx `502 Bad Gateway` | `podman ps --filter name=tyyoj-` | `tyyoj-backend-prod`, `tyyoj-realtime-prod`, hoặc `tyyoj-media-prod` chưa `healthy` |
| Postgres không khởi động | `podman logs tyyoj-postgres-prod --tail 100` | Sai nhãn SELinux `:Z` / quyền volume hoặc hỏng dữ liệu |
| Redis hết bộ nhớ (OOM) | `podman stats tyyoj-redis-prod` | Tăng giới hạn `memory` trong `podman-compose.prod.yml` |
| Máy chấm không kết nối được | `podman logs tyyoj-judge-prod --tail 100` | Sai `TYYOJ_BRIDGE_AUTH_KEY`, thiếu `--network=host` khi trỏ `127.0.0.1`, hoặc firewall chặn cổng TCP `9999` |
| Tự khởi chạy máy chấm lỗi | `podman image exists localhost/tyyoj-judge:latest` | Chưa bật/mount `podman.socket` (`TYYOJ_PODMAN_SOCK`) hoặc chưa build `localhost/tyyoj-judge:latest` (bấm **Thử khởi chạy lại** sau khi khắc phục) |
| Upload avatar / media lỗi | `podman logs tyyoj-backend-prod \| grep -i avatar` | Thiếu volume `avatars_data` / `media_data` hoặc proxy host đặt `client_max_body_size < 260M` |
| Cloudflared Web UI không chạy | `podman logs tyyoj-backend-prod \| grep -i cloudflared` | Không có `podman-remote` / `podman.sock` trong container backend (xem Mục 2 & Mục 4 Lựa chọn A) |

```bash
# Theo dõi log của tất cả container production cùng lúc
mkdir -p ~/logs
podman logs --follow $(podman ps --filter "name=tyyoj-" -q) 2>&1 | tee ~/logs/tyyoj-combined.log
```

---

*Tài liệu này là một phần của dự án [Toi Yêu Yuri Online Judge](https://github.com/toiyeuyuriiiiionlinejudge).*
*Phiên bản tiếng Anh: [Production Setup Guide](../PRODUCTION_SETUP.md)*
