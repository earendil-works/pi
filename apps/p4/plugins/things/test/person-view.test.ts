// The person page (`person-view.tsx`, the view `pi.things.person`) in a browser, hosted as a host's tab shows it (the
// components probe's `person`, by the view order), on the real store and the World's `Locate`: anyone who sees a person
// in Team's people sees their name and where they come from, an owner marked Owner (also on their own page, once); the
// person themself and the owners see their details (`PersonDetails`), an owner on another's page Make owner
// (`OwnerAct`), the header marked Owner live once made; a guest (a Viewer by invite) sees a member through a group as
// anyone present does; on their own page the person gets "You", Rename (the header follows by key) and the way to
// `/me`; the page holds `Person` only for the person themself or an owner; where a person comes from is named by the
// located path (no names hold), their groups' managers in one names hold. At both widths, light and dark. Skipped
// without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type GroupId } from "@earendil-works/p4/v1";
import { ServerRuntime } from "@earendil-works/p4/v1/server";
import { SignIns } from "@earendil-works/p4/v1/server/sign-in";
import { BROWSER_SKIP, ids, owner as machineOwner, pageWorld } from "@earendil-works/p4/v1/testing";
import {
	gatedFrames,
	onEveryPage,
	press,
	recordFrames,
	releaseFrames,
	sentFrames,
	sentHolds,
	THINGS_PROBE,
} from "../../../test/page-tools.ts";
import { marksNoAccess } from "./share-page.ts";

describe("a person's page on every page", { skip: BROWSER_SKIP }, () => {
	onEveryPage("person-page", async (w, role) => {
		const leo = await w.person("Leo");
		await w.recordFrames();
		await w.probe("person", { p: leo });
		// Every reader present sees Leo's page, a guest too.
		await w.page.browser.wait(
			`document.querySelector("[data-things-person] [data-things-name]")?.textContent === "Leo"`,
		);
		if (role === "owner") await w.shows(`[data-things-person-details="${leo}"] [data-things-person-groups]`);
		else {
			assert.ok(await w.gone("[data-things-person-details]"));
			// A member or a guest is neither Leo nor an owner: no `Person` hold sent.
			assert.ok(!(await w.holds()).some(({ contract }) => contract === "pi.things.person"));
		}
		// Only Leo renames Leo.
		assert.ok(await w.gone("[data-things-rename-open]"));
		assert.ok(await w.gone("[data-things-person-account]"));
	});
});

