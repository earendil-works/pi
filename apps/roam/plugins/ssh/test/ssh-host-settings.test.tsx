// The SSH host's Settings part (`ssh-host-settings.tsx`) on page stand-ins, for Anna with Edit: each act says its own
// state and its own refusal. Saving the Connection never reads as "Testing…" (only a test running does), and a save
// refused says so under the Connection; of a press's test and the fields' own check, the newest one's refusal shows.
// Its sections and the real host in a browser: `web.test.ts`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { constant, BACKGROUND_CONTEXT as context, ordered } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandInAnswers,
	type StandInValue,
	standIn,
	standInRows,
	standInValue,
} from "@earendil-works/pi-roam/v1/testing/page";
import { useThing } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { KeyFacts, type SignInView, type SshAddress, SshHost } from "../contract.ts";
import { messages } from "../messages.ts";
import { SshHostSettings } from "../ssh-host-settings.tsx";
import sshWeb from "../web.tsx";
import { type DraftStandIn, draftStandIn } from "./draft-stand-in.ts";

const pi = ids.workspace("pi");
const box = ids.thing("box", SshHost);

/** The host's Settings part, held as its host holds it (`readOnly`: shown from a place below). */
function Settings({ readOnly = false }: { readonly readOnly?: boolean }) {
	const hold = useThing(SshHost, pi, box, []);
	return hold.kind === "ready" ? (
		<SshHostSettings held={hold.held} readOnly={readOnly} kept={null} route={NO_ROUTE} thing={box} workspace={pi} />
	) : null;
}

/** A part's route: none. */
const NO_ROUTE = { value: undefined, inner: [], go: () => {}, replace: () => {} };

let page: PageStandIns | undefined;
afterEach(() => page?.close(context));

/** What a test sets of the host and its page. */
type Opened = {
	readonly saved?: (args: unknown) => Promise<null>;
	readonly signIn?: SignInView;
	readonly address?: StandInValue<SshAddress>;
	readonly keys?: ReturnType<typeof hostKeys>;
	readonly draft?: DraftStandIn;
	readonly answers?: StandInAnswers;
};

/** The live trusted fingerprints, one per key type. */
function hostKeys() {
	return standInRows("ssh-host-keys", ordered(KeyFacts, { key: ["type"], order: ["type"] }), [
		{ type: "ssh-ed25519", fingerprint: "SHA256:host" },
	]);
}

/**
 * The part on a page whose host signs in by `signIn` (a password by default) at `address` (build.example), trusting
 * one key, its `setAddress` answering as `saved` does; the person's draft `draft`, other calls answered by `answers`.
 */
async function opened({
	saved = async () => null,
	signIn = { kind: "password" },
	address = standInValue<SshAddress>({ host: "build.example" }),
	draft = draftStandIn(),
	keys = hostKeys(),
	answers = () => undefined,
}: Opened = {}): Promise<PageStandIns> {
	const on = await pageStandIns(
		{
			builtIns: ["things", "preferences", "environments"],
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Pi",
				things: [{ thing: box, kind: SshHost.name, name: "Build box", ticks: ["read", "use", "edit"] }],
			},
			// The plugin's page facet: its texts.
			facets: [{ name: "ssh", facet: sshWeb }],
			answers,
			serve: [
				keys,
				standIn(SshHost, ({ self, answer }) => ({
					status: constant("ready" as const),
					address: () => address.watch(self),
					signIn: () => constant(signIn),
					hostKey: () => keys.list(self, "hostKey").value,
					problem: () => constant(null),
					setAddress: (args) => saved(args),
					setSignIn: (args, ctx) => answer("setSignIn", args, ctx),
				})),
				draft.serve,
			],
		},
		context,
	);
	page = on;
	// jsdom has no animations; the install command's code snippet asks for them.
	Element.prototype.getAnimations = () => [];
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

/** Pi's key, as a host signing in by it shows it. */
const PI_KEY: SignInView = {
	kind: "managed",
	publicKey: "ssh-ed25519 KEY pi",
	type: "ssh-ed25519",
	fingerprint: "SHA256:k",
};

/** The sections every Settings face shows. */
const SECTIONS = ["[data-ssh-status]", "[data-ssh-connection]", "[data-ssh-sign-in-section]", "[data-ssh-host-key]"];

