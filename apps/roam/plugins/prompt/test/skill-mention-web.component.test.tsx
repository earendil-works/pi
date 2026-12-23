// The skill mention type in the composer in a page of its own (`skill-mention-web.tsx`; `prompt-world.tsx`: the
// session working in `WORK`, holding the project skill `review`; the browser's `skill-mention-web.test.ts`,
// ERNDL-1768): `@` in the session's composer lists it, a pick is a chip of the skill type, sent as its part; on the
// start screen, before any session, `@` lists it too, where new sessions there start. The browser keeps the desktop's pick and send, the sent chip in the transcript.
// roam-test: server plugins/prompt/test/home-service.ts

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DESKTOP, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { waitFor } from "@testing-library/dom";
import { pick, write } from "../../../test/mentions-page.tsx";
import { present } from "../../../test/world-page.tsx";
import { promptComposer, WORK } from "./prompt-world.tsx";

/** The project skill's file, where the session works. */
const FILES = {
	[`${WORK}/.pi/skills/review/SKILL.md`]: "---\nname: review\ndescription: Reviews code.\n---\nReview it.\n",
};

/** Opens the composer `at` at `viewport` over it. */
const open = (viewport: Viewport, at: "session" | "start") => promptComposer({ viewport, at, files: FILES });

/** Waits until the field holds a chip of the skill type. */
const chipped = () =>
	waitFor(() =>
		assert.equal(
			document.querySelector('[data-message] [data-mention-type="pi.prompt.skill"]')?.textContent,
			"@review",
		),
	);

describe("a skill mention", () => {
	// The desktop's run stays in the browser: the sent chip in the transcript.
	it("is picked from the skills where the session works, and sent as a chip (phone)", async () => {
		const { page, sent } = await open(PHONE, "session");
		await write(page, "use @revi");
		await pick(page, "review");
		await chipped();
		await page.user.click(await present("[data-composer-send]"));
		await waitFor(() => assert.equal(sent.length, 1, "sent"));
		assert.deepEqual(
			sent[0]!.flatMap((part) => (typeof part === "string" ? [] : [{ type: part.type, label: part.label }])),
			[{ type: "pi.prompt.skill", label: "review" }],
			"the skill sent as its mention",
		);
	});

	for (const viewport of [DESKTOP, PHONE])
		it(`is listed on the start screen, before any session, where the session would work (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const { page } = await open(viewport, "start");
			await write(page, "use @revi");
			await pick(page, "review");
			await chipped();
		});
});
