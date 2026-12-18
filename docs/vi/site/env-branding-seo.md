# Tham Chiếu `.env.production`, Thương Hiệu Động & SEO

TYYOJ tập trung toàn bộ cấu hình tên miền, nhận diện thương hiệu, tối ưu công cụ tìm kiếm (SEO), công tắc tính năng, giới hạn hệ thống, khóa bảo mật và lịch sao lưu vào một tệp duy nhất: `.env.production`.

---

## 1. Bảng Tham Chiếu `.env.production` Đầy Đủ

### Tên Miền, HTTPS, Cổng & Ingress

| Biến môi trường | Mặc định | Mục đích |
|---|---|---|
| `TYYOJ_PUBLIC_DOMAIN` | `127.0.0.1:7729` | Tên miền công khai chính dùng tạo canonical URL, sitemap và CORS |
| `TYYOJ_PUBLIC_SCHEME` | `https` *(hoặc `http` nếu localhost)* | Giao thức mặc định khi chưa đặt `TYYOJ_PUBLIC_BASE_URL` |
| `TYYOJ_PUBLIC_BASE_URL` | *tự suy diễn* | URL gốc công khai tường minh (ví dụ `https://oj.example.com`) |
| `TYYOJ_HTTP_PORT` | `7729` | Cổng HTTP của Nginx ingress |
| `TYYOJ_BRIDGE_PORT` | `9999` | Cổng TCP bridge cho máy chấm từ xa |
| `TYYOJ_TRUST_PROXY` | `true` | Tin cậy header `X-Forwarded-*` từ reverse proxy / tunnel phía trước |
| `TYYOJ_ALLOWED_ORIGINS` | `${TYYOJ_PUBLIC_BASE_URL}` | Danh sách origin cho phép CORS |

### Thương Hiệu & Nhận Diện Toàn Hệ Thống

| Biến môi trường | Mặc định | Mục đích |
|---|---|---|
| `TYYOJ_ENV_LOCK_BRANDING` | `false` | Khi `true`, `.env.production` luôn ghi đè cấu hình thương hiệu/SEO mỗi lần khởi động và khóa tab chỉnh sửa ở `/admin` |
| `TYYOJ_SITE_NAME` | `Toi Yêu Yuri Online Judge` | Tên đầy đủ hiển thị trên tiêu đề trang, PDF đề thi, WebAuthn và UI |
| `TYYOJ_SITE_SHORT_NAME` | `TYYOJ` | Tên viết tắt trong manifest và hậu tố tiêu đề |
| `TYYOJ_NAVBAR_TITLE` | `TYYOJ` | Dòng 1 tên thương hiệu trên thanh điều hướng & chân trang (dùng `TYYOJ_SITE_SHORT_NAME` nếu trống; giữ nguyên chữ hoa/thường) |
| `TYYOJ_NAVBAR_SUBTITLE` | `Online Judge` | Dòng 2 phụ đề thanh điều hướng & chân trang (đặt `""` hoặc xóa trống trong Admin để ẩn dòng 2 và căn giữa dòng 1) |
| `TYYOJ_SITE_TAGLINE` | *khẩu hiệu mặc định* | Khẩu hiệu tại trang chủ & thẻ mô tả |
| `TYYOJ_SITE_DESCRIPTION` | *mô tả chuẩn SEO 120–160 ký tự* | Thẻ meta description mặc định và manifest PWA |
| `TYYOJ_SITE_KEYWORDS` | `online judge,...` | Từ khóa SEO mặc định |
| `TYYOJ_SITE_LOGO_URL` | `/logo.webp` | Đường dẫn/URL logo chính (`/branding/logo.webp` khi tùy biến) |
| `TYYOJ_SITE_FAVICON_URL` | `/favicon.ico` | Đường dẫn biểu tượng tab trình duyệt |
| `TYYOJ_SITE_OG_IMAGE_URL` | `/og-image.png` | Ảnh xem trước OpenGraph (`1200x630`) |
| `TYYOJ_SITE_THEME_COLOR` | `#ec4899` | Mã màu `#RRGGBB` cho trình duyệt & PWA manifest |
| `TYYOJ_DEFAULT_LOCALE` | `vi` | Ngôn ngữ mặc định (`vi` hoặc `en`) |
| `TYYOJ_DEFAULT_THEME` | `system` | Giao diện sáng/tối mặc định (`light`, `dark`, hoặc `system`) |
| `TYYOJ_DEFAULT_MATH_ENGINE` | `katex` | Bộ kết xuất công thức mặc định cho khách & tài khoản mới (`katex`, `mathjax`, hoặc `svg`) |
| `TYYOJ_MEDIA_MATH_ENGINE` | `mathjax` | Bộ dựng ảnh vector SVG phía máy chủ trong `tyyoj-media` (`mathjax`, `katex`, hoặc `auto`) |
| `TYYOJ_FOOTER_TEXT` | `© 2026 Toi Yêu Yuri Online Judge (TYYOJ)` | Dòng bản quyền ở chân trang |
| `TYYOJ_CONTACT_EMAIL` | *(trống)* | Email liên hệ công khai ở chân trang |
| `TYYOJ_GITHUB_URL` | URL tổ chức | Liên kết GitHub ở chân trang |
| `TYYOJ_DISCORD_URL` | *(trống)* | Liên kết máy chủ Discord |

