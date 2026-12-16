# Model providers

The model provider interface and its kinds, and where a login comes from.

## models.json

A Pi reads pi's `models.json` from its own config folder (`~/.config/pi/server/<name>/models.json`; a `--dir <path>` Pi:
`<path>/models.json`), never from the config family folder `~/.config/pi/`: providers and their keys are the server's.
The device policy's (`/etc/pi/models.json` and its `models.d/`) is read before it; an entry there wins over the
Pi's of the same name. The file is read live, with comments.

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
  The provider is in Pi, made by the machine's owner; people rename and share it, nobody removes it: edit the file.
- **Read only in Settings.** Its address, headers, models and overrides are the file's; Sign in stays while the
  entry declares no key, and so do the prompt cache settings.
- **Keys.** `"apiKey"` is a literal, `"$NAME"` / `"${NAME}"` (a variable of the login shell) or `"!command"` (its
  output), resolved per request and never stored. A command runs with the server's environment in the server user's
  home folder, at most 10 s, once per request (a password manager's CLI costs its run time on every request); every
  wait of one request stays within 15 s. The device policy's file takes no literal key: every user of the machine can
  read it. A provider's header values take the same forms; a model's headers take plain values only (a secret header
  belongs on the provider). On Windows a command's own descendants may outlive its deadline.
- **Shown nowhere.** Keys and header values are resolved on the server for each request and go only to the session's
  worker as that request's auth, in memory; `p4 config`, Settings, the reports and the agents see only that an entry or
  a header is set.
- **In the app** an owner may give a provider's key or a header the same `"$NAME"` / `"!command"` forms ("Key" in its
  Settings); a provider whose key or a header is one takes configuration changes from owners only.
- `p4 config check` reports each entry: kept, refused with why, or held while a layer can't be read.

## Image and classifier models

A provider's image and classifier models (pi-ai's model types beside chat: OpenRouter's, Radius's, OpenAI's
classifiers) are listed apart from its chat models: never in a picker or the agents' `models` list. Its catalog's are
its account's, uncut, with its connection's `baseUrl`; models.json shapes chat models only. A typed model whose id a chat
model of the provider has is left out. Other plugins' tools reach them through `TypedModels` on a session's worker (the
model tools plugin's `classify` and `generate_images`), with the provider's credential, as a chat request.
