import { tr } from "@vibecode/studio-ui";
import type { WorkflowSummary } from "./workflows.ts";

/** Everything a user can start from the "/" list of the message box, in one place. */
export interface CommandEntry {
  readonly id: string;
  readonly name: string;
  readonly hint: string;
  readonly keys?: string;
  /** Text for the message box, for something that is typed. */
  readonly insert?: string;
  /** A command of the editor. */
  readonly command?: string;
  /** What a button of the panel sends. */
  readonly message?: { readonly type: string; readonly [key: string]: string };
}

export interface CommandGroup {
  readonly title: string;
  readonly items: readonly CommandEntry[];
}

export function listCommands(workflows: readonly WorkflowSummary[] = []): CommandGroup[] {
  return [
    {
      title: tr("Trò chuyện"),
      items: [
        { id: "remember", name: "/remember", hint: tr("Ghi điều mọi AI cần nhớ về dự án này"), insert: "/remember " },
        { id: "compact", name: "/compact", hint: tr("Tóm tắt bớt tin nhắn cũ, vẫn giữ nút hoàn tác tệp"), command: "vibecode.compactChat" },
        { id: "mention", name: tr("@ nhắc tới tệp"), hint: tr("Chọn tệp hoặc thư mục để AI xem"), insert: "@" },
        { id: "attach", name: tr("Gửi kèm ảnh hoặc tệp"), hint: tr("Hoặc dán bằng Ctrl+V, kéo thả vào ô chat"), message: { type: "pickAttachments" } },
        { id: "new-chat", name: tr("Chat mới"), hint: tr("Mở tab mới, chat cũ vẫn còn"), message: { type: "clearChat" } },
        { id: "model", name: tr("Đổi AI và model"), hint: tr("Chọn AI trả lời trong chat"), message: { type: "pickModel" } },
        { id: "teach", name: tr("Đổi cách trả lời"), hint: tr("Chuyển giữa Vibe, Teach và FDE"), command: "vibecode.toggleTeachMode" },
      ],
    },
    ...(workflows.length > 0
      ? [
          {
            title: tr("Quy trình của bạn"),
            items: workflows.map(
              (wf): CommandEntry => ({
                id: `workflow:${wf.slug}`,
                name: `/${wf.slug}`,
                hint: `${wf.title} · ${wf.scope === "project" ? tr("dự án này") : tr("máy này")}`,
                insert: `/${wf.slug} `,
              }),
            ),
          },
        ]
      : []),
    {
      title: tr("Code"),
      items: [
        { id: "new-app", name: tr("Tạo ứng dụng mới"), hint: tr("Từ một mẫu chạy được ngay"), command: "vibecode.createFromTemplate" },
        { id: "explain", name: tr("Giải thích đoạn đang chọn"), hint: tr("Bôi đen code trong tệp trước"), command: "vibecode.explainSelection" },
        { id: "fix", name: tr("Sửa lỗi đang báo"), hint: tr("Gửi các lỗi trong dự án cho AI sửa"), command: "vibecode.fixDiagnostics" },
        { id: "tests", name: tr("Viết test"), hint: tr("Cho tệp đang mở"), command: "vibecode.generateTests" },
        { id: "debug", name: tr("Thiết lập chạy thử"), hint: tr("Tạo cấu hình để nhấn F5 là chạy"), keys: "Ctrl+Alt+D", command: "vibecode.autoConfigureDebug" },
        { id: "run", name: tr("Chạy thử"), hint: tr("Chạy dự án và bắt lỗi"), keys: "F5", command: "vibecode.startDebugging" },
      ],
    },
    {
      title: tr("Đặc tả"),
      items: [
        { id: "spec", name: tr("Tạo đặc tả mới"), hint: tr("Yêu cầu, thiết kế và việc cần làm"), command: "vibecode.newSpec" },
        { id: "spec-switch", name: tr("Chọn hoặc tạo đặc tả khác"), hint: tr("Quản lý nhiều đặc tả theo tính năng hoặc lỗi cần sửa"), command: "vibecode.switchSpec" },
        { id: "spec-add", name: tr("Thêm đoạn đang chọn vào đặc tả"), hint: tr("Thành việc cần làm hoặc lỗi cần sửa"), command: "vibecode.addToSpec" },
        { id: "spec-branch", name: tr("Viết đặc tả từ nhánh Git"), hint: tr("Cho phần code đã làm rồi"), message: { type: "specFromBranch" } },
        { id: "spec-templates", name: tr("Dùng mẫu đặc tả của riêng bạn"), hint: tr("Đặc tả mới viết theo đề mục của bạn"), message: { type: "specTemplates" } },
      ],
    },
    {
      title: tr("Git và đăng web"),
      items: [
        { id: "commit", name: tr("Viết lời commit"), hint: tr("AI đọc thay đổi rồi điền sẵn"), command: "vibecode.generateCommitMessage" },
        { id: "hooks-precommit", name: tr("Chạy kiểm tra trước khi commit"), hint: tr("Chạy các lệnh onBeforeCommit trong .vibecode/hooks.json"), command: "vibecode.runBeforeCommitHooks" },
        { id: "release-notes", name: tr("Viết ghi chú phát hành"), hint: tr("Có gì mới cho người dùng, lấy từ các commit"), message: { type: "releaseNotes" } },
        { id: "preview", name: tr("Xem thử website"), hint: tr("Mở trang web trên máy bạn"), command: "vibecode.livePreview" },
        { id: "check-site", name: tr("Kiểm tra website"), hint: tr("Trang chính sách, luật và SEO"), command: "vibecode.checkWebsite" },
        { id: "security", name: tr("Quét bảo mật nhanh"), hint: tr("Chạy trên máy, không dùng AI"), message: { type: "strixLocalSast" } },
        { id: "deploy", name: tr("Đưa web lên mạng"), hint: tr("Mở tab Đăng web"), message: { type: "switchTab", tab: "deploy" } },
      ],
    },
    {
      title: tr("Tự động hóa"),
      items: [
        { id: "workflow-new", name: tr("Lưu quy trình riêng (/lệnh)"), hint: tr("Biến yêu cầu hay dùng thành lệnh /tên-riêng"), command: "vibecode.createWorkflow" },
        { id: "workflow-manage", name: tr("Quản lý quy trình riêng"), hint: tr("Mở sửa hoặc xóa các lệnh /tên-riêng"), command: "vibecode.manageWorkflows" },
        { id: "hooks-manage", name: tr("Tự kiểm tra khi lưu hoặc commit (Hooks)"), hint: tr("Mở và bật/tắt .vibecode/hooks.json cho dự án"), command: "vibecode.manageHooks" },
        { id: "schedule", name: tr("Đặt lịch cho Autopilot"), hint: tr("AI tự làm vào giờ bạn chọn"), command: "vibecode.addSchedule" },
        { id: "n8n", name: tr("Quy trình n8n"), hint: tr("Tạo bằng AI, đưa lên n8n và bật"), command: "vibecode.n8nView.focus" },
        { id: "cron", name: tr("Lịch chạy trên mạng"), hint: tr("Cron job trên Cloudflare, chạy cả khi tắt máy"), command: "vibecode.cronView.focus" },
      ],
    },
    {
      title: tr("Dự án và cài đặt"),
      items: [
        { id: "live-feed", name: tr("Bảng trực tiếp Đội AI (/live-feed)"), hint: tr("Xem luồng suy nghĩ, góp ý giữa chừng và bàn tròn @vai-trò"), command: "vibecode.openLiveFeed" },
        { id: "fde-workbench", name: tr("Mở FDE Workbench"), hint: tr("Quản lý MCP, chạy AI Eval và xem Run Trace"), command: "vibecode.openFdeWorkbench" },
        { id: "run-evals", name: tr("Chạy kiểm thử AI (Eval)"), hint: tr("Chạy bộ Golden Dataset .eval.json trong dự án"), command: "vibecode.runEvals" },
        { id: "handover", name: tr("Xuất tài liệu bàn giao"), hint: tr("Tạo docs/HANDOVER.md từ cấu trúc dự án"), command: "vibecode.generateHandover" },
        { id: "team-board", name: tr("Bàn phân vai AI"), hint: tr("Phân vai cho Team, Autopilot và Meeting"), command: "vibecode.openTeamBoard" },
        { id: "post-apply-checks", name: tr("Kiểm tra sau khi áp dụng"), hint: tr("Chọn lệnh tự kiểm tra dự án sau khi áp dụng tệp"), command: "vibecode.configurePostApplyChecks" },
        { id: "memory", name: tr("Mở ghi chú dự án"), hint: tr("Xem và sửa những điều AI đang nhớ"), command: "vibecode.openMemory" },
        { id: "settings", name: tr("Cài đặt"), hint: tr("AI, tài khoản, đội AI và dự án"), command: "vibecode.openSettings" },
        { id: "language", name: tr("Đổi ngôn ngữ giao diện"), hint: tr("Chuyển nhanh giữa Tiếng Việt và English"), command: "vibecode.switchLanguage" },
        { id: "api-key", name: tr("Nhập API key"), hint: tr("Khi không dùng tài khoản có sẵn"), command: "vibecode.configureApiKey" },
        { id: "test-ai", name: tr("Kiểm tra kết nối AI"), hint: tr("Thử API key đang dùng"), command: "vibecode.testConnection" },
        { id: "machine", name: tr("Kiểm tra máy"), hint: tr("Máy có đủ công cụ để làm web chưa"), command: "vibecode.checkMachine" },
        { id: "welcome", name: tr("Màn hình chào mừng"), hint: tr("Chọn lại cách làm việc"), command: "vibecode.startOnboarding" },
        { id: "guide", name: tr("Hướng dẫn"), hint: tr("Mở trang hướng dẫn trên website"), message: { type: "openGuide" } },
        { id: "feedback", name: tr("Góp ý"), hint: tr("Gửi lỗi hoặc ý tưởng cho T4VN"), command: "vibecode.giveFeedback" },
      ],
    },
  ];
}

export const findCommand = (id: unknown, workflows: readonly WorkflowSummary[] = []): CommandEntry | undefined =>
  listCommands(workflows).flatMap((group) => group.items).find((item) => item.id === id);
