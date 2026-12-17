# Problem Package Format

> For a 019 upgrade, first follow [Problem identity, URLs and contest access](/site/problem-identity.md).

TYYOJ problems are packaged in the canonical YAML configuration format compatible with VNOI Online Judge and Polygon imports.

---

## `init.yml` Specification

```yaml
archive: aplusb.zip
short_circuit: false
partial_points: true
test_cases:
  - points: 50
    is_pretest: true
    in: init/1.in
    out: init/1.out
  - points: 50
    in: init/2.in
    out: init/2.out
```

- `is_pretest` (optional boolean, default `false` on both individual testcases and `batched` subtask groups): Marks cases executed during live contest **Pretest** rounds when a contest enables `enable_pretests` (or per contest problem `is_pretested`). Exported ZIP archives and `PUT/GET /api/v2/admin/problems/{code}/data` preserve `is_pretest` cleanly during round-trip imports/exports, and Problem Data Editor supports bulk marking the first *N* testcases or toggling entire batches.
- `short_circuit` defaults to `false` across standalone and batched testcases: every testcase executes and reports its own verdict/runtime/memory even after an earlier non-AC testcase (while any non-AC case inside a batch still zeroes that batch's earned points). Set `short_circuit: true` explicitly at the problem level or per batch when early stopping is intended.
- `testcase_visibility` controls what non-staff contestants see in `/:problemCode/submission/{hash}`: `summary_only`, `subtask_only`, `case_verdict_only` (default), or `full_detail` (with up to 512-char checker feedback and input/expected/output previews). Contest settings default to `inherit` and can override problem visibility (`contests.testcase_visibility`).
- Custom checkers (`custom`, `bridged`, `themis`) written with local pre-bundled `testlib.h` (`/usr/local/include/testlib.h`, zero runtime network fetch) are compiled immediately on upload via `POST /api/v2/admin/problems/{code}/checker` (persisting `checker_status`, `checker_compile_log`, and `checker_updated_at`). If a problem explicitly configures a custom checker and compilation/binary loading fails, `tyyoj-judge` strictly reports `IE` instead of falling back to standard whitespace comparison, and supports `quitp()` partial point scaling (`PA`).
- Custom graders support interactive problems, two-step communication, and reactive evaluators.

---

## Markdown, KaTeX, MathJax & Custom Statement Directives

Problem statements, editorials, blog posts, comments, chat, and user bios are rendered via sanitized GFM Markdown paired with selectable offline **KaTeX**, lazy-loaded **MathJax SVG** (supporting `ams`, `boldsymbol`, `cancel`, `color`, `configmacros`, `mathtools`, `newcommand`, `physics`, `mhchem` with isolated macros), or Redis-cached server SVG via `tyyoj-media`. Custom `\t` -> `\texttt{#1}` macros work everywhere, and underscores inside `$...$`, `$$...$$`, `\(...\)`, and `\[...\]` are protected prior to Markdown parsing so expressions such as `$a_1, a_2, \dots, a_n$` never collapse into emphasis tags.

### Supported Competitive Programming Directives

- **Paired Sample Input / Output (`:::sample`)**:

```markdown
:::sample [Sample 1]
:::input
3
2 5 3
:::
:::output
YES
:::
:::explain
Subsegment $[1, 3]$ has equal odd and even sums.
:::
:::
```

- **Auto-Paired `:::input` / `:::output` & Fenced ```` ```input ```` / ```` ```output ````**: Adjacent input/output blocks automatically align side-by-side in a two-column card with one-click Copy and **Try in Live IDE** actions (loading directly into the problem page's multi-testcase Expected/Diff runner, with **Full Live IDE** carrying code and active tests to `/liveide`).
- **Callouts & Spoilers**: `:::note`, `:::warning`, `:::tip`, and collapsible `:::spoiler [Hint]`.
- **Hidden-but-Copyable Text (`:::hidden` & `\hidden{...}`)**:
  - **Block directive**: Wrap lines inside `:::hidden` ... `:::` (or `::: hidden` ... `:::`) to hide text completely on screen with zero layout gap while preserving it when readers select and copy surrounding statement text.
  - **Inline directive**: Wrap an inline phrase with `\hidden{...}` inside a paragraph without interrupting prose or `$...$` KaTeX math.
  - Authors can insert a block via the **`+ Hidden Line`** editor toolbar button (wrapping selected text or inserting a starter block) and verify hidden blocks visually inside the editor **Preview** tab as a translucent dashed pill labeled *Hidden on page (still copyable)*.
- **Inline CP Monospace Macro**: `\t{YES}` renders identically as a monospace chip inside or outside `$...$`.

---

## Olympiad / LaTeX-Style A4 Vector PDF Export

TYYOJ includes an offline, LaTeX-inspired **A4 Vector PDF Export** engine built with self-hosted `Noto Serif`, `JetBrains Mono`, `KaTeX`, and optional inline **MathJax SVG** rendering for extended LaTeX packages (`Auto` / `KaTeX` / `MathJax` selector beside the export button, zero external CDNs, zero inline `<script>` tags):

- **Individual Problem Export (`Export PDF` on `/problem/{code}` and `/contest/{key}/problem/{code}`)**:
  - Renders a clean problem sheet with no contest running header, centered title, time/memory limits, resolved `Input`/`Output` filenames (or `stdin`/`stdout`), author Markdown sections rendered dynamically in exact written order (never forcing unused boilerplate headings), two-column Olympiad sample tables, and `Page x / y` footer pagination.
  - Problems whose Markdown statement is empty and specify an uploaded `pdf_url` fall back directly to opening the static PDF.
- **Full Contest Exam Packet (`Export Contest PDF` on `/contest/{key}`)**:
  - Fetches the ordered statement packet from `GET /api/v2/contest/{key}/export-statements`, renders Page 1 with the contest banner (`organization_name` / `site_name`, contest title, duration, rules/instructions), a problem overview table (`Code`, `Input`, `Output`, `Points`, `Time`), and Problem 1 immediately below the cover block, followed by page breaks before subsequent problems.
- **Clean Exam Output**: Hidden copy-traps (`:::hidden` / `\hidden{...}`), interactive controls, spoilers, and editorials are strictly stripped from print output.
- **Print / Save as PDF Tip**: In your browser's Print dialog, select **Save as PDF**, set paper size to **A4**, and **uncheck "Headers and footers"** so browser URLs/timestamps never overlap the custom Olympiad A4 page headers and footers.

