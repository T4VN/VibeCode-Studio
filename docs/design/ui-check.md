# Thiết kế: UI Check cho Team và Autopilot

| | |
|---|---|
| Trạng thái | **Giai đoạn 1 đã làm (mở rộng cho Kiểm tra sau khi áp dụng ở 1.4.0).** Tắt sẵn, chỉ báo lỗi, chặn Internet |
| Ngày | 2026-12-25 (cập nhật 2026-12-27) |
| Phạm vi | `packages/vscode-extension`, chế độ Team, Autopilot, lịch chạy và Kiểm tra sau khi áp dụng (`post-apply-check.ts`) |
| Liên quan | [Agent CLI và multi-agent](agent-cli-multi-agent.md) |

> **Cập nhật 1.4.0 (2026-12-27):** Người dùng cũng có thể chọn `UI Check` trong danh sách **Kiểm tra sau khi áp dụng** (`vibecode.postApplyCheck`, lưu trong `workspaceState` kèm bản chụp `approvedScripts` và `SiteSource`). Khi chạy trên thư mục dự án thật, nếu **Xem thử** (`LivePreview.activeOriginFor(root)`) đang mở sẵn cùng thư mục thì `runUiCheck` tái sử dụng trực tiếp địa chỉ đó (`existingOrigin`, `targetLabel: "project"`) để không mở chồng máy chủ thứ hai và không đóng máy chủ của người dùng khi xong. Nếu `package.json` hoặc cách mở trang web thay đổi so với lần duyệt, app hỏi lại bằng hộp thoại xác nhận; tệp do `Accept edits` tự ghi luôn chờ người dùng bấm **Chạy kiểm tra**. Kết quả `UI Check` vẫn chỉ hiện cho người dùng, không tạo nút **Nhờ AI sửa** và không bao giờ đi vào câu nhắc của AI.
>
> **Cập nhật 2.0.0 (2027-01-01):** Bước **Kiểm thử** của Studio dùng lại `runUiCheck()` trên trang đang xem thử (`existingOrigin`), rồi làm từng kịch bản trong `.vibecode/ui-flows/*.yaml` bằng trình duyệt ẩn (`ui-testing/flow-runner.ts`). Không dùng AI. Chưa thử được không tính là đạt.

## 1. Tóm tắt

Hiện Team chỉ chạy lệnh kiểm tra và cho Reviewer đọc diff. Một trang web có thể qua cả hai bước mà mở ra vẫn trắng. UI Check thêm một bước: **app mở trang vừa sửa bằng trình duyệt ẩn, rồi báo lỗi cho người dùng.**

1. Trang chạy trong bản sao tạm, không phải dự án thật.
2. App dùng Edge hoặc Chrome có sẵn trên máy, với profile trống. Không tải thêm trình duyệt hay thư viện.
3. App tự thu lỗi, không gọi AI nên không tốn hạn mức.
4. Kết quả chỉ tới người dùng. Không agent nào nhận báo cáo, nên nội dung trang không thể ra lệnh cho agent.
5. Không kiểm tra được thì ghi rõ **"chưa kiểm tra"**, không coi là đạt.

**Không làm:** điều khiển chuột, bàn phím hay ứng dụng khác của người dùng, dùng profile trình duyệt thật, mở trang ngoài máy, tự đăng nhập, cấp MCP hoặc shell cho agent.