### Điều Khiển SEO & Công Cụ Tìm Kiếm

| Biến môi trường | Mặc định | Mục đích |
|---|---|---|
| `TYYOJ_SEO_ALLOW_INDEXING` | `true` | `true`: phát `Allow: /` + `Sitemap:` ở `/robots.txt`; `false`: chặn lập chỉ mục (`Disallow: /` + `noindex, nofollow`) |
| `TYYOJ_SEO_GOOGLE_VERIFICATION` | *(trống)* | Mã xác minh Google Search Console |
| `TYYOJ_SEO_BING_VERIFICATION` | *(trống)* | Mã xác minh Bing Webmaster |
| `TYYOJ_SEO_TWITTER_HANDLE` | *(trống)* | Tài khoản `@handle` cho thẻ `twitter:site` |
| `TYYOJ_SEO_SITEMAP_CACHE_SECS` | `300` | Thời gian lưu cache XML sitemap (`30`–`86400` giây) |

### Công Tắc Tính Năng, Hạn Mức & Lịch Sao Lưu

- **Tính năng (`true`/`false`):** `TYYOJ_FEATURE_REGISTRATION`, `TYYOJ_FEATURE_PVP`, `TYYOJ_FEATURE_CHAT`, `TYYOJ_FEATURE_CHECKIN`, `TYYOJ_FEATURE_LIVE_IDE`, `TYYOJ_FEATURE_PUBLIC_MEDIA`, `TYYOJ_FEATURE_DOCS`, `TYYOJ_FEATURE_LEADERBOARD`, `TYYOJ_FEATURE_BLOG`.
- **Media, Chat, PvP & Điểm Danh:** `TYYOJ_MEDIA_VERIFIED_QUOTA_MB` (`50`), `TYYOJ_MEDIA_MAX_UPLOAD_MB` (`20`), `TYYOJ_CHAT_MAX_MESSAGE_LEN` (`4000`), `TYYOJ_CHAT_RATE_LIMIT_COUNT` (`5`), `TYYOJ_CHAT_RATE_LIMIT_WINDOW_SECS` (`5`), `TYYOJ_PVP_*`, `TYYOJ_CHECKIN_REWARDS_7D` (`10,15,20,25,30,40,60`).
- **Bảo mật, Upload & Sao lưu:**
  - `TYYOJ_PG_PASSWORD`, `TYYOJ_REDIS_PASSWORD`, `TYYOJ_JWT_SECRET`, `TYYOJ_BRIDGE_SECRET`, `TYYOJ_CAMO_KEY`, `TYYOJ_OWNER_*`, `TZ` (`Asia/Ho_Chi_Minh`), `TYYOJ_BACKUP_SCHEDULE_HOUR` (`3`), `TYYOJ_BACKUP_SCHEDULE_MINUTE` (`0`), `TYYOJ_BACKUP_RETENTION_DAYS` (`7`).
  - **Tải tệp song song (Chunked Uploads):** `TYYOJ_UPLOAD_TMP_DIR` (`/tmp/tyyoj_uploads`), `TYYOJ_UPLOAD_MAX_CONCURRENCY` (`6`, giới hạn `1`–`8`), `TYYOJ_UPLOAD_SESSION_TTL_HOURS` (`6`, giới hạn `1`–`72`).

---

## 5. Hiệu Ứng Ngày Lễ & Âm Lịch Việt Nam Tích Hợp Sẵn

- **Không gọi API ngoài:** `holidayDetector` tích hợp sẵn bộ chuyển đổi Dương lịch ↔ Âm lịch Việt Nam (`GMT+7`) cho 10 dịp lễ (`Tết Nguyên Đán`, `Tết Nguyên Tiêu`, `Tết Trung Thu`, `30/04–01/05`, `02/09`, `20/11`, `Tết Dương lịch`, `Valentine`, `Halloween`, `Giáng Sinh`).
- **Tải lười (Lazy Canvas) & Xem thử trong `/settings`:** Lớp hiệu ứng Canvas chỉ được tải vào đúng ngày lễ hoặc khi người dùng chọn **Xem thử hiệu ứng** trong `/settings` → **Giao diện** (lưu qua `holiday_effects_enabled`, tự tạm dừng khi ẩn tab hoặc bật Giảm chuyển động). Bản dựng sẵn luôn tự động dùng thẻ `:latest`.

