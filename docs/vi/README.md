# Tài Liệu Kỹ Thuật Toi Yêu Yuri Online Judge (TYYOJ)

Chào mừng bạn đến với tài liệu **Biên Dịch Từ Mã Nguồn** (`tyyoj-docs-src`) của **Toi Yêu Yuri Online Judge (`TYYOJ`)**.

> **[!TIP]** **Muốn cài nhanh bằng Rust build sẵn trên GitHub Actions?** Xem [**Tài Liệu Product (`tyyoj-docs`)**](https://github.com/toiyeuyuriiiiionlinejudge/tyyoj-docs) và [**Kho Product (`tyyoj`)**](https://github.com/toiyeuyuriiiiionlinejudge/tyyoj) — máy chủ không cần cài Rust/Cargo.

### Cài Đặt & Biên Dịch Từ Mã Nguồn Bằng 1 Lệnh (`curl`)

```bash
curl -fsSL https://raw.githubusercontent.com/toiyeuyuriiiiionlinejudge/tyyoj-installer/main/install.sh | bash -s -- --mode source
```

TYYOJ là nền tảng chấm thi và luyện tập lập trình thi đấu phân tán, hiệu năng cao, chuẩn quốc tế được xây dựng phục vụ các kỳ thi học sinh giỏi, kỳ thi đại học và cộng đồng thuật toán tại Việt Nam.

---

## Điểm Nổi Bật Chính

- **Kiến trúc đa kho mã nguồn**: Phân vùng độc lập tối ưu trên 9 kho chứa (repositories) chuyên biệt.
- **Backend Rust & Máy chấm tự động an toàn**: Runtime bất đồng bộ hiệu năng cao với Tokio, Axum, SQLx và sandbox cô lập Linux `ptrace`/cgroups.
- **Cưỡng chế giới hạn bộ nhớ tức thì (`MLE`)**: Đo lường tài nguyên nhân Linux thời gian thực (`wait4` `ru_maxrss` và `/proc/<pid>/status` `VmHWM`/`VmPeak`), lập tức gửi `SIGKILL` khi vượt ngưỡng.
- **Bộ biên dịch chuẩn thi đấu quốc tế**: Hỗ trợ chuẩn xác C++14, C11, Free Pascal, Python 3 và Java với cờ tối ưu hóa và mở rộng bộ nhớ ngăn xếp (stack).
- **100% Offline, Không dùng CDN ngoài**: Giao diện React SPA, bộ kết xuất KaTeX & MathJax SVG nạp lười và tài liệu được đóng gói nội bộ hoàn toàn.
- **Hạ tầng ưu tiên Podman (Podman-First)**: Container hóa rootless an toàn, tự khởi động `systemd`, tùy biến 2 dòng thương hiệu Navbar, nâng cấp gọn qua `./tyyoj-src/update.sh` và sao lưu cơ sở dữ liệu định kỳ.

---

## Điều Hướng Nhanh

- [Hướng Dẫn Triển Khai Production](PRODUCTION_SETUP.md)
- [Tham Chiếu `.env.production`, Thương Hiệu & SEO](site/env-branding-seo.md)
- [Tự Khởi Động Toàn Hệ Thống & Phục Hồi Sau Reboot](operations/auto-startup.md)
- [Điều Phối Podman (:7729) & Cô Lập Kiểm Thử](site/deployment.md)
- [Đường Hầm Cloudflared (Web UI)](site/cloudflared.md)

---

## Nguồn Gốc & Tri Ân

TYYOJ tự hào kế thừa và phát triển từ di sản của **VNOI Online Judge** và hệ sinh thái mã nguồn mở **DMOJ**. Xem chi tiết tại [Đóng góp & Ghi nhận](about/CREDITS.md).
