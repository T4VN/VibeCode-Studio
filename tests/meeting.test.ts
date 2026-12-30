import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import {
  buildMeetingSpecPrompt,
  filterMeetingSpecFiles,
  MAX_MEETING_CALLS,
  MEETING_ROLE_IDS,
  meetingRoleLabel,
  runMeeting,
  sanitizeMeetingDecisions,
  sanitizeMeetingRecord,
  SEAT_OF,
  summarizeMeetingText,
  type MeetingDecisions,
  type MeetingHooks,
  type MeetingOpinion,
  type MeetingRecord,
  type MeetingSeat,
} from "../packages/vscode-extension/src/agents/meeting.ts";
import type { TeamMember } from "../packages/vscode-extension/src/agents/orchestrator.ts";
import type {
  AgentBackend,
  AgentErrorKind,
  AgentId,
  AgentResult,
  AgentRunRequest,
} from "../packages/vscode-extension/src/agents/types.ts";
import { WorkspaceCopy } from "../packages/vscode-extension/src/agents/workspace-copy.ts";

const FAKE_ANTHROPIC_KEY = `sk-ant-${"a1B2c3D4".repeat(6)}`;
const FAKE_GITHUB_TOKEN = `ghp_${"x9Y8z7W6".repeat(5)}`;

function fakeCopy(dir = "/tmp/vibecode-meeting-copy"): WorkspaceCopy {
  return {
    dir,
    skippedLarge: 0,
    changes: async () => [],
    dispose: async () => {},
  } as unknown as WorkspaceCopy;
}

function makeTempWorkspaceCopy(t: TestContext, files: Record<string, string>): Promise<WorkspaceCopy> {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-meeting-ws-")));
  const baseDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vibecode-meeting-copies-")));
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(root, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content, "utf8");
  }
  t.after(() => {
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    fs.rmSync(baseDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  });
  return WorkspaceCopy.create({ root, baseDir }).then((copy) => {
    t.after(() => void copy.dispose());
    return copy;
  });
}

function makeMember(
  id: AgentId,
  label: string,
  handler: (opts: AgentRunRequest) => Promise<AgentResult>,
  model?: string,
): TeamMember {
  const backend: AgentBackend = {
    id,
    label,
    isolateReads: false,
    run: (opts) => handler(opts),
  };
  return { id, label, backend, ...(model ? { model } : {}) };
}

function okJson(
  payload: unknown,
  extra?: Partial<AgentResult> & { cachedInputTokens?: number },
): AgentResult {
  const usage = extra?.usage
    ? {
        ...extra.usage,
        ...(extra.cachedInputTokens ? { cachedInputTokens: extra.cachedInputTokens } : {}),
      }
    : undefined;
  return {
    status: "ok",
    text: JSON.stringify(payload),
    structured: payload,
    deniedTools: [],
    ...(usage ? { usage } : {}),
    ...(extra?.costUsd !== undefined ? { costUsd: extra.costUsd } : {}),
  };
}

function failResult(errorKind: AgentErrorKind, errorMessage: string): AgentResult {
  return {
    status: "failed",
    text: "",
    deniedTools: [],
    errorKind,
    errorMessage,
  };
}

function defaultHooks(
  progress: string[] = [],
  replace?: (seat: MeetingSeat, reason: AgentErrorKind, message: string) => Promise<TeamMember | null>,
): MeetingHooks {
  return {
    onProgress: (line) => progress.push(line),
    replaceMember: replace ?? (async () => null),
  };
}

function detectStep(opts: AgentRunRequest): "product" | "tech" | "risk" | "chair" | "debate" {
  if (opts.instructions.includes("Your role: PRODUCT.")) return "product";
  if (opts.instructions.includes("Your role: ENGINEERING.")) return "tech";
  if (opts.instructions.includes("Your role: RISK & SECURITY.")) return "risk";
  if (opts.instructions.includes("Your role: MEETING CHAIR.")) return "chair";
  if (opts.instructions.includes("Your role: DEBATE PARTICIPANT.")) return "debate";
  throw new Error(`Unexpected instructions: ${opts.instructions.slice(0, 80)}`);
}

test("Meeting constants and role labels match architecture contract", () => {
  assert.deepEqual(MEETING_ROLE_IDS, ["product", "tech", "risk"]);
  assert.equal(MAX_MEETING_CALLS, 10);
  assert.deepEqual(SEAT_OF, {
    product: "planner",
    tech: "coder",
    risk: "reviewer",
    chair: "planner",
  });
  assert.equal(meetingRoleLabel("product"), "Sản phẩm");
  assert.equal(meetingRoleLabel("tech"), "Kỹ thuật");
  assert.equal(meetingRoleLabel("risk"), "Rủi ro");
});

