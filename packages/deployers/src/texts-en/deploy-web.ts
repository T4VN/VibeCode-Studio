/** Templates, preview, deploy, website rules and the security scan. */
export const DEPLOY_WEB_TEXTS_EN: Readonly<Record<string, string>> = {
  "Hãy xác nhận tin cậy thư mục này trước khi đưa lên mạng.": "Trust this folder before you put it online.",
  "Thư mục này chưa gắn với dự án nào trên Vercel.": "This folder is not linked to a project on Vercel yet.",
  "Trong terminal, hãy chọn tài khoản và dự án của bạn. Chỉ cần làm một lần. Xong thì bấm Đưa lên mạng lại.":
    "Choose your account and project in the terminal. You only do this once. Then click Deploy again.",
  "Chọn dự án trên Vercel": "Choose a Vercel project",
  "Chưa thấy trang web để mở. Dự án cần có index.html, lệnh dev trong package.json, hoặc cloudflare.config.ts.":
    "No website was found to open. The project needs index.html, a dev script in package.json, or cloudflare.config.ts.",
  "Lệnh {0} bị lỗi.": "The command {0} failed.",
  "Máy chủ xem thử đã dừng.": "The preview server has stopped.",
  "Đã mở xem thử: {0}": "Preview opened: {0}",
  "Trang giới thiệu": "Personal or business page",
  "HTML, CSS và JS gọn nhẹ, có giao diện sáng và tối.": "Plain HTML, CSS and JS, in light and dark.",
  "Web app React": "React web app",
  "React, TypeScript và Vite. Cần cài thư viện.": "React, TypeScript and Vite. Needs an install.",
  "Cửa hàng online": "Online shop",
  "Sản phẩm, giỏ hàng và khung các trang chính sách.": "Products, a cart and outlines of the policy pages.",
  "Tạo ứng dụng mới": "Create a new app",
  "Hãy tin cậy thư mục này để tạo \"{0}\".": "Trust this folder to create \"{0}\".",
  "Xem lựa chọn": "Show options",
  "Đã tạo \"{0}\".": "Created \"{0}\".",
  "App đang tạo một dự án khác. Hãy đợi xong rồi thử lại.": "The app is creating another project. Wait until it is done, then try again.",
  "Bật quy tắc cửa hàng": "Turn on shop rules",
  "Chọn nơi lưu dự án": "Choose where to save it",
  "Đặt tên thư mục cho dự án mới": "Name the folder of the new project",
  "Thư mục mới nằm trong {0}": "The new folder goes into {0}",
  "Hãy nhập tên thư mục.": "Enter a folder name.",
  "Đã có thư mục tên này.": "There is already a folder with this name.",
  "Để chạy dự án React, Vite và cài thư viện.": "Runs React and Vite projects and installs libraries.",
  "Để lưu lịch sử thay đổi và đưa web lên GitHub Pages.": "Keeps the history of changes and publishes to GitHub Pages.",
  "Có trong dự án này": "Found in this project",
  "Để chạy thử và đưa web lên Cloudflare. Cần có Node.js trước.": "Runs and publishes websites on Cloudflare. Needs Node.js first.",
  "Để UI Check mở thử trang web.": "Lets UI Check open your website.",
  "Xem thử": "Preview",
  "Hãy mở một thư mục trước khi thiết lập debug.":
    "Open a folder before you set up debugging.",
  "Đã thiết lập cho {0}. Cài thêm trình debug \"{1}\"?":
    "Set up for {0}. Also install the debugger \"{1}\"?",
  "Cài extension":
    "Install extension",
  "Để sau":
    "Later",
  "Tệp .vscode/tasks.json chưa có tác vụ \"{0}\". Hãy thêm tác vụ này, hoặc chạy lệnh thiết lập debug rồi chọn Ghi đè.":
    "The file .vscode/tasks.json has no task \"{0}\". Add this task, or run the debug setup and choose Overwrite.",
  "\n...và {0} chỗ khác":
    "\n...and {0} more {0|place|places}",
  "Dự án có hơn {0} tệp nên chưa quét hết.":
    "The project has more than {0} files, so not all were scanned.",
  "Chưa đọc được các tệp này (quá 5 MB hoặc bị khóa):\n{0}":
    "These files could not be read (over 5 MB or locked):\n{0}",
  "Có thể lộ khóa bí mật nếu đưa lên {0}.":
    "Secret keys may leak if you deploy to {0}.",
  "Chưa quét hết khóa bí mật trước khi đưa lên {0}.":
    "Not everything was scanned for secret keys before deploying to {0}.",
  "Vẫn đưa lên":
    "Deploy anyway",
  "Build bị lỗi nên chưa đưa lên {0}. Xem chi tiết trong terminal.":
    "The build failed, so nothing was deployed to {0}. See the terminal for details.",
  "Build trước khi đưa lên mạng":
    "Build before deploying",
  "Git có sẵn trong app":
    "Git is built into the app",
  "Chưa dùng Git":
    "Not using Git",
  "Nhánh {0}, {1} tệp chưa commit: {2}":
    "Branch {0}, {1} uncommitted {1|file|files}: {2}",
  "Nhánh {0}, không có thay đổi":
    "Branch {0}, no changes",
  "Không đọc được Git":
    "Could not read Git",
  "{0}{1}\n\n> Để AI phân tích và sửa giúp, hãy nhập API key trong **Cài đặt**. Để quét sâu bằng Docker, bấm **Quét sâu bằng Strix** trong tab **Đăng web**.":
    "{0}{1}\n\n> To have AI analyze and fix this, enter an API key in **Settings**. For a deep scan with Docker, click **Deep Strix Scan** in the **Deploy** tab.",
  ' Trong {0}, hãy thêm cloudflare() của "@cloudflare/vite-plugin" vào plugins, hoặc nhờ AI thêm giúp.':
    ' In {0}, add cloudflare() from "@cloudflare/vite-plugin" to plugins, or ask AI to add it.',
  "Đăng web (Live Server, REST Client, YAML)":
    "Deploy (Live Server, REST Client, YAML)",
  "Debug và đăng web":
    "Debug and deploy",
  "Kiểm tra website":
    "Check Website",
  "Đây là loại website nào?":
    "What kind of website is this?",
  "Trang công ty, portfolio hoặc blog":
    "Company site, portfolio or blog",
  "Cửa hàng trực tuyến":
    "Online shop",
  "Công cụ AI":
    "AI tool",
  "Trò chơi trực tuyến":
    "Online game",
  "Cửa hàng có đặt hàng trực tuyến phải thông báo với cơ quan nhà nước trước khi hoạt động (Luật 122/2025/QH15, Điều 14).":
    "An online shop that takes orders must notify the authorities before it starts (Law 122/2025/QH15, Article 14).",
  "Kiểm tra giấy phép hoặc thông báo của trò chơi. Giới hạn giờ chơi cho người dưới 18 tuổi phải được áp dụng cả trên máy chủ.":
    "Check the license or notification of the game. The playing time limit for players under 18 must also be enforced on the server.",
  "Thiếu thẻ <title>.":
    "The <title> tag is missing.",
  "Thẻ <title> dài {0} ký tự. Kết quả tìm kiếm có thể cắt sau khoảng 60 ký tự.":
    "The <title> tag has {0} {0|character|characters}. Search results may cut it after about 60 characters.",
  "Thiếu thẻ mô tả (meta description).":
    "The meta description is missing.",
  "Thẻ mô tả dài {0} ký tự. Nên từ 70 đến 160.":
    "The meta description has {0} {0|character|characters}. 70 to 160 is best.",
  "Thẻ <html> chưa có thuộc tính lang.":
    "The <html> tag has no lang attribute.",
  "Thiếu thẻ viewport nên trang không vừa màn hình điện thoại.":
    "The viewport tag is missing, so the page does not fit phone screens.",
  "Trang có {0} thẻ <h1>. Chỉ nên có đúng một.":
    "The page has {0} <h1> tags. It should have exactly one.",
  "Thiếu liên kết canonical.":
    "The canonical link is missing.",
  "{0} ảnh chưa có width và height nên trang bị giật khi tải.":
    "{0} {0|image has|images have} no width and height, so the page jumps while loading.",
  "{0} ảnh chưa có chữ mô tả (alt).":
    "{0} {0|image has|images have} no description (alt).",
  "{0} script trong <head> làm trang tải chậm. Hãy thêm defer hoặc async.":
    "{0} {0|script|scripts} in <head> {0|slows|slow} down loading. Add defer or async.",
  "chính sách giá":
    "prices",
  "chính sách thanh toán":
    "payment",
  "chính sách giao hàng":
    "delivery",
  "chính sách đổi trả và hoàn tiền":
    "returns and refunds",
  "cách gửi khiếu nại":
    "how to send a complaint",
  "Trang chủ chưa có JSON-LD.":
    "The home page has no JSON-LD.",
  "Không thấy trang điều khoản.":
    "No terms page found.",
  "Không thấy /{0}.{1}.":
    "/{0}.{1} not found.",
  "Thiếu cảnh báo sức khỏe khi chơi quá 180 phút một ngày (Nghị định 147/2024/NĐ-CP).":
    "The health warning about playing more than 180 minutes a day is missing (Decree 147/2024/NĐ-CP).",
  "Thiếu nhãn độ tuổi 00+, 12+, 16+ hoặc 18+ (Nghị định 147/2024/NĐ-CP).":
    "The age rating 00+, 12+, 16+ or 18+ is missing (Decree 147/2024/NĐ-CP).",
  "Việt Nam và quốc tế":
    "Vietnam and other countries",
  "Chỉ Việt Nam":
    "Vietnam only",
  "Chỉ quốc tế":
    "Other countries only",
  "Luật 91/2025/QH15":
    "Law 91/2025/QH15",
  "Luật 122/2025/QH15, Điều 11":
    "Law 122/2025/QH15, Article 11",
  "Luật 134/2025/QH15":
    "Law 134/2025/QH15",
  "Đạo luật AI của EU, Điều 50":
    "EU AI Act, Article 50",
  "GDPR, chính sách của Google với khách châu Âu":
    "GDPR, Google's policy for visitors in Europe",
  "Nội dung các trang chính sách phải đúng với cách website thực sự thu thập và dùng dữ liệu. App không đọc hiểu được điều này.":
    "The policy pages must match how the website really collects and uses data. The app cannot judge this.",
  "Mỗi nước có luật riêng. Ví dụ Đức yêu cầu trang thông tin chủ website (Impressum), và doanh nghiệp ngoài EU có thể phải có người đại diện tại EU theo GDPR.":
    "Each country has its own laws. For example, Germany requires a page about the site owner (Impressum), and a business outside the EU may need a representative in the EU under GDPR.",
  "Luật CCPA của California chỉ áp dụng cho doanh nghiệp đạt các ngưỡng về doanh thu hoặc lượng dữ liệu. Hãy kiểm tra bạn có thuộc diện này không.":
    "California's CCPA only covers businesses above certain revenue or data limits. Check whether it covers you.",
  "Bán cho khách EU: kiểm tra nghĩa vụ thuế VAT và nút rút khỏi hợp đồng có chạy thật. Doanh nghiệp dịch vụ siêu nhỏ (dưới 10 người và doanh thu hoặc tổng tài sản không quá 2 triệu euro) được miễn yêu cầu tiếp cận của Chỉ thị 2019/882.":
    "Selling to customers in the EU: check your VAT duties and that the withdrawal button really works. Very small service businesses (fewer than 10 people, and turnover or total assets of at most 2 million euros) are exempt from the accessibility requirements of Directive 2019/882.",
  "Trò chơi có người chơi dưới 13 tuổi ở Mỹ phải có sự đồng ý của cha mẹ trước khi thu thập dữ liệu (COPPA).":
    "A game with players under 13 in the United States needs a parent's consent before it collects their data (COPPA).",
  "Ô đồng ý đã được đánh dấu sẵn. Người dùng phải tự đánh dấu{0}.":
    "The consent box is already checked. Users must check it themselves{0}.",
  "Có biểu mẫu dường như thu thập dữ liệu cá nhân mà không có ô đồng ý{0}.":
    "A form seems to collect personal data without a consent box{0}.",
  "Không thấy trang chính sách quyền riêng tư{0}.":
    "No privacy policy page found{0}.",
  "Không thấy chính sách cookie. Có thể viết thành trang riêng hoặc một mục trong trang quyền riêng tư.":
    "No cookie policy found. It can be its own page or a part of the privacy page.",
  "Không thấy phần miễn trừ trách nhiệm. Có thể viết thành trang riêng hoặc một mục trong trang điều khoản.":
    "No disclaimer found. It can be its own page or a part of the terms page.",
  "Không thấy trang liên hệ. Người dùng và Google cần biết cách liên hệ với bạn.":
    "No contact page found. Users and Google need to know how to reach you.",
  "Không thấy trang giới thiệu. Google khuyên cho biết ai đứng sau website.":
    "No about page found. Google advises showing who is behind the website.",
  "Không thấy /.well-known/security.txt, nơi người khác biết cách báo lỗ hổng bảo mật cho bạn.":
    "/.well-known/security.txt not found. It tells people how to report a security problem to you.",
  "Có mã theo dõi hoặc quảng cáo nhưng không thấy bảng xin đồng ý cookie{0}.":
    "There is tracking or ad code, but no cookie consent banner was found{0}.",
  "Không thấy trang về {0}{1}.":
    "No page found about {0}{1}.",
  "Bán cho khách EU cần có nút rút khỏi hợp đồng (Chỉ thị 2011/83/EU, Điều 11a).":
    "Selling to customers in the EU needs a button to withdraw from the contract (Directive 2011/83/EU, Article 11a).",
  "Bán cho khách EU cần có tuyên bố về khả năng tiếp cận (Chỉ thị 2019/882).":
    "Selling to customers in the EU needs an accessibility statement (Directive 2019/882).",
  "Chưa có nhãn cho biết đang dùng AI{0}, ví dụ '{1}'.":
    "There is no label that says AI is used{0}, for example '{1}'.",
  "Không thấy phân loại độ tuổi quốc tế, ví dụ IARC, PEGI hoặc ESRB.":
    "No international age rating found, for example IARC, PEGI or ESRB.",
  "**Kiểm tra website: {0}, khách truy cập: {1}.** Đã đọc {2} trang HTML, không gọi AI.":
    "**Website check: {0}, visitors: {1}.** Read {2} {2|HTML page|HTML pages}, no AI used.",
  "luật Việt Nam ngày {0}":
    "Vietnamese law on {0}",
  "quy định quốc tế ngày {0}":
    "international rules on {0}",
  "App chỉ tìm các thiếu sót thường gặp, đây không phải tư vấn pháp lý. Lần rà soát gần nhất: {0}.":
    "The app only looks for common gaps. This is not legal advice. Last reviewed: {0}.",
  "Sửa các vấn đề sau của website. Không tự bịa thông tin về chủ website như tên, địa chỉ, mã số thuế, giấy phép hay cách xử lý dữ liệu: hãy để chỗ trống có đánh dấu rõ và liệt kê những gì tôi cần điền.\n{0}":
    "Fix these problems on the website. Do not make up facts about the owner such as a name, address, tax code, license or data practices: leave clearly marked blanks and list what I need to fill in.\n{0}",
  "Có khóa bí mật trong {0}":
    "Secret key in {0}",
  "- và {0} mục khác":
    "- and {0} more",
  "Không thấy trang HTML hoàn chỉnh. Trang do framework dựng chỉ được kiểm tra theo tên tệp.":
    "No complete HTML page found. Pages built by a framework are only checked by file name.",
  "Dự án lớn nên app chưa đọc hết tệp, vài kết quả có thể chưa đúng.":
    "The project is big, so the app did not read every file. Some results may be wrong.",
  "Không phát hiện vấn đề nào.":
    "No problems found.",
  "Cần sửa":
    "To fix",
  "Gợi ý":
    "Suggestions",
  "**Bạn cần tự xác nhận:**\n{0}":
    "**Confirm these yourself:**\n{0}",
  "Gán trực tiếp .innerHTML dễ dẫn tới thực thi mã độc DOM XSS nếu dữ liệu chưa escape.":
    "Setting .innerHTML directly can lead to DOM XSS when the data is not escaped.",
  "Dùng textContent hoặc hàm escapeHtml() trước khi chèn dữ liệu động.":
    "Use textContent or escapeHtml() before inserting dynamic data.",
  "Chèn HTML thô (dangerouslySetInnerHTML, v-html, {@html}) dễ dẫn tới DOM XSS nếu dữ liệu đến từ người dùng.":
    "Inserting raw HTML (dangerouslySetInnerHTML, v-html, {@html}) can lead to DOM XSS when the data comes from users.",
  "Hiện dữ liệu dạng chữ thường, hoặc lọc HTML bằng DOMPurify trước khi chèn.":
    "Show the data as plain text, or clean the HTML with DOMPurify first.",
  "Hãy xác nhận tin cậy thư mục này trước khi chạy lệnh Cloudflare.":
    "Confirm that you trust this folder before you run Cloudflare commands.",
  "Máy chưa có công cụ cf của Cloudflare. Cài bây giờ?":
    "Cloudflare's cf tool is not on this computer. Install it now?",
  "App sẽ cài công cụ chính thức của Cloudflare bằng lệnh:\n\n{0}\n\nCài xong, hãy bấm lại nút vừa rồi.":
    "The app will install Cloudflare's official tool with this command:\n\n{0}\n\nWhen it is done, click the same button again.",
  "Sử dụng eval() / new Function() / document.write() mở bề mặt tấn công thực thi mã tùy ý.":
    "eval() / new Function() / document.write() can let an attacker run any code.",
  "Thay bằng JSON.parse() hoặc thao tác DOM chuẩn an toàn.":
    "Use JSON.parse() or safe standard DOM calls instead.",
  "Liên kết javascript: URI có thể bị lợi dụng để kích hoạt XSS.":
    "A javascript: URI link can be abused to trigger XSS.",
  "Dùng button hoặc addEventListener thay cho href='javascript:...'.":
    "Use a button or addEventListener instead of href='javascript:...'.",
  "Nối chuỗi trực tiếp ${...} vào câu lệnh SQL/D1 tạo lỗ hổng SQL Injection.":
    "Joining ${...} straight into an SQL/D1 statement allows SQL Injection.",
  "Luôn dùng tham số dấu hỏi (?) kèm .bind(...) trên Cloudflare D1.":
    "Always use question mark parameters (?) with .bind(...) on Cloudflare D1.",
  "Thẻ mở tab mới target='_blank' thiếu rel='noopener' có thể lộ window.opener.":
    "A target='_blank' link without rel='noopener' can expose window.opener.",
  "Thêm rel='noopener noreferrer' vào mọi thẻ <a target='_blank'>.":
    "Add rel='noopener noreferrer' to every <a target='_blank'> tag.",
  "Truy cập __proto__ / constructor.prototype có nguy cơ gây Prototype Pollution.":
    "Accessing __proto__ / constructor.prototype can cause Prototype Pollution.",
  "Dùng Object.create(null), Map hoặc kiểm tra Object.hasOwn().":
    "Use Object.create(null), Map, or check with Object.hasOwn().",
  "Nhúng script/iframe qua giao thức HTTP không mã hóa (Mixed Content).":
    "A script/iframe is loaded over unencrypted HTTP (Mixed Content).",
  "Chuyển toàn bộ nguồn tài nguyên ngoài sang HTTPS.":
    "Load every external resource over HTTPS.",
  "Phát hiện API Key / Token / Private Key cứng nằm trong mã nguồn.":
    "An API Key / Token / Private Key is written in the source code.",
  "Xóa ngay khỏi mã nguồn, xoay vòng khóa mới và chuyển vào .dev.vars / cf workers secrets.":
    "Remove it from the source code now, create a new key and keep it in .dev.vars / cf workers secrets.",
  "Không có khóa bí mật trong code (CWE-798)":
    "No secret keys in the code (CWE-798)",
  "Không có chỗ chèn mã nguy hiểm (CWE-79 / CWE-95)":
    "No dangerous code injection points (CWE-79 / CWE-95)",
  "Không nối chuỗi vào câu lệnh SQL / D1 (CWE-89)":
    "No text joined into SQL / D1 statements (CWE-89)",
  "Không có dấu hiệu Prototype Pollution (CWE-1321)":
    "No signs of Prototype Pollution (CWE-1321)",
  "### Kiểm tra bảo mật: {0} ({1}/100)":
    "### Security check: {0} ({1}/100)",
  "Đã quét độc lập **{0} tệp** (trên máy, không gọi AI):":
    "Scanned **{0} {0|file|files}** (on this computer, no AI used):",
  "- **Kết quả:** Không phát hiện mẫu lỗ hổng tĩnh nguy hiểm nào.":
    "- **Result:** No dangerous static patterns found.",
  "Phát hiện **{0} điểm rủi ro** cần xử lý:":
    "Found **{0} {0|risk|risks}** to handle:",
  "Khắc phục":
    "Fix",
  "phút":
    "minute",
  "giờ":
    "hour",
  "ngày trong tháng":
    "day of month",
  "thứ":
    "weekday",
  "Không hiểu \"{0}\". Dùng được: {1}.":
    "\"{0}\" is not known. You can use: {1}.",
  "Lịch cần đúng 5 phần: phút, giờ, ngày, tháng, thứ. Ví dụ \"0 1 * * *\".":
    "A schedule needs exactly 5 parts: minute, hour, day, month, weekday. Example \"0 1 * * *\".",
  "Phần {0} \"{1}\" không đúng, giá trị cần từ {2} đến {3}.":
    "The {0} part \"{1}\" is not valid, it must be from {2} to {3}.",
  "Phần thứ \"{0}\" không có ngày nào. Dùng 0 cho Chủ Nhật.":
    "The weekday part \"{0}\" has no day in it. Use 0 for Sunday.",
  "GitHub Actions chỉ chạy lịch cách nhau từ 5 phút trở lên. Hãy chọn lịch thưa hơn.":
    "GitHub Actions only runs schedules at least 5 minutes apart. Choose a less frequent schedule.",
  "{0}: có {1}":
    "{0}: contains {1}",
  "Câu hỏi":
    "Questions",
  "Vắng: {0}":
    "Absent: {0}",
  "RAG Chatbot tài liệu nội bộ":
    "Internal Docs RAG Chatbot",
  "Giao diện hỏi đáp, tài liệu mẫu và bộ kiểm thử Golden Dataset sẵn sàng.":
    "Q&A interface, sample docs, and a ready-to-run Golden Dataset eval.",
  "Tự động hóa Hybrid (0-token)":
    "Hybrid Automation (0-token)",
  "Form nhận đơn, Cloudflare Worker webhook và mẫu quy trình n8n.":
    "Intake form, Cloudflare Worker webhook, and sample n8n workflow.",
  "Cổng vận hành nội bộ (Ops Portal)":
    "Internal Ops Portal",
  "Bảng điều khiển nội bộ, dữ liệu mẫu và bài kiểm thử Eval cục bộ.":
    "Internal ops dashboard, sample data, and local Eval checks.",
  "Lịch nội dung & phân công nhóm":
    "Team Content Planner",
  "Bảng kế hoạch bài viết 4 cột, lưu trên Cloudflare D1 + đồng bộ n8n.":
    "4-column editorial board backed by Cloudflare D1 + n8n sync.",
  "Bảng chốt thiết kế & phương án":
    "Design & Decision Mood Board",
  "So sánh phương án, bình chọn và khóa quyết định của nhóm trên Cloudflare D1.":
    "Compare options, vote, and lock team decisions on Cloudflare D1.",
  "Trang sự kiện & gom câu hỏi Q&A":
    "Team Event & Live Q&A Hub",
  "Đăng ký tham dự, bình chọn câu hỏi trực tiếp trên Cloudflare D1 và đồng bộ n8n.":
    "Event RSVPs and live question voting on Cloudflare D1 with n8n sync.",
  "Mẫu cơ bản":
    "Starter templates",
  "Không gian nhóm tự chủ":
    "Self-hosted team spaces",
  "Mẫu thực chiến FDE":
    "FDE production templates",
  "Không gian nhóm tự chủ (Cloudflare + D1)":
    "Self-hosted team spaces (Cloudflare + D1)",
};
