# Vibecode Studio (`t4vn.vibecode-studio`)

**Free, open-source AI coding team for beginners (`Teach`), pro developers (`Vibe`), and Forward Deployed Engineers (`FDE`).**  
An AI team plans, codes, and reviews in an isolated copy of your project — your real files only change when you inspect the diff and click **Apply**.

[![MIT License](https://img.shields.io/badge/license-MIT-1f7a4d)](https://github.com/T4VN/VibeCode-Studio/blob/main/LICENSE)
[![Website](https://img.shields.io/badge/Website-vibecode.t4vn.com-1f7a4d)](https://vibecode.t4vn.com/en/)
[![Desktop App](https://img.shields.io/badge/Desktop-Win%20%7C%20macOS%20%7C%20Linux-1f7a4d)](https://vibecode.t4vn.com/en/download)

![Vibecode Studio in VS Code](https://vibecode.t4vn.com/app-dark-en.webp)

---

## English Overview

### Three Unified Modes (`Teach` · `Vibe` · `FDE`)
- **Beginners & Non-Coders (`Teach`):** Describe websites and tools in plain English or Vietnamese, get step-by-step explanations, preview live, and publish with zero terminal friction.
- **Professional Developers (`Vibe`):** Concise responses, line-by-line native diffs, coordinated multi-agent roles, built-in Git commits, `F5` debug setup, and full local control.
- **Forward Deployed Engineers (`FDE`):** Open **FDE Workbench** for controlled AI Harness tools & whitelisted **MCP** servers (with 1-click `+ n8n Local MCP`), run Promptfoo-compatible local **AI Evals** (`llm-rubric` LLM-as-a-Judge & YAML export), inspect local **Run Traces** (stored in VS Code `workspaceState`, keeping Git clean), scaffold 3 FDE Starter Packs, and generate `docs/HANDOVER.md` runbooks.

### Key Features
- **Use the AI You Already Have (Zero Middleman Server):** Connect **Claude Code**, **Codex**, or **Antigravity** CLI subscriptions, use **Grok Build**, **OpenCode**, **Kiro CLI**, **GitHub Copilot CLI** (`copilot --acp`), or custom ACP agents (experimental), enter your own **Google Gemini**, **OpenAI**, or **Anthropic Claude** API key (stored in OS Keychain via `SecretStorage`), or run 100% offline with **Ollama**. Requests go straight from your machine to your provider.
- **FDE Workbench (`MCP` · `AI Eval` · `Run Trace` · `HANDOVER.md`):** Native multi-turn Tool-Use Loop inside isolated workspace copies, whitelisted HTTPS/localhost MCP client (`SecretStorage` Bearer tokens, read-only vs ask-every-call access), `.vibecode/evals/*.eval.json` Golden Dataset runner integrated with **Post-Apply Check**, 25-run local trace ring buffer in `workspaceState` (zero telemetry), `docs/HANDOVER.md` generator, and 3 FDE Starter Packs (RAG Chatbot, Hybrid Automation, Ops Portal).
- **Multi-Agent Team, Drag-and-Drop AI Role Board & Flexible Autopilot:** Coordinate Planner, Dual Parallel Coders, Peer Cross-Audit, Reviewer, Custom Specialists, and Quota Fallbacks inside a temporary staging copy — or run **Autopilot** for `15m–8h`, a custom duration (`1m–168h`), or unlimited time with an optional round limit (`1–500`), now or on a schedule. Your real workspace stays untouched until you click **Apply** (with **Undo**).
- **Spec `Solo` & `Meeting`:** Write a structured spec directly in **Solo**, or let Product, Engineering, and Risk debate trade-offs and collect open questions in **Meeting** before generating requirements, design, and tasks.
- **Power Chat & Bilingual UI:** Run up to 4 concurrent chat tabs, paste images/files (`Ctrl+V`), reference files with `@`, choose **Plan only**, **Ask me**, or **Accept edits** (with undo; secret files, runnable configs, Eval datasets, and AI instruction files always wait for your click), save conventions to `.vibecode/memory.md`, create reusable `/workflow-name` commands, track token/cost/quota footers, and switch **English / Tiếng Việt** anytime.
- **Embedded n8n Automation & Visual Workflow Preview:** Open **n8n** directly inside the editor pane, preview `.n8n.json` files as an interactive node graph, push/update (`PUT`), pull changes back to Git, inspect failed executions with **AI Fix** (secrets redacted), and deploy 24/7 **Cloudflare Cron** jobs.
- **1-Click Multi-Cloud Deploy & Local Checks:** Pre-deploy secret scanner before publishing to **Cloudflare** (`cf dev` / `cf deploy`), **Vercel**, **Netlify**, or **GitHub Pages**, plus **Post-Apply Check** (terminal + AI Eval + headless browser **UI Check**), offline Strix SAST rules, `F5` debug generation, `@problems` QuickFixes, and optional Website Rules (VN/EU/US privacy & SEO).
- **Optional Vibecode Emerald Themes:** Ships with optional **Vibecode Dark** and **Vibecode Light** themes (`Ctrl+K Ctrl+T`) without overriding your existing VS Code theme or telemetry settings.

---

## Tổng quan (Tiếng Việt)

### Ba Chế Độ Đồng Bộ (`Teach` · `Vibe` · `FDE`)
- **Người mới · Chưa biết code (`Teach`):** Mô tả bằng tiếng Việt tự nhiên, xem giải thích từng bước dễ hiểu, xem thử trực tiếp và đưa web lên mạng chỉ với vài cú bấm.
- **Lập trình viên chuyên nghiệp (`Vibe`):** Trả lời gọn, xem diff từng dòng, điều phối đội AI đa vai, viết commit Git, tạo cấu hình debug `F5` và giữ toàn quyền mã nguồn trên máy.
- **Kỹ sư triển khai thực chiến (`FDE`):** Mở **FDE Workbench** dùng vòng lặp AI Harness cục bộ & máy chủ **MCP** có kiểm soát (kèm `+ n8n Local MCP`), chạy **AI Eval** cục bộ tương thích Promptfoo (có chấm điểm `llm-rubric` & xuất YAML), xem **Run Trace** lưu trong `workspaceState` (giữ sạch Git, không gửi telemetry), khởi tạo 3 mẫu dự án FDE và xuất tài liệu bàn giao `docs/HANDOVER.md`.

### Tính Năng Nổi Bật
- **Dùng AI Bạn Đang Có (Không Máy Chủ Trung Gian):** Kết nối gói **Claude Code**, **Codex**, **Antigravity CLI**, thử nghiệm **Grok Build**, **OpenCode**, **Kiro CLI**, **GitHub Copilot CLI** (`copilot --acp`) và agent **ACP** tùy chọn, nhập API key **Gemini / OpenAI / Claude** (lưu trong két hệ điều hành qua `SecretStorage`), hoặc chạy ngoại tuyến 100% với **Ollama**.
- **FDE Workbench (`MCP` · `AI Eval` · `Run Trace` · `HANDOVER.md`):** Vòng lặp Native Tool-Use trên bản sao cô lập, kết nối MCP HTTPS/localhost có kiểm soát quyền (`SecretStorage` lưu token), chạy Golden Dataset `.vibecode/evals/*.eval.json` tích hợp ngay trong **Kiểm tra sau khi áp dụng**, lưu vòng đệm 25 lượt Run Trace trong `workspaceState`, xuất `docs/HANDOVER.md` và 3 mẫu FDE (RAG Chatbot, Tự động hóa Hybrid, Cổng vận hành Ops).
- **Đội Ngũ Đa Tác Tử, Bàn Phân Vai Kéo Thả & Autopilot Linh Hoạt:** Planner, hai AI viết code song song, kiểm tra chéo (Cross-Audit), Reviewer, vai chuyên gia và AI dự phòng làm việc trên bản sao tạm — hoặc giao **Autopilot** tự chạy từ `15 phút–8 giờ`, thời gian tùy chỉnh (`1m–168h`), hoặc không giới hạn giờ kèm trần số vòng (`1–500`), ngay lúc này hay theo lịch. Dự án thật chỉ đổi khi bạn bấm **Áp dụng** (có **Hoàn tác**).
- **Đặc Tả `Solo` & `Meeting`:** Viết đặc tả ngay ở **Solo**, hoặc để 3 vai Sản phẩm – Kỹ thuật – Rủi ro phản biện và chốt câu hỏi mở ở **Meeting** trước khi sinh bộ tài liệu đặc tả.
- **Chat Đa Luồng & Song Ngữ Việt / Anh:** Chạy tới 4 tab chat cùng lúc, dán ảnh/tệp (`Ctrl+V`), nhắc tệp bằng `@`, chọn **Plan only / Ask me / Accept edits** (tệp bí mật, cấu hình tự chạy, bộ Eval và tệp chỉ dẫn AI luôn chờ bạn bấm duyệt), gợi ý lưu `.vibecode/memory.md`, lệnh `/tên-riêng`, hiện token/chi phí/hạn mức và đổi nhanh **Tiếng Việt / English**.
- **Tích Hợp n8n Ngay Trong Editor & Sơ Đồ Trực Quan:** Mở giao diện **n8n** ngay khung bên phải, xem trước `.n8n.json` dạng sơ đồ node, đẩy/cập nhật (`PUT`), kéo ngược về Git (`Kéo về`), tự đọc log lỗi đã che bí mật để **Sửa lỗi AI**, kèm mẫu **Cloudflare Cron** chạy 24/7.
- **Đăng Web Đa Nền Tảng & Kiểm Tra Trên Máy:** Quét lộ khóa bí mật trước khi đăng **Cloudflare**, **Vercel**, **Netlify**, **GitHub Pages**, kèm **Post-Apply Check** (lệnh kiểm tra + AI Eval + **UI Check**), quét Strix SAST, thiết lập `F5` debug và quy tắc website (luật VN/EU/Mỹ & SEO, tùy chọn).
- **Giao Diện Xanh Vibecode Tùy Chọn:** Kèm 2 theme **Vibecode Dark** và **Vibecode Light** (`Ctrl+K Ctrl+T`), không tự ý thay đổi cài đặt sẵn có của VS Code.

---

## Quick Shortcuts

| Action | Shortcut / Command |
|---|---|
| Open Vibecode Studio Sidebar | `Ctrl+Alt+I` (`Cmd+Alt+I` on macOS) |
| Auto-Configure `F5` Debug | `Ctrl+Alt+D` (`Cmd+Alt+D` on macOS) |
| Open FDE Workbench (`MCP` · `Eval` · `Trace`) | `Vibecode: Open FDE Workbench` |
| Run Local AI Evals | `Vibecode: Run AI Evals` |
| Generate `docs/HANDOVER.md` Runbook | `Vibecode: Generate Handover Runbook` |
| Open AI Team Role Board | `Vibecode: Open AI Team Role Board` |
| Preview `.n8n.json` Workflow Graph | `Vibecode: Preview n8n Workflow` |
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
