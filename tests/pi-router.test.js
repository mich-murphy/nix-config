import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, test } from 'node:test';
import { getSupportedThinkingLevels } from '@earendil-works/pi-ai';
import { ModelRegistry, ModelRuntime } from '@earendil-works/pi-coding-agent';
import { Hegel, generators as g } from '@hegeldev/hegel';

const root = mkdtempSync(join(tmpdir(), 'pi-router-'));
after(() => rmSync(root, { recursive: true, force: true }));
const source = resolve('../config/agents/pi-router');
const agentDir = join(root, 'agent');
cpSync(source, join(root, 'guard'), { recursive: true });
cpSync(join(source, 'agents'), join(agentDir, 'agents'), { recursive: true });
symlinkSync(resolve('node_modules'), join(root, 'node_modules'));
writeFileSync(join(root, 'package.json'), '{"type":"module"}');
mkdirSync(join(root, 'cwd'));
process.env.PI_CODING_AGENT_DIR = agentDir;
process.env.PI_OFFLINE = '1';
delete process.env.OPENAI_API_KEY;
process.chdir(join(root, 'cwd'));

let guard;
(await import(join(root, 'guard/index.ts'))).default({
  on: (name, handler) => { if (name === 'tool_call') guard = handler; },
});

const defaults = {
  build: { model: 'openai/gpt-6.2-sol', thinking: 'high' },
  review: { model: 'openai/gpt-6.3-astra', thinking: 'high' },
  Explore: { model: 'openai/gpt-6-luna', thinking: 'high' },
  task: { model: 'claude/claude-5.5-haiku', thinking: 'medium' },
  research: { model: 'openai/gpt-6.3-astra', thinking: 'high' },
};
const roles = Object.keys(defaults);
const claudeIds = ['claude-5.5-haiku', 'claude-5.5-opus', 'claude-5.5-sonnet'];
const credentials = {
  subscription: { type: 'oauth', access: 'fake', refresh: 'fake', expires: 4102444800000 },
  apiKey: { type: 'api_key', key: 'fake' },
  none: undefined,
};

const stubProvider = (ids, apiKey = 'test') => ({
  name: 'Stub', baseUrl: 'agent-sdk://test', apiKey, api: 'claude',
  models: ids.map(id => ({
    id, name: id, reasoning: true, input: ['text'], contextWindow: 200000, maxTokens: 32000,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  })),
  streamSimple: () => { throw new Error('offline'); },
});

delete process.env.PI_ROUTER_TEST_UNSET;
const claudeKeys = { ready: 'test', locked: '$PI_ROUTER_TEST_UNSET', absent: undefined };

async function registryFor(openai, claude, setup = () => {}) {
  const authPath = join(root, `auth-${openai}-${claude}.json`);
  const credential = credentials[openai];
  writeFileSync(authPath, JSON.stringify(credential ? { openai: credential } : {}));
  const runtime = await ModelRuntime.create({ authPath, modelsPath: null, allowModelNetwork: false });
  if (claudeKeys[claude]) {
    runtime.registerProvider('claude', stubProvider(claudeIds, claudeKeys[claude]));
  }
  runtime.registerProvider('other', stubProvider(['other-model', 'gpt-6.2-sol']));
  setup(runtime);
  await runtime.refresh({ allowNetwork: false });
  return new ModelRegistry(runtime);
}

const states = [];
for (const openai of Object.keys(credentials)) {
  for (const claude of Object.keys(claudeKeys)) {
    states.push({ openai, claude, registry: await registryFor(openai, claude) });
  }
}
const ready = states.find(state => state.openai === 'subscription' && state.claude === 'ready');
const key = model => `${model.provider}/${model.id}`;
const usable = state => state.registry.getAll().filter(model =>
  (model.provider === 'openai' && state.openai === 'subscription') ||
  (model.provider === 'claude' && state.claude === 'ready'));

async function call(input, { registry }, hasUI = true, toolName = 'subagent') {
  const args = { prompt: 'x', description: 'x', ...input };
  let prompts = 0;
  const outcome = await guard({ toolName, input: args }, {
    hasUI, modelRegistry: registry, ui: { confirm: async () => { prompts++; return false; } },
  });
  return { blocked: outcome?.block === true, reason: outcome?.reason, args, prompts };
}

function property(slug, check, budget = 1000) {
  test(slug, () => new Hegel(check).databaseKey(slug)
    .settings({ profile: 'ci', testCases: Number(process.env.CASES ?? budget) }).run());
}