/** Which of `SECTIONS` are drawn. */
const sections = () => SECTIONS.filter((section) => document.querySelector(section) !== null);

// At a desktop's width (the browser's `web.test.ts` keeps one run at a phone's, on the real store).
describe("an SSH host's Settings, its sections", () => {
	it("shows Anna, an Editor, its sections, and saves the user she adds", async () => {
		const addresses: unknown[] = [];
		const on = await opened({
			signIn: PI_KEY,
			saved: async (args) => {
				addresses.push(args);
				return null;
			},
		});
		on.render(<Settings />);
		await waitFor(async () => assert.equal((await control("[data-ssh-host]")).value, "build.example"));
		assert.deepEqual(sections(), SECTIONS, "every section");
		await on.screen.findByRole("form", { name: "Connection and sign-in" });
		assert.equal(
			document.querySelector("[data-ssh-sign-in-section] [data-ssh-public-key]")?.textContent,
			"ssh-ed25519 KEY pi",
			"Pi's public key",
		);
		assert.equal((await control("[data-ssh-save-address]")).disabled, true, "Save waits for a change");
		await saveUser(on, "root");
		await waitFor(() => assert.equal(addresses.length, 1, "saved once"));
		assert.deepEqual(
			addresses.map((args) => (args as { readonly address: SshAddress }).address),
			[{ host: "build.example", user: "root" }],
			"the user she added saved",
		);
		assert.deepEqual(on.errors, []);
	});

	it("shows Anna, an Editor, its state read only, nothing to press", async () => {
		const on = await opened({ signIn: PI_KEY });
		on.render(<Settings readOnly />);
		await control('[data-ssh-settings="read"] [data-ssh-trusted="SHA256:host"]');
		assert.deepEqual(sections(), SECTIONS, "every section");
		assert.equal(document.querySelector("[data-ssh-address-host]")?.textContent, "Host: build.example");
		assert.equal(
			document.querySelector("[data-ssh-public-key]")?.textContent,
			"ssh-ed25519 KEY pi",
			"Pi's public key",
		);
		for (const absent of [
			"[data-ssh-host]",
			"[data-ssh-test-run]",
			"[data-ssh-save-address]",
			"[data-ssh-sign-in-replace]",
			"[data-ssh-check-again]",
		])
			assert.ok(document.querySelector(absent) === null, `no ${absent}`);
		assert.deepEqual(on.log.calls, [], "nothing asked");
		assert.deepEqual(on.errors, []);
	});
});

describe("an SSH host's Settings, each act its own", () => {
	it("doesn't say Testing while the Connection saves", async () => {
		const held = Promise.withResolvers<null>();
		const on = await opened({ saved: () => held.promise });
		try {
			on.render(<Settings />);
			await saveUser(on, "anna");
			await waitFor(() =>
				assert.equal(document.querySelector("[data-ssh-save-address]")?.getAttribute("aria-busy"), "true"),
			);
			assert.equal((await control("[data-ssh-user]")).disabled, true, "fields held");
			assert.equal(document.querySelector("[data-ssh-test-run]")?.textContent, "Test connection", "no test runs");
		} finally {
			held.resolve(null);
		}
		assert.deepEqual(on.errors, []);
	});

	it("keeps the draft on refusal and retries the Connection with Enter", async () => {
		let attempts = 0;
		const on = await opened({
			saved: async () => {
				if (++attempts === 1) throw new Error("the host refused");
				return null;
			},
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
		const user = await control("[data-ssh-user]");
		assert.equal(user.value, "anna");
		await on.user.click(user);
		await on.user.keyboard("{Enter}");
		await waitFor(() => assert.equal(attempts, 2));
		await waitFor(() => assert.ok(document.querySelector("[data-ssh-connection] [data-error-line]") === null));
		assert.deepEqual(on.errors, []);
	});
});

/** The control `selector`, once it shows. */
function control(selector: string): Promise<HTMLInputElement & HTMLButtonElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLInputElement & HTMLButtonElement>(selector);
		assert.ok(found !== null, `${selector} shows`);
		return found;
	});
}

