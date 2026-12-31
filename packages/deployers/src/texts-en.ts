/** English version of every text that goes through tr(). The key is the Vietnamese text in the code. */
export const ENGLISH_TEXTS: Readonly<Record<string, string>> = {
  "AI báo lỗi: {0}":
    "The AI reported an error: {0}",
  "không rõ":
    "unknown",
  "API key không được chấp nhận.":
    "The API key was not accepted.",
  "{0} báo lỗi ({1}).{2}":
    "{0} reported an error ({1}).{2}",
  "Kết nối thành công ({0}ms)":
    "Connected ({0}ms)",
  "Không thể kết nối tới nhà cung cấp AI.":
    "Could not connect to the AI provider.",
  "Đã hết hạn mức":
    "Usage limit reached",
  "Cài hoặc cập nhật {0}?":
    "Install or update {0}?",
  "App sẽ tải và chạy bộ cài chính thức trong terminal:\n\n{0}\n\n{1} có điều khoản riêng và cần tài khoản của bạn.":
    "The app will download and run the official installer in the terminal:\n\n{0}\n\n{1} has its own terms and needs your account.",
  "Cài":
    "Install",
  "Cài {0}":
    "Install {0}",
  "{0}; Write-Host ''; Write-Host 'Xong! Nhấn Enter để đóng và cập nhật Vibecode...'; Read-Host; exit":
    "{0}; Write-Host ''; Write-Host 'Done! Press Enter to close and refresh Vibecode...'; Read-Host; exit",
  "{0}; echo ''; read -r -p 'Xong! Nhấn Enter để đóng và cập nhật Vibecode...'; exit":
    "{0}; echo ''; read -r -p 'Done! Press Enter to close and refresh Vibecode...'; exit",
  "Đăng nhập {0}":
    "Sign in to {0}",
  "Chưa có API key cho {0}. Vào Cài đặt, bấm Nhập API key.":
    "No API key for {0} yet. In Settings, click Enter API Key.",
  "Chưa cài {0}. Vào Cài đặt để cài.":
    "{0} is not installed. Install it in Settings.",
  "{0} có thể tính tiền vào tài khoản API của bạn (máy đang đặt {1}). Hãy tự chạy một lần để xác nhận.":
    "{0} may charge your API account (this computer sets {1}). Run it once yourself to confirm.",
  "{0} có thể tính tiền vào tài khoản API thay vì dùng gói của bạn.":
    "{0} may charge your API account instead of using your subscription.",
  "Máy này đang đặt {0}. Nếu chỉ muốn dùng gói của bạn, hãy xóa biến đó rồi mở lại Vibecode.":
    "This computer sets {0}. To use only your subscription, remove that variable and reopen Vibecode.",
  "Tiếp tục":
    "Continue",
  "Vibecode không có chỗ lưu bản sao tạm.":
    "Vibecode has no place to keep the temporary copy.",
  "{0} Dự án quá lớn để sao chép khi chưa hỏi bạn. Hãy mở một thư mục con.":
    "{0} The project is too big to copy without asking you. Open a subfolder instead.",
  "Dự án này khá lớn.":
    "This project is quite big.",
  "{0} AI làm việc trong một bản sao tạm, nên ổ đĩa cần còn trống chừng đó. Muốn tốn ít hơn, hãy hủy rồi mở một thư mục con.":
    "{0} The AI works in a temporary copy, so the disk needs that much free space. To use less, cancel and open a subfolder.",
  "Vẫn sao chép":
    "Copy anyway",
  "{0} không chạy tiếp được. {1} làm thay":
    "{0} cannot continue. {1} takes over",
  "Giữ tương thích và mở rộng (nên chọn)":
    "Stay compatible and extend (recommended)",
  "Ghi đè theo yêu cầu mới":
    "Override as newly requested",
  "Loại việc: {0}":
    "Type of work: {0}",
  "Xung đột:\n{0}":
    "Conflicts:\n{0}",
  "Phần có thể dùng lại:\n{0}":
    "Can be reused:\n{0}",
  "Yêu cầu này có {0} xung đột với code hiện tại.":
    "This request has {0} {0|conflict|conflicts} with the current code.",
  "Đang sao chép dự án (tối đa {0} lượt gọi AI)":
    "Copying the project (at most {0} {0|AI call|AI calls})",
  "Đang sao chép dự án":
    "Copying the project",
  "Vòng cuối bị dừng giữa chừng.":
    "The last round was stopped halfway.",
  "{0} phút":
    "{0} {0|minute|minutes}",
  "**Xong khi:**\n\n{0}":
    "**Done when:**\n\n{0}",
  "{0} giờ":
    "{0} {0|hour|hours}",
  "Autopilot được làm việc trong bao lâu?":
    "How long may Autopilot work?",
  "Autopilot tự duyệt kế hoạch và có thể tốn nhiều hạn mức hoặc tiền API. Bạn tự áp dụng kết quả.":
    "Autopilot approves its own plans and can use a lot of quota or API credit. You apply the result yourself.",
  "Bạn muốn sửa gì trong kế hoạch?":
    "What should change in the plan?",
  "AI đã sửa các lệnh trong package.json. Vẫn chạy lệnh kiểm tra?":
    "The AI changed the scripts in package.json. Run the checks anyway?",
  "Chạy":
    "Run",
  "Không còn trang nào để mở trong kết quả.":
    "There is no page left to open in the result.",
  "AI đã sửa các lệnh trong package.json và bạn chưa đồng ý chạy.":
    "The AI changed the scripts in package.json and you have not agreed to run them.",
  "package.json hiện không phải JSON hợp lệ.":
    "package.json is not valid JSON right now.",
  "{0} không chạy tiếp được. {1} làm thay phần {2}":
    "{0} cannot continue. {1} takes over: {2}",
  "Không thể tiếp tục phần {0}: {1}":
    "Cannot continue with {0}: {1}",
  "Chọn AI làm thay, hoặc nhấn Esc để {0}":
    "Choose an AI to take over, or press Esc to {0}",
  "bỏ qua bước này":
    "skip this step",
  "dừng":
    "stop",
  "mở index.html":
    "open index.html",
  "mở web bằng {0} ẩn":
    "opens the site in hidden {0}",
  "chưa thấy Edge hoặc Chrome trên máy":
    "no Edge or Chrome found on this computer",
  "Lệnh kiểm tra kết quả":
    "Commands that check the result",
  "Các lệnh chạy trên máy bạn, gồm cả code AI vừa viết. Bỏ chọn lệnh bạn không muốn.":
    "The commands run on your computer, including code the AI just wrote. Uncheck what you do not want.",
  "{0} (cài thư viện trong bản sao tạm)":
    "{0} (installs libraries in the temporary copy)",
  "package.json (cài thư viện trong bản sao tạm)":
    "package.json (installs libraries in the temporary copy)",
  "Model định ghi vào nơi không được phép: {0}":
    "The model tried to write to a place that is not allowed: {0}",
  "Câu trả lời có tệp chưa hoàn chỉnh nên app không ghi gì.":
    "The answer has an unfinished file, so the app wrote nothing.",
  "Model định ghi qua một liên kết: {0}":
    "The model tried to write through a link: {0}",
  "Ollama đang đặt ngữ cảnh {0} token cho {1}, nhưng bước này cần khoảng {2}. ":
    "Ollama sets a context of {0} tokens for {1}, but this step needs about {2}. ",
  "Hãy tăng độ dài ngữ cảnh trong cài đặt Ollama (hoặc OLLAMA_CONTEXT_LENGTH) rồi mở lại Ollama.":
    "Raise the context length in the Ollama settings (or OLLAMA_CONTEXT_LENGTH), then reopen Ollama.",
  "Không kết nối được {0}. Hãy kiểm tra Ollama hoặc máy chủ của bạn đang chạy.":
    "Could not connect to {0}. Check that Ollama or your server is running.",
  "Không kết nối được {0}: {1}":
    "Could not connect to {0}: {1}",
  "Chưa có API key cho {0}.":
    "No API key for {0} yet.",
  "Bước này quá lớn với {0}. Hãy thử yêu cầu nhỏ hơn.":
    "This step is too big for {0}. Try a smaller request.",
  "{0} hết chỗ trước khi trả lời xong nên app không ghi gì. Hãy thử yêu cầu nhỏ hơn.":
    "{0} ran out of room before it finished, so the app wrote nothing. Try a smaller request.",
  "{0} từ chối yêu cầu này.":
    "{0} refused this request.",
  "Câu trả lời của {0} bị ngắt giữa chừng nên app không ghi gì. Hãy thử lại.":
    "The answer from {0} was cut off, so the app wrote nothing. Try again.",
  "{0} định sửa {1}, tệp có sẵn mà app không cho xem, nên app không ghi gì.":
    "{0} tried to change {1}, an existing file that the app does not show it, so the app wrote nothing.",
  "{0} định thay {1} khi chưa đọc tệp, nên app không ghi gì.":
    "{0} tried to replace {1} without reading it, so the app wrote nothing.",
  "{0} không trả lời đúng định dạng cần thiết.":
    "{0} did not answer in the required format.",
  "{0} chưa làm xong sau {1} phút.":
    "{0} did not finish within {1} {1|minute|minutes}.",
  "Autopilot · vòng {0}, tối đa {1}":
    "Autopilot · round {0}, at most {1}",
  "Chưa cài {0}.":
    "{0} is not installed.",
  "{0} kết thúc mà không trả kết quả. Hãy thử cập nhật.":
    "{0} ended without a result. Try updating it.",
  "{0} dừng với mã lỗi {1}.":
    "{0} stopped with exit code {1}.",
  "{0} báo lỗi.":
    "{0} reported an error.",
  "{0} không trả lời gì. Hãy gửi lại, hoặc chọn AI khác.":
    "{0} gave no answer. Send it again, or choose another AI.",
  "Trình duyệt ẩn đã dừng.":
    "The hidden browser stopped.",
  "Trình duyệt ẩn không chạy được.":
    "The hidden browser could not start.",
  "Trình duyệt ẩn không trả lời ({0}).":
    "The hidden browser did not answer ({0}).",
  "Các thay đổi này có vẻ chứa khóa bí mật.":
    "These changes seem to contain a secret key.",
  "Vẫn áp dụng":
    "Apply anyway",
  "Xóa {0} tệp khỏi dự án?":
    "Delete {0} {0|file|files} from the project?",
  "Xóa":
    "Delete",
  "Giữ các tệp này":
    "Keep these files",
  "Không mở được {0}.":
    "Could not open {0}.",
  "Không áp dụng được các thay đổi.":
    "Could not apply the changes.",
  "Hãy lưu hoặc đóng các tệp này trước: {0}":
    "Save or close these files first: {0}",
  "Một số tệp đã được sửa thêm sau khi áp dụng. Hoàn tác sẽ xóa cả các chỉnh sửa đó.":
    "Some files were edited after the changes were applied. Undo also removes those edits.",
  "Vẫn hoàn tác":
    "Undo anyway",
  "tuần":
    "week",
  "ngày":
    "day",
  "tháng":
    "month",
  "giới hạn":
    "limit",
  "{0} còn {1}%":
    "{0} has {1}% left",
  "Hạn mức: {0}":
    "Usage: {0}",
  "{0} còn {1}":
    "{0} has {1} left",
  "Trước khi lập kế hoạch":
    "Before planning",
  "Sau khi viết code":
    "After coding",
  "Cùng lúc rà soát":
    "During review",
  "Để {0} tự chọn{1}":
    "Let {0} choose{1}",
  " (đang là {0})":
    " (currently {0})",
  "Lập kế hoạch":
    "Planning",
  "Viết code":
    "Coding",
  "Rà soát":
    "Review",
  "tính năng mới":
    "new feature",
  "mở rộng":
    "extension",
  "chỉnh lại code":
    "refactoring",
  "sửa lỗi":
    "bug fix",
  "AI lập kế hoạch không trả về kết quả dùng được.":
    "The planning AI returned no usable result.",
  "AI lập kế hoạch không trả về kế hoạch dùng được.":
    "The planning AI returned no usable plan.",
  "AI rà soát không trả về kết quả dùng được.":
    "The reviewing AI returned no usable result.",
  "đã gần hết số lượt gọi AI cho một yêu cầu":
    "almost all AI calls for one request are used",
  "Đã dừng sau {0} lượt gọi AI, mức tối đa cho một yêu cầu.":
    "Stopped after {0} {0|AI call|AI calls}, the limit for one request.",
  "{0} đã sửa tệp trong khi chỉ được phép đọc. Đã dừng lượt chạy.":
    "{0} changed files while it was only allowed to read. The run was stopped.",
  "{0} · bị chặn: {1}":
    "{0} · blocked: {1}",
  "{0} bị lỗi.":
    "{0} failed.",
  "{0} ({1}) bị lỗi.":
    "{0} ({1}) failed.",
  "Bỏ qua {0}":
    "Skipped {0}",
  "Hai người cùng sửa {0}. Đang làm lại phần thứ hai":
    "Both coders changed {0}. Redoing the second part",
  "Kiểm tra · {0}":
    "Check · {0}",
  "\nQuá thời gian.":
    "\nTimed out.",
  "Kiểm tra trước khi làm":
    "Check before starting",
  "Chưa chạy: các lệnh trong package.json đã bị sửa và bạn chưa đồng ý chạy.":
    "Not run: the scripts in package.json were changed and you have not agreed to run them.",
  "Kiểm tra chéo":
    "Cross-audit",
  "Kiểm tra chéo ({0}): {1}":
    "Cross-audit ({0}): {1}",
  "Không mở được máy chủ tệp tĩnh.":
    "Could not open the static file server.",
  "Lệnh {0} đã dừng trước khi mở được web.{1}":
    "The command {0} stopped before the site opened.{1}",
  "Web chưa mở được sau {0} giây.":
    "The site did not open within {0} {0|second|seconds}.",
  "Dùng lại: {0}":
    "Reuses: {0}",
  "Dùng lại: không có":
    "Reuses: nothing",
  "Xung đột: không có":
    "Conflicts: none",
  "Xung đột: {0} ({1})":
    "Conflicts: {0} ({1})",
  "bạn đã cho ghi đè":
    "you allowed overriding",
  "giữ tương thích":
    "stays compatible",
  "**Kiểm tra trước khi làm:** {0} · {1} · {2}":
    "**Check before starting:** {0} · {1} · {2}",
  "điện thoại":
    "phone",
  "máy tính":
    "desktop",
  "điện thoại và máy tính":
    "phone and desktop",
  "**UI Check:** chưa kiểm tra. {0}":
    "**UI Check:** not checked. {0}",
  "{0} trang, cỡ điện thoại và máy tính, {1}":
    "{0} {0|page|pages}, phone and desktop size, {1}",
  "trình duyệt ẩn":
    "hidden browser",
  "**UI Check:** {0} lỗi cần sửa ({1}). AI chưa sửa các lỗi này.":
    "**UI Check:** {0} {0|error|errors} to fix ({1}). The AI has not fixed {0|it|them}.",
  "**UI Check:** không thấy lỗi khi mở trang ({0}). Hãy tự xem lại giao diện.":
    "**UI Check:** no errors when opening the pages ({0}). Look at the design yourself too.",
  " Chưa kiểm tra được: {0}.":
    " Could not check: {0}.",
  "**Lỗi**":
    "**Error**",
  "Ghi chú":
    "Note",
  "**Kế hoạch:** {0}":
    "**Plan:** {0}",
  "**Hai người viết code cùng lúc:**\n\n{0}":
    "**Two coders at the same time:**\n\n{0}",
  "- Người {0}: {1}":
    "- Coder {0}: {1}",
  "**Trang sẽ mở để kiểm tra:** /, {0}":
    "**Pages to open for the check:** /, {0}",
  "Đã dừng. Không có gì thay đổi.":
    "Stopped. Nothing was changed.",
  "**Đã dừng.** Các thay đổi này còn dở và chưa được kiểm tra hết.":
    "**Stopped.** These changes are unfinished and not fully checked.",
  "AI đã làm xong nhưng không sửa tệp nào.":
    "The AI finished without changing any file.",
  "**Thay đổi đã sẵn sàng.** Dự án giữ nguyên cho tới khi bạn bấm áp dụng.":
    "**The changes are ready.** Your project stays as it is until you click Apply.",
  "**Một bước sau đó bị lỗi:** {0}":
    "**A later step failed:** {0}",
  "**Bước phụ đã bỏ qua:**\n\n{0}":
    "**Skipped extra steps:**\n\n{0}",
  "**Kiểm tra:**\n\n{0}":
    "**Checks:**\n\n{0}",
  "Đạt":
    "Passed",
  "KHÔNG ĐẠT":
    "FAILED",
  "**Kiểm tra:** chưa chạy lệnh nào.":
    "**Checks:** no command was run.",
  "**Rà soát:** {0}":
    "**Review:** {0}",
  "Số lượt gọi AI: {0}":
    "AI calls: {0}",
  "Đã đạt mục tiêu":
    "Goal reached",
  "Đã hết thời gian bạn cho phép":
    "The time you allowed is over",
  "Đã đủ số vòng cho một lần chạy":
    "Reached the number of rounds for one run",
  "Vòng cuối không thay đổi gì thêm":
    "The last round changed nothing more",
  "Một AI không chạy tiếp được và không còn AI dự phòng":
    "An AI could not continue and there is no fallback AI left",
  "Một bước bị lỗi":
    "A step failed",
  "Bạn đã dừng":
    "You stopped it",
  "**Autopilot đã dừng:** {0}.{1}":
    "**Autopilot stopped:** {0}.{1}",
  "**Đã làm trong {0} vòng:**\n\n{1}":
    "**Done in {0} {0|round|rounds}:**\n\n{1}",
  "Không có gì thay đổi.":
    "Nothing was changed.",
  "Chưa gồm vòng đang chạy dở.":
    "Does not include the round that was still running.",
  "Thông thường":
    "Standard",
  "Sửa lỗi":
    "Bug fixing",
  "Giao diện web":
    "Web interface",
  "Bảo mật":
    "Security",
  "Viết test":
    "Writing tests",
  "Trang chuyển sang {0}, nằm ngoài máy này, nên không xem tiếp được.":
    "The page moved to {0}, which is outside this computer, so it could not be checked further.",
  "Trang trả về mã lỗi {0}.":
    "The page returned error code {0}.",
  " Có thể do UI Check chặn tài nguyên từ Internet.":
    " This may be because UI Check blocks resources from the Internet.",
  "Lỗi JavaScript: {0}{1}":
    "JavaScript error: {0}{1}",
  "Trang trắng, không thấy nội dung nào.{0}":
    "Blank page, no content is visible.{0}",
  "tệp JavaScript":
    "JavaScript file",
  "tệp CSS":
    "CSS file",
  "ảnh":
    "image",
  "tài nguyên":
    "resource",
  "Không tải được {0} {1} ({2}).":
    "Could not load the {0} {1} ({2}).",
  "Thiếu thẻ viewport, nên điện thoại sẽ hiện trang thu nhỏ.":
    "The viewport tag is missing, so phones show a shrunken page.",
  "Nội dung rộng {0}px, tràn khỏi màn hình điện thoại {1}px.":
    "The content is {0}px wide and overflows the {1}px phone screen.",
  "UI Check đã chặn tài nguyên từ Internet: {0}{1}.":
    "UI Check blocked resources from the Internet: {0}{1}.",
  "mã {0}":
    "code {0}",
  "Không thấy trình duyệt ở đường dẫn trong cài đặt vibecode.agents.browserPath.":
    "No browser at the path in the setting vibecode.agents.browserPath.",
  "Không thấy Edge, Chrome hoặc Chromium trên máy.":
    "No Edge, Chrome or Chromium found on this computer.",
  "Bạn đã dừng.":
    "You stopped it.",
  "Đã hết {0} phút dành cho UI Check.":
    "The time for UI Check ({0} {0|minute|minutes}) is over.",
  "UI Check · đang mở web trong bản sao tạm":
    "UI Check · opening the site in the temporary copy",
  "Trang đầu không tải xong.":
    "The first page did not finish loading.",
  "UI Check bị lỗi: {0}":
    "UI Check failed: {0}",
  "Dự án có {0} tệp ({1} MB).":
    "The project has {0} {0|file|files} ({1} MB).",
  "Hãy xác nhận tin cậy thư mục này trước khi đưa lên mạng.": "Trust this folder before you put it online.",
  "Thư mục này chưa gắn với dự án nào trên Vercel.": "This folder is not linked to a project on Vercel yet.",
  "Trong terminal, hãy chọn tài khoản và dự án của bạn. Chỉ cần làm một lần. Xong thì bấm Đưa lên mạng lại.":
    "Choose your account and project in the terminal. You only do this once. Then click Deploy again.",
  "Chọn dự án trên Vercel": "Choose a Vercel project",
  "Chưa mở được trang: {0}": "The page did not open: {0}",
  "Lệnh báo lỗi (mã {0}): {1}": "Command failed (code {0}): {1}",
  "Ẩn thông báo lỗi này": "Dismiss this error",
  "Chưa thấy trang web để mở. Dự án cần có index.html, lệnh dev trong package.json, hoặc cloudflare.config.ts.":
    "No website was found to open. The project needs index.html, a dev script in package.json, or cloudflare.config.ts.",
  "Hãy xác nhận tin cậy thư mục này trước khi chạy dự án.": "Trust this folder before you run the project.",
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
  "Từ một mẫu chạy được ngay": "From a template that works at once",
  "Hãy tin cậy thư mục này để tạo \"{0}\".": "Trust this folder to create \"{0}\".",
  "Xem lựa chọn": "Show options",
  "Đã tạo \"{0}\".": "Created \"{0}\".",
  "Chưa có lệnh cf của Cloudflare để mở trang.": "Cloudflare's cf command is not there to open the page.",
  "App đang tạo một dự án khác. Hãy đợi xong rồi thử lại.": "The app is creating another project. Wait until it is done, then try again.",
  "Bật quy tắc cửa hàng": "Turn on shop rules",
  "Chọn nơi lưu dự án": "Choose where to save it",
  "Đặt tên thư mục cho dự án mới": "Name the folder of the new project",
  "Thư mục mới nằm trong {0}": "The new folder goes into {0}",
  "Hãy nhập tên thư mục.": "Enter a folder name.",
  "Đã có thư mục tên này.": "There is already a folder with this name.",
  "Dự án có {0} thư viện chưa cài.": "{0} {0|library is|libraries are} not installed yet.",
  "Chọn nhanh vài ý để AI làm đúng hơn": "A few quick choices, so that the AI builds what you want",
  "Bỏ qua": "Skip",
  "Đang xem có cần hỏi thêm gì không": "Checking whether anything needs to be asked",
  "AI đang hỏi bạn: {0}": "The AI has a question: {0}",
  "Kiểm tra máy": "Check this computer",
  "Máy có đủ công cụ để làm web chưa": "Whether it has the tools for websites",
  "Đang kiểm tra": "Checking",
  "Đã có đủ công cụ để làm web": "All tools for websites are ready",
  "Nên cài hoặc cập nhật: {0}": "Install or update: {0}",
  "Đã có": "Ready",
  "Bản cũ": "Old version",
  "Chưa có": "Not found",
  "Trang tải chính thức": "Official download",
  "Chép lệnh": "Copy command",
  "Đã chép": "Copied",
  "Để chạy dự án React, Vite và cài thư viện.": "Runs React and Vite projects and installs libraries.",
  "Để lưu lịch sử thay đổi và đưa web lên GitHub Pages.": "Keeps the history of changes and publishes to GitHub Pages.",
  "Có trong dự án này": "Found in this project",
  "Để chạy thử và đưa web lên Cloudflare. Cần có Node.js trước.": "Runs and publishes websites on Cloudflare. Needs Node.js first.",
  "Để UI Check mở thử trang web.": "Lets UI Check open your website.",
  "Xem thử": "Preview",
  "Đã áp dụng {0} tệp ở phiên trước": "{0} {0|file|files} applied in an earlier session",
  "Không còn bản lưu cũ của {0} để hoàn tác.": "The old version of {0} is no longer saved, so it cannot be undone.",
  "Có tệp không khôi phục được.": "Some files cannot be restored.",
  "App không giữ bản cũ của các tệp sau, vì chúng chứa khóa bí mật, quá lớn hoặc bản lưu đã bị xóa:\n{0}":
    "The app has no old version of these files, because they hold secret keys, are very large, or the saved version was deleted:\n{0}",
  "Khôi phục phần còn lại": "Restore the others",
  "Không chép {0} vì đường dẫn đi qua một liên kết.":
    "{0} was not copied because its path goes through a link.",
  "Không gộp {0} vì đường dẫn đi qua một liên kết.":
    "{0} was not merged because its path goes through a link.",
  "Cài đặt vibecode.accountOrigin phải bắt đầu bằng https://.":
    "The setting vibecode.accountOrigin must start with https://.",
  "Đăng nhập không hợp lệ. Hãy quay lại Vibecode và thử lại.":
    "Sign-in was not valid. Go back to Vibecode and try again.",
  "Đã đăng nhập. Bạn có thể đóng tab này và quay lại Vibecode.":
    "Signed in. You can close this tab and go back to Vibecode.",
  "Địa chỉ máy chủ tài khoản đã đổi. Hãy đăng nhập lại.":
    "The address of the account server has changed. Sign in again.",
  "Đăng nhập T4VN quá 120 giây. Hãy thử lại.":
    "T4VN sign-in took longer than 120 seconds. Try again.",
  "Đăng nhập không hợp lệ. Hãy thử lại.":
    "Sign-in was not valid. Try again.",
  "T4VN từ chối đăng nhập ({0}).":
    "T4VN refused the sign-in ({0}).",
  "T4VN trả lời thiếu thông tin đăng nhập.":
    "The answer from T4VN has no sign-in details.",
  "Không đọc được thông tin tài khoản T4VN.":
    "Could not read the T4VN account details.",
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
  "Hãy mở một thư mục trước.":
    "Open a folder first.",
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
  "Vibecode: Nhờ AI sửa lỗi này":
    "Vibecode: Fix this problem with AI",
  "Nhờ AI sửa lỗi":
    "Fix with AI",
  "Đã chặn đường dẫn không an toàn: \"{0}\"":
    "Blocked an unsafe path: \"{0}\"",
  "So sánh: {0}":
    "Compare: {0}",
  "So sánh (đã gộp thay đổi mới): {0}":
    "Compare (merged with newer changes): {0}",
  "So sánh (cần gộp tay): {0}":
    "Compare (manual merge needed): {0}",
  "{0} tệp đã có trong dự án.":
    "{0} {0|file|files} already {0|exists|exist} in the project.",
  "{0}\n\nGhi đè sẽ thay toàn bộ nội dung các tệp này.":
    "{0}\n\nOverwriting replaces the whole content of these files.",
  "Giữ tệp cũ":
    "Keep old files",
  "Ghi đè":
    "Overwrite",
  "Chưa lưu được {0}. Hãy lưu tệp này rồi thử lại.":
    "Could not save {0}. Save this file, then try again.",
  "{0} và {1} tệp khác":
    "{0} and {1} more {1|file|files}",
  "Đã ghi {0} tệp: {1}.":
    "Wrote {0} {0|file|files}: {1}.",
  "Không ghi tệp nào.":
    "No file was written.",
  "Giữ nguyên {0}.":
    "Kept {0}.",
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
  "Hãy xác nhận tin cậy thư mục này trước khi cho AI chạy.":
    "Confirm that you trust this folder before letting an AI run.",
  "Đã hủy lượt chạy.":
    "The run was cancelled.",
  "Autopilot đã dừng. Có {0} tệp thay đổi đang chờ bạn áp dụng trong khung chat.":
    "Autopilot stopped. {0} changed {0|file is|files are} waiting for you to apply in the chat.",
  "Autopilot đã dừng và không thay đổi gì. Lý do có trong khung chat.":
    "Autopilot stopped and changed nothing. The reason is in the chat.",
  "Không lưu được lịch cho thư mục này.":
    "Could not save the schedule for this folder.",
  "Đặt lịch: mục tiêu":
    "Schedule: goal",
  "Autopilot cần làm việc gì?":
    "What should Autopilot do?",
  "Một lần":
    "Once",
  "Mỗi ngày":
    "Daily",
  "Thứ Hai đến thứ Sáu":
    "Monday to Friday",
  "Mỗi tuần, vào ngày của lần chạy đầu":
    "Weekly, on the day of the first run",
  "Đặt lịch: bao lâu một lần?":
    "Schedule: how often?",
  "Đặt lịch: giờ chạy":
    "Schedule: start time",
  "Chạy vào lần tới đồng hồ chỉ giờ này, ví dụ 21:30. Vibecode phải đang mở dự án này.":
    "Runs the next time the clock shows this time, for example 21:30. Vibecode must have this project open.",
  "Nhập giờ theo dạng 24 giờ, ví dụ 21:30":
    "Enter a 24-hour time, for example 21:30",
  "Đã đặt lịch lúc {0}. Hãy để Vibecode mở dự án này và không cho máy ngủ.":
    "Scheduled for {0}. Keep this project open in Vibecode and do not let the computer sleep.",
  "Đã bỏ qua một lịch vì Vibecode đóng hoặc đang bận lúc {0}: {1}":
    "Skipped a schedule because Vibecode was closed or busy at {0}: {1}",
  "Lịch bắt đầu chạy: {0}":
    "Scheduled run started: {0}",
  "Có {0} điểm cần cải thiện trên website.":
    "{0} {0|thing|things} to improve on the website.",
  "Nhờ AI sửa":
    "Fix with AI",
  "Ghi chú dự án đã có ý này.":
    "The project notes already say this.",
  "Đã thêm vào {0}. Từ giờ mọi AI đều đọc ghi chú này.":
    "Added to {0}. From now on every AI reads this note.",
  "Chưa lưu được. Nếu {0} đang sửa dở, hãy lưu tệp rồi thử lại.":
    "Could not save. If {0} has unsaved edits, save it and try again.",
  "Đã dừng trả lời.":
    "Stopped.",
  " Vào Cài đặt để cài hoặc đăng nhập.":
    " Install it or sign in under Settings.",
  " Vào Cài đặt để cập nhật.":
    " Update it in Settings.",
  "không chạy được":
    "could not run",
  "chưa có API key. Vào Cài đặt để chọn AI.":
    "no API key yet. Choose an AI in Settings.",
  "AI trả lời trống.":
    "The AI gave an empty answer.",
  "Chưa áp dụng vì bạn vừa sửa hoặc tệp đã có sẵn: {0}. Hãy bấm Xem khác biệt để tự gộp.":
    "Not applied, because you just edited these files or they already exist: {0}. Click View diff to merge them yourself.",
  "Đã sửa nhưng chưa lưu: {0}. Bạn hãy tự lưu các tệp này.":
    "Changed but not saved: {0}. Save these files yourself.",
  "Đã áp dụng {0} tệp.":
    "Applied {0} {0|file|files}.",
  "Đã áp dụng {0} tệp (tự gộp an toàn {1} tệp có thay đổi từ tab khác).":
    "Applied {0} {0|file|files} (safely merged {1} {1|file|files} changed in another tab).",
  "Vibecode đang làm việc. Hãy dừng lượt đang chạy trước.":
    "Vibecode is working. Stop the current run first.",
  "{0}{1}\n\n> Để AI phân tích và sửa giúp, hãy nhập API key trong **Cài đặt**. Để quét sâu bằng Docker, bấm **Quét sâu bằng Strix** trong tab **Đăng web**.":
    "{0}{1}\n\n> To have AI analyze and fix this, enter an API key in **Settings**. For a deep scan with Docker, click **Deep Strix Scan** in the **Deploy** tab.",
  "Đang tìm các AI của bạn":
    "Looking for your AIs",
  "Dùng {0}":
    "Use {0}",
  "{0} chưa có key. Dùng AI đã đăng nhập trên máy này?":
    "{0} has no key yet. Use an AI that is signed in on this computer?",
  "AI bạn chọn sẽ trả lời từ tin này. Muốn đổi, bấm tên model dưới ô chat.":
    "The AI you choose answers from this message on. To change it, click the model name under the chat box.",
  "Chưa có API key cho \"{0}\". Vào Cài đặt, bấm Nhập API key.":
    "No API key for \"{0}\" yet. In Settings, click Enter API Key.",
  "Câu trả lời bị cắt vì vượt giới hạn của model. Tệp chưa viết xong sẽ không có nút áp dụng.":
    "The answer was cut at the limit of the model. Unfinished files have no Apply button.",
  "Chưa khôi phục vì các đường dẫn này giờ trỏ ra ngoài dự án: {0}. Bạn có thể thử lại sau.":
    "Not restored, because these paths now point outside the project: {0}. You can try again later.",
  "Đã khôi phục {0} tệp.":
    "Restored {0} {0|file|files}.",
  "Đã lưu lựa chọn AI.":
    "Saved the AI selection.",
  "{0} (bấm Cài)":
    "{0} (click Install)",
  "{0} (bấm Đăng nhập)":
    "{0} (click Sign in)",
  "Đội đã sẵn sàng: Opus quản lý, Antigravity và Codex viết code.":
    "The team is ready: Opus leads, Antigravity and Codex write code.",
  "Đã lưu đội Opus, Antigravity và Codex. Việc còn lại trong Cài đặt: {0}.":
    "Saved the team Opus, Antigravity and Codex. Left to do in Settings: {0}.",
  "Đội đã sẵn sàng: Claude quản lý, Antigravity viết code.":
    "The team is ready: Claude leads, Antigravity writes code.",
  "Đã lưu đội Claude và Antigravity. Việc còn lại trong Cài đặt: {0}.":
    "Saved the team Claude and Antigravity. Left to do in Settings: {0}.",
  "Đã áp dụng {0}. Nhấn Ctrl+Z để hoàn tác.":
    "Applied {0}. Press Ctrl+Z to undo.",
  "Đã áp dụng {0} tệp. Nhấn Ctrl+Z để hoàn tác.":
    "Applied {0} {0|file|files}. Press Ctrl+Z to undo.",
  ' Trong {0}, hãy thêm cloudflare() của "@cloudflare/vite-plugin" vào plugins, hoặc nhờ AI thêm giúp.':
    ' In {0}, add cloudflare() from "@cloudflare/vite-plugin" to plugins, or ask AI to add it.',
  " Hãy cài thêm: npm install -D {0}":
    " Also install: npm install -D {0}",
  "Cấu hình {0}: {1}{2}{3}":
    "Configuration for {0}: {1}{2}{3}",
  "Đã lưu cài đặt AI.":
    "Saved the AI settings.",
  "Đã đăng nhập T4VN: {0}.":
    "Signed in to T4VN: {0}.",
  "Đã đăng xuất tài khoản T4VN.":
    "Signed out of T4VN.",
  "Chọn nhà cung cấp AI để lưu key":
    "Choose the AI provider for this key",
  "Nhập API key cho {0}. Key được lưu trong kho khóa của hệ điều hành.":
    "Enter the API key for {0}. It is kept in the key store of the operating system.",
  "Đã lưu API key cho {0}.":
    "Saved the API key for {0}.",
  "Đã xóa mọi API key đã lưu.":
    "Deleted all saved API keys.",
  "Đã chuyển sang Teach: AI giải thích từng bước.":
    "Switched to Teach: the AI explains step by step.",
  "Đã chuyển sang Vibe: AI trả lời gọn.":
    "Switched to Vibe: the AI answers briefly.",
  "Hãy bôi đen đoạn code cần giải thích trước.":
    "Select the code to explain first.",
  "Giải thích rõ đoạn code này:\n```\n{0}\n```":
    "Explain this code clearly:\n```\n{0}\n```",
  "Sửa các lỗi sau trong dự án:\n{0}":
    "Fix these problems in the project:\n{0}",
  "Tìm lỗi và điểm cần cải thiện trong tệp đang mở.":
    "Find bugs and things to improve in the open file.",
  "tệp đang mở":
    "the open file",
  "Viết unit test đầy đủ cho {0}.":
    "Write complete unit tests for {0}.",
  "Đã thiết lập debug cho {0}. Nhấn F5 để chạy.":
    "Debugging is set up for {0}. Press F5 to run.",
  "Khung dự án: {0}":
    "Project starter: {0}",
  "Đặc tả: {0}":
    "Spec: {0}",
  "Tất cả các gói":
    "All packs",
  "Debug và Git (GitLens, Error Lens, ESLint, Prettier)":
    "Debug and Git (GitLens, Error Lens, ESLint, Prettier)",
  "Đăng web (Live Server, REST Client, YAML)":
    "Deploy (Live Server, REST Client, YAML)",
  "Ngôn ngữ lập trình (Python, Rust, C/C++, C#)":
    "Programming languages (Python, Rust, C/C++, C#)",
  "Chọn gói extension cần cài":
    "Choose the extension pack to install",
  "Đang cài {0} extension.":
    "Installing {0} {0|extension|extensions}.",
  "Các extension trong gói này đã được cài.":
    "The extensions in this pack are already installed.",
  "Dự án này chưa dùng Git.":
    "This project does not use Git yet.",
  "Không có thay đổi nào để commit.":
    "There are no changes to commit.",
  "Đang viết lời commit":
    "Writing the commit message",
  "Đã viết lời commit: {0}":
    "Commit message written: {0}",
  "Đã điền lời commit mẫu, vì AI chưa viết được: {0}":
    "Filled in a standard commit message, because the AI could not write one: {0}",
  "Góp ý chung":
    "General feedback",
  "Báo lỗi":
    "Bug report",
  "Đề xuất tính năng":
    "Feature request",
  "Team và Autopilot":
    "Team and Autopilot",
  "Đặc tả":
    "Specs",
  "Debug và đăng web":
    "Debug and deploy",
  "Cài đặt và cập nhật":
    "Installation and updates",
  "Khác":
    "Other",
  "Rất không hài lòng":
    "Very dissatisfied",
  "Không hài lòng":
    "Dissatisfied",
  "Bình thường":
    "Neutral",
  "Hài lòng":
    "Satisfied",
  "Rất hài lòng":
    "Very satisfied",
  "Gửi góp ý":
    "Send feedback",
  "Bạn hài lòng đến đâu?":
    "How satisfied are you?",
  "Nội dung (không bắt buộc)":
    "Message (optional)",
  "Email để nhận trả lời (không bắt buộc)":
    "Email for a reply (optional)",
  "Góp ý được gửi tới T4VN kèm tên tài khoản T4VN của bạn và &ldquo;":
    "Your feedback is sent to T4VN with the name of your T4VN account and &ldquo;",
  "&rdquo;. Code, đoạn chat và tệp của bạn không được gửi kèm. Đừng ghi mật khẩu hoặc key vào đây.":
    "&rdquo;. Your code, chats and files are not sent. Do not write passwords or keys here.",
  "Hủy":
    "Cancel",
  "Gửi":
    "Send",
  "Đang gửi…":
    "Sending…",
  "Bạn muốn gửi gì?":
    "What do you want to send?",
  "Về phần nào?":
    "About which part?",
  "Địa chỉ email không đúng.":
    "The email address is not valid.",
  "Bạn gửi quá nhiều lần. Hãy thử lại sau.":
    "You sent too many times. Try again later.",
  "Chưa gửi được. Hãy kiểm tra mạng rồi thử lại.":
    "Could not send. Check your network and try again.",
  "Hãy trả lời ba câu đầu tiên.":
    "Answer the first three questions.",
  "Đăng nhập T4VN để gửi góp ý ngay tại đây, hoặc dùng trang liên hệ trên trình duyệt.":
    "Sign in to T4VN to send feedback right here, or use the contact page in your browser.",
  "Đăng nhập":
    "Sign in",
  "Mở trang liên hệ":
    "Open contact page",
  "Chưa gửi.":
    "Not sent.",
  "Chưa gửi. Hãy đăng nhập lại.":
    "Not sent. Sign in again.",
  "Cảm ơn bạn! Góp ý đã được gửi.":
    "Thank you! Your feedback was sent.",
  "T4VN chưa nhận góp ý từ app. Gửi qua trang liên hệ? Nội dung sẽ được chép sẵn cho bạn.":
    "T4VN does not accept feedback from the app yet. Send it on the contact page? The text will be copied for you.",
  "Đã chép nội dung. Hãy dán vào trang liên hệ rồi gửi.":
    "Copied. Paste it into the contact page and send it.",
  " (không có trong danh sách)":
    " (not in the list)",
  " (chưa kết nối)":
    " (not connected)",
  "Mỗi tuần":
    "Weekly",
  "Đã áp dụng":
    "Applied",
  "tệp nhị phân":
    "binary file",
  "tệp mới":
    "new file",
  "đã sửa":
    "changed",
  "sẽ xóa":
    "will be deleted",
  "Kiểm tra website":
    "Check Website",
  "Đây là loại website nào?":
    "What kind of website is this?",
  "Viết bài SEO mỗi ngày":
    "Write an SEO post every day",
  "Mỗi giờ lấy giá vàng, nhờ AI tóm tắt xu hướng rồi lưu vào D1.":
    "Gets the gold price every hour, has AI summarize the trend and saves it to D1.",
  "8:00 sáng giờ Việt Nam, AI viết bài và tạo ảnh, rồi lưu bản nháp để bạn duyệt.":
    "At 8:00 in the morning, Vietnam time, AI writes a post, makes a picture and saves a draft for you to review.",
  "Mỗi 3 giờ lấy tin mới, bỏ tin trùng rồi gửi qua Telegram hoặc Discord.":
    "Gets news every 3 hours, removes duplicates and sends it to Telegram or Discord.",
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
  "Quét bảo mật nhanh: {0}/100. Không thấy lỗi nào trong {1} tệp.":
    "Quick security scan: {0}/100. No findings in {1} {1|file|files}.",
  "Quét bảo mật nhanh: {0}/100, quét {1} tệp, có {2} điểm cần xem:\n{3}":
    "Quick security scan: {0}/100, {1} {1|file|files} scanned, {2} {2|finding|findings}:\n{3}",
  "Lưu ý: chưa quét {0} tệp lớn hơn 1 MB: {1}": "Note: files larger than 1 MB were not scanned ({0}): {1}",
  "Lưu ý: dự án có quá nhiều tệp nên chỉ quét {0} tệp ưu tiên hàng đầu.":
    "Note: the project has too many files, so only the {0} most important ones were scanned.",
  "Dự án còn thiếu {0} thư viện. Cài bây giờ?":
    "The project still needs {0} {0|library|libraries}. Install now?",
  "App sẽ chạy lệnh này trong terminal:\n\n{0}":
    "The app will run this command in the terminal:\n\n{0}",
  "Thư viện được tải từ mạng và có thể chạy mã riêng khi cài.":
    "Libraries come from the internet and can run code of their own during the install.",
  "Dự án này cũng tự chạy script khi cài: {0}. Hãy xem chúng trong package.json nếu dự án không phải của bạn.":
    "This project also runs scripts during the install: {0}. Look at them in package.json if the project is not yours.",
  "Cài thư viện":
    "Install libraries",
  "Chạy luôn, không cài":
    "Run without installing",
  "Hãy xác nhận tin cậy thư mục này trước khi cài thư viện.":
    "Confirm that you trust this folder before you install libraries.",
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
  "# {0}\n\nChạy các lệnh dưới đây trong thư mục này. Nếu gõ `cf` mà máy báo chưa có, hãy cài một lần bằng `npm install -g cf`. Bước 3 cũng có thể bấm **Chạy thử** trong khung **Cloudflare Cron** của app. Lần đưa lên mạng đầu tiên hãy dùng lệnh ở bước 5, vì nút **Đưa lên mạng** không gửi kèm tệp `.env`.\n\n1. Cài thư viện: `npm install`\n2. Tạo tệp `.env` với các giá trị sau. Tệp này chỉ nằm trên máy bạn, đừng đưa lên Git:\n\n   ```text\n{1}\n   ```\n\n3. Chạy thử: `cf dev`, rồi mở địa chỉ nó hiện ra, thêm `/cdn-cgi/local/scheduled` ở cuối.\n4. Đăng nhập Cloudflare: `cf auth login`\n5. Đưa lên mạng kèm các giá trị bí mật: `cf deploy --secrets-file .env`\n{2}":
    "# {0}\n\nRun the commands below in this folder. If `cf` is not found in your terminal, install it once with `npm install -g cf`. For step 3 you can also click **Try it** in the app's **Cloudflare Cron** panel. Use the command of step 5 the first time you go online, because the **Deploy** button does not send the `.env` file.\n\n1. Install the libraries: `npm install`\n2. Create the file `.env` with these values. It stays on your computer, do not put it in Git:\n\n   ```text\n{1}\n   ```\n\n3. Try it: `cf dev`, then open the address it shows with `/cdn-cgi/local/scheduled` at the end.\n4. Sign in to Cloudflare: `cf auth login`\n5. Deploy with the secret values: `cf deploy --secrets-file .env`\n{2}",
  "Muốn nhận tin qua Telegram hoặc Discord: thêm `NOTIFY_WEBHOOK_URL=` vào `.env`, rồi bỏ dấu `//` trước dòng `NOTIFY_WEBHOOK_URL` trong `cloudflare.config.ts`.":
    "To get news on Telegram or Discord: add `NOTIFY_WEBHOOK_URL=` to `.env`, then remove the `//` before the `NOTIFY_WEBHOOK_URL` line in `cloudflare.config.ts`.",
  "Với Discord, dán địa chỉ webhook của kênh. Với Telegram, dùng":
    "For Discord, paste the webhook address of the channel. For Telegram, use `https://api.telegram.org/bot<TOKEN>/sendMessage?chat_id=<ID>`.",
  "Các tệp trong một tin nhắn lớn quá. Hãy bỏ bớt hoặc chia thành nhiều tin nhắn.":
    "The files in one message are too large. Remove some, or split them over several messages.",
  "Chỉ gửi được tệp trên máy này.":
    "Only files on this computer can be sent.",
  "Không gửi {0} vì tệp này thường chứa khóa bí mật.":
    "{0} is not sent, because this file usually holds secret keys.",
  "{0} lớn hơn 3,5 MB. Hãy thu nhỏ ảnh rồi gửi lại.":
    "{0} is larger than 3.5 MB. Make the image smaller and send it again.",
  "{0} lớn hơn 200 KB. Hãy chép tệp vào dự án rồi nhắc tới bằng @.":
    "{0} is larger than 200 KB. Copy the file into the project and mention it with @.",
  "{0} không phải ảnh (PNG, JPEG, GIF, WebP) hoặc tệp văn bản.":
    "{0} is not an image (PNG, JPEG, GIF, WebP) or a text file.",
  "Không gửi {0} vì trong tệp có vẻ có khóa bí mật.":
    "{0} is not sent, because it seems to contain a secret key.",
  "Mỗi tin nhắn gửi được tối đa {0} tệp.":
    "A message can have at most {0} {0|file|files}.",
  "{0} quá lớn để gửi.":
    "{0} is too large to send.",
  "Cuộc trò chuyện mới":
    "New conversation",
  "Không khôi phục lại được. Các tệp đã áp dụng vẫn giữ nguyên.":
    "This cannot be undone. Files that were applied stay as they are.",
  "Quay lại và khôi phục tệp":
    "Go back and restore files",
  "Chỉ quay lại trong chat":
    "Go back in the chat only",
  "Quay lại":
    "Go back",
  "Quay lại trước tin nhắn này?":
    "Go back to before this message?",
  "Tin nhắn này và mọi thứ sau nó sẽ rời khỏi chat. Bạn có thể khôi phục cả các tệp đã áp dụng từ đó tới nay.":
    "This message and everything after it leave the chat. You can also restore the files that were applied since then.",
  "Tin nhắn này và mọi thứ sau nó sẽ rời khỏi chat. Tệp trong dự án giữ nguyên.":
    "This message and everything after it leave the chat. The files in the project stay as they are.",
  "Mở chat":
    "Open chat",
  "Hãy xem các tệp gửi kèm.":
    "Please look at the attached files.",
  "Làm theo kế hoạch trên.":
    "Do the plan above.",
  "Gửi kèm":
    "Attach",
  "Chọn ảnh hoặc tệp để gửi kèm":
    "Choose images or files to attach",
  "Xóa cuộc trò chuyện \"{0}\"?":
    "Delete the chat \"{0}\"?",
  "Kế hoạch đang chờ bạn duyệt: {0}":
    "A plan is waiting for your approval: {0}",
  "Đang có {0} cuộc trò chuyện cùng chạy. Hãy đợi hoặc dừng bớt một cuộc.":
    "{0} {0|chat is|chats are} working at the same time. Wait, or stop one of them.",
  "Chưa làm xong: {0}":
    "Not finished: {0}",
  "Đã làm xong: {0}":
    "Finished: {0}",
  "Dự án có cấu hình OpenCode riêng, có thể cho phép chạy lệnh. Hãy chọn AI khác cho dự án này.":
    "The project has its own OpenCode settings, which could allow commands. Choose another AI for this project.",
  "Tham số của AI này tắt bước xin phép nên app không chạy. Hãy sửa trong Cài đặt.":
    "The arguments of this AI turn off its permission step, so the app does not start it. Change them in the settings.",
  "AI không trả lời khi khởi động.":
    "The AI did not answer when it was started.",
  "Chương trình dừng với mã lỗi {0}.":
    "The program stopped with error code {0}.",
  "{0} đã tự dừng.":
    "{0} stopped by itself.",
  "AI đang chờ bạn trả lời một câu hỏi.":
    "The AI is waiting for your answer to a question.",
  "{0} đã hết lượt. {1} làm thay, thử lại {2} sau {3}":
    "{0} has used up its limit. {1} takes over, {2} is tried again after {3}",
  "{0} đã có lượt lại và làm tiếp":
    "{0} has quota again and goes on",
  "# Yêu cầu\n\n## R1. Tên yêu cầu\n\nLà [người dùng], tôi muốn [việc cần làm] để [lợi ích].\n\nTiêu chí nghiệm thu:\n\n- Khi [tình huống], thì [kết quả].\n- Khi [nhập sai hoặc để trống], thì [thông báo].\n":
    "# Requirements\n\n## R1. Name of the requirement\n\nAs [a user], I want [to do something] so that [benefit].\n\nAcceptance criteria:\n\n- When [situation], then [result].\n- When [the input is wrong or empty], then [message].\n",
  "# Thiết kế\n\n## Các phần chính\n\n## Dữ liệu\n\n## Bảo mật\n\n## Cách kiểm tra\n":
    "# Design\n\n## Main parts\n\n## Data\n\n## Security\n\n## How it is tested\n",
  "# Việc cần làm\n\n- [ ] [Việc đầu tiên] (R1)\n- [ ] [Viết test cho R1] (R1)\n":
    "# Tasks\n\n- [ ] [The first task] (R1)\n- [ ] [Write tests for R1] (R1)\n",
  "Danh sách việc vừa thay đổi. Hãy thử lại.":
    "The task list has just changed. Try again.",
  "Sửa lỗi: {0}":
    "Fix: {0}",
  "Chỗ cần xem: `{0}`, dòng {1}":
    "Where: `{0}`, line {1}",
  "Đoạn này bắt đầu bằng: `{0}`":
    "It starts with: `{0}`",
  "Đúng ra phải: {0}":
    "Expected: {0}",
  "# Việc cần làm":
    "# Tasks",
  "Máy chưa cài Git.":
    "Git is not installed on this computer.",
  "Dự án này chưa dùng Git hoặc chưa có commit nào.":
    "This project does not use Git yet, or has no commit.",
  "Nhánh này và {0} không có điểm chung.":
    "This branch and {0} have nothing in common.",
  "Nhánh này chưa có thay đổi nào so với {0}.":
    "This branch has no changes compared with {0}.",
  "Làm việc này trong đặc tả: {0}":
    "Do this task from the spec: {0}",
  "Thêm hoặc đổi gì đó ở đoạn này":
    "Add or change something here",
  "Lỗi cần sửa":
    "Bug",
  "Đoạn này đang chạy sai":
    "This code does the wrong thing",
  "Thêm đoạn code này vào đặc tả":
    "Add this code to the spec",
  "Lỗi gì đang xảy ra?":
    "What goes wrong?",
  "Cần làm gì với đoạn này?":
    "What should be done here?",
  "Hãy viết vài chữ.":
    "Write a few words.",
  "Đúng ra phải thế nào? Có thể để trống.":
    "What should happen instead? You can leave this empty.",
  "Đã thêm vào danh sách việc trong tab Đặc tả.":
    "Added to the task list in the Specs tab.",
  "Làm luôn":
    "Do It Now",
  "Xem danh sách":
    "Show the List",
  "Cần có thêm một nhánh Git để so sánh.":
    "There is no other Git branch to compare with.",
  "So nhánh {0} với nhánh nào?":
    "Compare branch {0} with which branch?",
  "Thay đổi có vẻ chứa khóa bí mật, nên app chỉ gửi tên tệp và lời commit cho AI.":
    "The change seems to hold a secret key, so only file names and commit messages are sent to the AI.",
  "Viết đặc tả từ nhánh {0}, so với {1}":
    "Write a spec from branch {0}, compared with {1}",
  "Tất cả commit":
    "All commits",
  "Ghi những gì mới kể từ đâu?":
    "What is new since when?",
  "Chưa có commit nào mới kể từ {0}.":
    "There are no new commits since {0}.",
  "Đang viết ghi chú phát hành":
    "Writing the release notes",
  "AI chưa viết được: {0}":
    "The AI could not write it: {0}",
  "Đây là bản nháp chưa lưu. Hãy đọc lại, rồi chép vào nơi bạn cần.":
    "This is a draft that is not saved. Read it, then copy it to where you need it.",
  "Hãy sửa ba tệp mẫu này. Đặc tả mới và AI sẽ viết theo mẫu của bạn.":
    "Edit these three templates. New specs and the AI will follow them.",
  "Hãy mở một tệp của dự án và bôi đen đoạn code trước.":
    "Open a file of the project and select the code first.",
  "Tệp này không nằm trong dự án đang mở.":
    "This file is not in the open project.",
  "Trò chuyện":
    "Chat",
  "Ghi điều mọi AI cần nhớ về dự án này":
    "Write down what every AI must know about this project",
  "@ nhắc tới tệp":
    "@ name a file",
  "Chọn tệp hoặc thư mục để AI xem":
    "Choose a file or folder for the AI to look at",
  "Gửi kèm ảnh hoặc tệp":
    "Attach images or files",
  "Hoặc dán bằng Ctrl+V, kéo thả vào ô chat":
    "Or paste with Ctrl+V, or drop them on the message box",
  "Chat mới":
    "New chat",
  "Mở tab mới, chat cũ vẫn còn":
    "Opens a new tab and keeps the old chat",
  "Đổi AI và model":
    "Switch AI and model",
  "Chọn AI trả lời trong chat":
    "Choose the AI that answers in chat",
  "Đổi cách trả lời":
    "Change the answer style",
  "Trả lời gọn, hoặc giải thích từng bước":
    "Short answers, or step by step",
  "Code":
    "Code",
  "Giải thích đoạn đang chọn":
    "Explain the selected code",
  "Bôi đen code trong tệp trước":
    "Select code in a file first",
  "Sửa lỗi đang báo":
    "Fix reported problems",
  "Gửi các lỗi trong dự án cho AI sửa":
    "Gives the problems of the project to the AI",
  "Cho tệp đang mở":
    "For the open file",
  "Thiết lập chạy thử":
    "Set up debugging",
  "Tạo cấu hình để nhấn F5 là chạy":
    "Makes the settings, so that F5 runs the project",
  "Chạy dự án và bắt lỗi":
    "Runs the project and catches errors",
  "Tạo đặc tả mới":
    "Create a new spec",
  "Yêu cầu, thiết kế và việc cần làm":
    "Requirements, design and tasks",
  "Thêm đoạn đang chọn vào đặc tả":
    "Add the selected code to the spec",
  "Thành việc cần làm hoặc lỗi cần sửa":
    "As a task or a bug",
  "Viết đặc tả từ nhánh Git":
    "Write a spec from a Git branch",
  "Cho phần code đã làm rồi":
    "For code that exists already",
  "Dùng mẫu đặc tả của riêng bạn":
    "Use your own spec templates",
  "Đặc tả mới viết theo đề mục của bạn":
    "New specs follow your headings",
  "Git và đăng web":
    "Git and publishing",
  "Viết lời commit":
    "Write a commit message",
  "AI đọc thay đổi rồi điền sẵn":
    "The AI reads the changes and fills it in",
  "Viết ghi chú phát hành":
    "Write release notes",
  "Có gì mới cho người dùng, lấy từ các commit":
    "What is new for users, from the commits",
  "Xem thử website":
    "Preview the website",
  "Mở trang web trên máy bạn":
    "Opens the page on your computer",
  "Trang chính sách, luật và SEO":
    "Policy pages, law and SEO",
  "Quét bảo mật nhanh":
    "Quick security scan",
  "Chạy trên máy, không dùng AI":
    "Runs on your computer, without AI",
  "Đưa web lên mạng":
    "Put the website online",
  "Mở tab Đăng web":
    "Opens the Deploy tab",
  "Tự động hóa":
    "Automation",
  "Đặt lịch cho Autopilot":
    "Schedule Autopilot",
  "AI tự làm vào giờ bạn chọn":
    "The AI works at the time you choose",
  "Quy trình n8n":
    "n8n workflows",
  "Tạo bằng AI, đưa lên n8n và bật":
    "Create with AI, send to n8n and turn on",
  "Lịch chạy trên mạng":
    "Online schedules",
  "Cron job trên Cloudflare, chạy cả khi tắt máy":
    "Cron jobs on Cloudflare that run when your computer is off",
  "Dự án và cài đặt":
    "Project and settings",
  "Mở ghi chú dự án":
    "Open the project notes",
  "Xem và sửa những điều AI đang nhớ":
    "See and edit what the AI remembers",
  "Cài đặt":
    "Settings",
  "AI, tài khoản, đội AI và dự án":
    "AI, accounts, the AI team and the project",
  "Khi không dùng tài khoản có sẵn":
    "When you do not use an account you have",
  "Kiểm tra kết nối AI":
    "Test the AI connection",
  "Thử API key đang dùng":
    "Tries the API key in use",
  "Màn hình chào mừng":
    "Welcome screen",
  "Chọn lại cách làm việc":
    "Choose again how you like to work",
  "Hướng dẫn":
    "Guide",
  "Mở trang hướng dẫn trên website":
    "Opens the guide on the website",
  "Góp ý":
    "Feedback",
  "Gửi lỗi hoặc ý tưởng cho T4VN":
    "Send a bug or an idea to T4VN",

  // --- 1.4.0 Part 1: Post-Apply Check ---
  "Tự kiểm tra sau khi áp dụng tệp?":
    "Run checks automatically after applying files?",
  "Chọn lệnh kiểm tra":
    "Choose checks",
  "Chọn lệnh kiểm tra sau khi áp dụng":
    "Choose post-apply checks",
  "Chọn lệnh tự kiểm tra dự án sau khi áp dụng tệp":
    "Choose commands that check the project after applying files",
  "Đổi lệnh":
    "Change checks",
  "Đã áp dụng tệp. Chạy kiểm tra?":
    "Files applied. Run the checks?",
  "Chạy kiểm tra":
    "Run checks",
  "Chưa xong sau {0} phút: {1}":
    "Not finished after {0} {0|minute|minutes}: {1}",
  "Lệnh kiểm tra đã sửa thêm: {0}":
    "The checks also changed: {0}",
  "Đã dừng vì có thay đổi mới.":
    "Stopped because of newer changes.",
  "Không chạy được lệnh: {0}":
    "Could not run the command: {0}",
  "Đã dừng kiểm tra.":
    "Checks stopped.",
  "Trang web hoặc lệnh mở trang đã khác lần bạn duyệt. Vẫn mở?":
    "The site or the command that opens it is not the one you approved. Open it anyway?",
  "Các lệnh chạy trên dự án thật của bạn, gồm cả code AI vừa viết. Bỏ chọn lệnh bạn không muốn.":
    "The commands run in your real project, including code the AI just wrote. Clear the ones you do not want.",
  "Dừng kiểm tra":
    "Stop check",
  "Đang kiểm tra sau khi áp dụng: {0}":
    "Checking after apply: {0}",
  "Kiểm tra sau khi áp dụng: đạt {0}/{1} lệnh.":
    "Post-apply check: {0}/{1} {1|command|commands} passed.",
  "Chưa chạy kiểm tra vì lệnh trong package.json đã thay đổi.":
    "Checks were skipped because the scripts in package.json changed.",
  "Lệnh trong package.json đã thay đổi kể từ lần bạn duyệt. Vẫn chạy kiểm tra?":
    "The scripts in package.json changed since you approved them. Run the checks anyway?",
  "Chạy và lưu duyệt":
    "Run and update approval",
  "Bỏ qua lần này":
    "Skip this time",
  "Kiểm tra sau khi áp dụng":
    "Post-apply check",
  "Chưa chọn lệnh kiểm tra nào cho dự án này.":
    "No post-apply checks chosen for this project yet.",
  "Đã lưu lệnh kiểm tra sau khi áp dụng.":
    "Saved post-apply checks for this project.",
  "UI Check · đang mở thử trang web":
    "UI Check · opening website",
  "UI Check chỉ mở trang chạy ngay trên máy này.":
    "UI Check only opens pages running on this computer.",
  "Dự án này chưa có lệnh kiểm tra tự động hoặc trang web để mở.":
    "This project has no automated check commands or website to open yet.",

  // --- 1.4.0 Part 2: Smart Memory, Custom Workflows & Usage Footer ---
  "Lưu vào ghi chú dự án?":
    "Save to project notes?",
  "Sửa lại cho gọn nếu cần. Từ lượt sau mọi AI đều đọc ghi chú này.":
    "Edit the wording if needed. Every AI will read this note in later turns.",
  "Lưu vào ghi chú":
    "Save to notes",
  "Ghi chú có dấu hiệu chứa khóa bí mật nên app chưa lưu. Hãy xóa phần nhạy cảm rồi thử lại.":
    "This note looks like it contains a secret key, so it was not saved. Remove the secret part and try again.",
  "Đề nghị lưu ghi chú dự án":
    "Suggest project notes",
  "Hiện token và chi phí ước tính":
    "Show tokens and estimated cost",
  "Quy trình của bạn":
    "Your workflows",
  "dự án này":
    "this project",
  "máy này":
    "this computer",
  "Lưu quy trình riêng (/lệnh)":
    "Save custom workflow (/command)",
  "Biến yêu cầu hay dùng thành lệnh /tên-riêng":
    "Turn a frequent request into a /custom-name command",
  "Quản lý quy trình riêng":
    "Manage custom workflows",
  "Mở sửa hoặc xóa các lệnh /tên-riêng":
    "Edit or delete your /custom-name commands",
  "Lưu quy trình này cho đâu?":
    "Where should this workflow be saved?",
  "Dự án này (.vibecode/workflows)":
    "This project (.vibecode/workflows)",
  "Máy này (dùng cho mọi dự án)":
    "This computer (available in all projects)",
  "Tên lệnh (gõ sau dấu /, ví dụ: kiem-tra-pr)":
    "Command name (typed after /, e.g. review-pr)",
  "Chỉ dùng chữ thường a-z, số 0-9 và dấu gạch ngang (2 đến 40 ký tự), không trùng lệnh có sẵn.":
    "Use only lowercase a-z, digits 0-9 and hyphens (2 to 40 characters), without matching a built-in command.",
  "Tiêu đề ngắn cho quy trình (hiện trong danh sách /)":
    "Short title for this workflow (shown in the / list)",
  "Ví dụ: Kiểm tra bảo mật và test trước khi đăng":
    "Example: Check security and tests before publishing",
  "Đã có quy trình \"/{0}\". Ghi đè tệp hiện tại?":
    "Workflow \"/{0}\" already exists. Overwrite the current file?",
  "Đã tạo quy trình \"/{0}\". Hãy viết nội dung rồi lưu tệp.":
    "Created workflow \"/{0}\". Write the steps and save the file.",
  "+ Tạo quy trình riêng mới...":
    "+ Create new custom workflow...",
  "Chưa có quy trình riêng nào. Tạo quy trình mới?":
    "No custom workflows yet. Create a new one?",
  "Chọn thao tác cho quy trình \"/{0}\"":
    "Choose an action for workflow \"/{0}\"",
  "Đã xóa quy trình \"/{0}\".":
    "Deleted workflow \"/{0}\".",
  "Quy trình \"/{0}\" có chứa khóa bí mật nên app không gửi cho AI. Hãy mở tệp và xóa khóa trước.":
    "The workflow \"/{0}\" contains a secret key, so it was not sent to the AI. Open the file and remove the key first.",
  "Mở tệp để sửa":
    "Open file to edit",
  "Xóa quy trình":
    "Delete workflow",
  "Xóa quy trình \"/{0}\"?":
    "Delete workflow \"/{0}\"?",
  "{0} vào · {1} ra":
    "{0} in · {1} out",
  "{0} lượt gọi":
    "{0} {0|call|calls}",
  "qua máy chủ trên máy này":
    "via a server on this computer",
  "Qua máy chủ trên máy này":
    "Via a server on this computer",
  "phần API key: {0}":
    "API key part: {0}",
  "**Điều nên nhớ về dự án:**":
    "**Worth remembering about this project:**",
  "Còn {0} câu chưa hiện.":
    "{0} more {0|note|notes} not shown.",
  "Ước tính theo bảng giá công khai ngày {0}, không phải hóa đơn thực tế.":
    "Estimate from public prices as of {0}, not an actual bill.",
  "Viết yêu cầu chi tiết cho AI tại đây. Dùng $ARGUMENTS ở chỗ muốn chèn phần gõ thêm sau lệnh.":
    "Write the detailed instructions for the AI here. Put $ARGUMENTS where extra text typed after the command should go.",

  // --- 1.4.0 Part 3: Spec Meeting Mode & AI Role Board ---
  "Solo":
    "Solo",
  "Một AI viết đặc tả ngay.":
    "One AI writes the spec right away.",
  "Meeting":
    "Meeting",
  "Ba AI góp ý và phản biện, bạn chốt rồi mới viết đặc tả.":
    "Three AIs weigh in and debate; you decide before the spec is written.",
  "Sản phẩm":
    "Product",
  "Kỹ thuật":
    "Engineering",
  "Rủi ro":
    "Risk",
  "Góp ý riêng: xong {0}/3":
    "Independent opinions: {0}/3 done",
  "Chủ trì đang tổng hợp ý kiến":
    "Summarizing agreements and trade-offs",
  "Phản biện: {0} chỗ trái ý":
    "Debate: {0} {0|point|points} of disagreement",
  "Cuộc họp đã dừng vì một AI tự ý sửa tệp trong bản sao chỉ đọc.":
    "The meeting stopped because an AI edited files in the read-only copy.",
  "Chưa đủ góc nhìn để mở cuộc họp (cần ít nhất 2 AI trả lời). Hãy thử chế độ Solo hoặc kiểm tra kết nối AI.":
    "Not enough perspectives to hold a meeting (at least 2 AIs must respond). Try Solo mode or check your AI connections.",
  "Kết quả cuộc họp":
    "Meeting summary",
  "{0} lượt gọi AI":
    "{0} AI {0|call|calls}",
  "Vòng {0}":
    "Round {0}",
  "Đã thống nhất ({0})":
    "Agreed ({0})",
  "Thống nhất sau phản biện":
    "Agreed after debate",
  "Cần bạn chọn":
    "Needs your decision",
  "Câu hỏi cho bạn":
    "Questions for you",
  "Câu trả lời của bạn (có thể bỏ trống)":
    "Your answer (optional)",
  "Ý bổ sung cho vòng sau hoặc khi viết đặc tả (không bắt buộc)":
    "Extra instructions for the next round or spec (optional)",
  "Bỏ trống sẽ ghi vào Câu hỏi còn mở, AI không tự điền.":
    "Leave blank to keep under Open Questions; AI will not guess.",
  "Góp ý của từng vai":
    "Each role's notes",
  "Khuyến nghị":
    "Recommendation",
  "Dùng lại được":
    "Can reuse",
  " Tái sử dụng: {0}":
    " Reuse: {0}",
  "Lưu ý":
    "Concerns",
  "Câu hỏi":
    "Questions",
  "Vắng: {0}":
    "Absent: {0}",
  "Cả ba vai đang dùng cùng một AI nên góc nhìn có thể giống nhau.":
    "All three roles use the same AI, so their views may overlap.",
  "Đổi phân vai":
    "Change roles",
  "Chốt thành đặc tả":
    "Write spec",
  "Đã chốt đặc tả":
    "Spec written",
  "Đang viết 3 tệp đặc tả theo quyết định của bạn":
    "Writing the 3 spec files from your decisions",
  "Họp thêm (4 đến 7 lượt AI)":
    "Meet another round (4 to 7 AI calls)",
  "Bỏ cuộc họp":
    "Discard meeting",
  "Đã đóng":
    "Closed",
  "Chốt thành đặc tả.":
    "Write the spec.",
  "Họp thêm một vòng.":
    "Meet for another round.",
  "Thử lại tổng hợp.":
    "Retry the summary.",
  "Cuộc họp trước đang chờ bạn chốt.":
    "The previous meeting is waiting for your decision.",
  "Chưa lưu được cài đặt đội AI. Kiểm tra tệp settings.json rồi thử lại.":
    "Could not save the AI team settings. Check settings.json and try again.",
  "Chưa tổng hợp được kết quả cuộc họp.":
    "Could not summarize the meeting notes.",
  "Thử lại tổng hợp":
    "Retry summary",
  "Đã bỏ qua tệp ngoài thư mục đặc tả: {0}":
    "Ignored files outside the spec folder: {0}",
  "AI chưa xuất ra tệp đặc tả hợp lệ trong .vibecode/specs/.":
    "The AI did not output valid spec files under .vibecode/specs/.",
  "Tùy chỉnh đội AI":
    "Customize AI Team",
  "Tùy chỉnh đội AI…":
    "Customize AI Team…",
  "Bàn phân vai AI":
    "AI Role Board",
  "Phân vai cho Team, Autopilot và Meeting":
    "Assign roles for Team, Autopilot, and Meeting",
  "Đã lưu":
    "Saved",
  "Đặt lại mặc định":
    "Reset defaults",
  "Xong":
    "Done",
  "Kéo AI vào ghế bên dưới, hoặc bấm thẳng vào ghế để chọn.":
    "Drag an AI into a seat below, or click a seat to choose.",
  "Họp: Sản phẩm":
    "Meeting: Product",
  "Họp: Kỹ thuật":
    "Meeting: Engineering",
  "Họp: Rủi ro":
    "Meeting: Risk",
  "Đường dẫn quy trình không hợp lệ hoặc đi qua liên kết.":
    "The workflow path is not valid or goes through a link.",
  "Hãy xác nhận tin cậy thư mục này trước khi lưu quy trình dự án.":
    "Trust this folder before saving a project workflow.",
  "Không xác định được thư mục lưu quy trình trên máy này.":
    "Could not find the workflow folder on this computer.",
  "Đã bỏ qua mở trang vì trang web đã thay đổi.":
    "Skipped opening the site because the site configuration changed.",
  "AI chưa viết đủ cả 3 tệp đặc tả. Cuộc họp vẫn mở để bạn bấm viết lại nếu cần.":
    "The AI did not output all 3 spec files yet. The meeting stays open so you can generate them again if needed.",
  "Đổi ngôn ngữ giao diện":
    "Switch interface language",
  "Chuyển nhanh giữa Tiếng Việt và English":
    "Quickly switch between Tiếng Việt and English",
  "Tự động (theo máy)":
    "Automatic (follow computer)",
  "Chọn ngôn ngữ giao diện":
    "Choose interface language",
  "Đang dùng":
    "In use",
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
  "Đường dẫn không được phép: {0}":
    "Path not allowed: {0}",
  "Không cho phép truy cập qua liên kết: {0}":
    "Access through a symlink is not allowed: {0}",
  "URL không hợp lệ: {0}":
    "Invalid URL: {0}",
  "Chỉ cho phép truy cập địa chỉ HTTPS công khai.":
    "Only public HTTPS URLs are allowed.",
  "Không đặt thông tin đăng nhập trong URL.":
    "Do not put credentials in the URL.",
  "Đã chặn địa chỉ nội bộ: {0}":
    "Blocked internal address: {0}",
  "Đã chặn địa chỉ IP nội bộ: {0}":
    "Blocked internal IP address: {0}",
  "Đã chặn tên miền trỏ về IP nội bộ: {0}":
    "Blocked domain resolving to an internal IP: {0}",
  "Cho phép AI chạy lệnh kiểm tra?":
    "Allow AI to run a check command?",
  "Cho phép AI đọc trang web công khai?":
    "Allow AI to read a public web page?",
  "Cho phép gọi công cụ MCP \"{0}\" ({1})?":
    "Allow calling MCP tool \"{0}\" ({1})?",
  "{0} chưa hoàn thành sau {1} lượt gọi công cụ.":
    "{0} did not finish after {1} tool calls.",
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
  "Chạy bộ kiểm thử AI cục bộ":
    "Run local AI eval suite",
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
  "Tên máy chủ MCP":
    "MCP server name",
  "Địa chỉ MCP (HTTPS hoặc localhost)":
    "MCP URL (HTTPS or localhost)",
  "Nhập Bearer token cho {0}":
    "Enter Bearer token for {0}",
  "MCP \"{0}\" hoạt động ({1} công cụ).":
    "MCP \"{0}\" is working ({1} {1|tool|tools}).",
  "Cho phép 1 lần":
    "Allow once",
  "Từ chối":
    "Decline",
  "Chưa có bộ kiểm thử .vibecode/evals/*.eval.json hoặc promptfooconfig.yaml.":
    "No .vibecode/evals/*.eval.json or promptfooconfig.yaml suites found.",
  "Chọn bộ kiểm thử AI Eval":
    "Choose an AI Eval suite",
  "Eval \"{0}\": đạt {1}/{2} ({3}%), P95 {4}ms, hồi quy: {5}.":
    "Eval \"{0}\": {1}/{2} passed ({3}%), P95 {4}ms, regressions: {5}.",
  "Đã tạo {0}.":
    "Created {0}.",
  "Autopilot · vòng {0} (không giới hạn)":
    "Autopilot · round {0} (unlimited)",
  "Tùy chỉnh thời gian...":
    "Custom duration...",
  "Nhập số phút hoặc giờ (ví dụ: 45, 90m, 6h)":
    "Enter minutes or hours (e.g. 45, 90m, 6h)",
  "Không giới hạn thời gian":
    "No time limit",
  "Chạy tới khi hoàn thành mục tiêu (cẩn thận tốn hạn mức / tiền API)":
    "Run until the goal is finished (watch your quota / API spend)",
  "Autopilot: thời gian tùy chỉnh":
    "Autopilot: custom duration",
  "Nhập số phút hoặc giờ (ví dụ: 45, 90m, 1.5h, 6h — tối đa 168h)":
    "Enter minutes or hours (e.g. 45, 90m, 1.5h, 6h — up to 168h)",
  "Nhập thời gian hợp lệ từ 1 phút đến 168 giờ (ví dụ: 45, 90m, 6h).":
    "Enter a valid duration between 1 minute and 168 hours (e.g. 45, 90m, 6h).",
  "Autopilot: giới hạn số vòng (tùy chọn)":
    "Autopilot: round limit (optional)",
  "Nhập số vòng tối đa (1–500), hoặc để trống để không giới hạn số vòng.":
    "Enter maximum rounds (1–500), or leave blank for unlimited rounds.",
  "Để trống = không giới hạn số vòng":
    "Leave blank = unlimited rounds",
  "Nhập số nguyên từ 1 đến 500, hoặc để trống.":
    "Enter a whole number from 1 to 500, or leave blank.",
  "VD: Internal Docs MCP":
    "e.g. Internal Docs MCP",
  "Mở FDE Workbench":
    "Open FDE Workbench",
  "Quản lý MCP, chạy AI Eval và xem Run Trace":
    "Manage MCP servers, run AI Evals, and inspect Run Traces",
  "Chạy kiểm thử AI (Eval)":
    "Run AI Evals",
  "Chạy bộ Golden Dataset .eval.json trong dự án":
    "Run .eval.json Golden Dataset suites in this project",
  "Xuất tài liệu bàn giao":
    "Generate Handover Runbook",
  "Tạo docs/HANDOVER.md từ cấu trúc dự án":
    "Create docs/HANDOVER.md from the project structure",
  "Đã chuyển sang FDE: AI ưu tiên kiểm thử Eval, bảo mật và bàn giao vận hành.":
    "Switched to FDE: AI prioritizes Eval checks, security, and operational handover.",
  "Chuyển giữa Vibe, Teach và FDE":
    "Switch between Vibe, Teach, and FDE",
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
  "Tóm tắt bớt tin nhắn cũ, vẫn giữ nút hoàn tác tệp":
    "Summarize older messages while keeping file undo history",
  "Chọn hoặc tạo đặc tả khác":
    "Switch or create another spec",
  "Quản lý nhiều đặc tả theo tính năng hoặc lỗi cần sửa":
    "Manage multiple specs by feature or bugfix",
  "Chạy kiểm tra trước khi commit":
    "Run pre-commit checks",
  "Chạy các lệnh onBeforeCommit trong .vibecode/hooks.json":
    "Run onBeforeCommit commands from .vibecode/hooks.json",
  "Tự kiểm tra khi lưu hoặc commit (Hooks)":
    "Auto-checks on save or commit (Hooks)",
  "Mở và bật/tắt .vibecode/hooks.json cho dự án":
    "Open and toggle .vibecode/hooks.json for this project",
  "Bảng trực tiếp Đội AI (/live-feed)":
    "AI Live Feed (/live-feed)",
  "Xem luồng suy nghĩ, góp ý giữa chừng và bàn tròn @vai-trò":
    "Watch live reasoning, steer mid-run, and ask @role roundtable",
  "Hãy đợi lượt trả lời hiện tại xong rồi mới nén cuộc trò chuyện.":
    "Wait for the current reply to finish before compacting the chat.",
  "Cuộc trò chuyện này còn ngắn, chưa cần nén.":
    "This conversation is still short and does not need compacting yet.",
  "Cho phép và chạy":
    "Allow and run",
  "Tắt Hooks":
    "Disable Hooks",
  "Các lệnh trong package.json vừa thay đổi nên cần bạn xác nhận lại:":
    "Scripts in package.json changed, so please confirm again:",
  "Hook này muốn chạy các lệnh sau trong thư mục dự án:":
    "This Hook wants to run the following commands in the project folder:",
  "Bật Hooks cho Vibecode":
    "Enable Hooks in Vibecode",
  "Đã mở .vibecode/hooks.json. Hiện Event Hooks đang tắt — bạn có muốn bật ngay không?":
    "Opened .vibecode/hooks.json. Event Hooks are currently off — enable them now?",
  "Chưa có lệnh onBeforeCommit nào đang bật trong .vibecode/hooks.json.":
    "No enabled onBeforeCommit checks found in .vibecode/hooks.json.",
  "Kiểm tra trước khi commit đã đạt.":
    "Pre-commit checks passed.",
  "Vẫn tiếp tục":
    "Continue anyway",
  "Kiểm tra trước khi commit chưa đạt.":
    "Pre-commit checks failed.",
  "Bản xem trước của tệp này không còn trong bộ nhớ tạm.":
    "The preview snapshot for this file is no longer in temporary memory.",
  "Bạn":
    "You",
  "Ngắt và làm lại vai":
    "Interrupt and rerun role",
  "Đã đạt giới hạn ngắt vai":
    "Role interrupt limit reached",
  "Chỉ đạo chung":
    "Team guidance",
  "Bàn tròn":
    "Roundtable",
  "Tính năng mới (Feature)":
    "New feature (Feature)",
  "Đầy đủ yêu cầu, thiết kế và việc cần làm":
    "Full requirements, design, and task checklist",
  "Sửa lỗi (Bugfix)":
    "Bug fix (Bugfix)",
  "Tái hiện lỗi, nguyên nhân gốc và test chống hồi quy":
    "Reproduction steps, root cause, and regression tests",
  "Việc nhỏ (Quick)":
    "Quick task (Quick)",
  "Gọn nhẹ 2–5 đầu việc nhỏ":
    "Lightweight 2–5 checklist items",
  "Chọn loại đặc tả mới":
    "Choose the new spec type",
  "Tên đặc tả mới":
    "New spec title",
  "Ví dụ: Thanh toán QR, Sửa lỗi đăng nhập...":
    "Example: QR checkout, Fix sign-in bug...",
  "Mã thư mục đặc tả (.vibecode/specs/<mã>)":
    "Spec folder slug (.vibecode/specs/<slug>)",
  "Chỉ dùng chữ thường a-z, số 0-9 và dấu gạch ngang (2–48 ký tự, khác 'default').":
    "Use only lowercase a-z, digits 0-9, and hyphens (2–48 characters, not 'default').",
  "+ Tạo đặc tả mới...":
    "+ Create new spec...",
  "Đang mở":
    "Active",
  "Chọn hoặc tạo đặc tả dự án":
    "Switch or create a project spec",
  "Vẫn nén tin cũ":
    "Compact older messages anyway",
  "Một số tin nhắn cũ vẫn còn tệp đề xuất chưa áp dụng. Nếu nén bây giờ, các bản đề xuất cũ đó sẽ được đóng lại (tệp đã áp dụng vẫn giữ nút Hoàn tác).":
    "Some older messages still have unapplied proposed files. Compacting now closes those older proposals (already applied files keep their Undo button).",
  "Duyệt lệnh Hook \"{0}\"?":
    "Approve Hook \"{0}\" commands?",
  "Đặc tả ({0}): {1}":
    "Spec ({0}): {1}",
  "Đã nén gọn {0} tin nhắn cũ.":
    "Compacted {0} older {0|message|messages}.",
  "Họp đặc tả":
    "Spec Meeting",
  "Kiểm tra xung đột":
    "Decision Gate",
  "Trước kế hoạch":
    "Before Plan",
  "Gộp thay đổi":
    "Merge",
  "Hoàn tất":
    "Done",
  "Đưa vào chỉ dẫn bước tới":
    "Promote to next-step guidance",
  "Các phiên chat":
    "Chat sessions",
  "Làn song song 1":
    "Parallel Lane 1",
  "Làn song song 2":
    "Parallel Lane 2",
  "Dòng suy nghĩ trực tiếp, 2 làn viết code song song và thảo luận bàn tròn sẽ hiện tại đây. Bạn cũng có thể đặt câu hỏi chỉ-đọc cho @all ở ô bên dưới.":
    "Live reasoning, parallel coder lanes, and roundtable replies appear here. You can also ask @all a read-only roundtable question below.",
  "Đang chờ hết bước…":
    "Pausing after step…",
  "Tạm dừng sau bước này":
    "Pause after this step",
  "Bảng trực tiếp Đội AI":
    "AI Live Feed",
  "Dừng":
    "Stop",
  "Các chặng thực thi":
    "Execution stages",
  "Chọn vai nhận chỉ dẫn":
    "Choose guidance recipient",
  "Thảo luận bàn tròn hoặc chỉ đạo bước kế tiếp":
    "Roundtable discussion or next-step guidance",
  "Hỏi bàn tròn @all (chỉ đọc) hoặc gửi chỉ dẫn cho bước tới (Enter để gửi)…":
    "Ask @all in read-only roundtable or send next-step guidance (Enter to send)…",
  "Ngắt vai đang chọn, khôi phục bản sao của bước đó và chạy lại theo chỉ dẫn mới":
    "Interrupt the selected role, restore that step's copy checkpoint, and rerun with new guidance",
  "Ngắt & Đổi hướng":
    "Interrupt & Redirect",
  "Đã ẩn {0} bước cũ":
    "Hid {0} older {0|step|steps}",
  "Xem trước bản sao (chỉ đọc): {0}":
    "Copy preview (read-only): {0}",
  "Mẫu cơ bản":
    "Starter templates",
  "Không gian nhóm tự chủ":
    "Self-hosted team spaces",
  "Mẫu thực chiến FDE":
    "FDE production templates",
  "Tính năng":
    "Feature",
  "Đặc tả chung":
    "Default spec",
  "Chọn bộ đặc tả":
    "Select active spec",
  "Đặc tả mới":
    "New spec",
  "Tìm đặc tả…":
    "Search specs…",
  "Tìm đặc tả":
    "Search specs",
  "Không tìm thấy đặc tả phù hợp":
    "No matching specs",
  "Đặc tả tính năng mới":
    "New feature spec",
  "Đặc tả sửa lỗi":
    "New bugfix spec",
  "Đặc tả nhanh":
    "New quick spec",
  "Ẩn thông báo Hook":
    "Dismiss Hook notice",
  "Chạy rà soát":
    "Run review",
  "Xem diễn biến đội AI":
    "View AI Live Feed",
  "Tệp này có xung đột đã được AI Trọng tài gộp ngữ nghĩa. Hãy bấm Xem khác biệt trước khi Áp dụng.":
    "This file had a conflict resolved by the AI Semantic Merge Arbiter. Review View diff before clicking Apply.",
  "Đã gộp bằng AI — hãy xem Diff":
    "AI-merged — review Diff",
  "Mẫu dự án FDE & AI":
    "FDE & AI starters",
  "Không gian nhóm tự chủ (Cloudflare + D1)":
    "Self-hosted team spaces (Cloudflare + D1)",
  "Tạm dừng":
    "Paused",
  "Mở bảng trực tiếp":
    "Open Live Feed",
  "Tiến độ thực hiện":
    "Execution progress",
  "Ghim ngữ cảnh này cho cuộc trò chuyện":
    "Pin this context for this chat",
  "Đang chạy Hook \"{0}\"…":
    "Running Hook \"{0}\"…",
  "Hook \"{0}\" báo lỗi khi chạy {1}.":
    "Hook \"{0}\" failed while running {1}.",
  "Hook \"{0}\" báo lỗi.":
    "Hook \"{0}\" failed.",
  "Hook \"{0}\" sẵn sàng rà soát.":
    "Hook \"{0}\" is ready to review.",
  "Đã tóm tắt {0} tin nhắn trước đó":
    "Summarized {0} earlier {0|message|messages}",
  "{0} vai đang chạy":
    "{0} active {0|role|roles}",
  "Đang dùng ngữ cảnh: {0}":
    "Active context: {0}",
  "Ghim ngữ cảnh {0}":
    "Pin context {0}",
  "Tắt ngữ cảnh {0}":
    "Dismiss context {0}",
  "Bật ngữ cảnh: {0}":
    "Enable context: {0}",
  "Đang mở bàn tròn chỉ đọc":
    "Running read-only roundtable",
  "Viết đặc tả":
    "Write spec",
  "[Cảnh báo: scripts trong package.json đã thay đổi so với bản bạn đã duyệt]":
    "[Warning: scripts in package.json changed since your approval]",
  "Bàn tròn đã dừng vì một AI tự ý sửa tệp trong bản sao chỉ đọc.":
    "Roundtable stopped because an AI modified files inside the read-only copy.",
  "Đã gộp thay đổi trùng vùng của hai nhánh.":
    "Merged overlapping edits from both parallel branches.",
  "Đã tạm dừng sau bước hiện tại.":
    "Paused after the current step.",
  "Đã tiếp tục lượt chạy.":
    "Resumed the run.",
  "Không khôi phục sạch bản sao sau khi ngắt vai đang sửa tệp. Đã dừng lượt chạy để bảo vệ dự án.":
    "Could not cleanly restore the workspace copy after interrupting a writable role. Stopped the run to protect the project.",
  "Đã ngắt để chạy lại theo chỉ dẫn mới.":
    "Interrupted to rerun with updated guidance.",
  "Đã gộp sạch thay đổi từ 2 nhánh viết song song.":
    "Cleanly merged changes from both parallel coder branches.",
  "Cùng một lỗi lặp lại sau lượt sửa đầu — chuyển cho AI viết code thứ hai đổi hướng xử lý":
    "Identical failure repeated after the first fix round — switching to the secondary coder for a fresh approach",
  "Đã dừng vòng tự sửa sớm vì cùng một lỗi xuất hiện liên tiếp mà chưa đổi được hướng giải quyết.":
    "Stopped the auto-fix loop early because the exact same failure repeated without progress.",
  "Kiểm tra":
    "Check",
  "{0} · chạy lại theo chỉ dẫn mới":
    "{0} · rerunning with new guidance",
  "{0} · chuyển sang AI dự phòng":
    "{0} · switching to fallback AI",
  "Đang nhờ Trọng tài AI gộp xung đột trên {0}":
    "Asking AI Merge Arbiter to resolve conflict in {0}",
  "Trọng tài AI đã gộp {0} (cần bạn xem Diff trước khi áp dụng).":
    "AI Merge Arbiter resolved {0} (review Diff before applying).",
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
  "Không thể nén vì lịch sử Hoàn tác của các lượt cũ vượt quá giới hạn lưu trữ.":
    "Cannot compact because the Undo history from older turns exceeds the storage limit.",
};
