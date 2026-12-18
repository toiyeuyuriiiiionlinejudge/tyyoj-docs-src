# REST API v2, Phân Quyền RBAC & Giao Thức Thời Gian Thực

> Khi nâng cấp từ 019, trước hết hãy xem [UID đề bài, URL và quyền dự thi](/vi/site/problem-identity.md).

Tất cả điểm cuối API được hợp nhất sau cổng Nginx **`7729`** tại `/api/v2/` (`http://localhost:7729/api/v2/`), kèm các đường dẫn xác thực tương thích tại `/api/auth/`.

---

## 1. Xác Thực, Cookie Phiên & Phân Cấp Quản Trị

- **Đăng nhập, Đăng ký & Hồ sơ**:
  - `POST /api/v2/login` (bí danh: `/api/v2/auth/login`, `/api/auth/login`, `/api/login`) — Argon2id + tự nâng cấp PBKDF2 cũ từ Django.
  - `POST /api/v2/register` (bí danh: `/api/v2/auth/register`, `/api/auth/register`, `/api/register`; tuyến SPA `/register`) — kiểm soát bởi cờ bền vững `misc_config('allow_registration')` (mặc định `true` khi chưa cấu hình; quản lý qua `PUT /api/v2/admin/config`).
  - `GET/PATCH /api/v2/me` (bí danh: `/api/v2/auth/me`, `/api/me`, `/api/auth/me`) và `POST /api/auth/logout` (`/api/v2/auth/logout`).
  - Mật khẩu thô được miễn trừ khỏi các bộ lọc biến đổi HTML/script-injection để mọi ký tự in được tùy ý hoạt động chính xác cùng kiểm tra độ mạnh/HIBP, trong khi các trường không phải mật khẩu (`username`, `email`, `first_name`, `last_name`) vẫn bị kiểm tra bởi `reject_script_injection`.
- **Phiên làm việc**: Cả đăng nhập và đăng ký đều lưu bearer token vào `user_tokens`, gắn `Set-Cookie: tyyoj_session=<token>; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000` (bổ sung `; Secure` khi chạy sau HTTPS), và trả về `{ status, token, user }` (đăng ký kèm `activation_key` và DTO `user` đầy đủ). Cả cookie `tyyoj_session`, cookie cũ `tyyoj_token` và `Authorization: Bearer` đều được chấp nhận.
- **Xác thực 2 lớp (2FA)**: Cấp phát TOTP chống phát lại theo bước thời gian (`last_totp_step`) và đăng ký WebAuthn FIDO2 kiểm tra tăng đơn điệu `sign_count`.
- **Phân cấp Admin (`admin_tier`)**:
  - `owner`: Toàn quyền hệ thống + cấu hình nhạy cảm (`media_base_url`, cấp phát đường hầm `cloudflared`, phân quyền `admin_tier`).
  - `super_admin`: Quản trị nền tảng, khóa/mạo danh người dùng, quản lý máy chấm, định mức lưu trữ media.
  - `content_admin` & `curator`: Soạn thảo/kiểm duyệt nội dung theo phạm vi và hạn mức lưu trữ (mặc định 2 GB / 512 MB).
  - Người dùng thường luôn nhận thông báo lỗi đã được làm sạch, tuyệt đối không rò rỉ stack trace hay ràng buộc nội bộ PostgreSQL.

---

## 2. Danh Mục Điểm Cuối Chính

| Phân hệ | Điểm cuối chính | Ghi chú |
|---|---|---|
| **Kiểm tra sức khỏe** | `GET /api/health`, `GET /api/v2/health` | Trả về `environment` (`development` / `test` / `production`), `database`, `redis`, `ide_runner` (`up` / `down`), `online_judges` |
| **Bài tập** | `GET/POST /api/v2/problems`, `GET/POST /api/v2/admin/problems`, `GET/PUT/DELETE /api/v2/problem/{code}`, `POST /api/v2/problem/{code}/submit`, `GET /my-last-submission`, `POST /api/v2/admin/problems/{code}/checker`, `PUT/DELETE /translations/{lang}`, `POST/GET /data` | Cache Redis single-flight, tạo nhanh tối giản (`code` + `name` -> `201 Created`), `difficulty_rating` cho phép `NULL` (**Chưa xác định** hoặc `1..=4000`), `?unrated=true`, `?min_rating=&max_rating=&sort=rating_asc\|rating_desc` (`NULLS LAST`), biên dịch tức thì custom checker (`testlib.h` đóng gói nội bộ), siêu dữ liệu `io_method`/`io_input_file`/`io_output_file`, `last_submission` theo người gọi, `short_circuit` (`false` mặc định), `testcase_visibility` (`case_verdict_only` mặc định) |
| **Người dùng & Hồ sơ** | `GET /api/v2/users`, `GET /api/v2/user/{username}`, `GET/PUT/PATCH /api/v2/me/profile` | Bảng xếp hạng công khai (ẩn tài khoản chưa kích hoạt/bị khóa/ẩn danh sách) và hồ sơ đầy đủ (`first_name`, `last_name`, `display_name_override`, `school`, `website_url`, múi giờ IANA `timezone`, `default_language`, `ui_language`, `bio`/`about`, `badges`, `display_badge`, `rating_brackets`) |
| **Chấm bài, Chấm lại & Live IDE** | `POST /api/v2/problem/{code}/submit`, `GET /api/v2/submissions`, `GET /api/v2/problem/{code}/submission/{hash}`, `GET /api/v2/submission/{id_or_hash}`, `POST /api/v2/submission/{id_or_hash}/rejudge` (`/abort`), `POST /api/v2/admin/problems/{code}/rejudge`, `POST /api/v2/contest/{key}/rejudge`, `POST /api/v2/ide/run`, `/api/v2/ide/cloud*` | Nộp bài (`201`, `status: "queued"`) cấp mã băm SHA-256 64 ký tự `public_id` + 7 ký tự `short_id` cùng `problem_code` (hỗ trợ phán quyết thành phần `PA` từ `testlib.h` `quitp()`); tra cứu chấp nhận `/{problemCode}/submission/{hash}`, tiền tố `>=7` ký tự hoặc ID số cũ; hàng đợi ưu tiên `p0 > p1 > p2 > p3`; `tyyoj-ide-runner` đảm nhiệm cả Live IDE cô lập và biên dịch custom checker |
| **Kỳ thi** | `GET/POST /api/v2/contests`, `GET/PUT/DELETE /api/v2/contest/{key}`, `/register`, `/participate`, `/scoreboard`, `/clarifications`, `/problem/{code}`, `/problem/{code}/submit`, `/export-statements` | 6 thể thức tính điểm, kiểm soát truy cập thi ảo/khán giả/riêng tư, cache bảng điểm Redis, kiểm soát giờ bắt đầu mở đề, xuất gói đề thi PDF A4 |
| **Chống Gian Lận Kỳ Thi** | `GET /api/v2/contest/{key}/anticheat`, `POST /flags/{flag_id}/dismiss`, `POST/DELETE /bans/{user_id}*`, `GET /api/v2/contest-id/{id}/can-admin` | Cờ đạo văn Winnowing theo token, cấm nộp bài kỳ thi tự động/thủ công (`403`), kiểm tra ACL realtime |
| **Cài đặt, Avatar & Hình nền** | `GET/PATCH/PUT /api/v2/user/settings`, `GET/PUT /api/v2/me/profile`, `POST/DELETE /api/v2/user/settings/avatar`, `GET /avatars/{id}.webp`, `POST/DELETE /api/v2/me/background`, `PUT /api/v2/me/background/settings`, `GET /backgrounds/{sha256}.webp` | Xử lý WebP xóa sạch EXIF: avatar 1:1 `min(dim, 512)` (cache `7d`) và hình nền giữ tỷ lệ `<= 1920x1080` (cache `1y` immutable, độ mờ đục `20..95`, độ nhòe `0..24`), đồng thời lưu đầy đủ thông tin hồ sơ cá nhân & múi giờ IANA |
| **Upload & Media** | `POST /api/v2/uploads/init`, `PUT /uploads/{id}/chunk/{idx}`, `POST /uploads/{id}/complete`, `POST /api/media/upload`, `GET /media/{id}` | Chia khối 2 MB kiểm tra SHA-256 (trần 256 MB), trình chọn Thư viện Media tập trung, kiểm tra magic bytes (`png`/`jpeg`/`webp`/`gif`/`pdf`), cho phép `inline` an toàn + fallback `attachment` |
| **Cấu hình Hệ thống & `BASE_URL`** | `GET/PUT /api/v2/admin/settings`, `GET/PUT /api/v2/admin/config` | Cấu hình động `base_url` trong `misc_config('base_url')` chỉ dành cho `owner`/`super_admin`, kiểm tra chặt scheme `http(s)://` |
| **Máy chấm Web GUI** | `GET /api/v2/status`, `GET/POST /api/v2/admin/judges`, `PUT/DELETE /admin/judges/{id}`, `POST /regenerate-key`, `POST /toggle-block` | Sinh khóa CSPRNG 64 ký tự hex, xuất mẫu cấu hình `yaml` & đoạn lệnh Podman |
| **Cloudflared (Owner)** | `GET/PUT /api/v2/admin/cloudflared`, `POST /restart`, `GET /logs` | Mã hóa token/credentials khi lưu trữ, ghi `config.yml` quyền `0600`, quản lý `tyyoj-cloudflared` |
| **Cộng đồng & Bảo vệ** | `/api/v2/blogs*`, `/organizations*`, `/tickets*`, `/comments*`, `POST /api/v2/shorten` | Chủ động `reject_script_injection` (`400 Bad Request`), kiểm tra SSRF cho mọi URL |

