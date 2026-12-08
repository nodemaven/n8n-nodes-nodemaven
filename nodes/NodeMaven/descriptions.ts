import type { INodeProperties } from 'n8n-workflow';

const llm = { show: { resource: ['llm'] } };
const browser = { show: { resource: ['scrapingBrowser'] } };

export const properties: INodeProperties[] = [
	{
		displayName: 'Resource',
		name: 'resource',
		type: 'options',
		noDataExpression: true,
		options: [
			{
				name: 'LLM API',
				value: 'llm',
				description: 'Ask ChatGPT and Gemini as a user in a chosen country sees them',
			},
			{
				name: 'Scraping Browser',
				value: 'scrapingBrowser',
				description: 'A remote Chrome on NodeMaven, routed through your proxy',
			},
		],
		default: 'llm',
	},
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: llm,
		options: [
			{
				name: 'Ask',
				value: 'ask',
				description: 'Ask a question and wait for the answers with their sources',
				action: 'Ask chat gpt or gemini',
			},
			{
				name: 'Get Balance',
				value: 'getBalance',
				description: 'Get the credits left',
				action: 'Get the LLM credit balance',
			},
			{
				name: 'Get Results',
				value: 'getResults',
				description: 'Get the answers for an earlier question by its request ID',
				action: 'Get the answers for a request',
			},
		],
		default: 'ask',
	},
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: browser,
		options: [
			{
				name: 'Get Page',
				value: 'getPage',
				description: 'Open a URL in a fresh browser and return its text or HTML',
				action: 'Get a page',
			},
			{
				name: 'Run Task',
				value: 'runTask',
				description: "Give NodeMaven's browser agent a task in plain English",
				action: 'Run a browser task',
			},
		],
		default: 'getPage',
	},

	// LLM API: Ask
	{
		displayName: 'Question',
		name: 'question',
		type: 'string',
		typeOptions: { rows: 3 },
		required: true,
		default: '',
		displayOptions: { show: { resource: ['llm'], operation: ['ask'] } },
		description: 'Each question to each platform spends one credit, refunded if that answer fails',
	},
	{
		displayName: 'Platforms',
		name: 'platforms',
		type: 'multiOptions',
		options: [
			{ name: 'ChatGPT', value: 'chatgpt' },
			{ name: 'Gemini', value: 'gemini' },
		],
		default: ['chatgpt'],
		displayOptions: { show: { resource: ['llm'], operation: ['ask'] } },
	},
	{
		displayName: 'Country',
		name: 'country',
		type: 'string',
		default: 'us',
		displayOptions: { show: { resource: ['llm'], operation: ['ask'] } },
		description: 'Two-letter country code to ask from',
	},
	{
		displayName: 'Location',
		name: 'llmLocation',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: { show: { resource: ['llm'], operation: ['ask'] } },
		options: [
			{ displayName: 'City', name: 'city', type: 'string', default: '' },
			{ displayName: 'Region', name: 'region', type: 'string', default: '' },
		],
	},
	{
		displayName: 'Wait (Seconds)',
		name: 'waitSeconds',
		type: 'number',
		typeOptions: { minValue: 0, maxValue: 600 },
		default: 90,
		displayOptions: { show: { resource: ['llm'], operation: ['ask'] } },
		description:
			'How long to wait for the answers. Most take 20-90 seconds; answers not ready by then come back with status pending, to fetch later with Get Results.',
	},

	// LLM API: Get Results
	{
		displayName: 'Request ID',
		name: 'requestId',
		type: 'string',
		required: true,
		default: '',
		displayOptions: { show: { resource: ['llm'], operation: ['getResults'] } },
	},

	// Scraping Browser
	{
		displayName: 'URL',
		name: 'url',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'https://example.com',
		displayOptions: { show: { resource: ['scrapingBrowser'], operation: ['getPage'] } },
	},
	{
		displayName: 'Format',
		name: 'format',
		type: 'options',
		options: [
			{ name: 'Text', value: 'text', description: 'The visible text of the page' },
			{ name: 'HTML', value: 'html', description: 'The full rendered HTML' },
		],
		default: 'text',
		displayOptions: { show: { resource: ['scrapingBrowser'], operation: ['getPage'] } },
	},
	{
		displayName: 'Wait After Load (Seconds)',
		name: 'waitAfterLoad',
		type: 'number',
		typeOptions: { minValue: 0, maxValue: 60 },
		default: 3,
		displayOptions: { show: { resource: ['scrapingBrowser'], operation: ['getPage'] } },
		description: 'Time for the page to render before it is read',
	},
	{
		displayName: 'Task',
		name: 'prompt',
		type: 'string',
		typeOptions: { rows: 3 },
		required: true,
		default: '',
		placeholder: 'Find the price of the first product',
		displayOptions: { show: { resource: ['scrapingBrowser'], operation: ['runTask'] } },
		description: 'What the browser agent should do. Agent steps are billed.',
	},
	{
		displayName: 'Start URL',
		name: 'startUrl',
		type: 'string',
		default: '',
		placeholder: 'https://example.com',
		displayOptions: { show: { resource: ['scrapingBrowser'], operation: ['runTask'] } },
		description: 'Page to open before the task starts',
	},
	{
		displayName: 'Output Schema',
		name: 'outputSchema',
		type: 'string',
		typeOptions: { rows: 4 },
		default: '',
		displayOptions: { show: { resource: ['scrapingBrowser'], operation: ['runTask'] } },
		description: 'Optional JSON Schema; the result comes back in that shape',
	},
	{
		displayName: 'Wait (Seconds)',
		name: 'waitSeconds',
		type: 'number',
		typeOptions: { minValue: 0, maxValue: 600 },
		default: 180,
		displayOptions: { show: { resource: ['scrapingBrowser'], operation: ['runTask'] } },
		description:
			'How long to wait for the task. The browser is closed after it, so a task still running then is reported with status running.',
	},
	{
		displayName: 'Location',
		name: 'location',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: browser,
		description: 'Where the browser exits, through your NodeMaven proxy',
		options: [
			{ displayName: 'City', name: 'city', type: 'string', default: '' },
			{
				displayName: 'Country',
				name: 'country',
				type: 'string',
				default: '',
				description: 'Two-letter country code',
			},
			{ displayName: 'Region', name: 'region', type: 'string', default: '' },
		],
	},
];