describe("a person's own page", { skip: BROWSER_SKIP }, () => {
	// ERNDL-1476: the details' hold names the person's groups, so its first answer carries them.
	it("holds Person naming their groups: no follow of its own", async () => {
		const w = await pageWorld({ plugins: [THINGS_PROBE] });
		try {
			const me = w.page.as.person;
			await recordFrames(w.page);
			await w.probe("person", { p: me });
			await w.shows("[data-things-person-groups]");
			const hold = (await sentHolds(w.page)).find((frame) => frame.contract === "pi.things.person");
			assert.ok(hold !== undefined);
			const follows = (await sentFrames(w.page)).filter((frame) => frame.kind === "follow" && frame.id === hold.id);
			assert.deepEqual(follows, []);
		} finally {
			await w.close();
		}
	});

	it("shows You, Rename (the header follows by key) and the way to their sign-ins", async () => {
		const w = await pageWorld({ plugins: [THINGS_PROBE] });
		try {
			const me = w.page.as.person;
			await w.probe("person", { p: me });
			await w.shows(`[data-things-person="${me}"] [data-things-person-mark="you"]`);
			await w.shows("[data-things-person-account]");
			await w.page.browser.click("[data-things-person] [data-things-rename-open]");
			await w.page.browser.wait(`document.querySelector("[data-things-rename]") === document.activeElement`);
			await w.page.browser.evaluate(`document.querySelector("[data-things-rename]").select()`);
			await w.page.browser.call("Input.insertText", { text: "Anna Maria" });
			await w.page.browser.enter();
			await w.page.browser.wait(
				`document.querySelector("[data-things-person] [data-things-name]")?.textContent.startsWith("Anna Maria")`,
			);
			const name = await w.store(async (store, ctx) => (await store.person(me, ctx))?.name);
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
		const w = await pageWorld({ plugins: [THINGS_PROBE] });
		try {
			const owner = (await machineOwner(w.page.server, context)).person;
			await w.probe("person", { p: owner });
			await w.shows(`[data-things-person="${owner}"] [data-things-person-mark="owner"]`);
			await w.shows(`[data-things-person="${owner}"] [data-things-from="above"]`);
			assert.ok(await w.gone("[data-things-person-details]"));
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("offers an owner Make owner on another person's page, its header marked Owner live; no act for anyone else", async () => {
		const w = await pageWorld({ plugins: [THINGS_PROBE], as: "owner" });
		try {
			const kim = await w.person("Kim", w.team);
			await w.probe("person", { p: kim });
			await press(w, `[data-things-person-acts="${kim}"] [data-things-person-owner="make"]`);
			await w.shows(`[data-things-set-owner="make"]`);
			await press(w, "[data-things-confirm-go]");
			await w.shows(`[data-things-person="${kim}"] [data-things-person-mark="owner"]`);
			await w.shows(`[data-things-person-acts="${kim}"] [data-things-person-owner="remove"]`);
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
		const member = await pageWorld({ plugins: [THINGS_PROBE], as: "admin" });
		try {
			const leo = await member.person("Leo", member.team);
			await member.probe("person", { p: leo });
			await member.page.browser.wait(
				`document.querySelector("[data-things-person] [data-things-name]")?.textContent === "Leo"`,
			);
			assert.ok(await member.gone("[data-things-person-owner]"), "an Admin who is no owner gets no act");
		} finally {
			await member.close();
		}
	});

	it("marks an owner's own page Owner once: in the header, not in their details", async () => {
		const w = await pageWorld({ plugins: [THINGS_PROBE], as: "owner" });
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

	it("names a person with a role from above where it comes from", async () => {
		const w = await pageWorld({ plugins: [THINGS_PROBE], as: "admin" });
		try {
			const leo = await w.person("Leo", w.pi);
			await w.probe("person", { p: leo });
			await w.shows(`[data-things-person="${leo}"] [data-things-from="above"]`);
			assert.equal(await marksNoAccess(w), false, 'no "no access" mark');
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("follows a rename made while its Person hold is on its way, and one made after its link dropped", async () => {
		// Astra, ERNDL-1273 round 1 (held up; kept as a test).
		const w = await pageWorld({ plugins: [THINGS_PROBE], as: "owner" });
		try {
			const leo = await w.person("Leo");
			const browser = w.page.browser;
			const heading = `document.querySelector("[data-things-person] [data-things-name]")?.textContent`;
			await w.recordFrames();
			await browser.call("Page.addScriptToEvaluateOnNewDocument", {
				source: `window.gate.match = "pi.things.person"`,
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
		const w = await pageWorld({ plugins: [THINGS_PROBE] });
		try {
			const { kids, leo } = await throughKids(w);
			await w.probe("person", { p: leo });
			await w.page.browser.wait(
				`document.querySelector("[data-things-person] [data-things-name]")?.textContent === "Leo"`,
			);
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

	it("shows a guest a member through a group as anyone present (anyone with a role sees the people list)", async () => {
		const w = await pageWorld({ plugins: [THINGS_PROBE], as: "guest" });
		try {
			const { kids, leo } = await throughKids(w);
			await w.probe("person", { p: leo });
			await w.shows(`[data-things-person-through="${kids}"]`);
		} finally {
			await w.close();
		}
	});

	it("follows memberships, role rows and None rows on the open page: the nearer group row, then key, wins", async () => {
		// Astra, ERNDL-1273 round 2 (held up; kept as a test).
		const w = await pageWorld({ plugins: [THINGS_PROBE] });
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
			// A group's None row at Team ends that group there (`false` unsets it).
			const hide = (group: GroupId, hidden: boolean) =>
				w.role(party(group), hidden ? "none" : undefined, { workspace: w.team });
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
			await w.role(party(ids.group(z)), "editor", { workspace: w.team });
			await releaseFrames(w.page);
			await through(ids.group(z));
			await join(ids.group(a));
			await w.role(party(ids.group(a)), "editor", { workspace: w.team });
			await through(ids.group(a)); // both in Team: the lower key
			await w.role(party(ids.group(a)), undefined, { workspace: w.team });
			await through(ids.group(z)); // Second in Team, First above: the nearer
			await w.role(party(ids.group(z)), undefined, { workspace: w.team });
			await through(ids.group(a)); // both above: the lower key
			await hide(ids.group(a), true);
			await through(ids.group(z));
			await leave(ids.group(z));
			await unavailable();
			await hide(ids.group(a), false);
			await through(ids.group(a));
			await w.role({ kind: "person", person: pat }, "none", { workspace: w.team });
			await unavailable();
			await w.role({ kind: "person", person: pat }, "editor", { workspace: w.team });
			await w.shows(`[data-things-person="${pat}"]`);
			assert.ok(await w.gone("[data-things-person-through]"));
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});
});

describe("naming where a person comes from and who manages their groups", { skip: BROWSER_SKIP }, () => {
	it("names the place a person comes from by the located path: no names asked for", async () => {
		// Astra, ERNDL-1791 round 1 (kept as a test).
		const w = await pageWorld({ plugins: [THINGS_PROBE], as: "guest" });
		try {
			const leo = await w.person("Leo", w.pi);
			await w.recordFrames();
			await w.probe("person", { p: leo });
			await w.page.browser.wait(
				`document.querySelector("[data-things-person] [data-things-from]")?.textContent === "from Global"`,
			);
			const names = (await sentHolds(w.page)).filter((frame) => frame.contract === "pi.things.target-names");
			assert.equal(names.length, 0);
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("names the managers of a person's groups in one names hold over them all", async () => {
		// Astra, ERNDL-1791 round 1 (kept as a test).
		const w = await pageWorld({ plugins: [THINGS_PROBE], as: "owner" });
		try {
			const leo = await w.person("Leo");
			const places = ["First", "Other", "Last"];
			for (const name of places) {
				const workspace = await w.workspace(name, w.team);
				await w.store(async (store, ctx) => {
					const group = await store.makeWorkspaceGroup({ workspace, name: `Group ${name}` }, ctx);
					await store.addToGroup({ group, person: leo, source: { kind: "manual" } }, ctx);
				});
			}
			await w.recordFrames();
			await w.probe("person", { p: leo });
			await w.page.browser.wait(
				`${JSON.stringify(places)}.every((name) => document.querySelector("[data-things-person-groups]")?.textContent.includes("Managed by " + name))`,
			);
			const names = (await sentHolds(w.page)).filter((frame) => frame.contract === "pi.things.target-names");
			assert.equal(names.length, 1);
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});
});
