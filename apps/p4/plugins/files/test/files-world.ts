// The Files pane's page tests' world (test code): a page on a session whose location is a folder of the case's own,
// and the helpers the pane's cases share (where the pane shows, a pick, a drop, a held call, what the tree lists).

import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	BACKGROUND_CONTEXT as context,
	type SessionId,
	sessionOf,
	until,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { Project } from "@earendil-works/p4/v1/coding";
import { type MachineId, MachineV1, ThisDevice } from "@earendil-works/p4/v1/environments";
import { OneThing } from "@earendil-works/p4/v1/server";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { ids, type OpenedPage, openPage, TEST_MODEL_PROVIDER, type Viewport } from "@earendil-works/p4/v1/testing";
import { ThingsStore } from "../../../src/things/contract.server.ts";
import { NO_PARENT } from "../../../src/things/tables.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { within } from "../../../test/until.ts";
import { starterOpensWith } from "../../coding/test/starter-coding.ts";
import { AgentStore } from "../../sessions/store.ts";
import { recordHistory } from "../../things/test/test-app-page.ts";

/**
 * The Files pane's part (`FilesPane.part`, `contract.web.ts`), spelled out: that module reaches `/v1/web`, which Node
 * can't load outside a page (its components are `.tsx`).
 */
export const PANE = "pi.files.pane";

/** The File pane's part (`FilePane.part`), spelled out as `PANE` is. */
export const FILE = "pi.files.file";

/** Writes a finished tool call into a session's conversation. */
const ANSWER = "test/plugins/transcript-answer";

/** A page on a session whose location is a folder of the case's own, `dir`, holding `a.txt` and `src/app.ts`. */
export type FilesWorld = {
	readonly page: OpenedPage;
	readonly path: readonly WorkspaceId[];
	readonly session: SessionId;
	readonly device: MachineId;
	readonly dir: string;
	close(): Promise<void>;
};

/**
 * How a case's session starts: at the case's folder (`at`), or with no location, read by the owner (`nowhere`) or by
 * Leo, an editor of the project who sees no This device (`hidden`).
 */
export type Start = "at" | "nowhere" | "hidden";

/** The world at `viewport` with its session started as `start`, its page recording history. */
export async function filesWorld(viewport: Viewport, start: Start = "at"): Promise<FilesWorld> {
	const dir = await realpath(await mkdtemp(join(tmpdir(), "p4-files-pane-")));
	await writeFile(join(dir, "a.txt"), "first line");
	await mkdir(join(dir, "src"));
	await writeFile(join(dir, "src", "app.ts"), "export const app = 1;");
	// Not made yet: the ids before the rows are made.
	const made = { path: [] as WorkspaceId[], session: ids.session(""), device: ids.thing("", MachineV1) };
	const page = await openPage(
		{
			plugins: [TEST_MODEL_PROVIDER, ANSWER],
			viewport,
			as: (server, ctx) =>
				server.host.root(async (rctx) => {
					const store = await rctx.get(ThingsStore, {});
					const pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, ctx)).items[0]!.workspace;
					const one = await rctx.get(OneThing, { kind: ThisDevice.name });
					// This device's one thing is a machine.
					made.device = (await until(
						one.thing,
						(thing) => thing !== "",
						within("This device", rctx),
					)) as MachineId;
					await starterOpensWith(store, pi, ctx);
					const make = (kind: typeof Project.name, workspace: WorkspaceId, name: string, input: object) =>
						store.makeWorkspace({ kind, workspace, name, input, by: BY }, ctx);
					const project = await make(Project.name, pi, "webshop", { folder: dir });
					const location = { machine: made.device, folder: dir };
					made.session = sessionOf(await make(SessionWorkspace.name, project, "Deploy fix", { location }));
					made.path = [pi, project, made.session];
					if (start !== "at") {
						const agents = await rctx.get(AgentStore, {});
						const [agent] = (await agents.agents.ofSession.page({ session: made.session }, 1, ctx)).items;
						await agents.moveLocation({ agentThing: agent!.agentThing, location: null }, ctx);
					}
					const owner = (await store.machineOwner({}, ctx)).person;
					if (start !== "hidden") return { kind: "person", person: owner, name: "Anna" } as const;
					const { link } = await store.createInvite(
						{ workspace: project, role: "editor", by: { kind: "person", person: owner } },
						ctx,
					);
					const redeemed = await store.redeemInvite({ link, name: "Leo" }, ctx);
					if (redeemed.kind !== "made") throw new Error(`an invite redeemed as ${redeemed.kind}`);
					const party = { kind: "person", person: redeemed.person } as const;
					await store.setRole({ workspace: pi, thing: made.device, party, role: "none", source: BY, by: BY }, ctx);
					return { kind: "person", person: redeemed.person, name: "Leo" } as const;
				}, ctx),
		},
		context,
	);
	await recordHistory(page);
	return {
		page,
		...made,
		dir,
		close: async () => {
			await page.close(context);
			await rm(dir, { recursive: true, force: true });
		},
	};
}

