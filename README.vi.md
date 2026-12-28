<div align="center">

<img src="apps/desktop/branding/icon-128.png" width="96" height="96" alt="Logo Vibecode Studio">

# Vibecode Studio

**App lập trình cùng AI, miễn phí và mã nguồn mở, dùng chính AI bạn đang có.**

Đội AI lập kế hoạch, viết code và rà soát trong bản sao an toàn. Dự án chỉ đổi khi bạn bấm Áp dụng.

[![Bản mới nhất](https://img.shields.io/github/v/release/T4VN/VibeCode-Studio?label=release&color=1f7a4d)](https://github.com/T4VN/VibeCode-Studio/releases/latest)
[![Giấy phép MIT](https://img.shields.io/badge/license-MIT-1f7a4d)](LICENSE)
[![GitHub stars](https://img.shields.io/github/stars/T4VN/VibeCode-Studio?color=1f7a4d)](https://github.com/T4VN/VibeCode-Studio/stargazers)

[![Tải cho Windows](https://img.shields.io/badge/T%E1%BA%A3i-Windows-1f7a4d?style=for-the-badge)](https://github.com/T4VN/VibeCode-Studio/releases/latest)
[![Tải cho macOS](https://img.shields.io/badge/T%E1%BA%A3i-macOS-1f7a4d?style=for-the-badge&logo=apple)](https://github.com/T4VN/VibeCode-Studio/releases/latest)
[![Tải cho Linux](https://img.shields.io/badge/T%E1%BA%A3i-Linux-1f7a4d?style=for-the-badge&logo=linux&logoColor=white)](https://github.com/T4VN/VibeCode-Studio/releases/latest)

[English](README.md) | **Tiếng Việt** | [Website](https://vibecode.t4vn.com/) | [Xem demo](https://vibecode.t4vn.com/#demo)

</div>

![Vibecode Studio sau khi đội AI thêm giỏ hàng cho trang quán cà phê: các file đã đổi bên trái, code bên phải](docs/images/huong-dan/team-da-apply.png)

## Vì sao chọn Vibecode Studio?

- **Dùng AI bạn đã trả tiền.** Dùng gói Claude, ChatGPT hoặc Google qua CLI chính thức (Claude Code, Codex, Antigravity, và đang thử nghiệm Grok Build, OpenCode, Kiro CLI cùng AI khác hỗ trợ ACP), API key của bạn (Gemini, OpenAI, Claude), hoặc Ollama trên máy.
- **Bạn luôn quyết định.** Team và Autopilot làm trong bản sao tạm. Bạn xem khác biệt rồi mới bấm Áp dụng. Không ưng thì hoàn tác.
- **Không qua máy chủ trung gian.** Yêu cầu đi thẳng từ máy bạn tới nhà cung cấp AI. API key lưu trong kho bí mật của hệ điều hành, và phần gửi dữ liệu sử dụng của trình soạn thảo đã được tắt.
- **Trình soạn thảo quen thuộc.** Dựa trên Code-OSS / VSCodium, dùng extension từ Open VSX.

### Một studio AI cho mọi cấp độ

- **Người mới · Chưa biết code (`Teach`):** Mô tả bằng tiếng Việt, xem giải thích từng bước, xem thử trực tiếp và đưa web lên mạng chỉ với vài cú bấm.
- **Lập trình viên chuyên nghiệp (`Vibe`):** Trả lời gọn, xem diff từng dòng, điều phối đội AI đa vai, Git tích hợp sẵn, BYOK / Ollama và mở rộng Open VSX.
- **Trợ lý thực chiến cho `FDE`:** Dựng nhanh MVP trong vài giờ, tạo & sửa lỗi quy trình **n8n** ngay trong editor, chạy lịch **Cloudflare** trên mạng, rà lộ mật khẩu và đăng đa nền tảng tức thì.

## Tải về

Chọn file cho máy của bạn ở [bản phát hành mới nhất](https://github.com/T4VN/VibeCode-Studio/releases/latest):

| Máy của bạn | File | Cập nhật |
|---|---|---|
| Windows x64 | `Vibecode-Studio-Setup-x64-<version>.exe` | Tự động |
| Mac chip Apple (M1 trở lên) | `Vibecode-Studio-macOS-arm64-<version>.dmg` | Tự động |
| Ubuntu hoặc Debian x64 | `Vibecode-Studio-linux-x64-<version>.deb` | App báo khi có bản mới |

Bản Windows chưa ký số nên SmartScreen có thể cảnh báo. Chỉ mở file tải từ trang phát hành ở trên.

**Đang dùng VS Code, Cursor hoặc Windsurf?** Cài extension từ [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=t4vn.vibecode-studio) hoặc [Open VSX](https://open-vsx.org/extension/t4vn/vibecode-studio):

```bash
code --install-extension t4vn.vibecode-studio
```

## Bắt đầu

1. Mở thư mục dự án.
2. Bấm biểu tượng cây xương rồng bên trái, hoặc nhấn `Ctrl+Alt+I`.
3. Bấm biểu tượng bánh răng ở đầu khung để mở **Cài đặt**, rồi chọn gói AI, nhập API key hoặc dùng Ollama.
4. Viết điều bạn muốn, xem thay đổi, rồi bấm **Áp dụng**.

Không cần tài khoản T4VN để dùng AI.

![Một bản sửa được đề xuất: AI giải thích lỗi bên trái, phần so sánh mở bên phải](docs/images/huong-dan/xem-diff.png)

## Tính năng

| | |
|---|---|
| **Chat** | Hỏi về code hoặc sửa việc nhỏ, thay đổi nào cũng có bản so sánh. Dán ảnh chụp màn hình và tệp, nhắc tệp bằng `@`, chạy nhiều cuộc trò chuyện cùng lúc |
| **Bạn chọn quyền của AI** | Chỉ lập kế hoạch, hỏi trước mỗi thay đổi, hoặc tự áp dụng và có nút hoàn tác. Tệp bí mật, cấu hình tự chạy và tệp chỉ dẫn AI vẫn luôn chờ bạn bấm |
| **Kiểm tra sau khi áp dụng** | Chạy bộ lệnh test, typecheck hoặc UI Check mà bạn đã duyệt riêng cho thư mục này ngay sau khi áp dụng tệp |
| **Ghi chú dự án & `/quy-trình`** | Đề nghị lưu quy ước lặp lại vào `.vibecode/memory.md` có ô sửa câu chữ trước khi lưu, và biến yêu cầu hay dùng thành lệnh `/tên-riêng` |
| **Token & chi phí dưới câu trả lời** | Hiện số token, chi phí API key ước tính hoặc hạn mức do CLI tự báo ngay dưới mỗi câu trả lời |
| **Mẫu dựng sẵn** | Bắt đầu với trang giới thiệu, web app React hoặc cửa hàng online mẫu, chạy thử được ngay |
| **Đặc tả (`Solo` & `Meeting`)** | Một AI viết đặc tả ngay ở **Solo**, hoặc để ba vai Sản phẩm, Kỹ thuật, Rủi ro góp ý và phản biện một lượt ở **Meeting** để bạn chốt trước khi viết đặc tả |
| **Team & Bàn phân vai AI** | Planner, Coder và Reviewer chia nhau làm. Kéo thả hoặc bấm chọn model, vai chuyên gia và AI dự phòng ngay trên **Bàn phân vai AI** |
| **Autopilot** | Giao một mục tiêu để đội tự làm lâu hơn, ngay lúc này hoặc theo lịch. Bạn là người áp dụng kết quả |
| **Vibe và Teach** | Trả lời gọn cho người đã quen, hoặc giải thích từng bước cho người học |
| **Đăng web** | Cloudflare, Vercel, Netlify hoặc GitHub Pages bằng tài khoản của bạn. App quét khóa bí mật trước |
| **Xem thử** | Chạy dự án và mở trang ngay cạnh khung chat. Lệnh nào báo lỗi thì bấm một nút để nhờ AI sửa |
| **Debug và Git** | Tạo cấu hình `F5`, sửa lỗi được báo và viết nội dung commit |
| **Tất cả lệnh** | Gõ `/` trong ô chat để tìm mọi việc app làm được |
| **Tự động hóa** | Mở giao diện **n8n** ngay trong editor, xem sơ đồ `.n8n.json`, cập nhật (`PUT`), kéo về Git, **Sửa lỗi AI** từ log chạy lỗi và đặt lịch **Cloudflare** trên mạng |
| **UI Check** (tùy chọn) | Mở thử web bằng trình duyệt ẩn và báo lỗi trang |
| **Quét bảo mật** | Tìm lỗi phổ biến ngay trên máy, không gọi AI |
| **Quy tắc website** (tùy chọn) | Nhắc AI về luật dữ liệu (Việt Nam, EU, Mỹ), trang chính sách và SEO. Đây không phải tư vấn pháp lý |

Hướng dẫn đầy đủ có hình: [docs/huong-dan-su-dung.md](docs/huong-dan-su-dung.md)

## Đóng góp

Bạn có thể báo lỗi, góp ý hoặc gửi pull request. Hãy [mở issue](https://github.com/T4VN/VibeCode-Studio/issues), hoặc fork repo và build bằng Node.js LTS và Git:

```bash
npm install
npm run typecheck
npm run build:ext     # Cần chạy trước khi test
npm run test
npm run build:desktop # Đóng gói app Desktop
npm run start:desktop # Mở app
```

| Thư mục | Nội dung |
|---|---|
| `packages/vscode-extension` | Extension chứa toàn bộ tính năng, đóng gói `.vsix` |
| `packages/studio-ui` | Phần lõi dùng chung: gọi AI, cấu hình debug, quét bảo mật |
| `packages/deployers` | Cấu hình đăng web và lịch chạy cho từng nền tảng, bộ quét khóa bí mật |
| `apps/desktop` | Đóng gói app từ VSCodium, Open VSX và extension ([hướng dẫn phát hành](docs/desktop-release.md)) |

Đọc [AGENTS.md](AGENTS.md) để biết kiến trúc và quy tắc bảo mật. Nếu tìm thấy lỗ hổng, hãy báo riêng theo [SECURITY.md](SECURITY.md).

**Nếu Vibecode Studio có ích với bạn, một ⭐ sẽ giúp nhiều người khác tìm thấy app.**

## Giấy phép

[MIT](LICENSE) - Copyright (c) 2026 T4VN.
