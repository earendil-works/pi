# Code mode lab

Ad-hoc evals of code mode with real models: run a prompt through pi's CLI (this checkout's source) several times,
record what the model did (scripts, failures, tool calls, tokens, cost), check the answer, and compare runs. Also
renders `api()` answers over a catalog of 42 real MCP servers.

Not part of the evals package's Vitest suites (`evals/*.eval.ts`); `lab.ts eval` runs those too.

```sh
cd packages/evals/lab
node lab.ts scenarios                                  # what there is
node lab.ts run radius-members --reps 5 --parallel 5   # default model radius/deepseek-v4.1-flash, thinking high
node lab.ts run invoices --model openai-codex/gpt-6.2-sol --reps 3
node lab.ts run github-release --tag before -- --append-system-prompt "…"   # extra pi args after --
node lab.ts run invoices-direct --presentation none --tag none   # Durable's presentation of directly offered tools
node lab.ts report                                     # one line per results dir
node lab.ts show results/<dir> 2                       # run 2's scripts, outputs and answer
node lab.ts api '["radius", {"query": "list members"}]'
node lab.ts api --bench                                # size of api() answers to fixed searches
node lab.ts eval "codemode, contract in description" --reps 3
```

(Node 26 runs `.ts` directly; on older Node add `--experimental-strip-types`.)

## How a run works

`run` starts `pi-test.sh` from `--pi-root` (default: this checkout) in an empty temp directory with
`--no-session -p --mode json`, no context files, skills, prompt templates or extensions except `builtin:codemode`,
and the scenario's tools. Models and sign-ins come from `~/.pi/agent` (`auth.json`), as for pi itself.

- **Fake scenarios** (`catalog` or `servers` set) add `--no-mcp -e extension.ts`: the extension registers the catalog's
  servers exactly as pi's MCP extension registers real ones (names, namespaces with summaries and instructions, result
  schemas, `deferred` exposure) and answers from the scenario's `handlers`; other tools fail with "not connected".
  `--tools codemode,mcp__*` keeps `bash` out, so the model cannot check the fake world against the real web.
- **Live scenarios** (no `catalog`) load `builtin:mcp` with `~/.pi/agent/mcp.json`: real servers, real accounts.

Each run writes `results/<time>-<scenario>-<model>[-tag]/`: `meta.json` (the pi arguments), `run-N.jsonl` (pi's JSON
events), `run-N.err`, and `runs.jsonl` (one record per run). A record has the answer and the check's verdict, the
codemode scripts with their outputs, all tool calls by name, input tokens (with cache reads and writes, summed over
requests), output tokens, cost, wall time, the size of the `codemode` prompt section, and flags from failed scripts:

| Flag | The script failed because |
| --- | --- |
| `called-namespace` | it called a namespace (`tools.mcp__radius({...})`) |
| `missing-member` | it used a tool name that does not exist (`tools.mcp__github_get_latest_release`) |
| `shadowed-global` | it declared a global's name (`const api = await api(...)`) |
| `api-misuse` | it passed `api()` an object that is neither a search nor a namespace |
| `unconnected-tool` | it called a fake tool the scenario does not answer |
| `not-a-function`, `syntax-error` | as named |

## Parallel runs and OAuth

`--parallel N` runs N at once. Providers signed in with OAuth (`anthropic`, `openai-codex`, `github-copilot`) refuse it
unless `--force`: parallel token refreshes can invalidate the sign-in (it happened with Anthropic). Radius is fine.

## Scenarios

`scenarios/<name>.ts` exports a `Scenario` (`scenario.ts`): `description`, `prompt`, `check(answer)`, and for fake
scenarios `catalog` (`"all"` or server names), extra `servers`, `handlers` by `server/tool`, and optionally `tools`.
Use made-up data (an org, a repository) so the answer cannot come from the model's memory or the web.

| Scenario | |
| --- | --- |
| `radius-members` | the prompt DeepSeek and GLM stumbled on, against a fake Radius (133 tools) among 42 servers |
| `radius-members-live` | the same against the real Radius MCP server and your account (read-only) |
| `github-release` | one lookup in GitHub's 91 tools |
| `invoices` | the evals package's paged-invoices task among 42 servers plus `billing` |
| `invoices-direct` | four accounts' paged invoices, with the billing tool offered directly and from scripts |
| `checksums` | 16 files in `./dist` against a manifest only scripts reach; hashes through `bash`, offered directly |
| `radius-web-search` | a SealQA question through Radius's `tools_webSearch_run` as served today |
| `radius-web-search-flat` | the same with top-level arguments, nothing required |
| `radius-web-search-proposed`, `-proposed-no-extract`, `-proposed-short-excerpts` | the same through a proposed contract and two ablations of it (`CONTRACTS` in `web-search/radius-web.ts`) |

The web-search scenarios differ from the others on purpose:

- Their questions are real web facts, since finding them is what they measure: 12 from SealQA
  (`web-search/questions.json`; `vtllms/sealqa` on Hugging Face, Apache-2.0). Some golds date from 2025 and the web
  has moved since.
- Their fake Radius answers from Radius's search provider, Parallel, directly (live Search and Extract APIs,
  `PARALLEL_API_KEY`), so runs cost Parallel credits as well as model tokens. Every variant builds the same kind
  of search (objective, queries, mode `fast`, `max_results`); the variants differ in what the model is offered and in how
  excerpts come back. The gateway's fetch policy and excerpt budgets are not modeled.
- They keep `bash`, because today's search tool tells the model to `curl` result pages.

`LAB_ITEM` picks the question; tag runs with it:

```sh
LAB_ITEM=sealhard-62 node lab.ts run radius-web-search --reps 4 --tag sealhard-62
LAB_ITEM=sealhard-62 node lab.ts run radius-web-search-proposed --reps 4 --tag sealhard-62
```

The check compares the last line starting with `ANSWER:` with the gold: numbers by value (currency and grouping
ignored), names by their words. It misses negations and paraphrases; read the answers (`show`), or use a judge, before
trusting a difference. A run whose line shows `scripts=0` and no `calls` searched nothing and answered from memory.

`direct` in a scenario offers fake tools to the model directly (exposure `direct`) as well as to scripts; `files` are
written into the run's working directory. What the model reads about calling directly offered tools from scripts is
set with `--presentation`; `extension.ts` describes each: `declared` (default, pi's own), `none` (Durable's), `hint`,
`pointer`, `typed`, `compact`, `rule`, `feedback`, `unwrap`.

## The catalog

`catalog/<server>.json` holds the tool lists of 42 public MCP servers (1,230 tools): each server's name, its
`initialize` instructions and its `tools/list`, collected by starting each server with dummy credentials. `radius`
is Radius's public OpenAPI projected the way its MCP gateway does. `LAB_CATALOG_DIR` points `catalog.ts` elsewhere.
