// The SSH host's Settings part (`ssh-host-settings.tsx`) in a page, for Anna with Edit, over a host of hers in Team nothing
// answers at: each act says its own state and its own refusal. Saving the Connection never reads as "Testing…" (only a
// test running does), and a save refused says so under the Connection; of a press's test and the fields' own check, the
// newest one's refusal shows. In the whole page, against a real sshd and its key (`web.test.ts`): a password host moved
// there, saved with its new password.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { useThing } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { SshHost } from "../contract.ts";
import { SshDraft } from "../own.ts";
import { SshHostSettings } from "../ssh-host-settings.tsx";
import { buildBox, saveElsewhere, stored } from "./ssh-hosts.node.ts";
import { HOST_KEY, OTHER_KEY, UNREACHED, worldOfSsh } from "./ssh-page.tsx";

/** The host, what its Settings show of it, and its page; `Settings`: the part, held as its host holds it. */
type Opened = Awaited<ReturnType<typeof opened>>;

/** The page of a host Anna made in Team, signing in by a password or by Pi's key (`way`). */
async function opened({ way = "password" }: { readonly way?: "password" | "managed" } = {}) {
	return worldOfSsh({ as: "editor" }, ({ person, team }) =>
		buildBox({ person, workspace: team }, { address: UNREACHED, hostKey: HOST_KEY, way }),
	);
}

/** The host's Settings part, held as its host holds it (`readOnly`: shown from a place below). */
function Settings({ of: { page, box }, readOnly = false }: { readonly of: Opened; readonly readOnly?: boolean }) {
	const hold = useThing(SshHost, page.team, box, []);
	return hold.kind === "ready" ? (
		<SshHostSettings
			held={hold.held}
			readOnly={readOnly}
			kept={null}
			route={NO_ROUTE}
			thing={box}
			workspace={page.team}
		/>
	) : null;
}

/** A part's route: none. */
const NO_ROUTE = { value: undefined, inner: [], go: () => {}, replace: () => {} };

/** Draws the part; answers once it has all it reads. */
async function drawn(of: Opened): Promise<void> {
	of.page.render(<Settings of={of} />);
	await control("[data-ssh-settings]");
	await of.page.loaded();
}

/** Types `user` into the Connection's User and presses its Save. */
async function saveUser(page: ComponentPage, user: string): Promise<void> {
	const field = await waitFor(() => {
		const found = document.querySelector<HTMLInputElement>("[data-ssh-user]");
		assert.ok(found !== null, "the User field shows");
		return found;
	});
	await page.user.type(field, user);
	const save = document.querySelector<HTMLButtonElement>("[data-ssh-save-address]")!;
	await waitFor(() => assert.equal(save.disabled, false));
	await page.user.click(save);
}

/** The sections every Settings face shows. */
const SECTIONS = ["[data-ssh-status]", "[data-ssh-connection]", "[data-ssh-sign-in-section]", "[data-ssh-host-key]"];

/** Which of `SECTIONS` are drawn. */
const sections = () => SECTIONS.filter((section) => document.querySelector(section) !== null);

// At a desktop's width (the browser's `web.test.ts` keeps one run at a phone's, on the real store).
describe("an SSH host's Settings, its sections", () => {
	it("shows Anna, an Editor, its sections, and saves the user she adds", async () => {
		const of = await opened({ way: "managed" });
		const { page, publicKey } = of;
		await drawn(of);
		await waitFor(async () => assert.equal((await control("[data-ssh-host]")).value, UNREACHED.host));
		assert.deepEqual(sections(), SECTIONS, "every section");
		await page.screen.findByRole("form", { name: "Connection and sign-in" });
		assert.equal(
			document.querySelector("[data-ssh-sign-in-section] [data-ssh-public-key]")?.textContent,
			publicKey,
			"Pi's public key",
		);
		assert.equal((await control("[data-ssh-save-address]")).disabled, true, "Save waits for a change");
		await saveUser(page, "root");
		await waitFor(async () => assert.equal((await stored(of.box)).address.user, "root", "the user she added saved"));
		assert.deepEqual(
			acts(page),
			[{ method: "setAddress", args: { address: { ...UNREACHED, user: "root" }, hostKeys: [] } }],
			"saved once",
		);
	});

	it("shows Anna, an Editor, its state read only, nothing to press", async () => {
		const of = await opened({ way: "managed" });
		const { page, publicKey, fingerprint } = of;
		page.render(<Settings of={of} readOnly />);
		await control(`[data-ssh-settings="read"] [data-ssh-trusted="${fingerprint}"]`);
		await page.loaded();
		assert.deepEqual(sections(), SECTIONS, "every section");
		assert.equal(document.querySelector("[data-ssh-address-host]")?.textContent, `Host: ${UNREACHED.host}`);
		assert.equal(document.querySelector("[data-ssh-public-key]")?.textContent, publicKey, "Pi's public key");
		for (const absent of [
			"[data-ssh-host]",
			"[data-ssh-test-run]",
			"[data-ssh-save-address]",
			"[data-ssh-sign-in-replace]",
			"[data-ssh-check-again]",
		])
			assert.ok(document.querySelector(absent) === null, `no ${absent}`);
		assert.deepEqual(acts(page), [], "nothing asked");
	});
});

