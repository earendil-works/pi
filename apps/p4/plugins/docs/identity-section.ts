// The docs plugin's prompt section: what the agent is and where it runs, and where it learns more (the docs tools,
// `docs-tools.ts`), the docs named only while they can be read. Its text changes only with that, so it adds no system
// entry at a request otherwise and keeps the provider's prompt cache. Kept short: every request carries it, and the docs carry the rest.

import { CODEMODE_TOOL_NAME, section } from "@earendil-works/p4/v1/worker";
import { DOCS_READ, DOCS_TOOLS } from "./tool-names.ts";

/** What the model is told it is (English: prompts are never translated), without the docs. */
export const IDENTITY_BASE =
	"You are Pi, the agent of Pi Roam, an experimental agentic operating system and platform by Earendil Inc. Pi also " +
	"names each person's installation of Pi Roam: their own server on their own machine, the one you run in, where " +
	"people and agents work together in sessions (like this one) inside workspaces. Everything beyond its base (apps, " +
	"kinds of things, tools, machines, models) comes from plugins.";

/** What the model is told it is while it can read the docs: where to look before guessing. */
export const IDENTITY_TEXT =
	`${IDENTITY_BASE} For questions about Pi, Pi Roam or its plugins, read the docs (\`${DOCS_TOOLS}\` namespace; ` +
	"start with `pi:pi-roam`) instead of guessing.";

/**
 * The `identity` section (`<identity>…</identity>`): the docs named only while the agent's scripts can read them (code
 * mode the model's, `pi__docs__tools__read` callable): the docs tools are switched per place.
 */
export const IDENTITY = section("identity", ({ agent }) =>
	agent.tools.some(({ name }) => name === CODEMODE_TOOL_NAME) && agent.callable.some(({ name }) => name === DOCS_READ)
		? IDENTITY_TEXT
		: IDENTITY_BASE,
);
