# Settings Reference

This reference lists user-configurable settings, their types, defaults, and purposes. Project settings override agent-directory settings. Resource lists are combined. See [Configuration](configuration.md) for file locations and trust behavior.

Add `"$schema": "https://pi.dev/schemas/settings.schema.json"` to `settings.json` for editor validation and completion.

## Model and thinking

<a id="model-cycling"></a>

| Setting | Type | Default | Description |
|---|---|---|---|
| `defaultProvider` | string | Automatic | Startup AI provider. |
| `defaultModel` | string | Automatic | Startup model ID. |
| `defaultThinkingLevel` | `"off" \| "minimal" \| "low" \| "medium" \| "high" \| "xhigh" \| "max"` | `"medium"` | Startup thinking level. |
| `modelThinkingLevels` | object | None | Per-model startup thinking levels keyed by exact `provider/modelId`. |
| `thinkingBudgets` | object | Built-in budgets | Token budgets for `minimal`, `low`, `medium`, and `high` thinking levels. |
| `enabledModels` | `string[]` | All available models | Model patterns used for startup selection and model cycling. Uses the same format as `--models`. |
| `hideThinkingBlock` | boolean | `false` | Hide thinking blocks in the transcript. |
| `notices.cacheMisses` | boolean | `false` | Show a notice when a response re-bills a significant part of the prompt cache, such as after a model switch or an idle gap. |
| `notices.cacheWarming` | boolean | `false` | Show the cost of cache warming requests. |
| `notices.compactionCosts` | boolean | `false` | Show the cost of compactions and branch summaries. |
| `notices.reasoningDrops` | boolean | `false` | Show a notice when a provider drops reasoning items from a request, such as OpenAI reasoning items after a prefix mismatch or Anthropic thinking blocks during recovery. |
| `cacheWarming` | `"off" \| "streaming" \| "idle"` | `"idle"` | Keep eligible provider prompt caches warm during active runs and, with `"idle"`, for up to 30 minutes between runs. `"streaming"` warms only during active runs. Global setting only. |

