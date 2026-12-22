# Contributing to Gravel

Thanks for helping! Bug reports, docs fixes, new stage roles and workflow
templates, and UI polish are all welcome.

## Where to start

- Look for issues labelled
  [`good first issue`](https://github.com/portfolio-ltd/gravel/labels/good%20first%20issue)
  or [`help wanted`](https://github.com/portfolio-ltd/gravel/labels/help%20wanted).
  Comment on an issue before starting so work isn't duplicated.
- Questions and ideas go to
  [Discussions](https://github.com/portfolio-ltd/gravel/discussions); bugs and
  agreed features go to issues.
- For anything larger than a bug fix, open an issue or discussion first so the
  approach can be agreed before you write code.

## Development setup

Prerequisites: Python 3.12 and [uv](https://docs.astral.sh/uv/), Node 22, Rust
(`rustup`), and git.

```bash
make setup      # Python environments and Node packages
make desktop    # build the UI and open the app from source
```

To work on the API or UI with hot reload, run them on their own:

```bash
make api        # http://127.0.0.1:47810, no token, data in ./.gravel-dev
make web        # http://localhost:3000, talking to that API
```

Leave the engine on "API key" with no key saved to get sample output from
every stage without calling a model.

## Checks (run before opening a PR)

```bash
make lint
make test       # API, runner, web and desktop shell
```

CI runs the same checks plus a production web build.

## Conventions

- **Commits**: [Conventional Commits](https://www.conventionalcommits.org/)
  (`feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `chore:`).
- **Schema changes** need an Alembic migration in `apps/api/alembic/versions/`
  that upgrades and downgrades cleanly.
- **Tests**: new behaviour comes with tests; bug fixes come with a regression
  test where practical.
- **UI**: use the theme tokens (`bg-card`, `text-muted-foreground`,
  `bg-primary`, `text-success`…) so components work in light and dark mode and
  with every accent color.
- No contributor license agreement or DCO sign-off is required. By submitting a
  contribution you agree it is licensed under the Apache License 2.0.

## Pull requests

- Branch from `main`, keep PRs focused, and fill in the PR template.
- CI must pass, and a maintainer review is required before merge.
- PRs are squash-merged; the PR title becomes the commit message, so write it
  as a Conventional Commit.
- Label the PR (`enhancement`, `bug`, `documentation`, `breaking`) — labels
  decide where it appears in the release notes.

## Releases

Gravel follows [Semantic Versioning](https://semver.org/); before 1.0, minor
versions may contain breaking changes. To cut a release, a maintainer moves the
`[Unreleased]` entries in [CHANGELOG.md](CHANGELOG.md) under the new version,
bumps the version in `apps/desktop/src-tauri/tauri.conf.json`,
`apps/desktop/src-tauri/Cargo.toml`, `apps/desktop/package.json`,
`apps/web/package.json`, `apps/api/version.py` and `apps/runtime/pyproject.toml`,
merges that change and tags it `vX.Y.Z`. Installers are built with `make dist`
on each platform and attached to the GitHub release. The release's description
is what the app shows as release notes when it offers the update, so write it
for the people who use Gravel, and keep each installer's file name as the build
names it (the app finds the file for a platform by how its name ends).

## Proposing a stage role or workflow template

Roles and templates live in `apps/api/services/sdlc.py`. Open an issue first
describing:

1. the problem the stage solves and when a team would use it;
2. its default instructions, written as concrete guidance for an engineer;
3. which documents it produces and how its result is interpreted (verdicts,
   gates, rework);
4. a test in `apps/api/tests/test_sdlc_flow.py` exercising it end to end.

## Reporting security issues

Please don't open public issues for vulnerabilities — see [SECURITY.md](SECURITY.md).
