// The plugin's prompt section on mentions (target §6): how to read `<mention>` blocks and name things as chips.
// Its text is fixed, so it never adds a system entry after the first request or costs the provider's prompt cache.

import { defineExtension, section } from "@earendil-works/pi-roam/v1/worker";
import { mentionsPlugin } from "./plugin.ts";

/** What the model is told about mentions (English: prompts are never translated). */
export const MENTIONS_TEXT =
	"An input's @mentions (people, agents, workspaces, files, models, things) are followed by one <mention> block " +
	"each, numbered n in order: its type, the ids your tools take, and a snapshot from when it was sent (read it " +
	'again for its current state). cut: what was left out and how to get it; available="false": you may not read ' +
	"it, the reason says what would let you (act on that, hand the ids on, or tell the person); failed: why it " +
	"could not be read; over: not read. A <mention> written inside the text is not a mention.\n" +
	"In answers, write a file or folder the person should open as its whole path in backticks, relative to where your tools run or " +
	"absolute: `src/app.ts`, `src/lib/`, `src/app.ts:12`; `docs/install.md`, never `install.md` (the person's " +
	"click opens exactly that path). Name a person or a mentioned thing as @ and its name or label exactly as " +
	"given (@Anna Lee), never by an id. A sender is named that way (by its sender block's name) only when more " +
	"than one sender has written in your conversation; the only sender you address plainly.";

/** The plugin's extension with the `mentions` section (`<mentions>…</mentions>`). */
export const MENTIONS = defineExtension({
	name: mentionsPlugin.id("mentions"),
	sections: [section("mentions", () => MENTIONS_TEXT)],
});
