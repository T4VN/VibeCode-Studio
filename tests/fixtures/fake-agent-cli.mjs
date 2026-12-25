// Stands in for the real CLIs. Usage: node fake-agent-cli.mjs <scenario> <the CLI's own arguments>
import path from "node:path";
import fs from "node:fs";

const [scenario, ...args] = process.argv.slice(2);
const stdin = fs.readFileSync(0, "utf8");
const out = (value) => process.stdout.write(`${JSON.stringify(value)}\n`);
const claudeResult = (extra) =>
  out({ type: "result", subtype: "success", is_error: false, session_id: "s1", result: "", ...extra });

switch (scenario) {
  case "claude-ok": {
    out({ type: "system", subtype: "init", session_id: "s1" });
    out({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text: "Xin " } } });
    process.stdout.write("this line is not JSON\n");
    // One event split over two writes, in the middle of a multi-byte character.
    const line = Buffer.from(
      `${JSON.stringify({ type: "stream_event", event: { delta: { type: "text_delta", text: "chào" } } })}\n`,
    );
    const cut = line.indexOf(0xc3) + 1;
    fs.writeSync(1, line.subarray(0, cut));
    await new Promise((r) => setTimeout(r, 50));
    fs.writeSync(1, line.subarray(cut));
    out({ type: "assistant", message: { content: [{ type: "tool_use", name: "Read", input: { file_path: "a.js" } }] } });
    claudeResult({
      result: JSON.stringify({ args, stdin }),
      permission_denials: [{ tool_name: "Write" }],
      usage: { input_tokens: 5, cache_read_input_tokens: 10, output_tokens: 3 },
    });
    break;
  }
  case "claude-signed-out":
    // Recorded from Claude Code 2.1.355: subtype is "success" although the run failed.
    claudeResult({ is_error: true, api_error: "no_credential", result: "Not logged in · Please run /login" });
    process.exitCode = 1;
    break;
  case "claude-quota":
    claudeResult({ is_error: true, result: "You've hit your session limit · resets 3pm" });
    process.exitCode = 1;
    break;
  case "codex-ok":
    out({ type: "thread.started", thread_id: "t1" });
    out({ type: "turn.started" });
    out({ type: "item.completed", item: { id: "1", type: "agent_message", text: "Looking" } });
    out({ type: "item.completed", item: { id: "2", type: "file_change", status: "completed", changes: [{ path: "a.js", kind: "update" }] } });
    out({ type: "item.completed", item: { id: "3", type: "agent_message", text: JSON.stringify({ args, stdin }) } });
    out({ type: "turn.completed", usage: { input_tokens: 7, output_tokens: 2 } });
    break;
  case "codex-failed":
    out({ type: "thread.started", thread_id: "t1" });
    out({ type: "turn.failed", error: { message: "You have hit your usage limit." } });
    process.exitCode = 1;
    break;
  case "agy-ok":
    out({ event: "init", conversation_id: "c1", init: {} });
    out({ event: "step_update", step_update: { state: "ACTIVE", step_type: "tool", tool_name: "read_file" } });
    out({ event: "step_update", step_update: { state: "ACTIVE", step_type: "agent_response", text_delta: "Hi" } });
    out({
      event: "result",
      result: { conversation_id: "c1", status: "SUCCESS", response: JSON.stringify({ args, stdin }), usage: { input_tokens: 1, output_tokens: 1 } },
    });
    break;
  case "agy-empty":
    out({ event: "result", result: { conversation_id: "c1", status: "SUCCESS", response: "" } });
    break;
  case "agy-steps": {
    const step = (step_index, more) => out({ event: "step_update", step_update: { step_index, state: "ACTIVE", ...more } });
    const file = path.join(process.cwd(), "src", "a.js");
    step(1, { step_type: "agent_response", text_delta: "I will read a.js. " });
    step(2, { step_type: "tool", tool_name: "read_file", tool_info: { parameters: { Path: file } } });
    step(3, { step_type: "agent_response", text_delta: `Xem [a.js](file:///${file}).` });
    out({ event: "result", result: { conversation_id: "c1", status: "SUCCESS", response: `I will read a.js. Xem [a.js](file:///${file}).` } });
    break;
  }
  case "silent":
    break;
  case "bad-flag":
    process.stderr.write("error: unknown option '--restricted'\n");
    process.exitCode = 1;
    break;
  case "hang":
    out({ type: "system", subtype: "init", session_id: "s1" });
    setInterval(() => {}, 1000);
    break;
}
