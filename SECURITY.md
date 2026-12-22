# Security Policy

## Reporting a vulnerability

Please report vulnerabilities **privately** through GitHub's
[security advisories](https://github.com/portfolio-ltd/gravel/security/advisories/new)
("Report a vulnerability"). Do not open a public issue.

Include the affected version or commit, steps to reproduce, and the impact you
expect. We aim to acknowledge reports within 3 business days and to agree on a
disclosure timeline with you.

## Supported versions

Gravel is pre-1.0. Security fixes land on the default branch and in the latest
release only.

## How Gravel is exposed

- Gravel is a single-person desktop app. Its local service listens on
  `127.0.0.1` only and requires a token that the app generates at each launch
  and gives only to its own window and runner. The token is also written to
  `connection.json` in the data folder (owner-readable) for the `gravel` CLI.
- The runner removes Gravel's settings and tokens from the environment before
  it starts an AI CLI. That stops accidental use, not a determined agent: it
  runs as your user and can read files you can read, `connection.json`
  included. Gravel does not sandbox agents.
- The window loads only Gravel's own pages; every other link opens in your
  browser.
- **Agents run code on your machine.** The built-in runner executes AI-written
  changes in task checkouts under the data folder, with your user's
  permissions and your git credentials. Approval gates, the plan-checked review
  and least-privilege git tokens are the mitigations; treat a repository you do
  not trust the same way you would before running its code yourself.
- Saved provider keys and git tokens are encrypted with a key kept in
  `secret.key` in the data folder. Anyone who can read that folder can read
  them.
- Prompt injection through task descriptions, issues or repository content is
  an inherent risk of AI agents. Reports of ways to bypass gates, reach the
  local service without its token, or escape the task checkout are in scope.
