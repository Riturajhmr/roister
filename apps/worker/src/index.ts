import { createJobPoller } from "./job-poller.js";
import { getLlmConfiguration } from "./llm-config.js";

const poller = createJobPoller();
let shuttingDown = false;

async function shutdown(signal: NodeJS.Signals) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.info(`Received ${signal}; stopping worker.`);
  await poller.stop();
  process.exitCode = 0;
}

process.once("SIGINT", () => void shutdown("SIGINT"));
process.once("SIGTERM", () => void shutdown("SIGTERM"));

async function main() {
  const llm = getLlmConfiguration();
  console.info(`LLM provider configured: ${llm.provider} (${llm.modelName}).`);
  console.info("Roister worker started.");
  await poller.start();
}

void main().catch(async (error: unknown) => {
  console.error("Worker initialization failed.", error);
  await poller.stop();
  process.exitCode = 1;
});
