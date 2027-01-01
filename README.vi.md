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

![Studio: nhắn cho AI ở bên trái, trang đang chạy ở bên phải](docs/images/huong-dan/studio-lam.png)

<sub>Câu trả lời của AI và địa chỉ trang trong ảnh là ví dụ.</sub>

## Mới trong 2.0: Studio

Một cửa sổ đi từ ý tưởng tới trang trên mạng, không cần biết code.

1. **Nói điều bạn muốn.** Chọn AI một lần, đặt tên, trang hiện ra ngay cạnh khung chat.
2. **Chỉ vào chỗ cần sửa.** Bấm một chỗ trên trang rồi viết điều muốn đổi.
3. **Kiểm thử.** App tự bấm thử trang như một người dùng và chỉ ra bước bị hỏng. Kịch bản xuất được sang Playwright.
4. **Lên mạng.** App chỉ báo xong khi thật sự có địa chỉ trang.

![Bước Kiểm thử: các kịch bản đã đạt](docs/images/huong-dan/studio-kiem-thu.png)

Trình soạn thảo, đội AI, Autopilot, n8n và FDE Workbench vẫn còn đủ trong **Công cụ nâng cao**. Nâng cấp từ bản 1.x thì app hỏi bạn muốn dùng giao diện nào.

## Vì sao chọn Vibecode Studio?

- **Dùng AI bạn đã trả tiền.** Dùng gói Claude, ChatGPT, Google hoặc GitHub Copilot qua CLI chính thức (Claude Code, Codex, Antigravity, và đang thử nghiệm Grok Build, OpenCode, Kiro CLI, GitHub Copilot CLI cùng AI khác hỗ trợ ACP), API key của bạn (Gemini, OpenAI, Claude), hoặc Ollama trên máy.
- **Bạn luôn quyết định.** Team và Autopilot làm trong bản sao tạm. Bạn xem khác biệt rồi mới bấm Áp dụng. Không ưng thì hoàn tác.
- **Không qua máy chủ trung gian.** Yêu cầu đi thẳng từ máy bạn tới nhà cung cấp AI. API key lưu trong kho bí mật của hệ điều hành, và phần gửi dữ liệu sử dụng của trình soạn thảo đã được tắt.
- **Trình soạn thảo quen thuộc.** Dựa trên Code-OSS / VSCodium, dùng extension từ Open VSX.

### Một studio AI cho mọi cấp độ

- **Người mới · Chưa biết code (`Teach`):** Mô tả bằng tiếng Việt, xem giải thích từng bước, xem thử trực tiếp và đưa web lên mạng chỉ với vài cú bấm.
- **Lập trình viên chuyên nghiệp (`Vibe`):** Trả lời gọn, xem diff từng dòng, điều phối đội AI đa vai, Git tích hợp sẵn, BYOK / Ollama và mở rộng Open VSX.
- **Trợ lý thực chiến cho `FDE`:** Mở **FDE Workbench** dùng AI Harness cục bộ & máy chủ **MCP** có kiểm soát quyền, chạy **AI Eval** cục bộ (tương thích Promptfoo) và xem **Run Trace**, khởi tạo mẫu FDE, xuất tài liệu bàn giao `docs/HANDOVER.md`, gỡ lỗi **n8n** ngay trong editor và đăng đa nền tảng 1-Click.

![FDE Workbench: máy chủ MCP có kiểm soát, AI Eval cục bộ tương thích Promptfoo, nhật ký Run Trace và xuất tài liệu bàn giao](docs/images/huong-dan/fde-workbench.png)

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

1. Mở app, gõ điều bạn muốn làm rồi bấm **Bắt đầu**.
2. Chọn AI: dùng gói sẵn có, nhập API key Gemini, hoặc bắt đầu từ mẫu khi chưa có AI.
3. Đặt tên dự án, rồi sửa trang bằng cách nhắn hoặc chỉ vào chỗ cần đổi.
4. Bấm **Kiểm thử**, rồi **Lên mạng**.

