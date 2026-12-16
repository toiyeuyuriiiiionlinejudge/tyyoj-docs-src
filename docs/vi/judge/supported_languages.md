# Ngôn Ngữ Hỗ Trợ & Cờ Biên Dịch

TYYOJ hỗ trợ sẵn 6 ngôn ngữ thi đấu lập trình chuẩn quốc tế:

---

## 1. C++14 (`CPP14`)
- **Trình biên dịch**: `g++` (GCC)
- **Đuôi tệp nguồn**: `.cpp`
- **Cờ biên dịch**: `-std=c++14 -pipe -O2 -s -static -lm -x c++ -Wl,--stack,66060288`
- **Lưu ý Linux ELF**: Trình liên kết GNU `ld` trên Linux không hỗ trợ tham số `-Wl,--stack`. TYYOJ tự động lược bỏ `-Wl,--stack,66060288` khi gọi lệnh và áp dụng `RLIMIT_STACK = 66060288` (63 MiB) trực tiếp bên trong sandbox.

## 2. C11 (`C11`)
- **Trình biên dịch**: `gcc` (GCC)
- **Đuôi tệp nguồn**: `.c`
- **Cờ biên dịch**: `-std=c11 -pipe -O2 -s -static -lm -x c -Wl,--stack,66060288`
- **Lưu ý Linux ELF**: Xử lý tương tự C++14.

## 3. Free Pascal (`PAS`)
- **Trình biên dịch**: `fpc`
- **Đuôi tệp nguồn**: `.pas`
- **Cờ biên dịch**: `-O2 -XS -Sg -Cs66060288`

## 4. Free Pascal (`PP`)
- **Trình biên dịch**: `fpc`
- **Đuôi tệp nguồn**: `.pp`
- **Cờ biên dịch**: `-O2 -XS -Sg -Cs66060288`

## 5. Python 3 (`PY3`)
- **Trình thông dịch**: `python3`
- **Đuôi tệp nguồn**: `.py`
- **Thực thi**: Biên dịch trước bằng `py_compile` để phát hiện lỗi cú pháp tức thì, sau đó thực thi trong môi trường sandbox.

## 6. Java (`JAVA`)
- **Trình biên dịch / Runtime**: `javac` và `java` (OpenJDK 21)
- **Đuôi tệp nguồn**: `.java`
- **Biên dịch**: `javac -encoding UTF-8 Solution.java`
- **Thực thi**: `java -Xmx<limit>m -Xss64m Solution`