describe("an SSH host's Settings, each act its own", () => {
	it("doesn't say Testing while the Connection saves", async () => {
		const of = await opened();
		const { page } = of;
		await drawn(of);
		const saving = page.calls.hold(SshHost, "setAddress");
		await saveUser(page, "anna");
		await waitFor(() =>
			assert.equal(document.querySelector("[data-ssh-save-address]")?.getAttribute("aria-busy"), "true"),
		);
		assert.equal((await control("[data-ssh-user]")).disabled, true, "fields held");
		assert.equal(document.querySelector("[data-ssh-test-run]")?.textContent, "Test connection", "no test runs");
		saving.release();
		await waitFor(() =>
			assert.equal(document.querySelector("[data-ssh-save-address]")?.getAttribute("aria-busy"), null),
		);
	});

	it("keeps the draft on refusal and retries the Connection with Enter", async () => {
		const of = await opened();
		const { page } = of;
		await drawn(of);
		page.calls.refuse(SshHost, "setAddress", refusal("the host refused"));
		await saveUser(page, "anna");
		await waitFor(() =>
			assert.equal(
				document.querySelector("[data-ssh-connection] [data-error-line]")?.textContent,
				"the host refused",
			),
		);
		assert.ok(document.querySelector("[data-ssh-sign-in-section] [data-error-line]") === null, "said once");
		const user = await control("[data-ssh-user]");
		assert.equal(user.value, "anna");
		await page.user.click(user);
		await page.user.keyboard("{Enter}");
		await waitFor(() => assert.equal(acts(page).length, 2));
		await waitFor(() => assert.ok(document.querySelector("[data-ssh-connection] [data-error-line]") === null));
	});
});

/** A call refused with `words`. */
const refusal = (words: string) => new Error(words);

/** The control `selector`, once it shows. */
function control(selector: string): Promise<HTMLInputElement & HTMLButtonElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLInputElement & HTMLButtonElement>(selector);
		assert.ok(found !== null, `${selector} shows`);
		return found;
	});
}

/** The page's calls on the host and on the person's drafts, each its method and argument. */
const acts = (page: ComponentPage) =>
	page.calls.log
		.filter(({ contract }) => contract === SshHost.name || contract === SshDraft.name)
		.map(({ method, args }) => ({ method, args: args[0] }));

/** The `test` calls the page made, their arguments. */
const tests = (page: ComponentPage) =>
	acts(page)
		.filter(({ method }) => method === "test")
		.map(({ args }) => args);

describe("an SSH host's Settings, its draft refused", () => {
	it("still saves a new user, which needs no draft, and says why the tests can't run", async () => {
		const of = await opened();
		const { page } = of;
		page.calls.refuseHolds(SshDraft, "You may not change this SSH host.");
		await drawn(of);
		await waitFor(() =>
			assert.equal(
				document.querySelector("[data-ssh-settings] [data-error-line]")?.textContent,
				"You may not change this SSH host.",
			),
		);
		await saveUser(page, "anna");
		await waitFor(() =>
			assert.equal(document.querySelector<HTMLButtonElement>("[data-ssh-save-address]")?.disabled, true),
		);
		await waitFor(async () => assert.equal((await stored(of.box)).address.user, "anna", "saved"));
		assert.equal(acts(page).length, 1, "saved once");
		assert.equal((await control("[data-ssh-test-run]")).disabled, true, "no test without the draft");
	});
});