Nếu dùng trình soạn thảo đầy đủ, hoặc extension trong VS Code:

1. Mở thư mục dự án.
2. Bấm biểu tượng cây xương rồng bên trái, hoặc nhấn `Ctrl+Alt+I`.
3. Bấm biểu tượng bánh răng ở đầu khung để mở **Cài đặt**, rồi chọn gói AI, nhập API key hoặc dùng Ollama.
4. Viết điều bạn muốn, xem thay đổi, rồi bấm **Áp dụng**.

Không cần tài khoản T4VN để dùng AI.

![Một bản sửa được đề xuất: AI giải thích lỗi bên trái, phần so sánh mở bên phải](docs/images/huong-dan/xem-diff.png)

## Tính năng

| | |
|---|---|
| **Studio** (bản Desktop) | Ba bước **Làm**, **Kiểm thử**, **Lên mạng** trong một cửa sổ. Chỉ vào chỗ cần sửa trên trang, thử theo kịch bản bằng trình duyệt ẩn mà không tốn lượt AI, xuất test cho Playwright |
| **Chat & `/compact`** | Hỏi về code hoặc sửa việc nhỏ, thay đổi nào cũng có bản so sánh. Dán ảnh và tệp, nhắc tệp bằng `@`, nén gọn hội thoại dài bằng `/compact` (giữ nguyên Hoàn tác), chạy nhiều tab chat cùng lúc và gộp 3 chiều Patience an toàn (kèm **Trọng tài gộp AI** kiểm chứng neo tùy chọn) |
| **Bạn chọn quyền của AI** | Chỉ lập kế hoạch, hỏi trước mỗi thay đổi, hoặc tự áp dụng và có nút hoàn tác. Tệp bí mật, cấu hình tự chạy, đặc tả, hooks, bộ Eval, tệp chỉ dẫn AI và tệp do AI Trọng tài gộp vẫn luôn chờ bạn bấm |
| **Kiểm tra sau áp dụng & Hooks** | Chạy bộ lệnh test, typecheck, AI Eval cục bộ hoặc UI Check đã duyệt sau khi áp dụng tệp, kèm **Event Hooks cục bộ an toàn** tùy chọn (`.vibecode/hooks.json` khi lưu tệp, xong việc hoặc trước khi commit) |
| **FDE Workbench (`MCP` · `Eval` · `Trace`)** | Đồng bộ vòng lặp công cụ & lệnh kiểm tra trên API, CLI và ACP (`commandLoopMode`), máy chủ MCP HTTPS/localhost có kiểm soát (`SecretStorage` lưu token & nạp theo Power `onDemandOnly`), chạy Golden Dataset `.eval.json`, lưu Run Trace trong `workspaceState` (không gửi telemetry) và xuất `docs/HANDOVER.md` (tự tổng hợp lịch Cron & tiến độ Multi-Spec) |
| **Ghi chú dự án & Vibecode Powers** | Đề nghị lưu quy ước lặp lại vào `.vibecode/memory.md` sau khi bạn duyệt câu chữ, và biến `.vibecode/workflows/*.md` thành lệnh `/tên-riêng` hoặc ngữ cảnh động **Vibecode Powers** (`triggers`, `mcp`, `autoActivate`) |
| **Token & chi phí dưới câu trả lời** | Hiện số token, chi phí API key ước tính hoặc hạn mức do CLI tự báo ngay dưới mỗi câu trả lời |
| **Mẫu dựng sẵn & Không gian nhóm** | Bắt đầu với trang giới thiệu, web app React, cửa hàng online, 3 mẫu **Không gian nhóm tự chủ** trên Cloudflare Workers + D1 (Lịch nội dung, Bảng chốt thiết kế, Trang sự kiện & Q&A), hoặc 3 mẫu FDE (RAG Chatbot, Tự động hóa Hybrid, Cổng vận hành Ops) |
| **Đa đặc tả (`Solo` & `Meeting`)** | Quản lý nhiều bộ đặc tả `feature`, `bugfix`, `quick` trong `.vibecode/specs/<slug>/` ở chế độ **Solo** hoặc họp 3 vai chỉ-đọc **Meeting** |
| **Team, `Flow ↔ Board` & Live Feed** | Planner, hai Coder song song và Reviewer chia việc kèm cầu dao chống lặp lỗi (**Circuit-Breaker**). Chuyển **Bàn phân vai AI** giữa **Bảng cột** và **Sơ đồ luồng** SVG, xem trực tiếp dòng suy nghĩ ở **Bảng trực tiếp AI** (`/live-feed`), điều hướng/tạm dừng giữa lượt và hỏi bàn tròn chỉ-đọc |
| **Autopilot** | Giao một mục tiêu để đội tự làm từ 15 phút–8 giờ, thời gian tùy chỉnh (tối đa 168 giờ) hoặc không giới hạn giờ kèm trần số vòng, ngay lúc này hoặc theo lịch. Bạn là người áp dụng kết quả |
| **Vibe, Teach và FDE** | Trả lời gọn cho người đã quen (`Vibe`), giải thích từng bước cho người học (`Teach`), hoặc ưu tiên kiểm thử Eval & bàn giao vận hành (`FDE`) |
| **Đăng web** | Cloudflare, Vercel, Netlify hoặc GitHub Pages bằng tài khoản của bạn. App quét khóa bí mật trước |
| **Xem thử** | Chạy dự án và mở trang ngay cạnh khung chat. Lệnh nào báo lỗi thì bấm một nút để nhờ AI sửa |
| **Debug và Git** | Tạo cấu hình `F5`, sửa lỗi được báo và viết nội dung commit |
| **Tất cả lệnh** | Gõ `/` trong ô chat để tìm mọi việc app làm được |
| **Tự động hóa** | Mở giao diện **n8n** ngay trong editor, kéo thả & chỉnh nhanh trên sơ đồ `.n8n.json` (`Ctrl+Z`, kiểm tra trước tài khoản thiếu/đủ), cập nhật (`PUT`), kéo về Git, **Sửa lỗi AI** từ log chạy lỗi và đặt lịch **Cloudflare** trên mạng |
| **UI Check** (tùy chọn) | Mở thử web bằng trình duyệt ẩn và báo lỗi trang |
| **Quét bảo mật** | Tìm lỗi phổ biến ngay trên máy, không gọi AI |
| **Quy tắc website** (tùy chọn) | Nhắc AI về luật dữ liệu (Việt Nam, EU, Mỹ), trang chính sách và SEO. Đây không phải tư vấn pháp lý |

