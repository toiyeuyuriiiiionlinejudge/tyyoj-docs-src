# Tự Khởi Động Toàn Hệ Thống & Phục Hồi Sau Khởi Động Lại

Tài liệu này hướng dẫn cấu hình **Toi Yêu Yuri Online Judge (`TYYOJ`)** tự động khởi động ổn định sau mỗi lần máy chủ khởi động lại (reboot) hoặc phục hồi nguồn điện bằng `systemd` và Podman rootless.

---

## 1. Kiến Trúc & Thứ Tự Khởi Động

Cả hai chế độ triển khai (Podman production gia cố bảo mật qua `podman/podman-compose.prod.yml` và chế độ phát triển lai qua `deploy_port7729.sh`) đều được điều phối theo đúng thứ tự phụ thuộc bởi mẫu `tyyoj-infra/systemd/tyyoj-stack.service.in` (được render tới `~/.config/systemd/user/tyyoj-stack.service` hoặc `/etc/systemd/system/tyyoj-stack.service`) và `tyyoj-infra/scripts/stack_autostart.sh`:

```text
1. Mạng máy chủ & Podman Socket sẵn sàng (`network-online.target` / `podman.socket`)
         │
         ▼
2. Tầng Dữ Liệu (`postgresql` + `redis` — kiểm tra bằng `pg_isready` & `redis-cli ping`)
         │
         ▼
3. Dịch Vụ Lõi (`tyyoj-ide-runner` :8090 -> `tyyoj-backend` :8000 / bridge :9999 -> `tyyoj-realtime` :3000, `tyyoj-media` :8081, `tyyoj-docs`, `tyyoj-judge`)
         │
         ▼
4. Cổng Ingress Hợp Nhất (`tyyoj-nginx` cổng 7729 — xác minh `curl -fsS http://127.0.0.1:7729/api/health`)
         │
         ▼
