// Gets the build a Claude credential without storing one.
//
// The alternative was an API key in Actions secrets. This is better for a
// repository that is public and meant to stay that way: there is no key to
// leak, rotate or forget, and the credential a run does get is scoped to one
// service account and expires in minutes.
//
// How it works: GitHub signs a short-lived token saying which repository,
// branch and event this run is. Anthropic has a rule naming that repository,
// and trades a matching token for an access token. Nothing secret is stored at
// either end — the rule, organization and account identifiers below are just
// names, which is why they sit in the workflow file in plain sight.
//
// The exchange is one POST, so it is written out here rather than taking on
// the SDK as a dependency. The page itself has never had one and the pipeline
// has none either.

const TOKEN_ENDPOINT = 'https://api.anthropic.com/v1/oauth/token';

// Must match the audience the federation rule was created with. GitHub puts
// it in the token's `aud` claim and Anthropic checks it.
export const AUDIENCE = 'https://api.anthropic.com';

export const GRANT = 'urn:ietf:params:oauth:grant-type:jwt-bearer';

export function federationConfig(env = process.env) {
  return {
    ruleId: env.ANTHROPIC_FEDERATION_RULE_ID || '',
    organizationId: env.ANTHROPIC_ORGANIZATION_ID || '',
    serviceAccountId: env.ANTHROPIC_SERVICE_ACCOUNT_ID || '',
    workspaceId: env.ANTHROPIC_WORKSPACE_ID || '',
    // Set by the runner, but only for a job that asks for `id-token: write`.
    requestUrl: env.ACTIONS_ID_TOKEN_REQUEST_URL || '',
    requestToken: env.ACTIONS_ID_TOKEN_REQUEST_TOKEN || ''
  };
}

// The service account and workspace are optional: the rule already names the
// account, and a single-workspace rule needs no workspace. The rest are not.
export function canFederate(cfg = {}) {
  return Boolean(cfg.ruleId && cfg.organizationId && cfg.requestUrl && cfg.requestToken);
}

// Asks the runner for a signed token describing this run.
export async function fetchIdentityToken(cfg, { fetchImpl = fetch } = {}) {
  const url = `${cfg.requestUrl}&audience=${encodeURIComponent(AUDIENCE)}`;
  const res = await fetchImpl(url, {
    headers: { authorization: `Bearer ${cfg.requestToken}` }
  });
  if (!res.ok) throw new Error(`identity token: HTTP ${res.status}`);
  const body = await res.json();
  const jwt = body?.value;
  if (!jwt) throw new Error('identity token: no value in response');
  return jwt;
}

export function exchangeBody(cfg, assertion) {
  const body = {
    grant_type: GRANT,
    assertion,
    federation_rule_id: cfg.ruleId,
    organization_id: cfg.organizationId
  };
  if (cfg.serviceAccountId) body.service_account_id = cfg.serviceAccountId;
  if (cfg.workspaceId) body.workspace_id = cfg.workspaceId;
  return body;
}

// A denied exchange comes back as an opaque 401 whichever check failed, so the
// status is passed through for the log and the Console's authentication
// history is where the reason actually lives.
export async function exchangeToken(cfg, assertion, { fetchImpl = fetch } = {}) {
  const res = await fetchImpl(TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(exchangeBody(cfg, assertion))
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`token exchange: HTTP ${res.status}${detail ? `: ${detail.slice(0, 160)}` : ''}`);
  }
  const body = await res.json();
  const token = body?.access_token;
  if (!token) throw new Error('token exchange: no access_token in response');
  return token;
}

export async function federatedToken(cfg, opts = {}) {
  return exchangeToken(cfg, await fetchIdentityToken(cfg, opts), opts);
}

// What the rest of the build asks for. A key set in the environment wins,
// because someone who deliberately sets one means it; federation is the
// unattended path. Null means the summaries go unwritten, which the page says
// out loud rather than hiding.
export async function resolveAuth(env = process.env, opts = {}) {
  if (env.ANTHROPIC_API_KEY) return { kind: 'key', key: env.ANTHROPIC_API_KEY };
  const cfg = federationConfig(env);
  if (!canFederate(cfg)) return null;
  return { kind: 'federated', token: await federatedToken(cfg, opts) };
}
