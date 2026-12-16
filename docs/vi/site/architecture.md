# Kiến Trúc Hệ Thống & Tổng Quan Đa Kho Chứa

> Khi nâng cấp từ 019, trước hết hãy xem [UID đề bài, URL và quyền dự thi](/vi/site/problem-identity.md).

**Toi Yêu Yuri Online Judge (`TYYOJ`)** được thiết kế theo kiến trúc phân tán hiệu năng cao, phân tách rõ ràng qua **9 kho chứa Git độc lập** thuộc tổ chức `toiyeuyuriiiiionlinejudge`.

---

## 1. Hệ Sinh Thái Kho Chứa

| Kho chứa | Công nghệ | Trách nhiệm chính |
|---|---|---|
| `tyyoj-src` | Markdown, GitHub Actions, Packaging | Kho tổng quan biên dịch từ mã nguồn & pipeline GitHub Actions build sẵn Rust lên GHCR |
| `tyyoj` | Podman Compose, Bash | Kho Product cài đặt nhanh từ Rust build sẵn + local npm (`deploy_prebuilt.sh`) |
| `tyyoj-docs-src` | Docsify (Offline) | Tài liệu biên dịch toàn bộ từ mã nguồn (`tyyoj-src`) |
| `tyyoj-docs` | Docsify (Offline) | Tài liệu Product mặc định phục vụ tại `/docs/` |
| `tyyoj-shared` | Rust | Thực thể lõi, thang độ khó dạng số (`src/difficulty.rs`), 14 phán quyết, 6 thể thức chấm kỳ thi, công thức Elo, kiểm tra SSRF URL, sắp xếp tự nhiên, khung dây `!I` + zlib |
| `tyyoj-backend` | Rust (Axum, SQLx, Redis) | REST API v2 (`:8000`), lược đồ PostgreSQL SQLx hợp nhất (`001_initial_schema.sql`), 33 quyền RBAC + 4 cấp Admin, TCP Bridge (`:9999`), avatar WebP 1:1, chặn script chủ động, bộ nhớ đệm Redis single-flight, tự động triển khai Cloudflared |
| `tyyoj-judge` | Rust (Tokio, `ptrace`, `wait4`) | Tiến trình máy chấm cô lập qua `:9999`, cưỡng chế `MLE` tức thì (`SIGKILL`), trình chấm tùy chỉnh (`testlib.h`) |
| `tyyoj-realtime` | Node.js, Socket.IO | Máy chủ WebSocket (`:3000`) hỗ trợ giới hạn kết nối theo IP và ẩn telemetry nhạy cảm |
| `tyyoj-frontend` | React 19, TypeScript, Vite, Tailwind | Ứng dụng SPA đóng gói 100% nội bộ (CodeMirror 6, KaTeX, Command Palette `Ctrl+K`, WebP, song ngữ `vi`/`en`, Light/Dark mode) |
| `tyyoj-media` | Node.js, KaTeX | Kết xuất công thức KaTeX SVG ngoại tuyến kèm LRU + Redis cache và proxy ảnh Camo HMAC chống SSRF (`:8081`) |
| `tyyoj-infra` | Podman, Nginx, Python, Bash | Cổng Nginx Ingress Port `7729`, Podman Compose & Quadlets, tự động chuyển đổi DB, sao lưu tự động và điều phối container |

---

## 2. Luồng Xử Lý & Kiến Trúc Redis-First

```text
[Trình duyệt / Thí sinh]
         │  HTTP/HTTPS (Truy cập trực tiếp hoặc Cloudflare Tunnel -> http://tyyoj-nginx:7729)
         ▼
  [Nginx Ingress :7729]  (CSP, rate limit, gzip, proxy_cache, nâng cấp WebSocket)
   ├── / ──────────────────────────────► [tyyoj-frontend dist/] (React SPA + /logo.webp)
   ├── /docs/ ─────────────────────────► [tyyoj-docs docs/] (Cổng tài liệu Docsify nội bộ)
   ├── /socket.io/ ────────────────────► [tyyoj-realtime :3000]
   ├── /api/media/ & /camo/ ───────────► [tyyoj-media :8081] ──► [Redis :6379]
   └── /api/, /media/, /avatars/ ──────► [tyyoj-backend :8000]
                                           ├── PostgreSQL 17 (:5432, pool=50, 001_initial_schema.sql)
                                           ├── Redis 7.4 (:6379, rate limit + single-flight cache + locks)
                                           ├── Podman (`tyyoj-cloudflared` & `podman.socket` rootless)
                                           ├── HTTP Proxy (`tyyoj-ide-net`, nội bộ) ──► [tyyoj-ide-runner :8090]
                                           └── TCP Bridge (:9999, !I + zlib JSON) ◄──► [tyyoj-judge]
```

