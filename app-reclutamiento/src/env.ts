export interface Env {
  CONFIG: KVNamespace;
  DATA: KVNamespace;
  DB: D1Database;
  FILES: R2Bucket;
  ENVIRONMENT?: string;
  // Worker secret (portal): Meta token with leads_retrieval, pages_show_list, pages_read_engagement, pages_manage_ads
  META_TOKEN?: string;
  // Local dev mode: only ever set in .dev.vars
  ENV?: string;
  DEV_USER_EMAIL?: string;
  DEV_USER_ROLES?: string;
}

export type Environment = "prod" | "dev";

/** Returns ENVIRONMENT; throws for any other value, including unset. No default. */
export function readEnvironment(env: Pick<Env, "ENVIRONMENT">): Environment {
  if (env.ENVIRONMENT === "prod" || env.ENVIRONMENT === "dev") return env.ENVIRONMENT;
  throw new Error('ENVIRONMENT must be "prod" or "dev"');
}
