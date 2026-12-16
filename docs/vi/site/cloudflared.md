# Quản Lý Đường Hầm Cloudflared (`tyyoj-cloudflared`)

TYYOJ tích hợp tab quản trị **`Cloudflared`** dành riêng cho cấp **`owner`** tại `/admin?tab=cloudflared`, lưu trữ cấu hình trong PostgreSQL (bảng `cloudflared_config` trong `001_initial_schema.sql`) và tự động cấp phát container Podman an toàn.

> Xem thêm: [Điều Phối Podman (:7729)](deployment.md) và [Hướng dẫn Triển khai Production](../PRODUCTION_SETUP.md).

---

## 1. Bảo Mật & Lưu Trữ Bí Mật

- **Phân quyền nghiêm ngặt**: Mọi API (`GET`/`PUT /api/v2/admin/cloudflared`, `POST /api/v2/admin/cloudflared/restart`, `GET /api/v2/admin/cloudflared/logs`) sử dụng guard `RequireOwner` (`admin_tier == 'owner'`), trả về `403 Forbidden` cho `super_admin`, `content_admin`, `curator` và người dùng thường.
- **Mã hóa bí mật khi lưu trữ**: Token đường hầm và JSON chứng thực được mã hóa bằng HMAC-SHA256 CTR + Encrypt-then-MAC dẫn xuất từ `TYYOJ_CLOUDFLARED_ENCRYPTION_KEY` / `TYYOJ_SESSION_SECRET` (từ chối chạy nếu thiếu secret trong môi trường `production`). API **không bao giờ** trả khóa gốc ra phản hồi JSON (chỉ trả cờ boolean `has_token` / `has_credentials`), không ghi token vào `config.yml`, và tự động che chuỗi bí mật thành `[REDACTED]` trong nhật ký container.
- **Quyền tệp máy chủ**: Thư mục `TYYOJ_CLOUDFLARED_DIR` (mặc định `/var/cloudflared/`, ánh xạ tới `/var/lib/tyyoj/cloudflared` trong Compose/Quadlet sản xuất) đặt quyền `0700` và các tệp `config.yml` / `credentials.json` đặt quyền `0600`.

---

## 2. Cờ Bảo Mật Container Podman

Khi bật (`enabled = true`), `tyyoj-backend` tự động khởi tạo container từ image `docker.io/cloudflare/cloudflared:latest` với tên `tyyoj-cloudflared` (có thể ghi đè khi kiểm thử cô lập qua `TYYOJ_CLOUDFLARED_CONTAINER`):

- `--restart=unless-stopped`
- `--cap-drop=ALL`
- `--security-opt=no-new-privileges`
- `--read-only`
- `--network <resolved_nginx_network>` (tự động gắn theo mạng Podman của Nginx đang chạy hoặc mạng dự phòng; có thể ghi đè qua `TYYOJ_CLOUDFLARED_NETWORK`)
- `--add-host=tyyoj-nginx:host-gateway` (tự động bổ sung khi chạy trên mạng cầu nối mặc định `podman` / `bridge` hoặc khi Nginx chạy trực tiếp trên máy chủ)
- `-v <dir>:/etc/cloudflared:ro`
- `-e TUNNEL_TOKEN=...` (khi `auth_mode == "token"`) hoặc `--config /etc/cloudflared/config.yml` (khi `auth_mode == "credentials"`)

Khi tắt (`enabled = false`), hệ thống lập tức dừng và xóa container `tyyoj-cloudflared`.

---

## 3. Gắn Mạng Podman & Phân Giải DNS Đích Origin

Để tránh lỗi `502 Bad Gateway` khi `tyyoj-cloudflared` định tuyến lưu lượng tới `http://tyyoj-nginx:7729`, `tyyoj-backend` tự động đồng bộ mạng Podman của container tunnel với cấu hình Nginx đang hoạt động:

1. **Kiểm Tra Động Container & Mạng Nginx**:
   - `tyyoj-backend` liệt kê các container đang chạy qua `podman ps --format '{{.Names}}'` và chọn container Nginx đang hoạt động (`tyyoj-nginx`, `tyyoj-nginx-prod`, `tyyoj-nginx-test` khi `TYYOJ_ENV=test`, tên có tiền tố compose `*_tyyoj-nginx*` / `*-tyyoj-nginx*`, hoặc giá trị ghi đè `TYYOJ_NGINX_CONTAINER`).
   - Sau đó kiểm tra các mạng đang gắn vào container Nginx bằng lệnh:

     ```bash
     podman inspect <nginx_container> --format '{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}'
     ```

   - Khi Nginx thuộc một mạng Podman tùy chỉnh có DNS nội bộ (như `tyyoj-net`, `tyyoj-net-prod`, `tyyoj_net`, hoặc `podman_tyyoj_net`), `tyyoj-backend` truyền `--network <resolved_nginx_network>` (`resolution_mode: "nginx_container_dns"`) để `http://tyyoj-nginx:7729` phân giải trực tiếp qua DNS nội bộ của Podman (`aardvark-dns`) thay vì trả lỗi `502 Bad Gateway`.

