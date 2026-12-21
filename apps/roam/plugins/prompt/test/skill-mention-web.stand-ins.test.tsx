// The skill mention type in the composer on page stand-ins (`skill-mention-web.tsx`; `composer-stand-ins.tsx`: the
// session working in `WORK`, holding the project skill `review`; the browser's `skill-mention-web.test.ts`,
// ERNDL-1768): `@` in the session's composer lists it, a pick is a chip of the skill type, sent as its part; on the
// start screen, before any session, `@` lists it too, where new sessions there start. The text goes in by `insertText`
// chunks. The browser keeps the desktop's pick and send, the sent chip in the transcript.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { DESKTOP, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { insertText, type PageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import type { FoundSkills } from "../skills-list.ts";
import { byLocation, promptComposer, WORK } from "./composer-stand-ins.tsx";

/** The project skill, found where the session works; nothing at the home. */
const REVIEW = {
	name: "review",
	description: "Reviews code.",
	path: `${WORK}/.pi/skills/review/SKILL.md`,
	source: "project",
	disableModelInvocation: false,
} as const;
const SKILLS = byLocation<FoundSkills>(
	{ kind: "found", skills: [REVIEW], skipped: [] },
	{ kind: "found", skills: [], skipped: [] },
);

let page: PageStandIns | undefined;

afterEach(async () => {
	const opened = page;
	page = undefined;
	if (opened === undefined) return;
	try {
		assert.deepEqual(opened.errors, []);
	} finally {
		await opened.close(context);
	}
});

/** Opens the composer `at` at `viewport` over the world's skills. */
async function open(viewport: Viewport, at: "session" | "start") {
	return promptComposer(viewport, { skills: SKILLS }, at, context, (each) => {
		page = each;
	});
}

/** The composer's field. */
const field = () => document.querySelector<HTMLElement>("[data-message]")!;

/** Writes `text` at the field's caret in one input, focusing it first, then picks suggestion `label` by a press. */
async function typeAndPick(p: PageStandIns, text: string, label: string): Promise<void> {
	await p.user.click(field());
	insertText(field(), text);
	const item = `[data-suggestions]:not([data-stale]) [data-suggestion="${label}"]`;
	await waitFor(() => assert.ok(document.querySelector(item) !== null, `${label} offered`));
	await p.user.click(document.querySelector<HTMLElement>(item)!);
}

/** Waits until the field holds a chip of the skill type. */
const chipped = () =>
	waitFor(() =>
		assert.equal(
			document.querySelector('[data-message] [data-mention-type="pi.prompt.skill"]')?.textContent,
			"@review",
		),
	);

describe("a skill mention on stand-ins", () => {
	// The desktop's run stays in the browser: the sent chip in the transcript.
	it("is picked from the skills where the session works, and sent as a chip (phone)", async () => {
		const { page: p, sent } = await open(PHONE, "session");
		await typeAndPick(p, "use @revi", "review");
		await chipped();
		await p.user.click(document.querySelector<HTMLElement>("[data-composer-send]")!);
		await waitFor(() => assert.equal(sent.length, 1, "sent"));
		assert.deepEqual(
			sent[0]!.parts.flatMap((part) => (typeof part === "string" ? [] : [{ type: part.type, label: part.label }])),
			[{ type: "pi.prompt.skill", label: "review" }],
			"the skill sent as its mention",
		);
	});

	for (const viewport of [DESKTOP, PHONE])
		it(`is listed on the start screen, before any session, where the session would work (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const { page: p } = await open(viewport, "start");
			await typeAndPick(p, "use @revi", "review");
			await chipped();
		});
});
