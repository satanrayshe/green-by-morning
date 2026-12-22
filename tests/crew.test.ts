import { describe, it, expect, beforeEach, afterEach } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import * as os from "node:os";
import {
  CrewStep,
  saveCheckpoint,
  loadCheckpoint,
  buildIssueWorkflow,
  runIssue
} from "../src/crew.js";

describe("crew", () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "gbm-crew-"));
  });

  afterEach(() => {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  });

  it("three steps a, b, c run in order with the issue id and result in completed, resumed false", async () => {
    const called: string[] = [];
    const steps: CrewStep[] = [
      {
        id: "a",
        run: async (issue: string) => {
          called.push("a:" + issue);
          return "resA";
        }
      },
      {
        id: "b",
        run: async (issue: string) => {
          called.push("b:" + issue);
          return "resB";
        }
      },
      {
        id: "c",
        run: async (issue: string) => {
          called.push("c:" + issue);
          return "resC";
        }
      }
    ];

    const beforeSteps: string[] = [];
    const beforeStep = async (stepId: string, issue: string) => {
      beforeSteps.push(stepId + ":" + issue);
    };

    const checkpointFile = path.join(tmpDir, "ckpt.json");
    const res = await runIssue(steps, "my-issue", checkpointFile, beforeStep);

    expect(res).toEqual({
      status: "completed",
      resumed: false,
      error: ""
    });
    expect(called).toEqual(["a:my-issue", "b:my-issue", "c:my-issue"]);
  });

  it("beforeStep is called before each step with (stepId, issue), in order", async () => {
    const steps: CrewStep[] = [
      { id: "step1", run: async () => "1" },
      { id: "step2", run: async () => "2" }
    ];

    const beforeCalls: Array<[string, string]> = [];
    const beforeStep = async (stepId: string, issue: string) => {
      beforeCalls.push([stepId, issue]);
    };

    const checkpointFile = path.join(tmpDir, "ckpt.json");
    await runIssue(steps, "issue-123", checkpointFile, beforeStep);

    expect(beforeCalls).toEqual([
      ["step1", "issue-123"],
      ["step2", "issue-123"]
    ]);
  });

  it("a checkpoint file exists after a completed run and loadCheckpoint returns an object with a workflowRunId", async () => {
    const steps: CrewStep[] = [{ id: "x", run: async () => "x" }];
    const checkpointFile = path.join(tmpDir, "ckpt.json");
    await runIssue(steps, "iss", checkpointFile, async () => {});

    expect(fs.existsSync(checkpointFile)).toBe(true);
    const loaded = loadCheckpoint(checkpointFile);
    expect(loaded).toBeDefined();
    expect(typeof loaded?.workflowRunId).toBe("string");
    expect(loaded?.workflowRunId.length).toBeGreaterThan(0);
  });

  it("PULL THE PLUG: step b throws on first call, resumes successfully", async () => {
    let bCalls = 0;
    const called: string[] = [];
    const steps: CrewStep[] = [
      {
        id: "a",
        run: async () => {
          called.push("a");
          return "a";
        }
      },
      {
        id: "b",
        run: async () => {
          bCalls++;
          called.push("b");
          if (bCalls === 1) {
            throw new Error("plug pulled error message");
          }
          return "b";
        }
      },
      {
        id: "c",
        run: async () => {
          called.push("c");
          return "c";
        }
      }
    ];

    const checkpointFile = path.join(tmpDir, "plug.json");
    const res1 = await runIssue(steps, "issue-plug", checkpointFile, async () => {});

    expect(res1.status).toBe("failed");
    expect(res1.resumed).toBe(false);
    expect(res1.error).toContain("plug pulled error message");
    expect(called).toEqual(["a", "b"]);

    // Second run
    const res2 = await runIssue(steps, "issue-plug", checkpointFile, async () => {});

    expect(res2.status).toBe("completed");
    expect(res2.resumed).toBe(true);
    expect(res2.error).toBe("");
    expect(called).toEqual(["a", "b", "b", "c"]);
  });

  it("a different checkpoint file starts fresh (a runs again)", async () => {
    const called: string[] = [];
    const steps: CrewStep[] = [
      {
        id: "a",
        run: async () => {
          called.push("a");
          return "a";
        }
      }
    ];

    const ckpt1 = path.join(tmpDir, "1.json");
    const ckpt2 = path.join(tmpDir, "2.json");

    await runIssue(steps, "issue", ckpt1, async () => {});
    expect(called).toEqual(["a"]);

    await runIssue(steps, "issue", ckpt2, async () => {});
    expect(called).toEqual(["a", "a"]);
  });

  it("a failed run's error text is the message of the thrown error and a completed run's error is empty", async () => {
    const steps: CrewStep[] = [
      {
        id: "fail-step",
        run: async () => {
          throw new Error("specific task execution failed");
        }
      }
    ];
    const checkpointFile = path.join(tmpDir, "err.json");
    const res = await runIssue(steps, "issue-err", checkpointFile, async () => {});
    expect(res.status).toBe("failed");
    expect(res.error).toContain("specific task execution failed");

    const okSteps: CrewStep[] = [
      {
        id: "ok-step",
        run: async () => "ok"
      }
    ];
    const okCheckpointFile = path.join(tmpDir, "ok.json");
    const okRes = await runIssue(okSteps, "issue-ok", okCheckpointFile, async () => {});
    expect(okRes.status).toBe("completed");
    expect(okRes.error).toBe("");
  });
  it("loadCheckpoint returns undefined for missing file, broken JSON, '5', and non-workflowRunId object", async () => {
    const missing = path.join(tmpDir, "missing.json");
    expect(loadCheckpoint(missing)).toBeUndefined();

    const broken = path.join(tmpDir, "broken.json");
    fs.writeFileSync(broken, "not-json", "utf8");
    expect(loadCheckpoint(broken)).toBeUndefined();

    const numFile = path.join(tmpDir, "num.json");
    fs.writeFileSync(numFile, "5", "utf8");
    expect(loadCheckpoint(numFile)).toBeUndefined();

    const noIdFile = path.join(tmpDir, "noid.json");
    fs.writeFileSync(noIdFile, JSON.stringify({ checkpoint: {} }), "utf8");
    expect(loadCheckpoint(noIdFile)).toBeUndefined();
  });

  it("saveCheckpoint leaves no .tmp file and round-trips through loadCheckpoint", async () => {
    const file = path.join(tmpDir, "roundtrip.json");
    const data = { workflowRunId: "run-123", checkpoint: { state: 1 } };
    saveCheckpoint(file, data);

    expect(fs.existsSync(file)).toBe(true);
    expect(fs.existsSync(file + ".tmp")).toBe(false);

    const loaded = loadCheckpoint(file);
    expect(loaded).toEqual(data);
  });

  it("buildIssueWorkflow with no steps throws 'no steps'", () => {
    expect(() => buildIssueWorkflow([], async () => {})).toThrow("no steps");
  });
});
