import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const { loadEnvConfig } = createRequire(import.meta.url)("@next/env");
const repositoryRoot = fileURLToPath(new URL("../", import.meta.url));

// Load the shared repository-root .env.local into this process before app startup.
loadEnvConfig(repositoryRoot);
