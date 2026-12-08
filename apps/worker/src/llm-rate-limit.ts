import { createStartRateLimiter } from "./company-fit/engine.js";

const limiters = new Map<number, ReturnType<typeof createStartRateLimiter>>();

/** Share request pacing across all stage jobs for this worker process. */
export function getLlmStartRateLimiter(requestsPerMinute: number) {
  let limiter = limiters.get(requestsPerMinute);
  if (!limiter) {
    limiter = createStartRateLimiter(requestsPerMinute);
    limiters.set(requestsPerMinute, limiter);
  }
  return limiter;
}