---

## 3. Thang Độ Khó Bài Tập & Phân Bổ Theo Mức Rating

Các bài tập sử dụng `problems.difficulty_rating` (`INTEGER NULL DEFAULT NULL`, `1..=4000`, `NULL` = **Chưa xác định**) định nghĩa trong `tyyoj-shared/src/difficulty.rs`, thay thế cột cũ `problems.difficulty` (`1..=5` sao):

| Khoảng Rating | Bậc Chuẩn (Tier) | Màu Hiển Thị |
|---|---|---|
| `NULL` / `<= 0` | Chưa xác định | Xám trung tính (Slate/Zinc) |
| `1–1199` | Newbie | Xám (Gray) |
| `1200–1399` | Pupil | Xanh lá (Green) |
| `1400–1599` | Specialist | Xanh lơ (Cyan) |
| `1600–1899` | Expert | Xanh dương (Blue) |
| `1900–2099` | Candidate Master | Tím (Violet) |
| `2100–2399` | Master | Cam (Orange) |
| `2400+` | Grandmaster | Đỏ (Red) |

- **Lọc & Sắp xếp (`GET /api/v2/problems`)**:
  - `?unrated=true` lọc riêng các bài tập chưa xác định độ khó (`difficulty_rating IS NULL`).
  - `?min_rating=<int>&max_rating=<int>` lọc bài tập trong khoảng rating dạng số.
  - `?progress_status=all|untried|partial|solved` lọc theo trạng thái hoàn thành đã chấm đầy đủ của người dùng đã đăng nhập (`untried`: chưa làm, `partial`: đã nộp nhưng chưa giải xong, `solved`: đã giải).
  - `?sort=rating_asc` / `rating_desc` sắp xếp theo `difficulty_rating` với `NULLS LAST` (đưa bài *Chưa xác định* xuống cuối danh sách); `?sort=progress&order=asc|desc` (hoặc `progress_asc` / `progress_desc`) sắp xếp theo trạng thái giải, tỉ lệ điểm đạt được, điểm cao nhất, trạng thái đã nộp và mã bài.
- **Tiến Độ Bài Tập & Bài Nộp Tốt Nhất (`GET /api/v2/problems` & `GET /api/v2/contest/{key}`)**:
  - Cả hai điểm cuối trả về `user_best_score` (`number | null` — `null` với khách chưa đăng nhập, `0.0` nếu đã đăng nhập nhưng chưa nộp), `user_is_solved` (`boolean`), `user_has_attempted` (`boolean`) và `user_best_submission_id` (`string | null` — mã băm 64 ký tự `public_id` của bài nộp `grading_phase='full'` đạt điểm cao nhất, ưu tiên `AC` rồi mới nhất khi đồng điểm).
  - Yêu cầu từ khách trên `/api/v2/problems` sử dụng khóa cache Redis cô lập theo chữ ký lọc/sắp xếp (`tyyoj:cache:probs:v1:`), còn yêu cầu đã xác thực bỏ qua cache dùng chung để không bao giờ rò rỉ tiến độ giữa các tài khoản.
- **Tương thích ngược `1..=5`**. Giá trị đầu vào hoặc bộ lọc theo thang `1..=5` cũ tự động chuyển đổi sang `800`, `1200`, `1600`, `2000` và `2400`.
- **Khoảng Rating Hồ Sơ (`GET /api/v2/user/:username`)**: Trả về `rating_brackets` qua 8 khoảng: `<1000`, `1000-1199`, `1200-1399`, `1400-1599`, `1600-1899`, `1900-2099`, `2100-2399` và `2400+`.

---

## 4. Giao Thức Thời Gian Thực Socket.IO (`/socket.io/`)

`tyyoj-realtime` ghép kênh cập nhật qua kết nối WebSocket có xác thực:
- Token khi bắt tay (`auth.token`, `Authorization: Bearer`, cookie `tyyoj_token`/`tyyoj_session`) được xác thực ngay lúc handshake khi được cung cấp (token không hợp lệ sẽ bị từ chối kết nối).
- Các luồng công khai gồm `judge_status_public`, `submissions_feed` và `contests_feed`. Đăng ký nhận tin bài nộp và kỳ thi cần được máy chủ kiểm tra quyền.
- Các phòng đặc quyền (`admin`, `judge_status_admin`, `user:<id>`, `contest_admin:<contest_id>`) cưỡng chế ACL nghiêm ngặt phía máy chủ không có ngoại lệ `is_staff`; `emit_submission_by_id` giữ đầy đủ `public_id`, `short_id` và `problem_code` trong sự kiện `submission_update`, ẩn bài nộp nháp/riêng tư khỏi luồng công khai và che phán quyết kỳ thi đang đóng băng (`?`); telemetry công khai (`judge_status_update`) loại bỏ hostname nội bộ, đường dẫn `/var/`, mức tải CPU và thông số slot chẩn đoán.
- Phòng `contest_admin:<contest_id>` xác thực quyền truy cập qua `/api/v2/auth/me` và `GET /api/v2/contest-id/{id}/can-admin` (cho phép `owner`/`super_admin`/`is_superuser`, quyền `moss_contest`, người chỉnh sửa kỳ thi/quản trị viên tổ chức hoặc thành viên ban tổ chức kỳ thi) và phát trực tiếp các sự kiện `anticheat_flag`, `anticheat_ban` (đồng thời gửi tới `user:<user_id>`) và `contest_security_event`.

