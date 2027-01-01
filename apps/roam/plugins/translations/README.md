# Translations

The page in other languages than English: every built-in plugin's texts, and each built-in plugin's title and
description as the Plugins page shows them, in German, Japanese, Simplified Chinese, Traditional Chinese, Korean, Spanish and French. A person who picks a language (or whose browser asks for it)
reads the app in it; what agents read stays English.

## What it adds
- **Catalogs** (`Translations`): per language one per built-in plugin's messages and the base's, in
  `catalogs/<locale>/`, from `pi.auth` to `pi.vcs`. A plugin's own English catalog is left as it is.
- **Plugin texts** (`PluginTexts`, `catalogs/<locale>/plugins.ts`): the title and description of every built-in
  plugin, shown in place of its `plugin.json`'s English.

| Language | Locale | Folder |
| --- | --- | --- |
| German | `de` | `catalogs/de/` |
| Japanese | `ja` | `catalogs/ja/` |
| Simplified Chinese | `zh-Hans` | `catalogs/zh-Hans/` |
| Traditional Chinese | `zh-Hant` | `catalogs/zh-Hant/` |
| Korean | `ko` | `catalogs/ko/` |
| Spanish | `es` | `catalogs/es/` |
| French | `fr` | `catalogs/fr/` |

## For people
**Your settings** → **Preferences** → **Language and region** → **Language**: **Browser language** (the default)
follows the browser's languages; a language from the list (**Deutsch**, **日本語**, **简体中文**, **繁體中文**, **한국어**, **Español**, **Français**) is picked whatever the browser says. The
choice follows you across your sign-ins and every open page changes at once.

## Rules
- Only the page is translated: prompts, tool descriptions, logs and error codes stay English, so agents read English.
- The page shown before signing in stays English, but for the sign-in plugin's pages for a home screen: they come in the
  browser's language, or the one Pi's page had. The server draws them, so it gets the sign-in catalogs too
  (`server.ts`), and no others.
- It covers the built-in plugins' texts only; a plugin from another source brings its own translations.
- Each language translates the English: the plugins' own catalogs (`<plugin>/messages.ts`) and the base's, never
  another language's catalogs.
- A sentence people read is one message with its values as parameters (a card's verb takes its object, a list is joined
  by the language's own message), never pieces the code joins in English order: each language orders the words
  itself. Code that builds a sentence from pieces is the plugin's to change, not the catalogs' to work around.

## Translating
Each language translates the English, following its `catalogs/<locale>/GLOSSARY.md` (style and terms). Agents write
the first version of every text; a translator corrects it afterwards. Nothing writes placeholders: a key a language
lacks is missing from its catalog (the page shows the English meanwhile) and `npm run check:translations` (from
`apps/roam`) lists it, so the check is the to-do list and never passes over English left in a catalog.

- **A plugin's texts change** (an agent adding or changing a key in a built-in plugin's `messages.ts` or the base's
  `src/things/messages.ts`): in the same change, the key's text in every language, translated from the new English
  with the language's glossary (a changed English text gets its translations rewritten too); a new `messages.ts` also
  gets its entry in `sources.ts`. `npm run check:translations` passes before the commit.
- **Stale translations:** the check sees only missing keys. `npm run translations:stale -- [--locale <locale>]
  [--diff]` lists the catalogs whose English file changed after the catalog last did (git history, and uncommitted
  changes to the English alone), with `--diff` the English's diff since then: a translator's list of texts to look at
  again. A change that touched no text (a comment) shows too; the next change to the catalog clears it.
- **A new language** (an agent): `npm run translations:english -- --missing <locale> > english.json` prints every
  English text as JSON, by catalog: its namespace, its declaring file, each key's text (a text with values as its
  function's source). Write `catalogs/<locale>/GLOSSARY.md` first, then one file per catalog in
  `catalogs/<locale>/` (named by its `sources.ts` entry's `catalog`), `plugins.ts` (every built-in plugin's title and
  description, from its `plugin.json`), `catalogs/<locale>.ts` listing them (as `catalogs/de.ts`), and the language's
  entry in `languages.ts`; the catalogs split well across parallel agents sharing the glossary. Done when `npm run
  check:translations` passes.
- **A translator's corrections:** edit the texts in `catalogs/<locale>/*.ts`, nothing else: only the text inside
  the quotes, every `${…}` kept (its place in the sentence may move). The English of a file is the declaring
  `messages.ts` its `sources.ts` entry names (or `npm run translations:english`). A term changed goes into the
  glossary in the same change.

Each catalog file is typed by its English catalog:

```ts
// German catalog for pi.sessions.
import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/sessions";

export const catalog = {
	namespace: "pi.sessions",
	locale: "de",
	messages: {
		sessionTitle: "Sitzung",
		agentNameTaken: (name: string) => `Ein Subagent namens ${name} existiert bereits.`,
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
```

`sources.ts` is the one list of English catalogs (the built-in plugins' and the base's, each with its declaring file
and its catalog file's name); `test/catalogs.test.ts` holds each language to it: every key translated in the same form
(a text or a function), no namespace it lacks, a title and description of every built-in plugin, and every built-in
`messages.ts` listed.

## More
`pi:target-api` §16 ("Preferences", Language); `pi:plugins` §5 ("Messages, refusals, routes") for a plugin's texts
and their translations. Related plugins: `pi.chrome` (the Language preference).
