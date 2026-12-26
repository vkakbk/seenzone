import type { Instrumentation } from "next";

/** Next.js cancels any request made while it's preparing a page, which would lose the report of what just broke. This remembers what it's like outside of that. */
export async function register() {
  if (process.env.NEXT_RUNTIME === "edge") return;
  const { AsyncLocalStorage } = await import("node:async_hooks");
  (globalThis as { outsidePages?: unknown }).outsidePages = AsyncLocalStorage.snapshot();
}

/** Every error a page, address or action didn't deal with itself. */
export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  if (process.env.NEXT_RUNTIME === "edge") return;
  const { reportPage } = await import("./lib/report");
  await reportPage(request.path, context.routeType, error);
};