---

## 5. Giao Thức TCP Bridge Cho Máy Chấm (`:9999`)

`tyyoj-backend` lắng nghe kết nối từ các worker `tyyoj-judge` trên cổng TCP `9999` theo định dạng khung độ dài big-endian `u32` + JSON nén zlib (`!I` từ `tyyoj-shared`). Mỗi máy chấm xác thực khóa bí mật theo thời gian hằng số và đồng bộ trạng thái vòng đời qua các sự kiện `judge_connected:<name>` / `judge_disconnected:<name>`.

---

## 6. API Blog & Biên Tập

| Phạm vi | Điểm cuối | Ghi chú |
|---|---|---|
| **Blogs** | `GET /api/v2/blog` (`/blogs`) | Liệt kê với `?page`, `?per_page`, `?tag`, `?org`, `?q`, `?global_only`, `?lang`; cache Redis single-flight `tyyoj:cache:blog:v1:` |
| | `GET /api/v2/blog/meta` | Tổng quan metadata blog |
| | `GET /api/v2/blog/authors-lookup` | Ánh xạ danh sách ID bài blog sang ID tác giả |
| | `GET/POST /api/v2/blog-tags` | Danh bạ thẻ: liệt kê hoặc tạo thẻ |
| | `GET/PUT/DELETE /api/v2/blog/:slug` | Lấy, cập nhật, xóa blog theo slug; kiểm tra SSRF trên `og_image` (`http(s)://`, `/media/`, `/avatars/`); từ chối script-injection qua `ammonia` |
| | `GET/POST /api/v2/blog/:slug/comments` | Bình luận có giới hạn tốc độ Redis; `DELETE /api/v2/blog/:slug/comments/:id` |
| | `PUT/DELETE /api/v2/blog/:slug/translations/:lang` | Quản lý bản dịch song ngữ `vi`/`en` |
| **Blogs Quản trị** | `GET/POST /api/v2/admin/blogs` | Admin CRUD cho tất cả blog |
| | `GET/PUT/DELETE /api/v2/admin/blogs/:id` | Admin sửa/xóa theo ID |
| | `GET/POST /api/v2/admin/blog-tags` | Admin quản lý danh bạ thẻ |
| | `DELETE /api/v2/admin/blog-tags/:id` | Admin xóa thẻ; gán lại hoặc xóa liên kết |

---

## 7. Mô Hình Phân Quyền Admin, Tổ Chức & RBAC Toàn Hệ Thống

Mọi điểm cuối thay đổi dữ liệu hoặc giới hạn quyền đều trả về `401 Unauthorized` đối với khách chưa đăng nhập và `403 Forbidden` khi thiếu quyền sở hữu rõ ràng, quyền quản trị tổ chức (`organization_admins` / `organization_members.is_admin`), vai trò kỳ thi hoặc quyền RBAC (`view_user`, `add_user`, `change_user`, `delete_user`, `change_profile`, `view_group`, `add_group`, `change_group`, `delete_group`, v.v.) — cờ `is_staff` hoặc `curator` không bao giờ tự động vượt qua kiểm tra phân quyền:

| Phạm vi | Điểm cuối | Bảo mật & Cơ chế |
|---|---|---|
| **Danh bạ Người dùng** | `GET/POST /api/v2/admin/users` | Tìm kiếm/lọc phân trang (`?q=&status=&tier=&page=&per_page=`), tạo tài khoản băm Argon2id, kiểm tra độ mạnh mật khẩu/HIBP, lọc script-injection & xác thực CIDR `ip_allowlist`; gán cấp bậc/nhóm/quyền yêu cầu `owner`/`super_admin`/`is_superuser` |
| **User Studio** | `GET/PUT/DELETE /api/v2/admin/users/:id` | Quản lý đầy đủ tài khoản, nhóm quyền (`user_groups`), quyền trực tiếp (`user_permissions`), hồ sơ mở rộng (`first_name`, `last_name`, `display_name_override`, `badges`, `display_badge`, `comment_mute`, `is_unlisted`, `ban_reason`, `internal_notes`, `ip_allowlist`, `current_contest_id`); vô hiệu hóa hoặc khóa tài khoản thu hồi ngay mọi token trong `user_tokens` & Redis; chỉ có `change_profile` không còn tự động cấp `change_user` |
| **Tổ chức** | `GET /api/v2/organization/:slug`, `PUT /settings`, `POST/DELETE /admins*`, `GET /billing` | Máy chủ tính toán tường minh các cờ khả năng `can_*` & `is_*` (luôn là `false` với khách); chặn IDOR bài tập/kỳ thi/blog chéo tổ chức (`403`); khóa rời/hạ cấp quản trị viên duy nhất (`400`) & khóa theo sức chứa |
| **Xác thực & Avatar** | `POST /api/v2/admin/users/:id/password`, `/reset-2fa`, `DELETE /webauthn/:cred_id`, `DELETE /avatar` | Đặt lại mật khẩu kiểm tra chính sách an toàn và thu hồi toàn bộ phiên đang hoạt động; cơ chế cách ly `owner` nghiêm ngặt trả về `403 Forbidden` nếu non-owner cố xem/sửa/xóa tài khoản `owner` hoặc gán `admin_tier = 'owner'` |
| **Nhóm quyền RBAC** | `GET/POST /api/v2/admin/groups` | Liệt kê `auth_groups`, `group_permissions` và danh mục chọn; tạo nhóm quyền RBAC tái sử dụng |

---

## 8. Chống Gian Lận Kỳ Thi, Thủy Vân & Telemetry Bảo Mật

### 8.1 API Chống Gian Lận Cho Ban Tổ Chức

Cấu hình trên `contests` gồm `anticheat_enabled` (mặc định `true`), `anticheat_auto_ban` (`false`), `anticheat_similarity_threshold` (`0.85`, giới hạn `0.1..=1.0`), `anticheat_flag_threshold` (`3`, giới hạn `1..=100`) và `anticheat_ban_duration_minutes` (`60`, giới hạn `1..=43200`).

