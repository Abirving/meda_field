import handler from "vinext/server/fetch-handler";
import { runWithConnectorBinding } from "../lib/connector-context";
import type { ConnectorBinding } from "../lib/connector-contract.mjs";
import { TurfService } from "../lib/service.ts";
import { SPACE } from "../lib/domain.ts";

type RuntimeEnv = Cloudflare.Env & { DB?: D1Database };
type WorkerContext = ExecutionContext<{ CONNECTORS?: ConnectorBinding }>;

/**
 * Cron housekeeping: releases expired holds, closes out games whose play window
 * has passed, and prunes stale session, reset, and rate-limit rows. Runs inside
 * `waitUntil` so the trigger is acknowledged without blocking the event loop.
 */
async function runMaintenance(env: RuntimeEnv) {
  if (!env.DB) return;
  const service = new TurfService(env.DB, SPACE);
  await service.init();
  await service.runScheduledMaintenance();
}

const worker = {
  fetch(request: Request, env: Cloudflare.Env, ctx: WorkerContext) {
    let binding = ctx.props?.CONNECTORS;
    // Local preview emulates the same request-scoped capability. This branch and
    // the auxiliary service binding are absent from production builds.
    if (import.meta.env.DEV && !binding && env.CONNECTORS) {
      const preview = env.CONNECTORS;
      const expiresAt = Date.now() + 60_000;
      binding = {
        async getContext() {
          if (Date.now() >= expiresAt) return { status: "request_context_expired" };
          return preview.getContext?.() ?? { status: "binding_unavailable" };
        },
        async invoke(connectorId, actionName, args) {
          if (Date.now() >= expiresAt) {
            return { status: "request_context_expired", message: "This request has expired. Please try again." };
          }
          return preview.invoke(connectorId, actionName, args);
        },
      };
    }
    return runWithConnectorBinding(binding, () => handler.fetch(request, env, ctx));
  },
  scheduled(_controller: ScheduledController, env: Cloudflare.Env, ctx: WorkerContext) {
    ctx.waitUntil(runMaintenance(env as RuntimeEnv));
  },
};

export default worker;