> **Loại bỏ RabbitMQ (Redis-First):** TYYOJ chuẩn hóa toàn bộ giới hạn tốc độ trượt, bộ nhớ đệm gộp truy vấn single-flight, khóa phân tán và bộ đệm KaTeX SVG trực tiếp trên **Redis 7.4**, loại bỏ tiến trình RabbitMQ dư thừa để giảm tiêu thụ RAM và đơn giản hóa vận hành.

---

## 3. Lược Đồ PostgreSQL (`001_initial_schema.sql`)

Toàn bộ lược đồ PostgreSQL 17 (bao gồm định danh hex 64 ký tự bất biến `problems.uid`, `users.userid`, `contests.contestid`, `organizations.orgid`, `problem_groups.groupid`) được định nghĩa gọn trong tệp duy nhất `tyyoj-backend/migrations/001_initial_schema.sql` và nhúng lúc biên dịch qua `sqlx::migrate!("./migrations")`.

| Phân hệ | Bảng & thành phần chính |
|---|---|
| **Định danh, Xác thực & RBAC** | `users` (`admin_tier` 4 cấp, cờ khóa/tắt tiếng), `profiles` (`site_theme`, `language`, `performance_points`, tùy chọn editor/math/múi giờ, `custom_script` sandbox, `avatar_id`/`avatar_url`), `user_tokens`, `user_2fa` (TOTP `last_totp_step`), khóa WebAuthn (`sign_count`), `user_avatars`, `permissions` / `user_permissions`, `navbar`, `misc_config` |
| **Bài tập & Dữ liệu chấm** | `problems` (`difficulty_rating INTEGER` `1..=4000` mặc định `NULL`, chính sách hiển thị, bản quyền/nguồn/thẻ/dạng bài, danh sách ngôn ngữ cho phép), bảng dịch song ngữ, `testcases`, `problem_data`, `problem_testcases`, `problem_groups`, `problem_authors`, `problem_curators`, `problem_testers`, `problem_banned_users` |
| **Máy chấm & Bài nộp** | `judge_judge` (`auth_key_hash` + `auth_key_prefix`, tải, ping, slot chấm, ngôn ngữ), `languages`, `submissions`, `submission_testcases` |
| **Kỳ thi** | `contests` (chỉ mục duy nhất cục bộ cho `key` đang hoạt động, đóng băng, 6 thể thức chấm, tính rating, chế độ hiển thị), bảng dịch song ngữ, `contest_problems`, `contest_registrations`, vai trò ban tổ chức, người dùng riêng tư, người xem bảng điểm, loại trừ tính rating, cấm thi, thông báo, giải đáp |
| **Tổ chức** | `organizations`, bảng dịch song ngữ, `organization_members`, `organization_admins`, `organization_join_requests`, `organization_quota_grants`, `organization_problem_tags` |
| **Biên tập, Media & Vận hành** | `blogs`, bảng dịch song ngữ, `blog_post_authors`, `blog_tags`, `blog_post_tags`, `comments` đa hình (`target_type`/`target_id`), `tickets`/`ticket_messages`, `short_urls`, `audit_logs`, `admin_audit_logs` (bản chụp `AUD-*`, so sánh khác biệt & hoàn tác), `system_error_logs`, `media_files` (SHA-256), `upload_sessions`, cấu hình `cloudflared_config` (`id = 1`), các chỉ mục tổ hợp quy mô lớn |

### 3.1 Dọn Dẹp Lược Đồ & Thành Phần Đã Loại Bỏ

Quá trình hợp nhất đã loại bỏ các thành phần dư thừa hoặc không còn sử dụng:
- Cột `profiles.language_id`
- Cột `comments.contest_id` (đã thay bằng liên kết đa hình `target_type` / `target_id`)
- View `contest_participations`
- Các chỉ mục dư thừa `idx_organization_members_org_user` và `idx_contest_registrations_contest`
- Ràng buộc nội tuyến dư thừa `contests_key_key` (đã thay bằng chỉ mục duy nhất theo điều kiện xóa mềm)
- Cột cũ `problems.difficulty` (thang `1..=5` sao, đã thay bằng `problems.difficulty_rating`)

### 3.2 Chuyển Đổi Cơ Sở Dữ Liệu Cũ (`001`–`018`)

Cơ sở dữ liệu mới được khởi tạo trực tiếp từ `001_initial_schema.sql`. Các cơ sở dữ liệu hiện hữu từng áp dụng chuỗi migration `001`–`018` phải chạy chuẩn hóa **một lần** trước khi khởi chạy `tyyoj-backend` bản mới:

