import { AgentWorkflowRunner, OmegaRuntime, ToolRegistry, defineWorkflow, inputStep, outputStep, tool, toolStep } from "@future-agi/omega-core";
import * as fs from "node:fs";
import * as path from "node:path";

export interface CrewStep {
  id: string;
  run: (issue: string) => Promise<string>;
}

export interface IssueRunResult {
  status: string;
  resumed: boolean;
  error: string;
}

export interface SavedCheckpoint {
  workflowRunId: string;
  checkpoint: unknown;
}

export function saveCheckpoint(file: string, saved: SavedCheckpoint): void {
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const tmpFile = file + ".tmp";
  const json = JSON.stringify(saved, null, 2);
  fs.writeFileSync(tmpFile, json, "utf8");
  fs.renameSync(tmpFile, file);
}

export function loadCheckpoint(file: string): SavedCheckpoint | undefined {
  try {
    if (!fs.existsSync(file)) {
      return undefined;
    }
    const content = fs.readFileSync(file, "utf8");
    const parsed = JSON.parse(content);
    if (
      isObject(parsed) &&
      typeof parsed["workflowRunId"] === "string" &&
      "checkpoint" in parsed &&
      parsed["checkpoint"] !== undefined &&
      parsed["checkpoint"] !== null &&
      isObject(parsed["checkpoint"])
    ) {
      return {
        workflowRunId: parsed["workflowRunId"],
        checkpoint: parsed["checkpoint"]
      };
    }
    return undefined;
  } catch {
    return undefined;
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function savedInput(checkpoint: unknown): { issue: string } | undefined {
  if (!isObject(checkpoint)) return undefined;
  const state = checkpoint["state"];
  if (!isObject(state)) return undefined;
  const input = state["input"];
  if (!isObject(input)) return undefined;
  const issue = input["issue"];
  return typeof issue === "string" ? { issue } : undefined;
}

function errorText(output: unknown): string {
  if (isObject(output)) {
    const err = output["error"];
    if (typeof err === "string") {
      return err;
    }
  }
  return "";
}

export function buildIssueWorkflow(
  steps: readonly CrewStep[],
  beforeStep: (stepId: string, issue: string) => Promise<void>
): { workflow: ReturnType<typeof defineWorkflow>["workflow"]; tools: ToolRegistry } {
  if (steps.length === 0) {
    throw new Error("no steps");
  }

  const tools = new ToolRegistry();
  const stepDefs = steps.map((step) => {
    const toolName = "step_" + step.id;
    const t = tool({
      name: toolName,
      description: `Step ${step.id}`,
      inputSchema: { issue: "string" },
      execute: async (inputObj: { issue?: string }) => {
        const issue = typeof inputObj.issue === "string" ? inputObj.issue : "";
        await beforeStep(step.id, issue);
        const summary = await step.run(issue);
        return { step: step.id, summary };
      }
    });
    tools.register(t);
    return toolStep(toolName, toolName, {
      arguments: { issue: "{{input.issue}}" }
    });
  });

    const stepsNames = steps.map((s) => s.id);
    const lastStep = steps.at(-1);
    const lastStepId = lastStep?.id;
    const lastToolName = "nodes.step_" + lastStepId + ".content";

  const wf = defineWorkflow({
    id: "issue-workflow",
    name: "Issue Workflow",
    steps: [
      inputStep(),
      ...stepDefs,
      outputStep("final", { inputFrom: lastToolName })
    ]
  }).workflow;

  return { workflow: wf, tools };
}

type ResumeOptions = NonNullable<Parameters<AgentWorkflowRunner["resume"]>[2]>;

export async function runIssue(
  steps: readonly CrewStep[],
  issue: string,
  checkpointFile: string,
  beforeStep: (stepId: string, issue: string) => Promise<void>
): Promise<IssueRunResult> {
  const { workflow, tools } = buildIssueWorkflow(steps, beforeStep);

  const runner = new AgentWorkflowRunner({
    runtime: new OmegaRuntime({ tools }),
    onEvent: (e) => {
      if (isObject(e) && e["kind"] === "workflow.checkpointed") {
        if (typeof e["workflowRunId"] === "string" && e["checkpoint"] !== undefined) {
          saveCheckpoint(checkpointFile, {
            workflowRunId: e["workflowRunId"],
            checkpoint: e["checkpoint"]
          });
        }
      }
    }
  });

  const saved = loadCheckpoint(checkpointFile);
  const resumed = saved !== undefined;

  let inputObj = { issue };
  if (saved) {
    const sInput = savedInput(saved.checkpoint);
    if (sInput) {
      inputObj = sInput;
    }
  }

  const result = resumed
    ? await runner.resume(workflow, { input: inputObj }, { checkpoint: saved.checkpoint } as ResumeOptions)
    : await runner.run(workflow, { input: { issue } });

  let status = isObject(result) && typeof result["status"] === "string" ? result["status"] : "unknown";
  if (status === "succeeded") {
    status = "completed";
  }

  let errorStr = "";
  if (isObject(result)) {
    const output = result["output"];
    errorStr = errorText(output);
  }

  return {
    status,
    resumed,
    error: errorStr
  };
}
