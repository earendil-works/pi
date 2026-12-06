// The person page (`person-view.tsx`, the view `@earendil-works/p4-things.person`) in a browser, hosted as a host's tab
// shows it (the components probe's `person`, by the view order), on the real store and the World's `Locate`: anyone who
// sees a person in Team's people sees their name and where they come from, an owner marked Owner (also on their own
// page, once); the person themself and the owners see their details (`PersonDetails`); a guest, who sees no other
// members, gets "Not available" naming nothing; on their own page the person gets "You", Rename (the header follows by
// key) and the way to `/me`; a hidden person shows "Hidden here" to a Manage people holder only; the page holds
// `Person` only for the person themself or an owner. At both widths, light and dark. Skipped without
// `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type GroupId } from "@earendil-works/p4/v1";
import { ServerRuntime, SignIns } from "@earendil-works/p4/v1/server";
import { BROWSER_SKIP, ids } from "@earendil-works/p4/v1/testing";
import {
	gatedFrames,
	onEveryPage,
	pageWorld,
	recordFrames,
	releaseFrames,
	sentFrames,
	sentHolds,
} from "./page-world.ts";

describe("a person's page on every page", { skip: BROWSER_SKIP }, () => {
	onEveryPage("person-page", async (w, role) => {
		const leo = await w.person("Leo");
		await w.recordFrames();
		await w.probe("person", { p: leo });
		if (role === "guest") {
			await w.shows("[data-things-not-available]");
			assert.equal(await w.page.browser.evaluate(`document.body.textContent.includes("Leo")`), false);
			return;
		}
		await w.page.browser.wait(`document.querySelector("[data-things-person] h1")?.textContent === "Leo"`);
		if (role === "owner") await w.shows(`[data-things-person-details="${leo}"] [data-things-person-groups]`);
		else {
			assert.ok(await w.gone("[data-things-person-details]"));
			// A member is neither Leo nor an owner: no `Person` hold sent.
			assert.ok(!(await w.holds()).some(({ contract }) => contract === "@earendil-works/p4-things.person"));
		}
		// Only Leo renames Leo.
		assert.ok(await w.gone("[data-things-rename-input]"));
		assert.ok(await w.gone("[data-things-person-account]"));
	});
});