```bash
cd "$TYYOJ_ROOT/tyyoj-infra/scripts"
```

Xem [Hướng dẫn Triển khai Production — Chuyển Đổi Database Cũ](../PRODUCTION_SETUP.md#chuyển-đổi-database-cũ) để biết đầy đủ quy trình sao lưu và nâng cấp.

### 3.3 Quản Lý Tài Khoản & Hồ Sơ Admin (`002_admin_user_profile_management.sql`)

`tyyoj-backend/migrations/002_admin_user_profile_management.sql` mở rộng tiếp từ `001_initial_schema.sql`:
- **Bổ sung `users`:** `first_name`, `last_name`, `last_login`.
- **Bổ sung `profiles`:** `display_name_override`, `badges`, `display_badge`, `last_access_time`, `last_ip`, `comment_mute`, `is_unlisted`, `allow_tagging`, `internal_notes`, `ban_reason`, `ip_allowlist`, `current_contest_id`.
- **Nhóm quyền RBAC:** `auth_groups`, `group_permissions`, `user_groups` được hợp nhất với `user_permissions` khi xác thực (`src/permissions/mod.rs`).
- **Khóa Bootstrap `.env` Một Lần:** Cờ `misc_config('initial_owner_bootstrapped') = 'true'` được ghi nguyên tử trong `src/db/seeder.rs` cùng kiểm tra `EXISTS(SELECT 1 FROM users WHERE admin_tier = 'owner')`, đảm bảo thông tin `INITIAL_OWNER_*` từ `.env` hoặc `.env.production` chỉ áp dụng đúng một lần.
- **Cờ Đăng Ký Bền Vững & Phiên Làm Việc:** `misc_config('allow_registration')` lưu trữ trạng thái mở đăng ký công khai (mặc định `true` khi chưa đặt), còn `POST /api/v2/register` (tuyến SPA `/register` trong `LoginView`) ghi người dùng, hồ sơ mặc định và token phiên vào `user_tokens` cùng `Set-Cookie: tyyoj_session=...`.

### 3.4 Bộ Máy Chống Gian Lận Kỳ Thi & Dọn Dẹp Lược Đồ (`003_contest_anticheat_and_security.sql`, `004_remove_security_events_and_clean_bios.sql`)

`tyyoj-backend/migrations/003_contest_anticheat_and_security.sql` bổ sung cấu hình chống gian lận và các bảng dữ liệu kèm chỉ mục tổ hợp (trong khi `004_remove_security_events_and_clean_bios.sql` gỡ bỏ bảng telemetry chụp màn hình cũ và chuẩn hóa `&amp;` tồn đọng trong tiểu sử người dùng):
- **Bổ sung `contests`:** `anticheat_enabled` (`TRUE`), `anticheat_auto_ban` (`FALSE`), `anticheat_similarity_threshold` (`0.85`), `anticheat_flag_threshold` (`3`), `anticheat_ban_duration_minutes` (`60`).
- **`contest_anticheat_flags`:** Lưu cặp bài nộp tương đồng theo `(contest_id, problem_id, submission_id, matched_submission_id)`, `similarity` (`0.0..=1.0`), `matched_fingerprints`, `status` (`'open' | 'dismissed' | 'confirmed'`) và thông tin duyệt (`reviewed_at`, `reviewed_by`).
- **`contest_anticheat_bans`:** Lưu lệnh cấm nộp bài kỳ thi tạm thời (`reason`, `flag_count`, `banned_at`, `banned_until`, `is_active`, `unbanned_at`, `unbanned_by`).

---

## 4. Đánh Giá Độ Khó Bài Tập Dạng Số (`tyyoj-shared/src/difficulty.rs`)

Mỗi bài tập sử dụng `problems.difficulty_rating` (`INTEGER`, miền giá trị `1..=4000`, mặc định `NULL`) thay thế hệ thống phân bậc `1..=5` sao trước đây:

| Khoảng Rating | Bậc Chuẩn (Tier) | Màu Hiển Thị |
|---|---|---|
| `NULL` | Chưa xác định | Trung tính |
| `1–1199` | Newbie | Xám (Gray) |
| `1200–1399` | Pupil | Xanh lá (Green) |
| `1400–1599` | Specialist | Xanh lơ (Cyan) |
| `1600–1899` | Expert | Xanh dương (Blue) |
| `1900–2099` | Candidate Master | Tím (Violet) |
| `2100–2399` | Master | Cam (Orange) |
| `2400+` | Grandmaster | Đỏ (Red) |

- **Tương thích ngược**: Dữ liệu đầu vào hoặc bộ lọc theo thang `1..=5` sao cũ được tự động quy đổi sang `800`, `1200`, `1600`, `2000` và `2400`.
- **Thống kê hồ sơ**: `GET /api/v2/user/:username` trả về `rating_brackets` theo 8 nhóm: `<1000`, `1000-1199`, `1200-1399`, `1400-1599`, `1600-1899`, `1900-2099`, `2100-2399` và `2400+`.
- **Chỉ số Elo tài khoản (`profiles.rating`)**: Tài khoản mới khởi tạo mặc định ở `0` (`INTEGER DEFAULT 0 NOT NULL`, hiển thị trung tính chưa xếp hạng). Trong kỳ thi tính điểm đầu tiên, `tyyoj_shared::rating::calculate_ratings` dùng mốc nội bộ `1500.0` cho thí sinh `rating <= 0` khi tính thứ hạng kỳ vọng để tránh sai lệch xác suất thắng và giúp điểm sau trận phản ánh đúng thực lực.

---

## 5. Kiến Trúc Blog & Biên Tập

Hệ thống blog kết nối đồng bộ giữa REST API backend, giao diện frontend và lược đồ cơ sở dữ liệu chuẩn hóa, hỗ trợ song ngữ (`vi`/`en`) đầy đủ trong kiến trúc TYYOJ.

### 5.1 Luồng Dữ Liệu

- **Luồng đọc**: Các tuyến `/blog` và `/blog/:slug` trên frontend -> `GET /api/v2/blog` / `GET /api/v2/blog/:slug` -> bộ nhớ đệm Redis single-flight (`tyyoj:cache:blog:v1:*`) -> PostgreSQL -> Nginx (`:7729`)
- **Luồng ghi**: Trình soạn thảo blog -> `POST/PUT /api/v2/blog/:slug` -> kiểm tra SSRF cho `og_image` -> kiểm tra chặn chèn script bằng `ammonia` -> PostgreSQL -> xóa cache Redis tương ứng
- **Bình luận**: `GET/POST /api/v2/blog/:slug/comments` -> giới hạn tốc độ trượt Redis (theo IP + người dùng) -> bảng `comments` chuẩn hóa với `target_type`/`target_id` đa hình

### 5.2 Chuẩn Hóa Cơ Sở Dữ Liệu (tích hợp trong `001_initial_schema.sql`)

- Mở rộng `blogs` với `slug`, `summary`, `organization_id`, `is_public`, `is_global`, `is_sticky`, `publish_after`, `og_image`, `deleted_at`, `updated_at`
- `blog_post_authors` quan hệ nhiều-nhiều: `blog_id → user_id`
- `blog_tags` danh bạ thẻ: `name` (duy nhất), `slug` (duy nhất)
- `blog_post_tags` bảng liên kết: `blog_id → tag_id`
- Chuẩn hóa bảng `comments` với `target_type`/`target_id` hỗ trợ bình luận đa hình cho blog, bài tập và kỳ thi (không còn cột `comments.contest_id`)
- Phân quyền RBAC: `create_blog_post`, `edit_own_blog_post`, `edit_all_blog_post`, `change_blogpost`

### 5.3 Tích Hợp Frontend

- `/blog` (`BlogView`) – danh sách bài viết kèm lọc thẻ/tổ chức, tìm kiếm phân trang, chuyển đổi song ngữ
- `/blog/:slug` (`BlogPostDetailView`) – hiển thị chi tiết bài viết, bình luận và chuyển đổi bản dịch
- `/posts/new` & `/posts/:slug/edit` (`BlogEditorView`) – trình soạn thảo CodeMirror, chọn thẻ, kiểm tra URL `og_image`
- `/admin` Blogs Studio (`AdminBlogPanel`) – bảng điều khiển quản trị toàn bộ bài viết, thẻ và thông báo toàn cục
- Mọi thành phần giao diện đảm bảo đối xứng khóa dịch `vi`/`en`; thiếu khóa dịch được coi là lỗi

### 5.4 Cổng & Ingress

- Toàn bộ yêu cầu API blog đi qua cổng Nginx ingress `7729` (`http://localhost:7729/api/v2/blog`)
- Các tuyến frontend `/blog` và `/blog/:slug` chạy nội bộ trong SPA, không phụ thuộc origin ngoài
- Trang quản trị cưỡng chế kiểm tra phân quyền RBAC & cấp bậc theo từng tab (`owner` / `super_admin` hoặc quyền theo phạm vi như `add_blogpost` / `change_blogpost`)

---

## 6. Tham Chiếu Không Gian Khóa Redis-First

Redis 7.4 là broker duy nhất (không còn RabbitMQ). Mọi khóa đều nằm dưới tiền tố `tyyoj:` và được tách theo chỉ số cơ sở dữ liệu (sản xuất `0`, kiểm thử cô lập `1`).

| Mẫu khóa | Kiểu | Mục đích |
|---|---|---|
| `tyyoj:cache:{probs,prob,ranks,sb}:v1:*` | String (JSON) | Bộ nhớ đệm single-flight gộp truy vấn cho danh mục bài tập, chi tiết bài, bảng xếp hạng và bảng điểm kỳ thi; TTL có jitter chống dồn dập |
| `tyyoj:rl:{api,auth,authset,avatar,csec,ide,reg,submit,upload}:{ip,u}:*` | Sorted set / counter | Giới hạn tốc độ cửa sổ trượt theo IP máy khách và theo người dùng đã xác thực (`csec` = telemetry bảo mật kỳ thi) |
| `tyyoj:lock:rating:*` | String (owner token) | Khóa phân tán tuần tự hóa việc tính lại Elo/xếp hạng, chỉ chủ sở hữu token mới giải phóng được |
| `tyyoj:revoked:*` | String | Bản băm SHA-256 của token phiên đã thu hồi, lưu đến khi hết hạn tự nhiên |
| `tyyoj:stream:jobs:{p0,p1,p2,p3}` | Stream | Hàng đợi công việc chấm bài theo ưu tiên (`p0` cao nhất → `p3` thấp nhất) với consumer group và `XACK` |
| `tyyoj:judges:telemetry` | Hash / JSON | Nhịp tim cụm máy chấm trực tiếp: trạng thái online, ping, tải, số slot chấm và ngôn ngữ |
| `tyyoj:online_users` | ZSET (score=expiry_ms) | Trạng thái trực tuyến đa tab do `tyyoj-realtime` duy trì (TTL 90s) phục vụ Chat & tin nhắn riêng |
| `tyyoj:rl:chat:u:{uid}` | Counter / TTL | Bộ đếm chống spam tin nhắn theo người dùng (`chat_rate_limit_count / chat_rate_limit_window_secs`) |
| `@socket.io/redis-adapter` pub/sub | Pub/Sub | Phát tán Socket.IO giữa các bản sao `tyyoj-realtime` |

---

## 7. Toàn Vẹn Kỳ Thi & Bộ Máy Chống Gian Lận

```text
[Trình duyệt Thí sinh] ──(GET /contest/{key}/problem/{code})──► [tyyoj-backend]
                                                                ├── Kiểm tra xác thực + đăng ký + NOW() >= start_time
                                                                └── Đính kèm trạng thái contest_banned_until

[Bài nộp] ──► [Bộ máy Winnowing (src/utils/anticheat.rs)] ──► [tyyoj-realtime] ──► contest_admin:<contest_id>
              (k=5, w=4, Jaccard với 250 bài nộp khác trước đó) └──► [contest_anticheat_flags / bans]
```

- **Phát Hiện Đạo Văn (`tyyoj-backend/src/utils/anticheat.rs`)**: Bộ phân tách token theo ngôn ngữ (`C/C++`, `Java`, `Rust`, `Go`, `Python`, `Pascal`) loại bỏ chú thích, `#include`/`#pragma` và docstring, chuẩn hóa chuỗi/ký tự (`STR`) và số (`NUM`), giữ từ khóa ngôn ngữ và ánh xạ tên biến/hàm thành `ID`. Băm k-gram 5 token (`k = 5`, FNV-1a 64-bit), trích xuất dấu vân tay Winnowing (`w = 4`, tối thiểu 8 token đã chuẩn hóa) và tính độ tương đồng Jaccard với tối đa 250 bài nộp trước đó của người dùng khác trong cùng `(contest_id, problem_id)`.
- **Phòng Thời Gian Thực & Cưỡng Chế**: Kết quả `>= anticheat_similarity_threshold` ghi bản ghi vào `contest_anticheat_flags` và phát sự kiện `anticheat_flag` tới `contest_admin:<contest_id>` (kiểm tra ACL tại `tyyoj-realtime` qua `GET /api/v2/contest-id/{id}/can-admin`). Khi đạt `anticheat_flag_threshold` và bật `anticheat_auto_ban`, hệ thống tạo lệnh cấm tạm thời trên `contest_anticheat_bans` (`403` khi nộp bài kỳ thi) và phát `anticheat_ban` tới `contest_admin:<contest_id>` cùng `user:<user_id>`.
