# Mô Hình Đe Dọa & Kiến Trúc Bảo Mật

Toi Yêu Yuri Online Judge (`TYYOJ`) thực thi mã nguồn không đáng tin cậy từ người dùng, xử lý các tệp nén bộ test quản trị, lưu trữ các tệp media tải lên tùy ý, quản lý các đường hầm Cloudflare Tunnel bên ngoài và điều phối telemetry kỳ thi theo thời gian thực. Tài liệu này xác định các ranh giới tin cậy và cơ chế phòng thủ đa lớp.

## Ranh Giới Tin Cậy & Cô Lập Thành Phần

| Ranh giới | Thành phần | Biện pháp kiểm soát chính |
| --- | --- | --- |
| **Edge Proxy** | Client <-> Nginx (`:7729`) | CSP nghiêm ngặt (`script-src 'self'`), sandbox cô lập `/custom-script-sandbox.html`, `X-Frame-Options: SAMEORIGIN`, `X-Content-Type-Options: nosniff`, `Permissions-Policy`, giới hạn kết nối & tốc độ yêu cầu |
| **REST & Upload API** | Nginx -> `tyyoj-backend` (`:8000`) | Xác thực Argon2id (mật khẩu thô được miễn biến đổi HTML/script), cookie `HttpOnly; SameSite=Lax` (`tyyoj_session`) + Bearer token, RBAC nghiêm ngặt không cho phép vượt quyền chung bằng `is_staff`/`curator` + 4 cấp Admin (`owner`, `super_admin`, `content_admin`, `curator`), các cờ khả năng `can_*` tường minh, bộ giới hạn cửa sổ trượt Redis, kiểm tra SSRF, từ chối XSS chủ động, bỏ qua cache đề thi + chống gian lận Winnowing, làm sạch thông báo lỗi |
| **Real-Time Broker** | Nginx -> `tyyoj-realtime` (`:3000`) | Xác thực token khi bắt tay (handshake), giới hạn tốc độ kết nối & số WebSocket đồng thời theo IP, điều tiết tham gia/rời phòng, cưỡng chế ACL trên `admin`/`judge_status_admin`/`user:<id>` và `contest_admin:<contest_id>` (qua `GET /api/v2/contest-id/{id}/can-admin`), lọc bài nộp theo quyền riêng tư/đóng băng & che giấu telemetry máy chấm |
| **Media & Avatar** | `tyyoj-backend` `/media/:id` & `/avatars/:id.webp` + `tyyoj-media` (`:8081`) | ID hex `OsRng` 64 ký tự, `nosniff`, danh sách MIME an toàn cho phép inline, tái mã hóa ảnh đại diện WebP 1:1 phía máy chủ, proxy Camo HMAC thời gian hằng số nghiêm ngặt (giới hạn `10 MiB`, từ chối `?url=` chưa ký bằng `403`), chặn SSRF DNS/IP nội bộ |
| **Thực thi & Tunnel** | `tyyoj-judge` (`:9999`), Live IDE & `tyyoj-cloudflared` | Xác thực TCP bridge thời gian hằng số; Live IDE `tyyoj-ide-net` (`internal: true`), `--read-only`, `--cap-drop=ALL`, `pids_limit: 128`; Cloudflared `--read-only`, `--cap-drop=ALL`, `--security-opt=no-new-privileges`; cưỡng chế MLE/TLE qua `ptrace`/`wait4` trên Linux |

## Nhóm Tấn Công & Biện Pháp Giảm Thiểu

### 1. Xác Thực, Quản Lý Phiên & 2FA
- Mật khẩu sử dụng Argon2id (`tyyoj-backend/src/auth/password.rs`) và các bí mật dùng phép so sánh thời gian hằng số (`crate::security::constant_time_eq`). Mật khẩu thô được miễn khỏi các biến đổi HTML/script-injection để mọi ký tự in được tùy ý hoạt động bình thường cùng kiểm tra độ mạnh/HIBP.
- `POST /api/v2/login` (`/api/v2/auth/login`, `/api/auth/login`), `POST /api/v2/register` (`/api/v2/auth/register`, `/api/auth/register`; tuyến SPA `/register`) và `/api/v2/admin/impersonate` lưu token vào `user_tokens` và cấp `Set-Cookie: tyyoj_session=...; HttpOnly; SameSite=Lax; Path=/` (`; Secure` trên HTTPS); `GET/PATCH /api/v2/me` (`/api/v2/auth/me`) trả về/cập nhật người dùng hiện tại; `/api/auth/logout` xóa các phiên đang hoạt động trong DB và thu hồi token trên Redis.
- Trạng thái mở đăng ký công khai được lưu bền vững trong PostgreSQL `misc_config('allow_registration')` (mặc định `true` khi chưa đặt) thay vì chỉ giữ tạm trong bộ nhớ tiến trình.
- TOTP (cập nhật nguyên tử `last_totp_step`) chặn phát lại trong cửa sổ 30 giây; WebAuthn cưỡng chế `sign_count` tăng đơn điệu.

