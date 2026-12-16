# Hướng Dẫn Gia Cố Podman & Máy Chủ

`TYYOJ` sử dụng **Podman rootless** (`podman-compose` / systemd Quadlets) làm nền tảng chuẩn cho toàn bộ ngăn xếp dịch vụ, Live IDE sandbox và container `tyyoj-cloudflared`.

## 1. Gia Cố Container Sandbox & Cloudflared

Backend chuyển `POST /api/v2/ide/run` tới dịch vụ riêng `tyyoj-ide-runner:8090` qua HTTP với `IDE_RUNNER_SECRET`. Tệp Compose production khai báo mạng nội bộ `tyyoj-ide-net`, người dùng `ide` (UID 10001), hệ thống tệp gốc chỉ đọc, tmpfs cho `/work` và `/tmp`, `cap_drop: [ALL]`, `no-new-privileges`, giới hạn 128 PID, 2 CPU và 1024 MiB. Kiểm tra giới hạn thực tế của container trên máy triển khai.

Tương tự, `tyyoj-backend` khởi tạo `tyyoj-cloudflared` với `--cap-drop=ALL`, `--security-opt=no-new-privileges`, `--read-only`, `--restart=unless-stopped`, mount cấu hình `:ro` và mặc định chỉ trỏ nội bộ vào `http://tyyoj-nginx:7729`.

## 2. Quyền Hạn Hệ Thống Tệp & Socket Máy Chủ
- **Podman rootless**. Dùng service người dùng `tyyoj-stack` cho Compose. Chỉ cấp socket cho backend tin cậy để quản lý máy chấm và Tunnel.
- **Volume production**. Trong backend, `tyyoj_problems_data` được gắn vào `/var/problems`, `tyyoj_media_data` vào `/var/lib/tyyoj/media`, `tyyoj_avatars_data` vào `/var/lib/tyyoj/media/avatars` và `tyyoj_cloudflared_data` vào `/var/lib/tyyoj/cloudflared`. Máy chấm chỉ đọc `/var/problems`. Để Podman quản lý các volume này.
- **Dọn vùng đệm tải lên**: `/tmp/tyyoj_uploads` lưu các chunk tạm trước khi kiểm tra SHA-256 và được quét dọn tự động mỗi 300 giây.

## 3. Tách Biệt Môi Trường & Bí Mật Sản Xuất
Luôn thiết lập rõ biến `TYYOJ_ENV=production` tách biệt khỏi môi trường `development` và `test`:
- `TYYOJ_DATABASE_URL`: Mật khẩu mạnh qua `127.0.0.1` hoặc mạng nội bộ `tyyoj-net` / `tyyoj-net-prod`; bộ kiểm thử chỉ được phép kết nối vào database `tyyoj_test`.
- `TYYOJ_REDIS_URL`: Dữ liệu vận hành sử dụng Redis (`7.4`) DB `0`, kiểm thử cô lập sử dụng Redis DB `1`.
- `TYYOJ_SESSION_SECRET`, `IDE_RUNNER_SECRET`, `TYYOJ_BRIDGE_AUTH_KEY`, `CAMO_KEY`, `TYYOJ_INTERNAL_BROADCAST_SECRET`, `TYYOJ_CLOUDFLARED_ENCRYPTION_KEY`: Bắt buộc dùng chuỗi hex bí mật ngẫu nhiên tối thiểu 64 ký tự cho mỗi lần triển khai (`openssl rand -hex 32`).