Ý tưởng mở thử kết quả lấy từ [freefall](https://github.com/walidboulanouar/freefall). Thiết kế này không dùng code của họ.

## 2. Vị trí trong quy trình

```mermaid
flowchart TD
  CO[Coder và vai after-code] --> CK[Lệnh kiểm tra]
  CK -->|Lỗi, còn lượt sửa| CO
  CK --> RV[Reviewer đọc diff]
  RV -->|Lỗi nghiêm trọng, còn lượt sửa| CO
  RV --> UI[UI Check]
  UI --> OUT[Diff chờ Áp dụng + kết quả UI Check]
```

- UI Check chạy một lần khi cả lượt đã xong, trong [agent-controller.ts](../../packages/vscode-extension/src/agents/agent-controller.ts), ngoài vòng lặp của `runTeam()`.
- Danh sách thay đổi được chụp trước đó, nên file do dev server sinh ra không lọt vào diff.
- Autopilot chỉ kiểm tra sau vòng cuối, và chỉ khi bản sao đúng là kết quả của vòng hoàn chỉnh gần nhất. Lỗi không được chuyển sang vòng sau.

## 3. Mở trang

| Dự án | Cách mở |
|---|---|
| Có script `dev` trong `package.json` | Chạy `dev` bằng npm, pnpm hoặc yarn, chọn theo file lock. App đọc địa chỉ `localhost` mà lệnh in ra |
| Không có script `dev`, có `index.html` ở thư mục gốc | Máy chủ file tĩnh nhỏ trong app, chỉ nghe ở `127.0.0.1`, cổng ngẫu nhiên. Không chạy lệnh nào của dự án |
| Khác (PHP, .NET, Python, monorepo nhiều app) | Chưa hỗ trợ ở bản đầu, ghi "chưa kiểm tra" |

- App chỉ dùng địa chỉ do chính tiến trình nó khởi động in ra. Không đoán cổng, để không mở nhầm dev server người dùng đang chạy.
- Máy chủ tĩnh không trả file bí mật (`isSecretFile`), symlink hay file ngoài bản sao.
- Bản sao không có `node_modules`. Khi có script `dev`, app đề xuất thêm lệnh cài gói, kể cả khi dự án không có test. Dự án không có file lock thì cài bằng `npm install --no-package-lock`.
- Bản sao không có `.env`. Trang cần biến môi trường có thể không chạy được. Vì vậy **server không lên thì ghi "chưa kiểm tra"**: app không phân biệt được lỗi code với thiếu cấu hình.

### Trang nào được mở

Luôn mở `/`. Khi UI Check có thể chạy, schema của Planner có thêm `pages`: tối đa 3 đường dẫn bị yêu cầu này ảnh hưởng. App chỉ nhận đường dẫn bắt đầu bằng một dấu `/`, và hiện chúng trong kế hoạch để người dùng duyệt.

Mỗi trang mở ở hai cỡ: **375 x 812** (mobile) và **1280 x 800** (desktop).

## 4. Trình duyệt

- Tìm theo thứ tự: đường dẫn người dùng đặt, Edge, Chrome, Chromium ở thư mục cài mặc định và `PATH`. Không có thì ghi "chưa kiểm tra".
- Chạy `--headless=new` với `--user-data-dir` là thư mục tạm mới, xóa sau khi xong. Không có cookie, mật khẩu hay extension của người dùng.
- Điều khiển bằng Chrome DevTools Protocol qua `--remote-debugging-pipe`. Cách này không mở cổng mạng, và không cần WebSocket, thứ mà Node 20 trong các bản VS Code cũ chưa bật sẵn.
- **Không bao giờ** dùng `--no-sandbox` hoặc `--disable-web-security`.
- Chặn tải file xuống và chặn trang chính chuyển ra ngoài `localhost`, `127.0.0.1` hoặc `[::1]`.
- Chặn mọi tài nguyên từ Internet, gồm font, ảnh và script từ CDN. Khi script hoặc CSS bị chặn, lỗi JavaScript và trang trắng chỉ còn là ghi chú, kèm lời giải thích, để không báo sai.

**Đã thử trên Windows 11 (2026-12-25)** bằng một script tạm, với Edge 159 và Chrome 159: cả hai điều khiển được qua pipe mà không cần thư viện, bắt được exception, `console.error` và file 404, chặn được chuyển hướng ra ngoài, chụp được ảnh và xóa được profile. Khởi động mất dưới 0,5 giây. **Chưa thử** trên macOS và Linux.

## 5. Kiểm tra những gì

| Phát hiện | Mức |
|---|---|
| Trang `/` không mở được hoặc trả mã 400 trở lên | Phải sửa |
| Exception JavaScript không được bắt | Phải sửa |
| Trang trắng: không có chữ, ảnh, SVG, canvas, video hay ô nhập | Phải sửa |
| Script hoặc CSS của chính trang không tải được | Phải sửa |
| Trang do Planner đề xuất trả 404 (có thể Planner đoán sai) | Ghi chú |
| `console.error`, ảnh hỏng, request khác bị lỗi | Ghi chú |
| Tràn ngang ở cỡ mobile, thiếu thẻ viewport | Ghi chú |
| Tài nguyên từ Internet, do UI Check chặn | Ghi chú |

- Cả hai mức đều chỉ hiện cho người dùng. AI không tự sửa.
- Bỏ qua lỗi thiếu `favicon.ico`.
- Đo tràn ngang phải so với 375, không so với `innerWidth`. Khi thử, trang thiếu thẻ viewport báo `innerWidth` là 981 nên phép so đó không thấy lỗi.
- Trang được coi là tải xong sau sự kiện `load` cộng 1,5 giây. Không chờ mạng im hẳn, vì dev server giữ kết nối liên tục.
- Trang do Planner đề xuất trả mã 5xx cũng là lỗi phải sửa.
- Lỗi có từ trước cũng bị tính ở bản đầu. Giai đoạn 2 sẽ so với trang gốc.

## 6. Kiểu dữ liệu

```ts
export type UiCheckStatus = "passed" | "problems" | "not-run";

export interface UiFinding {
  readonly level: "must-fix" | "note";
  readonly page: string;
  readonly viewport: "mobile" | "desktop" | "both";
  readonly message: string;
}

export interface UiCheckReport {
  readonly status: UiCheckStatus;
  /** Why it did not run, in words for the user. */
  readonly reason?: string;
  readonly browser?: string;
  readonly pages: readonly string[];
  /** Asked for, but not opened in time. */
  readonly skipped: readonly string[];
  readonly findings: readonly UiFinding[];
}
```

`status` là `problems` khi có ít nhất một lỗi phải sửa. `TeamOutcome` có thêm `uiCheck?: UiCheckReport`. Không dùng lại `CheckResult`, vì `passed: boolean` không diễn tả được "chưa kiểm tra".

## 7. Trải nghiệm người dùng

**Duyệt:** danh sách lệnh kiểm tra có thêm một dòng `UI Check: npm run dev` hoặc `UI Check: mở index.html`. Bỏ chọn thì lượt đó không chạy UI Check. Dự án không có web hoặc UI Check đang tắt thì không thấy dòng này.

**Kết quả:** thêm một dòng cạnh phần Kiểm tra:

- `UI Check: không thấy lỗi khi mở trang (...). Hãy tự xem lại giao diện.`
- `UI Check: 1 lỗi cần sửa (...). AI chưa sửa các lỗi này.`
- `UI Check: chưa kiểm tra.` kèm lý do

"Không thấy lỗi" chỉ có nghĩa là không thấy lỗi trong bảng ở mục 5. App không được viết là giao diện đúng hoặc đẹp.

**Cài đặt mới:**

| Tên | Mặc định | Phạm vi |
|---|---|---|
| `vibecode.agents.uiCheck` | `false`. Khi bật, vẫn phải duyệt ở mỗi lượt | `application` |
| `vibecode.agents.browserPath` | trống | `machine`, để dự án không trỏ tới file độc |

## 8. An toàn

| Rủi ro | Cách xử lý |
|---|---|
| Dev server chạy code do agent viết trên máy người dùng | Giống lệnh kiểm tra hiện nay: người dùng duyệt nguyên văn lệnh. **Bản sao tạm không phải sandbox** |
| Agent sửa script `dev` rồi app chạy | So `scripts` với bản đã duyệt như hiện nay. Team hỏi lại. Autopilot và lịch chạy ghi "chưa kiểm tra" |
| Autopilot phải chờ người dùng | UI Check không bao giờ hỏi. Mọi trở ngại đều thành "chưa kiểm tra" |
| Lịch cũ tự có thêm bước mới | `Schedule` có thêm trường `uiCheck`. Lịch lưu trước đó không có trường này nên không chạy UI Check |
| Dev server ghi thêm file vào bản sao | Danh sách thay đổi đã chụp trước khi chạy, và bản sao bị xóa sau đó. File sinh ra không lọt vào diff |
| Tiến trình còn sót | Luôn dừng cây tiến trình của đúng PID do app tạo, kể cả khi lỗi, hết giờ hoặc bấm Dừng. Chờ dừng xong mới xóa bản sao |
| Trang chứa câu lệnh lừa agent | Không agent nào nhận báo cáo. Chữ từ trang được bỏ định dạng và giới hạn độ dài trước khi hiện |
| Lộ dữ liệu | Trình duyệt không kết nối Internet. Bản sao không có file bí mật, profile trình duyệt trống |

Script cài gói và dev server có thể tự gọi mạng. UI Check không chặn việc này, giống các lệnh kiểm tra hiện nay.

## 9. Giới hạn thời gian

| Bước | Tối đa |
|---|---|
| Dev server in ra địa chỉ và trả lời | 60 giây |
| Mỗi lần mở trang | 15 giây |
| Cả UI Check | 3 phút |

Hết giờ khi một trang đang tải: giữ kết quả các trang đã xong và ghi rõ trang chưa kiểm tra. Nếu `/` chưa xong thì cả bước là "chưa kiểm tra".

## 10. Thay đổi trong code

| File | Thay đổi |
|---|---|
| `agents/ui-check.ts` (mới) | Điều phối, phân loại lỗi, viết báo cáo. Không dùng `vscode` |
| `agents/browser.ts` (mới) | Tìm trình duyệt, chạy, giao tiếp qua pipe. Không dùng `vscode` |
| `agents/site-server.ts` (mới) | Chạy script `dev` hoặc máy chủ tĩnh, đọc địa chỉ. Không dùng `vscode` |
| `cli-process.ts` | Cho đặt biến môi trường thêm (`BROWSER=none`), đọc stderr theo luồng, xuất `killTree` |
| `orchestrator.ts` | Thêm `pages` vào kế hoạch |
| `agent-controller.ts` | `pickChecks()` trả cả lệnh và lựa chọn UI Check, đề xuất lệnh cài gói, gọi UI Check khi cả lượt đã xong |
| `schedule.ts`, `extension.ts` | Lưu và truyền `uiCheck` |
| `team-report.ts` | Hiện kết quả và các trang trong kế hoạch |
| `package.json` | Hai cài đặt ở mục 7 |

`AGENTS.md` mục 3 và `docs/huong-dan-su-dung.md` đã được cập nhật theo.

## 11. Kiểm thử

- **Phân loại và báo cáo:** sự kiện mẫu, gồm gộp trùng, cắt độ dài, favicon và thiếu viewport.
- **Dev server giả bằng Node:** in địa chỉ có mã màu, in ra stderr, thoát sớm, không bao giờ lên, và tạo thêm file.
- **Máy chủ tĩnh:** `..`, symlink và `.env` đều bị từ chối.
- **Orchestrator:** chỉ hỏi Planner về trang khi cần, và chỉ nhận đường dẫn hợp lệ.
- **Autopilot và lịch:** không có câu hỏi nào, lịch cũ không chạy UI Check.
- **Trình duyệt thật:** trang mẫu có từng loại lỗi. Tự bỏ qua nếu máy không có Edge hoặc Chrome.
- **Làm tay:** dự án Vite, Next.js và HTML thuần trên Windows, macOS và Linux. Sau mỗi lần, không còn tiến trình hay thư mục tạm.

## 12. Các giai đoạn

| # | Nội dung | Xong khi |
|---|---|---|
| 1 | Toàn bộ phần trên | Trang trắng do lỗi JavaScript được phát hiện và báo cho người dùng |
| 2 | So với trang gốc để chỉ báo lỗi mới, hiện ảnh chụp cho người dùng xem trước khi Apply | Lỗi có từ trước không bị báo lại |
| 3 | Tùy chọn gửi lỗi cho Coder, gửi ảnh cho agent đọc được ảnh, chạy quy tắc web Việt Nam trên HTML đã dựng | Reviewer nhận xét được bố cục |
| Sau | Bấm nút và điền form theo kịch bản | Cần thiết kế riêng |

Mỗi giai đoạn sau là một PR.

## 13. Quyết định đã chốt

Bản nháp đề xuất ngược lại ở cả ba điểm. Đây là lựa chọn đã được duyệt:

| # | Câu hỏi | Đã chốt | Đổi lại |
|---|---|---|---|
| 1 | Bật sẵn hay tắt sẵn? | **Tắt sẵn** | Người dùng phải tự bật trong Cài đặt |
| 2 | Lỗi có tự gửi lại Coder không? | **Không**, chỉ báo lỗi | Không tốn thêm hạn mức, nhưng muốn sửa thì phải gửi yêu cầu mới |
| 3 | Trang có được tải từ Internet không? | **Không** | Kín hơn, nhưng trang dùng CDN chỉ kiểm tra được một phần |
