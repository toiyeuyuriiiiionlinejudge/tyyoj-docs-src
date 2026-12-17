# Supported Languages & Compiler Flags

TYYOJ provides 6 standard competitive programming languages out of the box:

---

## 1. C++14 (`CPP14`) & C++ Themis (C++14) (`cpp_themis`)
- **Compiler**: `g++` (GCC)
- **Source Extension**: `.cpp`
- **Standard C++14 Flags**: `-std=c++14 -pipe -O2 -s -static -x c++ <source> -o <binary> -lm`
- **C++ Themis (C++14) (`cpp_themis`) Flags**: `-std=c++14 -pipe -O2 -s -static -DTHEMIS -Wl,-z,stack-size=66060288 -x c++ <source> -o <binary> -lm`
- **Linux Sandbox Note**: `-Wl,-z,stack-size=66060288` reserves a 63 MiB stack in the ELF header, `-x c++` enforces C++ parsing right before `<source>`, `-lm` trails object inputs for static `libm.a` math linkage, and `RLIMIT_STACK = 66060288` (63 MiB, clamped to tight memory bounds) is applied inside the sandbox.

## 2. C11 (`C11`)
- **Compiler**: `gcc` (GCC)
- **Source Extension**: `.c`
- **Configured Flags**: `-std=c11 -pipe -O2 -s -static -lm -x c -Wl,--stack,66060288`
- **Linux ELF Note**: Same handling as C++14.

## 3. Free Pascal (`PAS`)
- **Compiler**: `fpc`
- **Source Extension**: `.pas`
- **Configured Flags**: `-O2 -XS -Sg -Cs66060288`

## 4. Free Pascal (`PP`)
- **Compiler**: `fpc`
- **Source Extension**: `.pp`
- **Configured Flags**: `-O2 -XS -Sg -Cs66060288`

## 5. Python 3 (`PY3`)
- **Interpreter**: `python3`
- **Source Extension**: `.py`
- **Execution**: Pre-compiled with `py_compile` for instant syntax error checking, then executed in sandbox.

## 6. Java (`JAVA`)
- **Compiler / Runtime**: `javac` and `java` (OpenJDK 21)
- **Source Extension**: `.java`
- **Compilation**: `javac -encoding UTF-8 Solution.java`
- **Execution**: `java -Xmx<limit>m -Xss64m Solution`