| Điểm cuối | Quyền hạn | Cơ chế |
|---|---|---|
| `GET /api/v2/contest-id/{id}/can-admin` | Quản trị viên / ban tổ chức kỳ thi | Trả về `{ allowed: true }` (`403` nếu không đủ quyền) phục vụ `tyyoj-realtime` xác thực ACL phòng `contest_admin:<contest_id>` |
| `GET /api/v2/contest/{key}/anticheat` | Ban tổ chức / quyền `moss_contest` | Trả về `config`, tối đa `200` `flags` (kèm đoạn mã nguồn đối chiếu) và `200` `bans` |
| `POST /api/v2/contest/{key}/anticheat/flags/{flag_id}/dismiss` | Ban tổ chức / quyền `moss_contest` | Đánh dấu cờ nghi vấn `status = 'dismissed'` kèm `reviewed_at` và `reviewed_by` |
| `POST /api/v2/contest/{key}/anticheat/bans/{user_id}/ban` | Ban tổ chức / quyền `moss_contest` | Ban hành lệnh cấm nộp bài kỳ thi tạm thời thủ công (`reason` kiểm tra XSS, `duration_minutes` trong `1..=43200`) và phát sự kiện `anticheat_ban` |
| `POST /api/v2/contest/{key}/anticheat/bans/{user_id}/unban` (`DELETE .../bans/{user_id}`) | Ban tổ chức / quyền `moss_contest` | Hủy hiệu lực các lệnh cấm tạm thời đang hoạt động (`is_active = FALSE`, ghi `unbanned_at` và `unbanned_by`) |

### 8.2 Kiểm Soát Đề Bài Kỳ Thi, Chấm Pretest & System Testing

- **`GET /api/v2/contest/{key}/problem/{code}`** (và `GET /api/v2/problem/{code}?contest={key}`):
  - Từ chối khách chưa đăng nhập (`401`) và thí sinh thường chưa có quyền xem kỳ thi, chưa đăng ký hợp lệ/không bị truất quyền (`contest_registrations`), hoặc truy cập trước `start_time` (tôn trọng giờ bắt đầu cá nhân/thi ảo; `403`).
  - Đính kèm trạng thái `contest_banned_until` theo người dùng và trả về nội dung đề bài nguyên vẹn, không nhúng thủy vân hay lớp chặn chụp màn hình.
- **`POST /api/v2/contest/{key}/problem/{code}/submit`**: Từ chối lệnh cấm chống gian lận đang hoạt động (`contest_anticheat_bans`) hoặc cấm vĩnh viễn (`contest_banned_users`) với mã `403 Forbidden` (kèm `banned_until` cho lệnh cấm tạm thời), đồng thời chạy quét tương đồng Winnowing sau khi nộp bài đối với thí sinh thường khi `anticheat_enabled` bật.
- **`GET /api/v2/contest/{key}/export-statements`** (bí danh `GET /api/v2/contests/{key}/export-statements`; hỗ trợ `?lang=vi|en`):
  - Kiểm soát chặt chẽ quyền truy cập kỳ thi (`403` đối với khách/người dùng thường khi kỳ thi ở chế độ riêng tư, bị khóa mã truy cập chưa đăng ký hợp lệ, hoặc chưa tới `start_time`; ban tổ chức, quản trị viên toàn hệ thống và tester/người duyệt đề kỳ thi được xuất trước giờ mở đề).
  - Trả về thông tin kỳ thi (`key`, `name`, `duration_minutes`, `format_name`, `organization_name`, `site_name`, `rules_markdown`) cùng danh sách bài tập đã sắp thứ tự (`label`, `order_index`, `code`, `name`, `points`, `time_limit`, `memory_limit`, `input_file`, `output_file`, nội dung gốc `statement`/`description`, `samples`, `pdf_url`) và tuyệt đối loại bỏ trường `editorial`.
- **Chế Độ Pretest & Chấm Toàn Bộ Sau Kỳ Thi** (`contests`, `submissions`, `submission_testcases`)
  - Bảng `contests` hỗ trợ `enable_pretests`, `auto_system_test`, `system_test_pretest_passed_only`, `count_pretest_points` cùng bộ đếm tiến độ (`system_test_status`, `system_test_started_at`, `system_test_finished_at`, `system_test_total`, `system_test_completed`).
  - Phản hồi bài nộp bổ sung `grading_phase` (`"pretest"` | `"full"`), `pretest_passed`, `include_pretest_points`, `is_virtual` và cờ `is_pretest` trên từng testcase.
  - **`POST /api/v2/contest/{key}/system-test`** (RBAC: `rejudge_submission`, admin hệ thống hoặc ban tổ chức; nhận `{ "pretest_passed_only": bool }`): Chuyển nguyên tử `system_test_status` sang `'running'` (trả `409 Conflict` nếu đang chạy), bỏ qua bài thi ảo (`is_virtual = true`), đưa bài nộp chính thức hợp lệ vào hàng đợi `p3` ở chế độ `"full"` và phát sự kiện `system_test_update` tới phòng `contest:<key>`.
  - **`GET /api/v2/contest/{key}/system-test/status`**: Trả về tiến độ trực tiếp `{ system_test_status, total, completed, progress_percent, started_at, finished_at }`.
  - Trình lập lịch nền kiểm tra mỗi `3s` các kỳ thi bật `enable_pretests = TRUE AND auto_system_test = TRUE AND end_time <= NOW()` bằng khóa `FOR UPDATE SKIP LOCKED` và ghi mọi lỗi thực thi vào `system_error_logs` (`subsystem = 'contest'`).

---

## 9. Kho Mã Đám Mây Live IDE & Trình Chạy Thử Trên Trang Đề Bài

- **Trình chạy thử đa test hợp nhất (`POST /api/v2/ide/run`)**: Cả `/liveide` và `/problem/{code}` đều dùng chung trình chạy thử với `Đầu vào (Stdin)`, `Kết quả mong đợi (Expected)` và 3 thẻ chẩn đoán (`Kết quả`, `So sánh Diff` làm nổi bật khoảng trắng cuối dòng, `Biên dịch / Lỗi` nhấn nhảy thẳng tới dòng lỗi).
- **Các điểm cuối Kho Mã Đám Mây (`/api/v2/ide/cloud`)**:
  - `GET /api/v2/ide/cloud`: Liệt kê tệp của người dùng hiện tại sắp xếp theo `is_pinned DESC, updated_at DESC` (hỗ trợ `?q=`, `?folder=`, `?language=`), kèm danh sách `folders` và `quota`.
  - `GET /api/v2/ide/cloud/{id}`: Tải chi tiết `{ id, folder, filename, language, source_code, testcases, is_pinned, size_bytes, created_at, updated_at }` thuộc quyền sở hữu người gọi (`auth_user.id`).
  - `POST /api/v2/ide/cloud`: Tạo tệp Cloud mới (`201 Created`), giữ nguyên vẹn cú pháp lập trình (`<iostream>`, `<`, `>`) trong mã nguồn và kiểm tra hợp lệ `filename`/`folder`.
  - `PUT /api/v2/ide/cloud/{id}`: Cập nhật tệp, thư mục, bộ test hoặc trạng thái ghim, tự động tính lại `size_bytes` và `updated_at`.
  - `DELETE /api/v2/ide/cloud/{id}`: Xóa vĩnh viễn tệp Cloud (`{ deleted: true }`).
- **Quyền sở hữu & Hạn mức**: Khách nhận `401 Unauthorized`; truy cập chéo tài khoản nhận `404 Not Found`. Tài khoản thường giới hạn `100` tệp, `256 KB`/tệp và `5 MB` tổng dung lượng (`413 Payload Too Large`); cấp `owner` không bị giới hạn.

---

