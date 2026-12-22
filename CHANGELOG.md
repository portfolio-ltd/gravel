# Changelog

All notable changes to Gravel are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/) (pre-1.0: minor versions may break).

## [Unreleased]

### Changed

- The backup folder you choose must be inside your home folder, Gravel's data
  folder, or on an external or network drive. The path is resolved (`~`, `..`
  and links) before it is checked, and a saved folder that is not allowed is
  ignored in favour of the default.
- A repository counts as GitHub only when its host is exactly `github.com`.
  An address that merely contains that text, or a `git@` address on another
  host, is no longer read as a GitHub repository.
- Every uploaded file is written, read and deleted through one check that
  resolves the path and keeps it inside the uploads folder.

## [0.2.0]

Gravel is now a desktop app for one person. There is no account, no server to
run and no sign-in: open the app and your work stays on your computer.

### Added

- Desktop app (Tauri 2) for macOS, with Windows and Linux builds configured.
  The macOS build is ad-hoc signed (not notarized), so a downloaded copy opens
  after one approval under System Settings → Privacy & Security.
  The shell starts a local service on `127.0.0.1` behind a token generated at
  each launch, and only Gravel's own pages load in the window.
- AI engines: Claude Code or Codex through the CLI already signed in on your
  computer (no API key), or an Anthropic, OpenAI or Groq key. The app starts
  and stops its own runner for the engine you pick.
- First run in one box: what to build, an optional GitHub repository, and who
  does the work.
- Your data in one folder, with a daily database backup (the newest 14 kept)
  to a folder you choose under Settings → Your data.
- Spec-driven delivery: Analyze → Refine spec → Plan → Build → Review → Verify,
  with approval gates, open-question gates and a bounded rework loop; editable
  workflows on a canvas, with loops and stop rules.
- Task dependencies, a code graph of an existing repository, project knowledge
  with wikilinks and a map, agent harnesses (subagents, test gate, limits),
  GitHub Issues import, PRDs with AI chat and task splitting, a usage ledger.
- Nothing is lost when the app quits during a run: the run goes back to the
  queue and starts again at the next launch, and a runner that stops
  responding is replaced.
- `gravel` command line that talks to the running app: `projects`, `tasks`,
  `gates`, `approve`, `reject`, `work`.
