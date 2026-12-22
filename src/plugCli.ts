import { plugDemo } from "./plug.js";
import { setTimeout } from "node:timers/promises";

async function main() {
  const exitCode = await plugDemo(
    ".plug-demo",
    4000,
    (ms) => setTimeout(ms),
    (line) => process.stdout.write(line + "\n")
  );
  process.exitCode = exitCode;
}

main();