Cache warming runs only when the model declares a cache lifetime and Pi estimates at least $0.05 in avoided cache-miss cost. Refresh usage counts toward session totals but does not enter model context. `/session` shows the next decision; extensions can override it with `cache_warming_decision`. See [Prompt Cache Lifetimes](models.md#prompt-cache-lifetimes).

See [Choose a Model](models.md) for model selection and thinking controls.

## Interaction

| Setting | Type | Default | Description |
|---|---|---|---|
| `steeringMode` | `"all" \| "one-at-a-time"` | `"one-at-a-time"` | How queued steering messages are delivered. |
| `followUpMode` | `"all" \| "one-at-a-time"` | `"one-at-a-time"` | How queued follow-up messages are delivered. |
| `externalEditor` | string | `$VISUAL`, `$EDITOR`, then platform default | Command opened by the external-editor keybinding. |
| `doubleEscapeAction` | `"tree" \| "fork" \| "none"` | `"tree"` | Action for double Escape with an empty editor. |
| `treeFilterMode` | `"default" \| "no-tools" \| "user-only" \| "labeled-only" \| "all"` | `"default"` | Initial filter used by `/tree`. |
| `defaultProjectTrust` | `"ask" \| "always" \| "never"` | `"ask"` | Fallback project-trust behavior. **Can only be set in agent-directory settings.** |

## Tools

| Setting | Type | Default | Description |
|---|---|---|---|
| `defaultTools` | `string[]` | `read`, `bash`, `edit`, `write` | Tools enabled at startup. Plain names replace the defaults; `+name` adds a tool and `-name` removes one. An empty array disables all built-in tools but not extension or SDK tools. |
| `codemode.mode` | `"on"` \| `"only"` | `"on"` | How the `codemode` tool presents tools while it is active. `on`: declared tools get a note on calling them from scripts appended to their description, and the `codemode` prompt section lists only tools that are not declared. `only`: the section also lists the active built-in and extension tools with their declarations, and they are hidden from the model, so it reaches them through `codemode`. |
| `codemode.inlineBudget` | number | `0` | Estimated tokens (characters / 4) the `codemode` prompt section may spend on tool declarations. Tools that do not fit are named, or only their namespace is listed, and scripts look up their APIs with `api()`. |

Available built-in tools are `read`, `bash`, `powershell`, `edit`, `write`, `grep`, `find`, and `ls`. `defaultTools` can also name `codemode` and `tool_search`, which built-in extensions register inactive, and other extension tools registered inactive.

A list of only `+name` and `-name` entries changes the inherited selection instead of replacing it. For example, this enables `codemode` next to the default tools:

```json
{
  "defaultTools": ["+codemode"]
}
```

This replaces `bash` with `powershell` and enables `grep`: `["-bash", "+powershell", "+grep"]`. Project settings apply on top of user settings: a project list with only `+name` and `-name` entries changes the user's selection, and a project list with a plain name replaces it. In one list, plain names form the selection, and `+name` and `-name` then apply in order.

`/reload` enables tools newly added to `defaultTools`. It does not disable tools removed from it or re-enable unchanged tools you turned off. `--tools` with plain names, `--no-tools`, and `--no-builtin-tools` override `defaultTools`, also on reload.

CLI tool options override this setting for one invocation. `--tools` with only `+name` and `-name` entries changes the resolved `defaultTools` selection instead, for example `pi --tools +codemode`. On `/reload`, these entries apply to the reloaded setting too, so a tool removed with `-name` stays removed. See [Command Line](cli.md#tools).

## Sessions and context

| Setting | Type | Default | Description |
|---|---|---|---|
| `sessionDir` | string | Agent session directory | Session storage directory. Relative paths resolve from the working directory. `PI_CODING_AGENT_SESSION_DIR` and `--session-dir` override this setting. |
| `sessionShareDestination` | `"auto" \| "gist" \| "radius"` | `"auto"` | Destination used by `/share`. `auto` uses Radius when authenticated and otherwise creates a GitHub gist. `gist` always uses a gist. `radius` requires Radius authentication and never falls back to a gist. |

### Compaction

| Setting | Type | Default | Description |
|---|---|---|---|
| `compaction.enabled` | boolean | `true` | Enable automatic compaction. |
| `compaction.reserveTokens` | number | `16384` | Free context tokens below which automatic compaction starts. |
| `compaction.keepRecentTokens` | number | `20000` | Recent tokens retained without summarization. |
| `compaction.modelOverrides` | object | None | Per-model token settings keyed by exact `provider/modelId`. |

<a id="per-model-compaction-overrides"></a>

Compaction token values must be non-negative safe integers. Each value resolves independently from the matching model override, then the ordinary compaction setting, then the built-in default. Project and user objects merge before model lookup.

See [Compaction Reference](compaction.md) for trigger, summarization, and validation behavior.

### Branch summaries

| Setting | Type | Default | Description |
|---|---|---|---|
| `branchSummary.reserveTokens` | number | `16384` | Tokens reserved when summarizing branch history. |
| `branchSummary.skipPrompt` | boolean | `false` | Skip the branch-summary prompt and default to no summary. |

## Terminal and display

| Setting | Type | Default | Description |
|---|---|---|---|
| `theme` | string | `"system"` | Built-in or custom theme name. `system` derives colors from the terminal theme. |
| `quietStartup` | boolean \| `"header"` | `false` | `true` hides the startup header and loaded-resource listing. `"header"` keeps the header (version and key hints) but hides the model scope line and loaded-resource listing. |
| `tuiMode` | `"regular" \| "fullscreen"` | `"fullscreen"` | Interactive terminal UI mode. |
| `fullscreenExitOutput` | `"transcript" \| "resume-hint"` | `"transcript"` | Output printed when fullscreen mode exits. |
| `fullscreenScrollbar` | `"auto" \| "always" \| "hidden"` | `"auto"` | Fullscreen transcript scrollbar behavior. |
| `fullscreenCopyOnSelect` | boolean | `true` | Copy selected text automatically in fullscreen mode. |
| `fullscreenWheelScrollLines` | `"auto"` \| number | `"auto"` | Lines per mouse-wheel event in fullscreen mode, from 1 to 100. `"auto"` moves one line per event in local macOS terminals, which already accelerate wheel and trackpad input; elsewhere, and over SSH, it speeds up fast wheel spins to at most 6 lines per event. Alt+wheel moves five times as far. |
| `editorPaddingX` | number | `0` | Horizontal editor padding from 0 to 3 cells. |
| `outputPad` | `0 \| 1` | `1` | Horizontal transcript padding for messages, tool output, `!` command output, and summary blocks. |
| `autocompleteMaxVisible` | number | `5` | Visible autocomplete entries, from 3 to 20. |
| `showHardwareCursor` | boolean | `false` | Use the terminal cursor instead of Pi's drawn cursor. Pi still positions it for input methods. |
| `terminal.showImages` | boolean | `true` | Display inline images when supported. |
| `terminal.imageWidthCells` | number | `60` | Preferred inline image width in terminal cells. |
| `terminal.clearOnShrink` | boolean | `false` | Clear empty rows when rendered content shrinks. When unset, `PI_CLEAR_ON_SHRINK=1` enables it. |
| `terminal.showTerminalProgress` | boolean | `false` | Show OSC 9;4 progress in the terminal tab. |
| `terminal.hyperlinks` | `boolean \| "auto"` | `"auto"` | Override OSC 8 hyperlink detection. |
| `terminal.images` | `"kitty" \| "iterm2" \| "auto" \| false` | `"auto"` | Override inline-image protocol detection. |
| `terminal.trueColor` | `boolean \| "auto"` | `"auto"` | Override true-color detection. |
| `images.autoResize` | boolean | `true` | Resize images to at most 2000 by 2000 pixels before sending them to a model. |
| `images.blockImages` | boolean | `false` | Prevent images from being sent to models. |
| `markdown.codeBlockIndent` | string | `"  "` | Prefix used to indent rendered code blocks. |
| `markdown.mermaid` | `"off" \| "final" \| "streaming"` | `"streaming"` | Mermaid rendering mode. |
| `markdown.showLinkUrls` | boolean | `false` | Print link targets after link text, also when the terminal makes links clickable. |

See [Themes](themes.md) and [Terminal Setup](terminal-setup.md) for format and platform details.

## Network and retries

| Setting | Type | Default | Description |
|---|---|---|---|
| `transport` | `"auto" \| "sse" \| "websocket" \| "websocket-cached"` | `"auto"` | Preferred transport for AI providers that support multiple transports. |
| `httpProxy` | string | None | Proxy URL applied as `HTTP_PROXY` and `HTTPS_PROXY` for Pi-managed HTTP clients. **Can only be set in agent-directory settings.** |
| `httpIdleTimeoutMs` | number \| `"disabled"` | `300000` | HTTP header and body idle timeout in milliseconds. Set to `0` or `"disabled"` to disable. |
| `websocketConnectTimeoutMs` | number \| `"disabled"` | `15000` | WebSocket connection timeout in milliseconds. Set to `0` or `"disabled"` to disable. |
| `retry.enabled` | boolean | `true` | Enable automatic agent-level retry for transient failures. |
| `retry.maxRetries` | number | `3` | Maximum agent-level retry attempts. |
| `retry.baseDelayMs` | number | `2000` | Initial exponential-backoff delay in milliseconds. |
| `retry.maxAgentDelayMs` | number | `60000` | Maximum agent-level retry delay in milliseconds. |
| `retry.provider.timeoutMs` | number | `httpIdleTimeoutMs` | Provider request timeout in milliseconds. |
| `retry.provider.maxRetries` | number | `0` | Provider-level retry attempts. |
| `retry.provider.maxRetryDelayMs` | number | `60000` | Maximum server-requested delay in milliseconds. Set to `0` to disable the limit. |

Keep `retry.provider.maxRetries` at `0` unless provider-level retries are required. Provider retries can delay Pi from handling quota and usage-limit errors itself.

## Timeouts

<a id="timeouts"></a>

The `timeouts` object sets per-operation timeouts in milliseconds. Values must be positive integers and are clamped to Node's maximum timer delay (`2147483647`). For each key, `PI_TIMEOUT_<NAME>` (the key in upper snake case, for example `PI_TIMEOUT_CREDENTIAL_COMMAND_MS`) takes precedence over `settings.json`, which takes precedence over the default. Invalid environment values are ignored; invalid settings values are reported when Pi loads them. The top-level `httpIdleTimeoutMs` and `websocketConnectTimeoutMs` settings keep their own validation and defaults.

| Setting | Environment variable | Default (ms) | Description |
|---|---|---|---|
| `timeouts.oauthRequestMs` | `PI_TIMEOUT_OAUTH_REQUEST_MS` | `30000` | OAuth token and device-flow HTTP requests. |
| `timeouts.oauthCopilotRequestMs` | `PI_TIMEOUT_OAUTH_COPILOT_REQUEST_MS` | `5000` | GitHub Copilot OAuth requests and retry budgets. |
| `timeouts.oauthDeviceCodeMs` | `PI_TIMEOUT_OAUTH_DEVICE_CODE_MS` | `900000` | How long a device-code sign-in stays valid. |
| `timeouts.oauthGoogleCallbackMs` | `PI_TIMEOUT_OAUTH_GOOGLE_CALLBACK_MS` | `600000` | How long the Google AI Ultra browser sign-in waits for its callback. |
| `timeouts.oauthOpenRouterCallbackMs` | `PI_TIMEOUT_OAUTH_OPEN_ROUTER_CALLBACK_MS` | `300000` | How long the OpenRouter browser sign-in waits for its callback. |
| `timeouts.oauthRefreshMs` | `PI_TIMEOUT_OAUTH_REFRESH_MS` | `15000` | Refreshing an OAuth credential. |
| `timeouts.openrouterModelsMs` | `PI_TIMEOUT_OPENROUTER_MODELS_MS` | `15000` | The OpenRouter user-model list request. |
| `timeouts.mistralResponseHeadersMs` | `PI_TIMEOUT_MISTRAL_RESPONSE_HEADERS_MS` | `60000` | Fallback Mistral response-header timeout when no request timeout is set. |
| `timeouts.codexWebsocketConnectMs` | `PI_TIMEOUT_CODEX_WEBSOCKET_CONNECT_MS` | `15000` | Default OpenAI Codex WebSocket connect timeout. |
| `timeouts.credentialCommandMs` | `PI_TIMEOUT_CREDENTIAL_COMMAND_MS` | `10000` | `!command` values in `auth.json` and provider config. |
| `timeouts.modelOperationMs` | `PI_TIMEOUT_MODEL_OPERATION_MS` | `15000` | Model runtime creation, credential resolution, and model catalog refreshes. |
| `timeouts.modelCatalogDiscoveryMs` | `PI_TIMEOUT_MODEL_CATALOG_DISCOVERY_MS` | `5000` | Discovering a provider's catalog during model resolution. |
| `timeouts.remoteCatalogAttemptMs` | `PI_TIMEOUT_REMOTE_CATALOG_ATTEMPT_MS` | `4000` | One pi.dev model catalog request attempt. |
| `timeouts.httpFamilyAttemptMs` | `PI_TIMEOUT_HTTP_FAMILY_ATTEMPT_MS` | `2000` | Per-address connection attempt for happy-eyeballs selection. |
| `timeouts.networkMs` | `PI_TIMEOUT_NETWORK_MS` | `10000` | Package-manager commands, tool metadata requests, and the version check. |
| `timeouts.downloadMs` | `PI_TIMEOUT_DOWNLOAD_MS` | `120000` | Downloads of external tool binaries. |
| `timeouts.mcpLoginMs` | `PI_TIMEOUT_MCP_LOGIN_MS` | `300000` | Default `pi mcp login` timeout. |
| `timeouts.mcpRequestMs` | `PI_TIMEOUT_MCP_REQUEST_MS` | `60000` | MCP requests when a server sets no timeout. |
| `timeouts.mcpRestartConnectMs` | `PI_TIMEOUT_MCP_RESTART_CONNECT_MS` | `10000` | Reconnecting to an MCP server after a restart. |
| `timeouts.mcpStartupWaitMs` | `PI_TIMEOUT_MCP_STARTUP_WAIT_MS` | `10000` | How long the first prompt waits for MCP servers with direct tools. |
| `timeouts.mcpOauthLockStaleMs` | `PI_TIMEOUT_MCP_OAUTH_LOCK_STALE_MS` | `20000` | Age after which an MCP OAuth refresh lock is stale. |
| `timeouts.mcpOauthLockWaitMs` | `PI_TIMEOUT_MCP_OAUTH_LOCK_WAIT_MS` | `25000` | How long to wait for another process's MCP OAuth refresh lock. |
| `timeouts.llamaRequestMs` | `PI_TIMEOUT_LLAMA_REQUEST_MS` | `15000` | llama.cpp and Hugging Face requests. |
| `timeouts.terminalQueryMs` | `PI_TIMEOUT_TERMINAL_QUERY_MS` | `100` | Terminal color queries. |
| `timeouts.terminalLostExitMs` | `PI_TIMEOUT_TERMINAL_LOST_EXIT_MS` | `5000` | How long session cleanup may run after the terminal is lost. |
| `timeouts.inputDrainMs` | `PI_TIMEOUT_INPUT_DRAIN_MS` | `1000` | How long Pi drains pending terminal input before exiting. |
| `timeouts.tmuxProbeMs` | `PI_TIMEOUT_TMUX_PROBE_MS` | `2000` | Probing tmux keyboard options. |
| `timeouts.stdoutFlushMs` | `PI_TIMEOUT_STDOUT_FLUSH_MS` | `1000` | Flushing stdout before exit. |
| `timeouts.clipboardCommandMs` | `PI_TIMEOUT_CLIPBOARD_COMMAND_MS` | `3000` | Default clipboard helper commands. |
| `timeouts.clipboardListMs` | `PI_TIMEOUT_CLIPBOARD_LIST_MS` | `1000` | Listing clipboard formats. |
| `timeouts.clipboardIoMs` | `PI_TIMEOUT_CLIPBOARD_IO_MS` | `5000` | Reading or writing the clipboard. |
| `timeouts.shellProbeMs` | `PI_TIMEOUT_SHELL_PROBE_MS` | `5000` | Shell and executable probes. |
| `timeouts.processKillWaitMs` | `PI_TIMEOUT_PROCESS_KILL_WAIT_MS` | `2000` | The Windows taskkill helper. |
| `timeouts.codemodeWorkerWaitMs` | `PI_TIMEOUT_CODEMODE_WORKER_WAIT_MS` | `60000` | How long a codemode script waits for a free worker. |
| `timeouts.codemodePendingWaitMs` | `PI_TIMEOUT_CODEMODE_PENDING_WAIT_MS` | `60000` | How long a codemode call waits for a pending tool namespace. |
| `timeouts.execForceKillMs` | `PI_TIMEOUT_EXEC_FORCE_KILL_MS` | `5000` | Delay before SIGKILL after a terminated child does not exit. |
| `timeouts.childStdioGraceMs` | `PI_TIMEOUT_CHILD_STDIO_GRACE_MS` | `100` | Idle grace period for child stdout/stderr pipes after exit. |
| `timeouts.rpcStopWaitMs` | `PI_TIMEOUT_RPC_STOP_WAIT_MS` | `1000` | How long RPC client shutdown waits before killing the process. |
| `timeouts.rpcRequestMs` | `PI_TIMEOUT_RPC_REQUEST_MS` | `30000` | Timeout for an RPC response. |
| `timeouts.rpcWaitMs` | `PI_TIMEOUT_RPC_WAIT_MS` | `60000` | Default timeout for RPC client waits and event collection. |

For example, to give slow credential commands more time on startup:

```json
{
  "timeouts": {
    "credentialCommandMs": 60000,
    "modelOperationMs": 60000
  }
}
```

## Shell

| Setting | Type | Default | Description |
|---|---|---|---|
| `shellPath` | string | Platform default | Custom shell executable path. Supports a leading `~`. |
| `shellCommandPrefix` | string | None | Prefix prepended to every shell command. |
| `npmCommand` | `string[]` | `npm` | Command and arguments used for npm package lookup and installation. |
| `selfUpdateCommand` | `string[]` | None | Command and arguments `pi update` runs to update Pi itself, with `{packageName}`, `{version}`, and `{installSpec}` placeholders. `PI_SELF_UPDATE_COMMAND` takes precedence. **Can only be set in agent-directory settings.** See [Custom update command](cli.md#custom-update-command). |

See [Shell aliases](shell-aliases.md) for shell setup and [Pi Packages](packages.md) for package-manager behavior.

## Resources

Resource paths in user settings resolve from the agent directory. Paths in project settings resolve from the project `.pi` directory. Absolute paths and `~` are supported.

| Setting | Type | Default | Description |
|---|---|---|---|
| `packages` | array | `[]` | npm, git, or local Pi package sources. See [Pi Packages](packages.md). |
| `extensions` | `string[]` | `[]` | Extension files or directories. |
| `skills` | `string[]` | `[]` | Skill files or directories. |
| `prompts` | `string[]` | `[]` | Prompt-template files or directories. |
| `themes` | `string[]` | `[]` | Theme files or directories. |
| `enableSkillCommands` | boolean | `true` | Register skills as `/skill:name` commands. |

Resource arrays support glob exclusions with `!pattern`, exact inclusion with `+path`, and exact exclusion with `-path`. Pi loads resources listed in both user-level and project settings.

The built-in extensions are named `builtin:mcp`, `builtin:llama.cpp`, `builtin:codemode`, and `builtin:tool-search` in `extensions`. They load by default; `-builtin:mcp` disables one. A `+builtin:<name>` or `-builtin:<name>` entry in project settings overrides the user setting. `pi config` lists them under Built-in. `--no-extensions` disables them too, and `-e builtin:<name>` loads one explicitly.

## Updates and warnings

| Setting | Type | Default | Description |
|---|---|---|---|
| `collapseChangelog` | boolean | `false` | Show a condensed changelog after an update. Also condenses extension package changelogs to one line per package. |
| `enableAnalytics` | boolean | `false` | Opt in to analytics data sharing. Currently used only by the experimental first-run setup. |
| `warnings.anthropicExtraUsage` | boolean | `true` | Warn when Anthropic subscription authentication may use paid extra usage. |