![Bàn phân vai AI: kéo thả chọn nhiều hãng AI cho Planner, hai làn Coder song song, Reviewer, chuyên gia và AI dự phòng](docs/images/huong-dan/ban-phan-vai-ai.png)

Hướng dẫn đầy đủ có hình: [docs/huong-dan-su-dung.md](docs/huong-dan-su-dung.md)

## So sánh nhanh

Vibecode Studio không tự tạo mô hình AI mới mà kết nối và điều phối các gói AI/API bạn đã có, tập trung vào **kiểm soát an toàn**, **quy trình đa vai** và **trọn luồng từ đặc tả tới triển khai**.

| Tiêu chí | Vibecode Studio | Google Antigravity | Claude (Pro / Claude Code) | GitHub Copilot |
|---|---|---|---|---|
| **Hình thức** | Bản đóng gói từ Code-OSS / VSCodium & extension cho VS Code / Cursor / Windsurf | IDE độc lập, Desktop App, extension (VS Code, JetBrains…), CLI (`agy`) & SDK | Ứng dụng Claude Desktop (MCP, Cowork) & Claude Code (CLI / extension) | Extension trong IDE (VS Code, JetBrains…) & Copilot CLI |
| **Cách AI làm việc** | Đa vai (Chat, Spec Solo/Meeting, Team Planner → Coder → Reviewer, Autopilot, Bàn phân vai AI) | Agentic IDE với Agent, Orchestrator & Subagents thực thi nhiều bước | Trợ lý hội thoại & coding agent đọc/sửa code, chạy lệnh trực tiếp | Gợi ý code inline (autocomplete), Chat & Agent mode sửa nhiều tệp |
| **Nguồn mô hình AI** | Tự do (API key riêng, Ollama cục bộ, hoặc CLI chính thức: Claude Code, Codex, Antigravity, GitHub Copilot CLI, ACP) | Hệ sinh thái Gemini cùng các mô hình bên thứ ba (tùy gói tài khoản) | Các mô hình Claude của Anthropic (Sonnet, Opus, Haiku) | Đa mô hình (GPT, Claude, Gemini…) trong gói của GitHub |
| **An toàn mã nguồn** | Team, Autopilot và Spec Meeting chạy trên bản sao tạm; Chat dùng Diff & Hoàn tác, chặn `.env`/khóa bí mật | Sửa trong môi trường phát triển, dựa vào kiểm soát quyền và Git/diff để rà soát | Tùy cấp quyền thư mục MCP hoặc quyền thực thi trong dự án của Claude Code | Sửa trực tiếp vào tệp đang mở với Accept/Reject từng thay đổi và Git |
| **Quyền riêng tư & Dữ liệu** | Zero-server, tắt telemetry, gọi thẳng nhà cung cấp hoặc chạy 100% cục bộ bằng Ollama | Phụ thuộc hạ tầng đám mây và chính sách dữ liệu của Google | Phụ thuộc hạ tầng đám mây và chính sách dữ liệu của Anthropic | Phụ thuộc hạ tầng đám mây và chính sách dữ liệu của GitHub |
| **Tính năng đặc thù** | Nhúng & sửa lỗi n8n, FDE Workbench (`MCP`, `AI Eval`, `Run Trace`, `HANDOVER.md`), đăng web & lịch chạy Cloudflare / Vercel / Netlify / GitHub Pages, quét bảo mật, UI Check, chế độ `Teach`, nhắc quy tắc website (VN/EU/US — không phải tư vấn pháp lý) | Tối ưu cho hệ sinh thái Google, đa phương thức và trình duyệt/công cụ tích hợp sâu | Đọc hiểu ngữ cảnh dài tốt, hệ sinh thái MCP và Claude Code mạnh trong terminal | Tích hợp sâu với GitHub (PR, Issues, Actions) và gợi ý code tốc độ cao |
| **Chi phí** | App miễn phí (MIT), tự trả phí API/gói AI sẵn có hoặc miễn phí khi dùng Ollama | Có gói miễn phí (giới hạn lượt) và các gói trả phí (AI Pro / Ultra / Workspace) | Thuê bao hàng tháng theo gói Claude hoặc trả theo mức dùng API | Gói miễn phí giới hạn hoặc thuê bao hàng tháng của GitHub |

### Điểm khác biệt và đánh đổi

- **Kiểm soát chéo đa vai:** Thay vì một AI vừa tự viết vừa tự kiểm tra, Vibecode Studio tách rõ Planner, Coder và Reviewer (có thể phối nhiều hãng AI khác nhau) để bắt lỗi trước khi bạn duyệt.
- **Không khóa nhà cung cấp:** Tận dụng chính gói Claude (Claude Code), ChatGPT (Codex), Google Antigravity, API key hoặc Ollama bạn đang có mà không phải mua thêm thuê bao riêng.
- **Trọn luồng từ đặc tả tới vận hành:** Gom Spec, viết code, n8n, AI Eval cục bộ, quét khóa bí mật và đăng đa nền tảng vào cùng một cửa sổ.
- **Đánh đổi về sự tiện lợi:** Phù hợp nhất khi làm tính năng nhiều tệp, dựng dự án mới, học lập trình (`Teach`) hoặc triển khai cho khách (`FDE`); nếu bạn chỉ cần gợi ý nhanh từng dòng code khi gõ tay, GitHub Copilot vẫn gọn hơn.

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
