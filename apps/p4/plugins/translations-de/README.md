# German

German for the page: every built-in plugin's texts in German, and each built-in plugin's title and description as the
Plugins page shows them. A person who picks German (or whose browser asks for it) reads the app in German; what
agents read stays English.

## What it adds
- **German catalogs** (`Translations`, locale `de`): one per built-in plugin's messages and the base's, in
  `catalogs/`, from `pi.auth` to `pi.transcript`. A plugin's own English catalog is left as it is.
- **German plugin texts** (`PluginTexts`, `catalogs/plugins.ts`): the title and description of every built-in plugin,
  shown in place of its `plugin.json`'s English.

## For people
**Your settings** → **Preferences** → **Language and region** → **Language**: **Browser language** (the default)
follows the browser's languages; **Deutsch** picks German whatever the browser says. The choice follows you across
your sign-ins and every open page changes at once.

## Rules
- Only the page is translated: prompts, tool descriptions, logs and error codes stay English, so agents read English.
- The page shown before signing in stays English.
- It covers the built-in plugins' texts only; a plugin from another source brings its own translations.

## More
`pi:target-api` §16 ("Preferences", Language); `pi:plugins` §5 ("Messages, refusals, routes") for a plugin's texts
and their translations. Related plugins: `pi.chrome` (the Language preference).