const role = g.sampledFrom(roles);
const levels = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
const knownIds = usable(ready).map(model => model.id);
const modelName = g.oneOf(
  g.sampledFrom(usable(ready).map(key)),
  g.sampledFrom(knownIds),
  g.sampledFrom(knownIds).map(id => id.toUpperCase()),
  g.sampledFrom(['other-model', 'other/other-model', 'other/gpt-6.2-sol']),
  g.sampledFrom(usable(ready).map(key)).map(name => name.toUpperCase()),
  g.sampledFrom(usable(ready).map(key)).map(name => name.slice(0, -1)),
  g.text(),
);

test('registry-returns-fresh-claude-models', () => {
  const [model] = ready.registry.getAvailable().filter(({ provider }) => provider === 'claude');
  assert.notEqual(ready.registry.find(model.provider, model.id), model);
  assert.deepEqual(ready.registry.find(model.provider, model.id), model);
});

test('locked-claude-is-listed-but-unavailable', () => {
  const { registry } = states.find(state => state.claude === 'locked');
  const claude = models => models.filter(({ provider }) => provider === 'claude').length;
  assert.equal(claude(registry.getAll()), claudeIds.length);
  assert.equal(claude(registry.getAvailable()), 0);
});

test('virtual-model-is-refused', async () => {
  const registry = await registryFor('subscription', 'ready', runtime => runtime.registerVirtualModel({
    provider: 'openai', id: 'auto', name: 'Auto', thinkingLevels: ['high'],
    route: () => { throw new Error('offline'); },
  }));
  assert.ok(registry.getAvailable().some(model => key(model) === 'openai/auto'));
  for (const model of ['openai/auto', 'auto']) {
    const { blocked, reason } = await call({ subagent_type: 'build', model }, { registry });
    assert.equal(blocked, true);
    assert.match(reason, /not an available/);
  }
});

test('ambiguous-bare-id-is-refused', async () => {
  const registry = await registryFor('subscription', 'absent', runtime =>
    runtime.registerProvider('claude', stubProvider(['gpt-6.2-sol'])));
  const bare = await call({ subagent_type: 'build', model: 'gpt-6.2-sol' }, { registry });
  assert.equal(bare.blocked, true);
  for (const model of ['openai/gpt-6.2-sol', 'claude/gpt-6.2-sol']) {
    const { blocked, reason, args } = await call({ subagent_type: 'build', model }, { registry });
    assert.equal(blocked, false, reason);
    assert.equal(args.model, model);
  }
});

property('role-default-starts', async tc => {
  const name = tc.draw(role);
  const { blocked, reason, args } = await call({ subagent_type: name }, ready, tc.draw(g.booleans()));
  assert.equal(blocked, false, reason);
  assert.deepEqual({ model: args.model, thinking: args.thinking }, defaults[name]);
});

property('exact-override-starts', async tc => {
  const model = tc.draw(g.sampledFrom(usable(ready)));
  const thinking = tc.draw(g.sampledFrom(getSupportedThinkingLevels(model)));
  const input = { subagent_type: tc.draw(role), model: key(model), thinking };
  const { blocked, reason, args } = await call(input, ready, tc.draw(g.booleans()));
  assert.equal(blocked, false, reason);
  assert.deepEqual({ model: args.model, thinking: args.thinking }, { model: key(model), thinking });
});

property('bare-id-names-one-model', async tc => {
  const model = tc.draw(g.sampledFrom(usable(ready)));
  const thinking = tc.draw(g.sampledFrom(getSupportedThinkingLevels(model)));
  const { blocked, reason, args } = await call(
    { subagent_type: tc.draw(role), model: model.id, thinking }, ready);
  assert.equal(blocked, false, reason);
  assert.equal(args.model, key(model));
});

property('resume-starts', async tc => {
  const input = { subagent_type: tc.draw(role), resume: tc.draw(g.text({ minSize: 1 })) };
  const { blocked, reason, args } = await call(input, tc.draw(g.sampledFrom(states)));
  assert.equal(blocked, false, reason);
  assert.equal(args.resume, input.resume);
});

property('never-prompts', async tc => {
  const input = { subagent_type: tc.draw(role) };
  if (tc.draw(g.booleans())) input.model = tc.draw(modelName);
  if (tc.draw(g.booleans())) input.thinking = tc.draw(g.sampledFrom(levels));
  assert.equal((await call(input, tc.draw(g.sampledFrom(states)))).prompts, 0);
});

