import type {
	IDataObject,
	JsonObject,
	IExecuteFunctions,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
} from 'n8n-workflow';
import {
	jsonParse,
	NodeApiError,
	NodeConnectionTypes,
	NodeOperationError,
	sleep,
} from 'n8n-workflow';

import { properties } from './descriptions';
import { apiRequest, BROWSER_API, DASHBOARD_API, LLM_API, unwrap } from './transport';

const POLL_MS = 5000;
const MAX_WAIT_S = 600;

/** The script that reads a page's URL, title and visible text in the remote browser. */
const READ_TEXT =
	"JSON.stringify({url: location.href, title: document.title, text: document.body ? document.body.innerText : ''})";

function seconds(value: number): number {
	return Math.max(0, Math.min(Math.floor(value), MAX_WAIT_S)) * 1000;
}

function answers(requestId: string, data: IDataObject): IDataObject[] {
	const rows = Array.isArray(data.results) ? (data.results as IDataObject[]) : [];
	return rows.map((row) => {
		const out: IDataObject = { request_id: requestId };
		for (const key of ['platform', 'status', 'question', 'country', 'region', 'city']) {
			if (row[key] !== undefined && row[key] !== null && row[key] !== '') out[key] = row[key];
		}
		const raw = (row.raw_response ?? {}) as IDataObject;
		if (typeof raw.text === 'string') {
			out.answer = raw.text;
			const sources = Array.isArray(raw.sources) ? (raw.sources as IDataObject[]) : [];
			out.sources = sources
				.filter((s) => s && typeof s === 'object' && (s.url || s.title))
				.map((s) => ({ title: s.title, url: s.url }));
		}
		return out;
	});
}

/** What execute-code returned: `result`, a JSON string of it, or a `{value}` wrapper. */
function scriptValue(data: IDataObject): unknown {
	let value: unknown = data.result;
	if (value && typeof value === 'object' && 'value' in (value as IDataObject)) {
		value = (value as IDataObject).value;
	}
	if (typeof value === 'string') {
		try {
			value = JSON.parse(value);
		} catch {
			// a plain string result
		}
	}
	return value;
}

