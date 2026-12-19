// The start screen's world for its browser tests of files attached before the first send (`start-attach`,
// `start-send`, `start-retry`, `start-apply`): the coding world with the answer writer and a model, its page on the
// start screen at p3; the screen's selectors; what the server holds of a session (its uploads, its location, what the
// model got); and a plugin apply of a copy of the transcript plugin.

import assert from "node:assert/strict";
import { mkdir, readdir, readFile, realpath, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
	BACKGROUND_CONTEXT as context,
	idOf,
	type SessionId,
	ThingsList,
	until,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/p4/v1";
import { envPathsOn } from "@earendil-works/p4/v1/server";
import { AgentConversation, AgentKind } from "@earendil-works/p4/v1/sessions";
import {
	owner,
	ROOT_CONVERSATION,
	SHOTS,
	testModelProvider,
	type Viewport,
	within,
} from "@earendil-works/p4/v1/testing";
import type { ConversationView } from "@earendil-works/p4/v1/worker";
import { type CodingWorld, codingWorld } from "../../../test/coding-world.ts";
import { recordFrames } from "../../../test/page-tools.ts";
import { pasteFiles, plainFile } from "../../../test/page-uploads.ts";
import { eventually } from "../../../test/until.ts";

/** The start screen's block, its field and its Send. */
export const BLOCK = "[data-coding-start-composer]";
export const FIELD = `${BLOCK} [data-message]`;
export const SEND = `${BLOCK} [data-composer-send]`;

/** The answer writer the coding frame's tests load beside the test model provider. */
export const ANSWER = "test/plugins/transcript-answer";

/** The workspaces right below `parent`, as the server. */
export async function children(w: CodingWorld, parent: WorkspaceId): Promise<readonly WorkspaceId[]> {
	const rows = await w.store(async (store, ctx) => await store.children(parent, ctx));
	return rows.map(({ workspace }) => workspace);
}

/** The world with a model to answer, its page on the start screen at p3, drawn for good (`plugins`: the test's own). */
export async function startWorld(
	viewport: Viewport,
	options: {
		readonly colorScheme?: "light" | "dark";
		readonly plugins?: readonly string[];
		readonly shipped?: readonly string[];
		readonly leaveOut?: readonly string[];
	} = {},
): Promise<CodingWorld> {
	const w = await codingWorld(
		viewport,
		options.colorScheme ?? "light",
		"owner",
		[ANSWER, ...(options.plugins ?? [])],
		options.leaveOut,
		options.shipped,
	);
	await testModelProvider(w.page.server, { workspace: w.pi, by: await owner(w.page.server, context) }, context);
	await recordFrames(w.page);
	await w.page.open(`/-/~new/${w.p3}?app=pi.coding.app`);
	await w.page.browser.wait(`document.querySelector(${JSON.stringify(PICK_FOLDER)}) !== null`);
	await w.page.browser.settled(FIELD);
	return w;
}

/** The session made below p3 since `before` (once there). */
export async function madeSince(w: CodingWorld, before: readonly WorkspaceId[]): Promise<SessionId> {
	const now = await eventually(
		() => children(w, w.p3),
		(rows) => rows.length === before.length + 1,
	);
	return now.find((each) => !before.includes(each)) as SessionId;
}

/** Session `session`'s uploads folder on This device, and the names in it (none while it isn't there). */
export async function uploaded(w: CodingWorld, session: SessionId) {
	const home = await realpath(w.page.server.home);
	const folder = join(envPathsOn(process.platform, process.env, home).uploads, session);
	const names = await readdir(folder).catch(() => []);
	return { folder, names: names.sort() };
}

/** Where session `session`'s agent works, as the server holds it. */
export function locationOf(w: CodingWorld, session: SessionId) {
	return w.page.server.host.root(async (ctx) => {
		const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
		const [row] = (await until(things.list, (list) => list.rows.length > 0, within("A's row", ctx))).rows;
		const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
		return until(agent.location, (at) => at !== undefined, within("the session's location", ctx));
	}, context);
}

/** Whether the main conversation's newest input gave the model an image block (the feed shows it emptied, an image). */
export function sentImage(w: CodingWorld, session: SessionId): Promise<boolean> {
	return w.page.server.host.root(async (ctx) => {
		const feed = withTicks(await ctx.get(AgentConversation, { session, conversation: ROOT_CONVERSATION }), "read")!;
		type Shown = {
			readonly role: string;
			readonly content: readonly { readonly emptied?: { readonly type: string } }[];
		};
		const hasImage = (view: unknown) =>
			view !== null &&
			(view as ConversationView).entries.some((entry) =>
				((entry as { readonly model?: readonly Shown[] }).model ?? []).some(
					(message) => message.role === "user" && message.content.some((block) => block.emptied?.type === "image"),
				),
			);
		await until(feed.view, hasImage, within("the input's image block", ctx));
		return true;
	}, context);
}

/** Once the main conversation of session `session` has an input from a person, as the server holds it. */
export function inputArrived(w: CodingWorld, session: SessionId): Promise<boolean> {
	return w.page.server.host.root(async (ctx) => {
		const feed = withTicks(await ctx.get(AgentConversation, { session, conversation: ROOT_CONVERSATION }), "read")!;
		const hasInput = (view: unknown) =>
			view !== null &&
			(view as ConversationView).entries.some((entry) =>
				((entry as { readonly model?: readonly { readonly role: string }[] }).model ?? []).some(
					(message) => message.role === "user",
				),
			);
		await until(feed.view, hasInput, within("the first input", ctx));
		return true;
	}, context);
}

/** Writes the page's look in state `state` at its form. */
export async function shot(w: CodingWorld, state: string, form: string): Promise<void> {
	await mkdir(SHOTS, { recursive: true });
	await w.page.browser.screenshot(join(SHOTS, `start-attach-${state}-${form}.png`));
}

/** An upload chip in the field in state `state`. */
export const chip = (state: string) => `${FIELD} [data-chip-kind="upload"][data-upload="${state}"]`;

/** A page expression: how many elements `selector` selects. */
export const count = (selector: string) => `document.querySelectorAll(${JSON.stringify(selector)}).length`;

/** The pill showing where the session works (a folder other than the project's own). */
export const LOCATION = `${BLOCK} [data-sessions-location]`;
/** "Change folder" beside a project working in its own folder (no folder named). */
export const CHANGE_FOLDER = `${BLOCK} [data-coding-start-change-folder]`;
/** What opens the location page at a project: the pill, or "Change folder" at its own folder. */
export const PICK_FOLDER = `${LOCATION}, ${CHANGE_FOLDER}`;
/** Where it shows the session works: the pill, "Change folder", or read only (a kept session's). */
export const SHOWN = `${PICK_FOLDER}, ${BLOCK} [data-sessions-location-words]`;

/** A page expression: the element `selector` selects (or `null`). */
export const q = (selector: string) => `document.querySelector(${JSON.stringify(selector)})`;

/** The file mentions of the messages sent in the session shown. */
export const SENT = '[data-coding-session] [data-transcript-user] [data-mention-open="pi.files.file"]';

/**
 * The start screen with Pi's Settings visited once (so Forward later closes the start screen at once), the words
 * "send me " and a pending keep.txt in its field.
 */
export async function startedDraft(viewport: Viewport): Promise<CodingWorld> {
	const w = await startWorld(viewport);
	const { browser } = w.page;
	if (viewport.phone) {
		await browser.click("[data-coding-rail-open]");
		await browser.settled("[data-coding-drawer]");
	}
	await browser.click('[data-coding-pi-settings="off"]');
	await browser.wait(`${q("[data-coding-place-settings]")} !== null`);
	await browser.back();
	await browser.wait(`${q(FIELD)} !== null && ${q(SHOWN)} !== null`);
	await browser.settled(FIELD);
	await browser.type(FIELD, "send me ");
	await pasteFiles(browser, FIELD, [plainFile("keep.txt", "ten letters")]);
	await browser.wait(`${count(chip("pending"))} === 1`);
	return w;
}

/** Leaves the start screen (Forward to Pi's Settings) and comes back to it, drawn for good. */
export async function leaveAndReturn(w: CodingWorld): Promise<void> {
	const { browser } = w.page;
	await browser.forward();
	await browser.wait(`${q("[data-coding-place-settings]")} !== null`);
	await browser.back();
	await browser.wait(`${q(FIELD)} !== null && ${q(SHOWN)} !== null`);
	await browser.settled(FIELD);
}

/** Changes the copy of the transcript plugin at `dir` and applies it, its page code then the new one (again and again). */
export async function apply(w: CodingWorld, dir: string): Promise<void> {
	await w.page.browser.evaluate("window.applied = false");
	const web = join(dir, "web.tsx");
	await writeFile(web, `${await readFile(web, "utf8")}\nwindow.applied = true;\n`);
	await until(w.page.server.plugins, ({ set, dirty }) => set || dirty.length > 0, context);
	assert.equal((await w.page.server.apply(context)).stopped, undefined);
	await w.page.browser.wait("window.applied === true");
}

/** A test plugin's page facet: an `attach` part saying `loading` in a session (counted in `window.laterParts`). */
export const LATER_PART = `import { defineFacet } from "@earendil-works/p4/v1";
import { composerPart } from "@earendil-works/p4/v1/web/transcript";
import { useEffect } from "react";

export function Later({ where, report }) {
	useEffect(() => {
		if (where.session === undefined) return;
		report({ kind: "loading" });
		window.laterParts = (window.laterParts ?? 0) + 1;
		return () => {
			window.laterParts -= 1;
		};
	}, [where, report]);
	return null;
}

export default defineFacet((_host, self) => {
	composerPart(self, { slot: "attach", part: "attach-later.attach", component: Later });
	return {};
});
`;
