# Model providers

The model provider interface and its kinds, and where a login comes from: a model provider is a sign-in to one
provider's models (an OAuth subscription or an API key), or a compatible endpoint at an address, living in a place
whose sessions use its models. This doc says how people sign in, how agents list models and change a provider's
configuration, and how `models.json` keeps providers from a file.

## What it adds

- **The model provider interface** (`pi.providers.model-provider`): what every model provider kind implements, this
  plugin's and others' (the Radius plugin's `pi.radius.models`). A model provider shows its login (provider, how it
  signed in, whether it must sign in again), its account's models, when they were last refreshed, and its prompt cache
  settings.
- **One kind per pi-ai built-in provider, and one for the Google AI Ultra plan** (`pi.providers.<id>`:
  `pi.providers.anthropic`, `pi.providers.openai`, `pi.providers.google-ai-ultra`, ...):
  made by a person at Editor of the place by signing in, with the sign-in methods the provider offers (OAuth, an API
  key, a device code). Agents can't make one: they ask a person. The maker is its Admin.
- **Compatible endpoint** (kind `pi.providers.compatible`): a model provider for any server speaking one of
  `openai-completions`, `openai-responses`, `anthropic-messages`, `google-generative-ai` or `mistral-conversations` at
  an address (a local Ollama or vLLM, a company gateway). Made by a person at Editor with its address, API and key (a
  local server takes any key); its models are its configuration's alone, added in its Settings.
- **The model picker, the model commands and model mentions**: the picker wherever a model is chosen (a session's
  composer, the start screen, session defaults), "Change model…" and "Thinking level…" in the command menu, and `@`
  mentions of a model (`pi.providers.model`) or a thinking level (`pi.providers.thinking`) in a message.
- **Models kept from `models.json`**: one model provider per entry (Configuration).

## For agents

`pi__providers__model_provider`:

