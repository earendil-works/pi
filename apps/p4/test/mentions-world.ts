// A page world for the composer's parts and mentions in a browser (`composer-buttons.test.ts`, `mention-chip.test.ts`,
// the mentions plugin's `web.test.ts`; `answerWorld`: an answer's Markdown's, `answer-markdown.test.ts`): Anna signed
// in as a member of Team with Leo beside her, a session there, a card in Team (the mention kind probe's: "Things
// here"), and the transcript probe's page on the session, with the mention probes (`test/plugins/mention-probe`, and a
// second repository after it in plugin order, `mention-probe-2`). One per case (testing.md rule 1).

import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { type SessionId, type Source, sessionOf } from "@earendil-works/p4/v1";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import {
	DESKTOP,
	ids,
	type PageWorld,
	PHONE,
	pageWorld,
	TEST_MODEL_PROVIDER,
	type Viewport,
} from "@earendil-works/p4/v1/testing";
import { CardKind } from "./plugins/mention-kind/contract.ts";

const TRANSCRIPT_PROBE = fileURLToPath(new URL("./plugins/transcript-probe/", import.meta.url));
const MENTION_PROBE = fileURLToPath(new URL("./plugins/mention-probe/", import.meta.url));
const MENTION_PROBE_2 = fileURLToPath(new URL("./plugins/mention-probe-2/", import.meta.url));
const MENTION_KIND = fileURLToPath(new URL("./plugins/mention-kind/", import.meta.url));
const ANSWER_PATHS = fileURLToPath(new URL("./plugins/answer-paths/", import.meta.url));

/** Who makes the session: the test. */
const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };

/** A look a case runs in. */
export type Look = { readonly name: string; readonly viewport: Viewport; readonly scheme: "light" | "dark" };

/** Every look: a phone in light, a desktop in dark. */
export const LOOKS: readonly Look[] = [
	{ name: "phone", viewport: PHONE, scheme: "light" },
	{ name: "desktop", viewport: DESKTOP, scheme: "dark" },
];

/** The world of one case: the page world, the session, Leo, the card, and the probe page's address. */
export type MentionsWorld = Awaited<ReturnType<typeof mentionsWorld>>;

/** A world as Anna in `look`, Leo beside her in Team, a session and a card there; nothing opened yet. */
export async function mentionsWorld(look: Look) {
	const world = await pageWorld({
		plugins: [TRANSCRIPT_PROBE, MENTION_PROBE, MENTION_PROBE_2, MENTION_KIND, TEST_MODEL_PROVIDER],
		viewport: look.viewport,
		colorScheme: look.scheme,
		as: "participant",
		name: "Anna",
	});
	const leo = await world.person("Leo", world.team);
	const card = await world.thing("Card", { kind: ids.kind(CardKind.name), workspace: world.team });
	const session = sessionOf(
		await world.store((store, ctx) =>
			store.makeWorkspace(
				{ kind: SessionWorkspace.name, workspace: world.team, name: "Deploy fix", input: {}, by: BY },
				ctx,
			),
		),
	);
	const at = `/probe?session=${session}`;
	const person = world.party.kind === "person" ? world.party.person : "";
	return {
		world,
		session,
		leo,
		card,
		/** Opens the probe page (with `query` after its address) and waits for the composer. */
		show: async (query = "") => {
			await world.page.open(`${at}${query}`);
			await world.shows("[data-composer] [data-message]");
		},
		/**
		 * Opens the probe page (with `query`) with `draft` stored as the draft named `name` (the main conversation's, or
		 * the controlled composer's: `controlled/<session>`), and waits for the composer.
		 */
		showDraft: async (draft: unknown, query = "", name = `${session}/1`) => {
			await world.page.open(`${at}${query}`);
			const key = JSON.stringify(`pi.transcript.composer:${person}:${name}`);
			await world.page.browser.evaluate(`localStorage.setItem(${key}, ${JSON.stringify(JSON.stringify(draft))})`);
			await world.page.open(`${at}${query}`);
			await world.shows("[data-composer] [data-message]");
		},
	};
}

/**
 * The world of one case of an answer's Markdown (`answer-markdown.test.ts`): Anna's page in `look` on a session in Team,
 * Mia Rose beside her there, the answer paths probe (`test/plugins/answer-paths`) reading paths.
 */
export async function answerWorld(look: Look): Promise<{ readonly world: PageWorld; readonly session: SessionId }> {
	const world = await pageWorld({
		plugins: [TRANSCRIPT_PROBE, ANSWER_PATHS],
		viewport: look.viewport,
		colorScheme: look.scheme,
		as: "participant",
		name: "Anna",
	});
	await world.person("Mia Rose", world.team);
	const session = sessionOf(
		await world.store((store, ctx) =>
			store.makeWorkspace(
				{
					kind: SessionWorkspace.name,
					workspace: world.team,
					name: "Answers",
					input: {},
					by: BY,
				},
				ctx,
			),
		),
	);
	return { world, session };
}

/** Closes `w`'s world once its page and server reported no error. */
export async function closing(w: MentionsWorld | undefined): Promise<void> {
	if (w === undefined) return;
	try {
		assert.deepEqual(w.world.page.browser.errors, []);
		assert.deepEqual(w.world.page.server.errors, []);
	} finally {
		await w.world.close();
	}
}

/**
 * Picks suggestion `label` once it rests: the list answers the current query (not stale) and the item has finished
 * appearing on top (`settled`: Base UI's positioner shows the popup once it has a place), so the press lands on it.
 */
export async function pick(world: PageWorld, label: string): Promise<void> {
	const item = `[data-suggestions]:not([data-stale]) [data-suggestion=${JSON.stringify(label)}]`;
	await world.shows(item);
	await world.page.browser.settled(item);
	await world.page.browser.click(item);
}

/** The text of the composer's field. */
export const fieldText = (world: PageWorld) => world.page.browser.text("[data-message]");

/** Waits until the composer's field reads `text` (trimmed). */
export const fieldReads = (world: PageWorld, text: string) =>
	world.page.browser.wait(`document.querySelector("[data-message]").textContent.trim() === ${JSON.stringify(text)}`);
