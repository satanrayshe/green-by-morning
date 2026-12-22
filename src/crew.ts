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
      typeof parsed === "object" &&
      parsed !== null &&
      typeof (parsed as SavedCheckpoint).workflowRunId === "string" &&
      "checkpoint" in parsed &&
      (parsed as SavedCheckpoint).checkpoint !== undefined &&
      (parsed as SavedCheckpoint).checkpoint !== null &&
      typeof (parsed as SavedCheckpoint).checkpoint === "object"
    ) {
      return parsed as SavedCheckpoint;
    }
    return undefined;
  } catch {
    return undefined;
  }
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

  const lastStepId = steps[steps.length - 1]?.id;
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

export async function runIssue(
  steps: readonly CrewStep[],
  issue: string,
  checkpointFile: string,
  beforeStep: (stepId: string, issue: string) => Promise<void>
): Promise<IssueRunResult> {
  const { workflow, tools } = buildIssueWorkflow(steps, beforeStep);

  const runner = new AgentWorkflowRunner({
    runtime: new OmegaRuntime({ tools }),
    onEvent: (e: any) => {
      if (e && e.kind === "workflow.checkpointed") {
        saveCheckpoint(checkpointFile, {
          workflowRunId: e.workflowRunId,
          checkpoint: e.checkpoint
        });
      }
    }
  });

  const saved = loadCheckpoint(checkpointFile);
  let result: any;
  let resumed = false;

  if (saved) {
    resumed = true;
    let inputObj = { issue };
    if (
      typeof saved.checkpoint === "object" &&
      saved.checkpoint !== null &&
      "state" in saved.checkpoint &&
      typeof (saved.checkpoint as any).state === "object" &&
      (saved.checkpoint as any).state !== null &&
      "input" in (saved.checkpoint as any).state
    ) {
      const savedInput = (saved.checkpoint as any).state.input;
      if (typeof savedInput === "object" && savedInput !== null && "issue" in savedInput) {
        const issVal = (savedInput as any).issue;
        if (typeof issVal === "string") {
          inputObj = { issue: issVal };
        }
      }
    }
    result = await runner.resume(workflow, { input: inputObj }, { checkpoint: saved.checkpoint as any });
  } else {
    resumed = false;
    result = await runner.run(workflow, { input: { issue } });
  }

  let status = typeof result?.status === "string" ? result.status : "unknown";
  if (status === "succeeded") {
    status = "completed";
  }

  let errorStr = "";
  const errVal = result?.error;
  if (errVal !== undefined && errVal !== null) {
    if (typeof errVal === "object" && "message" in errVal && typeof (errVal as any).message === "string") {
      errorStr = (errVal as any).message;
    } else {
      errorStr = String(errVal);
    }
  }

  return {
    status,
    resumed,
    error: errorStr
  };
}
