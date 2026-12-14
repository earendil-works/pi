// The SSH host's Settings part (`ssh-host-settings.tsx`) on page stand-ins, for Anna with Edit: each act says its own
// state and its own refusal. Saving the Connection never reads as "Testing…" (only a test running does), and a save
// refused says so under the Connection. Its sections and the real host in a browser: `web.test.ts`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns, standIn } from "@earendil-works/p4/v1/testing/page";
import { componentOf, useThing } from "@earendil-works/p4/v1/web";
import { MachineSettingsExtras } from "@earendil-works/p4/v1/web/environments";
import { waitFor } from "@testing-library/dom";
import { SshHost } from "../contract.ts";
import { SshDraft } from "../own.ts";
import { SshHostSettings } from "../ssh-host-settings.tsx";

const pi = ids.workspace("pi");
const box = ids.thing("box", SshHost);

/** The host's Settings part, held as its host holds it. */
function Settings() {
	const hold = useThing(SshHost, pi, box, []);
	return hold.kind === "ready" ? (
		<SshHostSettings held={hold.held} readOnly={false} route={NO_ROUTE} thing={box} workspace={pi} />
	) : null;
}

/** A part's route: none. */
const NO_ROUTE = { value: undefined, inner: [], go: () => {}, replace: () => {} };

let page: PageStandIns | undefined;
afterEach(() => page?.close(context));

/** The part on a page whose `setAddress` answers as `saved` does. */
async function opened(saved: () => Promise<null>): Promise<PageStandIns> {
	const on = await pageStandIns(
		{
			builtIns: ["things"],
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Pi",
				things: [{ thing: box, kind: SshHost.name, name: "Build box", ticks: ["read", "use", "edit"] }],
			},
			components: [componentOf(MachineSettingsExtras, () => null)],
			serve: [
				standIn(SshHost, ({ answer }) => ({
					status: constant("ready" as const),
					address: () => constant({ host: "build.example" }),
					signIn: () => constant({ kind: "password" as const }),
					hostKey: () => constant([]),
					problem: () => constant(null),
					setAddress: () => saved(),
					setSignIn: (args, ctx) => answer("setSignIn", args, ctx),
				})),
				{
					serve: (host, calls) =>
						host.serve(
							SshDraft,
							(params) => ({
								run: constant(null),
								stagePassword: (args, ctx) =>
									calls.answer({ contract: SshDraft.name, params, method: "stagePassword", args }, ctx),
								stageKey: (args, ctx) =>
									calls.answer({ contract: SshDraft.name, params, method: "stageKey", args }, ctx),
								stageManagedKey: (ctx) =>
									calls.answer(
										{ contract: SshDraft.name, params, method: "stageManagedKey", args: undefined },
										ctx,
									),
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
	return on;
}

/** Types `user` into the Connection's User and presses its Save. */
async function saveUser(on: PageStandIns, user: string): Promise<void> {
	const field = await waitFor(() => {
		const found = document.querySelector<HTMLInputElement>("[data-ssh-user]");
		assert.ok(found !== null, "the User field shows");
		return found;
	});
	await on.user.type(field, user);
	const save = document.querySelector<HTMLButtonElement>("[data-ssh-save-address]")!;
	await waitFor(() => assert.equal(save.disabled, false));
	await on.user.click(save);
}

describe("an SSH host's Settings, each act its own", () => {
	it("doesn't say Testing while the Connection saves", async () => {
		const held = Promise.withResolvers<null>();
		const on = await opened(() => held.promise);
		try {
			on.render(<Settings />);
			await saveUser(on, "anna");
			await waitFor(() =>
				assert.equal(document.querySelector<HTMLButtonElement>("[data-ssh-save-address]")?.disabled, true),
			);
			assert.equal(document.querySelector("[data-ssh-test-run]")?.textContent, "Test connection", "no test runs");
		} finally {
			held.resolve(null);
		}
		assert.deepEqual(on.errors, []);
	});

	it("says a refused save under the Connection", async () => {
		const on = await opened(async () => {
			throw new Error("the host refused");
		});
		on.render(<Settings />);
		await saveUser(on, "anna");
		await waitFor(() =>
			assert.equal(
				document.querySelector("[data-ssh-connection] [data-error-line]")?.textContent,
				"the host refused",
			),
		);
		assert.ok(document.querySelector("[data-ssh-sign-in-section] [data-error-line]") === null, "said once");
		assert.deepEqual(on.errors, []);
	});
});
