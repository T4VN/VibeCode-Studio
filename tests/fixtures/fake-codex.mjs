// Loaded with NODE_OPTIONS into a node.exe that is called like Codex. Writes down what it was given, and answers.
import fs from "node:fs";
import path from "node:path";

const log = process.env.FAKE_CODEX_LOG;
if (process.argv[1]?.endsWith("login")) process.exit(0); // "login status": signed in
if (process.argv.includes("exec") || process.argv[1]?.endsWith("exec")) {
  const args = process.argv.slice(2);
  const cwd = args[args.indexOf("-C") + 1];
  const resumed = args.includes("resume") ? args[args.indexOf("resume") + 1] : null;
  const stdin = fs.readFileSync(0, "utf8");
  const files = Object.fromEntries(
    fs.readdirSync(cwd, { recursive: true, encoding: "utf8" })
      .filter((f) => fs.statSync(path.join(cwd, f)).isFile())
      .map((f) => [f.replaceAll("\\", "/"), fs.readFileSync(path.join(cwd, f), "utf8")]),
  );
  fs.appendFileSync(log, `${JSON.stringify({ cwd, resumed, stdin, files })}\n`);
  // A file that an agent leaves behind must not be there for the next message.
  fs.writeFileSync(path.join(cwd, "left-behind.txt"), "x");
  const out = (value) => fs.writeSync(1, `${JSON.stringify(value)}\n`);
  if (resumed && stdin.includes("LOSE IT")) {
    fs.writeSync(2, "Error: thread not found");
    process.exit(1);
  }
  out({ type: "thread.started", thread_id: resumed ?? `t${fs.readFileSync(log, "utf8").split("\n").length}` });
  out({ type: "item.completed", item: { id: "1", type: "agent_message", text: `answer ${fs.readFileSync(log, "utf8").split("\n").length - 1}` } });
  out({ type: "turn.completed", usage: {} });
  process.exit(0);
}
