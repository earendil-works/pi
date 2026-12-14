// The SSH host's make form (`ssh-host-make.tsx`) on page stand-ins, the person's `SshDraft` a stand-in: Pi's key, the
// first choice, is staged once per form and stays the key shown (a draft hold that comes back, StrictMode's second
// mount, stages no other); its staging and Save anyway never read as "Testing…", which only a test running says.
// The real make against an sshd: `web.test.ts`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns, standInValue } from "@earendil-works/p4/v1/testing/page";
import { useHeld } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";
import { StrictMode, useState } from "react";
import { SshDraft, type TestRun } from "../own.ts";
import { SshHostMake } from "../ssh-host-make.tsx";

const workspace = ids.workspace("team");

/** The key the stand-in stages at its `n`th call. */
function keyOf(n: number) {
	return {
		handle: `handle-${n}`,
		publicKey: `ssh-ed25519 KEY${n} pi`,
		type: "ssh-ed25519",
		fingerprint: `SHA256:${n}`,
	};
}

let page: PageStandIns | undefined;
afterEach(() => page?.close(context));

/**
 * The form on a page whose `SshDraft` stages a new key per call; `stage` holds each staging until the test lets it
 * answer (by default at once).
 */
async function opened(
	stage: (n: number) => Promise<void> = async () => {},
): Promise<{ readonly on: PageStandIns; readonly staged: () => number }> {
	const run = standInValue<TestRun | null>(null);
	let staged = 0;
	const on = await pageStandIns(
		{
			serve: [
				{
					serve: (host, calls) =>
						host.serve(
							SshDraft,
							(params, _principal, _admitted, self) => ({
								run: run.watch(self),
								stagePassword: (args, ctx) =>
									calls.answer({ contract: SshDraft.name, params, method: "stagePassword", args }, ctx),
								stageKey: (args, ctx) =>
									calls.answer({ contract: SshDraft.name, params, method: "stageKey", args }, ctx),
								stageManagedKey: async () => {
									calls.record({
										contract: SshDraft.name,
										params,
										method: "stageManagedKey",
										args: undefined,
									});
									const n = ++staged;
									await stage(n);
									return keyOf(n);
								},
								test: (args, ctx) =>
									calls.answer({ contract: SshDraft.name, params, method: "test", args }, ctx),
							}),
							{ admit: () => constant(allow({})) },
						),
				},
			],
		},
		context,
	);
	page = on;
	// jsdom has no animations; the install command's code snippet asks for them.
	Element.prototype.getAnimations = () => [];
	return { on, staged: () => staged };
}

/**
 * The form as a make step renders it, under StrictMode, opened by "Add" once the person's draft is held already (its
 * effects mount twice with the draft there, as when its hold comes back after a failure).
 */
function Form() {
	const held = useHeld(SshDraft, { workspace }, NO_READ);
	const [open, setOpen] = useState(false);
	if (!open)
		return (
			<button disabled={held.kind !== "ready"} onClick={() => setOpen(true)} type="button">
				Add
			</button>
		);
	return (
		<StrictMode>
			<SshHostMake blocked={false} onState={() => {}} suggestName={() => {}} workspace={workspace} />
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
		const { on } = await opened(() => held.promise);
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
