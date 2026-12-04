export interface JobPoller {
  start(): Promise<void>;
  stop(): Promise<void>;
}

/** Placeholder only: durable PostgreSQL polling is planned for a later phase. */
export function createJobPoller(): JobPoller {
  let idleTimer: NodeJS.Timeout | undefined;
  return {
    async start() {
      console.info("Job polling is not configured yet.");
      idleTimer = setInterval(() => {}, 30_000);
    },
    async stop() {
      if (idleTimer) clearInterval(idleTimer);
      idleTimer = undefined;
    },
  };
}
