# Cấu Hình Máy Chấm (Judge Server) & Sandbox

> Khi nâng cấp từ 019, trước hết hãy xem [UID đề bài, URL và quyền dự thi](/vi/site/problem-identity.md).

Tiến trình nền `tyyoj-judge` là một worker tự động viết bằng Rust, giao tiếp với `tyyoj-backend` thông qua giao thức TCP Bridge (`!I` + nén zlib JSON) trên cổng 9999.

---

## Đo Lường Bộ Nhớ & Cưỡng Chế MLE Tức Thì

TYYOJ áp dụng cơ chế giám sát tài nguyên bộ nhớ nghiêm ngặt ở cấp độ nhân Linux:
1. **Thu Thập Số Liệu Nhân Linux**:
   - Thống kê tiến trình từ `wait4` (`ru_maxrss`).
   - Lấy mẫu định kỳ từ `/proc/<pid>/status` (`VmHWM` cho đỉnh Resident Set Size và `VmPeak` cho đỉnh bộ nhớ ảo).
2. **Thiết Lập Giới Hạn Tài Nguyên (`setrlimit`)**:
   - `RLIMIT_STACK`: Đặt thành `66060288` bytes (63 MiB) nhằm ngăn tràn ngăn xếp.
   - `RLIMIT_AS`: Trần không gian địa chỉ đặt theo `memory_limit_kb * 1024`.
3. **Lập Tức Tiêu Diệt Tiến Trình (`SIGKILL`)**:
   - Nếu `/proc/<pid>/status` ghi nhận `VmHWM` hoặc `VmPeak` vượt quá `memory_limit_kb`, hoặc tiến trình phát sinh `SIGSEGV`/`SIGABRT` do cạn kiệt bộ nhớ, máy chấm sẽ gửi ngay tín hiệu `SIGKILL` đến tiến trình con.
   - Phán quyết của testcase được gán là **`MLE` (Memory Limit Exceeded - Quá Giới Hạn Bộ Nhớ)**.
   - Mức đỉnh bộ nhớ tiêu thụ được ghi lại và phản hồi về backend cùng giao diện người dùng.
   - Trừ khi cờ `short_circuit: true` được bật tường minh trên bài tập hoặc batch (`problems.short_circuit` mặc định là `false`), máy chấm vẫn tiếp tục chấm toàn bộ các testcase còn lại để ghi nhận đầy đủ thông số thời gian/bộ nhớ, phản hồi checker và bản xem trước I/O tối đa 512 ký tự (các batch gặp test sai vẫn chỉ nhận `0` điểm batch).
4. **Định danh Máy chấm & Chẩn đoán**: Mỗi bài chấm lưu lại `judge_name` của worker xử lý cùng thông số chi tiết từng test gồm `case_number`, `batch_id`, `max_points`, `checker_feedback`, `input_preview`, `expected_preview` và `output_preview` (giới hạn 512 ký tự).

---

## Thư Viện `testlib.h` Cục Bộ & Trình Chấm Điểm Thành Phần (`quitp`)

- **Thư viện Ngoại tuyến Đóng gói Sẵn**: Tệp `testlib.h` được lưu trực tiếp trong `tyyoj-shared/assets/testlib.h` và cài đặt tại `/usr/local/include/testlib.h` bên trong cả hai container `tyyoj-judge` và `tyyoj-ide-runner` (kèm bản dự phòng nhúng lúc biên dịch cho môi trường kiểm thử cục bộ).
- **Không Hạ Cấp Âm Thầm**: Khi bài tập cấu hình trình chấm `custom`, `bridged` hoặc `themis` (hoặc có `custom_checker_file`) mà tệp nguồn/nhị phân lỗi hoặc bị thiếu, máy chấm trả về `IE` thay vì tự chuyển về so sánh chuẩn.
- **Chấm Điểm Thành Phần (`PA`)**: Mã thoát của `testlib.h` được ánh xạ chuẩn: `0` -> `AC`, `1` -> `WA`, `2`/`4` -> `WA`, `3` -> `IE` (lỗi trình chấm) và `7` (`quitp()`) -> `PA` kèm trích xuất tỷ lệ điểm (hỗ trợ cả hệ số `0.0..=1.0` lẫn định dạng phần trăm như `0.5000%`).

