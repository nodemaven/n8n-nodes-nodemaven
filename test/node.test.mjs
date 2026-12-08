// Offline tests of the built node: a fake n8n context answers each API call from a
// table, so nothing leaves the machine. Run `npm run build` first.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const { NodeMaven } = require('../dist/nodes/NodeMaven/NodeMaven.node.js');
const { NodeMavenApi } = require('../dist/credentials/NodeMavenApi.credentials.js');

const PASSWORD = 'proxy-pass-value';
const LLM = 'https://api.nodemaven.com/api/v2/base/llm';
const BROWSER = 'https://api.browser.nodemaven.com/api/v2/browser';
const ME = 'https://dashboard.nodemaven.com/api/v2/base/users/me';

function httpError(status, body) {
	const error = new Error(`Request failed with status code ${status}`);
	error.response = { status, data: body };
	return error;
}

/** A fake IExecuteFunctions: `routes` maps "METHOD url" to a value or a function of the body. */
function context(params, routes, { items = 1, browserToken = 'tok', continueOnFail = false } = {}) {
	const calls = [];
	const node = { name: 'NodeMaven', type: 'n8n-nodes-nodemaven.nodeMaven', typeVersion: 1 };
	return {
		calls,
		getInputData: () => Array.from({ length: items }, () => ({ json: {} })),
		getNodeParameter: (name, i, fallback) => {
			const value = typeof params === 'function' ? params(i)[name] : params[name];
			return value === undefined ? fallback : value;
		},
		getNode: () => node,
		getCredentials: async () => ({ apiKey: 'key', browserToken }),
		continueOnFail: () => continueOnFail,
		helpers: {
			httpRequestWithAuthentication: async (credential, options) => {
				assert.equal(credential, 'nodeMavenApi');
				const key = `${options.method} ${options.url}`;
				calls.push({ key, body: options.body });
				if (!(key in routes)) throw httpError(404, { detail: 'Not found' });
				const answer = routes[key];
				const value = typeof answer === 'function' ? answer(options.body, calls) : answer;
				if (value instanceof Error) throw value;
				return value;
			},
		},
	};
}

const run = (ctx) => new NodeMaven().execute.call(ctx);

test('ask submits one question and returns one item per answer', async () => {
	const ctx = context(
		{ resource: 'llm', operation: 'ask', question: ' What is a proxy? ', platforms: ['chatgpt', 'gemini'], country: 'DE', llmLocation: { city: 'Berlin' }, waitSeconds: 0 },
		{
			[`POST ${LLM}/submit/`]: { request_id: 'r1' },
			[`GET ${LLM}/results/r1/`]: {
				results: [
					{ platform: 'chatgpt', status: 'done', country: 'de', raw_response: { text: 'A proxy is...', sources: [{ title: 'S', url: 'https://s.example', extra: 1 }] } },
					{ platform: 'gemini', status: 'pending', country: 'de', region: '' },
				],
			},
		},
	);
	const [out] = await run(ctx);
	assert.deepEqual(ctx.calls[0].body, {
		questions: ['What is a proxy?'],
		platforms: ['chatgpt', 'gemini'],
		locations: [{ country: 'de', city: 'Berlin' }],
	});
	assert.deepEqual(out.map((o) => o.json), [
		{ request_id: 'r1', platform: 'chatgpt', status: 'done', country: 'de', answer: 'A proxy is...', sources: [{ title: 'S', url: 'https://s.example' }] },
		{ request_id: 'r1', platform: 'gemini', status: 'pending', country: 'de' },
	]);
	assert.deepEqual(out.map((o) => o.pairedItem), [{ item: 0 }, { item: 0 }]);
});

test('ask polls until no answer is pending', async () => {
	let polls = 0;
	const ctx = context(
		{ resource: 'llm', operation: 'ask', question: 'q', platforms: ['chatgpt'], country: 'us', waitSeconds: 30 },
		{
			[`POST ${LLM}/submit/`]: { request_id: 'r2' },
			[`GET ${LLM}/results/r2/`]: () => {
				polls += 1;
				return { results: [{ platform: 'chatgpt', status: polls < 2 ? 'pending' : 'done', raw_response: { text: 'ok' } }] };
			},
		},
	);
	const [out] = await run(ctx);
	assert.equal(polls, 2);
	assert.equal(out[0].json.status, 'done');
});

test('balance and results', async () => {
	let ctx = context({ resource: 'llm', operation: 'getBalance' }, { [`GET ${LLM}/balance/`]: { balance: 7 } });
	assert.deepEqual((await run(ctx))[0][0].json, { balance: 7 });
	ctx = context({ resource: 'llm', operation: 'getResults', requestId: 'a/b' }, { [`GET ${LLM}/results/a%2Fb/`]: { results: [] } });
	assert.deepEqual(await run(ctx), [[]]);
});

test('an API refusal carries the short reason and a hint, never the body', async () => {
	const ctx = context(
		{ resource: 'llm', operation: 'getBalance' },
		{ [`GET ${LLM}/balance/`]: httpError(402, { error: { code: 'x', message: 'Not enough credits' }, proxy_password: PASSWORD }) },
	);
	await assert.rejects(run(ctx), (error) => {
		assert.match(error.message, /Not enough credits/);
		assert.match(error.description, /credit pack/);
		assert.ok(!JSON.stringify(error).includes(PASSWORD));
		return true;
	});
});

