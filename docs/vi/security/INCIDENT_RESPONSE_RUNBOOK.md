# Quy Trình Ứng Phó Sự Cố Bảo Mật

Tài liệu này mô tả các bước phân loại, cô lập, xử lý và khôi phục cho quản trị viên `TYYOJ` khi phát hiện tấn công hoặc sự cố bảo mật.

## 1. Kênh Liên hệ & Cam kết Phản hồi
- **Email tiếp nhận lỗ hổng bảo mật**:
  - `toiyeuyuriiiii+onlinejudge@gmail.com`
  - `nguyenminhkhoi.nmk.dev@gmail.com`
- **SLA mục tiêu**: Xác nhận báo cáo lỗ hổng trong vòng **24 giờ**; bắt đầu cô lập sự cố nghiêm trọng trong vòng **1 giờ**.

## 2. Xử lý Tấn công Dò mật khẩu / Flood / DDoS
1. **Kiểm tra log trực tiếp ở Edge & Backend**:
   ```bash
   sudo tail -n 200 /var/log/nginx/error.log /tmp/tyyoj-backend.log /tmp/tyyoj-realtime.log
   ```
2. **Kiểm tra trạng thái khóa & giới hạn tần suất trong Redis**:
   ```bash
   redis-cli --scan --pattern 'tyyoj:lock:*'
   redis-cli --scan --pattern 'tyyoj:rl:*' | head -n 50
   ```
3. **Thu hồi phiên đăng nhập khẩn cấp**:
   Khi nghi ngờ rò rỉ token tài khoản quản trị hoặc người dùng, xóa phiên trong PostgreSQL ngay lập tức:
   ```sql
   DELETE FROM user_tokens WHERE user_id = (SELECT id FROM users WHERE username = '<target_user>');
   ```
4. **Khóa tài khoản vi phạm**:
   Sử dụng `/admin` (`Users & Roles`) hoặc cập nhật trực tiếp cơ sở dữ liệu (`is_banned = TRUE`, `is_active = FALSE`) để chặn ngay quyền truy cập.

## 3. Nghi ngờ Xâm nhập Máy chấm (Judge Node)
1. **Chặn máy chấm ngay lập tức**:
   Trong `/admin` -> **Judges**, nhấn **Block** máy chấm nghi vấn (`POST /api/v2/admin/judge/{name}/block`) hoặc dừng tiến trình `tyyoj-judge`.
2. **Xoay vòng khóa bí mật (Secret Rotation)**:
   Tạo lại khóa TCP bridge và `CAMO_KEY`, cập nhật cấu hình biến môi trường rồi khởi động lại `tyyoj-backend`, `tyyoj-media` và các máy chấm sạch.
3. **Rà soát nhật ký kiểm toán & tệp tải lên**:
   Kiểm tra lịch sử thao tác trong `audit_logs`, bảng `media_files` và thời gian chỉnh sửa tại `/var/problems/`:
   ```sql
   SELECT actor_id, action, target_type, target_id, details, created_at
   FROM audit_logs
   ORDER BY created_at DESC
   LIMIT 50;
   ```

## 4. Quá tải Đĩa do Phiên Upload Bị Bỏ Dở
Kiểm tra trạng thái bảng `upload_sessions`:
```sql
SELECT status, COUNT(*), COALESCE(SUM(total_size), 0) AS declared_bytes
FROM upload_sessions
GROUP BY status;
```
Tiến trình nền `purge_expired_upload_sessions` tự động dọn các phiên hết hạn mỗi 5 phút. Khi cần thu hồi dung lượng gấp sau đợt tấn công, hãy chặn IP/user nguồn rồi dọn các thư mục tạm hết hạn trong `/tmp/tyyoj_uploads/`.

## 5. Xác minh Sau Khôi phục
Trước khi mở lại hoàn toàn dịch vụ:
- Xoay vòng các bí mật bị ảnh hưởng (`TYYOJ_DATABASE_URL`, khóa bridge, token quản trị).
- Chạy unit test (`cargo test`, `npm test`) và rà soát HTTP headers bảo mật, SSRF, 2FA và cấu hình container rootless (`cap_drop`, `read_only`).
- Lưu hồ sơ phân tích nguyên nhân gốc rễ (postmortem) và bổ sung test hồi quy tự động.

## 6. Tra Cứu Lỗi Người Dùng Báo Cáo Bằng `error_id` (`/admin?tab=logs`)
1. **Tìm Kiếm Theo Mã Tham Chiếu**:
   Mở `/admin?tab=logs` (chỉ cấp `owner` / `super_admin`) và tìm theo mã `ERR-YYYYMMDD-XXXXXX` (`GET /api/v2/admin/logs?q=ERR-...`).
2. **Kiểm Tra Chi Tiết Đã Che Bí Mật & Ngữ Cảnh**:
   Mở rộng dòng sự cố để xem `user_id`, `request_method`, `request_path`, `admin_detail` và `diagnostics_json` (`step`, `exit_code`, `stderr`/`stdout` đã thay bằng `[REDACTED]` và `hint`).
3. **Kiểm Tra Socket Podman Rootless Khi Lỗi Cloudflared**:
   Nếu sự cố ở phân hệ `cloudflared` báo lỗi kết nối socket từ `tyyoj-backend-prod`, kiểm tra `systemctl --user status podman.socket` trên host và thử ping từ trong container (`podman exec tyyoj-backend-prod curl --unix-socket /run/podman/podman.sock -fsS http://d/_ping`).
4. **Kiểm Tra Lỗi `IE` Ở Phân Hệ `ide` / `judge`**:
   Xác minh `/api/health` trả về `ide_runner: "up"` và `online_judges >= 1`, kiểm tra container `tyyoj-ide-runner-prod` trên mạng nội bộ `tyyoj-ide-net`, đảm bảo không còn container rác `tyyoj-judge-tyyoj-judge-*` thiếu `tmpfs /tmp` hay `TYYOJ_PROBLEMS_DIR`, rồi đối chiếu chi tiết trong `/admin?tab=logs`.
5. **Đánh Dấu Xử Lý & Dọn Dẹp**:
   Nhấn **Đánh dấu đã xử lý** sau khi khắc phục xong (`POST /api/v2/admin/logs/{id}/resolve`) và dọn định kỳ các bản ghi cũ (`DELETE /api/v2/admin/logs/prune?older_than_days=30`).
