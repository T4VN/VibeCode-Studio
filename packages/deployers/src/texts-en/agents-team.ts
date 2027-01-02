/** The AIs and their limits, Team, Autopilot, the role board and the live feed. */
export const AGENTS_TEAM_TEXTS_EN: Readonly<Record<string, string>> = {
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
  "Cài {0}":
    "Install {0}",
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
  "AI đã sửa các lệnh trong package.json và bạn chưa đồng ý chạy.":
    "The AI changed the scripts in package.json and you have not agreed to run them.",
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
  "Giao diện web":
    "Web interface",
  "Bảo mật":
    "Security",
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
  "Không chép {0} vì đường dẫn đi qua một liên kết.":
    "{0} was not copied because its path goes through a link.",
  "Không gộp {0} vì đường dẫn đi qua một liên kết.":
    "{0} was not merged because its path goes through a link.",
  "Autopilot đã dừng. Có {0} tệp thay đổi đang chờ bạn áp dụng trong khung chat.":
    "Autopilot stopped. {0} changed {0|file is|files are} waiting for you to apply in the chat.",
  "Autopilot đã dừng và không thay đổi gì. Lý do có trong khung chat.":
    "Autopilot stopped and changed nothing. The reason is in the chat.",
  "Autopilot cần làm việc gì?":
    "What should Autopilot do?",
  "Cửa sổ đã đóng khi AI đang làm nên tin này chưa xong. Hãy nhắn lại nếu bạn vẫn muốn làm.":
    "The window closed while the AI was working, so this message is not done. Send it again if you still want it.",
  "Đã dừng trả lời.":
    "Stopped.",
  "không chạy được":
    "could not run",
  "chưa có API key. Vào Cài đặt để chọn AI.":
    "no API key yet. Choose an AI in Settings.",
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
  "Nhập API key cho {0}. Key được lưu trong kho khóa của hệ điều hành.":
    "Enter the API key for {0}. It is kept in the key store of the operating system.",
  "Đã lưu API key cho {0}.":
    "Saved the API key for {0}.",
  "Đã xóa mọi API key đã lưu.":
    "Deleted all saved API keys.",
  "Team và Autopilot":
    "Team and Autopilot",
  "Gửi":
    "Send",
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
  "Chạy kiểm tra":
    "Run checks",
  "Chưa xong sau {0} phút: {1}":
    "Not finished after {0} {0|minute|minutes}: {1}",
  "Lệnh kiểm tra đã sửa thêm: {0}":
    "The checks also changed: {0}",
  "UI Check · đang mở thử trang web":
    "UI Check · opening website",
  "UI Check chỉ mở trang chạy ngay trên máy này.":
    "UI Check only opens pages running on this computer.",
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
  "Cả ba vai đang dùng cùng một AI nên góc nhìn có thể giống nhau.":
    "All three roles use the same AI, so their views may overlap.",
  "Đổi phân vai":
    "Change roles",
  "Bàn phân vai AI":
    "AI Role Board",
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
  "Đường dẫn không được phép: {0}":
    "Path not allowed: {0}",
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
  "Cho phép 1 lần":
    "Allow once",
  "Từ chối":
    "Decline",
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
  "Ngắt và làm lại vai":
    "Interrupt and rerun role",
  "Đã đạt giới hạn ngắt vai":
    "Role interrupt limit reached",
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
  "{0} vai đang chạy":
    "{0} active {0|role|roles}",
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
};
