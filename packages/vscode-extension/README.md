# Vibecode Studio (`t4vn.vibecode-studio`)

Zero-Backend BYOK AI Coding, Multi-Agent Team Review, Step-by-Step Teaching, Debugging, Local Automation, and Multi-Cloud Deployments inside VS Code.

![Vibecode Studio in VS Code](https://vibecode.t4vn.com/app-dark.webp)

---

## English Overview

**Vibecode Studio** brings a multi-agent coding team, beginner-friendly teaching mode, local security checks, and 1-click deployments directly into Visual Studio Code without routing your code or keys through any intermediary AI backend.

- **Zero-Backend BYOK & Official Subscriptions:** Connect your existing **Claude Code**, **Codex**, or **Antigravity** CLI subscription, enter your own **Google Gemini**, **OpenAI**, or **Anthropic Claude** API key (stored in your OS Keychain via VS Code `SecretStorage`), or run 100% offline with **Ollama** / **LM Studio**. Requests go straight from your machine to your chosen AI provider.
- **Chat With Files and Pictures:** Paste screenshots and copied files with `Ctrl+V`, name project files with `@`, keep a list of chats and run up to four at the same time. Choose **Plan only**, **Ask me** or **Accept edits** (with Undo), and how long the AI thinks. **Grok Build**, **OpenCode** and other ACP agents are supported as an experiment.
- **Specs and All Commands:** Agree on requirements with clear criteria, then give the AI one task at a time. Type `/` in the chat box to search everything the app can do.
- **Multi-Agent Team & Safe Copy Review:** Run a coordinated team (Planner, Dual Parallel Coders, Peer Cross-Audit, Reviewer, plus Custom Roles) inside an isolated temporary staging copy of your project. Your real workspace files only change when you inspect the native VS Code Diff and click **Apply** (with Undo).
- **Beginner (`Teach`) & Pro (`Dev`) Modes:** Switch anytime between **Teach** mode (step-by-step guided explanations for learners) and **Dev** mode (concise code and architecture output for experienced engineers).
- **1-Click Multi-Cloud Deploy, Local n8n & Cron Automation:** Built-in pre-deploy secret key scanner before publishing to **Cloudflare** (`cf dev` / `cf deploy`), **Vercel**, **Netlify**, or **GitHub Pages**, plus dedicated Activity Bar views for local **n8n** workflows and scheduled **Cron** jobs.
- **Local Security & Quality Checks:** Offline Strix SAST rules, local headless browser **UI Check**, 1-click `F5` debug setup (`.vscode/launch.json` and `.vscode/tasks.json`), `@problems` QuickFix lightbulbs, AI Git Commit generation, and optional website checks for law (Vietnam, EU, US), policy pages and SEO.
- **Optional Vibecode Emerald Themes:** Ships with optional **Vibecode Dark** and **Vibecode Light** color themes (`Ctrl+K Ctrl+T` -> `Vibecode Dark` / `Vibecode Light`). Installing the extension never overrides your existing VS Code theme or telemetry settings.

---

## Tổng quan (Tiếng Việt)

**Vibecode Studio** mang đội ngũ AI đa tác tử, chế độ hướng dẫn từng bước cho người mới, công cụ rà soát bảo mật trên máy và tính năng đưa web lên mạng chỉ với 1 cú nhấp vào ngay trong Visual Studio Code.

- **BYOK Không Máy Chủ Trung Gian & Gói Đăng Ký Chính Thức:** Dùng trực tiếp gói **Claude Code**, **Codex**, **Antigravity CLI** sẵn có trên máy, nhập API key **Gemini / OpenAI / Claude** (lưu an toàn trong két hệ điều hành qua `SecretStorage`), hoặc chạy nội bộ 100% với **Ollama**. Yêu cầu đi thẳng từ máy bạn tới nhà cung cấp AI đã chọn.
- **Chat Kèm Ảnh và Tệp:** Dán ảnh chụp màn hình và tệp đang copy bằng `Ctrl+V`, nhắc tệp trong dự án bằng `@`, giữ danh sách trò chuyện và chạy tối đa bốn cuộc cùng lúc. Chọn **Chỉ lập kế hoạch**, **Hỏi tôi** hoặc **Tự áp dụng** (có hoàn tác), và mức suy nghĩ của AI. **Grok Build**, **OpenCode** và AI khác qua ACP đang ở mức thử nghiệm.
- **Đặc Tả và Tất Cả Lệnh:** Thống nhất yêu cầu có tiêu chí rõ ràng, rồi giao từng việc cho AI. Gõ `/` trong ô chat để tìm mọi việc app làm được.
- **Đội Ngũ Đa Tác Tử & Duyệt Bản Sao An Toàn:** Lập kế hoạch (Planner), hai AI viết code song song (Dual Coders), kiểm tra chéo (Cross-Audit), rà soát (Reviewer) và thêm vai trò tùy chỉnh trên bản sao tạm. Thư mục dự án thật chỉ thay đổi khi bạn xem Diff và bấm **Áp dụng** (có nút hoàn tác).
- **Hai Chế Độ `Teach` (Người Mới) & `Dev` (Chuyên Nghiệp):** Chuyển nhanh giữa giải thích từng bước dễ hiểu hoặc trả lời ngắn gọn, tập trung vào mã nguồn.
- **Đăng Web Đa Nền Tảng, n8n & Lịch Chạy Tự Động:** Tự động quét lộ khóa bí mật trước khi đăng lên **Cloudflare**, **Vercel**, **Netlify**, **GitHub Pages**, kèm khung quản lý quy trình **n8n** trên máy và xuất lịch **Cron**.
- **Kiểm Tra Bảo Mật & Chất Lượng Ngay Trên Máy:** Quét mã nguồn Strix SAST ngoại tuyến, mở trình duyệt ẩn kiểm tra giao diện (**UI Check**), tự tạo cấu hình gỡ lỗi `F5` và kiểm tra website về luật (Việt Nam, EU, Mỹ), trang chính sách và SEO (tùy chọn).
- **Giao Diện Xanh Vibecode Tùy Chọn:** Kèm 2 giao diện màu dịu mắt **Vibecode Dark** và **Vibecode Light** (`Ctrl+K Ctrl+T`), không tự ý đổi giao diện hay cài đặt sẵn có của VS Code.

---

## Quick Shortcuts

| Action | Shortcut / Command |
|---|---|
| Open Vibecode Studio Sidebar | `Ctrl+Alt+I` (`Cmd+Alt+I` on macOS) |
| Auto-Configure `F5` Debug | `Ctrl+Alt+D` (`Cmd+Alt+D` on macOS) |
| Welcome & Track Setup | `Vibecode: Màn hình chào mừng và thiết lập` |
| Switch `Dev` / `Teach` Mode | `Vibecode: Đổi giữa Dev và Teach` |
| Switch Color Theme (Optional) | `Preferences: Color Theme` -> `Vibecode Dark` / `Vibecode Light` |

---

## Links & Support

- **Website:** [https://vibecode.t4vn.com](https://vibecode.t4vn.com)
- **Standalone Desktop IDE (Windows / macOS / Linux):** [https://vibecode.t4vn.com/download](https://vibecode.t4vn.com/download)
- **Source Code & Issues:** [https://github.com/T4VN/VibeCode-Studio](https://github.com/T4VN/VibeCode-Studio)
- **Privacy Policy:** [https://vibecode.t4vn.com/privacy](https://vibecode.t4vn.com/privacy)
- **License:** MIT License - Copyright (c) T4VN
