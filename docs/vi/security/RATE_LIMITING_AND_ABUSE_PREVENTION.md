# Giới Hạn Tốc Độ & Chống Lạm Dụng

`TYYOJ` áp dụng cơ chế giới hạn tốc độ (Rate Limiting) nhiều tầng: từ tầng Edge Nginx, cửa sổ trượt (sliding window) trên Redis trong `tyyoj-backend`, khóa tài khoản tạm thời khi sai mật khẩu, đến kiểm soát băng thông sự kiện WebSocket trong `tyyoj-realtime`.

## 1. Tầng Edge (`tyyoj-infra/podman/nginx.conf`)
- **Vùng giới hạn tần suất (`limit_req_zone`)**:
  - `api_general_burst` (`120r/s`, `nodelay`) dùng `burst=120` cho `/api/`, `/api/media/`, `/avatars/` và `/backgrounds/`. Các ngoại lệ là `/api/media/upload` (40), `/api/v2/uploads/` (150) và `/camo/` (60).
  - `api_auth_burst` (`120r/m`, `burst=30 nodelay`) áp dụng cho `/api/auth/`, `/api/v2/auth/`, `/api/login`, `/api/v2/login`, `/api/register` và `/api/v2/register`.
  - `limit_conn addr_conn 100` giới hạn 100 kết nối đồng thời theo địa chỉ IP.
- **Mã phản hồi**: Mọi truy cập vượt ngưỡng tại Nginx đều bị từ chối ngay lập tức với mã HTTP `429 Too Many Requests` (`limit_req_status 429; limit_conn_status 429;`).

## 2. Tầng Ứng dụng (`tyyoj-backend/src/middleware/rate_limit.rs`)
Middleware Axum sử dụng tập hợp có thứ tự trên Redis thông qua **Lua script nguyên tử** (`ZREMRANGEBYSCORE` + `ZCARD` + `ZADD`), kèm bộ nhớ cục bộ dự phòng khi Redis mất kết nối:

| Nhóm Chính sách | Endpoint Áp dụng | Ngưỡng tối đa | Cửa sổ | Khóa định danh |
| --- | --- | --- | --- | --- |
| **Chống dò mật khẩu (`Login`)** | `POST /api/v2/login`, `/api/login`, `/api/v2/auth/login`, `/api/auth/login`, `/api/v2/auth/2fa`, `/api/v2/auth/password` | **10 request** | `60s` | IP Client (`X-Real-IP` / `X-Forwarded-For`) |
| **Chống spam đăng ký (`Register`)** | `POST /api/v2/register`, `/api/register`, `/api/v2/auth/register`, `/api/auth/register` | **10 request** | `60s` | IP Client (`X-Real-IP` / `X-Forwarded-For`) |
| **Thao tác bảo mật (`2FA / Mật khẩu`)** | `POST /api/v2/user/settings/password`, `/api/v2/user/settings/2fa/*` | **15 request** | `60s` | ID Người dùng (`uid:...`) |
| **Chống spam nộp bài (`Submit`)** | `POST /api/v2/submissions`, `/api/v2/submission/submit` | **12 request** | `60s` | ID Người dùng (`uid:...` / fallback IP) |
| **Bảo vệ Live IDE (`IDE`)** | `POST /api/v2/ide/run` | **10 request** | `60s` | ID Người dùng (`uid:...` / fallback IP) |
| **Tải phân đoạn & Media (`Upload`)** | `/api/v2/uploads/*`, `/api/media/upload`, `/api/v2/admin/media/upload` | **120 request** | `60s` | ID Người dùng (`uid:...` / fallback IP) |
| **API chung (`API`)** | Các endpoint `/api/*` còn lại | **360 request** (đã đăng nhập) / **120 request** (ẩn danh) | `60s` | User ID / IP Client |

Mọi phản hồi API đều đính kèm tiêu đề chuẩn:
- `X-RateLimit-Limit`
- `X-RateLimit-Remaining`
- `X-RateLimit-Reset`
- `Retry-After` (trả về khi bị chặn `429 Too Many Requests`)

## 3. Khóa Tài khoản Khi Sai Mật khẩu
- Mỗi lần đăng nhập thất bại qua `/api/v2/login` (và các bí danh `/api/auth/login`) sẽ tăng bộ đếm `tyyoj:lock:fail:<username_lowercase>` và đặt `tyyoj:lock:blocked:<username_lowercase>` trong Redis.
- Sau **5 lần thất bại liên tiếp**, tài khoản bị tạm khóa **300 giây** (`429 Too Many Requests` kèm `Retry-After`) bất kể kẻ tấn công đổi IP nguồn.
- Đăng nhập thành công sẽ xóa ngay `tyyoj:lock:fail:<username_lowercase>` và `tyyoj:lock:blocked:<username_lowercase>`.

## 4. Giới hạn Real-Time & Dọn dẹp Phiên Upload
- **`tyyoj-realtime` (`Socket.IO`)**:
  - Tối đa **30 lần bắt tay kết nối/phút** trên mỗi IP.
  - Tối đa **20 kết nối WebSocket đồng thời** trên mỗi IP.
  - Chặn spam `join_room` / `leave_room` vượt quá **40 sự kiện / 10 giây** trên mỗi socket.
- **Phiên tải lên phân đoạn (`upload_sessions`)**:
  - Tối đa **5 phiên `uploading` đồng thời** cho mỗi người dùng.
  - Các thư mục tạm tại `/tmp/tyyoj_uploads/<uuid>` hết hạn sau **2 giờ** và được tiến trình nền dọn sạch mỗi **5 phút**.
