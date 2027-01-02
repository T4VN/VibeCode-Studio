# Vibecode Studio (`t4vn.vibecode-studio`)

**Free, open-source AI coding team for beginners (`Teach`), pro developers (`Vibe`), and Forward Deployed Engineers (`FDE`).**  
An AI team plans, codes, and reviews in an isolated copy of your project — your real files only change when you inspect the diff and click **Apply**.

[![MIT License](https://img.shields.io/badge/license-MIT-1f7a4d)](https://github.com/T4VN/VibeCode-Studio/blob/main/LICENSE)
[![Website](https://img.shields.io/badge/Website-vibecode.t4vn.com-1f7a4d)](https://vibecode.t4vn.com/en/)
[![Desktop App](https://img.shields.io/badge/Desktop-Win%20%7C%20macOS%20%7C%20Linux-1f7a4d)](https://vibecode.t4vn.com/en/download)

![Vibecode Studio in VS Code](https://vibecode.t4vn.com/app-dark-en.webp)

---

## English Overview

### New in 2.0: Studio
One window from an idea to a page online, without knowing how to code. Open it with the command **Vibecode: Open Studio**.
- **Build:** Say what you want and see the running page next to the chat. Click **Point at what to change**, choose a place on the page, then write what should be different.
- **Test:** The app does your page tests in a hidden browser, without AI, and shows the step that broke. Export them for Playwright. The AI cannot change the tests while it fixes the page.
- **Deploy:** One button for what is still missing. Studio says that the page is online only when there is a real address.

### Three Unified Modes (`Teach` · `Vibe` · `FDE`)
- **Beginners & Non-Coders (`Teach`):** Describe websites and tools in plain English or Vietnamese, get step-by-step explanations, preview live, and publish with zero terminal friction.
- **Professional Developers (`Vibe`):** Concise responses, line-by-line native diffs, coordinated multi-agent roles, built-in Git commits, `F5` debug setup, and full local control.
- **Forward Deployed Engineers (`FDE`):** Open **FDE Workbench** for controlled AI Harness tools & whitelisted **MCP** servers (with 1-click `+ n8n Local MCP`), run Promptfoo-compatible local **AI Evals** (`llm-rubric` LLM-as-a-Judge & YAML export), inspect local **Run Traces** (stored in VS Code `workspaceState`, keeping Git clean), scaffold 3 FDE Starter Packs, and generate `docs/HANDOVER.md` runbooks.

### Key Features
- **Use the AI You Already Have (Zero Middleman Server):** Connect **Claude Code**, **Codex**, or **Antigravity** CLI subscriptions, use **Grok Build**, **OpenCode**, **Kiro CLI**, **GitHub Copilot CLI** (`copilot --acp`), or custom ACP agents (experimental), enter your own **Google Gemini**, **OpenAI**, or **Anthropic Claude** API key (stored in OS Keychain via `SecretStorage`), or run 100% offline with **Ollama**. Requests go straight from your machine to your provider.
- **AI Live Feed, Mid-Run Steering & `Flow ↔ Board` Role Pipeline:** Watch real-time `thinking` streams and parallel `Coder 1` // `Coder 2` tool execution in the right-pane **AI Live Feed** (`/live-feed`), inspect lock-free read-only copy diffs, steer or pause mid-run, consult read-only **Roundtable** roles, and toggle the **AI Role Board** between **Column Board** and an interactive n8n-style SVG **Flow Diagram** (`Flow ↔ Board`), backed by an identical-error **Circuit-Breaker** and anchor-verified optional **Semantic Merge Arbiter**.
- **FDE Workbench (`MCP` · `AI Eval` · `Run Trace` · `HANDOVER.md`):** Unified Tool-Use Harness across API, CLI, and ACP backends inside isolated workspace copies (`vibecode.agents.commandLoopMode`), whitelisted HTTPS/localhost MCP client (`SecretStorage` Bearer tokens, read-only vs ask-every-call access, `onDemandOnly` Power activation), `.vibecode/evals/*.eval.json` Golden Dataset runner integrated with **Post-Apply Check**, 25-run local trace ring buffer in `workspaceState` (zero telemetry), `docs/HANDOVER.md` generator (with static Cron schedule & Multi-Spec rollups), and 6 FDE & **Self-Hosted Team Space** starters (Cloudflare Workers + D1 + n8n).
- **Multi-Spec Workspaces, Vibecode Powers & Safe Event Hooks:** Organize multiple `feature`, `bugfix`, and `quick` specs under `.vibecode/specs/<slug>/` (`Solo` or 3-seat read-only `Meeting`), attach contextual **Vibecode Powers** (`triggers`, `mcp`, `autoActivate` frontmatter on `.vibecode/workflows/*.md`), and opt into **Safe Local Event Hooks** (`.vibecode/hooks.json` for `onSave`, `onTaskDone`, and `onBeforeCommit` reusing `approvedScripts`).
- **Power Chat, `/compact` & Bilingual UI:** Run up to 4 concurrent chat tabs, compact long threads with `/compact` (preserving pinned meetings and 100% of **Undo** history), paste images/files (`Ctrl+V`), reference files with `@`, choose **Plan only**, **Ask me**, or **Accept edits** (secret files, runnable configs, specs, hooks, Eval datasets, AI instruction files, and AI-merged conflicts always wait for your click), save conventions to `.vibecode/memory.md`, track token/cost/quota footers, and switch **English / Tiếng Việt** anytime.
- **Embedded n8n Automation & Interactive Visual Quick-Edit:** Open **n8n** directly inside the editor pane, drag-and-drop nodes (`Alt + Arrow`), toggle steps, and quick-edit `Settings` parameters on `.n8n.json` graphs with full `Ctrl+Z` undo and proactive credential readiness checks, push/update (`PUT`), pull changes back to Git, inspect failed executions with **AI Fix**, and deploy 24/7 **Cloudflare Cron** jobs.
- **1-Click Multi-Cloud Deploy & Local Checks:** Pre-deploy secret scanner before publishing to **Cloudflare** (`cf dev` / `cf deploy`), **Vercel**, **Netlify**, or **GitHub Pages**, plus **Post-Apply Check** (terminal + AI Eval + headless browser **UI Check**), offline Strix SAST rules, `F5` debug generation, `@problems` QuickFixes, and optional Website Rules (VN/EU/US privacy & SEO).
- **Optional Vibecode Emerald Themes:** Ships with optional **Vibecode Dark** and **Vibecode Light** themes (`Ctrl+K Ctrl+T`) without overriding your existing VS Code theme or telemetry settings.

---

## Tổng quan (Tiếng Việt)

### Mới trong 2.0: Studio
Một cửa sổ đi từ ý tưởng tới trang trên mạng, không cần biết code. Mở bằng lệnh **Vibecode: Mở Studio**.
- **Làm:** Nói điều bạn muốn và xem trang đang chạy ngay cạnh khung chat. Bấm **Chỉ vào chỗ cần sửa**, chọn một chỗ trên trang rồi viết điều muốn đổi.
- **Kiểm thử:** App làm từng kịch bản bằng trình duyệt ẩn, không dùng AI, và chỉ ra bước bị hỏng. Xuất được cho Playwright. AI không được đổi kịch bản khi sửa trang.
- **Lên mạng:** Một nút cho việc còn thiếu. Studio chỉ báo trang đã lên mạng khi có địa chỉ thật.

### Ba Chế Độ Đồng Bộ (`Teach` · `Vibe` · `FDE`)
- **Người mới · Chưa biết code (`Teach`):** Mô tả bằng tiếng Việt tự nhiên, xem giải thích từng bước dễ hiểu, xem thử trực tiếp và đưa web lên mạng chỉ với vài cú bấm.
- **Lập trình viên chuyên nghiệp (`Vibe`):** Trả lời gọn, xem diff từng dòng, điều phối đội AI đa vai, viết commit Git, tạo cấu hình debug `F5` và giữ toàn quyền mã nguồn trên máy.
- **Kỹ sư triển khai thực chiến (`FDE`):** Mở **FDE Workbench** dùng vòng lặp AI Harness cục bộ & máy chủ **MCP** có kiểm soát (kèm `+ n8n Local MCP`), chạy **AI Eval** cục bộ tương thích Promptfoo (có chấm điểm `llm-rubric` & xuất YAML), xem **Run Trace** lưu trong `workspaceState` (giữ sạch Git, không gửi telemetry), khởi tạo 3 mẫu dự án FDE và xuất tài liệu bàn giao `docs/HANDOVER.md`.

### Tính Năng Nổi Bật
- **Dùng AI Bạn Đang Có (Không Máy Chủ Trung Gian):** Kết nối gói **Claude Code**, **Codex**, **Antigravity CLI**, thử nghiệm **Grok Build**, **OpenCode**, **Kiro CLI**, **GitHub Copilot CLI** (`copilot --acp`) và agent **ACP** tùy chọn, nhập API key **Gemini / OpenAI / Claude** (lưu trong két hệ điều hành qua `SecretStorage`), hoặc chạy ngoại tuyến 100% với **Ollama**.
- **Bảng Trực Tiếp `AI Live Feed`, Điều Hướng Giữa Lượt & Sơ Đồ Luồng `Flow ↔ Board`:** Xem trực tiếp dòng suy nghĩ (`thinking`) và 2 làn `Coder 1` // `Coder 2` ở khung phải (`/live-feed`), xem Diff tạm chỉ-đọc không khóa tệp, gửi chỉ dẫn / tạm dừng giữa chừng, hỏi bàn tròn chỉ-đọc, và chuyển **Bàn phân vai AI** giữa **Bảng cột** và **Sơ đồ luồng** SVG kiểu n8n, kèm cầu dao chống lặp lỗi (**Circuit-Breaker**) và **Trọng tài gộp ngữ nghĩa** tùy chọn.
- **FDE Workbench (`MCP` · `AI Eval` · `Run Trace` · `HANDOVER.md`):** Đồng bộ AI Harness trên cả API, CLI và ACP trong bản sao cô lập (`vibecode.agents.commandLoopMode`), kết nối MCP HTTPS/localhost có kiểm soát (`SecretStorage` lưu token, hỗ trợ nạp theo Power `onDemandOnly`), chạy Golden Dataset `.vibecode/evals/*.eval.json`, lưu vòng đệm 25 lượt Run Trace trong `workspaceState`, xuất `docs/HANDOVER.md` (tự tổng hợp lịch Cron & tiến độ Multi-Spec) cùng 6 mẫu FDE và **Không gian nhóm tự chủ** (Cloudflare Workers + D1 + n8n).
- **Đa Đặc Tả (`Multi-Spec`), `Vibecode Powers` & `Safe Event Hooks`:** Quản lý nhiều bộ đặc tả `feature`, `bugfix`, `quick` trong `.vibecode/specs/<slug>/` (`Solo` hoặc họp 3 vai `Meeting`), gắn ngữ cảnh động **Vibecode Powers** (`triggers`, `mcp`, `autoActivate` trong `.vibecode/workflows/*.md`) và bật **Event Hooks cục bộ an toàn** (`.vibecode/hooks.json` cho `onSave`, `onTaskDone`, `onBeforeCommit`).
- **Chat Đa Luồng, `/compact` & Song Ngữ Việt / Anh:** Chạy tới 4 tab chat cùng lúc, nén gọn hội thoại dài bằng `/compact` (giữ nguyên cuộc họp đang chờ và trọn vẹn lịch sử **Hoàn tác**), dán ảnh/tệp (`Ctrl+V`), nhắc tệp bằng `@`, chọn **Plan only / Ask me / Accept edits** (tệp bí mật, cấu hình tự chạy, đặc tả, hooks, bộ Eval, tệp chỉ dẫn AI và tệp do AI Trọng tài gộp luôn chờ bạn bấm duyệt), gợi ý lưu `.vibecode/memory.md`, hiện token/chi phí/hạn mức và đổi nhanh **Tiếng Việt / English**.
- **Tích Hợp n8n & Chỉnh Nhanh Trực Quan (`Quick-Edit`):** Mở giao diện **n8n** ngay khung bên phải, kéo thả sắp lại bước (`Alt + phím mũi tên`), bật/tắt bước, sửa nhanh tham số `Settings` trên sơ đồ `.n8n.json` (giữ `Ctrl+Z`, khóa `••••••` trường nhạy cảm & đối chiếu trước tài khoản thiếu/đủ trên n8n), đẩy/cập nhật (`PUT`), kéo ngược về Git (`Kéo về`), **Sửa lỗi AI** từ log chạy lỗi, kèm mẫu **Cloudflare Cron** chạy 24/7.
- **Đăng Web Đa Nền Tảng & Kiểm Tra Trên Máy:** Quét lộ khóa bí mật trước khi đăng **Cloudflare**, **Vercel**, **Netlify**, **GitHub Pages**, kèm **Post-Apply Check** (lệnh kiểm tra + AI Eval + **UI Check**), quét Strix SAST, thiết lập `F5` debug và quy tắc website (luật VN/EU/Mỹ & SEO, tùy chọn).
- **Giao Diện Xanh Vibecode Tùy Chọn:** Kèm 2 theme **Vibecode Dark** và **Vibecode Light** (`Ctrl+K Ctrl+T`), không tự ý thay đổi cài đặt sẵn có của VS Code.

---

## Quick Shortcuts

| Action | Shortcut / Command |
|---|---|
| Open Studio | `Vibecode: Open Studio` |
| Open Vibecode Studio Sidebar | `Ctrl+Alt+I` (`Cmd+Alt+I` on macOS) |
| Auto-Configure `F5` Debug | `Ctrl+Alt+D` (`Cmd+Alt+D` on macOS) |
| Open FDE Workbench (`MCP` · `Eval` · `Trace`) | `Vibecode: Open FDE Workbench (MCP, Evals & Traces)` |
| Run Local AI Evals | `Vibecode: Run Local AI Eval Suite` |
| Generate `docs/HANDOVER.md` Runbook | `Vibecode: Generate Handover Runbook` |
| Open AI Team Role Board (`Board` / `Flow`) | `Vibecode: Open AI Team Role Board` |
| Open AI Live Feed (`/live-feed`) | `Vibecode: Open AI Team Live Feed` |
| Compact Current Chat (`/compact`) | `Vibecode: Compact Chat (/compact)` |
| Switch or Create Spec (`Multi-Spec`) | `Vibecode: Switch or Create Project Spec` |
| Preview & Quick-Edit `.n8n.json` Graph | `Vibecode: Preview n8n Workflow` |
| Switch Mode (`Vibe` / `Teach` / `FDE`) | `Vibecode: Switch Mode (Vibe / Teach / FDE)` |
| Switch Interface Language (`VI` / `EN`) | `Vibecode: Switch Interface Language (Tiếng Việt / English)` |
| Switch Color Theme (Optional) | `Preferences: Color Theme` -> `Vibecode Dark` / `Vibecode Light` |

---

## Links & Support

- **Website:** [https://vibecode.t4vn.com](https://vibecode.t4vn.com)
- **Standalone Desktop IDE (Windows / macOS / Linux):** [https://vibecode.t4vn.com/download](https://vibecode.t4vn.com/download)
- **Source Code & Issues:** [https://github.com/T4VN/VibeCode-Studio](https://github.com/T4VN/VibeCode-Studio)
- **Privacy Policy:** [https://vibecode.t4vn.com/privacy](https://vibecode.t4vn.com/privacy)
- **License:** MIT License — Copyright (c) T4VN