/** The `test` calls the page made, their arguments. */
function tests(on: PageStandIns): unknown[] {
	return on.log.calls.filter(({ method }) => method === "test").map(({ args }) => args);
}

describe("an SSH host's Settings, its draft refused", () => {
	it("still saves a new user, which needs no draft, and says why the tests can't run", async () => {
		let saves = 0;
		const on = await opened({
			draft: draftStandIn({ refused: messages.message("noEdit") }),
			saved: async () => {
				saves++;
				return null;
			},
		});
		on.render(<Settings />);
		await waitFor(() =>
			assert.equal(
				document.querySelector("[data-ssh-settings] [data-error-line]")?.textContent,
				"You may not change this SSH host.",
			),
		);
		await saveUser(on, "anna");
		await waitFor(() =>
			assert.equal(document.querySelector<HTMLButtonElement>("[data-ssh-save-address]")?.disabled, true),
		);
		assert.equal(saves, 1, "saved");
		assert.equal((await control("[data-ssh-test-run]")).disabled, true, "no test without the draft");
		assert.deepEqual(on.errors, []);
	});
});

describe("an SSH host's Settings, moving it", () => {
	it("checks a moved Pi's-key host's key alone: its saved sign-in never goes to the new host", async () => {
		const on = await opened({
			signIn: { kind: "managed", publicKey: "ssh-ed25519 KEY pi", type: "ssh-ed25519", fingerprint: "SHA256:k" },
			answers: (call) => (call.method === "test" ? "r1" : undefined),
		});
		on.render(<Settings />);
		await on.user.type(await control("[data-ssh-host]"), "x");
		await on.user.tab();
		await waitFor(() => assert.equal(tests(on).length, 1));
		assert.deepEqual(tests(on), [{ address: { host: "build.examplex" }, hostKeys: [] }], "no sign-in tested");
		assert.deepEqual(on.errors, []);
	});

	it("saves a moved password host's new password with the Connection alone", async () => {
		const draft = draftStandIn();
		const addresses: unknown[] = [];
		const on = await opened({
			draft,
			answers: ({ method }) => (method === "test" ? "r1" : method === "stagePassword" ? "h1" : undefined),
			saved: async (args) => {
				addresses.push(args);
				return null;
			},
		});
		on.render(<Settings />);
		await on.user.type(await control("[data-ssh-host]"), "x");
		await on.user.tab();
		await waitFor(() => assert.equal(tests(on).length, 1));
		draft.run.set({ run: "r1", status: "attention", match: "new" });
		draft.presented.set([
			{
				run: "r1",
				position: 0,
				key: "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAINew",
				type: "ssh-ed25519",
				fingerprint: "SHA256:new",
			},
		]);
		draft.steps.set([
			{ run: "r1", position: 1, step: "hostKey", status: "attention", message: null, details: "", facts: {} },
		]);
		await on.user.click(await control("[data-ssh-sign-in-replace]"));
		await on.user.type(await control("[data-ssh-password]"), "before trust");
		// Checking again gets a fresh run. Trust must discard a password entered for the previous keys.
		await on.user.click(await control("[data-ssh-check-again]"));
		await on.user.click(await control("[data-ssh-trust]"));
		assert.equal((await control("[data-ssh-password]")).value, "");
		assert.ok(!on.log.calls.some(({ method }) => method === "stagePassword"));
		assert.ok(document.querySelector("[data-ssh-save-sign-in]") === null, "one Save: the Connection's");
		assert.equal((await control("[data-ssh-save-address]")).disabled, true);
		await on.user.type(await control("[data-ssh-password]"), "new{Enter}");
		await waitFor(() => assert.equal(addresses.length, 1));
		assert.deepEqual(addresses, [
			{
				address: { host: "build.examplex" },
				hostKeys: ["ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAINew"],
				signIn: { kind: "password", handle: "h1" },
			},
		]);
		assert.ok(!on.log.calls.some(({ method }) => method === "setSignIn"));
		assert.deepEqual(on.errors, []);
	});
});

