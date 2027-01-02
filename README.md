# Gravel

**Spec-driven delivery for AI coding agents, on your own computer.**

Gravel is a desktop app that makes AI coding agents work the way a careful
engineer does: understand the request, ask what is unclear, plan, build, review
the result against the plan, and verify it. You approve the steps that matter.

No account, no server, no API key required: it uses the Claude Code or Codex
CLI you are already signed in to. Your tasks, plans and code stay on your
machine, in one data folder.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="site/images/home-dark.png">
  <img alt="Gravel's Home: what is running and what is waiting for you" src="site/images/home-light.png">
</picture>

## What it does

- **Ask for work in a sentence.** Gravel turns it into a task and takes it
  through Analyze → Refine spec → Plan → Build → Review → Verify.
- **Agents decide, and ask only what matters.** An agent writes down what it
  assumed where you approve it, and asks only what only you can know: three
  questions a run at most, never the same one twice. You can switch questions
  off.
- **Code is checked against the plan.** Review compares the change with the
  plan, your recorded decisions and the acceptance criteria. If it falls short,
  the task goes back to Build, up to a limit you set.
- **You hold the gates.** Choose which stages wait for your approval. Everything
  that needs you shows on Home.
- **It starts from your real code.** Point a project at a folder on your
  computer or a GitHub repository and Gravel maps its modules, dependencies,
  stack and test commands first. Every run gets the part of that map its task
  touches.
- **Knowledge that compounds.** Decisions, patterns, glossary terms and runbooks
  are handed to every run; runs propose new entries and you accept them.
- **Workflows you can shape.** Stages, approval gates and bounded work-check-repeat
  loops are editable on a canvas.

## A look around

**A task at its Verify gate.** Six stages, one trip back to Build, the
verification summary and the acceptance criteria, with Approve and Request
changes.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="site/images/task-dark.png">
  <img alt="A task waiting at the Verify gate, with its stages, verification summary and acceptance criteria" src="site/images/task-light.png">
</picture>

**The board.** Lanes follow the project's workflow; a task waiting for you can
be approved from its card.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="site/images/board-dark.png">
  <img alt="The project board with a task awaiting approval in the Verify lane" src="site/images/board-light.png">
</picture>

**The workflow canvas.** Stages, gates and loops.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="site/images/workflow-dark.png">
  <img alt="The workflow canvas: the Review and Verify stages, a gate, and the two loops that send work back to Build" src="site/images/workflow-light.png">
</picture>

## Who does the work

Pick an engine in the first-run box or under Settings → AI engine:

| Engine | What it uses | Needs |
|---|---|---|
| **Claude Code** | The `claude` CLI on your computer, with your own sign-in | Claude Code installed and signed in |
| **Codex** | The `codex` CLI on your computer, with your own sign-in | Codex CLI installed and signed in |
| **API key** | Anthropic, OpenAI or Grok (xAI), called from the app | A key (stored encrypted in the data folder) |

With a CLI engine, Gravel keeps a runner going in the background: it checks out
the repository, runs the agent on one stage at a time with a bundle of the
task, spec, plan, questions and code map, pushes a task branch and opens a pull
request with your own `git` and `gh` credentials. With no engine set up, stages
produce clearly labelled sample output, so you can walk through the whole flow
first.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="site/images/engine-dark.png">
  <img alt="Settings, AI engine: Claude Code selected and ready, with the Questions and Notifications switches below" src="site/images/engine-light.png">
</picture>

Using a Claude or ChatGPT subscription for automated work is subject to that
provider's terms; check them for your plan.

## Install

**macOS (Apple silicon).** Download the `.dmg` from the
[latest release](https://github.com/portfolio-ltd/gravel/releases/latest), open
it and drag Gravel to Applications.

Apple has not notarized the app yet, so macOS stops it the first time you open
it. Open **System Settings → Privacy & Security**, find the message about
Gravel and choose **Open Anyway**. On macOS 14 and earlier you can right-click
the app and choose Open instead. You do this once. If macOS says the app is
damaged, run `xattr -dr com.apple.quarantine /Applications/Gravel.app` and open
it again.

**Windows, Linux and Intel Macs.** There is no prebuilt download yet. Build it
from source:

```bash
git clone https://github.com/portfolio-ltd/gravel
cd gravel
make setup        # Python 3.12 (uv), Node 22 and Rust are required
make desktop      # builds the UI and opens the app
```

`make dist` builds an installer for your platform (a `.dmg` on macOS) with
Python and the UI bundled, under `apps/desktop/src-tauri/target/release/bundle/`.
The macOS build is ad-hoc signed and not notarized; Windows and Linux builds
are not signed.

### Updates

Gravel checks for a newer version when it opens and shows the release notes
when there is one. **Upgrade** downloads the installer into your Downloads
folder, checks it against the SHA-256 GitHub publishes and opens it: quit
Gravel, drag the new one onto Applications, choose Replace and open it again.
Your data is in a separate folder (below) and stays as it is. The check asks
GitHub for Gravel's release list and sends nothing else; turn it off under
**Settings → Your data → Updates**, where **Check now** also lives. Version
0.2.0 has no update check: to move on from it, download the newest `.dmg` by
hand once.

## Your data

Everything lives in one folder: the database (`gravel.db`), uploads, task
checkouts, logs, and the key that encrypts saved API keys.

| Platform | Folder |
|---|---|
| macOS | `~/Library/Application Support/Gravel` |
| Windows | `%APPDATA%\Gravel` |
| Linux | `~/.local/share/gravel` |

Gravel copies its database once a day while it is open and keeps the newest 14
copies. The backup folder is `backups` inside the data folder until you choose
another under **Settings → Your data**; a folder your backup or sync tool
already covers (Documents, iCloud Drive, Dropbox) protects you if the disk
fails. The folder has to be in your home folder or on an external drive. To
restore, quit Gravel, copy a backup into the data folder as
`gravel.db` and open Gravel again. Backups hold the database only.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="site/images/data-dark.png">
  <img alt="Settings, Your data: the data folder, the backup folder and Back up now" src="site/images/data-light.png">
</picture>

## Command line

While the app is open, the `gravel` command talks to it:

```bash
pip install ./apps/runtime
gravel projects
gravel tasks PROJECT_ID
gravel gates                    # what is waiting for you
gravel approve RUN_ID -m "ok"
gravel reject RUN_ID -m "the export must quote commas"
```

## How it is built

```
apps/desktop   Tauri 2 shell (Rust): starts the local service, opens the window
apps/api       FastAPI + SQLite: tasks, workflows, knowledge, the orchestrator; serves the UI
apps/web       Next.js UI, exported as static files
apps/runtime   The runner (poll → check out → run the agent → push → report) and the gravel CLI
site           The landing page (static files)
```

The service listens on `127.0.0.1` only, behind a token generated at each
launch. See [docs/architecture.md](docs/architecture.md) and
[docs/methodology.md](docs/methodology.md).

## Contributing

Bug reports, fixes and ideas are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md).
Coding agents working on this repository should read [AGENTS.md](AGENTS.md).

## License

Apache-2.0. See [LICENSE](LICENSE).
