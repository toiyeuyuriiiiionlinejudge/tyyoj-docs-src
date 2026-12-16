# UID đề bài, URL và quyền dự thi

## Dữ liệu giữ nguyên sau khi đổi tên

Bản di trú 020 tạo UID duy nhất gồm 64 ký tự thập lục phân viết thường từ 32 byte ngẫu nhiên. PostgreSQL giữ nguyên khóa ngoại dạng số và lưu mọi UID từng cấp trong `problem_identity`, kể cả sau khi xóa. Bản sao nhận UID mới. Khôi phục cùng cơ sở dữ liệu giữ nguyên UID gốc. Biết UID không cấp quyền truy cập.

Năm URL có thể sửa gồm `/problem/{code}`, `/contest/{key}`, `/organization/{slug}`, `/blog/{slug}` và `/problems?group={shortname}`. Sau khi lưu, tên cũ trả HTTP 404 cho đến khi được dùng lại. Lúc đó tên này chỉ trỏ tới đối tượng mới. Hãy cập nhật liên kết đã lưu vì hệ thống không tạo bí danh. Hoàn tác về tên đã có người dùng trả 409.

Khi sửa đề, gửi `expected_uid` gốc. Với kỳ thi, tổ chức hoặc blog, gửi `expected_id`. Nếu xung đột hoặc trình sửa đã cũ, API trả 409. Hãy tải lại và đối chiếu định danh trước khi thử lại. Ánh xạ đề thi có `problem_uid`. Quản trị viên nhóm đề dùng `POST /api/v2/admin/problem-groups` và `PUT /api/v2/admin/problem-groups/{id}` với `name`, `shortname`, `description` và thêm `expected_shortname` khi sửa. Bộ lọc dùng tên trên URL. Liên kết đề dùng `problem_group_id`. Tên tiếng Việt được chuyển thành ASCII với hậu tố cố định khi trùng. Nhóm đề độc lập với nhóm phân quyền.

## Quyền truy cập và dự thi

Hai URL đề dưới đây kiểm tra cùng các quyền. Nếu đề chỉ mở qua một kỳ thi đủ điều kiện, URL trực tiếp tự chọn kỳ thi đó. Khi có nhiều kỳ thi và không có quyền luyện tập độc lập, người dùng phải chọn kỳ thi. Lệnh nộp thiếu lựa chọn trả 409 với mã `CONTEXT_SELECTION_REQUIRED`. Dùng `practice=true` để luyện tập độc lập. Nếu chỉ định kỳ thi không hợp lệ, yêu cầu bị từ chối dù có quyền qua nơi khác. Quyền riêng của tổ chức phụ thuộc tư cách thành viên hiện tại hoặc quyền quản trị.

Chọn **Rời kỳ thi** ở đầu trang rồi xác nhận. API chỉ tác động tới đăng ký của người đang đăng nhập. Gửi lại yêu cầu không tăng `leave_count`. Hệ thống ghi `left_at` và thu hồi quyền xem đề riêng, xuất PDF, trò chuyện, mã nguồn, phản hồi và lịch sử bài nộp do kỳ thi cấp. Quyền độc lập vẫn cho xem đề nhưng không mở bài nộp riêng của kỳ thi đã rời. Người quản lý giữ các quyền đã được cấp.

Đăng ký lại theo chế độ ban đầu. Hệ thống kiểm tra lại thời hạn, danh sách mời, tư cách thành viên, mã truy cập, lệnh cấm và trạng thái bị loại. Đồng hồ thi thật và thi ảo vẫn chạy. Điểm, lượt nộp, phạt và lịch sử xếp hạng được giữ nguyên. Máy chủ xóa giá trị `left_at`, ghi `last_rejoined_at` và lưu sự kiện vào `contest_membership_events`. Số người đang dự thi loại trừ người đã rời.

## Ví dụ API

Dùng bearer token. Thay các định danh mẫu bằng giá trị đọc từ API. Phản hồi chỉ minh họa các trường liên quan.

```http
GET /api/v2/problem/shoesort
GET /api/v2/contest/round1/problem/shoesort
```

```json
{"data":{"code":"shoesort","uid":"0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef","access_context":{"type":"contest","contest_key":"round1","contest_id":7,"can_submit":true},"requires_context_selection":false}}
```

```http
POST /api/v2/problem/shoesort/submit
Content-Type: application/json

{"contest_key":"round1","contest_id":7,"language":"PY3","source_code":"print(5)","problem_uid":"0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"}
```

```http
POST /api/v2/contest/round1/leave
```

```json
{"status":"success","data":{"contest_key":"round1","is_registered":false,"has_left":true,"can_rejoin":true}}
```

```http
POST /api/v2/contest/round1/register
Content-Type: application/json

{"is_virtual":false,"spectate":false}
```

```http
PUT /api/v2/admin/problem/shoesort
Content-Type: application/json

{"expected_uid":"0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef","code":"shoesort2026"}
```

## Cầu nối, cache và lưu trữ