---

## 2. Đổi Thương Hiệu Toàn Hệ Thống (`.env.production` vs `/admin`)

1. **Chế độ mặc định (`TYYOJ_ENV_LOCK_BRANDING=false`):**
   - Lần khởi động đầu tiên đồng bộ giá trị từ `.env.production` vào bảng `misc_config`.
   - Sau đó `owner` hoặc `super_admin` có thể truy cập `/admin` → **Thương hiệu & SEO** để đổi tên, **2 dòng chữ thanh điều hướng** (`navbar_title` và `navbar_subtitle` kèm xem trước trực tiếp — để trống dòng 2 sẽ ẩn dòng phụ và căn giữa dòng 1 trên Navbar, Footer và `/docs/`), mô tả, công tắc tính năng hoặc tải lên **Logo**, **Favicon**, **Ảnh OpenGraph (`1200x630`)**.
   - Khi tải Favicon, backend tự động tạo đủ bộ `favicon.ico` (`16x16` + `32x32`), `favicon-32.png`, `apple-touch-icon.png` (`180x180`), `icon-192.png` và `icon-512.png`, phục vụ tại `/branding/*` và đồng bộ tức thời sang React UI, PDF đề thi, `/site.webmanifest` và `/docs/`.
2. **Chế độ khóa cứng từ `.env.production` (`TYYOJ_ENV_LOCK_BRANDING=true`):**
   - Mọi lần khởi động đều áp dụng trực tiếp thông số từ `.env.production` và khóa quyền ghi thương hiệu qua giao diện `/admin` (`403 BRANDING_LOCKED_BY_ENV`).

---

## 3. SEO, Chèn Meta Phía Server & Google Search Console

- **Thân thiện tuyệt đối với bot tìm kiếm:** Nginx chuyển các route HTML, `/robots.txt`, `/sitemap.xml`, `/site.webmanifest`, `/favicon.ico` và `/branding/*` qua `tyyoj-backend` để chèn sẵn `<title>`, `<meta name="description">`, `canonical`, `hreflang` (`vi`, `en`, `x-default`), thẻ OpenGraph/Twitter và Schema.org JSON-LD (`WebSite`, `Organization`, `LearningResource`, `Event`, `BlogPosting`, `ProfilePage`, `BreadcrumbList`) ngay trong mã HTML trả về từ server.
- **Bảo vệ trang riêng tư:** Các route `/admin*`, `/login`, `/register`, `/settings`, `/chat*`, `/media`, `/pvp/match/*`, `/submission/*` và bài/kỳ thi ẩn tự động gắn `<meta name="robots" content="noindex, nofollow">`.
- **Xác minh Google / Bing:** Điền `TYYOJ_SEO_GOOGLE_VERIFICATION` hoặc `TYYOJ_SEO_BING_VERIFICATION`, sau đó khai báo `${TYYOJ_PUBLIC_BASE_URL}/sitemap.xml` trên Search Console.

---

## 4. Các Bộ Kết Xuất Công Thức Toán (KaTeX, MathJax & SVG Máy Chủ)

- **Ba Chế Độ Cho Người Dùng (`/settings` & `/admin`):**
  1. **Trình duyệt — Nhanh (`katex`, mặc định):** Kết xuất tức thì không tải thêm bundle MathJax trên lượt truy cập ban đầu.
  2. **Trình duyệt — Đầy đủ LaTeX (`mathjax`):** Nạp lười (lazy-load) hoàn toàn nội bộ bộ máy `mathjax-full` SVG, hỗ trợ các gói mở rộng an toàn (`base`, `ams`, `boldsymbol`, `cancel`, `color`, `configmacros`, `mathtools`, `newcommand`, `physics`, `mhchem`), cô lập `\newcommand` theo từng biểu thức và chặn lệnh không an toàn.
  3. **Máy chủ — Ảnh vector SVG (`svg` / `mathoid`):** Kết xuất công thức qua dịch vụ `tyyoj-media` (`GET /math` hoặc `/api/media/math/svg`) theo biến `TYYOJ_MEDIA_MATH_ENGINE` (`mathjax`, `katex`, hoặc `auto`) và lưu đệm trong Redis.
- **4 Dạng Dấu Phân Cách Công Thức:** `$...$`, `$$...$$`, `\(...\)` và `\[...\]` hoạt động đồng nhất trên cả 3 chế độ mà không làm hỏng khối mã nguồn.
- **Xuất Đề Thi PDF Chuẩn Olympiad:** Nút xuất PDF ở đề bài và kỳ thi hỗ trợ chọn bộ dựng công thức (`Tự động`, `KaTeX`, `MathJax`) để dựng sẵn vector SVG sắc nét trước khi dàn trang A4.
