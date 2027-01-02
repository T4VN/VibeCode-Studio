import type { DeployFile } from "../types.ts";
import { type FlowStep, formatUiFlow, type UiFlow, UI_FLOW_DIR } from "../ui-flow.ts";
import type { StarterLanguage } from "./shared.ts";

/** The tests that come with a ready-made project. They only do what leaves nothing behind on a server. */

const on = (role: string) => (action: "click" | "check", name: string): FlowStep => ({ action, role, name });
const button = (name: string): FlowStep => on("button")("click", name);
const link = (name: string): FlowStep => on("link")("click", name);
const fill = (name: string, value: string): FlowStep => ({ action: "fill", role: "textbox", name, value });
const see = (text: string): FlowStep => ({ action: "expectText", text });
const notSee = (text: string): FlowStep => ({ action: "expectNoText", text });

const flow = (slug: string, title: string, steps: readonly FlowStep[], more: Partial<UiFlow> = {}): DeployFile => ({
  path: `${UI_FLOW_DIR}/${slug}.yaml`,
  content: formatUiFlow({ title, viewport: "desktop", startPath: "/", steps, ...more }),
});

export function starterFlows(id: string, lang: StarterLanguage): DeployFile[] {
  const t = (vi: string, en: string): string => (lang === "vi" ? vi : en);
  switch (id) {
    case "landing":
      return [
        flow("contact", t("Khách bấm Liên hệ thì thấy cách liên lạc", "A visitor who clicks Get in touch sees how to reach you"), [link(t("Liên hệ với tôi", "Get in touch")), see("Email:"), see(t("Điện thoại", "Phone"))]),
        flow("about-on-phone", t("Trên điện thoại vẫn đọc được phần giới thiệu", "The introduction can be read on a phone"), [link(t("Giới thiệu", "About")), see(t("Tôi giúp được gì", "What I can help with")), see(t("Cách bạn làm việc", "How you work"))], { viewport: "mobile" }),
      ];
    case "react-vite": {
      const [field, add, task] = [t("Việc mới", "New task"), t("Thêm", "Add"), t("Mua sữa", "Buy milk")];
      return [
        flow("add-task", t("Thêm một việc thì việc đó hiện trong danh sách", "A new task shows up in the list"), [see(t("Chưa có việc nào.", "No tasks yet.")), fill(field, task), button(add), see(task), { action: "expectValue", role: "textbox", name: field, value: "" }]),
        flow("empty-task", t("Bấm Thêm khi chưa viết gì thì không thêm việc", "Add without any text adds no task"), [button(add), see(t("Chưa có việc nào.", "No tasks yet."))]),
        flow("finish-and-delete", t("Đánh dấu xong rồi xóa việc", "Finish a task, then delete it"), [
          fill(field, task), button(add), on("checkbox")("check", task), { action: "expectValue", role: "checkbox", name: task, value: "true" }, button(t("Xóa", "Delete")), notSee(task),
        ]),
      ];
    }
    case "online-shop": {
      const shirt = t("Áo thun mẫu", "Sample T-shirt");
      const add = button(`${t("Thêm vào giỏ", "Add to cart")}: ${shirt}`);
      const order = t("Đặt hàng", "Place order");
      return [
        flow("add-to-cart", t("Thêm hai áo thì giỏ hàng tính đúng tiền", "Two shirts in the cart cost the right amount"), [add, add, see("(2)"), see(t("Tổng cộng: 360.000 ₫", "Total: $36.00"))]),
        flow("filter-by-group", t("Lọc theo nhóm chỉ hiện hàng của nhóm đó", "The filter only shows items of that group"), [button(t("Đồ dùng", "Home")), see(t("Cốc sứ mẫu", "Sample mug")), notSee(shirt)]),
        flow("place-order", t("Điền đủ thông tin thì đặt được hàng", "An order with all details goes through"), [
          add, fill(t("Họ tên", "Name"), t("Khách thử", "Test customer")), fill(t("Điện thoại", "Phone"), "0900000000"), fill(t("Địa chỉ giao hàng", "Delivery address"), t("Địa chỉ thử", "Test address")),
          on("checkbox")("check", t("Tôi đồng ý cho cửa hàng dùng thông tin trên để giao hàng, theo chính sách quyền riêng tư.", "I agree that the shop uses these details to deliver my order, as its privacy policy says.")),
          button(order), see(t("Đây là cửa hàng mẫu nên đơn hàng chưa được gửi đi.", "This is a sample shop, so the order was not sent.")),
        ]),
        flow("remove-from-cart", t("Bớt hết hàng thì không còn nút Đặt hàng", "An empty cart has no Place order button"), [add, see(order), button(`${t("Bớt", "Remove one")} ${shirt}`), notSee(order)]),
        flow("contact-on-phone", t("Trên điện thoại mở được trang liên hệ", "The contact page opens on a phone"), [link(t("Liên hệ", "Contact")), see(t("Gửi khiếu nại", "Complaints"))], { viewport: "mobile" }),
      ];
    }
    case "team-content-planner":
      return [flow("empty-item", t("Bấm Thêm khi chưa điền thì không lưu gì", "Add without any details saves nothing"), [button(t("Thêm đầu việc", "Add item")), notSee(t("Đã thêm vào lịch nội dung.", "Added to content board."))])];
    case "team-mood-board":
      return [flow("empty-option", t("Bấm Đề xuất khi chưa điền thì không lưu gì", "Propose without any details saves nothing"), [button(t("Đề xuất phương án", "Propose option")), notSee(t("Đã thêm phương án mới.", "Option added."))])];
    case "team-event-hub":
      return [flow("empty-rsvp", t("Chưa điền tên thì không đăng ký được", "Nobody can sign up without a name"), [button(t("Xác nhận tham dự", "Confirm RSVP")), notSee(t("Đã ghi nhận đăng ký tham dự.", "RSVP confirmed."))])];
    case "fde-rag-chatbot":
      return [flow("refund-question", t("Hỏi về đổi trả thì nhận đúng câu trả lời", "A question about refunds gets the right answer"), [fill(t("Câu hỏi của bạn", "Your question"), t("Chính sách đổi trả mấy ngày?", "How many days is the refund window?")), button(t("Hỏi", "Ask")), see(t("trong vòng 7 ngày", "within 7 days"))])];
    case "fde-automation-hybrid":
      return [flow("empty-request", t("Bấm Gửi khi chưa điền thì không gửi gì", "Submit without any details sends nothing"), [button(t("Gửi yêu cầu", "Submit")), notSee(t("Đang gửi...", "Submitting..."))])];
    case "fde-ops-portal":
      return [flow("tickets", t("Mở trang thì thấy các tác vụ", "The tickets are there when the page opens"), [see("OPS-101"), see("OPS-102")])];
    default:
      return [];
  }
}
