// The SSH host's make form (`ssh-host-make.tsx`) on page stand-ins, the person's `SshDraft` a stand-in: Pi's key, the
// first choice, is staged once per form and stays the key shown (a draft hold that comes back, StrictMode's second
// mount, stages no other); its staging and Save anyway never read as "Testing…", which only a test running says.
// The real make against an sshd: `web.test.ts`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, type StandInAnswers } from "@earendil-works/pi-roam/v1/testing/page";
import { type MakeState, useHeld } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { StrictMode, useState } from "react";
import type { SshHostInput } from "../contract.ts";
import { messages } from "../messages.ts";
import { SshDraft } from "../own.ts";
import { SshHostMake } from "../ssh-host-make.tsx";
import sshWeb from "../web.tsx";
import { type DraftStandIn, draftStandIn, keyOf } from "./draft-stand-in.ts";

const workspace = ids.workspace("team");

let page: PageStandIns | undefined;
afterEach(() => page?.close(context));

/** The form's page, its `SshDraft` played by `draft`, the other calls answered by `answers`. */
async function opened(
	draft: DraftStandIn = draftStandIn(),
	answers: StandInAnswers = () => undefined,
): Promise<{ readonly on: PageStandIns; readonly staged: () => number }> {
	// The plugin's page facet: its texts.
	const on = await pageStandIns(
		{ serve: [draft.serve], answers, builtIns: ["things"], facets: [{ name: "ssh", facet: sshWeb }] },
		context,
	);
	page = on;
	// jsdom has no animations; the install command's code snippet asks for them.
	Element.prototype.getAnimations = () => [];
	return { on, staged: draft.staged };
}

/**
 * The form as a make step renders it, under StrictMode, opened by "Add" once the person's draft is held already (its
 * effects mount twice with the draft there, as when its hold comes back after a failure).
 */
function Form({ onState = () => {} }: { readonly onState?: (state: MakeState<SshHostInput>) => void }) {
	const held = useHeld(SshDraft, { workspace, machine: "" }, NO_READ);
	const [open, setOpen] = useState(false);
	if (!open)
		return (
			<button disabled={held.kind !== "ready"} onClick={() => setOpen(true)} type="button">
				Add
			</button>
		);
	return (
		<StrictMode>
			<SshHostMake blocked={false} onState={onState} workspace={workspace} />
		</StrictMode>
	);
}

/** The draft is held for the form, which reads it. */
const NO_READ = [] as const;

/** Opens the form once the draft is held. */
async function open(on: PageStandIns): Promise<void> {
	const add = await on.screen.findByRole("button", { name: "Add" });
	await waitFor(() => assert.equal((add as HTMLButtonElement).disabled, false));
	await on.user.click(add);
}

/** The public key the form shows. */
function shownKey(): string | undefined {
	return document.querySelector("[data-ssh-public-key]")?.textContent ?? undefined;
}

describe("Pi's key in the make form", () => {
	it("is staged once and stays the key shown", async () => {
		const { on, staged } = await opened();
		on.render(<Form />);
		await open(on);
		// Both mounts' effects ran with the draft there: every staging the form asked for was asked by now.
		await waitFor(() => assert.ok(shownKey() !== undefined));
		assert.equal(staged(), 1, "one key staged");
		await waitFor(() => assert.equal(shownKey(), keyOf(staged()).publicKey));
		assert.equal(shownKey(), keyOf(1).publicKey, "the first key stays");
		assert.deepEqual(on.errors, []);
	});

	it("doesn't say Testing while it is staged", async () => {
		const held = Promise.withResolvers<void>();
		const { on } = await opened(draftStandIn({ stage: () => held.promise }));
		try {
			on.render(<Form />);
			await open(on);
			await waitFor(() => assert.ok(on.log.calls.some(({ method }) => method === "stageManagedKey")));
			const button = document.querySelector<HTMLButtonElement>("[data-ssh-test-run]");
			assert.equal(button?.textContent, "Test connection", "no test runs");
		} finally {
			held.resolve();
		}
		await waitFor(() => assert.equal(shownKey(), keyOf(1).publicKey));
		assert.deepEqual(on.errors, []);
	});
});

/** The form alone, as the frame renders it (`blocked` while it makes the host); each state it tells, in `states`. */
function Alone({
	states,
	blocked = false,
}: {
	readonly states: MakeState<SshHostInput>[];
	readonly blocked?: boolean;
}) {
	return (
		<SshHostMake
			blocked={blocked}
			onState={(state) => {
				states.push(state);
			}}
			workspace={workspace}
		/>
	);
}

/** The control `selector`, once it shows. */
function field(selector: string): Promise<HTMLInputElement & HTMLButtonElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLInputElement & HTMLButtonElement>(selector);
		assert.ok(found !== null, `${selector} shows`);
		return found;
	});
}

