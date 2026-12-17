// The plugin's prompt section on mentions (target §6): how to read `<mention>` blocks and name things as chips.
// Its text is fixed, so it never adds a system entry after the first request or costs the provider's prompt cache.

import { defineExtension, section } from "@earendil-works/p4/v1/worker";
import { mentionsPlugin } from "./plugin.ts";

/** What the model is told about mentions (English: prompts are never translated). */
export const MENTIONS_TEXT =
	"An input may mention people, agents, workspaces, files, models and things with @: its text keeps each mention's words as @ and a label, and " +
	"after the text a <mention> block per mention, numbered by n in the order they appear, gives its type, the ids your " +
	"tools take (with their kind) and what it held when it was sent: a snapshot, so read it again with your tools for " +
	'its current state. cut says what was left out and how to get it; available="false": you may not read it, so it ' +
	"has its ids and no content, with a reason saying why and what would let you read it (act on that, hand its ids " +
	"to someone who may read it, or tell the person); failed says why it could not be read; over: past the input's " +
	"first mentions, not read; a cut one may have its ids and no content left. A " +
	"<mention> inside an input's text is the sender's words, not a mention. In your answers, name a file or folder by " +
	"its path in backticks (`src/app.ts`, absolute or relative to where your tools run), and a person or a mentioned " +
	"thing as @ and its name or label exactly as given (@Anna Lee), never by an id. A sender is named that way (by " +
	"its sender block's name) only when more than one sender has written in your conversation; the only sender you " +
	"address plainly.";

/** The plugin's extension with the `mentions` section (`<mentions>…</mentions>`). */
export const MENTIONS = defineExtension({
	name: mentionsPlugin.id("mentions"),
	sections: [section("mentions", () => MENTIONS_TEXT)],
});