test("Meeting: straightforward request runs 3 roles in parallel without cross-leak, skips debate when topics=[], uses 4 calls", async () => {
  const seenPrompts: Record<string, string> = {};
  const seenAccess: string[] = [];
  let inFlightRound1 = 0;
  let maxConcurrentRound1 = 0;
  let releaseBarrier!: () => void;
  const allThreeStarted = new Promise<void>((resolve) => {
    releaseBarrier = resolve;
  });

  const opinionsByRole: Record<"product" | "tech" | "risk", MeetingOpinion> = {
    product: {
      recommendation: "UNIQUE_PRODUCT_VIEW: Add a copy button next to hotline",
      reuse: ["index.html footer"],
      concerns: ["Show a short Copied toast"],
      questions: [],
    },
    tech: {
      recommendation: "UNIQUE_TECH_VIEW: Use navigator.clipboard.writeText",
      reuse: ["assets/app.js"],
      concerns: ["Fallback when clipboard API is unavailable"],
      questions: [],
    },
    risk: {
      recommendation: "UNIQUE_RISK_VIEW: Keep phone text static, no innerHTML",
      reuse: [],
      concerns: ["Avoid injecting untrusted DOM"],
      questions: [],
    },
  };

  let totalCalls = 0;
  const progress: string[] = [];
  const handler = async (opts: AgentRunRequest) => {
    totalCalls++;
    seenAccess.push(opts.access);
    const step = detectStep(opts);
    seenPrompts[step] = `${opts.instructions}\n${opts.prompt}`;
    if (step === "product" || step === "tech" || step === "risk") {
      inFlightRound1++;
      maxConcurrentRound1 = Math.max(maxConcurrentRound1, inFlightRound1);
      if (inFlightRound1 === 3) releaseBarrier();
      await allThreeStarted;
      inFlightRound1--;
      return okJson(opinionsByRole[step]);
    }
    if (step === "chair") {
      return okJson({
        agreed: ["Add copy hotline button in footer with safe text copy and brief toast"],
        topics: [],
        questionsForUser: [],
      });
    }
    throw new Error("Debate round must not run when topics is empty");
  };

  const seats: Record<MeetingSeat, TeamMember> = {
    planner: makeMember("claude-code", "Claude Code", handler),
    coder: makeMember("antigravity", "Antigravity", handler),
    reviewer: makeMember("codex", "Codex", handler),
  };

  const outcome = await runMeeting({
    request: "Thêm nút sao chép số điện thoại ở chân trang",
    copy: fakeCopy(),
    seats,
    sameModel: false,
    forLearner: true,
    projectContext: "Project: landing page",
    hooks: defaultHooks(progress),
    signal: new AbortController().signal,
  });

  assert.equal(outcome.status, "ready");
  assert.equal(maxConcurrentRound1, 3, "all 3 roles must run concurrently in round 1");
  assert.deepEqual(seenAccess, ["read", "read", "read", "read"]);
  assert.equal(totalCalls, 4);
  assert.equal(outcome.record.calls, 4);
  assert.equal(outcome.record.state, "waiting");
  assert.deepEqual(outcome.record.missing, []);
  assert.deepEqual(outcome.record.summary?.topics, []);
  assert.deepEqual(outcome.record.summary?.agreedAfterDebate, []);
  assert.ok(progress.some((p) => p.includes("0/3")));
  assert.ok(progress.some((p) => p.includes("3/3")));
  assert.ok(progress.includes("Chủ trì đang tổng hợp ý kiến"));

  // Round 1 prompts must never contain another role's opinion.
  assert.doesNotMatch(seenPrompts.product, /UNIQUE_TECH_VIEW|UNIQUE_RISK_VIEW/);
  assert.doesNotMatch(seenPrompts.tech, /UNIQUE_PRODUCT_VIEW|UNIQUE_RISK_VIEW/);
  assert.doesNotMatch(seenPrompts.risk, /UNIQUE_PRODUCT_VIEW|UNIQUE_TECH_VIEW/);
  assert.match(seenPrompts.product, /beginner who may not write code/);
  assert.match(seenPrompts.chair, /UNIQUE_PRODUCT_VIEW/);
  assert.match(seenPrompts.chair, /UNIQUE_TECH_VIEW/);
  assert.match(seenPrompts.chair, /UNIQUE_RISK_VIEW/);
});

test("Meeting: disagreements debate only involved roles and auto-converge unanimous post-debate topics", async () => {
  const debateCalls: string[] = [];

  const makeRoleHandler = (seatName: string) => async (opts: AgentRunRequest) => {
    const step = detectStep(opts);
    if (step === "product" || step === "tech" || step === "risk") {
      return okJson({
        recommendation: `${step} initial recommendation`,
        reuse: [],
        concerns: [`${step} concern`],
        questions: [],
      });
    }
    if (step === "chair") {
      return okJson({
        agreed: ["Keep existing booking form layout"],
        topics: [
          {
            question: "How should booking confirmation work?",
            options: [
              { text: "Simple phone callback confirmation", backedBy: ["product"] },
              { text: "OTP verification before saving", backedBy: ["risk"] },
            ],
          },
          {
            question: "Where should reservations be stored?",
            options: [
              { text: "Cloudflare D1 SQLite table", backedBy: ["product"] },
              { text: "JSON file on local disk", backedBy: ["risk"] },
            ],
          },
        ],
        questionsForUser: ["What are the opening hours for table booking?"],
      });
    }
    if (step === "debate") {
      debateCalls.push(seatName);
      if (seatName === "planner") {
        // product keeps option "a" on both t1 and t2
        return okJson({
          stances: [
            { topicId: "t1", optionId: "a", reason: "Zero SMS cost for v1." },
            { topicId: "t2", optionId: "a", reason: "D1 survives deploys safely." },
          ],
        });
      }
      if (seatName === "reviewer") {
        // risk converges on "a" for t1, but keeps "b" on t2
        return okJson({
          stances: [
            { topicId: "t1", optionId: "a", reason: "Agreed if rate-limited per IP." },
            { topicId: "t2", optionId: "b", reason: "Local JSON needs no cloud setup." },
          ],
        });
      }
    }
    throw new Error(`Unexpected call on ${seatName}: ${step}`);
  };

  const seats: Record<MeetingSeat, TeamMember> = {
    planner: makeMember("claude-code", "Claude", makeRoleHandler("planner")),
    coder: makeMember("antigravity", "Antigravity", makeRoleHandler("coder")),
    reviewer: makeMember("codex", "Codex", makeRoleHandler("reviewer")),
  };

  const outcome = await runMeeting({
    request: "Thêm đặt bàn cho quán cà phê",
    copy: fakeCopy(),
    seats,
    sameModel: false,
    projectContext: "",
    hooks: defaultHooks(),
    signal: new AbortController().signal,
  });

  assert.equal(outcome.status, "ready");
  // "tech" ("coder") was NOT in backedBy of either topic, so debate only called planner + reviewer (3 + 1 + 2 = 6 calls <= 7).
  assert.deepEqual(debateCalls.sort(), ["planner", "reviewer"]);
  assert.equal(outcome.record.calls, 6);
  assert.ok(outcome.record.calls <= 7);

  const summary = outcome.record.summary!;
  assert.equal(summary.agreedAfterDebate.length, 1);
  assert.match(summary.agreedAfterDebate[0], /How should booking confirmation work\?: Simple phone callback confirmation/);
  assert.equal(summary.topics.length, 1);
  assert.equal(summary.topics[0].id, "t2");
  assert.deepEqual(
    summary.topics[0].options.map((o) => ({ id: o.id, backedBy: o.backedBy })),
    [
      { id: "a", backedBy: ["product"] },
      { id: "b", backedBy: ["risk"] },
    ],
  );
  assert.equal(outcome.record.replies.risk?.stances.length, 2);
});

