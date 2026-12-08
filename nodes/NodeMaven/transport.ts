import type {
	IDataObject,
	IExecuteFunctions,
	IHttpRequestMethods,
	IHttpRequestOptions,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError } from 'n8n-workflow';

export const DASHBOARD_API = 'https://dashboard.nodemaven.com/api/v2/base';
export const LLM_API = 'https://api.nodemaven.com/api/v2/base/llm';
export const BROWSER_API = 'https://api.browser.nodemaven.com/api/v2/browser';

/** Which NodeMaven secret a request authenticates with: the API key or the browser token. */
type Secret = 'key' | 'browser';

/** The API's own short reason, from whichever key it used; never the whole body. */
export function apiReason(body: unknown): string {
	if (!body || typeof body !== 'object') return '';
	const data = body as IDataObject;
	const nested = data.error;
	if (nested && typeof nested === 'object' && typeof (nested as IDataObject).message === 'string') {
		return ((nested as IDataObject).message as string).slice(0, 300);
	}
	for (const key of ['detail', 'error', 'message', 'reason', 'description']) {
		if (typeof data[key] === 'string') return (data[key] as string).slice(0, 300);
	}
	return '';
}

function hint(credential: Secret, status: number, reason: string): string {
	const low = reason.toLowerCase();
	if (credential === 'key' && (low.includes('credit') || low.includes('purchase'))) {
		return 'The LLM API needs credits: buy a credit pack in the NodeMaven dashboard, which also unlocks 2 free credits a month.';
	}
	if (status === 401 || status === 403) {
		return credential === 'key'
			? 'Check the API key: it is the key from the Profile section of the NodeMaven dashboard.'
			: 'The Scraping Browser token has expired or is wrong: copy the current one from the Scraping Browser page of the NodeMaven dashboard.';
	}
	if (status === 404) return 'No such request, session or task run on this account.';
	return '';
}

export async function apiRequest(
	this: IExecuteFunctions,
	credential: Secret,
	method: IHttpRequestMethods,
	url: string,
	body?: IDataObject,
	itemIndex = 0,
): Promise<IDataObject> {
	const options: IHttpRequestOptions = {
		method,
		url,
		json: true,
		headers: { Accept: 'application/json' },
	};
	if (body !== undefined) options.body = body;
	try {
		const data = (await this.helpers.httpRequestWithAuthentication.call(
			this,
			'nodeMavenApi',
			options,
		)) as unknown;
		if (data && typeof data === 'object' && !Array.isArray(data)) return data as IDataObject;
		return {};
	} catch (error) {
		type Failed = {
			httpCode?: string | number;
			response?: { status?: number; body?: unknown; data?: unknown };
			cause?: { response?: { status?: number; body?: unknown; data?: unknown } };
		};
		const failed = error as Failed;
		const response = failed.response ?? failed.cause?.response;
		const status = Number(response?.status ?? failed.httpCode ?? 0) || 0;
		const reason = apiReason(response?.body ?? response?.data);
		// Only the API's short reason is passed on: some NodeMaven responses carry
		// a proxy password, so a whole body must never reach a log or an error.
		throw new NodeApiError(
			this.getNode(),
			{ message: reason || `HTTP ${status || 'error'}` } as JsonObject,
			{
				itemIndex,
				httpCode: status ? String(status) : undefined,
				message: reason || `NodeMaven API error${status ? ` ${status}` : ''}`,
				description: hint(credential, status, reason) || undefined,
			},
		);
	}
}

/** Browser API answers wrap their payload in `data`. */
export function unwrap(data: IDataObject): IDataObject {
	const inner = data.data;
	return inner && typeof inner === 'object' && !Array.isArray(inner)
		? (inner as IDataObject)
		: data;
}
