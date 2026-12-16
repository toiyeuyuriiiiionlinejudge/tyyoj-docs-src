# Judge Server & Sandbox Configuration

> For a 019 upgrade, first follow [Problem identity, URLs and contest access](/site/problem-identity.md).

The `tyyoj-judge` daemon is an autonomous judging worker written in Rust that communicates with `tyyoj-backend` over the TCP Bridge protocol (`!I` + zlib compressed JSON) on port 9999.

---

## Memory Limit Measurement & Immediate MLE Enforcement

TYYOJ implements strict kernel-level memory monitoring:
1. **Kernel Accounting**:
   - `wait4` kernel statistics (`ru_maxrss`).
   - `/proc/<pid>/status` periodic sampling (`VmHWM` for peak Resident Set Size and `VmPeak` for peak Virtual Memory size).
2. **Resource Limits (`setrlimit`)**:
   - `RLIMIT_STACK`: Set to `66060288` bytes (63 MiB) for stack overflow safety.
   - `RLIMIT_AS`: Address space cap set to `memory_limit_kb * 1024`.
3. **Immediate SIGKILL Termination**:
   - If `/proc/<pid>/status` indicates `VmHWM` or `VmPeak` exceeds `memory_limit_kb`, or if the process triggers `SIGSEGV`/`SIGABRT` upon memory allocation exhaustion, the judge sends an immediate `SIGKILL` to the child process.
   - The testcase verdict is set to **`MLE` (Memory Limit Exceeded)**.
   - The peak memory consumed is recorded and reported back to backend and frontend.
   - Unless `short_circuit: true` is explicitly configured on the problem or batch (`problems.short_circuit` defaults to `false`), remaining testcases continue evaluating so full diagnostics, per-case metrics, and up to 512-character checker/I/O previews are preserved; failed batches still award `0` batch points when partial points are disabled for that batch.
4. **Worker Attribution & Diagnostics**: Each graded submission records the executing `judge_name` and structured per-case `case_number`, `batch_id`, `max_points`, `checker_feedback`, `input_preview`, `expected_preview`, and `output_preview` (bounded at 512 characters).

---

## Bundled `testlib.h` & Partial Point Checkers (`quitp`)

- **Zero-Network Local Header**: `testlib.h` is bundled directly in `tyyoj-shared/assets/testlib.h` and installed at `/usr/local/include/testlib.h` inside both `tyyoj-judge` and `tyyoj-ide-runner` containers (with an embedded compile-time fallback for host test environments).
- **Strict Custom Checker Failure Semantics**: Problems specifying `custom`, `bridged`, or `themis` checkers (or a non-empty `custom_checker_file`) never fall back to standard diff evaluation if the checker source or compiled binary is missing or fails to compile (`IE` verdict + structured diagnostics).
- **Partial Scoring (`PA`)**: Exit codes from `testlib.h` map `0` -> `AC`, `1` -> `WA`, `2`/`4` -> `WA` (presentation/dirt), `3` -> `IE` (checker failure), and `7` (`quitp()`) -> `PA` with fractional ratio extraction (both direct `0.0..=1.0` weights and percentage strings such as `0.5000%`).

---

## Pretest Judging Phase & Full System Testing Policy

- **Deterministic Grading Phases (`"pretest"` vs `"full"`)**: Every [`SubmissionJob`](https://github.com/toiyeuyuriiiiionlinejudge/tyyoj-shared/blob/5bdb6f5867974c534b5fc44faf760716a4777c49/src/bridge.rs#L154) carries `grading_phase` and each testcase carries `is_pretest`. When `grading_phase == "pretest"`, `tyyoj-judge` filters evaluation strictly to `is_pretest == true` testcases and reports `pretest_passed` (`Some(true)` / `Some(false)` / `None`). When `grading_phase == "full"`, all testcases run while still computing `pretest_passed` when pretest cases are present.
- **Standalone & Virtual Contest Invariants**: Practice/public submissions (`contest_id IS NULL`) and virtual contest participants (`is_virtual == true`) ALWAYS execute `grading_phase = "full"` with `include_pretest_points = true` regardless of live contest pretest flags, and are never overwritten or re-queued by post-contest system testing.
- **Pretest Score Normalization (`count_pretest_points`)**: When a contest sets `count_pretest_points = false`, full system testing excludes `is_pretest == true` testcases from the problem numerator and weight denominator so solving all main testcases earns 100% of problem points (falling back safely to all testcases if zero non-pretest cases exist).

---

## Per-Judge Auto-Start Watchdog & Crash Circuit Breaker

- **Podman Unix-Socket Watchdog**: Every `JUDGE_WATCHDOG_INTERVAL_SECS` (default `15s`, after an initial `20s` boot grace and `15s` disconnect grace), `tyyoj-backend` inspects enabled `auto_start = TRUE` judges in `judge_judge` via the rootless Podman Unix socket (`/run/podman/podman.sock`, with CLI fallback).
- **Container Mapping**: Each judge resolves its container target from `container_name` (validated strictly against `^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$`), falling back to `name` when blank.
- **Verification & Stabilization Window (`25s` + `3s`)**: Stopped/exited containers are started (`POST /containers/<name>/start`) and watched for up to `JUDGE_START_VERIFY_SECS` (default `25s`) until the judge daemon authenticates on TCP bridge `:9999` and stays stable for `3s` (clearing `auto_start_disabled_by_crash`).
- **Automatic Crash Circuit Breaker**: Missing containers (`404`), socket unavailability, non-zero/OOM (`137`) exits, or bridge handshake timeouts collect redacted container state plus up to 80 lines of container logs, persist a `critical` record in `system_error_logs` (`subsystem = 'judge'`, `ERR-YYYYMMDD-XXXXXX`), atomically flip `auto_start = FALSE` and `auto_start_disabled_by_crash = TRUE`, and broadcast a real-time update to privileged admin sessions.
