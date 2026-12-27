// Stands in for an agent that speaks the Agent Client Protocol. Usage: node fake-acp-agent.mjs <scenario> <arguments>
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";

const [scenario, ...args] = process.argv.slice(2);
const send = (message) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
const waiting = new Map();
let nextId = 100;
const ask = (method, params) =>
  new Promise((resolve) => {
    waiting.set(++nextId, resolve);
    send({ id: nextId, method, params });
  });
const update = (content) => send({ method: "session/update", params: { sessionId: "s", update: content } });
const say = (text) => update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text } });
const OPTIONS = [
  { optionId: "always", kind: "allow_always", name: "Always" },
  { optionId: "once", kind: "allow_once", name: "Once" },
  { optionId: "no", kind: "reject_once", name: "No" },
];
const permission = async (kind, title, file) =>
  (await ask("session/request_permission", {
    sessionId: "s",
    toolCall: { toolCallId: "t", kind, title, locations: file ? [{ path: file }] : [] },
    options: OPTIONS,
  })).result.outcome.optionId;

const chosen = {};
let cwd = "";

async function prompt(params) {
  const text = params.prompt.find((p) => p.type === "text").text;
  switch (scenario) {
    case "hang":
      say("started");
      return new Promise(() => {});
    case "quota":
      throw Object.assign(new Error("You've hit your usage limit"), { code: -32603 });
    case "cut":
      say("half");
      return { stopReason: "max_tokens" };
    default: {
      say("Let me look.");
      update({ sessionUpdate: "tool_call", toolCallId: "t", title: "Read a.js", kind: "read", locations: [{ path: path.join(cwd, "a.js") }] });
      const outside = path.join(cwd, "..", "outside.txt");
      const report = {
        args,
        text,
        images: params.prompt.filter((p) => p.type === "image").length,
        chosen,
        read: (await ask("fs/read_text_file", { sessionId: "s", path: path.join(cwd, "a.js") })).result?.content,
        readOutside: (await ask("fs/read_text_file", { sessionId: "s", path: outside })).result?.content,
        readSecret: (await ask("fs/read_text_file", { sessionId: "s", path: path.join(cwd, ".env") })).result?.content,
        write: Boolean((await ask("fs/write_text_file", { sessionId: "s", path: path.join(cwd, "new", "b.js"), content: "b" })).result),
        writeOutside: Boolean((await ask("fs/write_text_file", { sessionId: "s", path: outside, content: "x" })).result),
        terminal: (await ask("terminal/create", { sessionId: "s", command: "calc" })).error?.code,
        mayRead: await permission("read", "Read", path.join(cwd, "a.js")),
        mayReadOutside: await permission("read", "Read", outside),
        mayEdit: await permission("edit", "Edit", path.join(cwd, "a.js")),
        mayEditSecret: await permission("edit", "Edit", path.join(cwd, ".env")),
        mayRun: await permission("execute", "Run calc"),
        mayUnknown: await permission("other", "MCP tool"),
      };
      say(JSON.stringify(report));
      return { stopReason: "end_turn", usage: { inputTokens: 7, cachedReadTokens: 3, outputTokens: 2 } };
    }
  }
}

const configOptions = [
  { id: "model", category: "model", currentValue: "m1", options: [{ value: "m1", name: "Model 1" }, { value: "m2", name: "Model 2" }] },
  { id: "think", category: "thought_level", currentValue: "low", options: [{ value: "low", name: "Low" }, { value: "xhigh", name: "Extra" }] },
];

const METHODS = {
  initialize: () => ({ protocolVersion: 1, agentCapabilities: { promptCapabilities: { image: scenario !== "no-images" } } }),
  "session/new"(params) {
    if (scenario === "signed-out") throw Object.assign(new Error("Authentication required"), { code: -32000 });
    cwd = params.cwd;
    return { sessionId: "s", configOptions };
  },
  "session/set_config_option"(params) {
    chosen[params.configId] = params.value;
    return { configOptions };
  },
  "session/prompt": prompt,
};

if (scenario === "crash") {
  process.stderr.write("something broke");
  process.exit(3);
}
readline.createInterface({ input: process.stdin }).on("line", async (line) => {
  const message = JSON.parse(line);
  if (!message.method) {
    waiting.get(message.id)?.(message);
    return;
  }
  if (message.method === "session/cancel") fs.writeFileSync(path.join(cwd, "cancelled"), "");
  if (message.id === undefined) return;
  try {
    send({ id: message.id, result: await METHODS[message.method](message.params) });
  } catch (err) {
    send({ id: message.id, error: { code: err.code ?? -32603, message: err.message } });
  }
});
