<div align="center">

# berry-agent

**The unattended, self-evolving personal agent for the AGI era — it stands watch, runs long, and knows you better with every session.**

Chat and coding are the core. Every capability — shell, skills, browser, scheduler,
memory, web UI — loads as a **plugin**. Official and community plugins mount through
the same mechanism; there is no first-class private lane.

<p>
  <a href="https://www.npmjs.com/package/berry-agent"><img alt="npm version" src="https://img.shields.io/npm/v/berry-agent?style=flat-square&color=cb3837"></a>
  <a href="https://github.com/miuiadmin/berry-agent/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/miuiadmin/berry-agent/ci.yml?branch=dev&style=flat-square"></a>
  <a href="./LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-brightgreen?style=flat-square"></a>
  <a href="https://www.npmjs.com/package/berry-agent"><img alt="npm downloads" src="https://img.shields.io/npm/dm/berry-agent?style=flat-square&color=555555"></a>
  <a href="https://nodejs.org"><img alt="Node.js ≥ 24" src="https://img.shields.io/badge/node-%E2%89%A5%2024-339933?style=flat-square&logo=nodedotjs&logoColor=white"></a>
  <a href="https://www.typescriptlang.org"><img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white"></a>
</p>

<p>
  <strong>English</strong> |
  <a href="README.zh.md">简体中文</a> |
  <a href="README.ko.md">한국어</a> |
  <a href="README.fr.md">Français</a> |
  <a href="README.es.md">Español</a> |
  <a href="README.ru.md">Русский</a>
</p>

**17** built-in capabilities ship with the package · **0** telemetry — no usage
stats, no crash reports

> Status: `0.1.1-alpha.24` — early alpha, moving fast; the plugin API may
> still shift before 1.0.

</div>

---

## Where we stand

AGI — artificial general intelligence — is getting closer. Waiting behind it is RSI,
recursive self-improvement: the feedback loop where a system's improvements make it
better at improving still. berry-agent is neither of these things, and does not
pretend to be. It is an engineering answer to the question this era actually asks:

**When intelligence becomes cheap and general, who stands watch for you?**

A frontier model belongs to everyone at once, so it answers to no one — asking never
changes its weights. An agent's value runs the other way: raw intelligence gets
cheaper by the month, while the part that knows you — your memory, your preferences,
the skills grown alongside you — cannot be regenerated. That asymmetry is the product.

So we ship self-evolution as a product principle, not a manifesto. It starts with
bounded loops you can verify today — sessions settle into memory, experience settles
into skills, every run stays replayable and auditable — not with grand narratives
about rewriting ourselves. The substrate owns the interfaces, plugins carry the
capabilities, and evolution only ever touches data: the safety surface (capability
doors, budget rails, the audit timeline) belongs to the host and stays outside
evolution's reach, for good.

## Why berry-agent

|                                 |                                                                                                                                                                                         |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Unattended by design**        | Goal-driven runs that keep going — soak-tested for hours and verified to recover after a hard `kill -9`. Less human intervention, full autonomy as the goal.                            |
| **Knows you better every session** | A bounded self-evolution loop — sessions settle into memory, preferences and skills; behavior improves with use. Auditable and erasable: evolution only ever touches data, never the safety surface. |
| **Everything is a plugin**      | Shell, skills, web fetch, cron, goals, sub-agents, checkpoints, memory, MCP, LSP, browser, web UI… all 17 official capabilities mount through the same mechanism your own extensions use. |
| **Capability doors, not vibes** | Dangerous capabilities sit behind explicit doors — `berry doors list` shows each one's state. Installing a plugin never implies granting it permissions.                                |
| **Model-agnostic**              | Anthropic, OpenAI, Google and more behind one interface. Switch with one env var, no code changes, no lock-in.                                                                          |
| **Sessions you can trust**      | Every session lives in SQLite — fork, resume, search, reindex. A runtime assertion guarantees that what the model saw is exactly what got recorded.                                     |
| **Three automation surfaces**   | Terminal UI for driving, Web UI + `/v1/*` HTTP for supervising, SDK & MCP for programs — one agent, every kind of consumer.                                                             |
| **Zero telemetry** | No usage stats, no crash reports, zero bytes uploaded. Default network = model calls + your explicit actions + one bounded read-only update check on interactive TUI startup (throttled, one env var disables it) — nothing else. |