/** The piece of pane `part` (the Files pane's, else the File pane's) for `path` on This device. */
export const piece = (w: FilesWorld, path: string, part = PANE) => [
	"~side",
	part,
	w.device,
	...path.split("/").filter(Boolean),
];

/** Waits until the pane shows `path`. */
export const showing = (w: FilesWorld, path: string) =>
	w.page.browser.wait(`document.querySelector(${JSON.stringify(`[data-files-path="${path}"]`)}) !== null`);

/** Waits until the pane shows a file's text holding `text`. */
export const text = (w: FilesWorld, words: string) =>
	w.page.browser.wait(
		`document.querySelector("[data-files-text]")?.textContent.includes(${JSON.stringify(words)}) === true`,
	);

/** Picks the files at `paths` in the folder's file picker, as the device's picker would. */
export async function pick(w: FilesWorld, paths: readonly string[]): Promise<void> {
	const { result } = (await w.page.browser.call("Runtime.evaluate", {
		expression: `document.querySelector("[data-files-upload-input]")`,
	})) as { readonly result: { readonly objectId: string } };
	await w.page.browser.call("DOM.setFileInputFiles", { files: paths, objectId: result.objectId });
}

/**
 * Drops a file named `name` holding `text` on the tree's free space (its root), or on the row `on` selects: dragged
 * over it first, as the device does.
 */
export async function drop(w: FilesWorld, name: string, text: string, on = "[data-files-drop]"): Promise<void> {
	await w.page.browser.evaluate(`(() => {
		const files = new DataTransfer();
		files.items.add(new File([${JSON.stringify(text)}], ${JSON.stringify(name)}));
		const target = document.querySelector(${JSON.stringify(on)});
		target.dispatchEvent(new DragEvent("dragover", { dataTransfer: files, bubbles: true, cancelable: true }));
		target.dispatchEvent(new DragEvent("drop", { dataTransfer: files, bubbles: true, cancelable: true }));
	})()`);
}

/**
 * Holds back the `nth` frame the page's links send naming `text` (a call's arguments name the file), until
 * `window.heldCall()` sends it.
 */
export async function holdCall(w: FilesWorld, text: string, nth: number): Promise<void> {
	await w.page.browser.evaluate(`(() => {
		const send = WebSocket.prototype.send;
		let seen = 0;
		WebSocket.prototype.send = function (data) {
			const bytes = typeof data === "string" ? new TextEncoder().encode(data) : new Uint8Array(data.buffer ?? data);
			if (new TextDecoder().decode(bytes).includes(${JSON.stringify(text)}) && ++seen === ${nth}) {
				window.heldCall = () => send.call(this, data);
				return;
			}
			return send.call(this, data);
		};
	})()`);
}

/** How many `f…` entries (the case's many files) the tree shows. */
export const entries = (w: FilesWorld) =>
	w.page.browser.evaluate<number>(
		`[...document.querySelectorAll("[data-files-entry]")].filter((row) => row.dataset.filesEntry.startsWith("f")).length`,
	);

/** Waits until the folder lists `name`. */
export const lists = (w: FilesWorld, name: string) =>
	w.page.browser.wait(`document.querySelector(${JSON.stringify(`[data-files-entry="${name}"]`)}) !== null`);

/** Ends a case: nothing failed on the page or the server. */
export function noErrors(w: FilesWorld): void {
	assert.deepEqual(w.page.browser.errors, []);
	assert.deepEqual(w.page.server.errors, []);
}