describe("an SSH host's Settings, a test's result", () => {
	it("goes once a field changes: a result for one address never acts on another", async () => {
		const draft = draftStandIn();
		const on = await opened({ draft, answers: (call) => (call.method === "test" ? "r1" : undefined) });
		on.render(<Settings />);
		await on.user.click(await control("[data-ssh-test-run]"));
		await waitFor(() => assert.equal(tests(on).length, 1));
		draft.run.set({ run: "r1", status: "failed", match: null });
		draft.steps.set([
			{ run: "r1", position: 0, step: "reach", status: "failed", message: null, details: "", facts: {} },
		]);
		await control('[data-ssh-test="failed"]');
		await on.user.type(await control("[data-ssh-user]"), "a");
		await waitFor(() => assert.ok(document.querySelector("[data-ssh-test]") === null, "the result is gone"));
		assert.deepEqual(on.errors, []);
	});
});

// Opus, ERNDL-1793 round 2: Trust pressed on an earlier run's panel while the automatic check was out was busy behind
// it, its keys marked trusted with no test sent. The check is an action of its own, and a check's start takes the
// earlier result (and its Trust) away.
describe("an SSH host's Settings, the fields' own check", () => {
	it("says Testing while it is out and offers no earlier run's Trust meanwhile", async () => {
		const out = Promise.withResolvers<string>();
		const draft = draftStandIn();
		const on = await opened({ draft, answers: (call) => (call.method === "test" ? out.promise : undefined) });
		try {
			on.render(<Settings />);
			await on.user.type(await control("[data-ssh-host]"), "x");
			await on.user.tab();
			await waitFor(() => assert.equal(tests(on).length, 1));
			await waitFor(() =>
				assert.equal(document.querySelector("[data-ssh-test-run]")?.textContent, "Testing…", "the check shows"),
			);
			assert.ok(document.querySelector("[data-ssh-trust]") === null, "no Trust of an earlier run");
		} finally {
			out.resolve("r1");
		}
		assert.deepEqual(on.errors, []);
	});

	// Astra, ERNDL-1793 round 3: the press's refusal always won over the check's, also an older one; and a check's
	// refusal outlived a later press that passed. The newest test's outcome shows.
	it("says the newest test's refusal: a check's after a press's", async () => {
		let count = 0;
		const on = await opened({
			answers: async ({ method }) => {
				if (method !== "test") return undefined;
				throw new Error(++count === 1 ? "manual refusal" : "field refusal");
			},
		});
		on.render(<Settings />);
		await on.user.click(await control("[data-ssh-test-run]"));
		await on.screen.findByText("manual refusal");
		await on.user.type(await control("[data-ssh-host]"), "x");
		await on.user.tab();
		await waitFor(() => assert.equal(count, 2));
		await waitFor(() =>
			assert.equal(document.querySelector("[data-ssh-settings] [data-error-line]")?.textContent, "field refusal"),
		);
		assert.deepEqual(on.errors, []);
	});

	it("says nothing of a check's refusal once a later press passed", async () => {
		let count = 0;
		const on = await opened({
			answers: async ({ method }) => {
				if (method !== "test") return undefined;
				if (++count === 1) throw new Error("field refusal");
				return "r2";
			},
		});
		on.render(<Settings />);
		await on.user.type(await control("[data-ssh-host]"), "x");
		await on.user.tab();
		await on.screen.findByText("field refusal");
		const test = await control("[data-ssh-test-run]");
		await waitFor(() => assert.equal(test.disabled, false));
		await on.user.click(test);
		await waitFor(() => assert.equal(count, 2));
		await waitFor(() =>
			assert.ok(document.querySelector("[data-ssh-settings] [data-error-line]") === null, "no refusal"),
		);
		assert.deepEqual(on.errors, []);
	});
});

