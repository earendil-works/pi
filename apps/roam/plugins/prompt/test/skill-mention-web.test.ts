// The skill mention type on the page (`skill-mention-web.tsx`). Its ranking (`matchingSkills`): a bare `@` lists every
// skill the switches turn on, in the order found; a query matches a name, or a description by a word or a part of it,
// not by letters merely in order; a switch off leaves its skills out; of a name both folders have, the user's while the
// project switch is off. In a browser, in the coding app on a desktop, a project's session working in a folder of the
// case's own holding a project skill: `@` in the session's composer lists it, a pick is a chip of the skill type, and
// sent, the transcript shows it. The phone's pick and the start screen's list are `skill-mention-web.stand-ins.test.tsx`'s
// (ERNDL-1768). Browser cases skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, sessionOf, until, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	BROWSER_SKIP,
	DESKTOP,
	ids,
	type OpenedPage,
	openPage,
	PHONE,
	TEST_MODEL_PROVIDER,
	type Viewport,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { BY } from "../../../test/things/kind-server.ts";
import { matchingSkills, offeredSkills } from "../found-search.ts";
import type { FoundSkills, Skill } from "../skills-list.ts";

/** A skill found in a project's `.pi/skills` (`project`) or a home's (`user`). */
const skill = (name: string, description: string, source: Skill["source"] = "project"): Skill => ({
	name,
	description,
	path: `/work/.pi/skills/${name}/SKILL.md`,
	source,
	disableModelInvocation: false,
});

/** A look that found `skills`. */
const found = (...skills: Skill[]): FoundSkills => ({ kind: "found", skills, skipped: [] });

/** Both switches on. */
const ALL_ON = { user: true, project: true };

/** The labels `matchingSkills` lists for `query`, in order. */
const labels = (skills: FoundSkills, query: string, switches = ALL_ON) =>
	matchingSkills(offeredSkills(skills.skills, switches), query).map((item) => item.label);

describe("which skills `@` lists", () => {
	const skills = found(
		skill("review", "Reviews code for bugs."),
		skill("commit", "Writes a commit message.", "user"),
		skill("deploy", "Ships the release."),
	);

	it("lists every skill for a bare query, in the order found", () => {
		assert.deepEqual(labels(skills, ""), ["review", "commit", "deploy"]);
	});

	it("matches a skill by its name, and by a word of its description", () => {
		assert.deepEqual(labels(skills, "dep"), ["deploy"]);
		assert.deepEqual(labels(skills, "bugs"), ["review"]);
	});

	it("does not match a description by letters merely in order", () => {
		assert.deepEqual(labels(skills, "rcm"), []);
	});

	it("leaves out the skills of a switch that is off", () => {
		assert.deepEqual(labels(skills, "", { user: false, project: true }), ["review", "deploy"]);
	});

	it("offers the user's skill of a name the project has too while the project switch is off", () => {
		const both = found(skill("review", "The project's review."), {
			...skill("review", "The user's review.", "user"),
			path: "/home/.config/pi/skills/review/SKILL.md",
		});
		const hints = matchingSkills(offeredSkills(both.skills, { user: true, project: false }), "").map(
			({ label, hint }) => [label, hint],
		);
		assert.deepEqual(hints, [["review", "The user's review."]]);
	});

	it("offers no skill whose name a mention can't take: one offered would be refused at the send", () => {
		assert.deepEqual(labels(found(skill("x".repeat(201), "Too long a name."), skill("ok", "Fine.")), ""), ["ok"]);
	});

	it("keeps a better match first however far down the list it was found", () => {
		const many = found(
			skill("abbbc", "One."),
			...Array.from({ length: 2000 }, (_, i) => skill(`zz${i}`, "Other.")),
			skill("abbc", "Two."),
		);
		const ranked = labels(many, "ac");
		assert.ok(ranked.indexOf("abbc") < ranked.indexOf("abbbc"), `the closer match first: ${ranked.join(", ")}`);
	});
});

/** The address of `path` in the coding app with its piece `piece` (none: no piece). */
function address(path: readonly WorkspaceId[], piece: readonly string[] = []): string {
	return `/w/${path.join("/")}${piece.length === 0 ? "" : `/-/${piece.join("/")}`}?app=pi.coding.app`;
}

/** A page on a project's session working in `work`, which holds the project skill `review`. */
type MentionWorld = {
	readonly page: OpenedPage;
	/** Pi, the project, the session. */
	readonly path: readonly WorkspaceId[];
	close(): Promise<void>;
};

