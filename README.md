# n8n-nodes-nodemaven

An [n8n](https://n8n.io/) community node for [NodeMaven](https://nodemaven.com):

- **LLM API**: ask ChatGPT and Gemini a question as a user in a chosen country (and
  optionally region and city) sees them, and get the answers with their cited sources.
- **Scraping Browser**: open a page in a remote Chrome on NodeMaven's side, routed
  through your NodeMaven proxy, and get its text or HTML; or give NodeMaven's browser
  agent a task in plain English.

The node can also be used as a tool by n8n's AI Agent.

[Installation](#installation) · [Operations](#operations) · [Credentials](#credentials) · [Usage](#usage) · [Compatibility](#compatibility)

## Installation

Follow the [installation guide](https://docs.n8n.io/integrations/community-nodes/installation/)
in the n8n community nodes documentation and install `n8n-nodes-nodemaven`.

## Operations

**LLM API**

| Operation | What it does |
|---|---|
| Ask | Sends a question to ChatGPT, Gemini or both from a country, and waits for the answers (90 seconds by default). Returns one item per answer: platform, status, answer text and sources. An answer not ready in time comes back with status `pending`. |
| Get Results | The answers for an earlier question, by its `request_id`. Spends nothing. |
| Get Balance | Credits left. |

Each question to each platform spends one credit, refunded if that answer fails. The LLM
API works once the account has bought a credit pack; it then also gets 2 free credits a month.

**Scraping Browser**

| Operation | What it does |
|---|---|
| Get Page | Opens a browser session, loads the URL, waits for it to render and returns its visible text (or full HTML), then closes the session. |
| Run Task | Opens a session, optionally loads a start URL, and gives NodeMaven's browser agent a task ("find the price of the first product"). With an output schema (JSON Schema) the result comes back in that shape. The session is closed when the task ends or the wait runs out. |

Both take an optional location (country, region, city) for where the browser exits. Pages
use proxy traffic; agent steps are billed.

## Credentials

Create a **NodeMaven API** credential:

- **API Key**: from the Profile section of the [NodeMaven dashboard](https://dashboard.nodemaven.com).
  The LLM API uses it, and the Scraping Browser operations use it to read your proxy
  password.
- **Scraping Browser Token**: only for the Scraping Browser operations, from the Scraping
  Browser page of the dashboard. It is valid for 30 days; paste the current one when the
  node reports it expired.

No account yet? [Sign up](https://dashboard.nodemaven.com/accounts/signup/?utm_source=github&utm_medium=readme&utm_campaign=n8n_nodes_nodemaven)
and use the code **GITHUB** for 2 GB of free traffic, once per account.

The node never returns your proxy password or the API's full responses: errors carry
only the API's short reason.

## Usage

- **Brand visibility in AI answers**: a Schedule Trigger, then **Ask** with the same
  question from several countries, then a Google Sheets node to log which sources each
  answer cites.
- **Page monitoring**: **Get Page** on a product page every hour, compare the text with
  the previous run.
- **AI Agent tool**: add the node as a tool so an agent can read pages that need a real
  browser.

## Compatibility

Built with `@n8n/node-cli` against `n8n-workflow` 2.x. No runtime dependencies.

## Development

```bash
npm install
npm run lint
npm test
```

`npm test` builds the node and runs offline tests against a fake n8n context; nothing is
sent to NodeMaven.

## License

[MIT](LICENSE)
