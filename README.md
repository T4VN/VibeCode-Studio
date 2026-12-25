# Vibecode Studio

[English](README.en.md) | **Tiếng Việt**

**Vibecode Studio** (giấy phép **MIT**) là app lập trình cùng AI cho máy tính, dựa trên Code-OSS / VSCodium và extension `t4vn.vibecode-studio`. App dùng AI bằng API key của bạn, gói Claude / ChatGPT / Google qua CLI chính thức, hoặc Ollama trên máy.

**Hướng dẫn sử dụng app (có hình):** [docs/huong-dan-su-dung.md](docs/huong-dan-su-dung.md)

## Điểm nổi bật

- **Chat, Team và Autopilot:** hỏi và sửa code, giao việc cho đội Planner → Coder → Reviewer, hoặc để AI tự chạy dài và chạy theo lịch. Team và Autopilot làm trong bản sao tạm; dự án thật chỉ đổi khi bạn bấm Áp dụng.
- **AI của chính bạn:** API key (Gemini, OpenAI, Claude), CLI chính thức (Claude Code, Codex, Antigravity) hoặc Ollama. Yêu cầu đi thẳng từ máy bạn tới nhà cung cấp, không qua máy chủ T4VN. API key lưu trong kho bí mật của hệ điều hành. Danh sách model lấy theo đúng tài khoản hoặc key bạn đang dùng.
- **Dev và Teach:** trả lời gọn cho người đã quen, hoặc giải thích từng bước cho người học.
- **Đội tùy chỉnh:** thêm vai trò riêng, kiểm tra xung đột trước khi viết code, và UI Check (tắt sẵn) mở thử web bằng trình duyệt ẩn để báo lỗi trang.
- **Debug, Git, đăng web:** tự tạo cấu hình F5, viết nội dung commit, đưa web lên Cloudflare, Vercel, Netlify hoặc GitHub Pages bằng tài khoản của bạn. App quét khóa bí mật trước khi đưa lên.
- **Lịch chạy và n8n:** tạo việc chạy định kỳ trên mạng, và nhờ AI tạo quy trình n8n chạy trên máy bạn.
- **Quét bảo mật trên máy:** tìm lỗi phổ biến mà không gọi AI, và cảnh báo khi thay đổi chứa khóa bí mật.
- **Quy tắc website Việt Nam (tùy chọn):** nhắc AI theo luật Việt Nam và SEO khi làm website, kèm nút kiểm tra không gọi AI. Đây không phải tư vấn pháp lý.
- **Đăng nhập T4VN (tùy chọn):** OIDC PKCE qua `account.t4vn.com`, dùng để gửi góp ý. Xem [SECURITY.md](SECURITY.md).

**Máy hỗ trợ:** Windows x64, Mac chip Apple (M1 trở lên), Ubuntu và Debian x64. Hiện chưa có bản phát hành công khai, hãy build từ mã nguồn theo phần bên dưới.

## Cấu trúc Monorepo

- `packages/vscode-extension` (`t4vn.vibecode-studio`): extension chứa toàn bộ tính năng, đóng gói `.vsix`.
- `packages/studio-ui` (`@vibecode/studio-ui`): phần lõi dùng chung: gọi AI, cấu hình debug, quét bảo mật.
- `packages/deployers` (`@vibecode/deployers`): bộ khung dự án Cloudflare, cấu hình đăng web và lịch chạy cho từng nền tảng, bộ quét khóa bí mật.
- `apps/desktop` (`@vibecode/desktop`): đóng gói app từ VSCodium + Open VSX + extension. Hướng dẫn phát hành: [docs/desktop-release.md](docs/desktop-release.md).

## Khởi chạy phát triển

```bash
npm install
npm run typecheck
npm run build:ext     # Cần chạy trước khi test
npm run test
npm run build:desktop # Đóng gói Vibecode.exe / Vibecode.app độc lập
npm run start:desktop # Mở trực tiếp Vibecode Studio Desktop
```

## Giấy phép

Phát hành theo giấy phép [MIT](LICENSE) - Copyright (c) 2026 T4VN.