## 10. Nhật Ký Lỗi Hệ Thống, Che Bí Mật & Chẩn Đoán Theo Vai Trò

Mọi phản hồi lỗi trên `/api/*` (`4xx`/`5xx`) và panic đều được `error_logger_middleware` ghi tập trung vào bảng PostgreSQL `system_error_logs` (`010_system_error_logs.sql`) kèm mã tra cứu duy nhất **`ERR-YYYYMMDD-XXXXXX`** (`error_id`) và tự động che chuỗi nhạy cảm thành `[REDACTED]`:

- **Định Dạng Phản Hồi Kiểm Soát Bằng DB Role**:
  - **Khách, người dùng thường, `content_admin`, `curator`**: Chỉ nhận `{ "error": "...", "error_id": "ERR-..." }` tuyệt đối không lộ chi tiết nội bộ, bất kể client giả mạo header hay tham số `?debug=1`.
  - **Quản trị viên toàn quyền (`owner`, `super_admin`, `is_superuser`)**: Nhận thêm `{ "subsystem", "detail", "diagnostics": { "step", "exit_code", "stderr", "stdout", "hint" } }` ngay trong API và tại giao diện `/admin?tab=logs`.

| Điểm cuối | Phân quyền | Chức năng |
|---|---|---|
| `POST /api/v2/client-errors` | Người dùng đã đăng nhập (giới hạn `20 / 60s`) | Ghi nhận lỗi phía trình duyệt dạng chỉ-ghi, trả về `201 Created` `{ status: "recorded", error_id }` |
| `GET /api/v2/admin/logs` | `RequireGlobalAdmin` (`owner` / `super_admin` / `is_superuser`) | Tìm kiếm phân trang (`?q=&subsystem=&severity=&resolved=&page=&per_page=`) + bộ đếm tổng hợp 24h |
| `GET /api/v2/admin/logs/{id}` | `RequireGlobalAdmin` | Xem chi tiết bản ghi gồm `admin_detail` và `diagnostics_json` đã che bí mật |
| `POST /api/v2/admin/logs/{id}/resolve` | `RequireGlobalAdmin` | Đánh dấu đã xử lý / mở lại bản ghi lỗi (`is_resolved`, `resolved_at`, `resolved_by`) |
| `DELETE /api/v2/admin/logs/prune` | `RequireGlobalAdmin` | Dọn dẹp bản ghi cũ (`?older_than_days=<n>`, trả về `{ deleted_count }`) |
| `GET /api/v2/admin/judges` | `owner` / `super_admin` / `is_superuser` | Danh sách máy chấm đầy đủ kèm `auto_start`, `container_name`, `last_crash_*` và trạng thái container trực tiếp |
| `PUT /api/v2/admin/judges/{id}/auto-start` | `owner` / `super_admin` / `is_superuser` | Bật/tắt watchdog `auto_start` và cập nhật `container_name` hợp lệ (bật lại sẽ xóa `auto_start_disabled_by_crash`) |
| `POST /api/v2/admin/judges/{id}/start` | `owner` / `super_admin` / `is_superuser` | Khởi động thủ công qua cùng quy trình xác minh & ngắt mạch sự cố (trả về `error_id` + chẩn đoán khi lỗi) |
| `DELETE /api/v2/admin/judges/{id}` | `owner` / `super_admin` / `is_superuser` | Xóa bản ghi máy chấm ngoại tuyến cũ (trả `409 Conflict` nếu máy chấm đang hoạt động) |

Các điểm cuối công khai `/api/v2/status` và `/api/v2/judges` luôn loại bỏ `container_name`, `auto_start`, `last_crash_reason`, `last_crash_error_id` và thông số hạ tầng đối với người dùng thường và khách.

---

## 11. Phân Quyền Chỉnh Sửa Bài Tập & Nhật Ký Kiểm Toán Quản Trị (Audit Log + Safe Revert)

### 11.1 Cờ `can_edit` & Kiểm Soát Quyền Sửa Bài Tập

- **`GET /api/v2/problem/{code}`** và **`GET /api/v2/contest/{key}/problem/{code}`**: Trả về cờ boolean `can_edit` do máy chủ tính qua `can_user_edit_problem` (`owner`, `super_admin`, `edit_all_problem`, tác giả chính, đồng tác giả trong `problem_authors`, curator được gán trong `problem_curators`, và quản trị viên tổ chức khi đủ quyền; luôn là `false` đối với khách và người dùng thường).
- **`ProblemDetailView`**: Hiển thị nút **Chỉnh sửa (`Edit`)** (`data-testid="problem-edit-btn"`) ngay cạnh nút **Dữ liệu / Testcases**, điều hướng tới `/admin/problems/{code}` chỉ khi `can_edit === true`.
- **`GET/PUT /api/v2/admin/problems/{code}`**: Cưỡng chế `can_user_edit_problem` khi tải lẫn lưu bài tập, trả về `403 Forbidden` cho người dùng thường hoặc `curator` chưa được cấp quyền.

### 11.2 Nhật Ký Kiểm Toán Bất Biến, Xem Trước Khác Biệt & Hoàn Tác An Toàn

Mọi thao tác thay đổi dữ liệu quản trị/đặc quyền (bài tập, bản dịch bài tập, trình chấm/cấu hình, metadata gói test, kỳ thi, cấp bậc/quyền/lệnh cấm tài khoản, máy chấm, cấu hình hệ thống, đường hầm Cloudflared, bài viết blog, tổ chức, tệp Media) đều được ghi nối thêm vào bảng **`admin_audit_logs`** (`016_admin_audit_logs.sql`, đã hợp nhất vào `001_initial_schema.sql`) với mã tham chiếu **`AUD-YYYYMMDD-XXXXXX`**, `actor_user_id`, `actor_username`, `actor_role`, `client_ip`, `action` (`'create' | 'update' | 'delete' | 'revert'`), `before_snapshot`, `after_snapshot`, `changed_fields`, `revertible` và `reverted_from_audit_id`.

- **Tự Động Che Bí Mật**: Mật khẩu, `password_hash`, `totp_secret`, `tunnel_token`, `credentials_json`, `auth_key` máy chấm và các token nội bộ được loại bỏ hoặc thay thế thành `[REDACTED]` trước khi lưu. Các thao tác tải tệp ZIP nhị phân, cập nhật token Cloudflared, xoay khóa máy chấm và Media được đánh dấu `revertible = false`.
- **Chỉ Ghi Nối Thêm (Append-Only)**: Không tồn tại điểm cuối `DELETE` cho `admin_audit_logs`. Mỗi lần hoàn tác tạo thêm một bản ghi mới có `action = 'revert'` liên kết qua `reverted_from_audit_id`.
- **Cơ Chế Bảo Vệ An Toàn Khi Hoàn Tác**:
  - Hoàn tác `problem_checker` khôi phục `checker`, `checker_args`, `custom_checker_file`, ghi lại `checker_source` ra đĩa, tổng hợp lại `init.yml` và tự động biên dịch lại với `testlib.h` qua `compile_and_store_problem_checker`.
  - Hoàn tác `user` khóa dòng `FOR UPDATE` trong transaction, chặn hành vi **tự khóa/tự hạ quyền bản thân** và chặn hạ cấp/vô hiệu hóa **chủ sở hữu (`owner`) hoạt động cuối cùng** (`409 Conflict`).
  - Hoàn tác `site_settings` cập nhật bảng `misc_config` (`base_url`, `media_base_url`, `allow_registration`) đồng thời đồng bộ lại `SITE_CONFIG` trong bộ nhớ.