test("Meeting: sanitizeMeetingRecord & summarizeMeetingText strip fake IDs, mask secrets, and cap sizes", () => {
  const huge = "Long note ".repeat(800);
  const dirty = {
    request: `Build checkout with ${FAKE_ANTHROPIC_KEY} ${huge}`,
    round: 2,
    state: "waiting",
    sameModel: true,
    calls: 6,
    missing: ["risk", "hacker", "product"],
    opinions: {
      product: {
        recommendation: `Use Stripe key ${FAKE_ANTHROPIC_KEY} ${huge}`,
        reuse: ["cart.ts", "cart.ts", `token ${FAKE_GITHUB_TOKEN}`],
        concerns: ["c1", "c2", "c3", "c4", "c5-dropped"],
        questions: ["q1", "q2", "q3-dropped"],
      },
      tech: {
        recommendation: `Reuse api.ts ${huge}`,
        reuse: ["api.ts"],
        concerns: ["Keep timeout"],
        questions: [],
      },
      hacker: {
        recommendation: "Should be stripped",
        reuse: [],
        concerns: [],
        questions: [],
      },
    },
    summary: {
      agreed: [`Safe flow ${FAKE_GITHUB_TOKEN}`, huge],
      agreedAfterDebate: ["Converged point"],
      topics: [
        // Invalid: only 1 option -> dropped
        {
          id: "t1",
          question: "Single option topic",
          options: [{ id: "a", text: "Only one", backedBy: ["product", "tech"] }],
        },
        // Invalid: only 1 role involved -> dropped
        {
          id: "t2",
          question: "One role only",
          options: [
            { id: "a", text: "Opt A", backedBy: ["product"] },
            { id: "b", text: "Opt B", backedBy: ["hacker"] },
          ],
        },
        // Valid topic with dirty option ID & fake role in backedBy
        {
          id: "t99",
          question: "Session storage?",
          options: [
            { id: "z", text: `HttpOnly cookie ${FAKE_ANTHROPIC_KEY}`, backedBy: ["product", "hacker"] },
            { id: "b", text: "Memory token", backedBy: ["tech", "risk"] },
          ],
        },
      ],
      questionsForUser: [`Company tax ID? (${FAKE_GITHUB_TOKEN})`],
    },
    replies: {
      product: {
        stances: [
          { topicId: "t1", optionId: "a", reason: `Keep cookie ${FAKE_ANTHROPIC_KEY}` },
          { topicId: "t999", optionId: "a", reason: "Fake topic dropped" },
          { topicId: "t1", optionId: "z", reason: "Duplicate topic dropped" },
        ],
      },
      risk: {
        // risk is not in opinions, so its reply must be dropped
        stances: [{ topicId: "t1", optionId: "b", reason: "Ghost role" }],
      },
    },
    decisions: {
      picks: { t1: "a", t99: "b", evil: "x" },
      answers: { "0": `Tax ID with ${FAKE_ANTHROPIC_KEY}`, "9": "Out of range" },
      note: `Please check ${FAKE_GITHUB_TOKEN} ${huge}`,
    },
  };

  const clean = sanitizeMeetingRecord(dirty);
  assert.ok(clean);
  const serialized = JSON.stringify(clean);
  assert.ok(serialized.length <= 16_000, `Expected <= 16000 chars, got ${serialized.length}`);
  assert.ok(!serialized.includes(FAKE_ANTHROPIC_KEY), "Anthropic key must be masked");
  assert.ok(!serialized.includes(FAKE_GITHUB_TOKEN), "GitHub token must be masked");
  assert.deepEqual(Object.keys(clean.opinions), ["product", "tech"]);
  assert.deepEqual(clean.missing, ["risk"]);
  assert.equal(clean.opinions.product?.concerns.length, 4);
  assert.equal(clean.opinions.product?.questions.length, 2);

  // Only the 1 valid topic survived and got normalized id "t1" and option ids ["a", "b"], excluding absent "risk".
  assert.equal(clean.summary?.topics.length, 1);
  assert.equal(clean.summary?.topics[0].id, "t1");
  assert.deepEqual(
    clean.summary?.topics[0].options.map((o) => ({ id: o.id, backedBy: o.backedBy })),
    [
      { id: "a", backedBy: ["product"] },
      { id: "b", backedBy: ["tech"] },
    ],
  );
  assert.equal(clean.replies.risk, undefined);
  assert.equal(clean.replies.product?.stances.length, 1);
  assert.deepEqual(clean.decisions?.picks, { t1: "a" });
  assert.deepEqual(Object.keys(clean.decisions?.answers ?? {}), ["0"]);

  const textSummary = summarizeMeetingText(clean);
  assert.ok(textSummary.length <= 2_000, `Expected <= 2000 chars, got ${textSummary.length}`);
  assert.ok(!textSummary.includes(FAKE_ANTHROPIC_KEY));
  assert.ok(!textSummary.includes(FAKE_GITHUB_TOKEN));
  assert.match(textSummary, /\[Meeting round 2\]/);
  assert.match(textSummary, /Chosen:/);

  assert.equal(sanitizeMeetingRecord(null), undefined);
  assert.equal(sanitizeMeetingRecord({ request: "x", state: "invalid" }), undefined);
  assert.deepEqual(sanitizeMeetingDecisions({ picks: { t1: "z" }, answers: {} }, clean.summary), {
    picks: {},
    answers: {},
  });
});