const pageRoutes = (read) => ({
	[`GET ${ME}`]: { proxy_username: 'u', proxy_password: PASSWORD },
	[`POST ${BROWSER}/sessions`]: { data: { id: 's1', status: 'running' } },
	[`POST ${BROWSER}/tools/navigate`]: { data: {} },
	[`POST ${BROWSER}/tools/execute-code`]: { data: { result: read } },
	[`POST ${BROWSER}/tools/content`]: { data: { content: '<html>raw</html>' } },
	[`DELETE ${BROWSER}/sessions/s1`]: { data: {} },
});

test('get page opens a session with the location, reads text and closes it', async () => {
	const read = { value: JSON.stringify({ url: 'https://e.example/', title: 'E', text: 'Hello' }) };
	const ctx = context(
		{ resource: 'scrapingBrowser', operation: 'getPage', url: 'https://e.example', format: 'text', waitAfterLoad: 0, location: { country: 'us', city: '' } },
		pageRoutes(read),
	);
	const [out] = await run(ctx);
	assert.deepEqual(out[0].json, { url: 'https://e.example/', title: 'E', format: 'text', content: 'Hello' });
	assert.deepEqual(ctx.calls.find((c) => c.key === `POST ${BROWSER}/sessions`).body, {
		proxy_password: PASSWORD,
		extra_stealth: true,
		country: 'us',
	});
	assert.equal(ctx.calls.at(-1).key, `DELETE ${BROWSER}/sessions/s1`);
	assert.ok(!JSON.stringify(out).includes(PASSWORD));
});

test('get page falls back to HTML and closes the session when reading fails', async () => {
	let ctx = context(
		{ resource: 'scrapingBrowser', operation: 'getPage', url: 'https://e.example', format: 'text', waitAfterLoad: 0 },
		pageRoutes(null),
	);
	assert.deepEqual((await run(ctx))[0][0].json, { url: 'https://e.example', format: 'html', content: '<html>raw</html>' });

	const routes = pageRoutes(null);
	routes[`POST ${BROWSER}/tools/navigate`] = httpError(500, { detail: 'boom' });
	ctx = context({ resource: 'scrapingBrowser', operation: 'getPage', url: 'https://e.example', format: 'html', waitAfterLoad: 0 }, routes);
	await assert.rejects(run(ctx), /boom/);
	assert.equal(ctx.calls.at(-1).key, `DELETE ${BROWSER}/sessions/s1`);
});

test('browser operations without a token stop before any session is opened', async () => {
	const ctx = context(
		{ resource: 'scrapingBrowser', operation: 'getPage', url: 'https://e.example', format: 'text', waitAfterLoad: 0 },
		pageRoutes(null),
		{ browserToken: '' },
	);
	await assert.rejects(run(ctx), /needs its token/);
	assert.ok(!ctx.calls.some((c) => c.key.includes('/sessions')));
});

test('run task sends the schema, polls the run and closes the session', async () => {
	let polls = 0;
	const routes = {
		...pageRoutes(null),
		[`POST ${BROWSER}/tools/perform-web-task`]: { data: { id: 'run1' } },
		[`GET ${BROWSER}/tools/perform-web-task/run1`]: () => {
			polls += 1;
			return { data: polls < 2 ? { status: 'running' } : { status: 'done', result: { price: 5 } } };
		},
	};
	const ctx = context(
		{ resource: 'scrapingBrowser', operation: 'runTask', prompt: 'Find the price', startUrl: 'https://shop.example', outputSchema: '{"type":"object"}', waitSeconds: 30 },
		routes,
	);
	const [out] = await run(ctx);
	assert.deepEqual(out[0].json, { run_id: 'run1', status: 'done', result: { price: 5 } });
	assert.deepEqual(ctx.calls.find((c) => c.key === `POST ${BROWSER}/tools/perform-web-task`).body, {
		prompt: 'Find the price',
		output_schema: { type: 'object' },
		session_id: 's1',
	});
	assert.equal(ctx.calls.at(-1).key, `DELETE ${BROWSER}/sessions/s1`);
});

test('continue on fail turns an error into an item and goes on', async () => {
	const ctx = context(
		(i) => ({ resource: 'llm', operation: i === 0 ? 'getResults' : 'getBalance', requestId: 'missing' }),
		{ [`GET ${LLM}/balance/`]: { balance: 1 } },
		{ items: 2, continueOnFail: true },
	);
	const [out] = await run(ctx);
	assert.match(out[0].json.error, /Not found/);
	assert.deepEqual(out[1].json, { balance: 1 });
});

test('the credential sends the token to the browser API and the key everywhere else', async () => {
	const credential = new NodeMavenApi();
	const secrets = { apiKey: 'K', browserToken: 'T' };
	const browser = await credential.authenticate(secrets, { url: `${BROWSER}/sessions`, headers: { A: '1' } });
	assert.deepEqual(browser.headers, { A: '1', Authorization: 'Bearer T' });
	const llm = await credential.authenticate(secrets, { url: `${LLM}/balance/` });
	assert.equal(llm.headers.Authorization, 'x-api-key K');
	const test_ = await credential.authenticate(secrets, { baseURL: 'https://dashboard.nodemaven.com/api/v2/base', url: '/users/me' });
	assert.equal(test_.headers.Authorization, 'x-api-key K');
});