| Điểm cuối | Phân quyền | Mục đích |
|---|---|---|
| `GET /api/v2/admin/audit-logs` | `RequireGlobalAdmin` (`owner` / `super_admin` / `is_superuser`) | Tìm kiếm & lọc phân trang (`?q=&actor=&entity_type=&action=&revertible=&from=&to=&page=&per_page=`) kèm chỉ số KPI 24h |
| `GET /api/v2/admin/audit-logs/{id}` | `RequireGlobalAdmin` | Xem chi tiết bản ghi (theo `id` hoặc `AUD-...`) gồm ảnh chụp đã che bí mật, danh sách `diffs` và `child_reverts` |
| `GET /api/v2/admin/audit-logs/{id}/revert-preview` | `RequireGlobalAdmin` | So sánh trạng thái hiện tại (`current_snapshot`) với mục tiêu hoàn tác (`target_snapshot`), trả về `diffs`, `warnings`, `can_revert`, `blocked_reason` |
| `POST /api/v2/admin/audit-logs/{id}/revert` | `RequireGlobalAdmin` | Khôi phục nguyên tử `before_snapshot` trong transaction (tùy chọn `{ "note" }`), biên dịch lại checker nếu cần và ghi bản ghi `action = 'revert'` mới |

---

## 12. Đấu Trường PvP (Chế Độ 1v1) & Điểm Danh Mỗi Ngày (UTC+7)

TYYOJ cung cấp **Đấu trường PvP xếp hạng 1v1** theo thời gian thực cùng hệ thống điểm **`pvp_points`** tích lũy qua từng trận đấu và tính năng **Điểm danh mỗi ngày theo chuỗi (UTC+7 `Asia/Ho_Chi_Minh`)**.

### 12.1 Quy Tắc Điểm Danh Hàng Ngày (`Asia/Ho_Chi_Minh`)

- Mỗi ngày dương lịch theo múi giờ `UTC+7` (`00:00`–`23:59 +07:00`), tài khoản đăng nhập được nhận thưởng 1 lần theo chu kỳ **7 ngày liên tiếp** (mặc định `[10, 15, 20, 25, 30, 40, 60]`).
- Nếu bỏ lỡ 1 ngày, `checkin_streak` đặt lại về `1` ở lần điểm danh tiếp theo (vẫn giữ nguyên kỷ lục `checkin_best_streak`). Mọi giao dịch cộng/trừ điểm đều được ghi lịch sử vào `pvp_point_ledger`.
- **Điểm cuối**:
  - `GET /api/v2/checkin/status`: Trả về `{ checked_in_today, current_streak, best_streak, effective_display_streak, next_cycle_day, today_reward, rewards_7d, pvp_points, next_reset_at_utc }`.
  - `POST /api/v2/checkin/claim`: Cộng điểm hôm nay trong transaction (`200 OK`) hoặc trả `409 Conflict` nếu hôm nay đã điểm danh.

### 12.2 Ghép Cặp 1v1, Chọn Bài Tự Động & Theo Dõi Hiện Diện

- **Điều kiện số dư & Khóa né trận**: Tham gia hàng đợi (`POST /api/v2/pvp/queue/join`) yêu cầu `pvp_points >= stake_points` (mặc định `20`), chặn tài khoản đang chịu phạt `pvp_queue_ban_until` (`429 PVP_QUEUE_BANNED`) và trả về `state: "queued" | "ready_check" | "matched"`.
- **Xác nhận vào trận 15 giây & Ưu tiên xếp lại**: Ghép cặp ưu tiên `priority_boost DESC, queued_at ASC`, tạo phiên chờ `pvp_ready_checks` (`pvp_ready_check_created` / `pvp_ready_check_update`). Cả hai xác nhận qua `POST /api/v2/pvp/ready-check/{id}/respond` (`accept`) để khởi tạo trận đấu. Nếu từ chối hoặc quá hạn, hệ thống phát `pvp_ready_check_cancelled`, phạt tuyến tính theo ngày `min(pvp_ready_penalty_max_secs, pvp_ready_penalty_base_secs * daily_miss_count)` (mặc định `15s * N`, tối đa `86400s`, đặt lại lúc 00:00 UTC+7) và đưa đối thủ hợp lệ trở lại đầu hàng đợi (`priority_boost = 1`).
- **Bảng xếp hạng hợp nhất & Hồ sơ cá nhân**: `/api/v2/rankings` (bí danh `/api/v2/users`) hỗ trợ `tab=overall|pvp|streak` (có `win_rate` cho PvP; tính chuỗi thực UTC+7 cho Streak) song song `GET /api/v2/leaderboard/streaks`. `GET /api/v2/user/{username}` trả về `pvp_stats` (kèm tối đa 5 trận gần nhất) và `checkin_stats`, còn `GET /api/v2/auth/me` trả thêm `checked_in_today`, `checkin_enabled` và `pvp_queue_ban_until`.
- **Biên độ ghép cặp mở rộng dần**: Tự động ghép đôi thủ có mức chênh rating gần nhất trong các khung mở rộng (`±200` dưới `15s`, `±400` dưới `30s`, `±800` dưới `45s`, bất kỳ từ `45s`) với khóa dòng `FOR UPDATE SKIP LOCKED`.
- **Chọn bài công bằng**: Tính điểm mục tiêu từ trung bình `profiles.rating` hai người (nếu cả hai `0`, lấy trung bình các bài đã `AC` có độ khó, hoặc chọn ngẫu nhiên thuần túy khi chưa giải bài nào), mở rộng dải rating `[±200, ±400, ±800, bất kỳ]` và luôn loại trừ bài mà một trong hai người đã `AC` trước đó.
- **Bảo mật bài nộp & Thắng tức thì khi AC**: Bài nộp trong trận PvP đang diễn ra (`POST /api/v2/pvp/match/{id}/submit`) được ẩn khỏi đối thủ và danh sách công khai. Người đầu tiên đạt `AC` (`grading_phase = 'full'`) thắng ngay lập tức (`+stake_points` cho người thắng / `-stake_points` cho người thua, không âm dưới `0`).
- **Ân hạn mất kết nối 5 phút & Thẻ Vào lại nổi toàn cục**: Rời trang `/pvp/match/{id}` hoặc mất kết nối gửi tín hiệu `POST /api/v2/pvp/match/{id}/presence` (`{ "state": "left" }`, bắt đầu đếm ngược `300s` tới `forfeit_deadline`). Quay lại đấu trường gửi `{ "state": "connected" }` để hủy hẹn giờ thua. Quá hạn `forfeit_deadline`, bộ giám sát xử `forfeit_disconnect`; nếu cả hai cùng quá hạn, xử `draw_both_disconnect` và trừ `draw_penalty_points` mỗi bên.
- **Phân định thắng thua khi hết giờ 1 giờ**: Hết `duration_secs` (mặc định `3600s`) xét lần lượt: (1) `best_score` cao hơn, (2) tổng `(best_score_at - started_at) + wrong_subs_before_best * wrong_sub_penalty_secs` thấp hơn (`300s` phạt mỗi lần nộp sai trước khi đạt điểm cao nhất), (3) ít lần nộp hơn (`submission_count`). Nếu bằng nhau hoàn toàn, xử `draw_timeout` (`-draw_penalty_points` mỗi bên, luôn ràng buộc `0 <= draw_penalty_points < stake_points`).