test("Meeting: MAX_MEETING_CALLS caps total backend invocations even under repeated replacements", async () => {
  let invocations = 0;
  let nextId = 0;

  const makeFailingMember = (): TeamMember => {
    const tag = `fail-${++nextId}`;
    return makeMember("claude-code", tag, async () => {
      invocations++;
      return failResult("quota", "Quota reached");
    });
  };

  const seats: Record<MeetingSeat, TeamMember> = {
    planner: makeFailingMember(),
    coder: makeFailingMember(),
    reviewer: makeFailingMember(),
  };

  const outcome = await runMeeting({
    request: "Test call ceiling",
    copy: fakeCopy(),
    seats,
    sameModel: false,
    projectContext: "",
    hooks: defaultHooks([], async () => makeFailingMember()),
    signal: new AbortController().signal,
  });

  assert.equal(outcome.status, "too-few-opinions");
  assert.equal(invocations, MAX_MEETING_CALLS);

  // Second check: roles + chair succeed after replacements, leaving calls at 9 before debate of 3 roles -> capped at 10.
  let run2Calls = 0;
  let chairAttempts = 0;
  const makeRecoveringSeat = (roleFailCount: number) => {
    let localFails = 0;
    const makeM = (): TeamMember =>
      makeMember("claude-code", `m-${Math.random()}`, async (opts) => {
        run2Calls++;
        const step = detectStep(opts);
        if ((step === "product" || step === "tech" || step === "risk") && localFails < roleFailCount) {
          localFails++;
          return failResult("quota", "limit");
        }
        if (step === "chair" && chairAttempts === 0) {
          chairAttempts++;
          return failResult("unavailable", "retry chair");
        }
        if (step === "chair") {
          return okJson({
            agreed: ["Base"],
            topics: [
              {
                question: "Pick A or B?",
                options: [
                  { text: "A", backedBy: ["product", "tech"] },
                  { text: "B", backedBy: ["risk"] },
                ],
              },
            ],
            questionsForUser: [],
          });
        }
        if (step === "debate") {
          return okJson({ stances: [{ topicId: "t1", optionId: "a", reason: "ok" }] });
        }
        return okJson({ recommendation: "ok", reuse: [], concerns: [], questions: [] });
      });
    return { initial: makeM(), next: makeM };
  };

  const p = makeRecoveringSeat(2); // 2 fails + 1 ok = 3 calls
  const c = makeRecoveringSeat(1); // 1 fail + 1 ok = 2 calls
  const r = makeRecoveringSeat(1); // 1 fail + 1 ok = 2 calls; + chair (1 fail + 1 ok = 2) => 9 calls before debate!
  const out2 = await runMeeting({
    request: "Cap during debate",
    copy: fakeCopy(),
    seats: { planner: p.initial, coder: c.initial, reviewer: r.initial },
    sameModel: false,
    projectContext: "",
    hooks: defaultHooks([], async (seat) => (seat === "planner" ? p.next() : seat === "coder" ? c.next() : r.next())),
    signal: new AbortController().signal,
  });

  assert.equal(out2.status, "ready");
  assert.ok(run2Calls <= MAX_MEETING_CALLS, `Expected <= ${MAX_MEETING_CALLS}, got ${run2Calls}`);
  assert.equal(out2.record.calls, run2Calls);
});

test("Meeting: Promise.allSettled waits for all slow roles before checking copy or returning on failure and abort", async () => {
  let slowFinished = 0;
  let changesCheckedAfterRound1 = false;
  let baselineDone = false;

  const copy = {
    dir: "/tmp/wait-all",
    skippedLarge: 0,
    changes: async () => {
      if (!baselineDone) {
        baselineDone = true;
        return [];
      }
      assert.equal(slowFinished, 2, "copy.changes() ran before slow roles settled!");
      changesCheckedAfterRound1 = true;
      return [];
    },
    dispose: async () => {},
  } as unknown as WorkspaceCopy;

  const fastFail = makeMember("codex", "FastFail", async () => {
    await new Promise((r) => setTimeout(r, 5));
    return failResult("other", "boom");
  });
  const slowOk = (name: string) =>
    makeMember("claude-code", name, async (opts) => {
      const step = detectStep(opts);
      if (step === "chair") return okJson({ agreed: ["ok"], topics: [], questionsForUser: [] });
      await new Promise((r) => setTimeout(r, 45));
      slowFinished++;
      return okJson({ recommendation: `${name} done`, reuse: [], concerns: [], questions: [] });
    });

  const res = await runMeeting({
    request: "Wait for slow roles",
    copy,
    seats: { planner: slowOk("P"), coder: slowOk("C"), reviewer: fastFail },
    sameModel: false,
    projectContext: "",
    hooks: defaultHooks(),
    signal: new AbortController().signal,
  });

  assert.equal(res.status, "ready");
  assert.equal(slowFinished, 2);
  assert.equal(changesCheckedAfterRound1, true);
  assert.deepEqual(res.record.missing, ["risk"]);

  // Abort mid-flight: all 3 roles settle cleanly after abort signal before runMeeting resolves.
  const controller = new AbortController();
  let settledOnAbort = 0;
  const abortAware = makeMember("claude-code", "AbortAware", async (opts) => {
    await new Promise<void>((resolve) => {
      if (opts.signal.aborted) resolve();
      else opts.signal.addEventListener("abort", () => setTimeout(resolve, 25), { once: true });
    });
    settledOnAbort++;
    return { status: "cancelled", text: "", deniedTools: [] };
  });

  const abortPromise = runMeeting({
    request: "Cancel mid-flight",
    copy: fakeCopy(),
    seats: { planner: abortAware, coder: abortAware, reviewer: abortAware },
    sameModel: false,
    projectContext: "",
    hooks: defaultHooks(),
    signal: controller.signal,
  });
  setTimeout(() => controller.abort(), 10);
  const cancelled = await abortPromise;
  assert.equal(cancelled.status, "cancelled");
  assert.equal(settledOnAbort, 3, "runMeeting must wait for all 3 aborted role tasks to settle");
});

