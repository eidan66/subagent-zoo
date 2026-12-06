# Subagent Zoo

See what your Claude Code subagents are doing, live. Each agent is an animal.

![The 20 Subagent Zoo animals](docs/zoo.svg)

## Install

In a terminal session of Claude Code:

```
/plugin install subagent-zoo --marketplace eidan66/subagent-zoo
```

Answer `y` to add the marketplace, then press Enter for the scope.

From a shell:

```bash
claude plugin install subagent-zoo --marketplace eidan66/subagent-zoo
```

In the desktop app: click **+** next to the prompt box, then **Plugins**, **Add marketplace** with `eidan66/subagent-zoo`, then **Add plugin**.

## Use

1. Ask Claude for work that starts subagents.
2. The Subagent Zoo pane opens beside the chat.
3. Click an agent to read what it is doing.

Open it any time with `/subagents`.

![Simple view: one animal per agent](docs/simple-view.png)

## What you see

- **Simple view** (default): one animal per agent and one line on what it is doing.
- **Full view**: tokens, cost, steps, changed files, a timeline and alerts. Turn Simple view off in **Settings**.
- **Needs you**: an agent waiting on a permission or a question moves to the top.
- **Stuck or looping**: marked, so you can step in.

![Full view: every agent with its steps and cost](docs/full-view.png)

## Safe by design

- **Watch only.** It never stops, changes or slows an agent.
- **No extra tokens.** It adds nothing to what the model reads.
- **Nothing leaves your computer.** No network, no files, no processes.
- **Secrets hidden.** API keys, tokens and passwords show as `•••`.
- **Fast with many agents.** A tool call costs the same at 10 or 400 agents.

## Security checks

Last run: 6 Dec 2026, on version 0.1.0.

| Check | Result |
|---|---|
| [Snyk Code](https://snyk.io/product/snyk-code/) (static code analysis) | ✅ 0 issues |
| Snyk Open Source (third-party packages) | ✅ None to check: the mod uses no npm packages |
| Secret scan (keys and tokens in the files) | ✅ None found |
| Attack tests: escape codes, hidden text-direction marks, secrets on screen, code in agent names | ✅ 4 tests pass |
| Slow-pattern test (text built to freeze the secret filter) | ✅ Every pattern under 2 ms |
| Token check (same prompt with and without the mod) | ✅ Same context sent |
| Plugin tests | ✅ 51 of 51 pass |

Run the code scan yourself:

```bash
npx snyk@latest code test
```

## Commands

| Command | Does |
|---|---|
| `/subagents` | Open the pane |
| `/subagents simple on\|off` | Simple view (default on) |
| `/subagents look icons\|faces\|animals` | How agents look |
| `/subagents notify on\|off` | Desktop alerts (default off) |
| `/subagents auto on\|off` | Open by itself (default on) |
| `/subagents budget agent <usd>` | Alert when one agent costs more (default 1) |
| `/subagents budget run <usd>` | Alert when a run costs more (default 5) |

## License

Copyright (c) 2026 DevSpirit. All rights reserved. See [LICENSE](LICENSE).

Animals and faces: [Microsoft Fluent Emoji](https://github.com/microsoft/fluentui-emoji), MIT. Notice in [licenses/fluent-emoji-LICENSE.txt](licenses/fluent-emoji-LICENSE.txt).