5. Tunnel Tùy Chọn (`tyyoj-cloudflared` — chỉ khởi chạy khi `cloudflared_config.enabled = true`, gắn đúng mạng Podman của `tyyoj-nginx` với `--restart=unless-stopped`)
```

Các thông số phục hồi mặc định trong `tyyoj-stack.service`:
- `Restart=on-failure` và `RestartSec=5s` để tự thử lại khi gặp lỗi nhất thời.
- `TimeoutStartSec=180` đủ thời gian cho PostgreSQL/Redis phục hồi sau mất điện đột ngột.
- `stack_autostart.sh` kiểm tra `/api/health` trên địa chỉ HTTP đã cấu hình trước khi hoàn tất khởi động.
- `TimeoutStopSec=330` cho phép dừng tuần tự. Tunnel và Nginx dừng trước, sau đó đến máy chấm, backend và các ứng dụng còn lại, cuối cùng là Redis và PostgreSQL. Mỗi ứng dụng có tối đa 30 giây để hoàn tất. Hãy bảo trì sau khi các tác vụ dài kết thúc.

---

## 2. Cài Đặt Nhanh (`install_autostart.sh`)

### Chế Độ Rootless `systemd --user` + Linger (Khuyến Nghị Mặc Định)

Cho phép các container Podman rootless và dịch vụ của người dùng tự khởi chạy ngay khi máy chủ bật nguồn mà không cần đăng nhập SSH trước. Mọi script tự động nhận diện thư mục gốc workspace (`$TYYOJ_ROOT`) theo vị trí chạy và hỗ trợ chỉ định tường minh qua `TYYOJ_ROOT=/opt/tyyoj` hoặc tham số `--root-dir <path>`:

Với bản production, dùng tài khoản triển khai và `TYYOJ_ROOT` ở [hướng dẫn cài đặt](../PRODUCTION_SETUP.md). Xác nhận bản cài ban đầu đã hoạt động, chính sách tường lửa đã sẵn sàng và chưa có unit hay drop-in của hệ thống khác. Trình cài đặt tạo PATH riêng. Thêm drop-in sau để dịch vụ sử dụng cùng phiên bản Compose 1.6.0. Lần khởi động đầu có thể tạo lại container nên cần thời gian bảo trì.

```bash
cd "$TYYOJ_ROOT/tyyoj-infra"
./scripts/install_autostart.sh --user --mode prod --dry-run
./scripts/install_autostart.sh --user --mode prod
dropin="$HOME/.config/systemd/user/tyyoj-stack.service.d"
mkdir -p "$dropin"
printf '[Service]\nEnvironment="PATH=%s/.tools/compose/bin:/usr/local/bin:/usr/bin:/bin"\n' "$TYYOJ_ROOT" > "$dropin/compose.conf"
systemctl --user daemon-reload
systemd-analyze --user verify tyyoj-stack.service
systemctl --user start tyyoj-stack.service
```

### Cài Đặt Toàn Hệ Thống (`--system`)

Cài đặt unit hệ thống tại `/etc/systemd/system/tyyoj-stack.service` (`WantedBy=multi-user.target`, chờ `network-online.target`, `postgresql.service` và `redis-server.service`):

```bash
cd "$TYYOJ_ROOT/tyyoj-infra"
sudo ./scripts/install_autostart.sh --system
# Hoặc truyền đường dẫn workspace tường minh:
sudo ./scripts/install_autostart.sh --system --root-dir /opt/tyyoj
```

---

## 3. Kiểm Tra Trạng Thái & Vận Hành

Chạy công cụ kiểm tra tổng hợp bất cứ lúc nào:

```bash
"$TYYOJ_ROOT/tyyoj-infra/scripts/check_autostart_status.sh"
```

Các lệnh kiểm tra trực tiếp `systemd` (dùng thêm `--user` cho chế độ mặc định, bỏ `--user` nếu cài `--system`):

```bash
systemctl --user status tyyoj-stack.service
systemctl --user is-enabled tyyoj-stack.service
loginctl show-user "$USER" -p Linger
journalctl --user -u tyyoj-stack.service -n 100 --no-pager
```

Kiểm thử khởi động lại mô phỏng không cần reboot máy thật:

```bash
systemctl --user restart tyyoj-stack.service
curl -fsS http://127.0.0.1:7729/api/health
```

---

## 4. An Toàn Dữ Liệu Khi Reboot: Khóa Bootstrap & Volume Bền Vững

- **Khóa Bootstrap `.env` Một Lần Duy Nhất**: Khi `misc_config.initial_owner_bootstrapped = 'true'` đã được ghi trong PostgreSQL (hoặc đã có tài khoản owner), mọi lần tự khởi động lại đều **tuyệt đối bỏ qua** `--seed-only` và không đặt lại mật khẩu từ `.env` hoặc `.env.production`.
- **Không Bao Giờ Xóa Volume**: `stack_autostart.sh start` giữ nguyên các volume dữ liệu (`tyyoj_pg_data`, `tyyoj_redis_data`, `tyyoj_problems_data`, `tyyoj_media_data`, `tyyoj_avatars_data`, `tyyoj_cloudflared_data`) với `--no-build`, và `ExecStop` không bao giờ gọi `down -v` hay xóa volume.

---

## 5. Xử Lý Sự Cố Thường Gặp

| Hiện tượng | Nguyên nhân | Cách khắc phục |
|---|---|---|
| Sau khi reboot dịch vụ chưa chạy cho tới khi đăng nhập | Chưa bật `linger` (`Linger=no`) | Chạy `sudo loginctl enable-linger "$USER"` rồi kiểm tra lại bằng `check_autostart_status.sh` |
| `tyyoj-cloudflared` không nối tới `tyyoj-nginx:7729` | Sai mạng Podman sau khi tạo lại container Nginx | Chạy `systemctl --user restart tyyoj-stack.service` hoặc lưu/bật lại tại **Quản trị -> Cloudflared** |
| Lỗi xung đột cổng `7729` | Tiến trình Nginx cũ bên ngoài đang giữ cổng | Xác định tiến trình đang lắng nghe (`ss -lnt '( sport = :7729 )'`) trước khi khởi chạy service |
| Dịch vụ quá thời gian khởi động lúc máy khởi động chậm | PostgreSQL/Redis phục hồi đĩa lâu | Xem nhật ký `journalctl --user -u tyyoj-stack.service -n 100 --no-pager` để kiểm tra tình trạng DB |

---

## 6. Gỡ Bỏ Sạch Sẽ (`uninstall_autostart.sh`)

Tắt và gỡ bỏ unit tự khởi động mà **không** dừng dịch vụ đang chạy hay xóa dữ liệu cơ sở dữ liệu / volume Podman:

```bash
"$TYYOJ_ROOT/tyyoj-infra/scripts/uninstall_autostart.sh" --user
```

Thêm `--stop` nếu muốn dừng luôn `tyyoj-stack.service` (các volume dữ liệu vẫn được bảo toàn nguyên vẹn):

```bash
"$TYYOJ_ROOT/tyyoj-infra/scripts/uninstall_autostart.sh" --user --stop
```

Nếu đã tạo riêng `compose.conf` theo mục 2, sau khi gỡ service hãy xóa tệp đó và nạp lại cấu hình.

```bash
rm "$HOME/.config/systemd/user/tyyoj-stack.service.d/compose.conf"
systemctl --user daemon-reload
```