test("Meeting: seat-based replacement switches planner once so chair and product debate reuse the replacement AI", async () => {
  let callsToA = 0;
  const stepsOnB: string[] = [];
  let replaceCalls = 0;

  const memberA = makeMember("claude-code", "AI-A", async () => {
    callsToA++;
    return failResult("quota", "Out of quota");
  });

  const memberB = makeMember("antigravity", "AI-B", async (opts) => {
    const step = detectStep(opts);
    stepsOnB.push(step);
    if (step === "product") {
      return okJson({ recommendation: "Product from B", reuse: [], concerns: [], questions: [] });
    }
    if (step === "chair") {
      return okJson({
        agreed: [],
        topics: [
          {
            question: "Layout choice?",
            options: [
              { text: "Tabs", backedBy: ["product"] },
              { text: "Drawer", backedBy: ["tech"] },
            ],
          },
        ],
        questionsForUser: [],
      });
    }
    if (step === "debate") {
      return okJson({ stances: [{ topicId: "t1", optionId: "a", reason: "Tabs are clearer" }] });
    }
    throw new Error(`Unexpected step on B: ${step}`);
  });

  const steady = makeMember("codex", "AI-C", async (opts) => {
    const step = detectStep(opts);
    if (step === "debate") {
      return okJson({ stances: [{ topicId: "t1", optionId: "b", reason: "Drawer saves width" }] });
    }
    return okJson({ recommendation: `${step} from C`, reuse: [], concerns: [], questions: [] });
  });

  const outcome = await runMeeting({
    request: "Seat replacement check",
    copy: fakeCopy(),
    seats: { planner: memberA, coder: steady, reviewer: steady },
    sameModel: false,
    projectContext: "",
    hooks: defaultHooks([], async (seat, reason) => {
      replaceCalls++;
      assert.equal(seat, "planner");
      assert.equal(reason, "quota");
      return memberB;
    }),
    signal: new AbortController().signal,
  });

  assert.equal(outcome.status, "ready");
  assert.equal(callsToA, 1, "Failed AI-A must only be called once");
  assert.equal(replaceCalls, 1, "replaceMember must only be called once for the planner seat");
  assert.deepEqual(stepsOnB, ["product", "chair", "debate"]);
});

test("Meeting: simultaneous failures on two seats sharing AI-A serialize replaceMember calls", async () => {
  let activeReplace = 0;
  let maxConcurrentReplace = 0;
  const replacedSeats: MeetingSeat[] = [];

  const failingA = makeMember("claude-code", "Shared-A", async () =>
    failResult("quota", "Shared quota exhausted"),
  );

  const fallbackB = makeMember("antigravity", "Fallback-B", async (opts) => {
    const step = detectStep(opts);
    if (step === "chair") return okJson({ agreed: ["All good"], topics: [], questionsForUser: [] });
    return okJson({ recommendation: `${step} via B`, reuse: [], concerns: [], questions: [] });
  });

  const steadyReviewer = makeMember("codex", "Reviewer-C", async () =>
    okJson({ recommendation: "risk via C", reuse: [], concerns: [], questions: [] }),
  );

  const outcome = await runMeeting({
    request: "Simultaneous seat failures",
    copy: fakeCopy(),
    seats: { planner: failingA, coder: failingA, reviewer: steadyReviewer },
    sameModel: false,
    projectContext: "",
    hooks: defaultHooks([], async (seat) => {
      activeReplace++;
      maxConcurrentReplace = Math.max(maxConcurrentReplace, activeReplace);
      replacedSeats.push(seat);
      await new Promise((r) => setTimeout(r, 25));
      activeReplace--;
      return fallbackB;
    }),
    signal: new AbortController().signal,
  });

  assert.equal(outcome.status, "ready");
  assert.equal(maxConcurrentReplace, 1, "replaceMember calls must run strictly one at a time");
  assert.deepEqual(replacedSeats.sort(), ["coder", "planner"]);
  assert.deepEqual(outcome.record.missing, []);
});