property('never-substitutes', async tc => {
  const state = tc.draw(g.sampledFrom(states));
  const name = tc.draw(role);
  const input = { subagent_type: name };
  if (tc.draw(g.booleans())) input.model = tc.draw(modelName);
  if (tc.draw(g.booleans())) input.thinking = tc.draw(g.sampledFrom([...levels, 'ultra', '']));
  const { blocked, args } = await call(input, state);
  if (blocked) return;
  const wanted = input.model ?? defaults[name].model;
  const model = usable(state).find(candidate => key(candidate) === args.model);
  assert.ok(model, `${args.model} is not usable here`);
  assert.ok(wanted === key(model) || wanted === model.id, `${wanted} became ${args.model}`);
  assert.equal(args.thinking, input.thinking ?? defaults[name].thinking);
  assert.ok(getSupportedThinkingLevels(model).includes(args.thinking));
  assert.equal(args.inherit_context, false);
});

property('missing-default-is-refused', async tc => {
  const state = tc.draw(g.sampledFrom(states));
  const name = tc.draw(role);
  tc.assume(!usable(state).some(model => key(model) === defaults[name].model));
  const { blocked, reason } = await call({ subagent_type: name }, state);
  assert.equal(blocked, true);
  assert.match(reason, /No agent started/);
});

property('changed-role-file-is-refused', async tc => {
  const name = tc.draw(role);
  const path = join(agentDir, 'agents', `${name}.md`);
  const original = join(source, 'agents', `${name}.md`);
  writeFileSync(path, tc.draw(g.text()));
  try {
    assert.equal((await call({ subagent_type: name }, ready)).blocked, true);
  } finally {
    cpSync(original, path);
  }
}, 200);

const apiKeyOnly = states.find(state => state.openai === 'apiKey' && state.claude === 'ready');
const ambiguous = { registry: await registryFor('subscription', 'absent', runtime =>
  runtime.registerProvider('claude', stubProvider(['gpt-6.2-sol', 'gpt-6.3-astra']))) };
const refusals = {
  'role file changed': async (tc, name) => {
    const path = join(agentDir, 'agents', `${name}.md`);
    writeFileSync(path, 'changed');
    try {
      return await call({ subagent_type: name, model: tc.draw(modelName) }, ready);
    } finally {
      cpSync(join(source, 'agents', `${name}.md`), path);
    }
  },
  'ambiguous model': (tc, name) => call(
    { subagent_type: name, model: tc.draw(g.sampledFrom(['gpt-6.2-sol', 'gpt-6.3-astra'])) }, ambiguous),
  'model not available': (tc, name) => call(
    { subagent_type: name, model: `${tc.draw(g.sampledFrom(['', 'claude/', 'openai/']))}missing-${tc.draw(g.text())}` }, ready),
  'login required': (tc, name) => call(
    { subagent_type: name, model: key(tc.draw(g.sampledFrom(usable(ready).filter(m => m.provider === 'openai')))) }, apiKeyOnly),
  'effort not supported': (tc, name) => call(
    { subagent_type: name, model: key(tc.draw(g.sampledFrom(usable(ready)))), thinking: `no-${tc.draw(g.text())}` }, ready),
};

property('refusals-group-by-cause', async tc => {
  const cause = tc.draw(g.sampledFrom(Object.keys(refusals)));
  const { blocked, reason } = await refusals[cause](tc, tc.draw(role));
  assert.equal(blocked, true);
  const fixed = `pi-router refused this role: ${cause}. No agent started. Return control to the parent; do not substitute a model.`;
  assert.ok(fixed.length >= 96);
  assert.equal(reason.slice(0, fixed.length), fixed);
});

property('other-calls-are-untouched', async tc => {
  const other = tc.draw(g.booleans());
  const type = other ? tc.draw(role) : tc.draw(g.sampledFrom(['general-purpose', 'Plan', 'comment-sicko', 'builder']));
  const input = { subagent_type: type, model: tc.draw(modelName) };
  const { blocked, args } = await call(input, tc.draw(g.sampledFrom(states)), true, other ? 'bash' : 'subagent');
  assert.equal(blocked, false);
  assert.deepEqual(args, { prompt: 'x', description: 'x', ...input });
});