| Điểm cuối | Phân quyền | Mục đích |
|---|---|---|
| `GET /api/v2/pvp/overview` | `AuthUser` | Thông số PvP cá nhân, hàng đợi hiện tại, `pending_ready_check`, trạng thái khóa hàng đợi, `queue_size`, `active_match` và cấu hình |
| `POST /api/v2/pvp/queue/join` | `AuthUser` | Vào hàng đợi `1v1` (`400` nếu tắt PvP/thiếu điểm, `429 PVP_QUEUE_BANNED` khi đang bị khóa, `409` nếu đang đấu/chờ xác nhận) |
| `POST /api/v2/pvp/queue/leave` | `AuthUser` | Hủy tìm trận khỏi hàng đợi |
| `POST /api/v2/pvp/ready-check/{id}/respond` | Đấu thủ được ghép | Xác nhận sẵn sàng (`accept`) hoặc từ chối (`decline`) phiên chờ 15 giây |
| `GET /api/v2/pvp/active` | `AuthUser` | Tóm tắt trận đang diễn ra, phiên chờ xác nhận và khóa hàng đợi cho hộp thoại toàn cục |
| `GET /api/v2/pvp/match/{id}` | Đấu thủ trong trận | Đề bài độc lập, chỉ số hai bên (ẩn mã nguồn đối thủ) và bài nộp của riêng người gọi (`403` với người ngoài) |
| `POST /api/v2/pvp/match/{id}/presence` | Đấu thủ trong trận | Cập nhật trạng thái `connected` hoặc `left` (hỗ trợ cả `application/json` & `text/plain`) |
| `POST /api/v2/pvp/match/{id}/submit` | Đấu thủ trong trận | Nộp lời giải riêng cho trận PvP đang diễn ra |
| `POST /api/v2/pvp/match/{id}/surrender` | Đấu thủ trong trận | Đầu hàng ngay lập tức (`finish_reason = 'surrender'`) |
| `GET /api/v2/pvp/history` | `AuthUser` | Lịch sử trận PvP cá nhân phân trang (`outcome`, tỉ số, lý do kết thúc, `points_delta`) |
| `GET /api/v2/pvp/leaderboard` / `GET /api/v2/rankings?tab=pvp` | Công khai | Bảng xếp hạng PvP kèm `win_rate` theo `pvp_points DESC, pvp_wins DESC, id ASC` |
| `GET /api/v2/leaderboard/streaks` / `GET /api/v2/rankings?tab=streak` | Công khai | Bảng xếp hạng Chuỗi điểm danh theo trạng thái UTC+7 thực tế |
| `GET /api/v2/admin/checkin/overview` | `RequireGlobalAdmin` | Thống kê KPI Điểm danh, nhật ký điểm danh gần đây và Top chuỗi điểm danh |
| `PUT /api/v2/admin/checkin/settings` | `RequireGlobalAdmin` | Bật/tắt `checkin_enabled` và chỉnh mốc thưởng 7 ngày (ghi `admin_audit_logs`) |
| `POST /api/v2/admin/checkin/users/{user_id}/adjust` | `RequireGlobalAdmin` | Điều chỉnh chuỗi hiện tại/kỷ lục hoặc đặt lại điểm danh hôm nay (ghi kiểm toán) |
| `GET /api/v2/admin/pvp/overview` | `RequireGlobalAdmin` | Giám sát hàng đợi, phiên chờ Ready-Check, trận đấu và danh sách khóa hàng đợi |
| `GET/PUT /api/v2/admin/pvp/settings` | `RequireGlobalAdmin` | Xem hoặc cập nhật cấu hình PvP, khóa né trận & thưởng 7 ngày (`draw_penalty_points < stake_points`), ghi `site_settings` |
| `POST /api/v2/admin/pvp/matches/{match_id}/cancel` | `RequireGlobalAdmin` | Hủy an toàn trận đang diễn ra với lý do `admin_cancelled` và 0 biến động điểm (ghi kiểm toán) |
| `POST /api/v2/admin/pvp/users/{user_id}/adjust` | `RequireGlobalAdmin` | Điều chỉnh `pvp_points` (ghi `pvp_point_ledger`) và/hoặc gỡ khóa hàng đợi (ghi kiểm toán) |

---

## 13. Vai Trò Đã Xác Thực (50 MiB), Kho Ảnh WebP Không Suy Giảm & Hệ Thống Chat 5 Kênh

### 13.1 Vai Trò Verified User, Trạng Thái Xác Thực Email & Hạn Mức Lưu Trữ

- **Hạn mức lưu trữ (`users.is_verified` & `users.storage_quota_bytes`)**:
  - Tài khoản thường chưa xác thực (`is_verified = false`, `admin_tier = 'none'`): hạn mức `0 byte` (`403 VERIFIED_ROLE_REQUIRED`).
  - **Tài khoản Đã xác thực (`Verified User`)** (`is_verified = true`, bật qua `PUT /api/v2/admin/users/{id}/verified`): mở khóa **`52.428.800` byte (`50 MiB`)** dùng chung cho Kho ảnh cá nhân (`/media`) và đính kèm ảnh trong Chat (`POST /api/v2/media/me/upload`, ghi nhật ký `admin_audit_logs`).
  - Nhân sự / Quản trị / Chủ sở hữu (`is_staff = true`, `is_superuser = true`, hoặc `admin_tier != 'none'`): không giới hạn dung lượng trừ khi cấu hình giới hạn riêng.
- **Trình giữ chỗ Xác thực Email (`"in_development"`)**:
  - `GET /api/v2/auth/verification-status`: trả về `{ is_verified, verified_at, verified_method, smtp_status: "in_development", used_bytes, quota_bytes, remaining_bytes }`.
  - `POST /api/v2/auth/verification/smtp/request`: trả về `501 Not Implemented` kèm `{ status: "in_development" }` trong khi tính năng gửi email tự động đang được hoàn thiện.

### 13.2 Tối Ưu Ảnh WebP Không Suy Giảm Mức Tối Đa (`tyyoj-media`)

- Điểm cuối nội bộ `POST /internal/compress-webp` trong `tyyoj-media` (xác thực qua `x-tyyoj-internal-key`, hoàn toàn ẩn khỏi Nginx công khai) kiểm tra định dạng qua chữ ký nhị phân (`PNG`, `JPEG`, `WebP`, `GIF`, `BMP <= 20 MiB`), nén ảnh tĩnh thành **WebP không suy giảm (`VP8L`)** (`cwebp -lossless -z 9 -m 6 -mt -metadata none`), giữ nguyên hoạt ảnh cho GIF nhiều khung hình (`gif2webp -m 6 -min_size -mt -metadata none`) và xóa toàn bộ siêu dữ liệu EXIF/ICC.
- Giao dịch PostgreSQL khóa `FOR UPDATE` chỉ ghi nhận dung lượng `size_bytes` thực tế sau nén, hoàn nguyên và xóa tệp tạm ngay nếu vượt quá hạn mức (`413 STORAGE_QUOTA_EXCEEDED`).
- `/api/v2/admin/media/upload` mặc định giữ nguyên byte gốc cho mọi tệp quản trị và kích hoạt nén WebP không suy giảm khi gửi header tùy chọn `x-tyyoj-compress-webp: true`.

