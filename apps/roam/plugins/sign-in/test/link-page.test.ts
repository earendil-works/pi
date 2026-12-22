// The sign-in links' page (`link-page.ts`) in a browser, on a phone and a desktop: an invite link (its token in the
// fragment, or in the path) opened by a browser signed in as no one asks "Your name", offering the inviter's note, in
// the brand's look (its stylesheets load, the field and the button at least 48 px high); the name typed joins as a new person of that name, signed in, at the
// workspace; the link used up, the page says so; each refusal worded by its reason (no such link, a place gone).
// A refused link (an owner link or an invite) in a browser still signed in says so too, naming the person (as text)
// and Pi's own address for next time, with a Continue to Pi link (a phone's touch target) that opens Pi on that
// sign-in; a browser signed in as no one, or whose sign-in ended, sees only the refusal.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	INVITE_PATH,
	SIGN_IN_STORAGE,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ServerCommands } from "@earendil-works/pi-roam/v1/server";
import {
	BROWSER_SKIP,
	Browser,
	DESKTOP,
	ids,
	owner as machineOwner,
	PHONE,
	Place,
	TEST_PLACES,
	type TestServer,
	testServer,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { SignIns } from "../contract.server.ts";
import { signInOf } from "../contract.ts";

let server: TestServer;
let browser: Browser;

beforeEach(async () => {
	server = await testServer({ plugins: [TEST_PLACES] }, context);
	browser = await Browser.start();
});

afterEach(async () => {
	try {
		await browser.close();
	} finally {
		await server.close(context);
	}
});

/** Family under Pi and a one-use member link into it made by the owner, noted "for Leo". */
async function invited(): Promise<{ readonly pi: WorkspaceId; readonly family: WorkspaceId; readonly link: string }> {
	return server.host.root(async (ctx) => {
		const store = await thingsStore(server.host, ctx);
		const pi = store.pi;
		const owner = (await machineOwner(server, ctx)).person;
		const by = { kind: "person", person: owner } as const;
		const family = await store.makeWorkspace({ kind: Place.name, workspace: pi, name: "Family", input: {}, by }, ctx);
		const { link } = await store.createInvite({ workspace: family, note: "for Leo", role: "editor", by }, ctx);
		return { pi, family, link };
	}, context);
}

/** Whether the element `selector` matches is drawn: visible, not transparent. */
const drawn = (selector: string) =>
	`document.querySelector(${JSON.stringify(selector)})` +
	"?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) === true";

/** A fresh owner link, as `pi-roam owner-link` makes it. */
const ownerLink = async () =>
	(await (await server.host.registry(ServerCommands, context)).value.get("owner-link")!.run(context)) as string;

/** The sign-in token the browser keeps, or `null`. */
const kept = () => browser.evaluate<string | null>(`localStorage.getItem(${JSON.stringify(SIGN_IN_STORAGE)})`);

/** Opens owner link `link` and waits until it signed in: the sign-in the browser keeps then. */
async function signInWith(link: string): Promise<string> {
	await browser.open(link);
	await browser.wait(`location.pathname === "/" && localStorage.getItem(${JSON.stringify(SIGN_IN_STORAGE)}) !== null`);
	return (await kept())!;
}

/** Opens `link` again in a new document (the same path and fragment would not load the page again). */
async function reopen(link: string): Promise<void> {
	await browser.open(`http://127.0.0.1:${server.port}/_pi-roam/signed-in`);
	await browser.open(link);
}

/** Whether the page shows `refusal`, then that the browser is signed in as `name`, Pi's address, and Continue to Pi. */
const stillSignedIn = (refusal: string, name: string) =>
	`document.getElementById("status")?.textContent === ${JSON.stringify(refusal)} && ${drawn("#still")} && ` +
	`document.getElementById("still").textContent.includes(${JSON.stringify(`You're already signed in as ${name}.`)}) && ` +
	`document.getElementById("still").textContent.includes(${JSON.stringify(`Next time, open Pi at 127.0.0.1:${server.port}: this browser stays signed in.`)}) && ` +
	`document.getElementById("address").getAttribute("href") === "/" && ` +
	`document.getElementById("who").textContent === ${JSON.stringify(name)} && ${drawn("#open")}`;

const USED_UP = "This link was already used or has expired. Get a new one to sign in.";
const INVALID = "This link was already used or isn't a valid invite link. Ask whoever sent it for a new one.";

/** Whether the page shows `refusal` and nothing of a sign-in. */
const refusedOnly = (refusal: string) =>
	`document.getElementById("status")?.textContent === ${JSON.stringify(refusal)} && ` +
	`document.getElementById("still").hidden`;

describe("a refused owner link's page", { skip: BROWSER_SKIP }, () => {
	for (const [form, viewport] of [
		["phone", PHONE],
		["desktop", DESKTOP],
	] as const) {
		it(`says the browser is signed in and where Pi is, and Continue to Pi opens Pi on that sign-in (${form})`, async () => {
			await browser.size(viewport);
			const link = await ownerLink();
			const signedIn = await signInWith(link);
			const name = await server.host.root(async (ctx) => (await machineOwner(server, ctx)).name, context);
			await reopen(link);
			await browser.wait(stillSignedIn(USED_UP, name));
			const height = await browser.evaluate<number>(
				`document.getElementById("open").getBoundingClientRect().height`,
			);
			assert.ok(height >= 48, `Continue to Pi: ${height}`);
			await browser.click("#open");
			await browser.wait(`location.pathname === "/" && document.getElementById("still") === null`);
			assert.equal(await kept(), signedIn, "the same sign-in, kept");
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(server.errors, []);
		});

		it(`says to try again, not "used up", when the request fails (${form})`, async () => {
			await browser.size(viewport);
			// The network fails every request the page makes from its next document on.
			await browser.call("Page.addScriptToEvaluateOnNewDocument", {
				source: "window.fetch = () => Promise.reject(new TypeError('Failed to fetch'));",
			});
			await browser.open(await ownerLink());
			await browser.wait(refusedOnly("Something went wrong. Reload the page to try again."));
		});

		it(`shows the name as text, never as markup (${form})`, async () => {
			await browser.size(viewport);
			await signInWith(await ownerLink());
			const markup = "<img src=x onerror=alert(1)>";
			await server.host.root(async (ctx) => {
				const store = await thingsStore(server.host, ctx);
				await store.renamePerson({ person: (await machineOwner(server, ctx)).person, name: markup }, ctx);
			}, context);
			await reopen(`http://127.0.0.1:${server.port}/_pi-roam/sign-in/owner/#wrong`);
			await browser.wait(stillSignedIn(USED_UP, markup));
			assert.equal(
				await browser.evaluate(`document.querySelector("#who img") === null`),
				true,
				"the name is text, not markup",
			);
			assert.deepEqual(browser.errors, []);
		});

		it(`shows only the refusal once the sign-in kept ended, or with none kept (${form})`, async () => {
			await browser.size(viewport);
			const link = await ownerLink();
			const signedIn = await signInWith(link);
			await server.host.root(async (ctx) => {
				const owner = (await machineOwner(server, ctx)).person;
				await (await ctx.get(SignIns, {})).revoke({ person: owner, signIn: signInOf(signedIn)! }, ctx);
			}, context);
			// Kept again: the page at `/` forgets a sign-in the server refuses.
			await browser.open(`http://127.0.0.1:${server.port}/_pi-roam/signed-in`);
			await browser.evaluate(
				`localStorage.setItem(${JSON.stringify(SIGN_IN_STORAGE)}, ${JSON.stringify(signedIn)})`,
			);
			await browser.open(link);
			await browser.wait(refusedOnly(USED_UP));
			await browser.evaluate("localStorage.clear()");
			await reopen(link);
			await browser.wait(refusedOnly(USED_UP));
			assert.deepEqual(browser.errors, []);
		});
	}
});

describe("an invite link's page", { skip: BROWSER_SKIP }, () => {
	for (const [form, viewport] of [
		["phone", PHONE],
		["desktop", DESKTOP],
	] as const) {
		it(`asks a newcomer their name, offering the note, then joins as them (${form})`, async () => {
			const { pi, family, link } = await invited();
			await browser.size(viewport);
			// The phone's link carries the token in the fragment, the desktop's in the path (a link through a relay).
			const url = `http://127.0.0.1:${server.port}${INVITE_PATH}${form === "phone" ? "#" : ""}${link}`;
			await browser.open(url);
			await browser.wait(`${drawn("#join")} && document.getElementById("name").value === "for Leo"`);
			assert.equal(await browser.evaluate("location.pathname + location.hash"), INVITE_PATH, "the token dropped");
			assert.equal(await browser.evaluate(`document.getElementById("status").hidden`), true);
			// The brand's look: its tokens load, the page's UI font, and the touch targets are a phone's.
			assert.equal(
				await browser.evaluate(
					`getComputedStyle(document.body).getPropertyValue("--semantic-color-background-canvas").trim() !== ""`,
				),
				true,
			);
			assert.match(
				await browser.evaluate<string>(`getComputedStyle(document.querySelector("label")).fontFamily`),
				/^"Niphra Sans"/,
			);
			for (const target of ["#name", "#join button"]) {
				const height = await browser.evaluate<number>(
					`document.querySelector(${JSON.stringify(target)}).getBoundingClientRect().height`,
				);
				assert.ok(height >= 48, `${target}: ${height}`);
			}
			await browser.click("#name");
			await browser.evaluate(`document.getElementById("name").select()`);
			await browser.call("Input.insertText", { text: "Leonardo" });
			await browser.click("#join button");
			await browser.wait(`location.pathname === "/w/${pi}/${family}"`);
			const people = await (await thingsStore(server.host, context)).persons(context);
			assert.equal(people.length, 2, "the owner and the newcomer");
			assert.ok(
				people.some((row) => row.name === "Leonardo"),
				"named as they typed",
			);
			// The link was for one use: opened again, the page says it is used up, and that Leonardo is still signed in.
			await browser.open(url);
			await browser.wait(stillSignedIn(INVALID, "Leonardo"));
			assert.equal(await browser.evaluate(`document.getElementById("join").hidden`), true);
			await browser.click("#open");
			await browser.wait(`location.pathname === "/" && document.getElementById("still") === null`);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(server.errors, []);
		});

		it(`words a refusal by its reason: a link that isn't one, a place gone (${form})`, async () => {
			await invited();
			await browser.size(viewport);
			await browser.open(`http://127.0.0.1:${server.port}${INVITE_PATH}#nope.nope`);
			await browser.wait(refusedOnly(INVALID));
			assert.equal(await browser.evaluate(drawn("#status")), true, "the refusal is shown");
			assert.equal(await browser.evaluate(`document.getElementById("join").hidden`), true);
			// A link into a workspace out of the tree (archived).
			const gone = await server.host.root(async (ctx) => {
				const store = await thingsStore(server.host, ctx);
				const by = { kind: "person", person: (await machineOwner(server, ctx)).person } as const;
				const pi = (await store.children(ids.workspace(""), ctx))[0]!.workspace;
				const club = await store.makeWorkspace(
					{ kind: Place.name, workspace: pi, name: "Club", input: {}, by },
					ctx,
				);
				const { link } = await store.createInvite({ workspace: club, role: "editor", by }, ctx);
				await store.setArchived({ parent: pi, workspace: club, archived: true }, ctx);
				return link;
			}, context);
			await browser.open(`http://127.0.0.1:${server.port}/_pi-roam/signed-in`);
			await browser.open(`http://127.0.0.1:${server.port}${INVITE_PATH}#${gone}`);
			await browser.wait(
				`document.getElementById("status")?.textContent === "The place this link leads to no longer exists."`,
			);
			assert.deepEqual(browser.errors, []);
		});
	}
});