## Self-evolution, bounded and auditable

What "self-evolving" concretely means in berry-agent today:

- **Memory that compounds** — `core:memory` persists what matters across sessions:
  facts, preferences, working style. Every conversation makes the next one sharper.
- **Experience becomes skill** — recurring playbooks settle into skill packs
  (`SKILL.md`): what grows is a reusable craft, not just a longer context.
- **Every step stays auditable** — sessions land in SQLite under a runtime assertion
  that what the model saw is exactly what got recorded; rewind and replay are
  first-class.
- **Evolution stops at the data** — the agent never rewrites its own substrate or
  its safety gates. `~/.berry-agent/` is yours: inspect it, back it up, wipe it.

## Quickstart

Requires Node.js ≥ 24.

```bash
# Try it without installing
npx berry-agent

# Or install globally
npm install -g berry-agent

# Or the two-stage install script (download first, then run — never pipe curl into sh)
curl -fsSL -o install.sh https://raw.githubusercontent.com/miuiadmin/berry-agent/main/scripts/install.sh
sh install.sh
```

The install succeeded when npm prints `added N packages` — verify with
`berry --version` (it prints the installed version). Yellow `npm warn` lines
along the way are ecosystem-wide advisories, not errors: npm's install-script
approval policy, and packages deprecated long ago deep in the model-provider
dependency chain (e.g. `node-domexception`). berry-agent itself ships zero
install scripts (the SQLite binding is prebuilt — nothing compiles), so the
stricter `npm install -g --ignore-scripts berry-agent` behaves identically and
silences the script-policy warnings.

Once installed, the command is **`berry`**:

```bash
berry                    # TUI: jump straight into a conversation (continues the latest session in the current directory)
berry run "one shot"     # single execution → stdout
berry sessions list      # sessions: list / resume / fork / rename / search / reindex / export / import / delete (delete is two-stage and irreversible)
berry plugins list       # plugins: list / check / install / uninstall / mount / unmount / toggle / update
berry credentials list   # credentials: add / list / rm (the TUI also has an OAuth flow)
berry doors list         # capability-door state (read-only; open/close via TUI /doors open|close)
berry serve --port 7860  # resident host: Web UI + /v1/* programmatic surface
```

Upgrading from alpha.1? The bin name is now `berry` — a clean cut with no
dual-name alias: the npm upgrade replaces the old `berry-agent` link with
`berry` automatically, and the old command name stops working, so switch any
scripts over to `berry`.

The first run creates `~/.berry-agent/`. The default model is `anthropic/claude-sonnet-5`
(supply `ANTHROPIC_API_KEY`, or run `/setup` in the TUI — a wizard that configures
built-in providers and custom Anthropic/OpenAI-compatible gateways, and takes effect
immediately); override with `BERRY_AGENT_MODEL`. The full command,
flag, environment-variable and TUI-keybinding reference lives in the [usage guide](./docs/usage.md) (Chinese).

## The 17 built-in plugins

All ship with the package and are enabled by default; each can be
disabled individually. `core:issue` only loads once configured, and
`core:request-user-input` registers its tool only after you turn it on
(see the usage guide).

| Plugin             | Brings you                                           |
| ------------------ | ---------------------------------------------------- |
| `core:exec`        | shell execution                                      |
| `core:skills`      | skill packs (`SKILL.md`)                             |
| `core:web`         | web fetch                                            |
| `core:scheduler`   | cron-style scheduled jobs                            |
| `core:goal`        | goal-driven continuous runs                          |
| `core:subagent`    | isolated sub-agents                                  |
| `core:checkpoint`  | boundary snapshots & rewind                          |
| `core:memory`      | persistent memory                                    |
| `core:mcp`         | MCP client — mount external MCP servers              |
| `core:lsp`         | LSP client — language-server intelligence            |
| `core:browser`     | browser automation                                   |
| `core:webui`       | web dashboard                                        |
| `core:sdk`         | programmatic access                  |
| `core:obs`         | observability                                        |
| `core:issue`       | issue-driven work mode                               |
| `core:credentials` | credential vault — env injection & OAuth device flow |
| `core:request-user-input` | structured multi-question prompts to you (opt-in) |

