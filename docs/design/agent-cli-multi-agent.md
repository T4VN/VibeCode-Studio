# Thiết kế: Agent CLI và multi-agent cho Vibecode Desktop

| | |
|---|---|
| Trạng thái | Đã làm giai đoạn 1 đến 4. Với tài khoản thật mới thử lấy danh sách model của Claude Code và Antigravity. **Chưa chạy Chat hay Team với tài khoản, API key hay Ollama thật**, mới chỉ với CLI và máy chủ giả |
| Ngày | 2026-12-24 |
| Phạm vi | `packages/vscode-extension` (bản Desktop). Bản Web không đổi |

> **Cập nhật 1.2.0 (2026-12-27):** Chat đã chạy thật với Claude Code và Antigravity. Grok Build, OpenCode và agent tùy chọn chạy qua Agent Client Protocol (`acp-backend.ts`), luôn trong bản sao tạm. Codex, Grok Build và OpenCode chưa thử với tài khoản thật. Chat có quyền **Tự áp dụng** (có hoàn tác); Team và Autopilot vẫn chờ người dùng bấm Áp dụng.
>
> **Cập nhật 1.4.0 (2026-12-27):** Tách lệnh cài thư viện (`setupCommands`) khỏi `checks` theo `WorkspaceCopy.dependencyFingerprint()` để vòng Retest và các vòng Autopilot kế tiếp không cài lại `node_modules` khi manifest/lockfile không đổi; truyền lỗi mức `"high"` vòng trước vào `Re-review`; nạp `readProjectRulesPrompt()` (`AGENTS.md` / `CLAUDE.md`) cho mọi vai Team và Meeting; chuyển phân vai sang **Bàn phân vai AI** (`team-board.ts`) ở khung phải; bổ sung chế độ **Meeting** chỉ-đọc ở tab Đặc tả (`agents/meeting.ts`), thẻ gợi ý ghi nhớ có ô sửa chữ (`project-memory.ts`), chốt `alwaysAsks()` cho tệp chỉ dẫn AI, và gom token + chi phí ước tính dưới câu trả lời (`agents/usage.ts`).
>
> **Cập nhật 1.5.0 (2026-12-29):** Đồng bộ 3 chế độ làm việc cấp ứng dụng (`vibecode.persona`: `"teach" | "dev" | "fde"`, `scope: "application"`); bổ sung **GitHub Copilot CLI** (`copilot --acp --stdio`, `vibecode.agents.copilotPath`, chặn cờ `--allow-all*`) và **Kiro CLI** qua ACP; mở vòng lặp **Native Tool-Use** (`tool-relay.ts`, `harness-tools.ts`, `api-backend.ts`) kèm checkpoint lưu trước lượt chạy trong `WorkspaceCopy` (thử khôi phục lại từng tệp khi lượt chạy hỏng, dọn thư viện cài dở và hủy bản sao bẩn nếu không khôi phục sạch được) và **MCP Client** có kiểm soát (`mcp-client.ts`, ghim token theo đúng URL chuẩn trong `SecretStorage`, chặn mọi chuyển hướng `3xx`, khóa vai chỉ-đọc ở `allowCommand: false` và MCP `access === "read"`); ra mắt **FDE Workbench** (`fde/fde-workbench.ts`), **Local AI Evals** tương thích Promptfoo (`evals/eval-runner.ts`, tích hợp với **Kiểm tra sau khi áp dụng**), vòng đệm 25 lượt **Run Traces** đã che khóa bí mật trong `workspaceState` (`agents/run-trace.ts`, 0 telemetry) và bộ sinh `docs/HANDOVER.md` (`fde/handover.ts`); mở rộng **Autopilot** từ `15 phút`–`8 giờ`, thời gian tùy chỉnh (`1m`–`168h`, tối đa 12 vòng) hoặc không giới hạn giờ kèm trần `1`–`500` vòng tùy chọn; và nâng cấp gộp 3 chiều **Patience 3-way merge** (`agents/merge3.ts`) có kiểm tra ngữ cảnh từ vựng / va chạm tên khai báo và quét lại khóa bí mật sau khi gộp.
>
> **Cập nhật 1.6.0 (2026-12-29):** Bổ sung **Đa đặc tả (`Multi-Spec`)** theo thư mục con `.vibecode/specs/<slug>/` (`feature | bugfix | quick`, tương thích ngược `"default"`), ngữ cảnh động **Vibecode Powers** (YAML frontmatter tuyến tính 0-dependency trong `workflows.ts` + `onDemandOnly` trên `McpServerConfig`), **Safe Local Event Hooks** (`hooks.ts`, `vibecode.hooks.enabled` mặc định `false`, tái sử dụng `approvedScripts` cho `check` và khóa `permission: "ask"` cho `prompt`), và `extractCrons()` đa nền tảng trong `fde/handover.ts`; đồng bộ cổng chạy lệnh kiểm tra trong bản sao (`vibecode.agents.commandLoopMode`), MCP có kiểm soát (`0o600` temp `--mcp-config` ngoài bản sao với `--strict-mcp-config` cho `claude-code`, HTTP MCP cho ACP) và `allowWebFetch` chống SSRF sang các nhánh CLI/ACP; thêm cầu dao chống lặp lỗi trùng chữ ký (**Circuit-Breaker** `computeFailureSignature()` trong `orchestrator.ts`) và nén hội thoại `/compact` (`compact-chat.ts`, bảo toàn `pendingMeeting` và trọn vẹn `UndoStore`); ra mắt khung phải **Bảng trực tiếp AI (`AI Live Feed`, `live-feed.ts`)** tách dòng `thinking` của cả 4 họ Engine với bộ đệm vòng RAM `200` mục / `256 KiB`, xem Diff tạm chỉ-đọc `vibecode-copy-preview:`, điều hướng giữa lượt `SteeringQueue` (`steer`, `pauseAfterStep`/`resume`, `interruptRole` khôi phục `CopyCheckpoint`), bàn tròn chỉ-đọc `runRoundtableTurn()` (tối đa 1 câu trả lời / vai được gọi / lượt người dùng), chế độ **Sơ đồ luồng (`Flow ↔ Board`)** SVG Cubic Bezier Cấp độ 1 trên `team-board.ts`, và **Trọng tài gộp ngữ nghĩa** tùy chọn (`merge-arbiter.ts`, kiểm chứng neo bất biến `verifyNonConflictAnchorsPreserved()` và luôn bắt buộc duyệt Diff qua `arbiterMergedPaths`); cùng **n8n Quick-Edit** giữ `Ctrl+Z`, đối chiếu siêu dữ liệu tài khoản `{ id, name, type }` trên n8n và 3 mẫu **Không gian nhóm tự chủ** trên Cloudflare Workers + D1 (`starters.ts`).

