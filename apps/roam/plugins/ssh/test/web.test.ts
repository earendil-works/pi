// The ssh plugin's page side (`web.tsx`, `ssh-host-make.tsx`, `ssh-host-settings.tsx`, the fields and the test panel)
// in a browser on the real store. Making a host against a disposable sshd, at the phone's and the desktop's widths:
// Host, Port, User; the name follows `user@host` until edited; a pasted key; Test connection shows the steps live, the
// new host key waits for Trust, then every step passes and Make makes the host. Settings at a phone's width: Anna, an
// Editor, sees the status line, the Connection, Sign-in (Pi's key with its public key) and Host key sections, and saves
// the user she adds (Save only once something changed), stored, the one server error the unreachable host's terminals
// list reports taken out; read only (seen from a place below), the same as words with nothing to press; Anna as a
// Participant (Use only) sees nothing of it. The sections, the save and the read-only face at a desktop's width:
// `ssh-host-settings.test.tsx` (ERNDL-1768). At a desktop's width, a password host moved to a real sshd: Trust drops the
// password typed before it, and Save sends the new one with the address and its key, in one write. Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN` (the make and
// the move also without an sshd).

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir, userInfo } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import { Secrets, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import {
	BROWSER_SKIP,
	DESKTOP,
	ids,
	type PageWorld,
	PHONE,
	pageWorld,
	SHOTS,
} from "@earendil-works/pi-roam/v1/testing";
import { LOOKS, recordFrames, THINGS_PROBE } from "../../../test/page-tools.ts";
import { eventually } from "../../../test/until.ts";
import { SshAccess } from "../access.ts";
import { SshHost, type SshHostId } from "../contract.ts";
import { SshStore } from "../store.ts";
import { SSHD_SKIP, startSshd } from "./sshd.ts";

/** A host key as a make hands it over. */
const HOST_KEY = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIMJisdjhOE8uazpIcQL5GaHK6ZUG4lN3O0mlesuTlkOQ";

/** The page's person, as the make's maker. */
function personOf(w: PageWorld) {
	if (w.party.kind !== "person") throw new Error("the page's party is a person");
	return w.party.person;
}

/** Makes the SSH host "Build box" in `w`'s team as the page's person, with Pi's key staged for them. */
function buildBox(w: PageWorld): Promise<SshHostId> {
	return w.page.server.host.root(async (ctx) => {
		const person = personOf(w);
		const draft = { workspace: w.team, machine: "" as const };
		const staged = await (await ctx.get(SshAccess, {})).stageManagedKey({ person, draft }, ctx);
		const things = await ctx.get(Things, {});
		const input = {
			address: { host: "build.example" },
			hostKeys: [HOST_KEY],
			signIn: { kind: "managed" as const, handle: staged.handle },
		};
		const by = { kind: "person", person } as const;
		return (await makeThing(things, SshHost, { workspace: w.team, name: "Build box", input, by }, ctx)).thing;
	}, context);
}

/** Makes the SSH host "Build box" in `w`'s team as the page's person, signing in by a password, where nothing listens. */
function passwordBox(w: PageWorld): Promise<SshHostId> {
	return w.page.server.host.root(async (ctx) => {
		const person = personOf(w);
		const draft = { workspace: w.team, machine: "" as const };
		const access = await ctx.get(SshAccess, {});
		const handle = await access.stagePassword({ person, draft, use: "signIn", password: "before" }, ctx);
		const input = {
			address: { host: "127.0.0.1", port: 1 },
			hostKeys: [HOST_KEY],
			signIn: { kind: "password" as const, handle },
		};
		const by = { kind: "person", person } as const;
		const things = await ctx.get(Things, {});
		return (await makeThing(things, SshHost, { workspace: w.team, name: "Build box", input, by }, ctx)).thing;
	}, context);
}

/** The password SSH host `box` signs in with, as the vault holds it. */
async function passwordOf(w: PageWorld, box: SshHostId): Promise<string> {
	const signIn = (await stored(w, box))?.signIn;
	if (signIn?.kind !== "password") throw new Error("the host signs in by no password");
	return w.page.server.host.root(
		async (ctx) =>
			withSecret(
				await ctx.get(Secrets, {}),
				{ thing: box, token: signIn.token },
				(bytes) => Buffer.from(bytes).toString("utf8"),
				ctx,
			),
		context,
	);
}

/** SSH host `box`'s stored data in `w`'s store now. */
async function stored(w: PageWorld, box: SshHostId) {
	return (await w.page.server.host.get(SshStore, {}, context)).hosts.get(box, context);
}

/** Whether `selector`'s element is drawn and visible on `w`'s page. */
function visible(w: PageWorld, selector: string): Promise<boolean> {
	return w.page.browser.evaluate(
		`document.querySelector(${JSON.stringify(selector)})?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) === true`,
	);
}

describe("making an SSH host", { skip: BROWSER_SKIP === false ? SSHD_SKIP : BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const look = viewport.phone ? "phone" : "desktop";
		it(`tests the connection live, trusts the new key, and makes the host named user@host (${look})`, async () => {
			const sshd = await startSshd();
			const dir = await mkdtemp(join(tmpdir(), "pi-roam-ssh-web-"));
			const w = await pageWorld({ plugins: [THINGS_PROBE], viewport });
			try {
				execFileSync("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-f", join(dir, "key")]);
				const key = execFileSync("cat", [join(dir, "key")], { encoding: "utf8" });
				await sshd.authorize(execFileSync("cat", [join(dir, "key.pub")], { encoding: "utf8" }));
				const user = userInfo().username;
				await w.probe("add");
				// Under Machines with the other machine kinds: found by its name, once the sheet is still.
				await w.shows("[data-things-make-choices]");
				await w.page.browser.settled("[data-things-add-query]");
				await w.page.browser.type("[data-things-add-query]", "SSH");
				await w.page.browser.click(`[data-things-make="${SshHost.name}"]`);
				await w.shows("[data-ssh-make] [data-ssh-public-key]");
				await w.page.browser.type("[data-ssh-host]", "127.0.0.1");
				await w.page.browser.type("[data-ssh-port]", String(sshd.port));
				await w.page.browser.type("[data-ssh-user]", user);
				await w.page.browser.wait(
					`document.querySelector("[data-things-make-name-open]")?.textContent === ${JSON.stringify(`${user}@127.0.0.1`)}`,
				);
				await w.page.browser.click(`[data-ssh-method="pasted"]`);
				await w.shows("[data-ssh-private-key]");
				await w.page.browser.type("[data-ssh-private-key]", key);
				// Below the fold: the click scrolls it to the nearest edge, which the sheet's scroll padding keeps above the
				// step's foot (Make) standing over the sheet's bottom.
				await w.page.browser.click("[data-ssh-test-run]");
				// Its run shown first (the button held until it started): the Trust of the run the fields started when they
				// settled would trust keys for a test the panel then leaves.
				await w.page.browser.wait(`document.querySelector("[data-ssh-test-run]")?.disabled === false`);
				await w.shows(`[data-ssh-trust="new"]`);
				assert.ok(await visible(w, `[data-ssh-trust="new"]`), "Trust is offered for the new key");
				await w.page.browser.click(`[data-ssh-trust="new"]`);
				await w.shows(`[data-ssh-test="passed"]`);
				await w.page.browser.wait(
					`document.querySelector("[data-ssh-step='pi']")?.dataset.sshStepStatus === "passed"`,
				);
				await w.page.browser.screenshot(join(SHOTS, `ssh-host-make-${look}.png`));
				await w.page.browser.click("[data-things-make-go]");
				const maker = { kind: "person", person: personOf(w) } as const;
				const made = await eventually(
					() => w.store(async (store, ctx) => (await store.madeBy(maker, SshHost.name, ctx))[0]),
					(row) => row !== undefined,
				);
				assert.equal(made?.name, `${user}@127.0.0.1`, "named user@host");
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
				await sshd.close();
				await rm(dir, { recursive: true, force: true });
			}
		});
	}
});

