# Ngôn Ngữ Hỗ Trợ & Cờ Biên Dịch

TYYOJ hỗ trợ sẵn 6 ngôn ngữ thi đấu lập trình chuẩn quốc tế:

---

## 1. C++14 (`CPP14`) & C++ Themis (C++14) (`cpp_themis`)
- **Trình biên dịch**: `g++` (GCC)
- **Đuôi tệp nguồn**: `.cpp`
- **Cờ C++14 tiêu chuẩn**: `-std=c++14 -pipe -O2 -s -static -x c++ <source> -o <binary> -lm`
- **Cờ C++ Themis (C++14) (`cpp_themis`)**: `-std=c++14 -pipe -O2 -s -static -DTHEMIS -Wl,-z,stack-size=66060288 -x c++ <source> -o <binary> -lm`
- **Lưu ý Linux Sandbox**: `-Wl,-z,stack-size=66060288` dự trữ ngăn xếp 63 MiB trong ELF header, `-x c++` đi ngay trước tệp nguồn, `-lm` đặt ở cuối để liên kết tĩnh `libm.a`, và sandbox áp dụng `RLIMIT_STACK = 66060288` (63 MiB, giới hạn an toàn theo bộ nhớ bài).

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