### 13.3 Hệ Thống Chat Thời Gian Thực 5 Kênh, Khóa Chống Gian Lận & Kiểm Duyệt

| Kênh Chat | Mã kênh chuẩn hóa | Quy tắc truy cập & riêng tư |
|---|---|---|
| Phòng chung | `global:lobby` | Mở cho mọi tài khoản đã đăng nhập trừ khi bị khóa bởi PvP/Kỳ thi hoặc bị khóa chat |
| Tin nhắn riêng | `dm:<min_uid>:<max_uid>` | Cưỡng chế quyền riêng tư `users.chat_allow_dm` (`everyone | org_only | none`), danh sách chặn `chat_user_blocks` và trạng thái "Đã xem" |
| Tổ chức | `org:<organization_id>` | Giới hạn chặt chẽ cho thành viên và quản trị viên tổ chức (`is_org_member_user` / `is_org_admin_user`) |
| Chat trận PvP | `pvp:<match_id>` | Chỉ đấu thủ tham gia trận và quản trị toàn cục; hoạt động độc lập khi các kênh ngoài bị khóa |
| Chat Kỳ thi & Hỏi đáp | `contest:<contest_id>` | Thông báo từ Ban tổ chức và Hỏi đáp riêng tư thí sinh ↔ BTC (`clarification_only` trong lúc thi, tự động chuyển sang `open` sau khi kỳ thi kết thúc) |

- **Khóa Chống Gian Lận Phía Máy Chủ (`check_user_chat_lock`)**:
  - Khi đang trong trận PvP 1v1 (`pvp_matches.status = 'active'`), các API và phòng Socket.IO ngoài (`global`, `dm`, `org`) trả về **`403 CHAT_LOCKED_IN_PVP`** — chỉ cho phép trao đổi trong kênh `pvp:<match_id>`.
  - Khi đang tham gia kỳ thi có `contests.lock_external_chat = true`, mọi kênh ngoài bị khóa với mã **`403 CHAT_LOCKED_IN_CONTEST`** — chỉ cho phép kênh `contest:<contest_id>`.
- **Điểm cuối chính**:
  - `GET /api/v2/chat/bootstrap`, `POST /api/v2/chat/dm`, `GET /api/v2/chat/contest/{key}/channel`, `GET /api/v2/chat/pvp/{match_id}/channel`
  - `GET/POST /api/v2/chat/channels/{id}/messages` (JSON + multipart nén ảnh WebP), `POST .../read`, `POST .../typing`, `GET /api/v2/chat/channels/access`
  - `PUT/DELETE /api/v2/chat/messages/{id}`, `POST /api/v2/chat/messages/{id}/reactions`, `POST /api/v2/chat/messages/{id}/pin`
  - `GET/PUT /api/v2/chat/privacy`, `GET/POST /api/v2/chat/blocks`, `DELETE /api/v2/chat/blocks/{user_id}`, `GET /api/v2/chat/presence`, `GET /api/v2/chat/users/search`
  - `GET /api/v2/admin/chat/overview`, `PUT /api/v2/admin/chat/settings`, `GET /api/v2/admin/chat/messages`, `GET/POST /api/v2/admin/chat/mutes`, `POST /api/v2/admin/chat/mutes/{id}/lift` (tất cả đều ghi `admin_audit_logs`).

---

## 14. Khóa Kỳ Thi Chính Thức, Theo Dõi Kỳ Thi Ưu Tiên, Nén Hai Chiều & Tải Tệp Song Song `pwrite`

### 14.1 Khóa Kỳ Thi Chính Thức (`is_official`) & Trình Theo Dõi Kỳ Thi

- **Khóa Kỳ Thi Chính Thức Phía Máy Chủ (`contests.is_official = TRUE`):**
  - Khi thí sinh thường đang trong phiên thi **trực tiếp** chính thức (`is_virtual = FALSE`, `left_at IS NULL`, `NOW() < ends_at`), mọi yêu cầu truy cập hoặc nộp bài vào kỳ thi khác (`GET /api/v2/contest/{key}`, `POST .../register`, đề/nộp bài thuộc kỳ thi khác) sẽ trả về `403 Forbidden` kèm `{ "error": "OFFICIAL_CONTEST_LOCK_ACTIVE", "official_contest": { id, key, name, ends_at } }`.
  - Quản trị viên/điều phối viên (`owner`, `super_admin`, `admin`, `moderator`, `is_staff`, `is_superuser`), ban tổ chức/tester kỳ thi, thi ảo (`is_virtual = TRUE`) và luyện tập bài lẻ không bị khóa.
- **Kỳ Thi Ưu Tiên (Tối Đa 1) & API Theo Dõi:**
  - `PUT /api/v2/user/priority-contest` (`{ "contest_id": number | null }`): Ghim tối đa 1 kỳ thi chưa kết thúc vào `profiles.priority_contest_id`.
  - `GET /api/v2/user/active-contests-tracker`: Trả danh sách kỳ thi đang theo dõi theo thứ tự **Chính thức đang thi > Ưu tiên > Sắp kết thúc sớm nhất** cho thanh `FloatingContestTracker` góc dưới trái.

### 14.2 Giải Nén Gzip Hai Chiều, `ETag` `304` & Tải Lên Song Song `pwrite`

- **Nén hai chiều & `ETag`:** Axum tích hợp `RequestDecompressionLayer` cùng `CompressionLayer` (tuân thủ `DefaultBodyLimit`), còn các API công khai (`/api/v2/problems`, `/api/v2/contests`, `/api/v2/blog`, `/api/v2/rankings`, `/api/v2/languages`) phát sinh `ETag` SHA-256 và trả `304 Not Modified` khi khớp `If-None-Match`.
- **Phiên tải tệp song song có khôi phục (`upload_sessions`):**
  - `POST /api/v2/uploads/sessions` (bí danh `/api/v2/uploads/init`) cấp phát sẵn `staged.bin` (`0600`) và trả về `max_concurrency` (`TYYOJ_UPLOAD_MAX_CONCURRENCY`, mặc định `6`).
  - `PUT /api/v2/uploads/sessions/{id}/chunks/{index}` nhận phân đoạn song song bất kể thứ tự, đối chiếu `X-Chunk-SHA256` (`422 CHUNK_CHECKSUM_MISMATCH`), ghi thẳng bằng `pwrite(2)` (`FileExt::write_all_at`) và cập nhật nguyên tử `received_chunk_meta` (`jsonb ||`).
  - `GET /api/v2/uploads/sessions/{id}` hỗ trợ tiếp tục phần còn thiếu; `POST .../finalize` băm luồng 1 MiB kiểm tra toàn vẹn toàn tệp (`422 FILE_CHECKSUM_MISMATCH`); `DELETE .../sessions/{id}` hủy phiên và xóa tệp tạm.