- `models({ query? })`: the models this session's agents may use, grouped by model provider: each provider's id
  (`provider`), its name there (`name`) and `providerName`, and its models (`model`, `name`, `reasoning`,
  `thinkingLevels` it runs at, `contextWindow`, `cost` per million tokens). `query` filters by provider and model name,
  each word a prefix. Image and classifier models are never here (the model tools plugin's `models` lists them).
- `config({ provider, model? })`: a provider's configuration, pi's `models.json` entry less its key: its connection
  (`baseUrl`, `api`, `compat`, `authHeader`), headers (a plain one's value; an owner's variable or command, never its
  text), custom models, per-model overrides and `revision`; with `model`, that model's effective and catalog values.
  Configure (Admin) on the provider.
- `configure({ provider, change })`: one change, answered as committed: `{ kind: "connection", patch }` (`null` clears
  a field; a new address or API needs a person to sign in again), `{ kind: "header", name, value }` (a plain value,
  `null` removes it), `{ kind: "model", model, definition }` (a custom model, pi's model entry; `null` removes it) or
  `{ kind: "override", model, patch }` (`null` removes a field). Configure (Admin).

`config` and `configure` work on this plugin's kinds only. Agents never set a key or a key value and never sign in. A
model choice is a provider's id and a model's id there, as `models` answers them: the session's model changes through
`pi__sessions__session__configure`, never through a mention.

```ts
const rows = await tools.pi__providers__model_provider__models({ query: "opus" });
const { provider, models } = rows[0];
await tools.pi__sessions__session__configure({ model: { provider, model: models[0].model, thinking: "high" } });
```

## For people

- **Sign in:** a place's Settings, + New → Model provider, then the provider and how to sign in (subscription or API
  key; a device code for some). For a built-in provider, choose **Sign in**. For an API key, enter it and
  choose **Continue**. Once you see **Signed in**, check the name and choose **Make** to add the provider.
  Where no model provider reaches a new session yet, the start screen and Home ask to
  sign in first ("No model yet. An owner of this Pi signs in to a provider." for anyone who may not make one).
- **A model provider's Settings:** its status ("Signed in · subscription", "Signed in · API key", Sign in again),
  "Models" with its count and a sheet of them, "Models last refreshed" with "Refresh models" under it, and its **Prompt cache**: "Cache
  retention" (Short or Long, with the lifetimes its models give each) and "Keep cache warm". With Configure: its
  Address (and a compatible endpoint's API), Headers, the Bearer header, Edit as JSON, and each model's sheet
  (overrides of name, context window, max output and reasoning, reset field by field; "+ Add model" for a custom one,
  with its API, limits, images and prices). The Key row says where the key comes from, never its value. The status
  line says what the last request met resolving its key or a header.
- **Choosing a model:** the picker in the composer lists the providers' models, the provider in use first, then those
  you chose from last on this device, then the nearest first. Search by model name, id, account or provider. You can
  skip letters (`snnt` for Sonnet), combine terms (`anthropic/snnt`) or type a version without punctuation (`gpt52`
  for GPT-5.2). For `openrouter/opus46`, the picker looks for `opus` together before the version digits, so Opus 4.6
  ranks above Sonnet 4.6. Enter picks the first result. The command menu's "Change model…" uses the same search.
  Pick a thinking level beside the model or with "Thinking level…": both list the levels the model has. When it lacks
  the level you chose before, they show the one it uses instead (the next higher, else its highest); your choice is
  kept for the next model that has it. A narrow composer (a phone's) shortens the level shown beside the model: "min"
  for minimal, "med" for medium.
- **Mentioning a model:** `@` in a message lists the models and thinking levels ("switch to @Claude Opus 4.5 with
  @thinking high"); a model's chip opens its provider's Settings. A mention switches nothing: the agent does when asked.

## Rules

- **Ticks:** Read (people, Viewer) shows the login; Use (agents, Viewer: a login from above reaches agents at any rung)
  lets the session's agents use its models; Manage (people, Admin: its maker) signs in again, refreshes the models and
  changes the prompt cache settings. This plugin's kinds add Configure (Admin, people and agents a person gave Admin)
  over the configuration, and Sign in (Admin, people) over the key.
- **Which providers a session has:** those its agents may Use, nearest last. A model provider is configuration: shared
  through its place, with no Share of its own.
- **A key's owner-only forms:** an owner may give a provider's key or a header a `"$NAME"` / `"!command"` value ("Key"
  in its Settings, Key value); a provider whose key or a header is one takes configuration changes from owners only.
  Agents and other people set plain header values only.
- **A route change clears the key:** a new address or API drops the stored credential, so it never goes to another
  destination; a person signs in again for the address they see.
- **Keys never leave the server:** keys and header values are resolved on the server for each request and go only to
  the session's worker as that request's auth, in memory; `pi-roam config`, Settings, the reports and the agents see
  only that a key or a header is set. Credentials are kept in Secrets.
- **Models' catalogs:** a built-in provider's models are pi-ai's shipped list, with pi.dev's newer catalog of the
  provider over them, checked every 4 hours while held and at a Refresh; an OpenRouter or Radius login lists its own
  account's models. A compatible endpoint has no catalog.
- **Prompt cache:** `retention` is the tier the agents' requests ask for (`short` by default); "Keep cache warm" (on by
  default) has a session's worker send a conversation's last request again with a one-token cap before its cache entry
  expires, while pi-ai's policy says that pays off, for at most an hour after the request (half an hour once the run
  settled).
- **Image and classifier models:** a provider's image and classifier models (pi-ai's model types beside chat) are
  listed apart from its chat models: never in a picker or the agents' `models` list. Its catalog's are its account's,
  uncut, with its connection's `baseUrl`; `models.json` shapes chat models only. A typed model whose id a chat model of
  the provider has is left out. Other plugins' tools reach them through `TypedModels` on a session's worker (the model
  tools plugin's `classify` and `generate_images`), with the provider's credential, as a chat request.
- **A restore** carries the logins of the model providers at Global over to the restored Pi, signing in the matching
  provider (same provider and address) or making one; a working provider with another key, and a kept one, are never
  replaced.

## Configuration

**models.json.** A Pi reads pi's `models.json` from its own config folder (`~/.config/pi/server/<name>/models.json`; a
`--dir <path>` Pi: `<path>/models.json`), never from the config family folder `~/.config/pi/`: providers and their keys
are the server's. The device policy's (`/etc/pi/models.json` and its `models.d/`) is read before it; an entry there
wins over the Pi's of the same name. The file is read live, with comments.

```jsonc
{
  "providers": {
    "anthropic": { "baseUrl": "https://llm-proxy.acme.internal/anthropic", "apiKey": "!cat /run/agenix/anthropic",
                   "modelOverrides": { "claude-sonnet-4-6": { "contextWindow": 500000 } } },
    "ollama":    { "baseUrl": "http://localhost:11434/v1", "api": "openai-completions", "apiKey": "ollama",
                   "models": [{ "id": "qwen2.5-coder:7b" }] }
  }
}
```

- **One provider per entry, of its own.** An entry named as one of pi-ai's providers (`anthropic`) is a model provider
  of that kind, any other (`ollama`) a compatible endpoint. Unlike pi, an entry that only adjusts a built-in provider
  (`"anthropic": { "modelOverrides": … }`) makes a provider of its own; a person's own Anthropic login is unchanged.
  The provider is in Pi, made by the machine's owner; people may rename it, nobody removes it: edit the file.
- **Read only in Settings.** Its address, headers, models and overrides are the file's; Sign in stays while the
  entry declares no key, and so do the prompt cache settings.
- **Keys.** `"apiKey"` is a literal, `"$NAME"` / `"${NAME}"` (a variable of the login shell) or `"!command"` (its
  output), resolved per request and never stored. A command runs with the server's environment in the server user's
  home folder, at most 10 s, once per request (a password manager's CLI costs its run time on every request); every
  wait of one request stays within 15 s. The device policy's file takes no literal key: every user of the machine can
  read it. A provider's header values take the same forms; a model's headers take plain values only (a secret header
  belongs on the provider). On Windows a command's own descendants may outlive its deadline.
- **Shown nowhere.** Keys and header values are resolved on the server for each request and go only to the session's
  worker as that request's auth, in memory; `pi-roam config`, Settings, the reports and the agents see only that an
  entry or a header is set.
- **In the app** an owner may give a provider's key or a header the same `"$NAME"` / `"!command"` forms ("Key" in its
  Settings); a provider whose key or a header is one takes configuration changes from owners only.
- `pi-roam config check` reports each entry: kept, refused with why, or held while a layer can't be read.

**Device policy** (`/etc/pi/pi.json`) may restrict who makes model providers, per kind or for the interface:

```jsonc
"kinds": { "pi.providers.model-provider": { "make": "none" }, "pi.providers.radius": { "make": "kind" } }
```

**`PI_ROAM_MODEL_CATALOG`** names where the server fetches live model catalogs (pi.dev otherwise; `https:` or a loopback
`http:`); a bad value is reported and turns them off instead of stopping the server. The fetched catalogs are saved in
the server's cache folder (`models/<provider>.json`).

## More
The page-side extension points of this plugin and every other, with code: `pi:ui-extension-points`.

`pi:target-api` (by section: "The interfaces and their kinds: model providers, models.json" holds the model provider
interface, its kinds, `models.json` and the compatible endpoint; "Selections" the model picker and session models;
"Mentions" model mentions), `pi:sessions` (a session's model), `pi:harness`. Related: `pi.model-tools` (image and
classifier models), `pi.radius` (Radius's models), `pi.secrets` (where credentials are kept), `pi.sessions` (session
defaults).