export class NodeMaven implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'NodeMaven',
		name: 'nodeMaven',
		icon: { light: 'file:nodemaven.svg', dark: 'file:nodemaven.dark.svg' },
		group: ['transform'],
		version: [1],
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description:
			'Ask ChatGPT and Gemini from a chosen country and scrape pages in a remote browser with NodeMaven',
		defaults: { name: 'NodeMaven' },
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		usableAsTool: true,
		credentials: [{ name: 'nodeMavenApi', required: true }],
		properties,
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const out: INodeExecutionData[] = [];
		let proxyPassword: string | undefined;

		const readPassword = async (i: number): Promise<string> => {
			if (proxyPassword === undefined) {
				const me = await apiRequest.call(
					this,
					'key',
					'GET',
					`${DASHBOARD_API}/users/me`,
					undefined,
					i,
				);
				if (typeof me.proxy_password !== 'string' || !me.proxy_password) {
					throw new NodeOperationError(this.getNode(), 'The account returned no proxy password', {
						itemIndex: i,
					});
				}
				proxyPassword = me.proxy_password;
			}
			return proxyPassword;
		};

		const llmResults = async (requestId: string, i: number): Promise<IDataObject[]> => {
			const data = await apiRequest.call(
				this,
				'key',
				'GET',
				`${LLM_API}/results/${encodeURIComponent(requestId)}/`,
				undefined,
				i,
			);
			return answers(requestId, data);
		};

		let hasToken: boolean | undefined;
		const browser = async (
			method: 'GET' | 'POST' | 'DELETE',
			path: string,
			body: IDataObject | undefined,
			i: number,
		): Promise<IDataObject> => {
			if (hasToken === undefined) {
				const credentials = await this.getCredentials('nodeMavenApi', i);
				hasToken = typeof credentials.browserToken === 'string' && credentials.browserToken !== '';
			}
			if (!hasToken) {
				throw new NodeOperationError(
					this.getNode(),
					'The Scraping Browser needs its token: add it to the NodeMaven credential',
					{
						itemIndex: i,
						description:
							'Copy the API token from the Scraping Browser page of the NodeMaven dashboard into the Scraping Browser Token field.',
					},
				);
			}
			return unwrap(
				await apiRequest.call(this, 'browser', method, `${BROWSER_API}/${path}`, body, i),
			);
		};

		const openSession = async (i: number): Promise<string> => {
			const body: IDataObject = { proxy_password: await readPassword(i), extra_stealth: true };
			const location = this.getNodeParameter('location', i, {}) as IDataObject;
			for (const key of ['country', 'region', 'city']) {
				if (typeof location[key] === 'string' && location[key]) body[key] = location[key];
			}
			const created = await browser('POST', 'sessions', body, i);
			if (typeof created.id !== 'string' || !created.id) {
				throw new NodeOperationError(this.getNode(), 'The Scraping Browser created no session', {
					itemIndex: i,
				});
			}
			return created.id;
		};

		const closeSession = async (id: string, i: number): Promise<void> => {
			try {
				await browser('DELETE', `sessions/${encodeURIComponent(id)}`, undefined, i);
			} catch {
				// The session ends at its idle timeout anyway; the item's own result matters more.
			}
		};

		for (let i = 0; i < items.length; i++) {
			try {
				const resource = this.getNodeParameter('resource', i) as string;
				const operation = this.getNodeParameter('operation', i) as string;
				let results: IDataObject[];

				if (resource === 'llm' && operation === 'ask') {
					const question = (this.getNodeParameter('question', i) as string).trim();
					const platforms = this.getNodeParameter('platforms', i) as string[];
					if (!question)
						throw new NodeOperationError(this.getNode(), 'Question is empty', { itemIndex: i });
					if (!platforms.length) {
						throw new NodeOperationError(this.getNode(), 'Choose ChatGPT, Gemini or both', {
							itemIndex: i,
						});
					}
					const location: IDataObject = {
						country: (this.getNodeParameter('country', i) as string).trim().toLowerCase(),
					};
					const extra = this.getNodeParameter('llmLocation', i, {}) as IDataObject;
					for (const key of ['region', 'city']) {
						if (typeof extra[key] === 'string' && extra[key]) location[key] = extra[key];
					}
					const submitted = await apiRequest.call(
						this,
						'key',
						'POST',
						`${LLM_API}/submit/`,
						{ questions: [question], platforms, locations: [location] },
						i,
					);
					const requestId = submitted.request_id;
					if (typeof requestId !== 'string' || !requestId) {
						throw new NodeOperationError(this.getNode(), 'The LLM API returned no request ID', {
							itemIndex: i,
						});
					}
					const deadline = Date.now() + seconds(this.getNodeParameter('waitSeconds', i) as number);
					for (;;) {
						results = await llmResults(requestId, i);
						const pending = results.some((r) => r.status === 'pending');
						const left = deadline - Date.now();
						if (!pending || left <= 0) break;
						await sleep(Math.min(POLL_MS, left));
					}
				} else if (resource === 'llm' && operation === 'getResults') {
					results = await llmResults(this.getNodeParameter('requestId', i) as string, i);
				} else if (resource === 'llm' && operation === 'getBalance') {
					const data = await apiRequest.call(
						this,
						'key',
						'GET',
						`${LLM_API}/balance/`,
						undefined,
						i,
					);
					results = [{ balance: data.balance }];
				} else if (resource === 'scrapingBrowser' && operation === 'getPage') {
					const url = this.getNodeParameter('url', i) as string;
					const format = this.getNodeParameter('format', i) as string;
					const waitMs = seconds(this.getNodeParameter('waitAfterLoad', i) as number);
					const id = await openSession(i);
					try {
						await browser('POST', 'tools/navigate', { session_id: id, url }, i);
						if (waitMs) await sleep(waitMs);
						let page: IDataObject | undefined;
						if (format === 'text') {
							const read = scriptValue(
								await browser('POST', 'tools/execute-code', { session_id: id, code: READ_TEXT }, i),
							);
							if (
								read &&
								typeof read === 'object' &&
								typeof (read as IDataObject).text === 'string'
							) {
								const r = read as IDataObject;
								page = { url: r.url, title: r.title, format: 'text', content: r.text };
							}
						}
						if (!page) {
							const data = await browser('POST', 'tools/content', { session_id: id }, i);
							page = {
								url,
								format: 'html',
								content: typeof data.content === 'string' ? data.content : '',
							};
						}
						results = [page];
					} finally {
						await closeSession(id, i);
					}
				} else if (resource === 'scrapingBrowser' && operation === 'runTask') {
					const prompt = this.getNodeParameter('prompt', i) as string;
					const startUrl = this.getNodeParameter('startUrl', i, '') as string;
					const schemaText = (this.getNodeParameter('outputSchema', i, '') as string).trim();
					const body: IDataObject = { prompt };
					if (schemaText) {
						body.output_schema = jsonParse<IDataObject>(schemaText, {
							errorMessage: 'Output Schema is not valid JSON',
						});
					}
					const deadline = Date.now() + seconds(this.getNodeParameter('waitSeconds', i) as number);
					const id = await openSession(i);
					try {
						if (startUrl)
							await browser('POST', 'tools/navigate', { session_id: id, url: startUrl }, i);
						const run = await browser(
							'POST',
							'tools/perform-web-task',
							{ ...body, session_id: id },
							i,
						);
						if (typeof run.id !== 'string' || !run.id) {
							throw new NodeOperationError(this.getNode(), 'The Scraping Browser started no task', {
								itemIndex: i,
							});
						}
						let state: IDataObject;
						for (;;) {
							state = await browser(
								'GET',
								`tools/perform-web-task/${encodeURIComponent(run.id)}`,
								undefined,
								i,
							);
							const left = deadline - Date.now();
							if (state.status !== 'running' || left <= 0) break;
							await sleep(Math.min(POLL_MS, left));
						}
						const result: IDataObject = { run_id: run.id, status: state.status };
						if ('result' in state) result.result = state.result;
						if (state.error) result.error = String(state.error).slice(0, 300);
						results = [result];
					} finally {
						// A session left open keeps using proxy traffic until its idle timeout.
						await closeSession(id, i);
					}
				} else {
					throw new NodeOperationError(
						this.getNode(),
						`Unknown operation: ${resource} ${operation}`,
						{
							itemIndex: i,
						},
					);
				}

				for (const json of results) out.push({ json, pairedItem: { item: i } });
			} catch (error) {
				if (this.continueOnFail()) {
					out.push({ json: { error: (error as Error).message }, pairedItem: { item: i } });
					continue;
				}
				if (error instanceof NodeApiError) {
					throw new NodeApiError(this.getNode(), error as unknown as JsonObject, {
						itemIndex: i,
						message: error.message,
						description: error.description ?? undefined,
						httpCode: error.httpCode ?? undefined,
					});
				}
				throw new NodeOperationError(this.getNode(), error as Error, { itemIndex: i });
			}
		}
		return [out];
	}
}
