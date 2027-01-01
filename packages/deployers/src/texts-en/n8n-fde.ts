/** n8n, schedules, MCP, evals, run traces and the handover file. */
export const N8N_FDE_TEXTS_EN: Readonly<Record<string, string>> = {
  "Cài":
    "Install",
  "{0}; Write-Host ''; Write-Host 'Xong! Nhấn Enter để đóng và cập nhật Vibecode...'; Read-Host; exit":
    "{0}; Write-Host ''; Write-Host 'Done! Press Enter to close and refresh Vibecode...'; Read-Host; exit",
  "{0}; echo ''; read -r -p 'Xong! Nhấn Enter để đóng và cập nhật Vibecode...'; exit":
    "{0}; echo ''; read -r -p 'Done! Press Enter to close and refresh Vibecode...'; exit",
  "Chạy":
    "Run",
  "Không áp dụng được các thay đổi.":
    "Could not apply the changes.",
  "Ghi chú":
    "Note",
  "Chưa mở được trang: {0}": "The page did not open: {0}",
  "Lệnh báo lỗi (mã {0}): {1}": "Command failed (code {0}): {1}",
  "Thư mục gốc":
    "Root folder",
  "Mở thư mục":
    "Open Folder",
  "Mẫu \"{0}\": {1} Đọc README.md trong thư mục đó để đặt khóa và đưa lên mạng.":
    "Template \"{0}\": {1} Read README.md in that folder to set the keys and deploy.",
  "Chỉnh mẫu lịch: {0}":
    "Customize the schedule template: {0}",
  "Tạo lịch chạy ({0}): {1}":
    "Create a schedule ({0}): {1}",
  "Lịch cho {0}: {1}":
    "Schedule for {0}: {1}",
  "Chạy thử lịch nào?":
    "Which schedule do you want to try?",
  "Vibecode chạy thử lịch":
    "Vibecode: try schedule",
  "Đang mở máy chủ chạy thử trong terminal. Khi terminal hiện địa chỉ localhost, mở địa chỉ đó thêm /cdn-cgi/local/scheduled để chạy lịch ngay một lần.":
    "Opening the test server in the terminal. When it shows a localhost address, open that address with /cdn-cgi/local/scheduled at the end to run the schedule once now.",
  "Đưa lịch nào lên mạng?":
    "Which schedule do you want to deploy?",
  "Vibecode đưa lịch lên mạng":
    "Vibecode: deploy schedule",
  "Mở thư mục dự án để thêm lịch chạy.":
    "Open a project folder to add a schedule.",
  "Dự án chưa có lịch nào. Chọn một mẫu bên dưới để bắt đầu.":
    "The project has no schedule yet. Pick a template below to start.",
  "Lịch trong dự án (giờ UTC):":
    "Schedules in this project (UTC):",
  "Chạy thử":
    "Try it",
  "Đưa lên mạng":
    "Deploy",
  "Chạy tự động theo lịch":
    "Scheduled Jobs",
  "Công việc chạy đúng giờ trên Cloudflare, cả khi bạn tắt máy. Gói miễn phí có giới hạn lượt chạy.":
    "Jobs run on time on Cloudflare, even when your computer is off. The free plan has a limit on runs.",
  "Mẫu có sẵn":
    "Ready-made templates",
  "Tự tạo lịch của bạn":
    "Create your own schedule",
  "Chạy khi nào":
    "When to run",
  "Mỗi 15 phút":
    "Every 15 minutes",
  "Mỗi giờ":
    "Every hour",
  "8:00 sáng mỗi ngày (giờ Việt Nam)":
    "8:00 every morning (Vietnam time)",
  "7:00 sáng mỗi ngày (giờ Việt Nam)":
    "7:00 every morning (Vietnam time)",
  "Biểu thức cron (giờ UTC, chậm hơn Việt Nam 7 tiếng; 0 là Chủ Nhật)":
    "Cron expression (UTC, 7 hours behind Vietnam; 0 is Sunday)",
  "Việc cần làm":
    "What to do",
  "Ví dụ: lấy tỷ giá, nhờ AI tóm tắt rồi lưu lại":
    "Example: get the exchange rate, have AI summarize it, then save it",
  "Nhờ AI tạo":
    "Create with AI",
  "Chỉ xuất tệp lịch, không dùng AI":
    "Only export the schedule file, without AI",
  "Dùng lịch và mô tả ở trên cho nền tảng bạn chọn.":
    "Uses the schedule and description above for the platform you choose.",
  "Nền tảng":
    "Platform",
  "Vercel (mỗi ngày một lần)":
    "Vercel (once a day)",
  "Xuất tệp lịch":
    "Export schedule file",
  "Lịch:":
    "Schedule:",
  "Thêm vào dự án":
    "Add to project",
  "Nhờ AI chỉnh":
    "Customize with AI",
  "Hãy nhập địa chỉ n8n.":
    "Enter the n8n address.",
  "Địa chỉ n8n không đúng.":
    "The n8n address is not valid.",
  "Địa chỉ n8n không được có phần sau dấu ? hoặc #.":
    "The n8n address must not have anything after ? or #.",
  "Địa chỉ n8n trên mạng phải bắt đầu bằng https://. Chỉ localhost được dùng http://.":
    "An n8n address on the network must start with https://. Only localhost may use http://.",
  "Địa chỉ n8n phải bắt đầu bằng https:// hoặc http://localhost.":
    "The n8n address must start with https:// or http://localhost.",
  "n8n không nhận API key này. Hãy tạo key mới trong n8n rồi nhập lại.":
    "n8n did not accept this API key. Create a new key in n8n and enter it again.",
  "Chưa bật được: bước {0} cần tài khoản đăng nhập. Hãy bấm Mở n8n, chọn tài khoản cho bước đó rồi bật lại.":
    "Not turned on yet: the step {0} needs an account to sign in with. Click Open n8n, choose an account for that step, then turn it on again.",
  "Tệp quy trình không phải JSON hợp lệ.":
    "The workflow file is not valid JSON.",
  "Tệp quy trình phải là một đối tượng JSON.":
    "The workflow file must be a JSON object.",
  "Tệp quy trình thiếu danh sách nodes.":
    "The workflow file has no list of nodes.",
  "Tệp quy trình thiếu phần connections.":
    "The workflow file has no connections.",
  "Địa chỉ n8n chuyển hướng sang nơi khác nên app không gửi API key. Hãy nhập đúng địa chỉ cuối cùng.":
    "The n8n address redirects somewhere else, so the app did not send the API key. Enter the final address.",
  "n8n chưa trả lời sau {0} giây. Hãy kiểm tra n8n rồi thử lại.":
    "n8n has not answered after {0} seconds. Check n8n, then try again.",
  "n8n chưa trả lời sau {0} giây, nhưng có thể đã nhận thay đổi. Hãy xem lại trên n8n trước khi thử lại.":
    "n8n has not answered after {0} seconds, but may have received the change. Check it in n8n before you try again.",
  "n8n báo lỗi HTTP {0}: {1}":
    "n8n reported HTTP {0}: {1}",
  "n8n trả về dữ liệu không đúng dạng.":
    "n8n returned data in the wrong format.",
  "Viết và đăng bài":
    "Write and publish posts",
  "Theo dõi giá vàng":
    "Track the gold price",
  "Tổng hợp tin mới":
    "News digest",
  "n8n đang chạy tại {0}.":
    "n8n is running at {0}.",
  "Mở n8n":
    "Open n8n",
  "Địa chỉ hoặc API key đã đổi. Hãy tải lại danh sách quy trình.":
    "The address or API key changed. Load the workflow list again.",
  "{0} Chưa tải lại được danh sách quy trình.":
    "{0} Could not reload the workflow list.",
  "Hãy nhập API key cho địa chỉ n8n này trước.":
    "Enter the API key for this n8n address first.",
  "Đã kết nối, có {0} quy trình.":
    "Connected, {0} {0|workflow|workflows}.",
  "Đã lưu địa chỉ {0}.":
    "Saved the address {0}.",
  "Đã lưu địa chỉ {0}. Hãy nhập API key của địa chỉ này.":
    "Saved the address {0}. Now enter the API key of this address.",
  "Nhập API key của {0}. Key được lưu trong kho khóa của hệ điều hành và chỉ gửi tới địa chỉ này. Để trống để xóa.":
    "Enter the API key of {0}. It is kept in the key store of the operating system and only sent to this address. Leave empty to delete it.",
  "Đã lưu API key.":
    "Saved the API key.",
  "Đã xóa API key.":
    "Deleted the API key.",
  "Đang kiểm tra máy của bạn…":
    "Checking your computer…",
  "Máy đã cài n8n {0}.":
    "n8n {0} is installed.",
  "Máy có Node.js {0}, chưa cài n8n.":
    "Node.js {0} is installed, n8n is not.",
  "Máy có Docker.":
    "Docker is installed.",
  "Máy chưa có Node.js {0} trở lên hoặc Docker.":
    "This computer has no Node.js {0} or newer, and no Docker.",
  "Cài Node.js?":
    "Install Node.js?",
  "App sẽ chạy lệnh này trong terminal:\n\n{0}\n\nCài xong, nếu app chưa nhận ra Node.js thì hãy mở lại Vibecode.":
    "The app will run this command in the terminal:\n\n{0}\n\nIf the app does not see Node.js afterwards, reopen Vibecode.",
  "Tải từ nodejs.org":
    "Download from nodejs.org",
  "Cài Node.js LTS":
    "Install Node.js LTS",
  "Đang cài Node.js trong terminal…":
    "Installing Node.js in the terminal…",
  "Cài hoặc cập nhật n8n?":
    "Install or update n8n?",
  "App sẽ tải bản n8n chính thức về máy bằng lệnh:\n\n{0}":
    "The app will download the official n8n with this command:\n\n{0}",
  "Đang cài n8n trong terminal…":
    "Installing n8n in the terminal…",
  "Đang mở n8n tại {0}…":
    "Opening n8n at {0}…",
  "Container vibecode-n8n cần tạo lại, nhưng dữ liệu của nó không nằm trong volume vibecode_n8n_data nên app không xóa. Hãy xuất quy trình ra tệp, tự xóa container rồi thử lại.":
    "The container vibecode-n8n must be created again, but its data is not in the volume vibecode_n8n_data, so the app does not delete it. Export the workflows to files, delete the container yourself, then try again.",
  "Container cũ {0}, nên app sẽ xóa và tạo lại nó. Dữ liệu trong volume giữ nguyên. ":
    "The old container {0}, so the app will delete it and create it again. The data in the volume stays. ",
  "cho cả mạng truy cập":
    "is open to the whole network",
  "dùng cổng {0}":
    "uses port {0}",
  "Chạy n8n bằng Docker?":
    "Run n8n with Docker?",
  "{0}n8n sẽ chạy nền ở cổng {1}, chỉ máy này mở được, cho tới khi bạn dừng. Dữ liệu nằm trong volume vibecode_n8n_data. Lệnh sẽ chạy:\n\n{2}":
    "{0}n8n will run in the background on port {1}, only this computer can open it, until you stop it. The data is in the volume vibecode_n8n_data. The command:\n\n{2}",
  "Đang mở n8n bằng Docker…":
    "Opening n8n with Docker…",
  "Dừng n8n (Docker)":
    "Stop n8n (Docker)",
  "Đang dừng n8n trong Docker…":
    "Stopping n8n in Docker…",
  "Tạo quy trình n8n: {0}":
    "Create an n8n workflow: {0}",
  "Hãy nhập API key cho địa chỉ n8n này trước khi đưa quy trình lên.":
    "Enter the API key for this n8n address before you upload a workflow.",
  "Đã đưa \"{0}\" lên n8n.":
    "Uploaded \"{0}\" to n8n.",
  "Đã tắt quy trình.":
    "Workflow turned off.",
  "Đã bật quy trình.":
    "Workflow turned on.",
  "n8n trên máy này":
    "n8n on this computer",
  "Kiểm tra lại":
    "Check again",
  "Đang chạy":
    "Running",
  "Địa chỉ:":
    "Address:",
  "Máy khác trong mạng cũng mở được n8n này. Hãy tạo lại để chỉ máy này dùng, dữ liệu vẫn giữ.":
    "Other computers in the network can open this n8n too. Create it again so that only this computer can. The data stays.",
  "Tạo lại cho an toàn":
    "Create again, safely",
  "Dừng Docker":
    "Stop Docker",
  "Chạy nền bằng Docker":
    "Run in the background with Docker",
  "Cần Node.js":
    "You need Node.js",
  "trở lên hoặc Docker để chạy n8n.":
    "or newer, or Docker, to run n8n.",
  "Cài Node.js":
    "Install Node.js",
  " Máy đang có {0}.":
    " This computer has {0}.",
  "Đã có Node.js, chưa cài n8n.":
    "Node.js is installed, n8n is not.",
  "Cài n8n":
    "Install n8n",
  "Chạy thử, không cài":
    "Try without installing",
  "Đã cài n8n":
    "n8n is installed",
  ", chưa chạy.":
    ", not running.",
  "Chạy n8n":
    "Run n8n",
  "Cập nhật":
    "Update",
  "Đã có Docker, có thể chạy n8n ngay.":
    "Docker is installed, so n8n can run right away.",
  "Mở thư mục dự án để tạo và lưu quy trình.":
    "Open a project folder to create and save workflows.",
  "<div class=\"vb-muted\">Chưa có quy trình nào.</div>":
    "<div class=\"vb-muted\">No workflows yet.</div>",
  "Mở":
    "Open",
  "Đưa lên n8n":
    "Upload to n8n",
  "Nhập API key, rồi bấm":
    "Enter the API key, then click",
  "Tải danh sách":
    "Load list",
  "Đang bật":
    "On",
  "Đang tắt":
    "Off",
  "Tắt":
    "Turn off",
  "Bật":
    "Turn on",
  "Tạo quy trình bằng AI":
    "Create a workflow with AI",
  "Mô tả việc cần tự động, hoặc chọn một mẫu. AI tạo tệp quy trình trong dự án để bạn xem trước.":
    "Describe what to automate, or pick a sample. The AI creates the workflow file in your project for you to review first.",
  "Việc cần tự động":
    "What to automate",
  "Ví dụ: có đơn hàng mới thì nhắn Telegram cho tôi":
    "Example: message me on Telegram when there is a new order",
  "Tạo quy trình":
    "Create workflow",
  "Quy trình trong dự án":
    "Workflows in this project",
  "Kết nối n8n":
    "Connect n8n",
  "Địa chỉ n8n":
    "n8n address",
  "Lưu":
    "Save",
  "Lấy API key":
    "Get an API key",
  "Quy trình trên n8n":
    "Workflows on n8n",
  "Đổi API key":
    "Change API key",
  "Nhập API key":
    "Enter API key",
  "Hãy mở một thư mục trước.":
    "Open a folder first.",
  "Đã chặn đường dẫn không an toàn: \"{0}\"":
    "Blocked an unsafe path: \"{0}\"",
  "Ghi đè":
    "Overwrite",
  "Chưa lưu được {0}. Hãy lưu tệp này rồi thử lại.":
    "Could not save {0}. Save this file, then try again.",
  "Hãy xác nhận tin cậy thư mục này trước khi cho AI chạy.":
    "Confirm that you trust this folder before letting an AI run.",
  "Viết bài SEO mỗi ngày":
    "Write an SEO post every day",
  "Mỗi giờ lấy giá vàng, nhờ AI tóm tắt xu hướng rồi lưu vào D1.":
    "Gets the gold price every hour, has AI summarize the trend and saves it to D1.",
  "8:00 sáng giờ Việt Nam, AI viết bài và tạo ảnh, rồi lưu bản nháp để bạn duyệt.":
    "At 8:00 in the morning, Vietnam time, AI writes a post, makes a picture and saves a draft for you to review.",
  "Mỗi 3 giờ lấy tin mới, bỏ tin trùng rồi gửi qua Telegram hoặc Discord.":
    "Gets news every 3 hours, removes duplicates and sends it to Telegram or Discord.",
  "# {0}\n\nChạy các lệnh dưới đây trong thư mục này. Nếu gõ `cf` mà máy báo chưa có, hãy cài một lần bằng `npm install -g cf`. Bước 3 cũng có thể bấm **Chạy thử** trong khung **Cloudflare Cron** của app. Lần đưa lên mạng đầu tiên hãy dùng lệnh ở bước 5, vì nút **Đưa lên mạng** không gửi kèm tệp `.env`.\n\n1. Cài thư viện: `npm install`\n2. Tạo tệp `.env` với các giá trị sau. Tệp này chỉ nằm trên máy bạn, đừng đưa lên Git:\n\n   ```text\n{1}\n   ```\n\n3. Chạy thử: `cf dev`, rồi mở địa chỉ nó hiện ra, thêm `/cdn-cgi/local/scheduled` ở cuối.\n4. Đăng nhập Cloudflare: `cf auth login`\n5. Đưa lên mạng kèm các giá trị bí mật: `cf deploy --secrets-file .env`\n{2}":
    "# {0}\n\nRun the commands below in this folder. If `cf` is not found in your terminal, install it once with `npm install -g cf`. For step 3 you can also click **Try it** in the app's **Cloudflare Cron** panel. Use the command of step 5 the first time you go online, because the **Deploy** button does not send the `.env` file.\n\n1. Install the libraries: `npm install`\n2. Create the file `.env` with these values. It stays on your computer, do not put it in Git:\n\n   ```text\n{1}\n   ```\n\n3. Try it: `cf dev`, then open the address it shows with `/cdn-cgi/local/scheduled` at the end.\n4. Sign in to Cloudflare: `cf auth login`\n5. Deploy with the secret values: `cf deploy --secrets-file .env`\n{2}",
  "Muốn nhận tin qua Telegram hoặc Discord: thêm `NOTIFY_WEBHOOK_URL=` vào `.env`, rồi bỏ dấu `//` trước dòng `NOTIFY_WEBHOOK_URL` trong `cloudflare.config.ts`.":
    "To get news on Telegram or Discord: add `NOTIFY_WEBHOOK_URL=` to `.env`, then remove the `//` before the `NOTIFY_WEBHOOK_URL` line in `cloudflare.config.ts`.",
  "Với Discord, dán địa chỉ webhook của kênh. Với Telegram, dùng":
    "For Discord, paste the webhook address of the channel. For Telegram, use `https://api.telegram.org/bot<TOKEN>/sendMessage?chat_id=<ID>`.",
  "Kích hoạt":
    "Trigger",
  "Điều kiện":
    "Logic",
  "Cấu hình":
    "Settings",
  "Hành động":
    "Action",
  "Mở quy trình trên n8n":
    "Open workflow in n8n",
  "Mở JSON để sửa":
    "Open JSON to fix",
  "Loại bước":
    "Step type",
  "Mã node":
    "Node type",
  "Tài khoản cần chọn":
    "Required credentials",
  "Tham số":
    "Parameters",
  "Không có":
    "None",
  "{0} bước":
    "{0} {0|step|steps}",
  "{0} kết nối":
    "{0} {0|connection|connections}",
  "Cần {0} tài khoản":
    "Needs {0} {0|credential|credentials}",
  "Xem JSON":
    "View JSON",
  "Thu nhỏ":
    "Zoom out",
  "Phóng to":
    "Zoom in",
  "Vừa khung":
    "Fit to view",
  "Đóng":
    "Close",
  "Sơ đồ: {0}":
    "Diagram: {0}",
  "Mở ngoài trình duyệt":
    "Open in external browser",
  "n8n chưa chạy tại {0}. Hãy khởi động n8n ở mục Kết nối n8n trước rồi bấm Mở n8n.":
    "n8n is not running at {0}. Start n8n under Connect n8n first, then click Open n8n.",
  "Đã mở n8n trong khung bên phải ({0}).":
    "Opened n8n in the right pane ({0}).",
  "Sơ đồ":
    "Diagram",
  "Hãy mở một tệp .n8n.json trước để xem sơ đồ.":
    "Open a .n8n.json file first to preview the workflow.",
  "Lần chạy gần nhất trên n8n bị lỗi.":
    "The latest n8n execution failed.",
  "Mở trang tài khoản trên n8n":
    "Open credentials page in n8n",
  "Cập nhật n8n":
    "Update on n8n",
  "Sửa lỗi AI":
    "AI Fix",
  "Đã cập nhật \"{0}\" trên n8n.":
    "Updated \"{0}\" on n8n.",
  "Báo giá BTC / Vàng → Telegram":
    "BTC / Gold Alerts → Telegram",
  "Đơn hàng Form → Sheets + Telegram":
    "Order Form → Sheets + Telegram",
  "Chatbot AI trên n8n":
    "AI Chatbot on n8n",
  "Không lưu quy trình vì phát hiện khóa bí mật: {0}":
    "Did not save workflow because a secret was detected: {0}",
  "Ghi đè tệp quy trình?":
    "Overwrite workflow file?",
  "Tệp {0} đã tồn tại. Thay bằng bản mới nhất trên n8n?":
    "The file {0} already exists. Replace it with the latest version from n8n?",
  "Đã kéo \"{0}\" về {1}.":
    "Pulled \"{0}\" to {1}.",
  "Quy trình này chưa có lần chạy lỗi nào trên n8n.":
    "This workflow has no failed executions on n8n yet.",
  "Sửa lỗi quy trình n8n: {0}":
    "Fix n8n workflow error: {0}",
  "Kéo về":
    "Pull",
  "Địa chỉ MCP không hợp lệ: {0}":
    "Invalid MCP URL: {0}",
  "Không đặt mật khẩu hay token trực tiếp trong URL MCP.":
    "Do not put passwords or tokens directly in the MCP URL.",
  "MCP chỉ cho phép HTTPS, hoặc HTTP trên máy cục bộ (localhost / 127.0.0.1).":
    "MCP only allows HTTPS, or HTTP on localhost / 127.0.0.1.",
  "MCP server chuyển hướng không hợp lệ.":
    "Invalid MCP server redirect.",
  "Đã chặn chuyển hướng MCP sang nguồn khác ({0}).":
    "Blocked MCP redirect to another origin ({0}).",
  "MCP server báo lỗi ({0}).":
    "MCP server returned an error ({0}).",
  "Không đọc được phản hồi JSON-RPC từ MCP server.":
    "Could not parse JSON-RPC response from the MCP server.",
  "Phản hồi MCP không phải JSON hợp lệ.":
    "MCP response is not valid JSON.",
  "MCP trả về lỗi.":
    "MCP returned an error.",
  "Không cho phép truy cập qua liên kết: {0}":
    "Access through a symlink is not allowed: {0}",
  "Không đọc được tệp Eval {0}: {1}":
    "Could not parse Eval file {0}: {1}",
  "Tệp Eval {0} phải là một object hợp lệ.":
    "Eval file {0} must be a valid object.",
  "{0}: có địa chỉ email thật (nên ẩn danh hóa trước khi commit)":
    "{0}: contains a real email address (anonymize before committing)",
  "{0}: có số điện thoại (nên ẩn danh hóa trước khi commit)":
    "{0}: contains a phone number (anonymize before committing)",
  "Chưa cấu hình AI chấm điểm (LLM Judge).":
    "LLM Judge is not configured.",
  "Tên máy chủ MCP":
    "MCP server name",
  "Địa chỉ MCP (HTTPS hoặc localhost)":
    "MCP URL (HTTPS or localhost)",
  "Nhập Bearer token cho {0}":
    "Enter Bearer token for {0}",
  "MCP \"{0}\" hoạt động ({1} công cụ).":
    "MCP \"{0}\" is working ({1} {1|tool|tools}).",
  "Chưa có bộ kiểm thử .vibecode/evals/*.eval.json hoặc promptfooconfig.yaml.":
    "No .vibecode/evals/*.eval.json or promptfooconfig.yaml suites found.",
  "Chọn bộ kiểm thử AI Eval":
    "Choose an AI Eval suite",
  "Eval \"{0}\": đạt {1}/{2} ({3}%), P95 {4}ms, hồi quy: {5}.":
    "Eval \"{0}\": {1}/{2} passed ({3}%), P95 {4}ms, regressions: {5}.",
  "VD: Internal Docs MCP":
    "e.g. Internal Docs MCP",
  "Đã chuyển sang FDE: AI ưu tiên kiểm thử Eval, bảo mật và bàn giao vận hành.":
    "Switched to FDE: AI prioritizes Eval checks, security, and operational handover.",
  "Tính năng FDE đang tắt. Bật FDE Workbench và kiểm thử AI Eval?":
    "FDE features are turned off. Enable FDE Workbench and AI Evals?",
  "Bật FDE":
    "Enable FDE",
  "Bộ Eval \"{0}\" có cảnh báo dữ liệu nhạy cảm. Vẫn gửi tới AI?":
    "Eval suite \"{0}\" has sensitive-data warnings. Send to AI anyway?",
  "Vẫn chạy":
    "Run anyway",
  "Đã hủy chạy Eval do cảnh báo dữ liệu nhạy cảm.":
    "Cancelled Eval run due to sensitive-data warnings.",
  "Đã chặn chạy tự động Eval \"{0}\" vì có cảnh báo dữ liệu nhạy cảm.":
    "Blocked unattended Eval \"{0}\" due to sensitive-data warnings.",
  "Tệp Eval {0} chưa có ca kiểm thử nào (tests rỗng).":
    "Eval file {0} has no test cases (empty tests).",
  "Ca kiểm thử \"{0}\" trong {1} có assertion không hợp lệ: \"{2}\".":
    "Test case \"{0}\" in {1} has an unsupported assertion: \"{2}\".",
  "Mẫu dự án FDE & AI":
    "FDE & AI starters",
  "Không đưa quy trình lên n8n vì phát hiện khóa bí mật trong tệp: {0}. Hãy chuyển khóa vào mục Credentials của n8n.":
    "Blocked workflow upload to n8n because leaked secrets were detected in: {0}. Move secrets to n8n Credentials instead.",
  "Tên tham số không hợp lệ.":
    "Invalid parameter name.",
  "Không dùng biểu thức $env trong quy trình n8n. Hãy đặt giá trị thường hoặc dùng Credentials của n8n.":
    "Do not use $env expressions in n8n workflows. Use plain values or n8n Credentials instead.",
  "Không tìm thấy bước cần sửa trong tệp JSON.":
    "Could not find the target node in the JSON file.",
  "Tọa độ bước không hợp lệ.":
    "Invalid node coordinates.",
  "Chỉ hỗ trợ chỉnh nhanh tham số trên bước Settings / Set.":
    "Quick parameter editing is only supported on Settings / Set nodes.",
  "Trạng thái bước":
    "Node status",
  "Tắt bước này":
    "Disable this node",
  "Bật lại bước này":
    "Enable this node",
  "Chưa có trên n8n này":
    "Missing on this n8n server",
  "Cần chọn lại tài khoản trong n8n":
    "Re-select credential in n8n",
  "Chỉnh nhanh cấu hình (Settings)":
    "Quick-edit parameters (Settings)",
  "Lưu cấu hình bước":
    "Save node settings",
  "Mẹo: Kéo các bước hoặc nhấn Alt + Phím mũi tên để sắp lại sơ đồ (Ctrl+Z để hoàn tác).":
    "Tip: Drag nodes or press Alt + Arrow keys to rearrange the diagram (Ctrl+Z to undo).",
  "Thiếu {0} tài khoản trên n8n":
    "Missing {0} {0|credential|credentials} on n8n",
  "Đủ {0} tài khoản trên n8n":
    "{0} {0|credential|credentials} ready on n8n",
  "Hãy tin cậy thư mục dự án trước khi sửa tệp quy trình.":
    "Trust this project folder before editing workflow files.",
  "Chỉ hỗ trợ chỉnh nhanh các tệp .n8n.json trong dự án.":
    "Quick-edit only supports .n8n.json files inside the project.",
  "Không tìm thấy tệp quy trình trên đĩa.":
    "Workflow file not found on disk.",
  "Không sửa tệp quy trình qua liên kết tượng trưng (symlink).":
    "Refusing to edit a workflow file through a symbolic link (symlink).",
  "Không đọc được đường dẫn thật của tệp quy trình.":
    "Could not resolve the real path of the workflow file.",
  "Không được phép sửa tệp bí mật.":
    "Editing secret files is not allowed.",
  "Tệp quy trình nằm ngoài thư mục dự án đang mở.":
    "The workflow file is outside the open project folder.",
  "Đã lưu thay đổi vào tệp quy trình.":
    "Saved changes to the workflow file.",
};