describe("an SSH host's Settings, moving it", { skip: BROWSER_SKIP === false ? SSHD_SKIP : BROWSER_SKIP }, () => {
	it("saves a moved password host's new password with the Connection alone", async () => {
		const sshd = await startSshd();
		const w = await pageWorld({ plugins: [THINGS_PROBE], viewport: DESKTOP });
		const { browser } = w.page;
		/** Whether `selector`'s control can be pressed. */
		const enabled = (selector: string) =>
			browser.wait(`document.querySelector(${JSON.stringify(selector)})?.disabled === false`);
		/**
		 * The page's calls that stage a sign-in's password: a frame names its method by a number and carries its arguments
		 * as text, and this method's alone say what the password is for.
		 */
		const staged = () =>
			browser.evaluate<number>(
				`window.sentFrames.filter((frame) => new TextDecoder().decode(new Uint8Array(frame)).includes('"use":"signIn"')).length`,
			);
		try {
			await recordFrames(w.page);
			const box = await passwordBox(w);
			await w.probe("settings-thing", { t: box });
			await w.shows("[data-ssh-settings] [data-ssh-port]");
			// Nothing listens at the saved address: its problem comes in above the fields, once.
			await w.shows("[data-ssh-settings] [data-ssh-details-toggle]");
			await browser.click("[data-ssh-port]");
			await browser.evaluate(`document.querySelector("[data-ssh-port]").select()`);
			await browser.call("Input.insertText", { text: String(sshd.port) });
			// Leaving Port checks the key the new host presents.
			await browser.click("[data-ssh-user]");
			await w.shows('[data-ssh-trust="new"]');
			await enabled("[data-ssh-sign-in-replace]");
			await browser.click("[data-ssh-sign-in-replace]");
			await browser.type("[data-ssh-password]", "before trust");
			// Checking again gets a fresh run. Trust must discard a password entered for the previous keys.
			// The result went with the sign-in being replaced: the next Trust is the fresh run's.
			await w.gone("[data-ssh-trust]");
			await browser.click("[data-ssh-check-again]");
			await w.shows('[data-ssh-trust="new"]');
			await enabled("[data-ssh-trust]");
			await browser.click('[data-ssh-trust="new"]');
			await w.shows('[data-ssh-test="checked"]');
			assert.equal(await browser.evaluate(`document.querySelector("[data-ssh-password]").value`), "");
			assert.ok(await w.gone("[data-ssh-save-sign-in]"), "one Save: the Connection's");
			assert.equal(await browser.evaluate(`document.querySelector("[data-ssh-save-address]").disabled`), true);
			assert.equal(await staged(), 0, "no password staged before Save");
			assert.equal((await stored(w, box))?.revision, 1, "nothing saved before Save");
			await enabled("[data-ssh-password]");
			await browser.type("[data-ssh-password]", "new");
			await browser.enter();
			const saved = await eventually(
				() => stored(w, box),
				(row) => row?.address.port === sshd.port,
			);
			assert.deepEqual(saved?.address, { host: "127.0.0.1", port: sshd.port });
			assert.deepEqual(saved?.hostKeys, [sshd.hostKey], "the key trusted");
			assert.equal(saved?.revision, 2, "one save: the address, its key and its sign-in together");
			assert.equal(await passwordOf(w, box), "new", "the password typed after Trust");
			assert.equal(await staged(), 1, "that one alone was staged");
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
			await sshd.close();
		}
	});
});

