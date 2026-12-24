# Vibecode Studio

[English](README.en.md) | **Tiếng Việt**

**Vibecode Studio** (`T4VN/vibecode-studio`, giấy phép **MIT**) là nền tảng **Vibe-Coding Local-First Hybrid** hoạt động đồng thời trên **Web Studio** (`https://vibecode.t4vn.com` / `https://t4vn.com`) và **Desktop IDE dựa trên Code-OSS / VSCodium + VS Code Extension (`t4vn.vibecode-ai`)** cho **Windows, macOS, Linux**.

**Hướng dẫn sử dụng app (có hình):** [docs/huong-dan-su-dung.md](docs/huong-dan-su-dung.md)

## Kiến trúc & Điểm nổi bật

- **Đăng nhập tập trung qua T4VN Account (`https://account.t4vn.com`):**
  - Không lưu cơ sở dữ liệu mật khẩu cục bộ.
  - Xác thực **RS256 JWKS** trên Edge Worker (`apps/web`), `access_token` chỉ giữ trong RAM trình duyệt.
  - Desktop IDE sử dụng **OIDC PKCE (`S256`)** qua loopback `http://127.0.0.1:49155/callback`.
  - **An toàn mã nguồn mở ([SECURITY.md](SECURITY.md)):** Repo không chứa secret; `vibecode-web` chỉ cho phép `redirect_uris` HTTPS; `apps/web` từ chối token `vibecode-app` (audience isolation), kiểm tra chặt `Origin` CSRF trên `POST`/`DELETE`, và dùng `Dev Mock Login` cô lập trên `localhost` cho contributor.
- **Zero-Backend BYOK AI Relay:**
  - Gọi trực tiếp từ client tới **OpenAI**, **Google Gemini**, **Anthropic Claude** (`anthropic-dangerous-direct-browser-access: true`) và **Custom OpenAI-compatible**.
  - API Key không bao giờ gửi về backend hay lưu trong D1. Web có nút **Xóa API Key** tức thì; Desktop lưu trong két cục bộ quyền hạn chế (`0600`).
- **Tích hợp sẵn bộ luật CF-ViCode (Pháp lý VN 2025-2026 & SEO 95-100):**
  - Tự động nhắc AI và kiểm tra tuân thủ: Luật BVDLCN 91/2025 & NĐ 356/2025, Luật TMĐT 122/2025, Luật AI 134/2025, NĐ 147/2024, cùng chuẩn Google PageSpeed 95-100.
- **Tách biệt 2 tài khoản Cloudflare (2-Account Split) & Ranh giới Web vs. Desktop:**
  - **Account 1 (`t4vn.com` - Web Studio UI tại `https://vibecode.t4vn.com`):** Deploy bằng `npm run deploy:studio` (`cf deploy --mode studio`, Static Assets với `runWorkerFirst: false`), dùng SSO 1st-party với `account.t4vn.com` (không tin cậy bất kỳ domain `sdk.io.vn` nào).
  - **Account 2 (`sdk.io.vn` - Multisite & Publish API tại `https://api.sdk.io.vn` + `*.sdk.io.vn`):** Deploy bằng `npm run deploy:sdk` (`cf deploy --mode sdk-host` kèm D1 `DB`, KV `SITES_KV`, R2 `SITES_R2`), xác thực `Authorization: Bearer` RS256 JWT qua `account.t4vn.com/.well-known/jwks.json`. Mặc định các bản xem trước trên `*.sdk.io.vn` tự động hết hạn sau **48 giờ** (`SITE_TTL_HOURS=48`, trả về `410 Gone` và dọn sạch KV/R2 theo Cron mỗi 6 giờ, cho phép người khác đăng ký lại subdomain đã hết hạn; đặt `SITE_TTL_HOURS=0` để tắt giới hạn).
  - **Desktop IDE (Win/Mac/Linux - Code-OSS + `t4vn.vibecode-ai`):** Extension VS Code chuẩn (`t4vn.vibecode-ai`) chạy trực tiếp trong VS Code Extension Host (tương thích hoàn toàn với Open VSX & các extension như GitLens, Error Lens, Live Server, Python, Rust Analyzer, CodeLLDB, C#), hỗ trợ chế độ **Teach (Beginner)** & **Dev (Pro)**, `+ New Chat`, `■ Stop`, `Test Connection`, `AI Git Commit` (`scm/title`), tự động sinh `.vscode/launch.json` + `tasks.json` (`F5`), `WorkspaceEdit` Diff, Terminal tích hợp và `cf dev`/`cf deploy` (không dùng `*.sdk.io.vn`).
- **Trải nghiệm từ Beginner đến Pro trên Web Studio:**
  - Chuyển đổi 1 chạm giữa **Dễ dùng (Simple)** và **IDE Pro**; hỗ trợ **Visual Edit** (sửa chữ trực tiếp trên Preview + chọn màu thương hiệu), 5 mẫu khởi tạo chuẩn SEO 100 (`showcase-vi`, `portfolio-vi`, `ecommerce-vi`, `ai-tool-vi`, `game-vi`), nhập `.ZIP`/tệp dự án, **Checkpoints** (`Hoàn tác` + tự lưu nháp), tab **Console** bắt lỗi iframe kèm nút `Nhờ AI sửa lỗi`, `Test Kết nối AI`, `+ New Chat`, `■ Dừng`, và quản lý site `*.sdk.io.vn` (`Copy`, `Gia hạn`, `Xóa`).

## Cấu trúc Monorepo

- `packages/studio-ui` (`@vibecode/studio-ui`): Lõi giao diện Web Studio, AI BYOK relay, sandbox preview, FS adapter, T4VN SSO và bộ generator `.vscode/launch.json` + `tasks.json`.
- `packages/vscode-extension` (`t4vn.vibecode-ai`): Extension VS Code chuẩn (Dev/Teach/Debug/Deploy) đóng gói `.vsix`. Chạy được bằng gói Claude, ChatGPT hoặc Google của chính bạn qua CLI chính thức, kèm chế độ Team (Planner → Coder → Reviewer) dùng được cả API key và Ollama. Có bộ nhớ dự án dùng chung (`.vibecode/memory.md`), mẫu đội, tự chuyển sang agent dự phòng, Autopilot chạy dài và đặt lịch khi app đang mở.
- `packages/deployers` (`@vibecode/deployers`): Bộ adapter xuất bản (`sdk-cloud`, `cloudflare`, `vercel`, `vps-ssh`) và bộ quét chống lộ secret.
- `apps/web` (`@vibecode/web`): Edge Router Worker (`vibecode.t4vn.com` vs `api.sdk.io.vn` + `*.sdk.io.vn`), xác thực RS256 JWKS, D1/KV/R2 multisite và kiểm duyệt chống phishing.
- `apps/desktop` (`@vibecode/desktop`): Bộ đóng gói Desktop IDE từ MIT Code-OSS / VSCodium + Open VSX + `t4vn.vibecode-ai` (Windows / macOS / Linux). Hướng dẫn phát hành: [docs/desktop-release.md](docs/desktop-release.md).

## Khởi chạy phát triển

```bash
npm install
npm run typecheck
npm run build:ext     # Cần chạy trước khi test
npm run test
npm run dev           # Khởi chạy Web Studio (vscode.dev)
npm run build:desktop # Đóng gói Vibecode.exe / Vibecode.app độc lập
npm run start:desktop # Mở trực tiếp Vibecode Studio Desktop
```

## Giấy phép

Phát hành theo giấy phép [MIT](LICENSE) - Copyright (c) 2026 T4VN.