/** A failed run `run` of the host-key check, as the draft tells it. */
function failedRun(draft: DraftStandIn, run: string): void {
	draft.run.set({ run, status: "failed", match: null });
}

describe("the make form's draft", () => {
	it("refused: says why and holds Make, never asking for a test it can't run", async () => {
		const states: MakeState<SshHostInput>[] = [];
		const { on } = await opened(draftStandIn({ refused: messages.message("noMake") }));
		on.render(<Alone states={states} />);
		await waitFor(() =>
			assert.equal(document.querySelector("[data-error-line]")?.textContent, "You may not add SSH hosts here."),
		);
		const last = states.at(-1);
		assert.deepEqual(
			last,
			{ kind: "missing", line: "You may not add SSH hosts here.", name: "" },
			"Make waits for no test",
		);
		assert.deepEqual(on.errors, []);
	});
});

describe("Save anyway", () => {
	it("chooses nothing for an address changed while its sign-in stages", async () => {
		const states: MakeState<SshHostInput>[] = [];
		const draft = draftStandIn();
		const staging = Promise.withResolvers<string>();
		const { on } = await opened(draft, (call) => {
			if (call.method === "test") return "r1";
			if (call.method === "stagePassword") return staging.promise;
			return undefined;
		});
		on.render(<Alone states={states} />);
		await on.user.click(await field('[data-ssh-method="password"]'));
		await on.user.type(await field("[data-ssh-password]"), "pw");
		await on.user.type(await field("[data-ssh-host]"), "a.example");
		// Leaving Host checks its key, with no sign-in: nothing staged yet.
		await on.user.tab();
		await waitFor(() => assert.ok(on.log.calls.some(({ method }) => method === "test")));
		failedRun(draft, "r1");
		await waitFor(() =>
			assert.equal(document.querySelector<HTMLButtonElement>("[data-ssh-save-anyway]")?.disabled, false),
		);
		await on.user.click(await field("[data-ssh-save-anyway]"));
		await waitFor(() => assert.ok(on.log.calls.some(({ method }) => method === "stagePassword")));
		await on.user.type(await field("[data-ssh-host]"), "b");
		staging.resolve("h1");
		// Its staging answered: the form is free again.
		await waitFor(() =>
			assert.equal(document.querySelector<HTMLButtonElement>("[data-ssh-test-run]")?.disabled, false),
		);
		assert.ok(
			states.every((state) => state.kind !== "ready"),
			"no host is made from a choice made for a.example",
		);
		assert.deepEqual(on.errors, []);
	});

	it("isn't offered while Pi's key is to be installed with the password: only a test installs it", async () => {
		const draft = draftStandIn();
		const { on } = await opened(draft, (call) => (call.method === "test" ? "r1" : undefined));
		on.render(<Alone states={[]} />);
		await waitFor(() => assert.ok(document.querySelector("[data-ssh-public-key]") !== null));
		await on.user.click(await field("[data-ssh-install]"));
		await on.user.type(await field("[data-ssh-install-password]"), "pw");
		await on.user.type(await field("[data-ssh-host]"), "a.example");
		await on.user.tab();
		await waitFor(() => assert.ok(on.log.calls.some(({ method }) => method === "test")));
		failedRun(draft, "r1");
		await field("[data-ssh-install-at-test]");
		assert.ok(document.querySelector("[data-ssh-save-anyway]") === null, "no Save anyway");
		assert.deepEqual(on.errors, []);
	});
});

describe("while the frame makes the host", () => {
	it("the fields are frozen, so what it makes is what was handed over", async () => {
		const { on } = await opened();
		on.render(<Alone blocked states={[]} />);
		assert.equal((await field("[data-ssh-host]")).disabled, true, "Host frozen");
		assert.equal((await field("[data-ssh-user]")).disabled, true, "User frozen");
		assert.deepEqual(on.errors, []);
	});
});

describe("the name the make form proposes", () => {
	it("is the host with its user, as the frame shows it until the person names it", async () => {
		const { on } = await opened();
		const names: (string | undefined)[] = [];
		on.render(
			<Form
				onState={(state) => {
					names.push(state.name);
				}}
			/>,
		);
		await open(on);
		await waitFor(() => assert.ok(document.querySelector("[data-ssh-user]") !== null, "the form shows"));
		assert.equal(names.at(-1), "");
		// The user first: leaving Host would start the host-key check.
		await on.user.type(document.querySelector<HTMLInputElement>("[data-ssh-user]")!, "anna");
		await on.user.type(document.querySelector<HTMLInputElement>("[data-ssh-host]")!, "example.com");
		await waitFor(() => assert.equal(names.at(-1), "anna@example.com"));
	});
});