describe("an SSH host's Settings", { skip: BROWSER_SKIP }, () => {
	it("shows Anna, an Editor, its sections, and saves the user she adds (phone)", async () => {
		const w = await pageWorld({ plugins: [THINGS_PROBE], viewport: PHONE });
		try {
			const box = await buildBox(w);
			await w.probe("settings-thing", { t: box });
			await w.shows("[data-ssh-settings] [data-ssh-host]");
			for (const section of [
				"[data-ssh-status]",
				"[data-ssh-connection]",
				"[data-ssh-sign-in-section]",
				"[data-ssh-host-key]",
			])
				assert.ok(await visible(w, section), section);
			assert.equal(
				await w.page.browser.evaluate(`document.querySelector("[data-ssh-host]").value`),
				"build.example",
			);
			const signIn = (await stored(w, box))?.signIn;
			assert.equal(
				await w.page.browser.evaluate(`document.querySelector("[data-ssh-public-key]")?.textContent`),
				signIn?.kind === "managed" ? signIn.publicKey : "",
			);
			assert.equal(
				await w.page.browser.evaluate(`document.querySelector("[data-ssh-save-address]").disabled`),
				true,
				"Save waits for a change",
			);
			// build.example can't be reached: the server's attempt fails some time after the page shows, and the status
			// line's problem with its Details comes in above the Connection, moving Save down. Wait for it, so a click
			// aimed at Save lands on it (testing.md rule 2, "Click what is drawn for good").
			await w.shows("[data-ssh-settings] [data-ssh-details-toggle]");
			await w.page.browser.type("[data-ssh-user]", "root");
			await w.page.browser.click("[data-ssh-save-address]");
			await eventually(
				() => stored(w, box),
				(row) => row?.address.user === "root",
			);
			assert.deepEqual(w.page.browser.errors, []);
			// The Settings end with the machine's terminals (the terminals plugin's part), which read build.example: it
			// can't be reached, and the list's source failing is the server's to report, once: the one error this case
			// expects.
			const errors = w.page.server.errors as unknown[];
			const at = await eventually(
				() =>
					w.page.server.errors.findIndex(
						(error) =>
							error.kind === "host" &&
							error.error.kind === "follow_failed" &&
							error.error.object.startsWith("pi.terminals.kept-rows"),
					),
				(index) => index >= 0,
			);
			errors.splice(at, 1);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	it("shows Anna, an Editor, its state read only, nothing to press (phone)", async () => {
		const w = await pageWorld({ plugins: [THINGS_PROBE], viewport: PHONE });
		try {
			const box = await buildBox(w);
			await w.probe("settings-part-read-only", { t: box });
			await w.shows('[data-ssh-settings="read"] [data-ssh-trusted]');
			for (const section of [
				"[data-ssh-status]",
				"[data-ssh-connection]",
				"[data-ssh-sign-in-section]",
				"[data-ssh-host-key]",
			])
				assert.ok(await visible(w, section), section);
			assert.equal(await w.page.browser.text("[data-ssh-address-host]"), "Host: build.example");
			const signIn = (await stored(w, box))?.signIn;
			assert.equal(
				await w.page.browser.evaluate(`document.querySelector("[data-ssh-public-key]")?.textContent`),
				signIn?.kind === "managed" ? signIn.publicKey : "",
			);
			for (const absent of [
				"[data-ssh-host]",
				"[data-ssh-test-run]",
				"[data-ssh-save-address]",
				"[data-ssh-sign-in-replace]",
				"[data-ssh-check-again]",
			])
				assert.equal(await w.gone(absent), true, absent);
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("shows Anna as a Participant, with Use only, nothing of it", async () => {
		const w = await pageWorld({ plugins: [THINGS_PROBE], ...LOOKS[0]!, as: "participant" });
		try {
			const box = await w.page.server.host.root(async (ctx) => {
				const things = await ctx.get(Things, {});
				const by = { kind: "plugin", plugin: ids.plugin("test.maker") } as const;
				const input = {
					address: { host: "build.example" },
					hostKeys: [HOST_KEY],
					signIn: { kind: "system" as const },
				};
				return (await makeThing(things, SshHost, { workspace: w.team, name: "Build box", input, by }, ctx)).thing;
			}, context);
			await w.probe("settings-thing", { t: box });
			await w.shows("[data-things-settings]");
			assert.ok(await w.gone("[data-ssh-settings]"));
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});
});
