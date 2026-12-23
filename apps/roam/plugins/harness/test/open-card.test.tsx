// The agents' `open` card (`open-card.tsx`) in a page of its own on the real server: the thing is located as the reader where it lives, Open
// going there, for a reader let in there; a guest of the session with no role where the thing lives (it comes down to
// the session from above) sees it from the session instead, its card and an Open that goes to it there, from the call's
// details while it is live and from its arguments once its script settled; a thing hidden in the session (a row a Hide holder sees, no way in) whose home
// denies the reader shows "Not available", with no Open; a failure at home (its place's hold, or its Locate there)
// says its words, with no fallback to the session. A thing in another session, and the owner's hidden case read
// at its home: `plugins/coding/test/session-things.test.ts`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Locate, sessionOf, type ThingId, ThingPlace, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import type { ToolCall } from "@earendil-works/pi-roam/v1/web/transcript";
import { homeFolder } from "../../../test/component-world.node.ts";
import { present, worldPage } from "../../../test/world-page.tsx";
import { OPEN_CARD } from "../open-card.tsx";
import { OPEN_TOOL } from "../open-shown.ts";

/** A project with Plan and Shelved, and its session, where Plan comes down to and Shelved is hidden. */
type World = {
	readonly page: ComponentPage;
	readonly project: WorkspaceId;
	readonly session: WorkspaceId;
	readonly plan: ThingId;
	readonly shelved: ThingId;
};

/**
 * The page of a guest of the session alone (its Admin there: who may hide sees what is hidden), with no role in the
 * project; or of an Editor of the project (`let in`).
 */
function opened(reader: "guest" | "let in"): Promise<World> {
	return worldPage(
		{
			as: "outsider",
			builtIns: ["things", "transcript", "preferences"],
		},
		async ({ pi, place, thing, role, things }) => {
			const project = await place("p3", pi, Project, { folder: await homeFolder("p3") });
			const session = await place("Deploy fix", project, SessionWorkspace);
			const plan = await thing(DocumentKind, "Plan", project);
			const shelved = await thing(DocumentKind, "Shelved", project);
			await things.setSwitch({ workspace: session, item: { kind: "thing", thing: shelved }, shown: false });
			if (reader === "guest") await role(session, "admin");
			else await role(project, "editor");
			return { project, session, plan, shelved };
		},
	);
}

/**
 * A done `open` of Plan (or `thing`) for Anna: with its live details, or (settled in a script) its arguments alone. The
 * details name Plan's home as entries written by an earlier `open` do: the card reads none of it.
 */
function call({ session, project, plan }: World, details: boolean, thing: ThingId = plan): ToolCall {
	return {
		name: OPEN_TOOL,
		toolCall: "c1",
		args: { kind: "object", value: { thing } },
		status: "done",
		session: sessionOf(session),
		...(details ? { details: { thing, workspace: project, to: { person: ids.person("anna"), name: "Anna" } } } : {}),
		output: "",
		images: [],
		diagnostics: [],
	};
}

const Result = OPEN_CARD.result!;

describe("the open card", () => {
	for (const details of [true, false])
		it(`shows a thing coming down to the session to its guest, Open going to it there (${details ? "live" : "settled"})`, async () => {
			const world = await opened("guest");
			world.page.render(<Result call={call(world, details)} inline={false} />);
			await present("[data-things-shown], [data-things-shown-unavailable]");
			const card = document.querySelector(`[data-things-shown="${world.plan}"]`);
			assert.ok(card !== null, "the card, not Not available");
			assert.ok(card.textContent?.startsWith("Plan") === true, card.textContent ?? "");
			assert.ok(card.textContent?.includes("shown") === false, "no label beside the name");
			const open = card.querySelector<HTMLAnchorElement>("a[href]")?.getAttribute("href") ?? "";
			assert.ok(open.startsWith(`/at/w/${world.session}/t/${world.plan}`), open);
		});

	it("shows a thing to a reader let in where it lives from there, Open going to it there", async () => {
		const world = await opened("let in");
		world.page.render(<Result call={call(world, false)} inline={false} />);
		const link = await present(`[data-things-shown="${world.plan}"] a[href]`);
		const open = link.getAttribute("href") ?? "";
		assert.ok(open.startsWith(`/at/w/${world.project}/t/${world.plan}`), open);
	});

	it("shows a thing hidden in the session, whose home denies the reader, as not available, with no Open", async () => {
		const world = await opened("guest");
		world.page.render(<Result call={call(world, false, world.shelved)} inline={false} />);
		await present("[data-things-shown], [data-things-shown-unavailable]");
		assert.ok(document.querySelector("[data-things-shown-unavailable]") !== null, "Not available, not the card");
		await world.page.loaded();
		assert.ok(document.querySelector("[data-things-shown-open]") === null, "no Open");
	});

	// Astra, milestone 3: a failure at home fell through to the session as though refused.
	for (const [what, fail] of [
		["its place's hold", ({ page }: World) => page.calls.refuseHolds(ThingPlace, "test hold down")],
		["its home's Locate", ({ page, project }: World) => failLocateAt(page, project)],
	] as const) {
		it(`says ${what} failing in its words, never the session's card`, async () => {
			const world = await opened("let in");
			fail(world);
			world.page.render(<Result call={call(world, false)} inline={false} />);
			assert.match((await present("[data-error-line]")).textContent ?? "", /test hold down/);
			await world.page.loaded();
			assert.ok(document.querySelector("[data-things-shown]") === null, "no card from the session");
		});
	}
});

/** The name of what `refuseHolds` throws: the page's own report of it fails no case, any other does. */
const REFUSED_HOLD = "TestRefusedHold";

/**
 * Fails `page`'s holds of `Locate` at `workspace` only ("test hold down"). `page.calls.refuseHolds` refuses
 * a contract everywhere; this case needs the session's `Locate` to stay open, so that falling through to the session
 * (the rule broken) answers its row, not failed.
 */
function failLocateAt(page: ComponentPage, workspace: WorkspaceId): void {
	const hold = page.host.hold.bind(page.host);
	Object.assign(page.host, {
		hold: (...args: Parameters<typeof hold>) => {
			const params = args[1] as { readonly workspace?: string };
			if (args[0].name === Locate.name && params.workspace === workspace)
				throw Object.assign(new Error("test hold down"), { name: REFUSED_HOLD });
			return hold(...args);
		},
	});
}
