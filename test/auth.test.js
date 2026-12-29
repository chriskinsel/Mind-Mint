import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AUDIENCE, GRANT, federationConfig, canFederate,
  fetchIdentityToken, exchangeBody, exchangeToken, federatedToken, resolveAuth
} from '../src/sources/auth.js';

const ENV = {
  ANTHROPIC_FEDERATION_RULE_ID: 'fdrl_test',
  ANTHROPIC_ORGANIZATION_ID: 'org-uuid',
  ANTHROPIC_SERVICE_ACCOUNT_ID: 'svac_test',
  ANTHROPIC_WORKSPACE_ID: 'wrkspc_test',
  ACTIONS_ID_TOKEN_REQUEST_URL: 'https://runner.example/token?x=1',
  ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'runner-secret'
};

const ok = (body) => ({ ok: true, status: 200, json: async () => body });
const fail = (status, text = '') => ({ ok: false, status, text: async () => text });

test('federationConfig reads the runner and rule variables', () => {
  const cfg = federationConfig(ENV);
  assert.equal(cfg.ruleId, 'fdrl_test');
  assert.equal(cfg.organizationId, 'org-uuid');
  assert.equal(cfg.requestUrl, 'https://runner.example/token?x=1');
  assert.equal(cfg.requestToken, 'runner-secret');
});

test('federationConfig defaults every field to empty', () => {
  const cfg = federationConfig({});
  assert.deepEqual(Object.values(cfg), ['', '', '', '', '', '']);
});

test('canFederate needs the rule, the organization and both runner variables', () => {
  assert.equal(canFederate(federationConfig(ENV)), true);
  for (const drop of [
    'ANTHROPIC_FEDERATION_RULE_ID',
    'ANTHROPIC_ORGANIZATION_ID',
    'ACTIONS_ID_TOKEN_REQUEST_URL',
    'ACTIONS_ID_TOKEN_REQUEST_TOKEN'
  ]) {
    const env = { ...ENV };
    delete env[drop];
    assert.equal(canFederate(federationConfig(env)), false, `${drop} should be required`);
  }
});

test('canFederate does not need the service account or workspace', () => {
  const env = { ...ENV };
  delete env.ANTHROPIC_SERVICE_ACCOUNT_ID;
  delete env.ANTHROPIC_WORKSPACE_ID;
  assert.equal(canFederate(federationConfig(env)), true);
});

test('canFederate tolerates a missing config', () => {
  assert.equal(canFederate(), false);
});

test('fetchIdentityToken appends the audience and sends the runner token', async () => {
  let seen;
  const jwt = await fetchIdentityToken(federationConfig(ENV), {
    fetchImpl: async (url, init) => { seen = { url, init }; return ok({ value: 'jwt-123' }); }
  });
  assert.equal(jwt, 'jwt-123');
  assert.equal(seen.url, `https://runner.example/token?x=1&audience=${encodeURIComponent(AUDIENCE)}`);
  assert.equal(seen.init.headers.authorization, 'Bearer runner-secret');
});

test('fetchIdentityToken reports a refusal from the runner', async () => {
  await assert.rejects(
    fetchIdentityToken(federationConfig(ENV), { fetchImpl: async () => fail(403) }),
    /identity token: HTTP 403/
  );
});

test('fetchIdentityToken rejects a response with no token in it', async () => {
  await assert.rejects(
    fetchIdentityToken(federationConfig(ENV), { fetchImpl: async () => ok({}) }),
    /no value/
  );
});

test('exchangeBody sends the grant type the endpoint expects', () => {
  const body = exchangeBody(federationConfig(ENV), 'jwt-123');
  assert.equal(body.grant_type, GRANT);
  assert.equal(body.assertion, 'jwt-123');
  assert.equal(body.federation_rule_id, 'fdrl_test');
  assert.equal(body.organization_id, 'org-uuid');
  assert.equal(body.service_account_id, 'svac_test');
  assert.equal(body.workspace_id, 'wrkspc_test');
});

test('exchangeBody omits the optional fields rather than sending blanks', () => {
  const env = { ...ENV };
  delete env.ANTHROPIC_SERVICE_ACCOUNT_ID;
  delete env.ANTHROPIC_WORKSPACE_ID;
  const body = exchangeBody(federationConfig(env), 'jwt-123');
  assert.equal('service_account_id' in body, false);
  assert.equal('workspace_id' in body, false);
});

test('exchangeToken posts JSON and returns the access token', async () => {
  let seen;
  const token = await exchangeToken(federationConfig(ENV), 'jwt-123', {
    fetchImpl: async (url, init) => { seen = { url, init }; return ok({ access_token: 'sk-ant-oat01-x', expires_in: 600 }); }
  });
  assert.equal(token, 'sk-ant-oat01-x');
  assert.equal(seen.url, 'https://api.anthropic.com/v1/oauth/token');
  assert.equal(seen.init.method, 'POST');
  assert.equal(seen.init.headers['content-type'], 'application/json');
  assert.equal(JSON.parse(seen.init.body).assertion, 'jwt-123');
});

test('exchangeToken keeps the status on a denied exchange', async () => {
  await assert.rejects(
    exchangeToken(federationConfig(ENV), 'jwt', { fetchImpl: async () => fail(401, 'Authentication failed') }),
    /token exchange: HTTP 401.*Authentication failed/
  );
});

test('exchangeToken rejects a response carrying no token', async () => {
  await assert.rejects(
    exchangeToken(federationConfig(ENV), 'jwt', { fetchImpl: async () => ok({ expires_in: 600 }) }),
    /no access_token/
  );
});

test('federatedToken runs both legs in order', async () => {
  const urls = [];
  const token = await federatedToken(federationConfig(ENV), {
    fetchImpl: async (url) => {
      urls.push(url);
      return url.includes('runner.example') ? ok({ value: 'jwt-123' }) : ok({ access_token: 'sk-ant-oat01-y' });
    }
  });
  assert.equal(token, 'sk-ant-oat01-y');
  assert.equal(urls.length, 2);
  assert.match(urls[0], /runner\.example/);
  assert.match(urls[1], /oauth\/token/);
});

test('resolveAuth prefers a key that someone deliberately set', async () => {
  const auth = await resolveAuth({ ...ENV, ANTHROPIC_API_KEY: 'sk-ant-key' }, {
    fetchImpl: async () => { throw new Error('should not exchange'); }
  });
  assert.deepEqual(auth, { kind: 'key', key: 'sk-ant-key' });
});

test('resolveAuth federates when there is no key', async () => {
  const auth = await resolveAuth(ENV, {
    fetchImpl: async (url) => (url.includes('runner.example')
      ? ok({ value: 'jwt' })
      : ok({ access_token: 'sk-ant-oat01-z' }))
  });
  assert.deepEqual(auth, { kind: 'federated', token: 'sk-ant-oat01-z' });
});

test('resolveAuth returns null off a runner, so the digest falls back', async () => {
  assert.equal(await resolveAuth({}), null);
});