describe("an SSH host's Settings, its sign-in", () => {
	it("submits only a staged replacement on an unchanged host and cancels without writing", async () => {
		const on = await opened({ answers: ({ method }) => (method === "stagePassword" ? "h1" : null) });
		on.render(<Settings />);
		await on.user.click(await control("[data-ssh-sign-in-replace]"));
		await on.user.click(await control('[data-ssh-method="pasted"]'));
		await control("textarea[data-ssh-private-key]");
		assert.equal((await control("[data-ssh-passphrase]")).type, "password");
		assert.ok(document.querySelector('[data-ssh-method="system"]') === null, "owner only");
		await on.user.click(await control("[data-ssh-sign-in-cancel]"));
		assert.ok(document.activeElement?.hasAttribute("data-ssh-sign-in-replace"));
		assert.deepEqual(on.log.calls, []);
		await on.user.click(await control("[data-ssh-sign-in-replace]"));
		assert.equal((await control("[data-ssh-save-sign-in]")).disabled, true);
		assert.equal(document.querySelectorAll('form button[type="submit"]').length, 1);
		const password = await control("[data-ssh-password]");
		assert.equal(password.type, "password");
		await on.user.type(password, "new{Enter}");
		const button = await control("[data-ssh-sign-in-replace]");
		await waitFor(() => assert.ok(document.activeElement === button));
		assert.deepEqual(
			on.log.calls.map(({ method, args }) => ({ method, args })),
			[
				{ method: "stagePassword", args: { password: "new", use: "signIn" } },
				{ method: "setSignIn", args: { signIn: { kind: "password", handle: "h1" } } },
			],
		);
		assert.deepEqual(on.errors, []);
	});

	it("never saves a replacement to the old host while the new address is invalid or untrusted", async () => {
		const on = await opened({ signIn: PI_KEY, answers: ({ method }) => (method === "test" ? "r1" : undefined) });
		on.render(<Settings />);
		await on.user.click(await control("[data-ssh-sign-in-replace]"));
		await control("[data-ssh-install]");
		await on.user.click(await control('[data-ssh-method="password"]'));
		await on.user.type(await control("[data-ssh-password]"), "new");
		const host = await control("[data-ssh-host]");
		await on.user.clear(host);
		await on.user.tab();
		await on.screen.findByText("Enter a host name or address.");
		assert.ok(document.querySelector("[data-ssh-password]") === null, "replacement discarded");
		assert.equal((await control("[data-ssh-save-address]")).disabled, true);
		await on.user.type(host, "other.example");
		const port = await control("[data-ssh-port]");
		await on.user.type(port, "65536{Enter}");
		await on.screen.findByText("Enter a port from 1 to 65535, or leave it empty.");
		assert.equal((await control("[data-ssh-save-address]")).disabled, true);
		await on.user.clear(port);
		await on.screen.findByText("The host changed: test the connection and trust its key before saving.");
		assert.equal((await control("[data-ssh-save-address]")).disabled, true);
		await on.user.keyboard("{Enter}");
		assert.ok(on.log.calls.every(({ method }) => method === "stageManagedKey" || method === "test"));
		assert.deepEqual(on.errors, []);
	});

	for (const change of ["host", "trust"] as const) {
		it(`discards a replacement if the saved ${change} changes while staging`, async () => {
			const address = standInValue<SshAddress>({ host: "build.example" });
			const keys = hostKeys();
			const staging = Promise.withResolvers<string>();
			let writes = 0;
			const on = await opened({
				address,
				keys,
				saved: async () => {
					writes++;
					return null;
				},
				answers: ({ method }) => (method === "stagePassword" ? staging.promise : null),
			});
			on.render(<Settings />);
			if (change === "trust") await on.user.type(await control("[data-ssh-user]"), "a");
			await on.user.click(await control("[data-ssh-sign-in-replace]"));
			await on.user.type(await control("[data-ssh-password]"), "pw{Enter}");
			try {
				await waitFor(() => assert.ok(on.log.calls.some(({ method }) => method === "stagePassword")));
				if (change === "host") address.set({ host: "other.example" });
				else keys.set([{ type: "ssh-ed25519", fingerprint: "SHA256:other" }]);
				await control("[data-ssh-sign-in-replace]");
				assert.ok(document.querySelector("[data-ssh-password]") === null);
				if (change === "host") {
					// Even returning to the same address must not revive a superseded save.
					address.set({ host: "build.example" });
					await waitFor(() =>
						assert.equal(document.querySelector<HTMLInputElement>("[data-ssh-host]")?.value, "build.example"),
					);
				}
			} finally {
				staging.resolve("stale");
			}
			await waitFor(() =>
				assert.equal(document.querySelector<HTMLButtonElement>("[data-ssh-sign-in-replace]")?.disabled, false),
			);
			assert.equal(writes, 0);
			assert.deepEqual(
				on.log.calls.map(({ method }) => method),
				["stagePassword"],
			);
			await on.user.click(await control("[data-ssh-sign-in-replace]"));
			assert.equal((await control("[data-ssh-password]")).value, "");
			assert.deepEqual(on.errors, []);
		});
	}

	it("does not test a staged replacement after another editor changes the port", async () => {
		const address = standInValue<SshAddress>({ host: "build.example" });
		const staging = Promise.withResolvers<string>();
		const on = await opened({
			address,
			answers: ({ method }) => (method === "stagePassword" ? staging.promise : "run"),
		});
		on.render(<Settings />);
		await on.user.click(await control("[data-ssh-sign-in-replace]"));
		await on.user.type(await control("[data-ssh-password]"), "pw");
		await on.user.click(await control("[data-ssh-test-run]"));
		try {
			await waitFor(() => assert.equal(on.log.calls[0]?.method, "stagePassword"));
			address.set({ host: "build.example", port: 2222 });
			await control("[data-ssh-sign-in-replace]");
		} finally {
			staging.resolve("old");
		}
		await waitFor(() =>
			assert.equal(document.querySelector<HTMLButtonElement>("[data-ssh-test-run]")?.disabled, false),
		);
		assert.deepEqual(tests(on), []);
		assert.deepEqual(on.errors, []);
	});

	it("does not steal focus when a replacement succeeds after focus moved on", async () => {
		const saved = Promise.withResolvers<null>();
		const on = await opened({ answers: ({ method }) => (method === "stagePassword" ? "h1" : saved.promise) });
		on.render(
			<>
				<Settings />
				<button type="button">Elsewhere</button>
			</>,
		);
		await on.user.click(await control("[data-ssh-sign-in-replace]"));
		await on.user.type(await control("[data-ssh-password]"), "pw");
		await on.user.click(await control("[data-ssh-save-sign-in]"));
		const elsewhere = await on.screen.findByText("Elsewhere");
		try {
			await waitFor(() => assert.ok(on.log.calls.some(({ method }) => method === "setSignIn")));
			elsewhere.focus();
		} finally {
			saved.resolve(null);
		}
		await control("[data-ssh-sign-in-replace]");
		assert.ok(document.activeElement === elsewhere);
		assert.deepEqual(on.errors, []);
	});

	it("Replace key on a Pi's-key host stages Pi's key at once, so its public key shows", async () => {
		const on = await opened({
			signIn: { kind: "managed", publicKey: "ssh-ed25519 KEY pi", type: "ssh-ed25519", fingerprint: "SHA256:k" },
		});
		on.render(<Settings />);
		await on.user.click(await control("[data-ssh-sign-in-replace]"));
		await waitFor(() => assert.ok(on.log.calls.some(({ method }) => method === "stageManagedKey")));
		await waitFor(() =>
			assert.equal(
				document.querySelector("[data-ssh-sign-in-section] [data-ssh-public-key]")?.textContent,
				"ssh-ed25519 KEY1 pi",
			),
		);
		await on.user.click(await control("[data-ssh-install]"));
		const password = await control("[data-ssh-install-password]");
		assert.equal(password.type, "password");
		await on.user.type(password, "new");
		await control("[data-ssh-install-at-test]");
		assert.equal((await control("[data-ssh-save-sign-in]")).disabled, true, "test before installing");
		assert.deepEqual(on.errors, []);
	});
});

describe("an SSH host's Settings, its address", () => {
	it("follows another editor's change while nothing is typed", async () => {
		const address = standInValue<SshAddress>({ host: "build.example" });
		const on = await opened({ address });
		on.render(<Settings />);
		await waitFor(async () => assert.equal((await control("[data-ssh-host]")).value, "build.example"));
		address.set({ host: "build.example", user: "root" });
		await waitFor(async () => assert.equal((await control("[data-ssh-user]")).value, "root"));
		assert.equal((await control("[data-ssh-save-address]")).disabled, true, "nothing to save");
		assert.deepEqual(on.errors, []);
	});

	it("shows the trusted key's fingerprint from its list", async () => {
		const on = await opened();
		on.render(<Settings />);
		await control('[data-ssh-trusted="SHA256:host"]');
		assert.deepEqual(on.errors, []);
	});
});
