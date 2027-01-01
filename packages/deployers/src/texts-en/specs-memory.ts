/** Specs, spec meetings, project notes, workflows, hooks and the checks after applying files. */
export const SPECS_MEMORY_TEXTS_EN: Readonly<Record<string, string>> = {
  "Không còn trang nào để mở trong kết quả.":
    "There is no page left to open in the result.",
  "package.json hiện không phải JSON hợp lệ.":
    "package.json is not valid JSON right now.",
  "mở index.html":
    "open index.html",
  "mở web bằng {0} ẩn":
    "opens the site in hidden {0}",
  "chưa thấy Edge hoặc Chrome trên máy":
    "no Edge or Chrome found on this computer",
  "Lệnh kiểm tra kết quả":
    "Commands that check the result",
  "Không mở được {0}.":
    "Could not open {0}.",
  "Hãy xác nhận tin cậy thư mục này trước khi chạy dự án.": "Trust this folder before you run the project.",
  "Chưa có lệnh cf của Cloudflare để mở trang.": "Cloudflare's cf command is not there to open the page.",
  "Ghi chú dự án đã có ý này.":
    "The project notes already say this.",
  "Đặc tả: {0}":
    "Spec: {0}",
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
  "Thêm đoạn code này vào đặc tả":
    "Add this code to the spec",
  "Đã thêm vào danh sách việc trong tab Đặc tả.":
    "Added to the task list in the Specs tab.",
  "Viết đặc tả từ nhánh {0}, so với {1}":
    "Write a spec from branch {0}, compared with {1}",
  "Hãy sửa ba tệp mẫu này. Đặc tả mới và AI sẽ viết theo mẫu của bạn.":
    "Edit these three templates. New specs and the AI will follow them.",
  "Tạo đặc tả mới":
    "Create a new spec",
  "Tự kiểm tra sau khi áp dụng tệp?":
    "Run checks automatically after applying files?",
  "Đã dừng kiểm tra.":
    "Checks stopped.",
  "Trang web hoặc lệnh mở trang đã khác lần bạn duyệt. Vẫn mở?":
    "The site or the command that opens it is not the one you approved. Open it anyway?",
  "Các lệnh chạy trên dự án thật của bạn, gồm cả code AI vừa viết. Bỏ chọn lệnh bạn không muốn.":
    "The commands run in your real project, including code the AI just wrote. Clear the ones you do not want.",
  "Chưa chạy kiểm tra vì lệnh trong package.json đã thay đổi.":
    "Checks were skipped because the scripts in package.json changed.",
  "Lệnh trong package.json đã thay đổi kể từ lần bạn duyệt. Vẫn chạy kiểm tra?":
    "The scripts in package.json changed since you approved them. Run the checks anyway?",
  "Chạy và lưu duyệt":
    "Run and update approval",
  "Bỏ qua lần này":
    "Skip this time",
  "Chưa chọn lệnh kiểm tra nào cho dự án này.":
    "No post-apply checks chosen for this project yet.",
  "Đã lưu lệnh kiểm tra sau khi áp dụng.":
    "Saved post-apply checks for this project.",
  "Lưu vào ghi chú dự án?":
    "Save to project notes?",
  "Quản lý quy trình riêng":
    "Manage custom workflows",
  "Lưu quy trình này cho đâu?":
    "Where should this workflow be saved?",
  "Chỉ dùng chữ thường a-z, số 0-9 và dấu gạch ngang (2 đến 40 ký tự), không trùng lệnh có sẵn.":
    "Use only lowercase a-z, digits 0-9 and hyphens (2 to 40 characters), without matching a built-in command.",
  "Tiêu đề ngắn cho quy trình (hiện trong danh sách /)":
    "Short title for this workflow (shown in the / list)",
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
  "Xóa quy trình":
    "Delete workflow",
  "Xóa quy trình \"/{0}\"?":
    "Delete workflow \"/{0}\"?",
  "Một AI viết đặc tả ngay.":
    "One AI writes the spec right away.",
  "Ba AI góp ý và phản biện, bạn chốt rồi mới viết đặc tả.":
    "Three AIs weigh in and debate; you decide before the spec is written.",
  "Kết quả cuộc họp":
    "Meeting summary",
  "{0} lượt gọi AI":
    "{0} AI {0|call|calls}",
  "Vòng {0}":
    "Round {0}",
  "Đã thống nhất ({0})":
    "Agreed ({0})",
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
  "Chốt thành đặc tả.":
    "Write the spec.",
  "Họp thêm một vòng.":
    "Meet for another round.",
  "Chưa tổng hợp được kết quả cuộc họp.":
    "Could not summarize the meeting notes.",
  "Đã bỏ qua tệp ngoài thư mục đặc tả: {0}":
    "Ignored files outside the spec folder: {0}",
  "AI chưa xuất ra tệp đặc tả hợp lệ trong .vibecode/specs/.":
    "The AI did not output valid spec files under .vibecode/specs/.",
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
  "Chạy bộ kiểm thử AI cục bộ":
    "Run local AI eval suite",
  "Hãy đợi lượt trả lời hiện tại xong rồi mới nén cuộc trò chuyện.":
    "Wait for the current reply to finish before compacting the chat.",
  "Cuộc trò chuyện này còn ngắn, chưa cần nén.":
    "This conversation is still short and does not need compacting yet.",
  "Tắt Hooks":
    "Disable Hooks",
  "Hook này muốn chạy các lệnh sau trong thư mục dự án:":
    "This Hook wants to run the following commands in the project folder:",
  "Bật Hooks cho Vibecode":
    "Enable Hooks in Vibecode",
  "Đã mở .vibecode/hooks.json. Hiện Event Hooks đang tắt — bạn có muốn bật ngay không?":
    "Opened .vibecode/hooks.json. Event Hooks are currently off — enable them now?",
  "Chưa có lệnh onBeforeCommit nào đang bật trong .vibecode/hooks.json.":
    "No enabled onBeforeCommit checks found in .vibecode/hooks.json.",
  "Bản xem trước của tệp này không còn trong bộ nhớ tạm.":
    "The preview snapshot for this file is no longer in temporary memory.",
  "Chọn loại đặc tả mới":
    "Choose the new spec type",
  "Tên đặc tả mới":
    "New spec title",
  "Mã thư mục đặc tả (.vibecode/specs/<mã>)":
    "Spec folder slug (.vibecode/specs/<slug>)",
  "+ Tạo đặc tả mới...":
    "+ Create new spec...",
  "Chọn hoặc tạo đặc tả dự án":
    "Switch or create a project spec",
  "Duyệt lệnh Hook \"{0}\"?":
    "Approve Hook \"{0}\" commands?",
  "Đặc tả ({0}): {1}":
    "Spec ({0}): {1}",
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
  "Đang chạy Hook \"{0}\"…":
    "Running Hook \"{0}\"…",
  "Hook \"{0}\" báo lỗi khi chạy {1}.":
    "Hook \"{0}\" failed while running {1}.",
  "Hook \"{0}\" báo lỗi.":
    "Hook \"{0}\" failed.",
  "Hook \"{0}\" sẵn sàng rà soát.":
    "Hook \"{0}\" is ready to review.",
  "Không thể nén vì lịch sử Hoàn tác của các lượt cũ vượt quá giới hạn lưu trữ.":
    "Cannot compact because the Undo history from older turns exceeds the storage limit.",
};
