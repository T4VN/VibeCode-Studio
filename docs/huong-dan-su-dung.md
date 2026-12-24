# Hướng dẫn sử dụng Vibecode Studio

Tài liệu này dành cho người dùng bản Desktop. Giao diện app đang là tiếng Anh, nên tên nút trong bài được giữ nguyên để bạn dễ tìm.

> Ảnh trong bài chụp từ app thật trên Windows, với dự án mẫu `quan-ca-phe`, tài khoản mẫu `demo@example.com` và câu trả lời AI mẫu. Câu trả lời bạn nhận được sẽ khác.

## Mục lục

1. [Bắt đầu nhanh](#1-bắt-đầu-nhanh)
2. [Cài đặt](#2-cài-đặt)
3. [Làm quen màn hình](#3-làm-quen-màn-hình)
4. [Chọn AI để dùng](#4-chọn-ai-để-dùng)
5. [Chat: hỏi và sửa code](#5-chat-hỏi-và-sửa-code)
6. [Team: ba vai cùng làm](#6-team-ba-vai-cùng-làm)
7. [Autopilot: tự chạy dài](#7-autopilot-tự-chạy-dài)
8. [Đặt lịch chạy](#8-đặt-lịch-chạy)
9. [Bộ nhớ dự án](#9-bộ-nhớ-dự-án)
10. [Quy tắc website: luật Việt Nam và SEO](#10-quy-tắc-website-luật-việt-nam-và-seo)
11. [Tab Specs: viết đặc tả trước](#11-tab-specs-viết-đặc-tả-trước)
12. [Tab Deploy: debug, xem trước, đưa lên mạng](#12-tab-deploy-debug-xem-trước-đưa-lên-mạng)
13. [Git và menu chuột phải](#13-git-và-menu-chuột-phải)
14. [Tài khoản T4VN và góp ý](#14-tài-khoản-t4vn-và-góp-ý)
15. [Dữ liệu của bạn đi đâu](#15-dữ-liệu-của-bạn-đi-đâu)
16. [Phím tắt](#16-phím-tắt)
17. [Gặp lỗi thì làm gì](#17-gặp-lỗi-thì-làm-gì)

## 1. Bắt đầu nhanh

1. Mở app, chọn **File > Open Folder** và mở thư mục dự án.
2. Bấm biểu tượng nhánh cây ở cột bên trái, hoặc nhấn `Ctrl+Alt+I`.
3. Vào tab **Settings** và chọn AI: nhập API key, dùng gói Claude / ChatGPT / Google sẵn có, hoặc dùng Ollama trên máy ([mục 4](#4-chọn-ai-để-dùng)).
4. Về tab **Agent**, gõ yêu cầu rồi nhấn `Enter`.
5. Xem thay đổi bằng **Raw Diff**, ưng thì bấm **✓ Apply**.

Không cần đăng nhập tài khoản T4VN để dùng AI.

## 2. Cài đặt

Bản cài đặt sẽ nằm ở [GitHub Releases](https://github.com/T4VN/VibeCode-Studio/releases). **Hiện chưa có bản phát hành công khai nào**, nên lúc này bạn cần tự build từ mã nguồn.

### Khi đã có bản phát hành

| Máy của bạn | File cần tải | Tự cập nhật |
|---|---|---|
| Windows x64 | `Vibecode-Studio-Setup-x64-<version>.exe` | Có, cài khi bạn thoát app |
| Windows x64, không cần cài | `Vibecode-Studio-win32-x64-<version>.zip` | Chỉ báo có bản mới |
| macOS Apple Silicon | `Vibecode-Studio-macOS-arm64-<version>.dmg` | Có |
| macOS Intel | `Vibecode-Studio-macOS-x64-<version>.dmg` | Có |

Bản Windows chưa ký số, nên SmartScreen có thể cảnh báo. Chỉ mở file tải từ đúng trang Releases ở trên. Linux chưa có bản phát hành và chưa tự cập nhật.

### Chạy từ mã nguồn

Cần Node.js LTS và Git. Trong thư mục mã nguồn, chạy lần lượt:

```powershell
npm install
```

```powershell
npm run build:desktop
```

```powershell
npm run start:desktop
```

## 3. Làm quen màn hình

![Màn hình chính: thanh Vibecode bên trái, file đang mở bên phải](images/huong-dan/tong-quan.png)

- **Cột biểu tượng ngoài cùng bên trái:** file, tìm kiếm, Git, debug, extension và Vibecode (nhánh cây). Phía dưới là tài khoản và cài đặt chung.
- **Thanh Vibecode:** có bốn tab **Agent**, **Specs**, **Deploy**, **Settings**.
- **Hai biểu tượng trên đầu thanh Vibecode:** mũ cử nhân đổi Dev / Teach, chìa khóa mở phần nhập API key.
- **Thanh trạng thái dưới cùng:** cho biết đang ở chế độ Dev hay Teach và đã đăng nhập T4VN chưa. Bấm vào để đổi.
- **Thanh bên phải:** ẩn sẵn. Nhấn `Ctrl+Alt+B` nếu cần mở.

### Ô nhập yêu cầu

Các nhãn phía trên ô nhập cho biết ngữ cảnh hiện tại: file đang mở, nhánh Git, số lỗi trong dự án. Phía dưới có hai nút chế độ:

| Nút | Tác dụng |
|---|---|
| **Chat / Team / Autopilot** | Mỗi lần bấm chuyển sang cách làm việc kế tiếp |
| **Vibe / Teach** | Vibe (tức Dev) trả lời gọn; Teach giải thích từng bước cho người học |

![Chế độ Teach được bật ở ô nhập và thanh trạng thái](images/huong-dan/che-do-day.png)

Nhãn **Strix Scan** chỉ bật khi bạn muốn AI chú ý thêm về bảo mật. Khi tắt, nhãn này không tốn thêm token.

## 4. Chọn AI để dùng

| Cách | Hợp với | Chi phí |
|---|---|---|
| **API key** | Người có key Gemini, OpenAI hoặc Claude | Tính tiền vào key của bạn |
| **CLI chính thức** | Người đã có gói Claude, ChatGPT hoặc Google | Tính vào hạn mức gói của bạn |
| **Ollama / Custom** | Người muốn chạy AI trên máy mình | Ollama chạy trên máy thì không mất phí gọi AI |

Vibecode Studio không thu phí.

### Cách A: dùng API key

![Phần Zero-Backend BYOK AI trong tab Settings](images/huong-dan/cai-dat-api-key.png)

1. Vào **Settings**, kéo xuống **Zero-Backend BYOK AI**.
2. Chọn **AI Provider** và điền **Model ID**, rồi bấm **Save Settings**.
3. Bấm **Set API Key**, chọn nhà cung cấp và dán key vào ô hiện ra.
4. Bấm **Test Connection** để kiểm tra.

![Chọn nhà cung cấp để lưu key](images/huong-dan/nhap-api-key.png)

Key được lưu trong kho bí mật của hệ điều hành. **Wipe Keys** xóa tất cả key đã lưu. Đừng dán key vào khung chat.

### Cách B: dùng gói Claude, ChatGPT hoặc Google

![Danh sách CLI và lựa chọn cho từng vai](images/huong-dan/cai-dat-tai-khoan-cli.png)

1. Trong **Your Subscriptions (Official CLIs)**, bấm **Install** cạnh Claude Code, Codex hoặc Antigravity.
2. App hiện đúng lệnh sẽ chạy. Đồng ý thì bấm **Install** và chờ terminal chạy xong.
3. Đóng terminal đó, hoặc bấm **Check** để app kiểm tra lại.
4. Bấm **Sign In**. CLI tự mở trình duyệt để bạn đăng nhập.
5. Ở **Run prompts with**, chọn CLI vừa cài, rồi bấm **Save Agents**.

![Hộp xác nhận trước khi cài CLI](images/huong-dan/cai-cli.png)

Mỗi CLI tự giữ phiên đăng nhập. Vibecode không đọc và không lưu token của bạn. Nếu app cảnh báo CLI có thể tính tiền vào tài khoản API, nghĩa là máy đang đặt sẵn một biến môi trường chứa key; hãy bấm hủy nếu bạn chỉ muốn dùng gói.

### Cách C: dùng Ollama

1. Cài Ollama, tải một model và để Ollama chạy.
2. Chọn **AI Provider** là **Custom / Ollama**.
3. Điền **Model ID** đúng tên model, ví dụ `qwen2.5-coder`.
4. Giữ địa chỉ mặc định `http://localhost:11434/v1/chat/completions`.
5. Bấm **Save Settings**, rồi **Test Connection**.

Cách này cũng dùng được với dịch vụ khác có API tương thích OpenAI. Khi đó nội dung được gửi tới địa chỉ bạn điền.

### Chọn agent dự phòng

Ở **When an agent reaches its limit, use** và **Then**, bạn có thể chọn hai agent thay thế khi agent đang chạy hết hạn mức. Agent dự phòng tự vào việc mà không hỏi lại, và cũng đọc được dự án. Chọn **Nobody, ask me** nếu bạn muốn được hỏi trước.

## 5. Chat: hỏi và sửa code

Dùng Chat để hỏi, giải thích hoặc sửa việc nhỏ.

1. Mở file liên quan.
2. Đặt nút chế độ ở **Chat**, gõ yêu cầu rồi nhấn `Enter`. Nhấn `Shift+Enter` để xuống dòng.
3. Nếu AI đề xuất sửa file, khung **Proposed edit** hiện ra.

![Câu trả lời kèm khung Proposed edit](images/huong-dan/chat-tra-loi.png)

4. Bấm **Raw Diff** để so sánh: đỏ là phần bị bỏ, xanh là phần thêm vào.

![Raw Diff mở trong vùng soạn thảo](images/huong-dan/xem-diff.png)

5. Bấm **✓ Apply** cho từng file, hoặc **Apply All** nếu có nhiều file. Muốn quay lại thì nhấn `Ctrl+Z` trong file đó.

Bấm **Stop** để dừng giữa chừng, dấu **+** ở góc trên để mở cuộc chat mới.

**Mẹo viết yêu cầu:** nói rõ file, kết quả mong muốn và điều không được đổi. Ví dụ: "Trong `menu.js`, viết gọn hàm `tongTien`, giữ nguyên kết quả."

## 6. Team: ba vai cùng làm

Dùng Team cho việc cần nhiều bước hoặc nhiều file. **Planner** lập kế hoạch, **Coder** viết code, **Reviewer** kiểm tra lại.

Các agent làm trong một bản sao tạm. Dự án thật giữ nguyên cho tới khi bạn bấm Apply. Dự án không cần dùng Git.

### Chuẩn bị đội

![Cài đặt đội trong tab Settings](images/huong-dan/cai-dat-team.png)

- **Planner / Coder / Reviewer:** chọn AI riêng cho từng vai, hoặc để **Same as above**.
- **Two coders at once:** cho phép hai coder chạy song song khi kế hoạch chia được thành các phần không trùng file.
- **Template:** chọn trọng tâm của đội, theo bảng dưới.

| Template | Dùng khi | Đội chú ý thêm |
|---|---|---|
| **Standard** | Việc thông thường | Không thêm gì |
| **Bug fix** | Sửa lỗi | Tìm nguyên nhân gốc, sửa ít nhất có thể |
| **Web interface** | Làm giao diện | Màn hình nhỏ, trợ năng, trạng thái trống / đang tải / lỗi |
| **Security** | Việc bảo mật | Dữ liệu không tin cậy, quyền truy cập, lộ khóa |
| **Tests** | Viết test | Trường hợp biên, không sửa code sản phẩm để test qua |

Nhớ bấm **Save Agents** sau khi đổi.

### Chạy một việc

**Bước 1.** Chuyển nút chế độ sang **Team** và gửi yêu cầu. Nếu app báo `Trust this folder...`, bạn cần xác nhận tin cậy thư mục rồi gửi lại.

**Bước 2.** Đọc kế hoạch. Bấm **Approve Plan** để làm, **Request Changes** để góp ý, **Cancel** để bỏ.

![Kế hoạch chờ duyệt](images/huong-dan/team-ke-hoach.png)

**Bước 3.** Chọn lệnh kiểm tra, ví dụ `npm run test`. Các lệnh này chạy thật trên máy bạn, gồm cả code AI vừa viết, nên bỏ chọn lệnh bạn không muốn.

![Chọn lệnh kiểm tra kết quả](images/huong-dan/team-chon-lenh.png)

**Bước 4.** Theo dõi tiến độ. Nếu kiểm tra hoặc review chưa đạt, coder được sửa thêm tối đa hai vòng. Mỗi lần chạy dùng tối đa 8 lượt gọi agent.

![Tiến độ của đội](images/huong-dan/team-dang-chay.png)

**Bước 5.** Xem kết quả. **Checks** là kết quả các lệnh kiểm tra, **Review** là nhận xét của reviewer.

![Kết quả chờ áp dụng](images/huong-dan/team-ket-qua.png)

**Bước 6.** Xem **Raw Diff**, rồi bấm **✓ Apply** hoặc **Apply All**.

![Sau khi áp dụng, nút Undo This Apply hiện ra](images/huong-dan/team-da-apply.png)

Muốn hoàn tác, bấm **Undo This Apply**.

### App bảo vệ dự án thế nào

- File bạn đã sửa trong lúc đội làm việc sẽ không bị ghi đè. App báo tên file để bạn tự ghép.
- Việc xóa file luôn được hỏi riêng.
- File bí mật như `.env` và khóa riêng không được chép vào bản sao.
- App cảnh báo nếu thay đổi có vẻ chứa khóa bí mật.
- Dự án quá lớn (trên 20.000 file hoặc 500 MB) sẽ được hỏi trước khi chép.

## 7. Autopilot: tự chạy dài

Autopilot lặp lại nhiều vòng Team cho tới khi đạt mục tiêu, hết thời gian hoặc bạn bấm **Stop**.

> Autopilot **tự duyệt kế hoạch** và có thể dùng nhiều hạn mức hoặc tiền API. Hãy thử với 30 phút trước.

1. Chuyển nút chế độ sang **Autopilot** và viết mục tiêu rõ ràng.
2. Chọn thời gian tối đa: 30 phút, 1, 2 hoặc 4 giờ.
3. Chọn các lệnh kiểm tra được phép chạy.

![Chọn thời gian cho Autopilot](images/huong-dan/autopilot-thoi-gian.png)

4. Khi dừng, app cho biết lý do và liệt kê thay đổi. Autopilot không tự áp dụng: bạn vẫn là người bấm **Apply**.

![Kết quả của Autopilot](images/huong-dan/autopilot-ket-qua.png)

## 8. Đặt lịch chạy

1. Vào **Settings > This Project > Schedule a Run**.

![Phần This Project trong tab Settings](images/huong-dan/cai-dat-du-an.png)

2. Nhập mục tiêu.
3. Chọn **Once** (một lần), **Every day** (hằng ngày), **Monday to Friday** (thứ Hai tới thứ Sáu) hoặc **Every week** (hằng tuần).

![Chọn tần suất chạy](images/huong-dan/dat-lich.png)

4. Nhập giờ theo dạng 24 giờ, ví dụ `21:30`, rồi chọn thời gian tối đa và lệnh kiểm tra.

![Lịch đã đặt trong phần This Project](images/huong-dan/lich-da-dat.png)

Bấm **Delete** để xóa lịch.

Lịch chỉ chạy khi **app đang mở đúng dự án và máy không ngủ**. Trễ hơn 1 giờ thì lần đó bị bỏ qua. Lịch dùng AI đang chọn trong Settings lúc chạy, nên nếu bạn đổi AI thì lịch cũng đổi theo.

## 9. Bộ nhớ dự án

Bộ nhớ là file `.vibecode/memory.md`, ghi các quy ước mà mọi agent cần biết.

- Thêm nhanh từ khung chat: `/remember Giá luôn tính bằng đồng, không có phần lẻ`
- Xem và sửa: **Settings > This Project > Open Project Memory**

![File bộ nhớ dự án](images/huong-dan/bo-nho-du-an.png)

Đội cũng có thể đề xuất ghi chú mới. Ghi chú đó hiện như một file thay đổi để bạn duyệt.

**Không ghi mật khẩu hoặc khóa vào đây**, vì nội dung được gửi tới AI và có thể được commit cùng dự án.

## 10. Quy tắc website: luật Việt Nam và SEO

Dành cho dự án website phục vụ khách ở Việt Nam. Mặc định tính năng này **tắt** và không tốn thêm token.

### Bật quy tắc cho AI

Vào **Settings > This Project > Website rules** và chọn loại website. Lựa chọn được lưu ngay vào `.vscode/settings.json` của dự án, nên ai mở dự án cũng dùng chung.

![Chọn loại website trong phần This Project](images/huong-dan/quy-tac-website.png)

| Lựa chọn | AI được nhắc thêm |
|---|---|
| **Company site, portfolio or blog** | SEO, tốc độ tải trang, trang bảo mật và điều khoản, ô đồng ý thu thập dữ liệu (Luật 91/2025/QH15) |
| **Online shop** | Như trên, thêm chính sách giá, thanh toán, giao hàng, đổi trả, khiếu nại (Luật 122/2025/QH15) |
| **AI tool** | Như trên, thêm nhãn cho biết đang dùng AI (Luật 134/2025/QH15) |
| **Online game** | Như trên, thêm nhãn độ tuổi và cảnh báo chơi quá 180 phút (Nghị định 147/2024/NĐ-CP) |

Quy tắc áp dụng cho cả Chat, Team và Autopilot. Chọn **Off** để tắt.

### Kiểm tra website

Bấm **Check Website**, hoặc chạy lệnh **Vibecode: Check Website**. Việc kiểm tra chạy trên máy bạn và không gọi AI. Nếu quy tắc đang tắt, app sẽ hỏi loại website trước.

![Kết quả kiểm tra website](images/huong-dan/kiem-tra-website.png)

- **Problems:** thiếu sót nên sửa.
- **Suggestions:** gợi ý thêm.
- **Confirm yourself:** việc app không thể tự kiểm tra, ví dụ thủ tục thông báo website bán hàng.

Bấm **Fix with AI** trong thông báo để giao danh sách này cho AI. Bạn vẫn xem và duyệt thay đổi như bình thường. AI được dặn không tự bịa tên, địa chỉ hay mã số thuế, nên hãy tự điền các chỗ trống đó.

**Giới hạn:** app đọc file HTML và tìm trang chính sách theo tên file. Trang do framework dựng (React, Vue...) chỉ được kiểm tra theo tên, và app không đánh giá nội dung chính sách. Kết quả này **không phải tư vấn pháp lý**. Luật có thể thay đổi, nên hãy hỏi người có chuyên môn trước khi mở bán.

## 11. Tab Specs: viết đặc tả trước

Hợp với tính năng lớn, khi bạn muốn thống nhất yêu cầu trước khi viết code.

![Tab Specs](images/huong-dan/tab-spec.png)

Bấm **Create Kiro Spec** để tạo ba file trong `.vibecode/specs`:

| File | Nội dung |
|---|---|
| `requirements.md` | Cần làm gì |
| `design.md` | Làm như thế nào |
| `tasks.md` | Danh sách việc |

Bạn cũng có thể mô tả tính năng ở ô nhập trong tab này để AI viết đặc tả.

## 12. Tab Deploy: debug, xem trước, đưa lên mạng

![Tab Deploy](images/huong-dan/tab-deploy.png)

| Nút | Tác dụng |
|---|---|
| **Auto-Configure F5** | Nhận diện loại dự án, ghi `.vscode/launch.json` và `tasks.json` |
| **Start F5** | Chạy debug |
| **AI Git Commit** | Viết nội dung commit |
| **Live Preview** | Mở bằng Live Server nếu đã cài, nếu không thì chạy `cf dev` |
| **cf dev** | Chạy thử dự án Cloudflare trên máy |
| **cf deploy** | Đưa dự án lên Cloudflare |
| **Scaffold CF-ViCode** | Tạo bộ khung dự án Cloudflare |
| **Local SAST (0 Token)** | Quét bảo mật trên máy, không gọi AI |
| **Run Strix CLI** | Quét sâu bằng Strix, cần Docker và có thể tốn token |
| **Install Missing** | Cài các extension gợi ý còn thiếu |

**cf deploy** chạy ngay khi bấm, không hỏi lại, và đưa dự án lên tài khoản Cloudflare của bạn. Người khác có thể xem được, nên hãy kiểm tra kỹ trước. Lệnh `cf` cần được cài và đăng nhập trước.

## 13. Git và menu chuột phải

### Viết nội dung commit bằng AI

1. Mở **Source Control** ở cột bên trái.
2. Bấm biểu tượng lấp lánh trên thanh **Changes**.
3. Đọc và sửa nội dung, rồi tự bấm **Commit**.

Tính năng này dùng nhà cung cấp trong phần **Zero-Backend BYOK AI** và chỉ gửi tên các file đã đổi, không gửi nội dung. Nếu chưa có API key, app điền một câu tóm tắt đơn giản.

![AI đã điền nội dung commit](images/huong-dan/git-commit.png)

### Menu chuột phải trong file

![Menu chuột phải có các lệnh Vibecode](images/huong-dan/menu-chuot-phai.png)

- **Vibecode: Explain Selected Code:** giải thích đoạn đang chọn. Lệnh này chỉ hiện khi bạn đã bôi đen code.
- **Vibecode: Fix Diagnostics with AI:** sửa các lỗi mà trình soạn thảo báo.
- **Vibecode: Generate Unit Tests:** viết test cho code.

## 14. Tài khoản T4VN và góp ý

### Đăng nhập

Đăng nhập là tùy chọn, hiện chủ yếu dùng để gửi góp ý. Tài khoản T4VN không liên quan tới gói Claude, ChatGPT hay Google.

1. Bấm biểu tượng tài khoản ở góc dưới bên trái.
2. Chọn **Sign in with T4VN to use Vibecode**, hoặc bấm **Sign In (T4VN)** trong **Settings**.
3. Đăng nhập trên trình duyệt tại `account.t4vn.com`, rồi quay lại app.

![Menu tài khoản trước khi đăng nhập](images/huong-dan/dang-nhap-menu.png)

Đăng nhập xong, biểu tượng có dấu tick và menu hiện tài khoản của bạn.

![Menu tài khoản sau khi đăng nhập](images/huong-dan/dang-nhap-xong.png)

Phiên đăng nhập chỉ nằm trong bộ nhớ, nên bạn cần đăng nhập lại sau khi mở lại app.

### Gửi góp ý

1. Bấm **Settings > Give Feedback**.
2. Chọn loại góp ý, phần liên quan và mức hài lòng, rồi viết nội dung nếu muốn.
3. Bấm **Submit Feedback**.

![Biểu mẫu góp ý](images/huong-dan/gop-y.png)

Gửi ngay trong app cần đăng nhập để chống spam. Nếu không muốn đăng nhập, hoặc máy chủ chưa nhận góp ý từ app, bấm **Open Contact Page** khi được hỏi để gửi qua trang liên hệ. Code, đoạn chat và file của bạn không được gửi kèm.

## 15. Dữ liệu của bạn đi đâu

| Dữ liệu | Được gửi tới đâu |
|---|---|
| Yêu cầu, code liên quan, bộ nhớ dự án | Thẳng tới nhà cung cấp AI bạn chọn, không qua máy chủ T4VN |
| API key | Lưu trong máy, chỉ gửi tới nhà cung cấp của key đó |
| Đăng nhập Claude / ChatGPT / Google | Do CLI chính thức tự giữ |
| Góp ý | T4VN, khi bạn bấm gửi |

Nếu dùng Ollama trên máy, yêu cầu và code không rời khỏi máy bạn. Với dự án mật, hãy kiểm tra điều khoản của nhà cung cấp AI trước và để **Nobody, ask me** ở phần agent dự phòng.

## 16. Phím tắt

Trên macOS, `Ctrl+Alt+I` và `Ctrl+Alt+D` đổi thành `Cmd+Alt+I` và `Cmd+Alt+D`.

| Phím | Tác dụng |
|---|---|
| `Ctrl+Alt+I` | Mở thanh Vibecode |
| `Ctrl+Alt+D` | Tự cấu hình debug |
| `F5` | Chạy debug |
| `Ctrl+Shift+P` hoặc `F1` | Mở danh sách lệnh, gõ `Vibecode` để xem lệnh của app |
| `Ctrl+Alt+B` | Hiện / ẩn thanh bên phải |
| `Enter` / `Shift+Enter` | Gửi / xuống dòng trong khung chat |
| `Ctrl+Z` | Hoàn tác thay đổi từ Chat |

## 17. Gặp lỗi thì làm gì

| Hiện tượng | Cách xử lý |
|---|---|
| `There is no API key for ...` | Bấm **Set API Key** và chọn đúng nhà cung cấp đang dùng |
| `... is not installed` | Cài CLI trong **Settings**, rồi bấm **Check** |
| Đã cài CLI mà app không thấy | Khởi động lại app. Nếu vẫn không thấy, tìm `vibecode.agents` trong cài đặt chung và điền đường dẫn đầy đủ |
| Ollama không trả lời | Kiểm tra Ollama đang chạy, đúng địa chỉ và tên model, rồi bấm **Test Connection** |
| `Vibecode is still working` | Chờ xong hoặc bấm **Stop** |
| Agent hết hạn mức | Chờ hạn mức làm mới, đổi AI, hoặc đặt agent dự phòng |
| `Not applied, because you changed them...` | Mở **Raw Diff** và ghép bằng tay |
| `Save or close these files first` | Lưu hoặc đóng file được nêu, rồi hoàn tác lại |
| `This is a large project` | Mở thư mục con nhỏ hơn, hoặc bấm **Copy Anyway** nếu đủ ổ đĩa |
| Lịch không chạy | Kiểm tra app có mở đúng dự án và máy có ngủ không |
| Trình duyệt không quay lại app khi đăng nhập | Thử đăng nhập lại; kiểm tra phần mềm khác có chiếm cổng `49155` không |

Vẫn chưa được thì báo tại [GitHub Issues](https://github.com/T4VN/VibeCode-Studio/issues). Nhớ xóa key, mật khẩu và thông tin riêng khỏi ảnh hoặc log trước khi đăng, vì trang này công khai.
