// The docs plugin's prompt section: what the agent is and where it runs, where it learns more (the docs tools,
// `docs-tools.ts`), the docs named only while they can be read, and where Pi Roam's code is on this machine, named only
// while the agents hold Work on This device (the docs list's paths follow the same rule). Its text changes only with
// those, so it adds no system entry at a request otherwise and keeps the provider's prompt cache. Kept short: every
// request carries it, and the docs carry the rest.

import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { CODEMODE_TOOL_NAME, PI_ROAM_CODE, type PiRoamCode, section } from "@earendil-works/pi-roam/v1/worker";
import { type Holding, shownText } from "@earendil-works/pi-roam/v1/worker/harness";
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

/** Where Pi Roam's code is at `code`, as the model reads it while its agents hold Work on This device. */
export function codeText(code: PiRoamCode): string {
	return (
		`Pi Roam's code on this machine, for writing plugins: \`${code.root}\` holds the built-in plugins (\`plugins/\`) ` +
		`and the API (\`src/api/\`, \`src/web/\`) as source; Chord's, Durable's and pi-ai's .d.ts in ` +
		`\`${code.chord}\`, \`${code.durable}\`, \`${code.ai}\`; Chord's docs in \`${code.chordDocs}\`.`
	);
}

/** This machine's code line, after either text. */
const CODE = codeText(PI_ROAM_CODE);

/**
 * The `identity` section (`<identity>…</identity>`): the docs named only while the agent's scripts can read them (code
 * mode the model's, `pi__docs__tools__read` callable: the docs tools are switched per place); Pi Roam's code only while
 * the holding `held` publishes This device given with Work. Before the holding first published (a cold worker), the
 * text shown last stays: dropped and added again, it would be a system entry more.
 */
export function identitySection(held: { readonly value: Holding | undefined | null }) {
	return section("identity", ({ agent, shown }) => {
		const docs =
			agent.tools.some(({ name }) => name === CODEMODE_TOOL_NAME) &&
			agent.callable.some(({ name }) => name === DOCS_READ);
		const text = docs ? IDENTITY_TEXT : IDENTITY_BASE;
		const holding = held.value;
		if (holding === undefined || holding === null) return shownText(shown, "identity") ?? text;
		return holdsWork(holding) ? `${text}\n\n${CODE}` : text;
	});
}

/** Whether `holding` gives the agents This device with Work, as published. */
function holdsWork(holding: Holding): boolean {
	// This device is held in the slot of the machines' interface-wide part, named by its plugin's path in its root, not
	// in one of its kind's own: so every slot is looked at, a few per session.
	for (const things of holding.things.values())
		if (things.some(({ kind, granted }) => kind === ThisDevice.name && granted.has("work"))) return true;
	return false;
}