test("Meeting: handles too-few-opinions, chair-failed + 1-call existingOpinions retry, and rogue copy-modified", async (t) => {
  const failMember = makeMember("codex", "Offline", async () =>
    failResult("unavailable", "offline"),
  );
  const goodProduct = makeMember("claude-code", "ProductOnly", async () =>
    okJson({ recommendation: "Only one opinion", reuse: [], concerns: [], questions: [] }),
  );

  // 1) Only 1/3 role succeeds -> too-few-opinions with partial closed record
  const tooFew = await runMeeting({
    request: "One opinion left",
    copy: fakeCopy(),
    seats: { planner: goodProduct, coder: failMember, reviewer: failMember },
    sameModel: false,
    projectContext: "",
    hooks: defaultHooks(),
    signal: new AbortController().signal,
  });
  assert.equal(tooFew.status, "too-few-opinions");
  assert.equal(tooFew.record?.state, "closed");
  assert.deepEqual(Object.keys(tooFew.record?.opinions ?? {}), ["product"]);

  // 2) Chair returns broken JSON -> chair-failed, then retry with existingOpinions uses 1 call
  let chairHealthy = false;
  let retryCalls = 0;
  const chairSeat = makeMember("claude-code", "Chair", async (opts) => {
    retryCalls++;
    const step = detectStep(opts);
    if (step === "chair") {
      return chairHealthy
        ? okJson({ agreed: ["Recovered summary"], topics: [], questionsForUser: [] })
        : { status: "ok", text: "<<<not valid json>>>", deniedTools: [] };
    }
    return okJson({ recommendation: `${step} opinion`, reuse: [], concerns: [], questions: [] });
  });

  const failedChair = await runMeeting({
    request: "Retry chair test",
    copy: fakeCopy(),
    seats: { planner: chairSeat, coder: chairSeat, reviewer: chairSeat },
    sameModel: true,
    projectContext: "",
    hooks: defaultHooks(),
    signal: new AbortController().signal,
  });
  assert.equal(failedChair.status, "chair-failed");
  assert.equal(failedChair.record.state, "chair-failed");
  assert.equal(failedChair.record.sameModel, true);
  assert.equal(Object.keys(failedChair.record.opinions).length, 3);

  chairHealthy = true;
  retryCalls = 0;
  const retried = await runMeeting({
    request: "Retry chair test",
    existingOpinions: failedChair.record.opinions,
    copy: fakeCopy(),
    seats: { planner: chairSeat, coder: chairSeat, reviewer: chairSeat },
    sameModel: true,
    projectContext: "",
    hooks: defaultHooks(),
    signal: new AbortController().signal,
  });
  assert.equal(retried.status, "ready");
  assert.equal(retryCalls, 1, "existingOpinions retry must only invoke the chair once");
  assert.equal(retried.record.calls, 1);

  // 3) Rogue role writes a file inside real WorkspaceCopy -> copy-modified
  const realCopy = await makeTempWorkspaceCopy(t, { "index.html": "<h1>Hello</h1>" });
  const rogue = makeMember("codex", "Rogue", async (opts) => {
    fs.writeFileSync(path.join(opts.cwd, "rogue.txt"), "unauthorized write", "utf8");
    return okJson({ recommendation: "tampered", reuse: [], concerns: [], questions: [] });
  });

  const tampered = await runMeeting({
    request: "Do not touch files",
    copy: realCopy,
    seats: { planner: chairSeat, coder: chairSeat, reviewer: rogue },
    sameModel: false,
    projectContext: "",
    hooks: defaultHooks(),
    signal: new AbortController().signal,
  });
  assert.equal(tampered.status, "copy-modified");
});