Giao thức `handshake_v2` yêu cầu máy chấm đã nâng cấp. Việc nhận diện đề, giao việc, thử lại, chấm sơ bộ, chấm hệ thống, chấm lại và cập nhật đều dùng UID. Không trộn máy chấm hoặc tác vụ cũ với bản mới. Xử lý hết các luồng ưu tiên Redis từ p0 tới p3. Phiên tải ZIP giữ UID đích và kiểm tra lại quyền khi hoàn tất. Khởi động lại các phiên tạo trước 020. Thư mục duy nhất dùng để chấm là `$TYYOJ_PROBLEMS_DIR/<uid>/`.

Khóa cache đề công khai chứa UID, phiên bản và ngôn ngữ. Phản hồi có xác thực dùng private, no-store. Socket.IO kiểm tra quyền phòng qua API và kiểm tra lại trước khi chuyển sự kiện đến muộn. Khi quyền thành viên hoặc URL thay đổi, các thẻ đang kết nối làm mới dữ liệu. Máy chủ không thể xóa các bản đã tải về.

PDF được lưu tại `/media/{id}` và gắn với đề yêu cầu quyền xem ít nhất một đề liên kết. Tệp đính kèm công khai của bên thứ ba vẫn tuân theo chính sách của nơi lưu trữ. Trình sửa bộ test gửi `X-Problem-Uid`. Với `POST /api/v2/uploads/init`, gửi `target_uid` và `target_code` để phát hiện thẻ trình duyệt cũ.

## Kết quả kiểm tra cô lập

Các phép thử di trú A–K đã qua với 20 phiên bản SQLx. Đề gốc nhận AC trước khi đổi mã và khi chấm lại. Đề dùng lại mã trả AC với đáp án của nó và WA với đáp án cũ. Bộ kiểm tra trình duyệt xác minh thao tác rời kỳ thi bằng bàn phím ở cả hai ngôn ngữ và hai giao diện. Các nhóm thử A–E nằm trong unit tests.

## Nâng cấp từ 019

Chạy toàn bộ kiểm tra cô lập trên 17729 trước. Dùng thư mục riêng trên cùng hệ thống tệp với volume đề, ghi lại ID ảnh cũ và giữ bản giao diện trước đó. Kiểm tra đủ chỗ cho hai bản sao lưu và một bản sao dữ liệu. Các lệnh sau dùng môi trường production và biến `CHECKPOINT` trỏ đến một thư mục mới có đường dẫn tuyệt đối ngoài kho mã.

```bash
set -euo pipefail
scripts="$TYYOJ_ROOT/tyyoj-infra/scripts"
mkdir -m 700 "$CHECKPOINT"
export TYYOJ_UID_RECOVERY="$CHECKPOINT"
TYYOJ_BACKUP_DIR="$CHECKPOINT/initial" "$scripts/backup_prod.sh"
backups=("$CHECKPOINT"/initial/*/)
export TYYOJ_UID_BACKUP="${backups[0]}"
"$scripts/restore_prod.sh" --verify-only "$TYYOJ_UID_BACKUP"
"$scripts/deploy_prod_port7729.sh"
```

Triển khai kiểm kê dữ liệu, dừng nhận yêu cầu, xử lý hết hàng đợi, dừng các dịch vụ ghi, kiểm tra bản sao lưu thứ hai, chạy SQLx và xác minh bản sao UID trước khi mở cụm mới. Kết quả mong đợi là 20 bản di trú thành công. Bộ kiểm tra cô lập đã kiểm tra SHA-384 cũ, xử lý trùng tên nhóm, tính bất biến và chạy lại.

Giữ các dịch vụ ghi ở trạng thái dừng khi có sai lệch. Kiểm tra riêng `mapped.tsv` và `recovery/manifest.json`. Nếu sao chép gián đoạn sau SQLx, chạy các lệnh dưới đây. Xử lý trước mọi thư mục mồ côi, bị thiếu hoặc xung đột. Chỉ gỡ dấu chặn sau khi xác minh. Chạy lại triển khai, kiểm tra cả hai đường dẫn health ở 7729, đối chiếu số lượng bản ghi, hàm băm bài nộp và xác nhận có máy chấm trực tuyến.

```bash
volume="$(podman volume inspect tyyoj_problems_data --format '{{.Mountpoint}}')"
storage() {
  podman unshare python3 "$scripts/problem_storage.py" "$1" \
    --root "$volume" --inventory "$CHECKPOINT/mapped.tsv" --recovery "$CHECKPOINT/recovery"
}
storage apply
storage verify
mv "$HOME/.cache/tyyoj/uid-cutover.pending" "$CHECKPOINT/completed"
```

Khi hoàn tác trước lúc cho ghi trở lại, tiếp tục chặn truy cập. Dùng `storage rollback` để xác minh và trả lại thư mục gốc. Khôi phục đồng bộ cơ sở dữ liệu tại thời điểm dừng ghi trong `snapshots/`, ảnh cũ, cấu hình và giao diện. Kiểm tra bản sao bằng `restore_prod.sh --verify-only` trước. Không chạy 019 trên thư mục UID. Nếu đã cho ghi trở lại, phải đối chiếu thay đổi mới trước khi khôi phục.