/** The world at `viewport`, signed in as the owner, open at `address` of its path. */
async function mentionWorld(
	viewport: Viewport,
	addressOf: (path: readonly WorkspaceId[]) => string,
	field: string,
): Promise<MentionWorld> {
	const work = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-skill-mention-")));
	// Its folder named apart from it: the files' source would find a folder named like the query, and might be first.
	await mkdir(join(work, ".pi/skills/rv"), { recursive: true });
	await writeFile(
		join(work, ".pi/skills/rv/SKILL.md"),
		"---\nname: review\ndescription: Reviews code for bugs.\n---\n",
	);
	const made = { path: [] as WorkspaceId[] };
	const page = await openPage(
		{
			plugins: [TEST_MODEL_PROVIDER],
			viewport,
			as: (server, ctx) =>
				server.host.root(async (rctx) => {
					const things = await rctx.get(Things, {});
					const pi = await things.pi({}, ctx);
					const one = await rctx.get(OneThing, { kind: ThisDevice.name });
					// This device's one thing is a machine.
					const machine = (await until(
						one.thing,
						(thing) => thing !== "",
						within("This device", rctx),
					)) as MachineId;
					const project = (
						await makeWorkspace(
							things,
							Project,
							{ workspace: pi, name: "webshop", input: { folder: ids.folder(work) }, by: BY },
							ctx,
						)
					).workspace;
					const location = { machine, folder: ids.folder(work) };
					const session = sessionOf(
						(
							await makeWorkspace(
								things,
								SessionWorkspace,
								{ workspace: project, name: "Fix", input: { location: { kind: "folder", location } }, by: BY },
								ctx,
							)
						).workspace,
					);
					made.path = [pi, project, session];
					const owner = await things.owner({}, ctx);
					return { kind: "person", person: owner, name: "Anna" } as const;
				}, ctx),
		},
		context,
	);
	await page.open(addressOf(made.path));
	await page.browser.wait(`document.querySelector(${JSON.stringify(field)}) !== null`);
	return {
		page,
		path: made.path,
		close: async () => {
			try {
				await page.close(context);
			} finally {
				await rm(work, { recursive: true, force: true });
			}
		},
	};
}

/** Types `text` at `field`'s caret: focused where it is (a press would aim at a box that may still move). */
async function typeIn(w: MentionWorld, field: string, text: string): Promise<void> {
	await w.page.browser.evaluate(`document.querySelector(${JSON.stringify(field)}).focus()`);
	await w.page.browser.call("Input.insertText", { text });
}

/** Picks suggestion `label`, the list's first, once the list answers its query: by Enter, which picks it. */
async function pick(w: MentionWorld, label: string): Promise<void> {
	const item = `[data-suggestions]:not([data-stale]) [data-suggestion=${JSON.stringify(label)}][data-highlighted]`;
	await w.page.browser.wait(`document.querySelector(${JSON.stringify(item)}) !== null`);
	await w.page.browser.enter();
}

/** Ends a case: nothing failed on the page or the server. */
function noErrors(w: MentionWorld): void {
	assert.deepEqual(w.page.browser.errors, []);
	assert.deepEqual(w.page.server.errors, []);
}

/** The session's composer. */
const SESSION_FIELD = "[data-coding-session] [data-message]";

/** A chip of the skill type in `field`. */
const chipIn = (field: string) => `${field} [data-mention-type="pi.prompt.skill"]`;

const LOOKS: readonly { readonly name: string; readonly viewport: Viewport }[] = [
	{ name: "desktop", viewport: DESKTOP },
	{ name: "phone", viewport: PHONE },
];

// The desktop's run: the phone's pick and send and the start screen's list are `skill-mention-web.stand-ins.test.tsx`'s
// (ERNDL-1768).
describe("a skill mention", { skip: BROWSER_SKIP }, () => {
	for (const look of LOOKS.filter((each) => !each.viewport.phone)) {
		it(`is picked from the skills where the session works, and sent as a chip (${look.name})`, async () => {
			const w = await mentionWorld(look.viewport, (path) => address(path), SESSION_FIELD);
			try {
				const { browser } = w.page;
				await typeIn(w, SESSION_FIELD, "use @revi");
				await pick(w, "review");
				await browser.wait(`document.querySelector(${JSON.stringify(chipIn(SESSION_FIELD))}) !== null`);
				await browser.click("[data-composer-send]");
				const sent = `[data-transcript-user] [data-mention-type="pi.prompt.skill"]`;
				await browser.wait(`document.querySelector(${JSON.stringify(sent)}) !== null`);
				assert.equal(await browser.text(sent), "@review");
				noErrors(w);
			} finally {
				await w.close();
			}
		});
	}
});