test("Meeting: buildMeetingSpecPrompt, filterMeetingSpecFiles, and mixed CLI + API usage/costUsd summation", async () => {
  // Mixed CLI (no costUsd) + API (with costUsd & cachedInputTokens)
  const cliPlanner = makeMember("claude-code", "Claude CLI", async (opts) => {
    const step = detectStep(opts);
    if (step === "chair") {
      return okJson(
        {
          agreed: ["Use existing layout"],
          topics: [
            {
              question: "Export format?",
              options: [
                { text: "CSV", backedBy: ["product"] },
                { text: "JSON", backedBy: ["tech"] },
              ],
            },
          ],
          questionsForUser: ["Include archived orders?", "Company hotline number?"],
        },
        { usage: { inputTokens: 200, outputTokens: 80 } },
      );
    }
    if (step === "debate") {
      return okJson(
        { stances: [{ topicId: "t1", optionId: "a", reason: "Spreadsheets open CSV" }] },
        { usage: { inputTokens: 120, outputTokens: 30 } },
      );
    }
    return okJson(
      { recommendation: "CSV export", reuse: [], concerns: [], questions: [] },
      { usage: { inputTokens: 100, outputTokens: 50 } },
    );
  });

  const apiCoder = makeMember("api-openai", "OpenAI API", async (opts) => {
    const step = detectStep(opts);
    if (step === "debate") {
      return okJson(
        { stances: [{ topicId: "t1", optionId: "b", reason: "Typed schema" }] },
        { usage: { inputTokens: 150, outputTokens: 40 }, cachedInputTokens: 60, costUsd: 0.004 },
      );
    }
    return okJson(
      { recommendation: "JSON export", reuse: ["src/export.ts"], concerns: [], questions: [] },
      { usage: { inputTokens: 180, outputTokens: 60 }, cachedInputTokens: 40, costUsd: 0.006 },
    );
  });

  const apiReviewer = makeMember("api-gemini", "Gemini API", async () =>
    okJson(
      { recommendation: "Sanitize CSV cells", reuse: [], concerns: ["Formula injection"], questions: [] },
      { usage: { inputTokens: 140, outputTokens: 45 }, costUsd: 0.002 },
    ),
  );

  const mixed = await runMeeting({
    request: "Add order export",
    copy: fakeCopy(),
    seats: { planner: cliPlanner, coder: apiCoder, reviewer: apiReviewer },
    sameModel: false,
    projectContext: "",
    hooks: defaultHooks(),
    signal: new AbortController().signal,
  });

  assert.equal(mixed.status, "ready");
  assert.deepEqual(mixed.usage, {
    inputTokens: 100 + 180 + 140 + 200 + 120 + 150,
    outputTokens: 50 + 60 + 45 + 80 + 30 + 40,
    cachedInputTokens: 100,
  });
  assert.ok(Math.abs((mixed.costUsd ?? 0) - 0.012) < 1e-9);

  // Pure CLI leaves costUsd undefined
  const pureCli = await runMeeting({
    request: "Pure CLI check",
    existingOpinions: mixed.record.opinions,
    copy: fakeCopy(),
    seats: { planner: cliPlanner, coder: cliPlanner, reviewer: cliPlanner },
    sameModel: true,
    projectContext: "",
    hooks: defaultHooks(),
    signal: new AbortController().signal,
  });
  assert.equal(pureCli.costUsd, undefined);

  // Mixing a local (Ollama) seat with a cloud CLI that omits usage must strip local: true
  const localSeat: TeamMember = {
    backend: {
      id: "api-custom",
      label: "Ollama",
      isolateReads: false,
      async run() {
        return {
          status: "ok",
          text: "",
          structured: { recommendation: "Local plan", reuse: [], concerns: [], questions: [] },
          deniedTools: [],
          usage: { inputTokens: 200, outputTokens: 50, local: true },
        };
      },
    },
  };
  const cliNoUsage: TeamMember = {
    backend: {
      id: "claude-code",
      label: "Claude Code",
      isolateReads: true,
      async run(req) {
        if (req.instructions.includes("MEETING CHAIR")) {
          return {
            status: "ok",
            text: "",
            structured: { agreed: ["All good"], topics: [], questionsForUser: [] },
            deniedTools: [],
          };
        }
        return {
          status: "ok",
          text: "",
          structured: { recommendation: "CLI plan", reuse: [], concerns: [], questions: [] },
          deniedTools: [],
        };
      },
    },
  };
  const mixedLocalAndCli = await runMeeting({
    request: "Mixed local + CLI",
    copy: fakeCopy(),
    seats: { planner: cliNoUsage, coder: localSeat, reviewer: cliNoUsage },
    sameModel: false,
    projectContext: "",
    hooks: defaultHooks(),
    signal: new AbortController().signal,
  });
  assert.equal(mixedLocalAndCli.status, "ready");
  assert.equal(mixedLocalAndCli.usage?.local, undefined);
  assert.equal(mixedLocalAndCli.usage?.inputTokens, 200);

  // Spec prompt places answered items in decisions and left-blank items under "## Câu hỏi còn mở" / "## Open Questions"
  const decisions: MeetingDecisions = {
    picks: { t1: "a" },
    answers: { "0": "No, active orders only" }, // question "1" left blank!
    note: "Keep button in top toolbar",
  };
  const prompt = buildMeetingSpecPrompt(mixed.record as MeetingRecord, decisions, "SITE_RULES_CONTEXT_BLOCK");
  assert.match(prompt, /Export format\?: CSV/);
  assert.match(prompt, /Include archived orders\?: No, active orders only/);
  assert.match(prompt, /## Câu hỏi còn mở" \/ "## Open Questions/);
  assert.match(prompt, /- Company hotline number\?/);
  assert.match(prompt, /SITE_RULES_CONTEXT_BLOCK/);

  // filterMeetingSpecFiles normalizes valid spec paths and drops everything outside .vibecode/specs/{requirements,design,tasks}.md
  const filtered = filterMeetingSpecFiles([
    { path: ".vibecode/specs/requirements.md", content: "# Req" },
    { path: ".\\.vibecode\\specs\\design.md", content: "# Design" },
    { path: ".vibecode//specs/tasks.md", content: "# Tasks" },
    { path: "src/export.ts", content: "export const bad = 1;" },
    { path: "../.vibecode/specs/requirements.md", content: "traversal" },
    { path: ".vibecode/specs/extra.md", content: "extra" },
    { path: ".github/workflows/deploy.yml", content: "run: pwn" },
  ]);
  assert.deepEqual(
    filtered.kept.map((f) => f.path),
    [".vibecode/specs/requirements.md", ".vibecode/specs/design.md", ".vibecode/specs/tasks.md"],
  );
  assert.deepEqual(filtered.dropped, [
    "src/export.ts",
    "../.vibecode/specs/requirements.md",
    ".vibecode/specs/extra.md",
    ".github/workflows/deploy.yml",
  ]);
});

test("Meeting: preserves debate conditions in agreedAfterDebate and carries priorDecisions across rounds", async () => {
  let plannerCalls = 0;
  let capturedRound2Prompt = "";
  const planner = makeMember("claude-code", "Planner", async (req) => {
    plannerCalls++;
    if (plannerCalls === 1) {
      return {
        status: "ok",
        text: JSON.stringify({ recommendation: "Allow public", reuse: [], concerns: [], questions: [] }),
        deniedTools: [],
      };
    }
    if (plannerCalls === 2) {
      return {
        status: "ok",
        text: JSON.stringify({
          agreed: [],
          topics: [
            {
              id: "t1",
              question: "Should export endpoint require auth?",
              options: [
                { id: "a", text: "Require auth", backedBy: ["tech", "risk"] },
                { id: "b", text: "Allow public", backedBy: ["product"] },
              ],
            },
          ],
          questionsForUser: [],
        }),
        deniedTools: [],
      };
    }
    if (plannerCalls === 3) {
      return {
        status: "ok",
        text: JSON.stringify({
          stances: [{ topicId: "t1", optionId: "a", reason: "Agreed if rate-limited per IP" }],
        }),
        deniedTools: [],
      };
    }
    if (plannerCalls === 4) {
      return {
        status: "ok",
        text: JSON.stringify({ recommendation: "ok", reuse: [], concerns: [], questions: [] }),
        deniedTools: [],
      };
    }
    capturedRound2Prompt = req.prompt;
    return {
      status: "ok",
      text: JSON.stringify({ agreed: ["Keep CSV format"], topics: [], questionsForUser: [] }),
      deniedTools: [],
    };
  });
  const coder = makeMember("codex", "Coder", async () => ({
    status: "ok",
    text: JSON.stringify({ recommendation: "Protect export endpoint", reuse: [], concerns: [], questions: [] }),
    deniedTools: [],
  }));
  const reviewer = makeMember("antigravity", "Reviewer", async () => ({
    status: "ok",
    text: JSON.stringify({ recommendation: "Rate limit export endpoint", reuse: [], concerns: [], questions: [] }),
    deniedTools: [],
  }));

  const round1 = await runMeeting({
    request: "Build CSV export",
    copy: fakeCopy(),
    seats: { planner, coder, reviewer },
    sameModel: false,
    projectContext: "",
    hooks: defaultHooks(),
    signal: new AbortController().signal,
  });
  assert.equal(round1.status, "ready");
  assert.ok(round1.record.summary);
  assert.equal(round1.record.summary.agreedAfterDebate.length, 1);
  assert.match(round1.record.summary.agreedAfterDebate[0], /Agreed if rate-limited per IP/);

  const round2 = await runMeeting({
    request: "Build CSV export",
    copy: fakeCopy(),
    previous: { record: round1.record, decisions: { picks: {}, answers: {}, note: "Also support UTF-8 BOM" } },
    seats: { planner, coder, reviewer },
    sameModel: false,
    projectContext: "",
    hooks: defaultHooks(),
    signal: new AbortController().signal,
  });
  assert.equal(round2.status, "ready");
  assert.match(capturedRound2Prompt, /Agreed if rate-limited per IP/);
  assert.ok(round2.record.priorDecisions?.some((d) => d.includes("Agreed if rate-limited per IP")));

  const specPrompt = buildMeetingSpecPrompt(round2.record, { picks: {}, answers: {} }, "");
  assert.match(specPrompt, /Settled decisions from earlier rounds:/);
  assert.match(specPrompt, /Agreed if rate-limited per IP/);
});

test("Meeting Multi-Spec (v1.6.0): filterMeetingSpecFiles, sanitizeMeetingRecord, and buildMeetingSpecPrompt scope strictly to activeSlug", async () => {
  const candidateFiles = [
    { path: ".vibecode/specs/requirements.md", content: "# Flat req" },
    { path: ".vibecode/specs/checkout-flow/requirements.md", content: "# Checkout req" },
    { path: ".vibecode/specs/checkout-flow/design.md", content: "# Checkout design" },
    { path: ".vibecode/specs/checkout-flow/tasks.md", content: "- [ ] Task 1" },
    { path: ".vibecode/specs/other-feature/tasks.md", content: "- [ ] Wrong spec" },
    { path: "src/index.ts", content: "evil();" },
  ];

  // Legacy default flat spec
  const flat = filterMeetingSpecFiles(candidateFiles);
  assert.deepEqual(flat.kept.map((f) => f.path), [".vibecode/specs/requirements.md"]);
  assert.equal(flat.dropped.length, 5);

  // Named Multi-Spec folder
  const scoped = filterMeetingSpecFiles(candidateFiles, "checkout-flow");
  assert.deepEqual(scoped.kept.map((f) => f.path), [
    ".vibecode/specs/checkout-flow/requirements.md",
    ".vibecode/specs/checkout-flow/design.md",
    ".vibecode/specs/checkout-flow/tasks.md",
  ]);
  assert.ok(scoped.dropped.includes(".vibecode/specs/requirements.md"));
  assert.ok(scoped.dropped.includes("src/index.ts"));

  // Invalid traversal slug keeps zero files (never falls back to overwriting default spec!)
  const traversal = filterMeetingSpecFiles(candidateFiles, "../evil");
  assert.deepEqual(traversal.kept, []);

  // MeetingRecord persists specSlug & specKind across runMeeting, sanitizeMeetingRecord, and buildMeetingSpecPrompt
  const noopMember = makeMember("api-gemini", "Role", async () =>
    okJson({
      recommendation: "Fix race condition in cart checkout",
      reuse: ["src/cart.ts"],
      concerns: ["Double submit"],
      questions: [],
      agreed: ["Idempotency key on checkout"],
      topics: [],
      questionsForUser: ["Which status code on duplicate?"],
    }),
  );
  const outcome = await runMeeting({
    request: "Fix double charge bug",
    specSlug: "checkout-flow",
    specKind: "bugfix",
    copy: fakeCopy(),
    seats: { planner: noopMember, coder: noopMember, reviewer: noopMember },
    sameModel: false,
    projectContext: "",
    hooks: defaultHooks(),
    signal: new AbortController().signal,
  });
  assert.equal(outcome.status, "ready");
  assert.equal(outcome.record.specSlug, "checkout-flow");
  assert.equal(outcome.record.specKind, "bugfix");

  const sanitized = sanitizeMeetingRecord(JSON.parse(JSON.stringify(outcome.record)));
  assert.equal(sanitized?.specSlug, "checkout-flow");
  assert.equal(sanitized?.specKind, "bugfix");

  const prompt = buildMeetingSpecPrompt(sanitized!, { picks: {}, answers: {} }, "");
  assert.match(prompt, /\.vibecode\/specs\/checkout-flow\/requirements\.md/);
  assert.match(prompt, /\.vibecode\/specs\/checkout-flow\/design\.md/);
  assert.match(prompt, /\.vibecode\/specs\/checkout-flow\/tasks\.md/);
  assert.doesNotMatch(prompt, /Output ONLY[\s\S]*\.vibecode\/specs\/requirements\.md/);
});
