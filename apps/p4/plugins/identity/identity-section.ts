// The identity plugin's prompt section: what the agent is and where it runs, and where it learns more (the docs tools,
// `docs-tools.ts`). Installed in every conversation through `HarnessPlugins`; its text is fixed, so it never adds a
// system entry after the first request or costs the provider's prompt cache. Kept short: every request carries it, and
// the docs carry the rest.

import { section } from "@earendil-works/p4/v1/worker";
import { DOCS_TOOLS } from "./tool-names.ts";

/** What the model is told it is (English: prompts are never translated). */
export const IDENTITY_TEXT =
	"You are Pi, the agent of Pi Roam, an experimental agentic operating system and platform by Earendil Inc. Pi also " +
	"names each person's installation of Pi Roam: their own server on their own machine, the one you run in, where " +
	"people and agents work together in sessions (like this one) inside workspaces. Everything beyond its base (apps, " +
	"kinds of things, tools, machines, models) comes from plugins. For questions about Pi, Pi Roam or its plugins, read " +
	`the docs (\`${DOCS_TOOLS}\` namespace) instead of guessing.`;

/** The `identity` section (`<identity>…</identity>`). */
export const IDENTITY = section("identity", () => IDENTITY_TEXT);
