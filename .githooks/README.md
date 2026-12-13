# Git hooks

`bun install` points `core.hooksPath` here for this clone, never in user-global git config.

| Hook            | Trigger                                                     | Runs                                                                                                                                            |
| --------------- | ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `pre-commit`    | every commit                                                | `bun run check:staged`: scaffolding's `check-staged` (betterleaks, coupling, confidential, prettier, eslint, ShellCheck, markdownlint; `admin-check` when an item is staged) |
| `commit-msg`    | every commit                                                | `check-confidential` on the message                                                                                                             |
| `pre-push`      | every push                                                  | `check-confidential prepush`: refuses commits a `.confidential-purged.json` lists (none here), then `bun run check --changed` per pushed branch |
| `post-merge`    | a merge that changed `bun.lock` or `package.json`           | `install`; a skip or failure is named on stderr                                                                                                 |
| `post-checkout` | a branch checkout that changed `bun.lock` or `package.json` | `install`, never failing the checkout                                                                                                           |

`install` runs `bun install --frozen-lockfile` under `check-lock` without waiting, silent when it
installs. `session-start`, the SessionStart hook in `.claude/settings.json`, fetches `origin main`
within 20 s, says how far it is ahead, and runs `install`; the chrome-devtools server in `.mcp.json`
runs `install` before it starts.

`pre-push` runs `bun run check --changed` over each pushed branch range. Scaffolding selects fast
checks by changed path and runs every fast check when it cannot classify the change. The catalog
build and the steps listed in `scaffolding.fullOnly` run in `bun run check`. Deleted branches and
tag-only pushes run no gate.

A missing `bun`, `betterleaks`, `prettier` or `eslint` fails the commit closed: `brew install betterleaks`, `bun install`.
