// The `identity` section (`identity-section.ts`) as rendered before a request: the docs named only while code mode is
// the model's and `pi__docs__tools__read` callable; where Pi Roam's code is on this machine (`PI_ROAM_CODE`, every
// folder named whole or under the one root it names) only while the holding gives This device with Work, as published;
// before the holding first published, the text shown last kept, else the text without the code. The code line's size
// is held to its budget. End to end on a real session: `worker.test.ts`, `switch.test.ts`.

import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { CODEMODE_TOOL_NAME, PI_ROAM_CODE } from "@earendil-works/pi-roam/v1/worker";
import type { HeldThing, Holding } from "@earendil-works/pi-roam/v1/worker/harness";
import { codeText, IDENTITY_BASE, IDENTITY_TEXT, identitySection } from "../identity-section.ts";
import { DOCS_READ } from "../tool-names.ts";

/** This machine's code line. */
const CODE = codeText(PI_ROAM_CODE);

/** A holding giving This device with `ticks` (none: no This device held). */
function holding(ticks: readonly string[] | undefined): Holding {
	const device = { kind: ThisDevice.name, granted: new Set(ticks) } as unknown as HeldThing;
	// Only `things` is read: the session's objects play no part in the text. This device's slot is the machines'.
	const slot = "pi.environments.machine@environments";
	return { things: new Map(ticks === undefined ? [] : [[slot, [device]]]) } as unknown as Holding;
}

/** The section rendered over `held`, with or without the docs tools, after `shown` (the sections in effect). */
async function rendered(
	held: Holding | undefined | null,
	docs: boolean,
	shown: Record<string, string> = {},
): Promise<string | undefined> {
	const tools = docs ? [{ name: CODEMODE_TOOL_NAME }] : [];
	const callable = docs ? [{ name: DOCS_READ }] : [];
	// The fields the section reads, of Durable's request input.
	const input = { agent: { tools, callable }, shown } as never;
	return identitySection({ value: held }).render(input, context);
}

describe("the identity section", () => {
	it("names the docs only while code mode and the docs' read are given", async () => {
		assert.equal(await rendered(holding(undefined), true), IDENTITY_TEXT);
		assert.equal(await rendered(holding(undefined), false), IDENTITY_BASE);
	});

	it("names Pi Roam's code only while the holding gives This device with Work", async () => {
		assert.equal(await rendered(holding(["work"]), true), `${IDENTITY_TEXT}\n\n${CODE}`);
		assert.equal(await rendered(holding(["work"]), false), `${IDENTITY_BASE}\n\n${CODE}`);
		assert.equal(await rendered(holding(["read"]), true), IDENTITY_TEXT, "This device without Work");
	});

	it("keeps the text shown last until the holding first published, else names no code", async () => {
		const shown = { identity: `<identity>\n${IDENTITY_TEXT}\n\n${CODE}\n</identity>` };
		for (const held of [undefined, null]) {
			assert.equal(await rendered(held, true, shown), `${IDENTITY_TEXT}\n\n${CODE}`);
			assert.equal(await rendered(held, true), IDENTITY_TEXT);
		}
	});

	it("names every folder of Pi Roam's code, the source ones under its root, within its budget", () => {
		const { root, plugins, api, web, chord, chordDocs, durable, ai } = PI_ROAM_CODE;
		assert.deepEqual(
			[plugins, api, web],
			[join(root, "plugins"), join(root, "src", "api"), join(root, "src", "web")],
		);
		for (const folder of [root, chord, chordDocs, durable, ai]) assert.ok(CODE.includes(`\`${folder}\``), folder);
		for (const under of ["`plugins/`", "`src/api/`", "`src/web/`"]) assert.ok(CODE.includes(under), under);
		// Every request carries it: the text without its paths stays as short as it is now (bytes / 3.5 tokens).
		const paths = [root, chord, durable, ai, chordDocs].reduce((bytes, path) => bytes + Buffer.byteLength(path), 0);
		assert.ok(
			(Buffer.byteLength(CODE) - paths) / 3.5 <= 62,
			`${Buffer.byteLength(CODE) - paths} bytes besides its paths`,
		);
	});
});