describe("an SSH host's Settings, moving it", () => {
	it("checks a moved Pi's-key host's key alone: its saved sign-in never goes to the new host", async () => {
		const of = await opened({ way: "managed" });
		const { page } = of;
		await drawn(of);
		await page.user.type(await control("[data-ssh-host]"), "x");
		await page.user.tab();
		await waitFor(() => assert.equal(tests(page).length, 1));
		assert.deepEqual(
			tests(page),
			[{ address: { ...UNREACHED, host: `${UNREACHED.host}x` }, hostKeys: [] }],
			"no sign-in tested",
		);
	});

	it("tests a moved password host with no sign-in: the saved password never goes to the new host", async () => {
		const of = await opened();
		const { page } = of;
		await drawn(of);
		const host = await control("[data-ssh-host]");
		await page.user.clear(host);
		await page.user.type(host, OTHER_HOST.host);
		await page.user.tab();
		await control('[data-ssh-test="failed"]');
		await page.loaded();
		await page.user.click(await control("[data-ssh-test-run]"));
		await waitFor(() => assert.equal(tests(page).length, 2, "the fields' own check, then the press's test"));
		assert.deepEqual(tests(page)[1], { address: OTHER_HOST, hostKeys: [] }, "no saved sign-in for a moved host");
	});

	it("checks an unmoved host's key again without its saved sign-in", async () => {
		const of = await opened();
		const { page } = of;
		await drawn(of);
		await page.user.click(await control("[data-ssh-check-again]"));
		await waitFor(() => assert.equal(tests(page).length, 1));
		assert.deepEqual(tests(page), [{ address: UNREACHED, hostKeys: [] }], "the key alone is checked");
	});
});

describe("an SSH host's Settings, a test's result", () => {
	it("goes once a field changes: a result for one address never acts on another", async () => {
		const of = await opened();
		const { page } = of;
		await drawn(of);
		await page.user.click(await control("[data-ssh-test-run]"));
		await waitFor(() => assert.equal(tests(page).length, 1));
		await control('[data-ssh-test="failed"]');
		await page.user.type(await control("[data-ssh-user]"), "a");
		await waitFor(() => assert.ok(document.querySelector("[data-ssh-test]") === null, "the result is gone"));
	});
});

// Opus, ERNDL-1793 round 2: Trust pressed on an earlier run's panel while the automatic check was out was busy behind
// it, its keys marked trusted with no test sent. The check is an action of its own, and a check's start takes the
// earlier result (and its Trust) away.
describe("an SSH host's Settings, the fields' own check", () => {
	it("says Testing while it is out and offers no earlier run's Trust meanwhile", async () => {
		const of = await opened();
		const { page } = of;
		await drawn(of);
		const out = page.calls.hold(SshDraft, "test");
		await page.user.type(await control("[data-ssh-host]"), "x");
		await page.user.tab();
		await out.made;
		await waitFor(() =>
			assert.equal(document.querySelector("[data-ssh-test-run]")?.textContent, "Testing…", "the check shows"),
		);
		assert.ok(document.querySelector("[data-ssh-trust]") === null, "no Trust of an earlier run");
		out.release();
		await control('[data-ssh-test="failed"]');
	});

	// Astra, ERNDL-1793 round 3: the press's refusal always won over the check's, also an older one; and a check's
	// refusal outlived a later press that passed. The newest test's outcome shows.
	it("says the newest test's refusal: a check's after a press's", async () => {
		const of = await opened();
		const { page } = of;
		await drawn(of);
		page.calls.refuse(SshDraft, "test", refusal("manual refusal"));
		await page.user.click(await control("[data-ssh-test-run]"));
		await page.screen.findByText("manual refusal");
		page.calls.refuse(SshDraft, "test", refusal("field refusal"));
		await page.user.type(await control("[data-ssh-host]"), "x");
		await page.user.tab();
		await waitFor(() => assert.equal(tests(page).length, 2));
		await waitFor(() =>
			assert.equal(document.querySelector("[data-ssh-settings] [data-error-line]")?.textContent, "field refusal"),
		);
	});

	it("says nothing of a check's refusal once a later press passed", async () => {
		const of = await opened();
		const { page } = of;
		await drawn(of);
		page.calls.refuse(SshDraft, "test", refusal("field refusal"));
		await page.user.type(await control("[data-ssh-host]"), "x");
		await page.user.tab();
		await page.screen.findByText("field refusal");
		const test = await control("[data-ssh-test-run]");
		await waitFor(() => assert.equal(test.disabled, false));
		await page.loaded();
		await page.user.click(test);
		await waitFor(() => assert.equal(tests(page).length, 2));
		await waitFor(() =>
			assert.ok(document.querySelector("[data-ssh-settings] [data-error-line]") === null, "no refusal"),
		);
	});
});

