import type {
	IAuthenticate,
	Icon,
	ICredentialDataDecryptedObject,
	ICredentialTestRequest,
	ICredentialType,
	IHttpRequestOptions,
	INodeProperties,
} from 'n8n-workflow';

/** The Scraping Browser API takes its own token; every other NodeMaven API takes the key. */
const BROWSER_HOST = 'https://api.browser.nodemaven.com/';

export class NodeMavenApi implements ICredentialType {
	name = 'nodeMavenApi';

	displayName = 'NodeMaven API';

	icon: Icon = { light: 'file:nodemaven.svg', dark: 'file:nodemaven.dark.svg' };

	documentationUrl = 'https://github.com/nodemaven/n8n-nodes-nodemaven#credentials';

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			required: true,
			description: 'The API key from the Profile section of the NodeMaven dashboard',
		},
		{
			displayName: 'Scraping Browser Token',
			name: 'browserToken',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			description:
				'Only for the Scraping Browser operations: the API token from the Scraping Browser page of the dashboard. It is valid for 30 days.',
		},
	];

	authenticate: IAuthenticate = async (
		credentials: ICredentialDataDecryptedObject,
		requestOptions: IHttpRequestOptions,
	): Promise<IHttpRequestOptions> => {
		const url = `${requestOptions.baseURL ?? ''}${requestOptions.url ?? ''}`;
		const authorization = url.startsWith(BROWSER_HOST)
			? `Bearer ${credentials.browserToken as string}`
			: `x-api-key ${credentials.apiKey as string}`;
		return {
			...requestOptions,
			headers: { ...requestOptions.headers, Authorization: authorization },
		};
	};

	test: ICredentialTestRequest = {
		request: {
			baseURL: 'https://dashboard.nodemaven.com/api/v2/base',
			url: '/users/me',
			method: 'GET',
		},
	};
}