### 2. Chặn Chèn Script Chủ Động & CSP
- `reject_script_injection()` trong `tyyoj-backend/src/utils/sanitize.rs` giải mã thực thể HTML và kiểm tra đầu vào bị ngụy trang bằng khoảng trắng trên các trường không phải mật khẩu (`username`, `email`, `first_name`, `last_name`), blog, bình luận, ticket, tiểu sử, giải đáp kỳ thi, lý do cấm thi và `details` telemetry bảo mật kỳ thi, lập tức trả về `400 Bad Request` đối với các payload `<script>`, `<iframe/object/embed>`, thuộc tính `on*=` và `javascript:`/`vbscript:`/`data:text/html`.
- Script tùy chỉnh của người dùng chỉ thực thi bên trong `<iframe src="/custom-script-sandbox.html">` được sandbox dưới CSP cô lập thay vì origin chính của SPA.

### 3. An Toàn Avatar & Tải Lên Tệp
- Avatar (`POST /api/v2/user/settings/avatar`) từ chối SVG/polyglot bằng cách giải mã pixel qua bộ giải mã ảnh, cắt vuông 1:1 phía máy chủ (`min(dim, 512)`) và mã hóa lại thành WebP đã loại bỏ metadata.
- Tải lên phân đoạn (`/api/v2/uploads/*`) xác minh SHA-256 từng đoạn và giới hạn tổng dung lượng (256 MB); quy trình nạp ZIP loại bỏ đường dẫn Zip Slip, symlink và ZIP bomb.

### 4. Phòng Chống SSRF & Mã Hóa Bí Mật Tunnel
- Các URL bên ngoài (rút gọn liên kết, PDF đề bài, logo tổ chức tùy chỉnh, `media_base_url`) đi qua `tyyoj_shared::safety::validate_http_base_url` / `validate_safe_http_url`, chặn các IP riêng tư/loopback/link-local/metadata/CGNAT/ngụy trang dạng số nguyên.
- Bí mật `cloudflared` chỉ dành cho owner được mã hóa bằng HMAC-SHA256 CTR + MAC tách miền, lưu với quyền `0600` khi ghi ra đĩa, không bao giờ trả về trong API JSON và được che khỏi nhật ký container.

### 5. Cô Lập Dữ Liệu Sản Xuất Trong CI
- Cơ chế kiểm tra `TYYOJ_ENV` nghiêm ngặt giúp ngăn chặn nhầm lẫn cấu hình phát triển chạy lên cơ sở dữ liệu `tyyoj` chính thức.

### 6. Toàn Vẹn Kỳ Thi & Bộ Máy Chống Gian Lận
- **Kiểm Soát Truy Cập Đề Thi**: `GET /api/v2/contest/{key}/problem/{code}` (và `GET /api/v2/problem/{code}?contest={key}`) bắt buộc xác thực (`401`), kiểm tra quyền xem kỳ thi + đăng ký hợp lệ chưa bị truất quyền + `NOW() >= eff_start` (`403`) cho thí sinh thường, trả về đề bài và ví dụ kiểm thử nguyên vẹn không đóng dấu thủy vân.
- **Bộ Máy Đạo Văn Winnowing & Lệnh Cấm**: Nộp bài kỳ thi (`POST /api/v2/contest/{key}/problem/{code}/submit`) kiểm tra lệnh cấm tạm thời trong `contest_anticheat_bans` (`403` kèm `banned_until`), sau đó tính độ tương đồng Jaccard trên dấu vân tay Winnowing (`k = 5`, `w = 4`) theo ngôn ngữ với tối đa 250 bài nộp trước đó của người dùng khác trong cùng `(contest_id, problem_id)`. Kết quả nghi vấn ghi vào `contest_anticheat_flags`, tự động cấm khi đạt ngưỡng và phát thông báo thời gian thực tới `contest_admin:<contest_id>` (kiểm tra ACL qua `GET /api/v2/contest-id/{id}/can-admin`) và `user:<user_id>`.
