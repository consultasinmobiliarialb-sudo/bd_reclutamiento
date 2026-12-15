import { type Context, Hono } from "hono";
import { csrf } from "hono/csrf";
import { HTTPException } from "hono/http-exception";
import type { ContentfulStatusCode } from "hono/utils/http-status";

import { designSystem } from "../design-system/registry.generated";
import { BadRequestError } from "./app-errors";
import { assetResponse, assetUrl } from "./assets";
import { type AppEnv, type AuthDeps, AuthError, authMiddleware, ConfigError } from "./auth";
import { type Env, type Environment, readEnvironment } from "./env";
import { withAccessGate } from "./gate";
import { addRoutes, type RouteDeps, syncDeps } from "./routes";
import { runSync } from "./sync";
import { messages } from "./ui/messages";
import { ErrorPage } from "./ui/pages";

/** Error pages must render even when ENVIRONMENT is invalid: fall back to no banner. */
function errorEnvironment(env: AppEnv["Bindings"]): Environment {
  try {
    return readEnvironment(env);
  } catch {
    return "prod";
  }
}

function handleError(err: Error, c: Context<AppEnv>): Response | Promise<Response> {
  const environment = errorEnvironment(c.env);
  if (err instanceof AuthError) {
    const message = err.status === 403 ? messages.forbidden : err.message;
    return c.html(
      ErrorPage({ environment: environment, status: err.status, message: message }),
      err.status as ContentfulStatusCode,
    );
  }
  if (err instanceof HTTPException && err.status === 403) {
    // Origin check (csrf) rejection.
    return c.html(ErrorPage({ environment, status: 403, message: messages.forbidden }), 403);
  }
  if (err instanceof BadRequestError) {
    console.warn(`${err.name}: ${err.message}`);
    return c.html(ErrorPage({ environment, status: 400, message: err.message }), 400);
  }
  if (err instanceof ConfigError) {
    console.error(`config error: ${err.message}`);
    return c.html(ErrorPage({ environment: environment, status: 503, message: messages.notConfigured }), 503);
  }
  console.error("unhandled error", err);
  return c.html(ErrorPage({ environment: environment, status: 500, message: messages.internalError }), 500);
}

const LIVE_DEPS: RouteDeps = { fetch: (input, init) => fetch(input, init), now: () => new Date() };

export function createApp(deps: AuthDeps = {}, routeDeps: RouteDeps = LIVE_DEPS): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.onError(handleError);

  app.notFound((c) =>
    c.html(ErrorPage({ environment: errorEnvironment(c.env), status: 404, message: messages.notFound }), 404),
  );

  // Origin check on state-changing requests; the app sets no cookies.
  app.use("*", csrf());
  // Every route requires auth. ENVIRONMENT is never used to decide auth.
  app.use("*", authMiddleware(deps));

  app.get("/assets/:version/*", (c) => {
    const prefix = `/assets/${c.req.param("version")}/`;
    const res = assetResponse(c.req.param("version"), c.req.path.slice(prefix.length));
    return res ?? c.notFound();
  });

  app.get("/favicon.ico", (c) => c.redirect(assetUrl(designSystem.favicon), 302));

  addRoutes(app, routeDeps);

  return app;
}

/** Every 15 minutes (wrangler.jsonc): brings the new leads of Meta's recruitment forms. */
async function scheduled(_controller: ScheduledController, env: Env): Promise<void> {
  const run = await runSync(syncDeps(env, LIVE_DEPS), "automatica");
  console.log(`meta sync: ${run.status}, ${run.detail}`);
}

export default { fetch: withAccessGate(createApp().fetch), scheduled };
