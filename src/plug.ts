import * as fs from "node:fs";
import * as path from "node:path";
import { CrewStep, runIssue } from "./crew.js";

export const PLUG_STEPS = ["pin", "bite", "fix", "check", "decide"] as const;

export function plugSteps(
  dir: string,
  waitMs: number,
  sleep: (ms: number) => Promise<void>,
  say: (line: string) => void
): CrewStep[] {
  return PLUG_STEPS.map((name) => ({
    id: name,
    run: async (issue: string) => {
      say(`step ${name}: started`);
      await sleep(waitMs);
      const stepsFile = path.join(dir, "steps-done.txt");
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      fs.appendFileSync(stepsFile, `${name}\n`, "utf8");
      say(`step ${name}: finished and checkpointed`);
      return name + " done";
    },
  }));
}

export async function plugDemo(
  dir: string,
  waitMs: number,
  sleep: (ms: number) => Promise<void>,
  say: (line: string) => void
): Promise<number> {
  const checkpoint = path.join(dir, "checkpoint.json");
  const finishedFile = path.join(dir, "finished");

  if (fs.existsSync(finishedFile)) {
    say("this demo run is already finished; delete the folder " + dir + " to start again");
    return 0;
  }

  if (fs.existsSync(checkpoint)) {
    say("found a checkpoint: resuming; finished steps will not run again");
  } else {
    say("no checkpoint: starting from the first step; press Ctrl+C at any moment, then run the same command again");
  }

  const result = await runIssue(
    plugSteps(dir, waitMs, sleep, say),
    "plug-demo",
    checkpoint,
    async () => {}
  );

  if (result.status === "completed") {
    fs.writeFileSync(finishedFile, "", "utf8");
    say("all five steps done; steps-done.txt lists each step exactly once");
    return 0;
  } else {
    say("stopped: " + result.error);
    return 1;
  }
}