describe("an SSH host's Settings, its sign-in", () => {
	it("submits only a staged replacement on an unchanged host and cancels without writing", async () => {
		const of = await opened();
		const { page } = of;
		await drawn(of);
		await page.user.click(await control("[data-ssh-sign-in-replace]"));
		await page.user.click(await control('[data-ssh-method="pasted"]'));
		await control("textarea[data-ssh-private-key]");
		assert.equal((await control("[data-ssh-passphrase]")).type, "password");
		assert.ok(document.querySelector('[data-ssh-method="system"]') === null, "owner only");
		await page.user.click(await control("[data-ssh-sign-in-cancel]"));
		await waitFor(() => assert.ok(document.activeElement?.hasAttribute("data-ssh-sign-in-replace")));
		assert.deepEqual(acts(page), []);
		await page.user.click(await control("[data-ssh-sign-in-replace]"));
		assert.equal((await control("[data-ssh-save-sign-in]")).disabled, true);
		assert.equal(document.querySelectorAll('form button[type="submit"]').length, 1);
		const password = await control("[data-ssh-password]");
		assert.equal(password.type, "password");
		await page.user.type(password, "new");
		await page.user.keyboard("{Enter}");
		await waitFor(() => assert.ok(document.activeElement?.hasAttribute("data-ssh-sign-in-replace")));
		const [staged, saved, ...more] = acts(page);
		assert.deepEqual(staged, { method: "stagePassword", args: { password: "new", use: "signIn" } });
		assert.equal(saved?.method, "setSignIn");
		assert.equal((saved?.args as { readonly signIn: { readonly kind: string } }).signIn.kind, "password");
		assert.deepEqual(more, []);
	});

	it("never saves a replacement to the old host while the new address is invalid or untrusted", async () => {
		const of = await opened({ way: "managed" });
		const { page } = of;
		await drawn(of);
		await page.user.click(await control("[data-ssh-sign-in-replace]"));
		await control("[data-ssh-install]");
		await page.loaded();
		await page.user.click(await control('[data-ssh-method="password"]'));
		await page.user.type(await control("[data-ssh-password]"), "new");
		const host = await control("[data-ssh-host]");
		await page.user.clear(host);
		await page.user.tab();
		await page.screen.findByText("Enter a host name or address.");
		assert.ok(document.querySelector("[data-ssh-password]") === null, "replacement discarded");
		assert.equal((await control("[data-ssh-save-address]")).disabled, true);
		await page.user.type(host, OTHER_HOST.host);
		// Leaving Host checks its key; what it finds comes in above the fields.
		await page.user.tab();
		await control('[data-ssh-test="failed"]');
		await page.loaded();
		const port = await control("[data-ssh-port]");
		await page.user.clear(port);
		await page.user.type(port, "65536");
		await page.user.keyboard("{Enter}");
		await page.screen.findByText("Enter a port from 1 to 65535, or leave it empty.");
		assert.equal((await control("[data-ssh-save-address]")).disabled, true);
		await page.user.clear(port);
		await page.screen.findByText("The host changed: test the connection and trust its key before saving.");
		assert.equal((await control("[data-ssh-save-address]")).disabled, true);
		await page.user.keyboard("{Enter}");
		await page.loaded();
		assert.ok(acts(page).every(({ method }) => method === "stageManagedKey" || method === "test"));
	});

	for (const change of ["host", "trust"] as const) {
		it(`discards a replacement if the saved ${change} changes while staging`, async () => {
			const of = await opened();
			const { page, box } = of;
			await drawn(of);
			const at = { box, workspace: page.team };
			const staging = page.calls.hold(SshDraft, "stagePassword");
			if (change === "trust") await page.user.type(await control("[data-ssh-user]"), "a");
			await page.user.click(await control("[data-ssh-sign-in-replace]"));
			await page.user.type(await control("[data-ssh-password]"), "pw");
			await page.user.keyboard("{Enter}");
			await staging.made;
			// The other editor's new host keeps the keys, and their new keys the host: one thing changes for the page.
			if (change === "host") await saveElsewhere(at, { address: OTHER_HOST, hostKeys: [HOST_KEY], password: true });
			else await saveElsewhere(at, { address: UNREACHED, hostKeys: [OTHER_KEY], password: true });
			await control("[data-ssh-sign-in-replace]");
			assert.ok(document.querySelector("[data-ssh-password]") === null);
			if (change === "host") {
				// Even returning to the same address must not revive a superseded save.
				await saveElsewhere(at, { address: UNREACHED, hostKeys: [HOST_KEY], password: true });
				await waitFor(() =>
					assert.equal(document.querySelector<HTMLInputElement>("[data-ssh-host]")?.value, UNREACHED.host),
				);
			}
			staging.release();
			await waitFor(() =>
				assert.equal(document.querySelector<HTMLButtonElement>("[data-ssh-sign-in-replace]")?.disabled, false),
			);
			await page.loaded();
			assert.deepEqual(
				acts(page).map(({ method }) => method),
				["stagePassword"],
			);
			await page.user.click(await control("[data-ssh-sign-in-replace]"));
			assert.equal((await control("[data-ssh-password]")).value, "");
		});
	}

	it("does not test a staged replacement after another editor changes the port", async () => {
		const of = await opened();
		const { page, box } = of;
		await drawn(of);
		await page.user.click(await control("[data-ssh-sign-in-replace]"));
		await page.user.type(await control("[data-ssh-password]"), "pw");
		const staging = page.calls.hold(SshDraft, "stagePassword");
		await page.user.click(await control("[data-ssh-test-run]"));
		await staging.made;
		await saveElsewhere(
			{ box, workspace: page.team },
			{ address: { ...UNREACHED, port: 2 }, hostKeys: [HOST_KEY], password: true },
		);
		await control("[data-ssh-sign-in-replace]");
		staging.release();
		await waitFor(() =>
			assert.equal(document.querySelector<HTMLButtonElement>("[data-ssh-test-run]")?.disabled, false),
		);
		await page.loaded();
		assert.deepEqual(tests(page), []);
	});

	it("does not steal focus when a replacement succeeds after focus moved on", async () => {
		const of = await opened();
		const { page } = of;
		page.render(
			<>
				<Settings of={of} />
				<button type="button">Elsewhere</button>
			</>,
		);
		await control("[data-ssh-settings]");
		await page.loaded();
		await page.user.click(await control("[data-ssh-sign-in-replace]"));
		await page.user.type(await control("[data-ssh-password]"), "pw");
		const saving = page.calls.hold(SshHost, "setSignIn");
		await page.user.click(await control("[data-ssh-save-sign-in]"));
		await saving.made;
		const elsewhere = await page.screen.findByText("Elsewhere");
		elsewhere.focus();
		saving.release();
		await control("[data-ssh-sign-in-replace]");
		await page.loaded();
		assert.ok(document.activeElement === elsewhere);
	});

	it("Replace key on a Pi's-key host stages Pi's key at once, so its public key shows", async () => {
		const of = await opened({ way: "managed" });
		const { page, publicKey } = of;
		await drawn(of);
		await page.user.click(await control("[data-ssh-sign-in-replace]"));
		await waitFor(() => assert.ok(acts(page).some(({ method }) => method === "stageManagedKey")));
		await waitFor(() => {
			const shown = document.querySelector("[data-ssh-sign-in-section] [data-ssh-public-key]")?.textContent ?? "";
			assert.match(shown, /^ssh-ed25519 /);
			assert.notEqual(shown, publicKey, "a new key");
		});
		await page.user.click(await control("[data-ssh-install]"));
		const password = await control("[data-ssh-install-password]");
		assert.equal(password.type, "password");
		await page.user.type(password, "new");
		await control("[data-ssh-install-at-test]");
		assert.equal((await control("[data-ssh-save-sign-in]")).disabled, true, "test before installing");
	});
});

describe("an SSH host's Settings, its address", () => {
	it("follows another editor's change while nothing is typed", async () => {
		const of = await opened();
		const { page, box } = of;
		await drawn(of);
		await waitFor(async () => assert.equal((await control("[data-ssh-host]")).value, UNREACHED.host));
		await saveElsewhere({ box, workspace: page.team }, { address: { ...UNREACHED, user: "root" } });
		await waitFor(async () => assert.equal((await control("[data-ssh-user]")).value, "root"));
		assert.equal((await control("[data-ssh-save-address]")).disabled, true, "nothing to save");
	});

	it("shows the trusted key's fingerprint from its list", async () => {
		const of = await opened();
		of.page.render(<Settings of={of} />);
		await control(`[data-ssh-trusted="${of.fingerprint}"]`);
	});
});

/** Another address nothing answers at. */
const OTHER_HOST = { host: "127.0.0.2", port: 1 } as const;