describe("a person's own page", { skip: BROWSER_SKIP }, () => {
	// ERNDL-1476: the details' hold names the person's groups, so its first answer carries them.
	it("holds Person naming their groups: no follow of its own", async () => {
		const w = await pageWorld();
		try {
			const me = w.page.as.person;
			await recordFrames(w.page);
			await w.probe("person", { p: me });
			await w.shows("[data-things-person-groups]");
			const hold = (await sentHolds(w.page)).find((frame) => frame.contract === "@earendil-works/p4-things.person");
			assert.ok(hold !== undefined);
			const follows = (await sentFrames(w.page)).filter((frame) => frame.kind === "follow" && frame.id === hold.id);
			assert.deepEqual(follows, []);
		} finally {
			await w.close();
		}
	});

	it("shows You, Rename (the header follows by key) and the way to their sign-ins", async () => {
		const w = await pageWorld();
		try {
			const me = w.page.as.person;
			await w.probe("person", { p: me });
			await w.shows(`[data-things-person="${me}"] [data-things-person-mark="you"]`);
			await w.shows("[data-things-person-account]");
			await w.page.browser.type("[data-things-rename-input]", " Maria");
			await w.page.browser.click("[data-things-rename]");
			await w.page.browser.wait(
				`document.querySelector("[data-things-person] h1")?.textContent.startsWith("Anna Maria")`,
			);
			const name = await w.store(
				async (store, ctx) => (await store.persons.one.page({ person: me }, 1, ctx)).items[0]?.name,
			);
			assert.equal(name, "Anna Maria");
			await w.page.browser.click("[data-things-person-account]");
			await w.page.browser.wait(`location.pathname === "/me"`);
			assert.deepEqual(w.page.browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	it("opens an owner's page for a member, marked Owner, without their details", async () => {
		const w = await pageWorld();
		try {
			const owner = (await w.store((store, ctx) => store.machineOwner({}, ctx))).person;
			await w.probe("person", { p: owner });
			await w.shows(`[data-things-person="${owner}"] [data-things-person-mark="owner"]`);
			await w.shows(`[data-things-person="${owner}"] [data-things-from="above"]`);
			assert.ok(await w.gone("[data-things-person-details]"));
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("marks an owner's own page Owner once: in the header, not in their details", async () => {
		const w = await pageWorld({ role: "owner" });
		try {
			const me = w.page.as.person;
			await w.probe("person", { p: me });
			await w.shows(`[data-things-person="${me}"] [data-things-person-mark="owner"]`);
			await w.shows(`[data-things-person-details="${me}"] [data-things-person-groups]`);
			const owners = `[...document.querySelectorAll("[data-things-person] *")]
				.filter((e) => e.children.length === 0 && e.textContent === "Owner").length`;
			assert.equal(await w.page.browser.evaluate(owners), 1);
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("leaves a modified click on Sign-ins and account to the browser", async () => {
		// Astra, ERNDL-1273 round 2: Ctrl-click navigated this tab.
		const w = await pageWorld();
		try {
			await w.probe("person", { p: w.page.as.person });
			const link = "[data-things-person-account]";
			await w.shows(link);
			// Read at the document after the page's handler, then cancelled there so no tab opens.
			const prevented = await w.page.browser.evaluate(`(() => {
				let prevented;
				const read = (event) => { prevented = event.defaultPrevented; event.preventDefault(); };
				document.addEventListener("click", read, { once: true });
				document.querySelector(${JSON.stringify(link)}).dispatchEvent(
					new MouseEvent("click", { button: 0, ctrlKey: true, bubbles: true, cancelable: true }),
				);
				return prevented;
			})()`);
			assert.equal(prevented, false);
			assert.notEqual(await w.page.browser.evaluate("location.pathname"), "/me");
		} finally {
			await w.close();
		}
	});

	it("marks a hidden person for a Manage people holder; from above named", async () => {
		const w = await pageWorld({ ticks: ["managePeople"] });
		try {
			const leo = await w.person("Leo", w.pi);
			await w.hide({ kind: "party", party: { kind: "person", person: ids.person(leo) } });
			await w.probe("person", { p: leo });
			await w.shows(`[data-things-person="${leo}"] [data-things-person-mark="hidden"]`);
			await w.shows(`[data-things-person="${leo}"] [data-things-from="above"]`);
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("follows a rename made while its Person hold is on its way, and one made after its link dropped", async () => {
		// Astra, ERNDL-1273 round 1 (held up; kept as a test).
		const w = await pageWorld({ role: "owner" });
		try {
			const leo = await w.person("Leo");
			const browser = w.page.browser;
			const heading = `document.querySelector("[data-things-person] h1")?.textContent`;
			await w.recordFrames();
			await browser.call("Page.addScriptToEvaluateOnNewDocument", {
				source: `window.gate.match = "@earendil-works/p4-things.person"`,
			});
			await w.probe("person", { p: leo });
			await gatedFrames(w.page);
			await w.store((store, ctx) => store.renamePerson({ person: ids.person(leo), name: "Leonardo" }, ctx));
			await releaseFrames(w.page);
			await w.shows(`[data-things-person-details="${leo}"]`);
			await browser.wait(`${heading} === "Leonardo"`);
			const signIn = await w.page.server.host.root(
				async (ctx) =>
					(await (await ctx.get(SignIns, {})).rows.ofPersonByLastUse.page({ person: w.page.as.person }, 10, ctx))
						.items[0]!.signIn,
				context,
			);
			(await w.page.server.host.registry(ServerRuntime, context)).value.closeLinks(signIn);
			await w.store((store, ctx) => store.renamePerson({ person: ids.person(leo), name: "Leo again" }, ctx));
			await browser.wait(`${heading} === "Leo again"`);
		} finally {
			await w.close();
		}
	});
});

describe("a person here through a group", { skip: BROWSER_SKIP }, () => {
	/** Kids put into Team, Leo in it and put in nowhere himself: their ids. */
	async function throughKids(w: Awaited<ReturnType<typeof pageWorld>>) {
		const kids = await w.group("Kids");
		const leo = await w.store((store, ctx) => store.createPerson({ name: "Leo", madeBy: { kind: "manual" } }, ctx));
		await w.store((store, ctx) =>
			store.addToGroup({ group: ids.group(kids), person: leo, source: { kind: "manual" } }, ctx),
		);
		return { kids, leo };
	}

	it("opens for a member of Team, through Kids, and goes Not available live as he leaves Kids", async () => {
		const w = await pageWorld();
		try {
			const { kids, leo } = await throughKids(w);
			await w.probe("person", { p: leo });
			await w.page.browser.wait(`document.querySelector("[data-things-person] h1")?.textContent === "Leo"`);
			await w.shows(`[data-things-person-through="${kids}"]`);
			await w.store((store, ctx) =>
				store.removeFromGroup({ group: ids.group(kids), person: leo, source: { kind: "manual" } }, ctx),
			);
			await w.shows("[data-things-not-available]");
			assert.ok(await w.gone("[data-things-person]"));
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("is Not available to a guest, who sees no group's members", async () => {
		const w = await pageWorld({ role: "guest" });
		try {
			const { leo } = await throughKids(w);
			await w.probe("person", { p: leo });
			await w.shows("[data-things-not-available]");
			assert.equal(await w.page.browser.evaluate(`document.body.textContent.includes("Leo")`), false);
		} finally {
			await w.close();
		}
	});

	it("follows memberships, placements and switches on the open page: nearer put-in, then key, wins", async () => {
		// Astra, ERNDL-1273 round 2 (held up; kept as a test).
		const w = await pageWorld();
		try {
			const [a, z] = [await w.group("First", w.pi), await w.group("Second", w.pi)].sort() as [GroupId, GroupId];
			const pat = await w.store((store, ctx) =>
				store.createPerson({ name: "Pat", madeBy: { kind: "manual" } }, ctx),
			);
			const source = { kind: "manual" } as const;
			const join = (group: GroupId) =>
				w.store((store, ctx) => store.addToGroup({ group, person: pat, source }, ctx));
			const leave = (group: GroupId) =>
				w.store((store, ctx) => store.removeFromGroup({ group, person: pat, source }, ctx));
			const party = (group: GroupId) => ({ kind: "group", group }) as const;
			const hide = (group: GroupId, hidden: boolean) =>
				w.store((store, ctx) =>
					store.setSwitch(
						{
							workspace: w.team,
							item: { kind: "party", party: party(group) },
							...(hidden ? { shown: false } : {}),
						},
						ctx,
					),
				);
			const through = (group: GroupId) => w.shows(`[data-things-person-through="${group}"]`);
			const unavailable = async () => {
				await w.shows("[data-things-not-available]");
				assert.ok(await w.gone("[data-things-person]"));
			};
			await join(ids.group(a));
			await w.recordFrames();
			await w.page.browser.call("Page.addScriptToEvaluateOnNewDocument", {
				source: `window.gate.match = ${JSON.stringify(pat)}`,
			});
			await w.probe("person", { p: pat });
			await gatedFrames(w.page);
			await leave(ids.group(a));
			await join(ids.group(z));
			await w.putIn(party(ids.group(z)), w.team);
			await releaseFrames(w.page);
			await through(ids.group(z));
			await join(ids.group(a));
			await w.putIn(party(ids.group(a)), w.team);
			await through(ids.group(a)); // both in Team: the lower key
			await w.takeOut(party(ids.group(a)), w.team);
			await through(ids.group(z)); // Second in Team, First above: the nearer
			await w.takeOut(party(ids.group(z)), w.team);
			await through(ids.group(a)); // both above: the lower key
			await hide(ids.group(a), true);
			await through(ids.group(z));
			await leave(ids.group(z));
			await unavailable();
			await hide(ids.group(a), false);
			await through(ids.group(a));
			await w.hide({ kind: "party", party: { kind: "person", person: pat } });
			await unavailable();
			await w.putIn({ kind: "person", person: pat }, w.team);
			await w.shows(`[data-things-person="${pat}"]`);
			assert.ok(await w.gone("[data-things-person-through]"));
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});
});