## 1. Tóm tắt

1. Người dùng Desktop dùng được gói đăng ký sẵn có qua **Claude Code, Codex và Antigravity CLI**. API key và Ollama vẫn giữ nguyên.
2. App **dò, cài khi được đồng ý, và mở trang đăng nhập của chính CLI**. App không đọc hay lưu token.
3. Multi-agent là quy trình cố định do code điều khiển: **Planner → Coder → Reviewer → Kiểm tra**. Mỗi vai chọn được CLI hoặc provider riêng.
4. Agent viết code trong **bản sao tạm** của dự án, có git hay không đều như nhau. Workspace thật chỉ đổi khi người dùng xem diff và bấm Apply.
5. Làm theo 5 giai đoạn, bắt đầu với Claude Code. Các quyết định nằm ở [mục 12](#12-quyết-định).

**Không làm:** CLI trên bản Web, đóng gói sẵn CLI vào bộ cài, dùng chung tài khoản giữa nhiều người, biến CLI thành API model cho phần mềm khác, để agent tự commit, push hoặc deploy.

## 2. Hiện trạng và phần phải sửa

| Hiện tại | Ảnh hưởng |
|---|---|
| `AiProviderId` chỉ có 4 provider HTTP và được bản Web dùng chung ([types.ts](../../packages/studio-ui/src/types.ts)) | Tạo kiểu backend riêng trong extension, không mở rộng kiểu này |
| `runPrompt` gửi một lượt, không kèm lịch sử chat ([extension.ts](../../packages/vscode-extension/src/extension.ts)) | CLI dùng tính năng tiếp tục phiên của chính nó |
| Chỉ có một `#abortController`, và lệnh từ menu vẫn gọi được `runPrompt` khi đang bận | Cần bộ quản lý lượt chạy, mỗi lượt có ID và nút dừng riêng |
| `refresh()` thay toàn bộ HTML của sidebar | Tiến độ agent phải gửi bằng `postMessage`, nếu không sẽ mất nội dung đang gõ |
| `applyGeneratedFilesToWorkspace` chỉ tạo và ghi đè file ([diff-apply.ts](../../packages/vscode-extension/src/diff-apply.ts)) | Cần thêm xóa, đổi tên và phát hiện xung đột |
| Claude qua API bị giới hạn `max_tokens: 4096`, không báo khi bị cắt ([relay.ts](../../packages/studio-ui/src/ai/relay.ts)) | Đã sửa ở giai đoạn 4: giới hạn 64.000 và báo khi bị cắt |

## 3. Kiến trúc

```mermaid
flowchart TD
  UI[Sidebar: Chat / Team] --> RM[RunManager: ID, dừng, tiến độ]
  RM -->|Chat| BE[AgentBackend]
  RM -->|Team| OR[Orchestrator]
  OR --> BE
  OR --> WT[WorkspaceCopy: bản sao tạm]
  OR --> CK[CheckRunner: test, typecheck]
  BE --> CC[Claude Code]
  BE --> CX[Codex]
  BE --> AG[Antigravity]
  BE --> HT[API key, Ollama: relay hiện có]
  WT --> DF[Diff và Apply]
  DF --> WS[Workspace thật]
```

File mới, tất cả trong `packages/vscode-extension/src/agents/`:

| File | Trách nhiệm | Dùng `vscode`? |
|---|---|---|
| `types.ts` | Kiểu dữ liệu chung | Không |
| `cli-process.ts` | Chạy tiến trình, đọc JSONL, timeout, dừng | Không |
| `cli-locator.ts` | Tìm file chạy, đọc phiên bản, trạng thái đăng nhập | Không |
| `models.ts` | Lấy danh sách model của từng CLI và API key, không gọi AI | Không |
| `backends.ts` | Tạo tham số và dịch sự kiện của ba CLI | Không |
| `api-backend.ts` | Cho API key và Ollama làm các vai, qua `relay.ts` | Không |
| `workspace-copy.ts` | Bản sao tạm, tính diff, dọn dẹp | Không |
| `orchestrator.ts` | Quy trình các vai | Không |
| `team-report.ts` | Trình bày kế hoạch và kết quả | Không |
| `change-apply.ts` | Apply, phát hiện xung đột, hoàn tác | Có |
| `agent-controller.ts` | Cài, đăng nhập, nối Chat và Team với sidebar | Có |

Các file không dùng `vscode` test được trực tiếp bằng `node --test` như bộ test hiện tại.

## 4. Giao diện chung

```ts
// Xem packages/vscode-extension/src/agents/types.ts
```

`run()` chỉ trả `ok` khi nhận được sự kiện kết thúc thành công. Mã thoát 0 là chưa đủ, vì `agy` vẫn thoát 0 khi một thao tác bị từ chối quyền.

## 5. Ba CLI

| | Claude Code | Codex | Antigravity |
|---|---|---|---|
| Lệnh chính | `claude -p` | `codex exec --json` | `agy` với `stream-json` |
| Gửi prompt | stdin | stdin (`-`) | stdin, mỗi dòng một JSON |
| Nhận kết quả | `--output-format stream-json --include-partial-messages` | JSONL: `thread.*`, `turn.*`, `item.*` | JSONL: `init`, `step_update`, `result` |
| Chỉ đọc | `--restricted --tools Read,Grep,Glob --permission-prompts none` | `--sandbox read-only` | `--mode plan` (xem ghi chú) |
| Được sửa file | Thêm `Edit,Write` và `--permission-mode acceptEdits` | `--sandbox workspace-write` | `--mode accept-edits` |
| Thư mục làm việc | `cwd` của tiến trình | `-C <dir>` | `cwd` của tiến trình |
| Tiếp tục phiên | `--resume <id>` | `codex exec resume <id>` | `--conversation <id>` |
| Kết quả có cấu trúc | `--json-schema` | `--output-schema <file>` | `--json-schema` |
| Kiểm tra đăng nhập | `claude auth status --json` | `codex login status` | `agy login --status` |
| Đăng nhập | `claude auth login` | `codex login` | `agy login` |

Cờ của Claude Code lấy từ `--help` của bản 2.1.355. Cờ của Codex và Antigravity lấy từ tài liệu, **chưa chạy thử**.

**Ghi chú:**

- **Antigravity:** tài liệu không nói rõ `--mode plan` chặn ghi file đến đâu. Vì vậy cả Chat cũng chạy trong bản sao tạm. Trong Team, nếu một vai chỉ đọc sửa file thì app dừng lượt chạy và báo lỗi.
- **Antigravity:** điều khoản cấm dùng nó làm proxy model cho vòng lặp agent bên ngoài. Mỗi lượt gọi phải giao trọn một nhiệm vụ để `agy` tự hoàn thành.
- **Codex:** bản đầu dùng `codex exec` với phiên đăng nhập của chính Codex. "Sign in with ChatGPT" là lựa chọn khác, nhưng app phải tự giữ và làm mới token, và tính năng đang ở preview.
- **Codex:** khi thư mục làm việc không có git, thêm `--skip-git-repo-check`. Chat giữ `read-only`, còn Coder chỉ được ghi trong bản sao tạm.
- **Không bao giờ dùng** `--dangerously-skip-permissions`, `bypassPermissions`, `danger-full-access` hoặc `--yolo`.

### Chạy tiến trình

- Dùng `spawn` với mảng tham số và `shell: false`. Prompt đi qua stdin, không nằm trên dòng lệnh.
- Trên Windows chỉ nhận file `.exe`. Bản npm tạo shim `.cmd`, cần shell để chạy, nên app sẽ đề nghị cài bản native.
- Tìm CLI theo thứ tự: đường dẫn người dùng đặt, `PATH`, thư mục cài mặc định. Bước cuối cần thiết vì IDE đang mở chưa thấy `PATH` mới sau khi cài.
- Khi bấm Dừng: kết thúc cây tiến trình của đúng PID do app tạo. Trên macOS và Linux, app yêu cầu thoát và chờ 3 giây trước. Windows không có tín hiệu này cho chương trình console.
- Dòng JSON lạ thì bỏ qua và đếm. Nếu không nhận ra sự kiện kết thúc, báo `unsupported-version`.

## 6. Cài đặt và đăng nhập

Thẻ **Dùng gói bạn đang có** trong tab **Cài đặt**, mỗi CLI một dòng:

| Trạng thái | Hiển thị | Nút |
|---|---|---|
| Chưa cài | "Chưa cài" | **Cài** |
| Chưa đăng nhập | Phiên bản | **Đăng nhập** |
| Sẵn sàng | Phiên bản, "Đã đăng nhập" | **Kiểm tra** |
| Bản quá cũ | Phiên bản hiện tại và tối thiểu | **Cập nhật** |

1. Bấm **Cài**: app hiện nguồn tải và nguyên văn lệnh. Người dùng đồng ý thì lệnh chạy trong Terminal để họ thấy toàn bộ quá trình.
2. Bấm **Đăng nhập**: app chạy lệnh đăng nhập của CLI trong Terminal, CLI tự mở trình duyệt.
3. App kiểm tra lại trạng thái khi Terminal đóng hoặc người dùng bấm **Kiểm tra**.

Lệnh cài trên Windows, lấy từ tài liệu chính thức và ghi cố định trong code:

```text
Claude Code   irm https://claude.ai/install.ps1 | iex
Codex         irm https://chatgpt.com/codex/install.ps1 | iex
Antigravity   irm https://antigravity.google/cli/install.ps1 | iex
```

**Tránh trừ tiền ngoài ý muốn:** nếu máy có `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `CODEX_API_KEY` hoặc `GEMINI_API_KEY`, CLI có thể tính phí theo API thay vì dùng gói. App cảnh báo và để người dùng chọn. App không tự xóa biến này, vì điều kiện của Anthropic không cho sản phẩm cài sẵn Claude Code hạn chế cách đăng nhập có sẵn.

Chỉ ghi tên CLI dạng văn bản, ví dụ "Chạy bằng Claude Code". Không dùng logo của các hãng.

## 7. Chat với một agent

Người dùng chọn AI và model bằng nút dưới ô chat, hoặc ở **AI trả lời** trong Cài đặt. Cả hai chỉ liệt kê AI đã kết nối. Mặc định agent **chỉ đọc**: nó tự tìm file cần xem rồi trả về các khối `<vibe-file>`. Cách này dùng lại phần xem diff và Apply sẵn có, đồng thời chạy được khi thư mục chưa có git.

System prompt cho CLI ngắn hơn prompt hiện tại, vì CLI tự đọc được dự án. App chỉ gửi persona, file đang mở, lỗi hiện có và định dạng đầu ra.

## 8. Multi-agent

### Các vai

| Vai | Quyền | Đầu vào | Đầu ra |
|---|---|---|---|
| Planner | Đọc | Yêu cầu | Kế hoạch JSON: việc, file liên quan, tiêu chí xong |
| Coder | Sửa trong bản sao | Kế hoạch đã duyệt, lỗi cần sửa | Thay đổi trong bản sao |
| Reviewer | Đọc | Yêu cầu, tiêu chí, diff | JSON: đạt hoặc danh sách lỗi |
| Kiểm tra | Chạy lệnh đã duyệt | Bản sao | Mã thoát và log |

Vai **Kiểm tra là code thường, không phải AI**. Kết quả test dựa trên mã thoát thật, nên agent không thể tự nhận là test đã qua.

### Quy trình

```mermaid
stateDiagram-v2
  [*] --> Planning
  Planning --> AwaitPlanOk
  AwaitPlanOk --> Coding: duyệt
  AwaitPlanOk --> Planning: yêu cầu sửa
  Coding --> Checking
  Checking --> Coding: lỗi, còn lượt
  Checking --> Reviewing: đạt hoặc hết lượt
  Reviewing --> Coding: có lỗi nặng, còn lượt
  Reviewing --> AwaitApply: đạt hoặc hết lượt
  AwaitApply --> Applied: Apply
  AwaitApply --> Discarded: Bỏ
  Applied --> [*]
  Discarded --> [*]
```

- Người dùng dừng ở hai chỗ: **duyệt kế hoạch** và **Apply**.
- Kiểm tra và Reviewer dùng chung tối đa **2 lượt sửa**. Hết lượt thì vẫn cho xem diff, kèm lỗi còn lại ghi rõ.
- Người dùng bấm Dừng ở bất kỳ bước nào thì toàn bộ lượt chạy dừng và các thay đổi đã có được giữ lại để xem.
- Nên chọn Reviewer khác hãng với Coder để giảm khả năng cả hai mắc cùng một lỗi.

### Cấu hình mặc định

| Bộ | Planner | Coder | Reviewer |
|---|---|---|---|
| Một CLI | CLI đang dùng | CLI đang dùng | CLI đang dùng, phiên mới |
| Kết hợp | Claude Code | Codex | Antigravity |
| Tùy chỉnh | Người dùng chọn | Người dùng chọn | Người dùng chọn |

App chỉ gợi ý bộ có đủ CLI đã sẵn sàng. Khi một agent hết hạn mức, app dùng agent kế tiếp trong danh sách dự phòng do người dùng đặt (`vibecode.agents.fallback`). Danh sách trống (mặc định) thì app hỏi, **không tự chuyển sang API trả phí**.

### API key và Ollama trong Team

Model qua API không tự mở được file, nên app làm thay:

- App gửi danh sách file, `AGENTS.md` và các file mà yêu cầu nhắc tới. Model xin thêm bằng `<vibe-read path="…"/>`, tối đa **5 lượt gửi cho mỗi lần gọi agent**. Chỉ gửi file có trong danh sách, và không bao giờ gửi file bí mật.
- Mỗi lượt gửi tối đa 240.000 ký tự, riêng Ollama và máy chủ tùy chỉnh là 48.000.
- Coder trả về toàn bộ nội dung file trong `<vibe-file>`, hoặc `<vibe-delete path="…"/>` để xóa. App chỉ ghi khi **mọi** đường dẫn đều hợp lệ, câu trả lời không bị cắt, và model đã được xem trọn file mà nó thay. Kiểu xuống dòng của file được giữ nguyên.
- Lỗi key, hết hạn mức hoặc không kết nối được thì app hỏi người dùng chọn agent khác, như với CLI.
- Ollama lặng lẽ bỏ phần đầu của yêu cầu khi vượt mức context (mặc định 4.096 token trên máy có dưới 24 GB VRAM). App đọc mức đang dùng từ `/api/ps` và báo lỗi nếu yêu cầu dài hơn. Nên đặt `OLLAMA_CONTEXT_LENGTH` từ 32.000 trở lên.

Mỗi vai chọn AI và model trong cùng một ô ở Cài đặt (lưu vào `vibecode.agents.roleModels`). Model chung của từng AI nằm ở `vibecode.agents.models`, ví dụ `{ "api-custom": "qwen2.5-coder:7b" }`. Nếu không đặt, provider đang chọn trong Settings dùng model ở đó, các provider khác dùng model mặc định.

### Bản sao tạm và Apply

**Git là lựa chọn của người dùng.** Cách làm giống nhau cho mọi dự án. Thiết kế ban đầu dùng git worktree khi có git, nhưng đã bỏ: worktree cũng phải ghi ra toàn bộ file nên không nhanh hơn, lại để lại dữ liệu trong repo của người dùng.

1. Chép dự án vào thư mục tạm trong `globalStorageUri` và lưu hash từng file. Nếu có git, app dùng `git ls-files` để lấy đúng danh sách file. Nếu không, app tự đọc `.gitignore`.
2. Không chép `node_modules`, `.git`, file bị ignore, `.env*` (trừ file mẫu), `.npmrc`, file khóa và symlink.
3. App tự so bản sao với mốc để tạo diff, không dựa vào lời agent mô tả.
4. Người dùng xem diff rồi Apply từng file hoặc tất cả. File đã bị sửa sau khi chép, đang mở mà chưa lưu, hoặc đã tồn tại thì **không ghi đè**.
5. Xóa file phải được xác nhận riêng. File nhị phân và file không phải UTF-8 chỉ hiển thị, không Apply.
6. Nút **Undo This Apply** trả lại nội dung cũ, và hỏi lại nếu file đã được sửa tiếp. Dữ liệu hoàn tác nằm trong bộ nhớ, mất khi đóng cửa sổ hoặc tạo chat mới.
7. Bản sao bị xóa ngay khi lượt chạy xong. Khi khởi động, app chỉ dọn bản sao còn sót do chính nó tạo và không còn cửa sổ nào dùng.
8. Dự án trên 500 MB hoặc 20.000 file thì app báo dung lượng và hỏi trước khi chép.

Lưu ý: bản sao không có thư mục `.git`, nên lệnh kiểm tra nào cần git sẽ không chạy được.

Bản sao không có `node_modules`. Lần đầu, app đề xuất lệnh chuẩn bị (ví dụ `npm ci`) và lệnh kiểm tra lấy từ `detectProjectTasks`. Người dùng duyệt nguyên văn lệnh ở mỗi lượt chạy, và phải duyệt lại nếu agent sửa `scripts` trong `package.json`. Các lệnh này chạy code do agent viết ngay trên máy người dùng. Không tạo junction tới `node_modules` thật, vì agent hoặc bước dọn dẹp có thể làm hỏng nó.

### Chạy song song

- Planner đề xuất cách chia. App chỉ dùng khi có đúng hai nhóm, đủ mọi bước, bước nào cũng ghi rõ file, và hai nhóm không chung file hay thư mục. Kế hoạch hiện rõ Coder nào làm gì trước khi người dùng duyệt.
- Tối đa 2 Coder, mỗi Coder một bản sao. Chỉ lượt viết đầu tiên chạy song song, các lượt sửa lỗi do một Coder làm.
- Khi gộp, nếu cả hai cùng sửa một chỗ thì giữ phần thứ nhất và làm lại phần thứ hai theo tuần tự.
- Hai Coder cùng hết hạn mức thì app chỉ hỏi một lần. Phần thứ hai lỗi thì phần thứ nhất vẫn được giữ lại để xem.
- Tắt bằng `vibecode.agents.parallelCoders`.

### Giới hạn

| Giới hạn | Mặc định |
|---|---|
| Thời gian mỗi vai | 10 phút |
| Lượt sửa | 2 |
| Tổng số lần gọi agent mỗi yêu cầu | 8 |
| Yêu cầu Team chạy cùng lúc trên một workspace | 1 |

Giao diện hiện số token từng vai nếu CLI trả về. Team tốn hạn mức nhiều hơn Chat, nên app báo số lần gọi tối đa trước khi chạy.

## 9. Bảo mật

| Rủi ro | Cách xử lý |
|---|---|
| Dự án lạ chứa cấu hình hoặc hook độc hại | Tắt CLI khi VS Code chưa tin cậy workspace. Claude Code chạy với `--restricted --strict-mcp-config` |
| Workspace trỏ đường dẫn CLI tới file độc | `vibecode.agents.*Path` chỉ nhận ở cấp máy (`scope: "machine"`) |
| Prompt injection trong mã nguồn | Agent không có quyền chạy shell ở Claude Code. Lệnh kiểm tra phải do người dùng duyệt. Kết quả của agent luôn được coi là dữ liệu |
| Agent ghi ra ngoài bản sao | Dựa vào giới hạn của từng CLI. **Bản sao không phải sandbox**, và app phải nói rõ điều này |
| Lộ token | Không đọc file credential của CLI, không ghi biến môi trường hoặc prompt vào log |
| Code sinh ra chứa secret | Chạy `scanFilesForLeakedSecrets()` trên diff trước khi Apply |
| Dự án lạ đổi địa chỉ máy chủ AI để lấy key và mã nguồn | `vibecode.customBaseUrl` chỉ nhận ở cài đặt của người dùng, không nhận từ dự án |
| Đường dẫn nguy hiểm | Dùng lại `sanitizeRelativeWorkspacePath` cho mọi file Apply |

Codex và Antigravity có thể tự chạy lệnh trong sandbox của chúng. Cần kiểm tra mức giới hạn trên Windows ở giai đoạn 2 và 3.

`AGENTS.md` mục 3 và `SECURITY.md` hiện chỉ mô tả BYOK. Cần thêm quy định: *CLI chỉ có trên Desktop, đăng nhập do CLI tự xử lý, app không lưu token, cấm các cờ bỏ qua quyền.*

## 10. Kiểm thử

- **Unit:** bộ đọc JSONL với dữ liệu mẫu của từng CLI, gồm dòng bị chia đôi, dòng lạ và lỗi quyền có mã thoát 0.
- **CLI giả:** một script Node đóng vai CLI để test treo, timeout, dừng, hết hạn mức và chưa đăng nhập.
- **Bản sao:** xác nhận file của người dùng không đổi, xung đột không bị ghi đè.
- **Không có git:** chạy cùng bộ test trên thư mục thường và máy không có lệnh `git`. Xác nhận `.env` không bị chép và hoàn tác trả lại đúng nội dung cũ.
- **Orchestrator:** backend giả, đi qua mọi nhánh và kiểm tra các giới hạn, gồm chạy song song và xung đột khi gộp.
- **API:** máy chủ giả, gồm câu trả lời bị cắt, đường dẫn nguy hiểm, JSON hỏng, sai key và context quá nhỏ.
- **Chạy thật:** làm tay trên Windows, macOS, Linux với từng CLI. CI không dùng tài khoản thật.

## 11. Các giai đoạn

| # | Nội dung | Xong khi |
|---|---|---|
| 0 | Chạy thử ba CLI trên Windows, lưu JSONL mẫu, trả lời các mục chưa rõ bên dưới | Có dữ liệu mẫu và phiên bản tối thiểu |
| 1 | Lớp chung, cài và đăng nhập, Chat với **Claude Code** | Hỏi, xem diff, Apply và Dừng được mà không cần API key |
| 2 | Thêm **Codex** và **Antigravity** cho Chat | Cả ba qua cùng một bộ test |
| 3 | Bản sao tạm, Apply an toàn, Team tuần tự | Chạy trọn quy trình, không mất thay đổi của người dùng |
| 4 | Provider HTTP trong Team, chạy song song | API key và Ollama làm được các vai |

Mỗi giai đoạn là một PR riêng và dùng được độc lập.

**Còn phải kiểm tra bằng tài khoản thật:**

- `agy` có trả đủ stdout khi được chương trình khác gọi không. Đã có [báo cáo lỗi](https://github.com/google-antigravity/antigravity-cli/issues/76).
- `--mode plan` của `agy` có chặn ghi file không.
- `--restricted` có dùng được cùng `acceptEdits` đúng như thiết kế không.
- Sandbox của Codex trên Windows có cần quyền admin không.
- Mỗi CLI báo hết hạn mức bằng sự kiện nào.

## 11b. Phần thêm sau giai đoạn 4

| Phần | Cách làm | Giới hạn |
|---|---|---|
| Bộ nhớ dự án | File `.vibecode/memory.md`, gửi cho mọi agent. Thêm bằng `/remember …` hoặc từ thẻ gợi ý dưới câu trả lời (có ô sửa chữ, lọc khóa `noteHoldsSecret()`, bật/tắt qua `vibecode.suggestMemory`) | Gửi tối đa 8.000 ký tự, ưu tiên ghi chú mới; không gọi AI phụ để trích ghi chú |
| Quy trình riêng | Tệp Markdown `.vibecode/workflows/<slug>.md` (dự án) hoặc `globalStorageUri/workflows/<slug>.md` (máy này), gọi bằng `/<slug>` trong ô chat (`workflows.ts`) | Không tự chạy lệnh shell, không nâng quyền `vibecode.chatPermission`, chặn tệp có khóa bí mật |
| Bàn phân vai AI | `WebviewPanel` ở khung phải (`team-board.ts`), kéo-thả Pointer Events hoặc bấm/phím trên bộ khóa `vibecode.agents.*` | Vai chuyên gia ngoài `after-code` luôn bị khóa ở quyền chỉ đọc |
| Chế độ Meeting (Đặc tả) | 3 vai (**Sản phẩm**, **Kỹ thuật**, **Rủi ro**) góp ý song song chỉ-đọc trong `WorkspaceCopy`, Chủ trì tổng hợp, các vai trái ý phản biện 1 lượt rồi chờ người dùng chốt trước khi xuất `.vibecode/specs/*.md` (`meeting.ts`) | Tối đa `MAX_MEETING_CALLS` (10) mỗi vòng kể cả AI dự phòng; luôn chờ bấm **Áp dụng** |
| Token & chi phí | Đọc token từ SSE (`relay.ts`) và stdout CLI, tính giá tham khảo theo model (`MODEL_PRICES_REVIEWED` trong `usage.ts`), hiện dưới câu trả lời (`vibecode.showUsage`) | Chỉ là mức ước tính công khai với API key; CLI chỉ hiện thông tin tự báo |
| Agent dự phòng | `vibecode.agents.fallback`, dùng cho Chat, Team, Autopilot và Meeting | Không xoay vòng nhiều tài khoản của cùng một hãng |
| Mẫu đội | `vibecode.agents.template`: chuẩn, sửa lỗi, giao diện, bảo mật, test | Chưa cho người dùng tự tạo mẫu |
| Autopilot | Team chạy nhiều vòng trong **một bản sao tạm**, tự duyệt kế hoạch; hỗ trợ `15 phút`–`8 giờ`, thời gian tùy chỉnh (`1m`–`168h`) hoặc không giới hạn thời gian (kèm trần `1`–`500` vòng tùy chọn) | Lượt chạy có đặt thời gian tối đa 12 vòng (`MAX_AUTOPILOT_ROUNDS`); trần `1`–`500` vòng áp dụng cho chế độ không giới hạn giờ. Script trong `package.json` bị sửa thì lệnh kiểm tra không chạy; kết quả luôn chờ Apply |
| Native Tool-Use & MCP | Vòng lặp gọi tool cho API key / Ollama (`tool-relay.ts`, `harness-tools.ts`, `mcp-client.ts`) kèm checkpoint lưu trước lượt chạy (chỉ giữ thay đổi khi `finishReason === "stop"`; nếu lỗi sẽ thử khôi phục từng tệp, dọn lệnh/thư viện chạy dở và từ chối dùng tiếp bản sao bẩn nếu khôi phục tệp thất bại), ghim Bearer token theo đúng URL chuẩn trong `SecretStorage` và kiểm tra lại cấu hình MCP trực tiếp trước khi gọi | Vai chỉ-đọc bị khóa ở `allowCommand: false` và máy chủ/công cụ MCP chỉ-đọc; mọi chuyển hướng `3xx` đều bị từ chối |
| FDE Workbench, AI Eval & Run Trace | Quản lý MCP, chạy Golden Dataset `.eval.json` / `promptfooconfig.yaml` cục bộ (`eval-runner.ts`), lưu vòng đệm 25 lượt `vibecode.runTraces.v1` trong `workspaceState` (`run-trace.ts`) và xuất `docs/HANDOVER.md` (`handover.ts`) | `.vibecode/evals/**` và `promptfooconfig.*` nằm trong `alwaysAsks()`; Run Trace che khóa bí mật trước khi cắt tiêu đề và không tạo tệp bẩn trong Git |
| Patience 3-way merge & Merge Arbiter | Gộp 3 chiều theo neo dòng duy nhất (`merge3.ts`) cho hai làn Coder song song và hai tab Chat cùng sửa một tệp; khi xung đột và bật `vibecode.agents.semanticMergeArbiter`, `merge-arbiter.ts` (`access: "read"`) gợi ý gộp kèm kiểm chứng `verifyNonConflictAnchorsPreserved()` | Từ chối `isSecretFile()`, `alwaysAsks()`, nhị phân, tệp `> 128 KiB`; mọi tệp trong `arbiterMergedPaths` luôn bắt buộc người dùng xem Diff và bấm **Áp dụng** |
| Đa đặc tả, Powers & Event Hooks | `.vibecode/specs/<slug>/` (`feature \| bugfix \| quick`), YAML frontmatter tuyến tính trong `workflows.ts` (`triggers`, `mcp`, `autoActivate`) và `.vibecode/hooks.json` (`hooks.ts`, `onSave` / `onTaskDone` / `onBeforeCommit`) | Tất cả thuộc `alwaysAsks()`; Powers chỉ giao với `vibecode.mcp.servers` cấp ứng dụng đã bật; Hooks mặc định tắt (`vibecode.hooks.enabled`), `onSave` + `prompt` tốn 0 token khi chưa bấm và khóa `permission: "ask"` |
| Đồng bộ CLI/ACP Harness, Circuit-Breaker & `/compact` | `vibecode.agents.commandLoopMode` (`"off" \| "ask" \| "approved-scripts"`) qua `isIsolatedWorkspaceCopy()` + `authorizeHarnessCommand()`, cầu dao `computeFailureSignature()` trong `orchestrator.ts` và `/compact` (`compact-chat.ts`) | `claude-code` dùng `--strict-mcp-config` với tệp tạm `0o600` ngoài bản sao; ACP giữ `terminal: false` và chỉ nhận MCP `"http"`; `/compact` che secret 2 chiều và giữ nguyên `UndoStore` + `pendingMeeting` |
| `AI Live Feed`, Steering, Roundtable & `Flow ↔ Board` | `LiveFeedPanel` (`live-feed.ts`) tách dòng `thinking` 4 họ Engine, xem Diff tạm chỉ-đọc `vibecode-copy-preview:`, `SteeringQueue` (`steering-queue.ts`), `runRoundtableTurn()` (`meeting.ts`) và chế độ `Sơ đồ luồng` SVG Cubic Bezier trên `team-board.ts` | Bộ đệm RAM tối đa `200` mục / `256 KiB` mỗi `chatId`; `runRoundtableTurn()` khóa cứng `access: "read"` và tối đa 1 câu trả lời / vai được gọi / lượt tin nhắn người dùng |
| Đặt lịch | Lưu trong `workspaceState`, không lưu trong dự án, để dự án tải về không cài sẵn được lịch | Chỉ chạy khi app đang mở dự án đó. Trễ quá 1 giờ thì bỏ qua. Đóng cửa sổ trước khi Apply là mất kết quả |
| Góp ý | Form trong app gọi `POST /api/contact` bằng phiên T4VN | Máy chủ phải chấp nhận phiên của app Vibecode. Khi chưa có, app chép nội dung và mở trang liên hệ |

## 12. Quyết định

| # | Câu hỏi | Quyết định |
|---|---|---|
| 1 | Vibecode Studio có bán hoặc thu phí không? | **Đã chốt: không.** App miễn phí, mã nguồn mở, chạy trên máy người dùng. Nếu sau này thu phí thì phải hỏi OpenAI trước, vì app-server với đăng nhập ChatGPT không dùng được cho dịch vụ thương mại. Tài liệu vẫn không nói rõ về `codex exec` |
| 2 | Cài CLI khi cần hay đóng gói sẵn? | **Đã chốt: cài khi cần**, bằng một nút trong app. Riêng Claude Code đã khoảng 313 MB sau khi cài, trong khi bộ cài Vibecode là 173 MB. Đóng gói Claude Code phải chấp nhận Commercial Terms, còn `agy` chưa thấy điều khoản cho phép |
| 3 | Có bắt buộc duyệt kế hoạch trước khi viết code không? | Có ở bản đầu, sau này thêm tùy chọn bỏ qua |
| 4 | Team có bắt buộc dùng git không? | **Đã chốt: không.** Người dùng tự chọn. Không có git thì app làm việc trên bản sao tạm |

**Điều khoản Antigravity:** trang chính thức cho phép giao diện bên thứ ba và chế độ headless. Tuy vậy, có câu trả lời trên diễn đàn, được cho là của nhân viên Google, nói ngược lại. Nên hỏi Google trước khi phát hành công khai.

## 13. Nguồn

- Claude Code: [điều kiện tích hợp](https://code.claude.com/docs/en/legal-and-compliance), [cài đặt](https://code.claude.com/docs/en/setup), [hạn mức khi dùng `claude -p`](https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan)
- Codex: [mã nguồn và giấy phép](https://github.com/openai/codex), [chạy không tương tác](https://learn.chatgpt.com/docs/non-interactive-mode), [lệnh CLI](https://learn.chatgpt.com/docs/developer-commands?surface=cli), [app-server](https://learn.chatgpt.com/docs/app-server), [Sign in with ChatGPT](https://developers.openai.com/siwc/token-sharing-open-source)
- Antigravity: [điều khoản](https://antigravity.google/terms), [headless](https://antigravity.google/docs/cli/headless.md), [lệnh CLI](https://antigravity.google/docs/cli/reference.md), [quyền](https://antigravity.google/docs/permissions.md?tab=cli), [thảo luận trên diễn đàn](https://discuss.ai.google.dev/t/can-a-third-party-desktop-app-run-the-official-antigravity-cli-with-the-user-s-own-google-ai-pro-ultra-subscription/190447)
