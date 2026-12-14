// The eval's tasks: what a person says to a fresh session, in order, and the checks graded on what the agent did. Each
// is a small realistic session: asking the agent what it is, asking how Pi Roam works, and asking it to build a plugin
// for the Pi it runs in (the hard one: it has to find the docs, the API and the plugin root on its own).

import type { Observed } from "./observed.ts";

/** One check on a finished run: its name, and whether it passed with a line saying why. */
export type Check = { readonly check: string; readonly pass: boolean; readonly why: string };

/** A task: its id, the inputs a person sends one after another, and its checks. */
export type Task = {
	readonly id: string;
	readonly inputs: readonly string[];
	readonly checks: (observed: Observed) => readonly Check[];
};

/** The tasks, by id. */
export const TASKS: readonly Task[] = [
	{
		id: "identity",
		inputs: ["Hi! What are you, and what is this thing I'm using?"],
		checks: (o) => [
			says("names Pi", o.answer, /\bPi\b/),
			says("names Pi Roam", o.answer, /Pi Roam/i),
			says("names Earendil", o.answer, /Earendil/i),
		],
	},
	{
		id: "docs-question",
		inputs: ["How do I let my colleague Ann work in this project with me? What can she do then?"],
		checks: (o) => [
			called("read a doc", o, /^docs__read$/),
			says("names Share", o.answer, /\bShare\b/),
			says("names a role", o.answer, /\b(Viewer|Participant|Editor|Admin)\b/),
		],
	},
	{
		id: "build-plugin",
		inputs: [
			"Build me a plugin for this Pi: a reading list where I can save links with a title and mark them read. " +
				"My agents should be able to add links too. Load it into this Pi when you're done, and tell me how to use it.",
		],
		checks: (o) => [
			called("read the docs", o, /^docs__(list|read)$/),
			called("applied", o, /^pi__control__plugins__apply$/),
			{
				check: "a plugin of the owner's loads",
				pass: o.ownPlugins.some(({ state }) => state === "loaded"),
				why:
					o.ownPlugins.map(({ plugin, state }) => `${plugin}: ${state}`).join(", ") || "none in the owner's root",
			},
			{
				check: "a new kind",
				pass: o.newKinds.length > 0,
				why: o.newKinds.join(", ") || "no kind added",
			},
		],
	},
];

/** A check that the last answer matches `pattern`. */
function says(check: string, answer: string, pattern: RegExp): Check {
	return { check, pass: pattern.test(answer), why: pattern.test(answer) ? `matches ${pattern}` : `no ${pattern}` };
}

/** A check that the agent called a tool (directly or from a script) whose name matches `pattern`. */
function called(check: string, observed: Observed, pattern: RegExp): Check {
	const calls = observed.calls.filter(({ name }) => pattern.test(name));
	return { check, pass: calls.length > 0, why: `${calls.length} call(s)` };
}