2. **Dự Phòng Mạng Bridge & Nginx Trên Máy Chủ (`--add-host`)**:
   - Khi Nginx chạy trên mạng cầu nối mặc định của Podman (`podman` / `bridge`, nơi không bật DNS theo tên container — `resolution_mode: "nginx_container_bridge"`) hoặc khi Nginx triển khai trực tiếp trên máy chủ (ví dụ qua `scripts/deploy_port7729.sh` — `resolution_mode: "host_gateway_fallback"`), `tyyoj-backend` tự động thêm `--add-host=tyyoj-nginx:host-gateway` để `http://tyyoj-nginx:7729` đi thẳng về host gateway.
   - Khi đặt biến môi trường `TYYOJ_CLOUDFLARED_NETWORK` (`resolution_mode: "env_override"`), hệ thống cũng tự động thêm `--add-host=tyyoj-nginx:host-gateway` trừ khi mạng ghi đè trùng với mạng DNS tùy chỉnh mà container Nginx đang sử dụng.

3. **Thông Tin Runtime & Khả Năng Kết Nối Origin (`GET /api/v2/admin/cloudflared`)**:
   - `GET /api/v2/admin/cloudflared` (cùng với `PUT` và `POST /restart`) trả về các trường chẩn đoán mạng và kiểm tra đích trong `data.runtime` (`CloudflaredRuntimeStatus`):

| Trường | Kiểu | Ý nghĩa |
|---|---|---|
| `runtime.network` | `string \| null` | Mạng Podman chính đang gắn vào `tyyoj-cloudflared` (hoặc mạng đích dự kiến khi container dừng) |
| `runtime.networks` | `string[]` | Danh sách tất cả mạng Podman đang gắn vào container `tyyoj-cloudflared` |
| `runtime.nginx_container` | `string \| null` | Tên container Nginx đang chạy được nhận diện (bỏ qua nếu Nginx chạy trực tiếp trên máy chủ) |
| `runtime.resolution_mode` | `string \| null` | Chiến lược phân giải: `nginx_container_dns`, `nginx_container_bridge`, `host_gateway_fallback` hoặc `env_override` |
| `runtime.origin_url` | `string` | URL kiểm tra sức khỏe đích cho quy tắc ingress HTTP chính (mặc định `http://tyyoj-nginx:7729/api/health`) |
| `runtime.origin_reachable` | `boolean` | `true` khi kiểm tra sức khỏe đích thành công và cấu hình mạng / `--add-host` khớp nhau |
| `runtime.origin_status` | `string \| null` | Chuỗi chẩn đoán chi tiết (xác nhận HTTP 200, cảnh báo lệch mạng, thiếu `--add-host` hoặc lỗi kết nối) |

   - Nếu `runtime.origin_reachable` là `false` do lệch mạng hoặc thiếu `--add-host=tyyoj-nginx:host-gateway`, việc lưu cấu hình (`PUT /api/v2/admin/cloudflared`) hoặc khởi động lại (`POST /api/v2/admin/cloudflared/restart`) sẽ cấp phát lại `tyyoj-cloudflared` với cờ mạng chính xác.

---

## 4. Tùy Chọn Cấu Hình & Quy Tắc Ingress

- **Chế độ xác thực**: `token` (Tunnel Token quản lý qua Cloudflare Zero Trust Dashboard, không cần tệp chứng thực trên đĩa) hoặc `credentials` (Tệp JSON + `Tunnel ID` cục bộ).
- **Vận chuyển & Edge**: `protocol` (`auto | quic | http2`), `edge-ip-version` (`auto | 4 | 6`), `ha-connections` (`1..8`), `loglevel`, `transport-loglevel`, `metrics` (`0.0.0.0:<port>`), `no-autoupdate`, `grace-period`, `retries`, `warp-routing`, `proxy_address`.
- **Origin Request (`originRequest`)**: `connectTimeout`, `tlsTimeout`, `tcpKeepAlive`, `keepAliveConnections`, `keepAliveTimeout`, `noTLSVerify`, `disableChunkedEncoding`, `originServerName`, `httpHostHeader`.
- **Đích Ingress mặc định**: `http://tyyoj-nginx:7729` kèm quy tắc chặn cuối bắt buộc `http_status:404`.

---

## 5. Điều Khiển Qua Podman Unix Socket & Chẩn Đoán Lỗi Production

Trong triển khai Compose rootless (`podman/podman-compose.prod.yml`), container `tyyoj-backend-prod` không phụ thuộc vào binary CLI bên ngoài mà giao tiếp trực tiếp với daemon Podman của máy chủ:

1. **Ánh Xạ Unix Socket Rootless**:
   - Cả `scripts/deploy_prod_port7729.sh` và `scripts/stack_autostart.sh` tự động kích hoạt socket Podman người dùng (`systemctl --user enable --now podman.socket`), xác định đường dẫn động `PODMAN_SOCK` (`XDG_RUNTIME_DIR/podman/podman.sock`) và gắn `${PODMAN_SOCK}:/run/podman/podman.sock:rw` vào `tyyoj-backend-prod` kèm `PODMAN_SOCKET_PATH=/run/podman/podman.sock` và biến mạng `CLOUDFLARED_NETWORK`.
2. **Bộ Điều Khiển HTTP Qua Unix Socket (`podman_socket.rs`)**:
   - Mọi thao tác inspect mạng, kéo image (`cloudflare/cloudflared:latest`), tạo/xóa/khởi động lại container và đọc log Docker-compat chạy trực tiếp qua Unix socket (tự động fallback sang CLI `podman` khi backend chạy trực tiếp trên host).
   - Sau khi khởi động `tyyoj-cloudflared`, backend đợi `350ms` để kiểm tra container có thoát sớm hay không; nếu đường hầm sập ngay khi bật (sai token, hỏng credentials, lệch mạng), hệ thống thu thập mã thoát + log container đã che bí mật (`[REDACTED]`), lưu sự cố vào `system_error_logs` và trả về `{ error, error_id, subsystem: "cloudflared", detail, diagnostics }` cho tài khoản `owner`.
