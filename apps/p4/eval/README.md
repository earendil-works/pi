# The agent eval

Runs realistic sessions against real models and records what the agent did: whether it knows what it is, finds the
docs, and can build a plugin for the Pi it runs in. For comparing models and for seeing what the agent's prompt, docs
and tools make it do; not a test (no model is deterministic) and not part of `npm test`.

```sh
cd apps/p4
node --conditions=source --disable-warning=ExperimentalWarning eval/run.ts \
  [--models anthropic/claude-opus-5-5,openrouter/z-ai/glm-5.4] [--tasks identity,build-plugin] \
  [--parallel 2] [--timeout 20] [--thinking medium] [--out dir]
```

- **Models** are `<provider>/<model>`, the provider pi-ai's id and the model one it offers (a wrong one fails saying
  the near ones). The default set: Anthropic, OpenAI, GLM, Kimi and DeepSeek, the last four through OpenRouter.
- **Tasks** (`tasks.ts`): `identity` (what are you?), `docs-question` (how do I let a colleague in?), `build-plugin`
  (a reading list plugin, loaded into the Pi). Each is the inputs a person sends and the checks graded afterwards.
- **Output** (`eval/runs/<time>/` unless `--out`): `summary.md` (a table per task: checks, answers, tool calls and
  those scripts made, `api()` lookups, docs calls, tokens, cost, time; then each failed check), and per run
  `<task>/<model>/` with `transcript.md` (inputs, answers, thinking cut short, scripts, results cut short),
  `result.json` and `log.txt`.

## Isolation

Each run is a process of its own (`session.ts`) with a fresh Pi: p4's real server on a temporary data directory, the
built-in plugins a temporary copy (the agent reads them as examples and may change its copy only), a temporary home and
work folder, and the owner's plugin root in the data directory, where a plugin the agent builds goes. Nothing touches
your Pis or the checkout.

The process runs under macOS's `sandbox-exec` (`sandbox.sb`): the agent's tools run real commands on this machine, so
the sandbox denies reading your secrets and settings (`~/.pi`, `~/.ssh`, `~/.config`, keychains, Pi's own folders,
...) and writing anywhere in your home but the run's output folder. Its environment is minimal: no keys from your
shell.

## Credentials

`run.ts` reads pi's `~/.pi/agent/auth.json` and hands each run its provider's credential on stdin. An API key goes as
it is. A subscription (Anthropic, OpenAI Codex) goes as its access token without its refresh token: a refresh would
rotate the token and sign pi out. A model whose access token expires before the runs could end is skipped, saying so:
use it in pi once to refresh it.