Writing your own: a plugin is a manifest plus one entry file — see the
[plugin development guide](./docs/plugin-development.md) (Chinese) and the
[examples](./examples) shipped in the repository.

Third-party ecosystem, honestly stated: the npm keyword `berry-agent-plugin`
is the discovery key — no third-party plugins yet, intentionally waiting for
API-governance ignition at the first stable release. Any repo with a
marketplace catalog can aggregate distribution, and this repository's own
`examples/` ships one you can try with `berry marketplace add ./examples`.

## Programmatic access

- **HTTP** — `berry serve` starts a resident host with the Web UI and a
  versioned, bearer-authenticated `/v1/*` JSON API; `serve --daemon` runs it in the
  background (`serve status` / `serve stop`).
- **SDK** — a typed TypeScript client (stdio spawn or direct HTTP) lives in the
  repository; the `berry-agent-sdk` npm package is on npm in alpha
  (`npm install berry-agent-sdk` installs it directly) and evolves with this
  repository.
- **MCP** — `berry mcp` exposes the agent as an MCP server, so any MCP
  client can drive it.
- **ACP** — `berry acp` exposes the agent as an ACP v1 agent that editors and
  aggregators spawn and connect to directly; see the
  [aggregator integration guide](./docs/aggregators.md) (Chinese).

## Architecture

Mechanism in the substrate, policy in the plugins: the host owns extension points,
hooks, events and safety gates; capabilities are expressed as plugins. The 29
modules form a one-way DAG — the direction of every dependency is
[machine-enforced](./docs/architecture.md) (Chinese).

```mermaid
graph TD
    CLI["berry CLI<br/>run · sessions · plugins · doors · credentials · serve"]
    TUI["Terminal UI"]
    WEB["Web UI + /v1/* HTTP"]
    HOST["Host — assembly hub<br/>capability doors · audit timeline · budgets"]
    LOOP["Agent loop — model-agnostic StreamFn"]
    PLUGINS["Plugin layer<br/>20 extension points · 17 built-in plugins"]
    STORE[("SQLite<br/>sessions · memory · audit")]
    CLI --> HOST
    TUI --> HOST
    WEB --> HOST
    HOST --> LOOP
    LOOP --> PLUGINS
    LOOP --> STORE
    PLUGINS --> STORE
```

## Documentation

All six volumes are currently written in Chinese:

| Volume                                             | Covers                                             |
| -------------------------------------------------- | -------------------------------------------------- |
| [Architecture](./docs/architecture.md)             | layering, module topology, runtime, safety model   |
| [Usage guide](./docs/usage.md)                     | install, commands, TUI, environment variables      |
| [Plugin development](./docs/plugin-development.md) | manifest, ctx capabilities, extension points, publishing |
| [Development guide](./docs/development.md)         | gates, topology law, test discipline, contributing |
| [Operations manual](./docs/operations.md)          | data directory, backup & restore, troubleshooting  |
| [Aggregator integration](./docs/aggregators.md)    | embedding berry: discovery, headless run, serve, MCP, ACP |

## Development

```bash
npm install
npm run typecheck       # gate 1: tsc --noEmit
npm test                # gate 2: two-phase vitest run (parallel tracks first, timing track last)
npm run lint:topology   # gate 3: module DAG + API snapshot + vocabulary + hook-coverage + public-docs structure
npm run format:check    # gate 4: prettier
npm run build           # build chain (webui → tsc → API declaration snapshot)
```

All four gates run green in CI on every push. See the [development guide](./docs/development.md)
and [CONTRIBUTING.md](./CONTRIBUTING.md) to get involved; report vulnerabilities
via [SECURITY.md](./SECURITY.md).

## License

[MIT](./LICENSE)
