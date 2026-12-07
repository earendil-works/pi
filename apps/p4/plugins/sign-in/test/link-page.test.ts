// The sign-in links' page (`link-page.ts`) in a browser, on a phone and a desktop: an invite link opened by a browser
// signed in as no one asks "Your name", offering the inviter's note, in the brand's look (its stylesheets load, the
// field and the button at least 48 px high); the name typed joins as a new person of that name, signed in, at the
// workspace; the link used up, the page says so; each refusal worded by its reason (Guests taken out, no such link).
// An owner link opened again by the browser it signed in opens Pi, the browser's sign-in kept (its page sends it);
// opened in a browser signed in as no one, the page says the link is used up.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, SIGN_IN_STORAGE, type WorkspaceId } from "@earendil-works/p4/v1";
import { ServerCommands } from "@earendil-works/p4/v1/server";
import { BROWSER_SKIP, Browser, DESKTOP, ids, PHONE, type TestServer, testServer } from "@earendil-works/p4/v1/testing";
import { INVITE_PATH, ThingsStore } from "../../things/contract.server.ts";
import { SignIns } from "../contract.server.ts";

let server: TestServer;
let browser: Browser;

beforeEach(async () => {
	server = await testServer({}, context);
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
		const store = await ctx.get(ThingsStore, {});
		const pi = (await store.workspaces.children.page({ parent: ids.workspace("") }, 1, ctx)).items[0]!.workspace;
		const owner = (await store.machineOwner({}, ctx)).person;
		const by = { kind: "person", person: owner } as const;
		const family = await store.makeWorkspace(
			{ kind: ids.kind("p4.things.plain"), workspace: pi, name: "Family", input: {}, by },
			ctx,
		);
		const link = await store.createInvite({ workspace: family, note: "for Leo", role: "member", by }, ctx);
		return { pi, family, link };
	}, context);
}

/** Whether the element `selector` matches is drawn: visible, not transparent. */
const drawn = (selector: string) =>
	`document.querySelector(${JSON.stringify(selector)})` +
	"?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) === true";

/** A fresh owner link, as `p4 owner-link` makes it. */
const ownerLink = async () =>
	(await (await server.host.registry(ServerCommands, context)).value.get("owner-link")!.run(context)) as string;

/** The sign-in token the browser keeps, or `null`. */
const kept = () => browser.evaluate<string | null>(`localStorage.getItem(${JSON.stringify(SIGN_IN_STORAGE)})`);

describe("the owner link's page", { skip: BROWSER_SKIP }, () => {
	for (const [form, viewport] of [
		["phone", PHONE],
		["desktop", DESKTOP],
	] as const) {
		it(`opens Pi again for the browser it signed in, keeping its sign-in; signed out, says it is used up (${form})`, async () => {
			await browser.size(viewport);
			const link = await ownerLink();
			await browser.open(link);
			await browser.wait(
				`location.pathname === "/" && localStorage.getItem(${JSON.stringify(SIGN_IN_STORAGE)}) !== null`,
			);
			const signedIn = await kept();
			// Another document first: the same path with the same fragment would not load the page again.
			await browser.open(`http://127.0.0.1:${server.port}/_p4/signed-in`);
			await browser.open(link);
			await browser.wait(`location.pathname === "/"`);
			assert.equal(await kept(), signedIn, "the same sign-in, kept");
			const signIns = await server.host.root(
				async (ctx) => (await ctx.get(SignIns, {})).rows.all.page({}, 10, ctx),
				context,
			);
			assert.equal(signIns.items.length, 1, "no new sign-in");
			// Signed out, the used link is refused.
			await browser.evaluate(`localStorage.clear()`);
			await browser.open(`http://127.0.0.1:${server.port}/_p4/signed-in`);
			await browser.open(link);
			await browser.wait(`document.getElementById("status")?.textContent === "This link is used up or expired."`);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(server.errors, []);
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
			const url = `http://127.0.0.1:${server.port}${INVITE_PATH}#${link}`;
			await browser.open(url);
			await browser.wait(`${drawn("#join")} && document.getElementById("name").value === "for Leo"`);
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
				/^"Inter Variable"/,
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
			const people = await server.host.root(
				async (ctx) => (await ctx.get(ThingsStore, {})).persons.all.page({}, 10, ctx),
				context,
			);
			assert.equal(people.items.length, 2, "the owner and the newcomer");
			assert.ok(
				people.items.some((row) => row.name === "Leonardo"),
				"named as they typed",
			);
			// The link was for one use: opened again, the page says it is used up.
			await browser.open(url);
			await browser.wait(
				`document.getElementById("status")?.textContent === "This link is used up or isn't a valid invite link."`,
			);
			assert.equal(await browser.evaluate(`document.getElementById("join").hidden`), true);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(server.errors, []);
		});

		it(`words a refusal by its reason: Guests taken out, a link that isn't one, a place gone (${form})`, async () => {
			const { family } = await invited();
			// A first guest makes the Guests group; a second link made before it is taken out.
			const second = await server.host.root(async (ctx) => {
				const store = await ctx.get(ThingsStore, {});
				const by = { kind: "person", person: (await store.machineOwner({}, ctx)).person } as const;
				const links = [
					await store.createInvite({ workspace: family, role: "guest", by }, ctx),
					await store.createInvite({ workspace: family, role: "guest", by }, ctx),
				];
				await store.redeemInvite({ link: links[0]!, name: "Kim" }, ctx);
				const guests = (await store.groups.all.page({}, 100, ctx)).items.find((group) => group.outside)!;
				await store.removeParty({ workspace: family, party: { kind: "group", group: guests.group } }, ctx);
				return links[1]!;
			}, context);
			await browser.size(viewport);
			await browser.open(`http://127.0.0.1:${server.port}${INVITE_PATH}#${second}`);
			await browser.wait(
				`document.getElementById("status")?.textContent.startsWith("Guests have been taken out of this place")`,
			);
			assert.equal(await browser.evaluate(drawn("#status")), true, "the refusal is shown");
			assert.equal(await browser.evaluate(`document.getElementById("join").hidden`), true);
			// Another document first: the same path with a new fragment would not load the page again.
			await browser.open(`http://127.0.0.1:${server.port}/_p4/signed-in`);
			await browser.open(`http://127.0.0.1:${server.port}${INVITE_PATH}#nope.nope`);
			await browser.wait(
				`document.getElementById("status")?.textContent === "This link is used up or isn't a valid invite link."`,
			);
			// A link into a workspace out of the tree (archived).
			const gone = await server.host.root(async (ctx) => {
				const store = await ctx.get(ThingsStore, {});
				const by = { kind: "person", person: (await store.machineOwner({}, ctx)).person } as const;
				const pi = (await store.workspaces.children.page({ parent: ids.workspace("") }, 1, ctx)).items[0]!
					.workspace;
				const club = await store.makeWorkspace(
					{ kind: ids.kind("p4.things.plain"), workspace: pi, name: "Club", input: {}, by },
					ctx,
				);
				const link = await store.createInvite({ workspace: club, role: "member", by }, ctx);
				await store.setArchived({ parent: pi, workspace: club, archived: true }, ctx);
				return link;
			}, context);
			await browser.open(`http://127.0.0.1:${server.port}/_p4/signed-in`);
			await browser.open(`http://127.0.0.1:${server.port}${INVITE_PATH}#${gone}`);
			await browser.wait(
				`document.getElementById("status")?.textContent === "The place this link leads to is gone."`,
			);
			assert.deepEqual(browser.errors, []);
		});
	}
});
