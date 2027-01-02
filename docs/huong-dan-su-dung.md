# Hướng dẫn sử dụng Vibecode Studio

Tài liệu này dành cho người dùng bản Desktop. Phần Vibecode trong app theo ngôn ngữ của máy: máy dùng tiếng Việt thì app hiện tiếng Việt, còn lại là tiếng Anh. Muốn đổi, vào **Cài đặt** (**Settings**) và chọn **Ngôn ngữ giao diện** (**Interface language**). Menu chung của trình soạn thảo (File, Edit...) vẫn là tiếng Anh, nên bài giữ nguyên tên để bạn dễ tìm.

> Ảnh trong bài chụp từ app thật trên Windows, với dự án mẫu `quan-moc` và `quan-ca-phe`. Email, câu trả lời của AI và địa chỉ trang trong ảnh của Studio là ví dụ, nên bạn sẽ thấy khác.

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
10. [Quy tắc website: luật, chính sách và SEO](#10-quy-tắc-website-luật-chính-sách-và-seo)
11. [Tab Đặc tả: viết đặc tả trước](#11-tab-đặc-tả-viết-đặc-tả-trước)
12. [Tab Đăng web: debug, xem trước, đưa lên mạng](#12-tab-đăng-web-debug-xem-trước-đưa-lên-mạng)
13. [Lịch chạy tự động trên mạng](#13-lịch-chạy-tự-động-trên-mạng)
14. [Quy trình n8n và FDE Workbench](#14-quy-trình-n8n-và-fde-workbench)
15. [Git và menu chuột phải](#15-git-và-menu-chuột-phải)
16. [Tài khoản T4VN và góp ý](#16-tài-khoản-t4vn-và-góp-ý)
17. [Dữ liệu của bạn đi đâu](#17-dữ-liệu-của-bạn-đi-đâu)
18. [Tất cả lệnh và phím tắt](#18-tất-cả-lệnh-và-phím-tắt)
19. [Gặp lỗi thì làm gì](#19-gặp-lỗi-thì-làm-gì)

## 1. Bắt đầu nhanh

Từ bản 2.0.0, app mở bằng **Studio**: một cửa sổ đi từ ý tưởng tới trang trên mạng, không cần biết code. Ai quen trình soạn thảo thì vẫn dùng được như cũ.

### Studio: từ ý tưởng tới trang trên mạng

![Màn hình đầu của Studio: ô Bạn muốn làm gì và bốn gợi ý](images/huong-dan/studio-bat-dau.png)

1. **Nói điều bạn muốn.** Gõ vào ô **Bạn muốn làm gì?** hoặc chọn một gợi ý, rồi bấm **Bắt đầu**. Có dự án rồi thì bấm **Mở dự án có sẵn**.
2. **Chọn AI.** Chỉ làm một lần. Bấm **Dùng** ở AI đã đăng nhập, **Cài** hoặc **Đăng nhập** nếu chưa có, hoặc **Nhập API key** để dùng Gemini; app thử key trước khi lưu. Chưa có AI nào thì bấm **Dùng mẫu, chưa cần AI**.
3. **Đặt tên dự án.** App tự tạo thư mục, bấm **Đổi chỗ** nếu muốn để nơi khác. Ô **Tự áp dụng thay đổi của AI** cho AI sửa tệp mà không chờ bạn bấm; bạn vẫn hoàn tác được.
4. **Làm.** Trang hiện bên phải, khung chat bên trái. Nhắn điều muốn sửa, xem **Xem khác biệt** rồi bấm **Áp dụng**.
5. **Kiểm thử.** App tự bấm thử trang như một người dùng.
6. **Lên mạng.** Chọn nơi đặt trang rồi bấm **Đưa lên mạng**.

Ba bước **Làm**, **Kiểm thử** và **Lên mạng** nằm ở giữa phía trên. Bạn đi lại tùy ý, không phải theo thứ tự.

### Làm: nhắn, hoặc chỉ vào chỗ cần sửa

![Bước Làm: chat bên trái, trang đang chạy bên phải](images/huong-dan/studio-lam.png)

Bấm **Chỉ vào chỗ cần sửa**, rồi bấm một chỗ trên trang. Chỗ đó được gắn vào tin nhắn, kèm vài gợi ý có sẵn, để bạn chỉ cần viết "chữ to hơn" mà AI vẫn hiểu là chữ nào. Dùng bàn phím thì nhấn `Tab` để đổi chỗ, `Enter` để chọn, `Esc` để thôi. Nội dung của chỗ đó chỉ gửi cho AI khi bạn gửi tin nhắn.

Các nút bên cạnh xem trang ở cỡ máy tính, cỡ điện thoại, tải lại, hoặc mở trong trình duyệt. **Xem code** cho đọc các tệp của dự án.

### Kiểm thử: trang có chạy đúng không

![Bước Kiểm thử: các kịch bản đã đạt](images/huong-dan/studio-kiem-thu.png)

Mỗi kịch bản là một điều trang phải làm đúng, ví dụ: bấm Đặt hàng thì thấy lời cảm ơn. Bấm **Bắt đầu thử**, app mở trang bằng trình duyệt ẩn, tìm lỗi chung rồi làm từng kịch bản. Việc thử này không dùng AI. App dùng Chrome hoặc Edge có sẵn trên máy.

- **Đề xuất điều cần kiểm thử:** gửi code của trang cho AI để viết kịch bản, tốn một lượt AI. Bạn xem lại rồi mới lưu.
- **Tự viết:** chọn từng bước trong danh sách, không cần viết code.
- **Chưa đạt:** bấm vào kịch bản để xem hỏng ở bước nào, kèm ảnh. **Nhờ AI sửa** gửi báo cáo đó cho AI; AI không được sửa kịch bản.
- **Chưa thử được** không tính là đạt. Bấm vào để xem lý do.
- **Xuất cho Playwright:** tạo tệp test để đội kỹ thuật chạy bằng Playwright.

Kịch bản nằm trong `.vibecode/ui-flows/`, lưu cùng dự án bằng Git được.

### Lên mạng: địa chỉ cho người khác xem

![Bước Lên mạng: trang đã lên mạng, có địa chỉ và nút Xem trang](images/huong-dan/studio-len-mang.png)

Chọn **Nơi đặt trang**. App xem máy và dự án còn thiếu gì, rồi chỉ hiện một nút cho việc tiếp theo: cài công cụ, **Tạo cấu hình**, **Đăng nhập**, cuối cùng là **Đưa lên mạng**. Với Cloudflare, bạn đặt **Tên trang** trước khi tạo cấu hình; tên này nằm trong địa chỉ.

- Lệnh chạy trong terminal bên dưới. Nếu nó hỏi, hãy trả lời ở đó. Bấm **Dừng** để ngừng.
- **Trang đã lên mạng** chỉ hiện khi lệnh chạy xong, không lỗi, và app thấy địa chỉ của đúng nơi bạn chọn. Bấm **Xem trang** hoặc **Chép địa chỉ**.
- **Chưa xác nhận được trang đã lên mạng** nghĩa là app không chắc. Hãy đọc kết quả trong terminal.
- **GitHub Pages** nhận trang qua Git: app dẫn bạn đưa dự án lên GitHub và lưu phần còn thiếu. GitHub còn phải dựng trang, nên hãy xem kết quả ở **Mở trang Actions**.

Chưa kiểm thử vẫn đưa lên được. Trước khi đưa lên, app luôn quét khóa bí mật và hỏi lại nếu thấy ([mục 12](#12-tab-đăng-web-debug-xem-trước-đưa-lên-mạng)).

### Công cụ nâng cao và giao diện cũ

Nút ba gạch ở góc phải mở **Công cụ nâng cao**: đội AI, n8n, lịch chạy, FDE Workbench, **Mở trình soạn thảo** và **Mở Cài đặt**. Đang ở trình soạn thảo, bấm **Về Studio** ở góc trái dưới cùng để quay lại.

Nâng cấp từ bản 1.x, app hỏi một lần: **Dùng giao diện mới** hay **Giữ giao diện cũ**. Chat, cài đặt và API key giữ nguyên dù chọn bên nào. Muốn đổi, vào **Cài đặt** và chọn **Mở app bằng**.

### Dùng trình soạn thảo đầy đủ

Các mục từ đây trở đi nói về trình soạn thảo đầy đủ. Từ Studio, mở nó bằng **Công cụ nâng cao > Mở trình soạn thảo**.

1. Mở app, chọn **File > Open Folder** và mở thư mục dự án.
2. Bấm biểu tượng cây xương rồng ở cột bên trái, hoặc nhấn `Ctrl+Alt+I`.
3. Bấm biểu tượng bánh răng ở đầu thanh Vibecode để mở **Cài đặt** và chọn AI: nhập API key, dùng gói Claude / ChatGPT / Google sẵn có, hoặc dùng Ollama trên máy ([mục 4](#4-chọn-ai-để-dùng)).
4. Về tab **Trợ lý**, gõ yêu cầu rồi nhấn `Enter`.
5. Xem thay đổi bằng **Xem khác biệt**, ưng thì bấm **Áp dụng**.

Không cần đăng nhập tài khoản T4VN để dùng AI.

### Bắt đầu từ mẫu

![Màn hình chào mừng với ba chế độ Teach, Vibe và FDE cùng nút chọn ngôn ngữ](images/huong-dan/chao-mung-3-che-do.png)

Khi chưa mở dự án, hoặc thư mục còn trống, tab **Trợ lý** hiện **Tạo ứng dụng mới**: ở chế độ **Teach** và **Vibe** bạn thấy 3 mẫu web phổ thông, bên dưới có nhóm **Không gian nhóm tự chủ** (chạy ngay trên tài khoản Cloudflare Workers + D1 của bạn, kèm sẵn quy trình `.n8n.json` và bộ Eval mẫu), còn khi chuyển sang chế độ **FDE** (hoặc mở trong **FDE Workbench**) bạn thấy thêm 3 mẫu thực chiến FDE:

| Mẫu | Có gì |
|---|---|
| **Trang giới thiệu** | HTML, CSS và JS thuần, có giao diện sáng và tối |
| **Web app React** | React, TypeScript và Vite. Cần Node.js và cài thư viện một lần |
| **Cửa hàng online** | Sản phẩm mẫu, giỏ hàng tính tiền và khung các trang chính sách |
| **Lịch nội dung & phân công nhóm** *(Không gian nhóm)* | Bảng kế hoạch bài viết 4 cột lưu trên Cloudflare D1 (tự lùi về dữ liệu mẫu khi chạy thử trên máy) + đồng bộ webhook n8n |
| **Bảng chốt thiết kế & phương án** *(Không gian nhóm)* | So sánh phương án, bình chọn và khóa quyết định của nhóm bằng `TEAM_PASSCODE` trên Cloudflare D1 |
| **Trang sự kiện & gom câu hỏi Q&A** *(Không gian nhóm)* | Biểu mẫu đăng ký tham dự, bình chọn câu hỏi trực tiếp trên Cloudflare D1 và đồng bộ n8n |
| **RAG Chatbot tài liệu nội bộ** *(FDE)* | Giao diện hỏi đáp tài liệu mẫu kèm bộ kiểm thử Golden Dataset `.eval.json` |
| **Tự động hóa Hybrid (0-token)** *(FDE)* | Form tiếp nhận nối Cloudflare Worker `/api/intake` (`cf dev`) và quy trình n8n mẫu |
| **Cổng vận hành nội bộ — Ops Portal** *(FDE)* | Bảng theo dõi tác vụ nội bộ, dữ liệu mẫu và bài kiểm thử Eval cục bộ |

![Các mẫu dự án trong thư mục trống, gồm cả Không gian nhóm tự chủ](images/huong-dan/mau-du-an.png)

Bấm một mẫu rồi chọn nơi lưu. App tạo xong thì bấm **Xem thử**. Chỗ tô vàng như `[Điền email của bạn]` là phần bạn cần tự điền. Cửa hàng là trang mẫu: đơn hàng chưa được gửi đi đâu, hãy nhờ AI nối với nơi nhận đơn của bạn. Với mẫu này, bấm **Bật quy tắc cửa hàng** nếu muốn AI làm theo các quy tắc cho web bán hàng ([mục 10](#10-quy-tắc-website-luật-chính-sách-và-seo)).

### Ví dụ: từ một lỗi nhỏ tới trang có giỏ hàng

Đây là việc được làm trong [clip demo](https://vibecode.t4vn.com/#demo), với trang web của một quán cà phê. Bạn có thể làm tương tự với dự án của mình.

1. **Sửa lỗi bằng Chat.** Mở file tính tiền và viết: "Tổng tiền bị sai khi khách mua nhiều phần. Tìm lỗi và sửa giúp mình." AI chỉ ra chỗ sai. Bấm **Xem khác biệt**, rồi **Áp dụng**.
2. **Giao việc lớn cho Team.** Đổi **Chat** thành **Team** và viết: "Thêm giỏ hàng: mỗi món có nút Thêm, bên dưới hiện món đã chọn, số lượng và tổng tiền. Đẹp và dễ dùng trên điện thoại."
3. **Đọc kế hoạch.** Phần **Xong khi** cho biết kết quả sẽ được kiểm tra thế nào. Đúng ý thì bấm **Duyệt kế hoạch**.
4. **Chọn cách kiểm tra.** Giữ `npm run test` và **UI Check** rồi bấm **OK**. Trong demo, đội làm xong sau hơn 2 phút.
5. **Áp dụng.** Đọc phần **Kiểm tra** và **Rà soát**, rồi bấm **Áp dụng tất cả**. Không ưng thì bấm **Hoàn tác**.
6. **Lưu lại bằng Git.** Mở **Source Control**, bấm biểu tượng lấp lánh để AI viết lời commit, đọc lại rồi bấm **Commit**.

![Trang quán cà phê sau khi đội AI thêm giỏ hàng](images/huong-dan/demo-gio-hang.png)

## 2. Cài đặt

Tải bộ cài ở [bản phát hành mới nhất](https://github.com/T4VN/VibeCode-Studio/releases/latest) trên GitHub.

### Chọn file cho máy của bạn

| Máy của bạn | File cần tải | Tự cập nhật |
|---|---|---|
| Windows x64 | `Vibecode-Studio-Setup-x64-<version>.exe` | Có, cài khi bạn thoát app |
| macOS Apple Silicon | `Vibecode-Studio-macOS-arm64-<version>.dmg` | Có |
| Ubuntu, Debian (x64) | `Vibecode-Studio-linux-x64-<version>.deb` | App báo có bản mới, bạn bấm **Update** để tải rồi tự cài |

Bản macOS chỉ chạy trên máy có chip Apple (M1 trở lên), không chạy trên Mac chip Intel.

Bản Windows chưa ký số, nên SmartScreen có thể cảnh báo. Chỉ mở file tải từ đúng trang Releases ở trên.

Trên Ubuntu và Debian, mở terminal ở thư mục chứa file vừa tải rồi chạy:

```bash
sudo apt install ./Vibecode-Studio-linux-x64-*.deb
```

Khi có bản mới, nút **Update** hiện trên thanh tiêu đề. App kiểm tra khoảng 30 giây sau khi mở, rồi mỗi giờ một lần. Bấm vào để tải file `.deb` mới, thoát app rồi chạy lại lệnh trên. Cài đặt và API key được giữ nguyên.

Muốn gỡ thì chạy `sudo apt remove vibecode-studio`.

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

- **Cột biểu tượng ngoài cùng bên trái:** file, tìm kiếm, Git, debug, extension, Vibecode (cây xương rồng), quy trình n8n và lịch chạy tự động (đồng hồ). Phía dưới là tài khoản và cài đặt chung.
- **Thanh Vibecode:** có ba tab **Trợ lý**, **Đặc tả**, **Đăng web**.
- **Bốn biểu tượng trên đầu thanh Vibecode:** mũ cử nhân đổi chế độ Vibe / Teach / FDE, chìa khóa mở phần nhập API key, dấu hỏi mở lại màn hình chào mừng, bánh răng mở **Cài đặt**. Trong **Cài đặt**, phần hay dùng nằm trên cùng, còn lại chia thành các nhóm gập, bấm vào tên nhóm để mở.
- **Hàng tab ngay trên khung chat:** mỗi tab là một cuộc trò chuyện. Bên phải là danh sách mọi cuộc và dấu **+** để mở cuộc mới.
- **Thanh trạng thái dưới cùng:** cho biết đang ở chế độ Vibe, Teach hay FDE và đã đăng nhập T4VN chưa. Bấm vào để đổi.
- **Thanh bên phải:** ẩn sẵn. Nhấn `Ctrl+Alt+B` nếu cần mở.

### Ô nhập yêu cầu

Các nhãn phía trên ô nhập cho biết ngữ cảnh hiện tại: file đang mở và số lỗi trong dự án nếu có. Nhánh Git nằm ngay bên dưới khung chat, nút **Vibe / Teach / FDE** nằm bên phải cùng dòng. Cách làm việc (**Chat / Team / Autopilot**) và quyền sửa tệp của AI nằm cạnh nút gửi. Bấm các nút để mở danh sách chọn:

| Nút | Tác dụng |
|---|---|
| **Chat / Team / Autopilot** | Chọn cách làm việc: một AI trả lời, nhiều AI cùng làm, hoặc cả đội tự làm một mục tiêu dài |
| **+** | Thêm vào tin nhắn: ảnh hoặc tệp, tệp trong dự án (`@`), tất cả lệnh (`/`) và **Check bảo mật** |
| **Ask / Accept / Plan** | AI được làm gì với tệp khi bạn Chat ([mục 5](#chọn-quyền-sửa-tệp)) |
| **Tên AI hoặc model** | Đổi AI, model và mức suy nghĩ. Mức cao chậm hơn và tốn nhiều hạn mức hơn |
| **Vibe / Teach / FDE** | Vibe trả lời gọn; Teach đưa đủ file để bạn áp dụng rồi giải thích từng bước bằng lời dễ hiểu; FDE ưu tiên kiểm thử Eval, bảo mật và bàn giao vận hành (kèm lối mở nhanh **FDE Workbench**). Team cũng làm việc theo chế độ đó |

Bạn đổi Vibe / Teach / FDE ở nút này, trên đầu khung Vibecode, ở thanh trạng thái hoặc trên màn hình chào mừng. Tất cả luôn hiện cùng một chế độ.

![Chế độ Teach được bật ở dưới khung chat và thanh trạng thái](images/huong-dan/che-do-day.png)

Menu model hiện các model của AI đang dùng trước, phần còn lại nằm trong **Model khác**. Rê chuột hoặc bấm vào một model rồi chọn mức suy nghĩ ở khung bên cạnh, ví dụ **Vừa** hoặc **Cao**. Mục **AI khác** ở cuối là các AI khác đã kết nối.

![Menu model với các mức suy nghĩ mở bên cạnh](images/huong-dan/chon-model.png)

![Menu mở ra khi bấm dấu cộng](images/huong-dan/chat-them.png)

Bật **Check bảo mật** trong nút **+** khi bạn muốn AI kiểm tra thêm bảo mật trong câu trả lời. Lúc bật, một nhãn hiện phía trên ô nhập; bấm ✕ trên nhãn để tắt. Khi tắt thì không tốn thêm token.

## 4. Chọn AI để dùng

| Cách | Hợp với | Chi phí |
|---|---|---|
| **API key** | Người có key Gemini, OpenAI hoặc Claude | Tính tiền vào key của bạn |
| **CLI chính thức** | Người đã có gói Claude, ChatGPT hoặc Google | Tính vào hạn mức gói của bạn |
| **Ollama / Custom** | Người muốn chạy AI trên máy mình | Ollama chạy trên máy thì không mất phí gọi AI |

Vibecode Studio không thu phí.

Muốn biết máy đã đủ công cụ để làm web chưa, mở **Kiểm tra máy** trong **Cài đặt**. App xem có Node.js, Git, `cf` của Cloudflare và trình duyệt hay không, rồi đưa trang tải chính thức hoặc lệnh cài cho phần còn thiếu. App chỉ xem, không tự cài gì.

### Cách A: dùng API key

![Phần Dùng API key của bạn trong phần Cài đặt](images/huong-dan/cai-dat-api-key.png)

1. Vào **Cài đặt**, bấm **Dùng API key của bạn** để mở phần này.
2. Chọn **Nhà cung cấp AI** và **Tên model**, rồi bấm **Lưu**. Có API key thì app hiện các model mà key đó dùng được. Model chưa có trong danh sách thì chọn **Nhập tên khác…** để tự gõ.
3. Bấm **Nhập API key**, chọn nhà cung cấp và dán key vào ô hiện ra.
4. Bấm **Thử kết nối** để kiểm tra.

Muốn đổi nhanh, bấm tên AI hoặc model ngay trong khung chat. Menu gồm model của mọi tài khoản và API key đang dùng được. AI chưa kết nối sẽ không hiện.

![Chọn nhà cung cấp để lưu key](images/huong-dan/nhap-api-key.png)

Key được lưu trong kho bí mật của hệ điều hành. **Xóa mọi key** xóa tất cả key đã lưu. Đừng dán key vào khung chat.

### Cách B: dùng gói Claude, ChatGPT, Google hoặc GitHub Copilot

![Danh sách CLI và lựa chọn cho từng vai](images/huong-dan/cai-dat-tai-khoan-cli.png)

1. Vào **Cài đặt**, mở **Dùng gói bạn đang có**, rồi bấm **Cài** cạnh Claude Code, Codex, Antigravity, Grok Build, OpenCode, Kiro CLI hoặc GitHub Copilot CLI. Khi đã có một AI kết nối, các AI chưa cài nằm trong **Thêm AI khác**.
2. App hiện đúng lệnh sẽ chạy. Đồng ý thì bấm **Cài** và chờ terminal chạy xong.
3. Đóng terminal đó, hoặc bấm **Kiểm tra** để app kiểm tra lại. Với AI đã đăng nhập, nút này cùng **Đổi tài khoản** và **Cập nhật** nằm trong **Khác**.
4. Bấm **Đăng nhập**. CLI tự mở trình duyệt để bạn đăng nhập.
5. Ở **AI trả lời** trên cùng, chọn AI và model vừa kết nối, rồi bấm **Lưu lựa chọn AI** ở thanh hiện ra phía dưới.

![Hộp xác nhận trước khi cài CLI](images/huong-dan/cai-cli.png)

Mỗi CLI tự giữ phiên đăng nhập. Vibecode không đọc và không lưu token của bạn. Nếu app cảnh báo CLI có thể tính tiền vào tài khoản API, nghĩa là máy đang đặt sẵn một biến môi trường chứa key; hãy bấm hủy nếu bạn chỉ muốn dùng gói.

#### Grok Build, OpenCode, Kiro CLI, GitHub Copilot CLI và AI khác qua ACP (thử nghiệm)

Grok Build, OpenCode, Kiro CLI và GitHub Copilot CLI (`copilot --acp --stdio`) kết nối qua Agent Client Protocol (ACP). Các AI này đang ở mức thử nghiệm: chúng luôn làm việc trong bản sao tạm và không được cấp terminal.

Đang dùng **Cursor CLI**? Cursor CLI đã được gộp vào Grok Build, nên hãy chọn **Grok Build** trong danh sách.

- **GitHub Copilot CLI & Kiro CLI:** nếu máy đã cài nhưng app chưa tự thấy, điền đường dẫn đầy đủ vào `vibecode.agents.copilotPath` (`copilot.exe` trên Windows) hoặc `vibecode.agents.kiroPath`.
- **OpenCode trên Windows:** bấm **Cài** sẽ mở trang tải. Nếu app không tự thấy, điền đường dẫn tới `opencode.exe` vào `vibecode.agents.opencodePath`. Dự án có tệp cấu hình OpenCode riêng thì app không dùng OpenCode, vì cấu hình đó có thể cho phép chạy lệnh.
- **AI khác:** bấm **Kết nối AI khác qua ACP**, điền đường dẫn đầy đủ của chương trình vào `vibecode.agents.acpPath` và tham số vào `vibecode.agents.acpArgs`, ví dụ `["acp"]`. Chỉ dùng chương trình bạn tin tưởng, vì nó chạy trên máy với quyền của bạn.

### Cách C: dùng Ollama

1. Cài Ollama, tải một model và để Ollama chạy.
2. Chọn **Nhà cung cấp AI** là **Ollama hoặc máy chủ riêng**.
3. Ở **Tên model**, chọn model trong danh sách, hoặc chọn **Nhập tên khác…** rồi gõ đúng tên, ví dụ `qwen2.5-coder`.
4. Giữ địa chỉ mặc định `http://localhost:11434/v1/chat/completions`.
5. Bấm **Lưu**, rồi **Thử kết nối**.

Cách này cũng dùng được với dịch vụ khác có API tương thích OpenAI. Khi đó nội dung được gửi tới địa chỉ bạn điền.

### Chọn agent dự phòng

Trong phần **AI dự phòng khi hết lượt**, bạn có thể chọn hai agent thay thế khi agent đang chạy hết hạn mức. Agent dự phòng tự vào việc mà không hỏi lại, và cũng đọc được dự án. Chọn **Không ai, hỏi tôi** nếu bạn muốn được hỏi trước.

Khi AI chính có lượt trở lại, app tự quay về dùng AI chính. App đọc giờ làm mới trong thông báo hết lượt; nếu không có giờ thì thử lại sau 15 phút. Tự tay chọn lại AI chính cũng làm app thử ngay.

## 5. Chat: hỏi và sửa code

Dùng Chat để hỏi, giải thích hoặc sửa việc nhỏ.

1. Mở file liên quan.
2. Đặt nút chế độ ở **Chat**, gõ yêu cầu rồi nhấn `Enter`. Nhấn `Shift+Enter` để xuống dòng.
3. Nếu AI đề xuất sửa file, khung **Thay đổi đề xuất** hiện ra.

![Câu trả lời kèm khung Thay đổi đề xuất](images/huong-dan/chat-tra-loi.png)

4. Bấm **Xem khác biệt** để so sánh: đỏ là phần bị bỏ, xanh là phần thêm vào.

![Bản so sánh thay đổi mở trong vùng soạn thảo](images/huong-dan/xem-diff.png)

5. Bấm **Áp dụng** cho từng file, hoặc **Áp dụng tất cả** nếu có nhiều file. App lưu file ngay và ghi **Đã áp dụng** trên khung. Với tệp văn bản không chứa khóa bí mật từ `512 KB` trở xuống (trong hạn mức bản gốc của lượt hỏi), nếu một tab Chat khác vừa sửa một vùng khác trên cùng tệp đó thì app tự gộp an toàn cả hai thay đổi (3-way merge) và báo rõ số tệp đã tự gộp; nếu hai bên sửa đụng cùng một chỗ, hoặc tệp lớn hơn hạn mức chỉ lưu mã kiểm tra, app giữ nguyên tệp thật để bạn mở **Xem khác biệt** tự gộp. Muốn quay lại thì bấm **Hoàn tác** trên khung. Nút này vẫn dùng được sau khi đóng rồi mở lại app, trừ tệp chứa khóa bí mật và tệp lớn hơn 5 MB: app không lưu bản cũ của chúng, và sẽ nêu tên trước khi khôi phục phần còn lại. App giữ bản cũ của 40 lần áp dụng gần nhất, tối đa 50 MB mỗi dự án. Lần áp dụng có hàng trăm tệp chỉ hoàn tác được tới khi bạn đóng app.

Khi AI đang làm, nút gửi đổi thành nút **Dừng** (hình vuông). Bấm vào đó để dừng giữa chừng.

**Câu hỏi làm rõ.** Trong dự án trống, nếu yêu cầu đầu tiên còn ngắn, ví dụ "làm web bán bánh", AI có thể hỏi nhanh tối đa 3 câu để bạn bấm chọn. Bấm **Tiếp tục** để gửi, hoặc **Bỏ qua** để AI làm luôn. Bước này gọi AI thêm một lượt ngắn. Muốn tắt, tìm `vibecode.clarifyShortPrompts` trong cài đặt chung.

**Cài thư viện.** Khi `package.json` có thư viện chưa cài, một thẻ hiện trên ô nhập yêu cầu. Bấm **Cài thư viện**, app cho xem đúng lệnh sẽ chạy rồi mới chạy khi bạn đồng ý. Bấm **Để sau** để ẩn.

### Nhiều cuộc trò chuyện

![Danh sách các cuộc trò chuyện](images/huong-dan/chat-lich-su.png)

- Dấu **+** mở cuộc mới trong một tab. Bấm ✕ để đóng tab; cuộc đó vẫn còn trong danh sách sau biểu tượng đồng hồ. Bấm thùng rác trong danh sách để xóa hẳn.
- Tối đa 4 cuộc chạy cùng lúc. Mỗi tab ghi rõ trạng thái:

| Trạng thái | Nghĩa là |
|---|---|
| **Đang chạy** | AI đang làm |
| **Đang hỏi bạn** | AI chờ bạn duyệt kế hoạch hoặc trả lời một hộp thoại |
| **Xong, chưa xem** | Đã xong khi bạn đang ở cuộc khác |
| **Chưa làm xong** | Lượt cuối gặp lỗi |
| **Đã xem** | Đã xong và bạn đã mở xem |

- Trong danh sách, chữ **chưa áp dụng tệp** cho biết cuộc đó còn thay đổi đang chờ bạn. Chấm màu ở biểu tượng đồng hồ báo có cuộc khác cần để ý.
- App giữ tối đa 30 cuộc gần nhất của mỗi dự án, trong khoảng 2 MB. Cuộc cũ nhất tự rời danh sách trước, và mỗi cuộc giữ 40 tin gần nhất.
- **Quay lại bước trước:** bấm mũi tên cong trên tin nhắn của bạn. Tin đó và mọi thứ sau nó rời khỏi chat, chữ trở về ô nhập để bạn sửa. Nếu sau đó đã áp dụng tệp, app hỏi có khôi phục tệp luôn không. Cách này vẫn dùng được sau khi mở lại app, trừ tệp chứa khóa bí mật và tệp lớn hơn 5 MB.
- **Nén gọn hội thoại dài (`/compact`):** khi cuộc trò chuyện đã dài và tốn nhiều token, gõ `/compact` trong ô chat. App tóm tắt các tin nhắn cũ (đã che sạch khóa bí mật hai chiều), giữ nguyên các tin gần nhất, giữ nguyên thẻ cuộc họp **Meeting** đang chờ chốt cùng toàn bộ khả năng **Hoàn tác** của những tệp bạn đã áp dụng trước đó, và đặt lại phiên nối tiếp của CLI để lượt sau nhẹ và nhanh hơn.

### Gửi kèm ảnh và tệp

![Ảnh và tệp gửi kèm trong ô chat](images/huong-dan/chat-gui-tep.png)

- Nhấn `Ctrl+V` để dán ảnh chụp màn hình hoặc tệp đang copy, kéo thả vào thanh Vibecode, hoặc bấm **+** rồi chọn **Ảnh hoặc tệp**. Gửi được nhiều ảnh và tệp trong cùng một tin. Khi kéo thả mà editor mở tệp ra, hãy giữ thêm `Shift`.
- Mỗi tin tối đa 10 tệp. Ảnh PNG, JPEG, GIF hoặc WebP tới 3,5 MB; tệp văn bản tới 200 KB. PDF, Word và các tệp khác chưa gửi được.
- Tệp chứa khóa bí mật như `.env` không được gửi, kể cả khi bạn đang mở nó. AI cũng không tự đọc được các tệp này.
- Gõ `@` để tìm và nhắc tới tệp hoặc thư mục trong dự án.
- Ảnh chỉ có tác dụng với model xem được ảnh. Sau khi mở lại app, chat chỉ còn tên của tệp đã gửi.

### Nhắn thêm khi AI đang làm

Cứ gõ và gửi: khi ô nhập có chữ hoặc tệp, nút **Dừng** trở lại thành nút gửi. Tin nhắn xếp hàng phía trên ô chat và tự gửi khi AI trả lời xong. Bấm ✕ để bỏ. Nếu bạn bấm **Dừng** hoặc có lỗi, tin chờ được giữ lại để bạn tự bấm **Gửi**.

Khi bạn đang dùng chương trình khác, app báo qua thông báo của máy lúc AI làm xong hoặc cần bạn trả lời. Tắt bằng cài đặt `vibecode.notifications`.

### Chọn quyền sửa tệp

![Menu quyền sửa tệp của AI](images/huong-dan/chat-quyen.png)

| Chọn | AI làm gì |
|---|---|
| **Plan only** | Xem dự án và viết kế hoạch, không đề xuất tệp. Ưng thì bấm **Làm theo kế hoạch này** |
| **Ask me** (mặc định) | Đề xuất tệp để bạn xem và tự bấm áp dụng |
| **Accept edits** | Áp dụng ngay khi trả lời xong, có nút **Hoàn tác**. Tệp thường chứa khóa bí mật, tệp có thể tự chạy lệnh (như `.vscode/tasks.json`, `.github/workflows/*`), tệp đặc tả / mẫu đặc tả / hooks / Eval (`.vibecode/specs/*`, `.vibecode/spec-templates/*`, `.vibecode/hooks.json`, `.vibecode/evals/*`), tệp ghi chú / quy tắc cho AI (`.vibecode/memory.md`, `.vibecode/workflows/*`, `AGENTS.md`, `CLAUDE.md`, `.cursorrules`…) và tệp do AI Trọng tài gộp vẫn luôn chờ bạn bấm |

Lựa chọn này dành cho Chat và chế độ **Solo** của tab Đặc tả. Chế độ **Meeting**, Team và Autopilot luôn chờ bạn bấm **Áp dụng**.

### Kiểm tra sau khi áp dụng

Sau khi bạn bấm **Áp dụng** hoặc **Áp dụng tất cả**, app có thể chạy ngay các lệnh kiểm tra dự án (như `npm test`, `npm run typecheck`, `cargo check`), các bộ **AI Eval cục bộ** (`.vibecode/evals/*.eval.json`, khi bật chế độ **FDE**) hoặc mở **UI Check** trên thư mục thật của bạn.

![Kết quả kiểm tra hiện ngay dưới khung thay đổi vừa áp dụng](images/huong-dan/kiem-tra-sau-ap-dung.png)

- Lần đầu trong một dự án có lệnh kiểm tra, một thẻ nhỏ hiện dưới câu trả lời: bấm **Chọn lệnh kiểm tra** để chọn lệnh muốn dùng cho thư mục này, hoặc bấm **Tắt** nếu không cần. Bạn cũng có thể đặt bất cứ lúc nào ở **Cài đặt > Dự án này > Chọn lệnh kiểm tra** (công tắc **Kiểm tra sau khi áp dụng**, `vibecode.postApplyCheck`).
- Khi bạn tự bấm áp dụng đủ các tệp của tin nhắn, lệnh đã chọn chạy ngay mà không khóa ô nhập chat; bấm **Dừng kiểm tra** nếu muốn dừng. Với tệp do **Accept edits** tự ghi hoặc khi bạn mới áp dụng một phần, thẻ dừng ở nút **Chạy kiểm tra** để chờ bạn bấm.
- Nếu có chạy bộ **AI Eval**, thẻ hiện rõ số bộ, số ca đạt/tổng, độ trễ P95, số ca hồi quy và chi phí ước tính; khi có ca Eval chưa đạt, thẻ báo lỗi kèm nút **Mở FDE Workbench** và **Chạy kiểm tra**. Nếu lệnh dòng lệnh báo lỗi, thẻ hiện dòng lỗi chính kèm nút **Nhờ AI sửa**. Nếu `package.json` hoặc cách mở trang web thay đổi so với lần bạn duyệt trước đó, app hỏi lại (**Chạy và lưu duyệt** hoặc **Bỏ qua lần này**). Khi **Xem thử** đang chạy sẵn cùng thư mục, **UI Check** mở ngay địa chỉ đó mà không bật thêm máy chủ thứ hai.

### Quy trình riêng (`/tên-riêng`), Vibecode Powers và Event Hooks

Nếu có những yêu cầu dài bạn hay gõ lặp lại (như kiểm tra trước khi tạo PR, rà soát bản dịch, viết test theo chuẩn riêng), hãy biến chúng thành lệnh `/tên-riêng`:

1. Gõ `/` rồi chọn **Lưu quy trình riêng (/lệnh)** (hoặc mở danh sách lệnh `Ctrl+Shift+P` > **Vibecode: Lưu quy trình riêng (/lệnh)**).
2. Chọn nơi lưu: **Dự án này (.vibecode/workflows)** để đi cùng mã nguồn, hoặc **Máy này (dùng cho mọi dự án)**.
3. Đặt tên lệnh không dấu (ví dụ `kiem-tra-pr`) và tiêu đề ngắn, rồi viết yêu cầu chi tiết trong tệp `.md` vừa mở và lưu lại. Nếu viết `$ARGUMENTS` trong tệp, phần chữ bạn gõ thêm sau `/kiem-tra-pr ...` sẽ được chèn vào đúng chỗ đó.
4. Từ lần sau, gõ `/kiem-tra-pr` trong ô chat (có thể gõ kèm `@tệp` phía sau) rồi nhấn `Enter`. Muốn sửa hoặc xóa, chọn **Quản lý quy trình riêng** (**Mở tệp để sửa** hoặc **Xóa quy trình**). App không gửi tệp quy trình nếu phát hiện có khóa bí mật bên trong.

![Nhãn Power trên ô chat và thẻ gợi ý của Hook sau khi lưu tệp](images/huong-dan/powers-hooks.png)

- **Vibecode Powers (tự gợi ý theo tệp hoặc từ khóa):** nếu bạn thêm phần đầu YAML ngắn ở đầu tệp `.vibecode/workflows/<tên>.md` (gồm `title`, `triggers: [".sql", "d1"]`, `mcp: ["id-mcp-da-bat"]`, `autoActivate: true` hoặc `false`), khi bạn mở tệp khớp hoặc hỏi đúng chủ đề đó, một nhãn Power nhỏ sẽ hiện ngay phía trên ô chat (bấm ✕ để tắt cho lượt này, hoặc bấm `+` để bật Power gợi ý). Các máy chủ MCP đặt chế độ **Theo Power** trong **FDE Workbench** chỉ được nạp đúng vào những lượt có Power gọi tên chúng, giúp tiết kiệm token ở các lượt chat thường.
- **Event Hooks cục bộ an toàn (`.vibecode/hooks.json`, tắt sẵn):** khi bạn chủ động bật `vibecode.hooks.enabled` trong cài đặt chung (hoặc chạy lệnh `/` > **Tự kiểm tra khi lưu hoặc commit (Hooks)**) trong thư mục đã tin cậy, dự án có thể khai báo kiểm tra tự động khi lưu tệp (`onSave`), khi đánh dấu xong một việc trong đặc tả (`onTaskDone`), hoặc trước khi nhờ AI viết lời commit (`onBeforeCommit`, cũng có thể chạy tay bằng **Chạy kiểm tra trước khi commit**). Hook chạy lệnh kiểm tra (`check`) luôn đối chiếu đúng danh sách lệnh và `package.json` bạn đã duyệt (0 tốn token AI); Hook nhắc AI rà soát khi lưu tệp (`onSave` + `prompt`) chỉ hiện thẻ gợi ý 1-click (**0 token** cho tới khi bạn bấm) và luôn đề xuất thay đổi ở chế độ **Ask me**.

### Token, chi phí ước tính và hạn mức

Dưới mỗi câu trả lời có một dòng nhỏ cho biết số token vào / ra (ví dụ `3,2k vào · 840 ra · ~$0.01`):

- **Dùng API key:** giá USD là mức ước tính tham khảo theo bảng giá công khai của từng model (rê chuột vào dòng để xem ngày đối chiếu), không phải hóa đơn chính thức của nhà cung cấp.
- **Ollama / máy chủ trên máy:** hiện `Qua máy chủ trên máy này`, không tính giá.
- **CLI chính thức:** hiện tên CLI cùng số token hoặc hạn mức nếu chính CLI đó có báo ra. App không đọc tệp đăng nhập của CLI.
- Muốn ẩn dòng này, tắt **Hiện token và chi phí ước tính** (`vibecode.showUsage`) trong **Cài đặt**.

**Mẹo viết yêu cầu:** nói rõ file, kết quả mong muốn và điều không được đổi. Ví dụ: "Trong `menu.js`, viết gọn hàm `tongTien`, giữ nguyên kết quả."

## 6. Team: ba vai cùng làm

Dùng Team cho việc cần nhiều bước hoặc nhiều file. **Planner** lập kế hoạch, **Coder** viết code, **Reviewer** kiểm tra lại.

Các agent làm trong một bản sao tạm. Dự án thật giữ nguyên cho tới khi bạn bấm Áp dụng. Dự án không cần dùng Git.

### Chuẩn bị đội

![Cài đặt đội trong phần Cài đặt](images/huong-dan/cai-dat-team.png)

Vào **Cài đặt > Đội AI** (hoặc mở menu **Chat / Team / Autopilot** dưới ô chat rồi chọn **Tùy chỉnh đội AI…**). Thẻ **Đội AI** bên cột trái hiện dòng tóm tắt đội hiện tại, hai nút chọn nhanh đội dựng sẵn và nút **Tùy chỉnh đội AI** để mở **Bàn phân vai AI** rộng rãi ở khung bên phải:

![Bàn phân vai AI mở ở khung bên phải với khay AI đã kết nối, các làn viết code song song và AI dự phòng](images/huong-dan/ban-phan-vai-ai.png)

- **Chuyển giữa Bảng cột và Sơ đồ luồng (`Flow ↔ Board`):** ngay trên thanh đầu của **Bàn phân vai AI**, bấm chuyển giữa **Bảng cột** và **Sơ đồ luồng**. Ở chế độ **Sơ đồ luồng**, toàn bộ quy trình `Họp đặc tả → Cổng quyết định → Lập kế hoạch → Viết code 1 / 2 → Gộp & Sau viết code → Chạy kiểm tra → Kiểm tra & Rà soát → Xem Diff & Áp dụng` hiện thành sơ đồ đường ống trực quan (có thu phóng `75% | 100% | Vừa khung`, kéo nền dịch chuyển, bấm vào chặng bất kỳ để mở ngăn chỉnh sửa trượt bên phải, nhấn `Esc` lần đầu để đóng ngăn chỉnh sửa và lần hai để đóng bàn). Khi đội AI đang chạy, chặng hiện tại tự sáng mạch trực tiếp trên sơ đồ.
- **Kéo thả hoặc bấm chọn:** kéo thẻ từ khay **AI đã kết nối** thả vào ghế **Lập kế hoạch** (*Họp: Sản phẩm*), **Làn 1 (Viết code chính)** (*Họp: Kỹ thuật*), **Làn 2 (Người viết thứ hai)** hoặc **Rà soát** (*Họp: Rủi ro*), hoặc bấm thẳng vào ghế để chọn AI và model (như **Claude Code · Opus 5.6** hoặc **Giống AI trả lời**). Danh sách chỉ hiện AI đã đăng nhập hoặc đã có API key.
- **Các công tắc theo từng chặng:** **Kiểm tra xung đột và dùng lại code** ở chặng 1, **Cho hai người viết code cùng lúc** ở chặng 3, **Hai người viết kiểm tra chéo** và **UI Check bằng trình duyệt ẩn** ([xem bên dưới](#ui-check-mở-thử-web), tắt sẵn) ở chặng 4.
- **Chuyên gia thêm:** bấm hoặc kéo thẻ chuyên gia có sẵn, hoặc bấm **Tạo vai trò mới** (**Lưu vai trò**). Dùng chuột kéo hoặc nhấn `Alt + phím mũi tên` để đổi chặng và thứ tự; chỉ chặng **3. Viết code** mới mở quyền **Được sửa tệp**, hai chặng còn lại tự khóa ở **Chỉ đọc**.
- **AI dự phòng khi hết lượt:** kéo đổi thứ tự hoặc chọn ở hàng cuối bàn để AI kế tiếp tự vào làm thay khi AI trước hết hạn mức (để trống nếu muốn app luôn hỏi bạn trước).
- **Kiểu công việc:** chọn trọng tâm của đội ở thanh đầu bàn, theo bảng dưới.

| Kiểu | Dùng khi | Đội chú ý thêm |
|---|---|---|
| **Thông thường** | Việc thông thường | Không thêm gì |
| **Sửa lỗi** | Sửa lỗi | Tìm nguyên nhân gốc, sửa ít nhất có thể |
| **Giao diện web** | Làm giao diện | Màn hình nhỏ, trợ năng, trạng thái trống / đang tải / lỗi |
| **Bảo mật** | Việc bảo mật | Dữ liệu không tin cậy, quyền truy cập, lộ khóa |
| **Viết test** | Viết test | Trường hợp biên, không sửa code sản phẩm để test qua |

Mọi thay đổi trên **Bàn phân vai AI** tự lưu ngay và báo **Đã lưu** (muốn quay về ban đầu thì bấm **Đặt lại mặc định**). Bấm **Xong** hoặc nhấn `Esc` để đóng bàn và quay lại đúng tab code đang mở. Ở đầu trang **Cài đặt**, khi bạn đổi **AI trả lời** chính của ô chat, thanh **Có thay đổi chưa lưu** vẫn có nút **Lưu lựa chọn AI** riêng mà không làm mất cấu hình đội đã phân vai.

### Chạy một việc

**Bước 1.** Chuyển nút chế độ sang **Team** và gửi yêu cầu. Nếu app báo `Hãy xác nhận tin cậy thư mục này...`, bạn cần xác nhận tin cậy thư mục rồi gửi lại.

**Bước 2.** Đọc kế hoạch. Bấm **Duyệt kế hoạch** để làm, **Yêu cầu sửa** để góp ý, **Hủy** để bỏ.

![Kế hoạch chờ duyệt](images/huong-dan/team-ke-hoach.png)

**Bước 3.** Chọn lệnh kiểm tra, ví dụ `npm run test`. Các lệnh này chạy thật trên máy bạn, gồm cả code AI vừa viết, nên bỏ chọn lệnh bạn không muốn.

![Chọn lệnh kiểm tra kết quả](images/huong-dan/team-chon-lenh.png)

**Bước 4.** Theo dõi tiến độ và điều hướng trực tiếp ở **Bảng trực tiếp AI (`/live-feed`)**. Nếu kiểm tra hoặc review chưa đạt, coder được sửa thêm tối đa hai vòng (nếu hai vòng liên tiếp vấp đúng cùng một chữ ký lỗi y hệt, cầu dao **Circuit-Breaker** sẽ tự đổi sang Coder dự phòng một lần hoặc dừng sớm để không đốt hạn mức vô ích). Mỗi lần chạy dùng tối đa 8 lượt gọi agent.
- Ngay trên thẻ tiến độ ở cột trái (hoặc gõ `/live-feed`), bấm **Bảng trực tiếp AI** để mở khung theo dõi rộng rãi bên phải: xem trực tiếp dòng suy nghĩ (`thinking`) và thao tác công cụ của hai làn `Coder 1` // `Coder 2`, bấm vào tên tệp đang sửa để xem bản so sánh chỉ-đọc không khóa tệp, bấm **Tạm dừng sau bước này**, gửi thêm chỉ dẫn bổ sung cho vai sắp chạy (`@planner`, `@lane-1`, `@lane-2`, `@reviewer`), ngắt riêng một vai để làm lại trên bản sao sạch, hoặc trao đổi bàn tròn chỉ-đọc với 3 góc nhìn `@product`, `@tech`, `@risk` rồi bấm một nút để đưa kết luận vào chỉ dẫn bước tới.

![Tiến độ của đội](images/huong-dan/team-dang-chay.png)

![Bảng trực tiếp Đội AI ở bước Viết code](images/huong-dan/live-feed.png)

**Bước 5.** Xem kết quả. **Kiểm tra** là kết quả các lệnh kiểm tra, **Rà soát** là nhận xét của AI rà soát.

![Kết quả chờ áp dụng](images/huong-dan/team-ket-qua.png)

**Bước 6.** Xem **Xem khác biệt**, rồi bấm **Áp dụng** hoặc **Áp dụng tất cả**. Khi bạn bật hai người viết code song song (`Coder 1` và `Coder 2`) kèm tùy chọn `vibecode.agents.semanticMergeArbiter`, nếu hai làn sửa đụng cùng một đoạn trên tệp văn bản không chứa khóa bí mật từ `128 KB` trở xuống, AI trọng tài chỉ-đọc có thể gộp ngữ nghĩa hai làn (giữ nguyên mọi vùng không xung đột), gắn huy hiệu **Đã gộp bằng AI — hãy xem Diff** và luôn chờ bạn tự tay xem lại rồi bấm **Áp dụng**.

![Sau khi áp dụng, nút Hoàn tác hiện ra](images/huong-dan/team-da-apply.png)

Muốn hoàn tác, bấm **Hoàn tác**.

Nếu một bước phụ bị lỗi (kiểm tra xung đột, vai trò riêng, kiểm tra chéo), đội bỏ qua bước đó, làm tiếp và ghi rõ trong kết quả ở phần **Bước phụ đã bỏ qua**.

### UI Check: mở thử web

Bật **UI Check** trong **Cài đặt** để app mở thử web khi Team hoặc Autopilot làm xong. App dùng Edge hoặc Chrome có sẵn trên máy, chạy ẩn với hồ sơ trống, và mở mỗi trang ở cỡ điện thoại và cỡ máy tính.

- Ở bước chọn lệnh kiểm tra có thêm dòng **UI Check**. Bỏ chọn nếu lượt này bạn không cần.
- Kết quả liệt kê lỗi cần sửa (lỗi JavaScript, trang trắng, thiếu tệp) và ghi chú (tràn ngang trên điện thoại, ảnh hỏng).
- UI Check **chỉ báo lỗi**, AI không tự sửa. Muốn sửa thì gửi tiếp yêu cầu cho Team.
- UI Check không tải gì từ Internet. Trang dùng thư viện hoặc font từ CDN có thể thiếu phần đó, và app sẽ ghi chú.
- Dự án cần có lệnh `dev` trong `package.json`, `cloudflare.config.ts`, `index.html` ở thư mục gốc, hoặc `src/public/index.html` (nếu không có `package.json` thì `public/index.html` cũng được). Trang cần `.env` có thể không mở được, khi đó app ghi **chưa kiểm tra**.
- "Không thấy lỗi" không có nghĩa là giao diện đúng. Bạn vẫn nên tự xem lại.

### App bảo vệ dự án thế nào

- File bạn đã sửa trong lúc đội làm việc sẽ không bị ghi đè. App báo tên file để bạn tự ghép.
- Việc xóa file luôn được hỏi riêng.
- File bí mật như `.env` và khóa riêng không được chép vào bản sao.
- App cảnh báo nếu thay đổi có vẻ chứa khóa bí mật.
- Dự án quá lớn (trên 20.000 file hoặc 500 MB) sẽ được hỏi trước khi chép.

## 7. Autopilot: tự chạy dài

Autopilot lặp lại nhiều vòng Team cho tới khi đạt mục tiêu, hết thời gian hoặc bạn bấm **Dừng**.

> Autopilot **tự duyệt kế hoạch** và có thể dùng nhiều hạn mức hoặc tiền API. Hãy thử với 30 phút trước.

1. Chuyển nút chế độ sang **Autopilot** và viết mục tiêu rõ ràng.
2. Chọn thời gian chạy: mức có sẵn từ **15 phút** đến **8 giờ**, **Tùy chỉnh thời gian...** (nhập số phút hoặc giờ như `45`, `90m`, `1.5h`, `6h` — tối đa 168 giờ), hoặc **Không giới hạn thời gian** (chạy tới khi hoàn thành mục tiêu; có thể nhập số vòng tối đa từ `1` đến `500` hoặc để trống để không giới hạn số vòng).
3. Chọn các lệnh kiểm tra được phép chạy.

![Chọn thời gian cho Autopilot](images/huong-dan/autopilot-thoi-gian.png)

4. Khi dừng, app cho biết lý do và liệt kê thay đổi. Autopilot không tự áp dụng: bạn vẫn là người bấm **Áp dụng**.

## 8. Đặt lịch chạy

1. Vào **Cài đặt > Dự án này > Đặt lịch chạy**.

![Phần Dự án này trong phần Cài đặt](images/huong-dan/cai-dat-du-an.png)

2. Nhập mục tiêu.
3. Chọn **Một lần**, **Mỗi ngày**, **Thứ Hai đến thứ Sáu** hoặc **Mỗi tuần**.

![Chọn tần suất chạy](images/huong-dan/dat-lich.png)

4. Nhập giờ theo dạng 24 giờ, ví dụ `21:30`, rồi chọn thời gian chạy (từ **15 phút** đến **8 giờ**, **Tùy chỉnh thời gian...**, hoặc **Không giới hạn thời gian** kèm giới hạn số vòng tùy chọn) và lệnh kiểm tra.

![Lịch đã đặt trong phần Dự án này](images/huong-dan/lich-da-dat.png)

Bấm **Xóa** để xóa lịch.

Lịch chỉ chạy khi **app đang mở đúng dự án và máy không ngủ**. Trễ hơn 1 giờ thì lần đó bị bỏ qua. Lịch dùng AI đang chọn trong Cài đặt lúc chạy, nên nếu bạn đổi AI thì lịch cũng đổi theo.

## 9. Bộ nhớ dự án

Bộ nhớ là file `.vibecode/memory.md`, ghi các quy ước mà mọi agent cần biết.

- Thêm nhanh từ khung chat: `/remember Giá luôn tính bằng đồng, không có phần lẻ`
- Xem và sửa: **Cài đặt > Dự án này > Mở ghi chú dự án**

![File bộ nhớ dự án](images/huong-dan/bo-nho-du-an.png)

- **Gợi ý lưu ghi chú:** khi bạn nhắc lại cùng một quy ước trong cuộc trò chuyện ở Chat, hoặc khi **Reviewer** của Team / Autopilot rút ra điều nên nhớ về dự án, thẻ **Lưu vào ghi chú dự án?** hiện dưới câu trả lời. Bạn có thể bấm sửa lại câu chữ ngay trên ô nhập rồi bấm **Lưu vào ghi chú**, hoặc bấm **Bỏ qua**. Việc phát hiện chạy ngay trên máy, không gọi thêm AI, và luôn chặn câu chứa dấu hiệu khóa bí mật. Muốn tắt thẻ gợi ý, gạt **Đề nghị lưu ghi chú dự án** (`vibecode.suggestMemory`) trong **Cài đặt**.

**Không ghi mật khẩu hoặc khóa vào đây**, vì nội dung được gửi tới AI và có thể được commit cùng dự án.

## 10. Quy tắc website: luật, chính sách và SEO

Dành cho dự án website phục vụ khách ở Việt Nam, ở nước khác, hoặc cả hai. Mặc định tính năng này **tắt** và không tốn thêm token.

### Bật quy tắc cho AI

Vào **Cài đặt > Dự án này > Quy tắc website** và chọn loại website. Lựa chọn được lưu ngay vào `.vscode/settings.json` của dự án, nên ai mở dự án cũng dùng chung.

![Chọn loại website trong phần Dự án này](images/huong-dan/quy-tac-website.png)

Ở ô **Khách truy cập** ngay bên dưới, chọn **Việt Nam và quốc tế** (mặc định), **Chỉ Việt Nam** hoặc **Chỉ quốc tế**. Lựa chọn này quyết định AI được nhắc luật của nơi nào.

| Loại website | Luật Việt Nam | Quy định quốc tế |
|---|---|---|
| **Trang công ty, portfolio hoặc blog** | Ô đồng ý thu thập dữ liệu (Luật 91/2025/QH15) | GDPR và cookie (EU, Anh), quy định đồng ý của Google, CCPA (California), COPPA (trẻ em ở Mỹ), hreflang |
| **Cửa hàng trực tuyến** | Như trên, thêm chính sách giá, thanh toán, giao hàng, đổi trả, khiếu nại (Luật 122/2025/QH15) | Như trên, thêm nút rút khỏi hợp đồng (Chỉ thị 2011/83/EU) và tuyên bố về khả năng tiếp cận (Chỉ thị 2019/882) |
| **Công cụ AI** | Như trên, thêm nhãn cho biết đang dùng AI (Luật 134/2025/QH15) | Như trên, thêm nhãn AI theo Đạo luật AI của EU, Điều 50 |
| **Trò chơi trực tuyến** | Như trên, thêm nhãn độ tuổi và cảnh báo chơi quá 180 phút (Nghị định 147/2024/NĐ-CP) | Như trên, thêm phân loại độ tuổi quốc tế (IARC, PEGI, ESRB) |

### Các trang chính sách nên có

Dù khách ở đâu, AI cũng được nhắc làm các trang sau và đặt liên kết ở chân trang:

| Trang | Nội dung |
|---|---|
| **Quyền riêng tư** | Thu thập gì, để làm gì, giữ bao lâu, chia sẻ với ai, cách xem, sửa, xóa dữ liệu |
| **Cookie** | Từng loại cookie và mục đích. Có thể là một mục trong trang quyền riêng tư |
| **Điều khoản** | Quy định khi dùng website |
| **Miễn trừ trách nhiệm** | Giới hạn của thông tin, liên kết ngoài, liên kết quảng cáo. Có thể là một mục trong trang điều khoản |
| **Giới thiệu và Liên hệ** | Ai đứng sau website và cách liên hệ |

AI còn được nhắc thêm header bảo mật và file `/.well-known/security.txt` để người khác biết cách báo lỗ hổng.

**Google cần gì?** AdSense yêu cầu trang quyền riêng tư nói rõ về cookie quảng cáo. Google cũng yêu cầu xin đồng ý trước khi dùng cookie quảng cáo với khách ở châu Âu, và Merchant Center yêu cầu thông tin liên hệ cùng chính sách giao hàng, đổi trả. Với tìm kiếm, Google khuyên cho biết ai viết nội dung và ai đứng sau website. Có đủ các trang này không bảo đảm website được xếp hạng cao hơn.

Quy tắc áp dụng cho cả Chat, Team và Autopilot. Chọn **Tắt** để tắt.

### Kiểm tra website

Bấm **Kiểm tra website**, hoặc chạy lệnh **Vibecode: Kiểm tra website**. Việc kiểm tra chạy trên máy bạn và không gọi AI. Nếu quy tắc đang tắt, app sẽ hỏi loại website trước.

![Kết quả kiểm tra website](images/huong-dan/kiem-tra-website.png)

- **Cần sửa:** thiếu sót nên sửa.
- **Gợi ý:** gợi ý thêm.
- **Bạn cần tự xác nhận:** việc app không thể tự kiểm tra, ví dụ thủ tục thông báo website bán hàng hoặc nội dung chính sách có đúng thực tế không.

Bấm **Nhờ AI sửa** trong thông báo để giao danh sách này cho AI. Bạn vẫn xem và duyệt thay đổi như bình thường. AI được dặn không tự bịa tên, địa chỉ, mã số thuế hay cách bạn xử lý dữ liệu, nên hãy tự điền các chỗ trống đó.

**Giới hạn:** app đọc file HTML và tìm trang chính sách theo tên file. Trang do framework dựng (React, Vue...) chỉ được kiểm tra theo tên, và app không đánh giá nội dung chính sách. Kết quả này **không phải tư vấn pháp lý**. Luật có thể thay đổi, nên hãy hỏi người có chuyên môn trước khi mở bán.

## 11. Tab Đặc tả: viết đặc tả trước

Hợp với tính năng lớn, khi bạn muốn thống nhất yêu cầu trước khi viết code.

![Tab Đặc tả](images/huong-dan/tab-spec.png)

Bấm **Tạo đặc tả mới** để tạo ba file trong `.vibecode/specs` (hoặc quản lý **nhiều bộ đặc tả song song** cho từng tính năng, bản sửa lỗi hay việc nhỏ trong các thư mục con `.vibecode/specs/<tên-slug>/` bằng menu chọn đặc tả ở đầu tab **Đặc tả** hoặc lệnh **Chọn hoặc tạo đặc tả khác** — hỗ trợ 3 kiểu mẫu: **Tính năng**, **Sửa lỗi** và **Nhanh**, tự gợi ý tên slug từ nhánh Git hiện tại):

| File | Nội dung |
|---|---|
| `requirements.md` | Cần làm gì |
| `design.md` | Làm như thế nào |
| `tasks.md` | Danh sách việc |

Bạn cũng có thể mô tả tính năng ở ô nhập trong tab này để AI viết đặc tả. Mỗi yêu cầu có tiêu chí dạng "Khi..., thì...", nên sau này dễ kiểm tra đã làm đúng chưa.

### Chế độ Solo và Meeting

Nút cạnh nút gửi trong tab **Đặc tả** cho phép chọn hai cách viết đặc tả:

- **Solo** (mặc định): một AI viết đặc tả ngay như thường lệ.
- **Meeting**: ba vai **Sản phẩm**, **Kỹ thuật** và **Rủi ro** (dùng phân vai trên **Bàn phân vai AI**) đọc dự án độc lập, Chủ trì gom **Đã thống nhất** và các điểm đánh đổi thực sự, các vai trái ý phản biện một lượt, rồi hiện thẻ **Kết quả cuộc họp** để bạn tự tích chọn ở phần **Cần bạn chọn** và trả lời **Câu hỏi cho bạn** (câu bỏ trống sẽ đưa vào mục *Câu hỏi còn mở*, AI không tự bịa).
  - Bấm **Chốt thành đặc tả** để AI xuất ba tệp trong `.vibecode/specs/` chờ bạn xem khác biệt và bấm **Áp dụng** (có **Hoàn tác**).
  - Bấm **Họp thêm (4 đến 7 lượt AI)** (hoặc gõ thêm ý bổ sung ở tab Đặc tả khi đang để **Meeting**) để họp thêm một vòng, **Thử lại tổng hợp** nếu bước Chủ trì bị ngắt, hoặc **Bỏ cuộc họp** để đóng thẻ. Nếu cả ba vai đang dùng chung một AI, nút **Đổi phân vai** trên thẻ mở nhanh **Bàn phân vai AI**.

### Làm từng việc

Danh sách việc hiện ngay trong tab, kèm số việc đã xong.

- Bấm **Làm việc này** để giao một việc cho AI. Việc đó chạy trong một cuộc trò chuyện riêng. Làm xong, AI cho biết tiêu chí nào đạt, tiêu chí nào chưa.
- Bạn xem thay đổi, áp dụng rồi tự đánh dấu việc đã xong. App không tự đánh dấu thay bạn.
- **Yêu cầu**, **Thiết kế** và **Việc cần làm** mở ba file để bạn sửa tay.

### Thêm việc từ đoạn code

Bôi đen đoạn code, bấm chuột phải và chọn **Vibecode: Thêm vào đặc tả**. Chọn việc cần làm hoặc lỗi cần sửa, rồi viết một câu. App ghi luôn tên file và số dòng.

### Công cụ khác

- **Viết đặc tả từ nhánh Git:** dành cho phần code đã làm rồi. AI đọc thay đổi của nhánh đang mở so với nhánh bạn chọn.
- **Viết ghi chú phát hành:** tóm tắt các commit thành những gì mới cho người dùng. Kết quả là bản nháp chưa lưu.
- **Dùng mẫu của riêng bạn:** tạo ba file mẫu trong `.vibecode/spec-templates`. Đặc tả mới viết theo đề mục trong đó.

Khi thay đổi có vẻ chứa khóa bí mật, app chỉ gửi tên file và lời commit cho AI.

## 12. Tab Đăng web: debug, xem trước, đưa lên mạng

![Tab Đăng web](images/huong-dan/tab-deploy.png)

| Nút | Tác dụng |
|---|---|
| **Thiết lập F5** | Nhận diện loại dự án, ghi `.vscode/launch.json` và `tasks.json` |
| **Chạy (F5)** | Chạy debug |
| **Viết lời commit bằng AI** | Viết nội dung commit |
| **Xem thử** | Tự chọn cách mở hợp với dự án: chạy lệnh `dev` trong `package.json`, chạy `cf dev` với dự án Cloudflare, hoặc mở thẳng trang có `index.html` và tự tải lại khi bạn lưu tệp. Dự án thiếu thư viện thì app hỏi trước khi cài. Trang mở ngay cạnh khung chat, dừng bằng Ctrl+C trong terminal **Vibecode Preview** |
| **Chạy trên máy** | Chạy thử dự án trên máy theo nền tảng đã chọn |
| **Đăng nhập** | Đăng nhập nền tảng đã chọn trong terminal |
| **Tạo cấu hình** | Tạo tệp cấu hình cho nền tảng đã chọn |
| **Đưa lên mạng** | Build trên máy, quét khóa bí mật, rồi đưa đúng bản vừa build lên nền tảng đã chọn |
| **Tạo khung dự án** | Tạo bộ khung dự án Cloudflare |
| **Quét nhanh, không AI** | Quét bảo mật trên máy, không gọi AI, tối đa 2.000 tệp code |
| **Quét sâu bằng Strix** | Quét sâu bằng Strix, cần Docker và có thể tốn token |
| **Cài phần còn thiếu** | Cài các extension gợi ý còn thiếu |

App hỗ trợ **Cloudflare, Vercel, Netlify** và **GitHub Pages**. Chọn nền tảng, bấm **Đăng nhập** trước, rồi mới bấm **Đưa lên mạng**. Với Cloudflare, Vercel và Netlify, app build trên máy bạn, quét kết quả, rồi đưa đúng bản đó lên. Dự án Cloudflare không có `cloudflare.config.ts` thì công cụ `cf` tự build lại khi đưa lên. Lần đầu dùng Vercel, app mở terminal để bạn chọn dự án trên Vercel; chọn xong thì bấm **Đưa lên mạng** lại. Với GitHub Pages, GitHub tự quét lại và không đăng trang nếu thấy khóa bí mật.

Trước khi đưa lên, app quét khóa bí mật trong cả code và thư mục đã build. App chỉ dừng lại hỏi khi thấy khóa hoặc có tệp chưa quét được. Nếu không có gì, dự án lên mạng **ngay khi bấm** và người khác có thể xem được, nên hãy kiểm tra kỹ trước.

Khi tạo tệp có sẵn trong dự án, app hỏi bạn muốn **Giữ tệp cũ** hay **Ghi đè**. `package.json` không bao giờ bị ghi đè: nếu thiếu gói, app cho biết lệnh cài thêm.

### Ví dụ: đưa trang đầu tiên lên Cloudflare

Bạn cần một tài khoản Cloudflare, gói miễn phí là đủ. Ví dụ này dùng mẫu **Trang giới thiệu**; trang HTML bạn tự viết cũng làm y như vậy.

1. **Mở thư mục của trang.** Tên thư mục sẽ thành tên trang trên mạng, nên đặt ngắn, không dấu, ví dụ `quan-ca-phe`.
2. **Đăng nhập.** Mở tab **Đăng web**, chọn **Cloudflare**, bấm **Đăng nhập** rồi cho phép trên trang Cloudflare vừa mở. Máy chưa có công cụ `cf` thì app hỏi trước khi cài.
3. **Tạo cấu hình.** Bấm **Tạo cấu hình**. App thêm bốn tệp, không sửa trang của bạn.
4. **Đưa lên mạng.** Bấm **Đưa lên mạng**. Lần đầu app hỏi cài thư viện, chọn **Cài thư viện**. Sau đó app tự build, quét khóa bí mật rồi đưa lên.
5. **Mở trang.** Khi terminal hiện `Deploy complete`, địa chỉ trang nằm ngay phía trên, dạng `https://ten-trang.ten-tai-khoan.workers.dev`. Giữ Ctrl rồi bấm vào địa chỉ để mở.

![Terminal báo đã đưa lên xong, kèm địa chỉ trang](images/huong-dan/dua-len-mang-xong.png)

![Trang mẫu đang chạy thật trên Cloudflare](images/huong-dan/trang-that-cloudflare.png)

Lần sau sửa trang, chỉ cần bấm **Đưa lên mạng** lại.

- **Tệp nào lên mạng:** với trang không cần build, app đưa lên mọi trang, ảnh, CSS, JavaScript và tệp JSON, TXT, PDF của dự án, đúng như bạn viết. Tệp `.env`, khóa, `package.json`, tệp `.md` và thư mục `src`, `tests` không lên mạng. Đừng để giấy tờ riêng cạnh trang web.
- **Dự án React, Vue:** app giữ nguyên tệp cấu hình Vite của bạn và cho biết cần thêm gì vào đó.
- **Tạo cấu hình từ bản 1.2.0 trở về trước:** trang có thể thiếu tệp JavaScript hoặc trang con khi lên mạng. Bấm **Tạo cấu hình** lại, chọn **Ghi đè**, rồi đưa lên lần nữa. **Ghi đè** cũng thay `cloudflare.config.ts` và `src/index.ts`, nên hãy lưu lại phần bạn đã tự sửa trong hai tệp đó.
- **Dùng tên miền riêng:** thêm tên miền cho trang trong bảng điều khiển của Cloudflare. App không tự đổi tên miền hay DNS của bạn.

### Khi một lệnh trong terminal báo lỗi

Một thẻ nhỏ hiện ngay trên ô nhập yêu cầu, có tên lệnh, mã lỗi và dòng lỗi chính. Bấm **Nhờ AI sửa** để gửi lỗi đó cho AI, hoặc ✕ để ẩn. App che khóa bí mật trong log và chỉ gửi khi bạn bấm. Lệnh bạn tự dừng bằng Ctrl+C không hiện thẻ. Chạy lại lệnh đó mà thành công thì thẻ tự mất.

## 13. Lịch chạy tự động trên mạng

Biểu tượng **đồng hồ** ở cột ngoài cùng bên trái tạo các việc chạy định kỳ trên mạng, kể cả khi máy bạn đã tắt. Phần này khác với **Đặt lịch chạy** ở mục 8, vốn chỉ chạy khi app đang mở.

- **Mẫu có sẵn:** theo dõi giá vàng, viết bài SEO mỗi ngày, tổng hợp tin mới. Mỗi mẫu là một dự án Cloudflare riêng trong thư mục `workers/`. Hãy đọc `README.md` trong đó để đặt khóa và đưa lên mạng.
- **Nhờ AI tạo:** chọn giờ chạy, viết việc cần làm, rồi để AI viết code.
- **Chỉ xuất tệp lịch, không dùng AI:** tạo tệp lịch cho Cloudflare, Vercel, Netlify hoặc GitHub Actions. GitHub Actions chỉ nhận lịch cách nhau từ 5 phút.
- **Chạy thử:** mở máy chủ thử bằng `cf dev`. Khi terminal hiện địa chỉ `localhost`, mở địa chỉ đó và thêm `/cdn-cgi/local/scheduled` để chạy lịch ngay một lần.
- **Đưa lên mạng:** build bằng `cf build`, quét khóa bí mật, rồi đưa đúng bản đó lên, tất cả trong thư mục của lịch.
- **Khi còn thiếu:** nếu dự án chưa cài thư viện hoặc máy chưa có công cụ `cf`, app hiện đúng lệnh cài và chỉ chạy khi bạn đồng ý.

Giờ trong biểu thức cron là giờ **UTC**, chậm hơn Việt Nam 7 tiếng: 8:00 sáng ở Việt Nam là `0 1 * * *`. Nếu biểu thức sai, app báo lỗi chứ không tự đổi sang giờ khác.

![Lịch chạy tự động trên mạng](images/huong-dan/lich-chay-tren-mang.png)

## 14. Quy trình n8n và FDE Workbench

Biểu tượng **quy trình** ở cột ngoài cùng bên trái giúp bạn chạy n8n và nhờ AI tạo quy trình.

1. Bấm **Kiểm tra lại** để app xem máy đã có gì. n8n cần **Node.js 24 trở lên** hoặc **Docker**.
2. Chọn **Cài n8n**, **Chạy thử, không cài** hoặc **Chạy nền bằng Docker**. App cho xem lệnh trước khi chạy.
3. Bấm **Mở n8n** để mở giao diện n8n ngay trong khung bên phải (hoặc **Mở ngoài trình duyệt** nếu muốn mở bằng Chrome/Edge), tạo tài khoản, rồi bấm **Lấy API key** để tạo key và **Nhập API key** để dán key vào app. Key lưu trong kho bí mật của hệ điều hành và chỉ dùng cho địa chỉ n8n đang đặt. Đổi địa chỉ thì cần nhập lại key.
4. Mô tả việc cần làm (hoặc chọn mẫu thực chiến như *Báo giá BTC / Vàng → Telegram*, *Đơn hàng Form → Sheets + Telegram*, *Chatbot AI trên n8n*) và bấm **Tạo quy trình**. AI trả lời trong tab **Trợ lý**: xem lại, bấm **Áp dụng** để lưu tệp vào thư mục `workflows/`, rồi làm theo phần cấu hình AI ghi kèm.
5. Ở mục **Quy trình trong dự án**, bấm **Sơ đồ** để mở sơ đồ trực quan ngay trong khung bên phải (hoặc **JSON** để xem mã tệp). Ngay trên sơ đồ, bạn có thể **kéo thả sắp lại vị trí các bước** (hoặc nhấn `Alt + phím mũi tên`), **bật / tắt bước**, và bấm vào bước **Settings / Set** để **chỉnh nhanh tham số** rồi lưu thẳng vào tệp `.n8n.json` (giữ nguyên `Ctrl+Z` hoàn tác; các trường nhạy cảm như token/mật khẩu tự khóa `••••••` và chặn biểu thức `$env`). Nếu đã nhập API key n8n, thanh đầu sơ đồ còn đối chiếu trước cho biết **Đủ tài khoản trên n8n** hay **Thiếu tài khoản trên n8n** trước khi bạn bấm **Đưa lên n8n** / **Cập nhật** (app cũng tự quét và chặn tải lên nếu tệp `.n8n.json` vô tình chứa khóa bí mật). Quy trình mới đưa lên hiện ở mục **Quy trình trên n8n**, đang tắt.
6. Bấm **Mở** để mở quy trình trong khung bên phải, điền các giá trị trong bước **Settings** và chọn tài khoản cho bước cần đăng nhập, rồi bấm **Bật**. Nếu sửa trực tiếp trên n8n, có thể bấm **Kéo về** để đồng bộ lại tệp trong dự án; nếu chạy thử bị lỗi, bấm **Sửa lỗi AI** để app lấy log lỗi (đã che bí mật) nhờ AI sửa. Từ lúc đó n8n tự chạy đúng giờ, miễn là n8n đang mở.

**Ví dụ:** gõ "8 giờ sáng mỗi ngày, lấy tỷ giá ngoại tệ rồi cập nhật lên website của quán qua webhook". Giờ trong quy trình là giờ trên máy bạn.

**Nên dùng n8n hay cron job?** n8n hợp khi bạn muốn xem và sửa từng bước bằng cách kéo thả, và máy chạy n8n luôn bật. [Lịch chạy tự động](#13-lịch-chạy-tự-động-trên-mạng) trên Cloudflare hợp khi bạn muốn việc chạy trên mạng, không cần bật máy.

![Khung n8n](images/huong-dan/n8n.png)

![Sơ đồ quy trình n8n mở trực quan trong khung bên phải kèm thanh kiểm tra tham số từng bước](images/huong-dan/n8n-so-do.png)

n8n chạy bằng Docker từ app chỉ mở được trên máy này. Nếu bạn đã chạy nó bằng bản app cũ, máy khác trong mạng có thể mở được: bấm **Tạo lại cho an toàn**. Dữ liệu n8n vẫn giữ nguyên. Nếu dữ liệu không nằm trong volume của app, app sẽ báo và không xóa gì.

### FDE Workbench: MCP, AI Eval, Run Trace và Bàn giao

![Giao diện FDE Workbench quản lý máy chủ MCP, chạy AI Eval cục bộ, xem Run Trace và xuất tài liệu bàn giao](images/huong-dan/fde-workbench.png)

Mở từ màn hình chào mừng (thẻ **FDE**), nút **FDE Workbench (MCP · Eval · Trace)** trong **Cài đặt > Dự án này**, menu **Vibe / Teach / FDE** dưới khung chat (**Mở FDE Workbench…**), hoặc gõ `/fde-workbench` trong ô chat:

- **AI Harness & Máy chủ MCP:** bật/tắt **Vòng lặp Native Tool-Use**, chọn chế độ **Chạy lệnh kiểm tra trong bản sao** (`Tắt` / `Hỏi duyệt từng lệnh` / `Lệnh đã duyệt (khớp package.json)` — áp dụng đồng bộ trên bản sao tạm cho cả API key / Ollama, CLI và ACP) và tùy chọn **Đọc docs HTTPS công khai (luôn hỏi duyệt)**. Bấm **n8n Local MCP** hoặc **Thêm máy chủ MCP** để nối máy chủ MCP (`https://` hoặc `localhost`); mỗi máy chủ có thêm nút **Theo Power / Luôn nạp** để chỉ nạp công cụ MCP khi có Vibecode Power gọi tới. Bearer token lưu trong kho bí mật của máy (**Đặt token**); chế độ **Hỏi mỗi lần** sẽ hỏi bạn trước mỗi lần AI gọi công cụ (Autopilot tự chạy sẽ tự từ chối các công cụ cần hỏi).
- **Kiểm thử AI cục bộ (tương thích Promptfoo):** bấm **Tạo bộ Eval mẫu** để tạo `.vibecode/evals/sample.eval.json`, bấm **Chạy Eval** để chấm tỷ lệ đạt, độ trễ P95, chi phí và ca hồi quy (hỗ trợ cả chấm điểm tự động LLM-as-a-Judge `llm-rubric`), hoặc bấm **Xuất YAML** ra `promptfooconfig.yaml`. Bạn cũng có thể chọn bộ `AI Eval:` ngay trong **Kiểm tra sau khi áp dụng**.
- **Nhật ký chạy cục bộ (Run Traces):** xem thời gian, số bước (spans) và lượng token của các lượt Chat, Team, Autopilot, Meeting và Eval được lưu cục bộ trong bộ nhớ vùng làm việc của VS Code (`workspaceState`, vòng đệm tối đa 25 lượt gần nhất, giữ sạch Git và không gửi dữ liệu đi đâu), hoặc bấm **Xóa nhật ký**.
- **Mẫu khởi tạo FDE, Không gian nhóm & Xuất tài liệu bàn giao:** tạo nhanh 3 mẫu FDE (**RAG Chatbot nội bộ**, **Tự động hóa Hybrid**, **Cổng vận hành (Ops)**) hoặc 3 mẫu **Không gian nhóm tự chủ** trên Cloudflare Workers + D1 (**Lịch nội dung & phân công nhóm**, **Bảng chốt thiết kế & phương án**, **Trang sự kiện & gom câu hỏi Q&A**), và bấm **Xuất tài liệu bàn giao** để tạo `docs/HANDOVER.md` từ cấu trúc dự án, mục tiêu đặc tả, tiến độ Multi-Spec, lịch chạy Cron (Cloudflare, Vercel, Netlify, GitHub Actions), tên biến `.env.example`, quy trình n8n và bộ Eval mà không đọc tệp bí mật.

## 15. Git và menu chuột phải

### Viết nội dung commit bằng AI

1. Mở **Source Control** ở cột bên trái.
2. Bấm biểu tượng lấp lánh trên thanh **Changes**.
3. Đọc và sửa nội dung, rồi tự bấm **Commit**.

Tính năng này dùng AI đang chọn ở **AI trả lời**. App gửi cho AI tên file và phần code đã đổi. Nếu trong đó có vẻ chứa khóa bí mật, app chỉ gửi tên file. Khi AI không trả lời được, app điền một câu mẫu và cho biết lý do.

![AI đã điền nội dung commit](images/huong-dan/git-commit.png)

### Menu chuột phải trong file

![Menu chuột phải có các lệnh Vibecode](images/huong-dan/menu-chuot-phai.png)

- **Vibecode: Giải thích code đang chọn:** giải thích đoạn đang chọn. Lệnh này chỉ hiện khi bạn đã bôi đen code.
- **Vibecode: Nhờ AI sửa lỗi:** sửa các lỗi mà trình soạn thảo báo.
- **Vibecode: Viết unit test:** viết test cho code.
- **Vibecode: Thêm vào đặc tả:** ghi đoạn đang chọn thành việc cần làm hoặc lỗi cần sửa ([mục 11](#thêm-việc-từ-đoạn-code)).

## 16. Tài khoản T4VN và góp ý

### Đăng nhập

Đăng nhập là tùy chọn, hiện chủ yếu dùng để gửi góp ý. Tài khoản T4VN không liên quan tới gói Claude, ChatGPT hay Google.

1. Bấm biểu tượng tài khoản ở góc dưới bên trái.
2. Chọn **Sign in with T4VN to use Vibecode**, hoặc bấm **Đăng nhập** trong **Cài đặt**.
3. Đăng nhập trên trình duyệt tại `account.t4vn.com`, rồi quay lại app.

![Menu tài khoản trước khi đăng nhập](images/huong-dan/dang-nhap-menu.png)

Đăng nhập xong, biểu tượng có dấu tick và menu hiện tài khoản của bạn.

Phiên đăng nhập chỉ nằm trong bộ nhớ, nên bạn cần đăng nhập lại sau khi mở lại app.

### Góp ý

1. Bấm **Cài đặt > Góp ý**.
2. Chọn loại góp ý, phần liên quan và mức hài lòng, rồi viết nội dung nếu muốn.
3. Bấm **Gửi**.

![Biểu mẫu góp ý](images/huong-dan/gop-y.png)

Gửi ngay trong app cần đăng nhập để chống spam. Nếu không muốn đăng nhập, hoặc máy chủ chưa nhận góp ý từ app, bấm **Mở trang liên hệ** khi được hỏi để gửi qua trang liên hệ. Code, đoạn chat và file của bạn không được gửi kèm.

## 17. Dữ liệu của bạn đi đâu

| Dữ liệu | Được gửi tới đâu |
|---|---|
| Yêu cầu, ảnh và tệp gửi kèm, code liên quan, bộ nhớ dự án | Thẳng tới nhà cung cấp AI bạn chọn, không qua máy chủ T4VN |
| API key | Lưu trong máy, chỉ gửi tới nhà cung cấp của key đó |
| Đăng nhập Claude / ChatGPT / Google / GitHub Copilot | Do CLI chính thức tự giữ |
| Nhật ký Run Trace và kết quả AI Eval cục bộ | Lưu ngay trên máy trong `workspaceState` của dự án, không gửi đi đâu |
| Góp ý | T4VN, khi bạn bấm gửi |

Nếu dùng Ollama trên máy, yêu cầu và code không rời khỏi máy bạn. Với dự án mật, hãy kiểm tra điều khoản của nhà cung cấp AI trước và để **Không ai, hỏi tôi** ở phần agent dự phòng.

## 18. Tất cả lệnh và phím tắt

Gõ `/` khi ô chat đang trống, hoặc bấm **+** rồi chọn **Tất cả lệnh**, để xem mọi việc app làm được. Gõ thêm vài chữ để tìm, không cần dấu, ví dụ `/ghi chu`. Nhấn `Enter` để chạy.

![Danh sách lệnh mở ra khi gõ dấu gạch chéo](images/huong-dan/danh-sach-lenh.png)

**Trò chuyện**

| Lệnh | Tác dụng |
|---|---|
| /remember | Ghi điều mọi AI cần nhớ về dự án này |
| /compact | Nén gọn đoạn chat dài, giữ nguyên cuộc họp đang chờ và lịch sử Hoàn tác |
| @ nhắc tới tệp | Chọn tệp hoặc thư mục để AI xem |
| Gửi kèm ảnh hoặc tệp | Hoặc dán bằng Ctrl+V, kéo thả vào ô chat |
| Chat mới | Mở tab mới, chat cũ vẫn còn |
| Đổi AI và model | Chọn AI trả lời trong chat |
| Đổi cách trả lời | Chuyển giữa Vibe, Teach và FDE |

**Quy trình của bạn** *(hiện khi bạn đã tạo quy trình riêng)*

| Lệnh | Tác dụng |
|---|---|
| `/<tên-riêng>` | Chạy quy trình Markdown bạn đã lưu cho dự án này hoặc máy này, gõ kèm chữ hoặc `@tệp` phía sau |

**Code**

| Lệnh | Tác dụng |
|---|---|
| Tạo ứng dụng mới | Từ một mẫu chạy được ngay |
| Giải thích đoạn đang chọn | Bôi đen code trong tệp trước |
| Sửa lỗi đang báo | Gửi các lỗi trong dự án cho AI sửa |
| Viết test | Cho tệp đang mở |
| Thiết lập chạy thử (`Ctrl+Alt+D`) | Tạo cấu hình để nhấn F5 là chạy |
| Chạy thử (`F5`) | Chạy dự án và bắt lỗi |

**Đặc tả**

| Lệnh | Tác dụng |
|---|---|
| Tạo đặc tả mới | Yêu cầu, thiết kế và việc cần làm |
| Chọn hoặc tạo đặc tả khác | Quản lý nhiều đặc tả theo tính năng hoặc lỗi cần sửa |
| Thêm đoạn đang chọn vào đặc tả | Thành việc cần làm hoặc lỗi cần sửa |
| Viết đặc tả từ nhánh Git | Cho phần code đã làm rồi |
| Dùng mẫu đặc tả của riêng bạn | Đặc tả mới viết theo đề mục của bạn |

**Git và đăng web**

| Lệnh | Tác dụng |
|---|---|
| Viết lời commit | AI đọc thay đổi rồi điền sẵn |
| Chạy kiểm tra trước khi commit | Chạy các Event Hook `onBeforeCommit` trong `.vibecode/hooks.json` |
| Viết ghi chú phát hành | Có gì mới cho người dùng, lấy từ các commit |
| Xem thử website | Mở trang web trên máy bạn |
| Kiểm tra website | Trang chính sách, luật và SEO |
| Quét bảo mật nhanh | Chạy trên máy, không dùng AI |
| Đưa web lên mạng | Mở tab Đăng web |

**Tự động hóa**

| Lệnh | Tác dụng |
|---|---|
| Lưu quy trình riêng (/lệnh) | Biến yêu cầu hay dùng thành lệnh `/tên-riêng` |
| Quản lý quy trình riêng | Mở sửa hoặc xóa các lệnh `/tên-riêng` và Vibecode Powers |
| Tự kiểm tra khi lưu hoặc commit (Hooks) | Mở và bật/tắt `.vibecode/hooks.json` cho dự án |
| Đặt lịch cho Autopilot | AI tự làm vào giờ bạn chọn |
| Quy trình n8n | Tạo bằng AI, đưa lên n8n và bật |
| Lịch chạy trên mạng | Cron job trên Cloudflare, chạy cả khi tắt máy |

**Dự án và cài đặt**

| Lệnh | Tác dụng |
|---|---|
| Bảng trực tiếp Đội AI (`/live-feed`) | Xem luồng suy nghĩ, góp ý giữa chừng và bàn tròn `@vai-trò` |
| Mở FDE Workbench | Quản lý MCP, chạy AI Eval và xem Run Trace |
| Chạy kiểm thử AI (Eval) | Chạy bộ Golden Dataset `.eval.json` trong dự án |
| Xuất tài liệu bàn giao | Tạo `docs/HANDOVER.md` từ cấu trúc dự án |
| Bàn phân vai AI | Phân vai cho Team, Autopilot và Meeting |
| Kiểm tra sau khi áp dụng | Chọn lệnh tự kiểm tra dự án sau khi áp dụng tệp |
| Mở ghi chú dự án | Xem và sửa những điều AI đang nhớ |
| Cài đặt | AI, tài khoản, đội AI và dự án |
| Đổi ngôn ngữ giao diện | Chuyển nhanh giữa Tiếng Việt và English |
| Nhập API key | Khi không dùng tài khoản có sẵn |
| Kiểm tra kết nối AI | Thử API key đang dùng |
| Kiểm tra máy | Máy có đủ công cụ để làm web chưa |
| Màn hình chào mừng | Chọn lại cách làm việc |
| Hướng dẫn | Mở trang hướng dẫn trên website |
| Góp ý | Gửi lỗi hoặc ý tưởng cho T4VN |

### Phím tắt

Trên macOS, `Ctrl+Alt+I` và `Ctrl+Alt+D` đổi thành `Cmd+Alt+I` và `Cmd+Alt+D`.

| Phím | Tác dụng |
|---|---|
| `Ctrl+Alt+I` | Mở thanh Vibecode |
| `Ctrl+Alt+D` | Tự cấu hình debug |
| `F5` | Chạy debug |
| `Ctrl+Shift+P` hoặc `F1` | Mở danh sách lệnh, gõ `Vibecode` để xem lệnh của app |
| `Ctrl+Alt+B` | Hiện / ẩn thanh bên phải |
| `Enter` / `Shift+Enter` | Gửi / xuống dòng trong khung chat |
| `Ctrl+V` | Dán chữ, ảnh hoặc tệp vào ô chat |
| `@` | Nhắc tới tệp hoặc thư mục trong dự án |

## 19. Gặp lỗi thì làm gì

| Hiện tượng | Cách xử lý |
|---|---|
| Studio báo **Chưa đưa lên được** | Bấm **Xem terminal** để đọc lý do. Hay gặp nhất là chưa đăng nhập hoặc tên trang đã có người dùng |
| Studio báo **Thư mục này chưa được tin cậy** | Bấm **Xem lựa chọn**. Chỉ tin cậy thư mục khi bạn biết nó từ đâu ra, vì mở trang là chạy lệnh của dự án trên máy bạn |
| Studio báo **Dự án này cần Node.js** | Bấm **Tải Node.js**, cài xong rồi bấm **Thử lại**. Trang chỉ có HTML thì không cần Node.js |
| Chat báo **Cửa sổ đã đóng khi AI đang làm** | Lượt đó bị ngắt giữa chừng và chưa có thay đổi nào từ nó. Nhắn lại nếu bạn vẫn muốn làm |
| Studio báo **Trang này không cho hiện trong Studio** | Trang tự chặn việc hiện trong khung. Bấm **Mở trong trình duyệt**; bước Kiểm thử vẫn chạy được |
| Kiểm thử báo **Chưa thử được** | Bấm vào để xem lý do. Máy cần có Chrome hoặc Edge |
| `Chưa có API key cho ...` | Bấm **Nhập API key** và chọn đúng nhà cung cấp đang dùng. Nếu máy đã đăng nhập một AI như Claude Code, app sẽ hỏi có dùng AI đó không |
| `Chưa cài ...` | Cài CLI trong **Cài đặt**, rồi bấm **Kiểm tra** |
| Đã cài CLI mà app không thấy | Khởi động lại app. Nếu vẫn không thấy, tìm `vibecode.agents` trong cài đặt chung và điền đường dẫn đầy đủ |
| Ollama không trả lời | Kiểm tra Ollama đang chạy, đúng địa chỉ và tên model, rồi bấm **Thử kết nối** |
| `Đang có 4 cuộc trò chuyện cùng chạy` | Chờ một cuộc xong, hoặc mở nó và bấm **Dừng** |
| `... không trả lời gì` | Gửi lại yêu cầu, hoặc đổi AI ngay trong ô chat |
| Agent hết hạn mức | Chờ hạn mức làm mới, đổi AI, hoặc đặt agent dự phòng |
| `Chưa áp dụng vì bạn vừa sửa...` | Mở **Xem khác biệt** và ghép bằng tay |
| `Hãy lưu hoặc đóng các tệp này trước` | Lưu hoặc đóng file được nêu, rồi hoàn tác lại |
| `Dự án này khá lớn` | Mở thư mục con nhỏ hơn, hoặc bấm **Vẫn sao chép** nếu đủ ổ đĩa |
| UI Check báo chưa kiểm tra | Đọc lý do đi kèm. Nếu app không thấy trình duyệt, điền đường dẫn vào `vibecode.agents.browserPath` trong cài đặt chung |
| Lịch không chạy | Kiểm tra app có mở đúng dự án và máy có ngủ không |
| Trình duyệt không quay lại app khi đăng nhập | Thử đăng nhập lại; kiểm tra phần mềm khác có chiếm cổng `49155` không |

Vẫn chưa được thì báo tại [GitHub Issues](https://github.com/T4VN/VibeCode-Studio/issues). Nhớ xóa key, mật khẩu và thông tin riêng khỏi ảnh hoặc log trước khi đăng, vì trang này công khai.
