/** The chat, the settings, sign-in, Git, feedback and what fits nowhere else. */
export const CORE_UI_TEXTS_EN: Readonly<Record<string, string>> = {
  "Sửa lỗi":
    "Bug fixing",
  "Ẩn thông báo lỗi này": "Dismiss this error",
  "Dự án có {0} thư viện chưa cài.": "{0} {0|library is|libraries are} not installed yet.",
  "Chọn nhanh vài ý để AI làm đúng hơn": "A few quick choices, so that the AI builds what you want",
  "Bỏ qua": "Skip",
  "Đang xem có cần hỏi thêm gì không": "Checking whether anything needs to be asked",
  "AI đang hỏi bạn: {0}": "The AI has a question: {0}",
  "Kiểm tra máy": "Check this computer",
  "Đang kiểm tra": "Checking",
  "Đã có đủ công cụ để làm web": "All tools for websites are ready",
  "Nên cài hoặc cập nhật: {0}": "Install or update: {0}",
  "Đã có": "Ready",
  "Bản cũ": "Old version",
  "Chưa có": "Not found",
  "Trang tải chính thức": "Official download",
  "Chép lệnh": "Copy command",
  "Đã chép": "Copied",
  "Đã áp dụng {0} tệp ở phiên trước": "{0} {0|file|files} applied in an earlier session",
  "Không còn bản lưu cũ của {0} để hoàn tác.": "The old version of {0} is no longer saved, so it cannot be undone.",
  "Có tệp không khôi phục được.": "Some files cannot be restored.",
  "App không giữ bản cũ của các tệp sau, vì chúng chứa khóa bí mật, quá lớn hoặc bản lưu đã bị xóa:\n{0}":
    "The app has no old version of these files, because they hold secret keys, are very large, or the saved version was deleted:\n{0}",
  "Khôi phục phần còn lại": "Restore the others",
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
  "Vibecode: Nhờ AI sửa lỗi này":
    "Vibecode: Fix this problem with AI",
  "Nhờ AI sửa lỗi":
    "Fix with AI",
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
  "{0} và {1} tệp khác":
    "{0} and {1} more {1|file|files}",
  "Đã ghi {0} tệp: {1}.":
    "Wrote {0} {0|file|files}: {1}.",
  "Không ghi tệp nào.":
    "No file was written.",
  "Giữ nguyên {0}.":
    "Kept {0}.",
  "Đã hủy lượt chạy.":
    "The run was cancelled.",
  "Không lưu được lịch cho thư mục này.":
    "Could not save the schedule for this folder.",
  "Đặt lịch: mục tiêu":
    "Schedule: goal",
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
  "Đã thêm vào {0}. Từ giờ mọi AI đều đọc ghi chú này.":
    "Added to {0}. From now on every AI reads this note.",
  "Chưa lưu được. Nếu {0} đang sửa dở, hãy lưu tệp rồi thử lại.":
    "Could not save. If {0} has unsaved edits, save it and try again.",
  " Vào Cài đặt để cài hoặc đăng nhập.":
    " Install it or sign in under Settings.",
  " Vào Cài đặt để cập nhật.":
    " Update it in Settings.",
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
  "Đang tìm các AI của bạn":
    "Looking for your AIs",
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
  "Tất cả các gói":
    "All packs",
  "Debug và Git (GitLens, Error Lens, ESLint, Prettier)":
    "Debug and Git (GitLens, Error Lens, ESLint, Prettier)",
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
  "Thêm hoặc đổi gì đó ở đoạn này":
    "Add or change something here",
  "Lỗi cần sửa":
    "Bug",
  "Đoạn này đang chạy sai":
    "This code does the wrong thing",
  "Lỗi gì đang xảy ra?":
    "What goes wrong?",
  "Cần làm gì với đoạn này?":
    "What should be done here?",
  "Hãy viết vài chữ.":
    "Write a few words.",
  "Đúng ra phải thế nào? Có thể để trống.":
    "What should happen instead? You can leave this empty.",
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
  "Hãy mở một tệp của dự án và bôi đen đoạn code trước.":
    "Open a file of the project and select the code first.",
  "Tệp này không nằm trong dự án đang mở.":
    "This file is not in the open project.",
  "Chọn lệnh kiểm tra":
    "Choose checks",
  "Chọn lệnh kiểm tra sau khi áp dụng":
    "Choose post-apply checks",
  "Đổi lệnh":
    "Change checks",
  "Đã áp dụng tệp. Chạy kiểm tra?":
    "Files applied. Run the checks?",
  "Đã dừng vì có thay đổi mới.":
    "Stopped because of newer changes.",
  "Không chạy được lệnh: {0}":
    "Could not run the command: {0}",
  "Dừng kiểm tra":
    "Stop check",
  "Đang kiểm tra sau khi áp dụng: {0}":
    "Checking after apply: {0}",
  "Kiểm tra sau khi áp dụng: đạt {0}/{1} lệnh.":
    "Post-apply check: {0}/{1} {1|command|commands} passed.",
  "Dự án này chưa có lệnh kiểm tra tự động hoặc trang web để mở.":
    "This project has no automated check commands or website to open yet.",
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
  "dự án này":
    "this project",
  "máy này":
    "this computer",
  "Dự án này (.vibecode/workflows)":
    "This project (.vibecode/workflows)",
  "Máy này (dùng cho mọi dự án)":
    "This computer (available in all projects)",
  "Tên lệnh (gõ sau dấu /, ví dụ: kiem-tra-pr)":
    "Command name (typed after /, e.g. review-pr)",
  "Ví dụ: Kiểm tra bảo mật và test trước khi đăng":
    "Example: Check security and tests before publishing",
  "Mở tệp để sửa":
    "Open file to edit",
  "Viết yêu cầu chi tiết cho AI tại đây. Dùng $ARGUMENTS ở chỗ muốn chèn phần gõ thêm sau lệnh.":
    "Write the detailed instructions for the AI here. Put $ARGUMENTS where extra text typed after the command should go.",
  "Solo":
    "Solo",
  "Meeting":
    "Meeting",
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
  "Đã đóng":
    "Closed",
  "Thử lại tổng hợp.":
    "Retry the summary.",
  "Cuộc họp trước đang chờ bạn chốt.":
    "The previous meeting is waiting for your decision.",
  "Chưa lưu được cài đặt đội AI. Kiểm tra tệp settings.json rồi thử lại.":
    "Could not save the AI team settings. Check settings.json and try again.",
  "Thử lại tổng hợp":
    "Retry summary",
  "Tùy chỉnh đội AI":
    "Customize AI Team",
  "Tùy chỉnh đội AI…":
    "Customize AI Team…",
  "Tự động (theo máy)":
    "Automatic (follow computer)",
  "Chọn ngôn ngữ giao diện":
    "Choose interface language",
  "Đang dùng":
    "In use",
  "Đã tạo {0}.":
    "Created {0}.",
  "Cho phép và chạy":
    "Allow and run",
  "Các lệnh trong package.json vừa thay đổi nên cần bạn xác nhận lại:":
    "Scripts in package.json changed, so please confirm again:",
  "Kiểm tra trước khi commit đã đạt.":
    "Pre-commit checks passed.",
  "Vẫn tiếp tục":
    "Continue anyway",
  "Kiểm tra trước khi commit chưa đạt.":
    "Pre-commit checks failed.",
  "Bạn":
    "You",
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
  "Ví dụ: Thanh toán QR, Sửa lỗi đăng nhập...":
    "Example: QR checkout, Fix sign-in bug...",
  "Chỉ dùng chữ thường a-z, số 0-9 và dấu gạch ngang (2–48 ký tự, khác 'default').":
    "Use only lowercase a-z, digits 0-9, and hyphens (2–48 characters, not 'default').",
  "Đang mở":
    "Active",
  "Vẫn nén tin cũ":
    "Compact older messages anyway",
  "Một số tin nhắn cũ vẫn còn tệp đề xuất chưa áp dụng. Nếu nén bây giờ, các bản đề xuất cũ đó sẽ được đóng lại (tệp đã áp dụng vẫn giữ nút Hoàn tác).":
    "Some older messages still have unapplied proposed files. Compacting now closes those older proposals (already applied files keep their Undo button).",
  "Đã nén gọn {0} tin nhắn cũ.":
    "Compacted {0} older {0|message|messages}.",
  "Tính năng":
    "Feature",
  "Chạy rà soát":
    "Run review",
  "Xem diễn biến đội AI":
    "View AI Live Feed",
  "Tệp này có xung đột đã được AI Trọng tài gộp ngữ nghĩa. Hãy bấm Xem khác biệt trước khi Áp dụng.":
    "This file had a conflict resolved by the AI Semantic Merge Arbiter. Review View diff before clicking Apply.",
  "Đã gộp bằng AI — hãy xem Diff":
    "AI-merged — review Diff",
  "Tạm dừng":
    "Paused",
  "Mở bảng trực tiếp":
    "Open Live Feed",
  "Tiến độ thực hiện":
    "Execution progress",
  "Ghim ngữ cảnh này cho cuộc trò chuyện":
    "Pin this context for this chat",
  "Đã tóm tắt {0} tin nhắn trước đó":
    "Summarized {0} earlier {0|message|messages}",
  "Đang dùng ngữ cảnh: {0}":
    "Active context: {0}",
  "Ghim ngữ cảnh {0}":
    "Pin context {0}",
  "Tắt ngữ cảnh {0}":
    "Dismiss context {0}",
  "Bật ngữ cảnh: {0}":
    "Enable context: {0}",
};