---

## Chế Độ Chấm Pretest & Chính Sách System Testing

- **Pha Chấm Xác Định (`"pretest"` so với `"full"`)**: Mỗi gói việc [`SubmissionJob`](https://github.com/toiyeuyuriiiiionlinejudge/tyyoj-shared/blob/5bdb6f5867974c534b5fc44faf760716a4777c49/src/bridge.rs#L154) mang trường `grading_phase` và từng testcase có cờ `is_pretest`. Khi `grading_phase == "pretest"`, `tyyoj-judge` chỉ chấm các test có `is_pretest == true` và trả về `pretest_passed` (`Some(true)` / `Some(false)` / `None`). Khi `grading_phase == "full"`, toàn bộ testcase được chấm đồng thời vẫn tính trạng thái `pretest_passed` nếu bài có test mẫu.
- **Bất Biến Cho Luyện Tập & Thi Ảo (Virtual)**: Bài nộp ngoài kỳ thi (`contest_id IS NULL`) và bài của thí sinh thi ảo (`is_virtual == true`) LUÔN dùng `grading_phase = "full"` kèm `include_pretest_points = true`, không bị ảnh hưởng bởi cấu hình pretest và không bị chấm lại khi chạy System Test kỳ thi.
- **Chuẩn Hóa Điểm Khi Không Cộng Điểm Pretest (`count_pretest_points`)**: Khi kỳ thi đặt `count_pretest_points = false`, quá trình chấm toàn bộ (`full`) bỏ qua trọng số của các testcase `is_pretest = true` ở cả tử số lẫn mẫu số để thí sinh qua hết các test chính thức vẫn đạt 100% điểm bài tập (tự động dự phòng về toàn bộ testcase nếu bài tập chưa gắn test chính thức để tránh chia cho `0`).

---

## Cơ Chế Tự Khởi Động Máy Chấm & Ngắt Mạch Sự Cố (Circuit Breaker)

- **Watchdog qua Podman Unix Socket**: Sau thời gian chờ khởi động `20s`, định kỳ mỗi `JUDGE_WATCHDOG_INTERVAL_SECS` (mặc định `15s`) và tôn trọng thời gian chờ ngắt kết nối `15s`, `tyyoj-backend` kiểm tra các máy chấm bật `auto_start = TRUE` trong bảng `judge_judge` qua Podman Unix socket (`/run/podman/podman.sock`, dự phòng CLI).
- **Ánh Xạ Tên Container**: Mỗi máy chấm dùng trường `container_name` (kiểm tra chặt chẽ theo mẫu `^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$`), tự động dự phòng về `name` nếu để trống.
- **Cửa Sổ Xác Minh & Ổn Định (`25s` + `3s`)**: Container đang dừng/thoát được khởi động (`POST /containers/<name>/start`) và giám sát tối đa `JUDGE_START_VERIFY_SECS` (mặc định `25s`) tới khi worker kết nối thành công TCP bridge `:9999` và ổn định thêm `3s` (xóa cờ `auto_start_disabled_by_crash`).
- **Tự Động Ngắt Mạch Khi Crash**: Khi container không tồn tại (`404`), không kết nối được runtime, tiến trình thoát lỗi/OOM (`137`) hoặc quá hạn kết nối bridge, hệ thống thu thập trạng thái cùng 80 dòng log đã che bí mật, ghi bản ghi `critical` vào `system_error_logs` (`subsystem = 'judge'`, mã `ERR-YYYYMMDD-XXXXXX`), nguyên tử hóa đặt `auto_start = FALSE` + `auto_start_disabled_by_crash = TRUE`, và phát cập nhật thời gian thực tới phiên quản trị viên.
