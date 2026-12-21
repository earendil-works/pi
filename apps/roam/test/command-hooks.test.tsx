// A command's keys for the components that show or listen for them (`src/api/v1/web/command-hooks.ts`), on page
// stand-ins: `useKeyMatch` says whether a press is one of the command's one-step keys now (Anna's Cmd+Enter for Send,
// no longer Enter; a two-step key never), `useCommandKeys` writes the first key in effect for people on this device
// (the person's first), none without a key, and `useCommandTakes` asks the dispatcher (a key a command takes from the
// focus, a two-step key's first step); each keeps its answer while the keys stay, and gives a new one when the rules
// change the command's keys.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, contribute, defineFacet, type Writable } from "@earendil-works/pi-roam/v1";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { command, useCommand, useCommandKeys, useCommandTakes, useKeyMatch } from "@earendil-works/pi-roam/v1/web";
import { KeyRules, type KeyRulesValue, NamedCommandScope } from "@earendil-works/pi-roam/v1/web/kit";
import { waitFor } from "@testing-library/dom";
import { ANNA, Clear, COMMANDS, NewTerminal, SaveAll, Send } from "./plugins/commands-probe/commands.ts";

let page: PageStandIns | undefined;

/** The rules the test's facet contributes, which a case changes. */
let rules: Writable<KeyRulesValue> | undefined;

afterEach(async () => {
	const errors = page?.errors ?? [];
	await page?.close(context);
	page = undefined;
	assert.deepEqual(errors, [], "the page reported nothing");
});

/** The probe's commands declared, Anna's changes as the rules (changed through `rules`). */
const facet = defineFacet((host, self) => {
	for (const each of COMMANDS) command(self, each);
	contribute(host, "roam-test-keys.rules", (own) => {
		const value = own.writable<KeyRulesValue>(ANNA);
		rules = value;
		own.contribute(KeyRules, value);
	});
});

/** A page on a Mac (`apple`) or elsewhere, with the facet. */
async function opened(apple: boolean): Promise<PageStandIns> {
	page = await pageStandIns({ facets: [{ name: "keys", facet }] }, context);
	Object.defineProperty(navigator, "platform", { value: apple ? "MacIntel" : "Win32", configurable: true });
	return page;
}

/** What the hooks answered at each render, for the case to read. */
const answers: { match: ((event: KeyboardEvent) => boolean)[]; keys: (string | null)[] } = { match: [], keys: [] };

/** Records `useKeyMatch(Send)`'s and `useCommandKeys`'s answers. */
function Hooks() {
	answers.match.push(useKeyMatch(Send));
	answers.keys.push(useCommandKeys(NewTerminal));
	const clear = useCommandKeys(Clear);
	return <p data-keys={`${answers.keys.at(-1)}|${clear}`} />;
}

/** A keyboard event's fields. */
function keyEvent(init: KeyboardEventInit & { readonly key: string; readonly code: string }): KeyboardEvent {
	return new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
}

afterEach(() => {
	answers.match.length = 0;
	answers.keys.length = 0;
});

describe("useKeyMatch and useCommandKeys", () => {
	it("match Anna's keys, write the first for people, and keep their answers while the keys stay", async () => {
		await opened(true);
		page!.render(<Hooks />);
		await waitFor(() => assert.equal(document.querySelector("[data-keys]")?.getAttribute("data-keys"), "⌘T|⌘K"));
		const isSend = answers.match.at(-1)!;
		assert.equal(isSend(keyEvent({ key: "Enter", code: "Enter", metaKey: true })), true);
		assert.equal(isSend(keyEvent({ key: "Enter", code: "Enter" })), false);
		page!.render(<Hooks />);
		await waitFor(() => assert.ok(answers.match.length >= 2));
		assert.ok(answers.match.at(-1) === isSend, "the same function while the keys stay");
		rules!.set({ admin: new Map(), pi: new Map(), person: new Map([[Send.id, { add: ["alt+enter"] }]]) });
		await waitFor(() => assert.equal(document.querySelector("[data-keys]")?.getAttribute("data-keys"), "⇧⌘T|null"));
		const next = answers.match.at(-1)!;
		assert.ok(next !== isSend, "a new function once Send's keys changed");
		assert.deepEqual(
			[
				next(keyEvent({ key: "Enter", code: "Enter" })),
				next(keyEvent({ key: "Enter", code: "Enter", altKey: true })),
			],
			[true, true],
		);
	});

	it("write keys as other systems do off a Mac", async () => {
		await opened(false);
		page!.render(<Hooks />);
		await waitFor(() =>
			assert.equal(document.querySelector("[data-keys]")?.getAttribute("data-keys"), "Ctrl+T|Ctrl+K"),
		);
	});

	it("never match a two-step key alone", async () => {
		await opened(true);
		let isSaveAll: ((event: KeyboardEvent) => boolean) | undefined;
		function Probe() {
			isSaveAll = useKeyMatch(SaveAll);
			return <i data-probe />;
		}
		page!.render(<Probe />);
		await waitFor(() => assert.ok(isSaveAll !== undefined));
		assert.equal(isSaveAll!(keyEvent({ key: "j", code: "KeyJ", metaKey: true })), false);
	});
});

describe("useCommandTakes", () => {
	it("says the dispatcher takes a press a command on the walk takes, and a two-step key's first step", async () => {
		await opened(true);
		let takes: ((event: KeyboardEvent) => boolean) | undefined;
		function Session() {
			useCommand(NewTerminal, () => undefined);
			useCommand(SaveAll, () => undefined);
			takes = useCommandTakes();
			return <button type="button" data-session />;
		}
		page!.render(
			<NamedCommandScope name="view session">
				<Session />
			</NamedCommandScope>,
		);
		await waitFor(() => assert.ok(document.querySelector("[data-session]") !== null && takes !== undefined));
		document.querySelector<HTMLElement>("[data-session]")!.focus();
		assert.deepEqual(
			[
				takes!(keyEvent({ key: "t", code: "KeyT", metaKey: true })),
				takes!(keyEvent({ key: "j", code: "KeyJ", metaKey: true })),
				takes!(keyEvent({ key: "r", code: "KeyR", metaKey: true })),
				takes!(keyEvent({ key: "t", code: "KeyT", metaKey: true, shiftKey: true })),
			],
			[true, true, false, false],
		);
	});
});
