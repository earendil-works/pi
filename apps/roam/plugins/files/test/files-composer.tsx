// The composer with the `file` mention type in a component test's page (`file-mention-web`, `path-completion`, `attach`): the
// mentions world (`test/mentions-page.tsx`: Anna in the session "Deploy fix" in Team) with the files plugin's page facet,
// its agents working in a folder of This device's home, over the files a case has there (`machineTree`). The composer is
// the session's, writing in its main conversation, or the start screen's (a place's, with the location a session there
// would work at); its sends are kept for the case to read and answer.

import assert from "node:assert/strict";
import type { FolderPath, SessionId } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import type { SendPart } from "@earendil-works/pi-roam/v1/sessions";
import type { Viewport } from "@earendil-works/pi-roam/v1/testing";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { Composer, type HandOver, type SendHow } from "@earendil-works/pi-roam/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import { field, mentionsPage } from "../../../test/mentions-page.tsx";
import { Files } from "../contract.ts";
import { machineTree, type Node } from "./files-case.node.ts";
import { MAIN, moveTo, thisDevice } from "./files-page.tsx";

export { field, pick, write } from "../../../test/mentions-page.tsx";

/**
 * A send the case answers: its parts, its handover (the start screen's: the case hands it over to the session it
 * says), and how to settle it.
 */
export type Sent = {
	readonly parts: readonly SendPart[];
	readonly handOver: HandOver | undefined;
	readonly answer: (refused: boolean) => void;
};

/** A case's page: its composer and every send it made, in order; `move`: the session's agents work in `folder` now. */
export type FilesComposer = {
	readonly page: ComponentPage;
	readonly sent: Sent[];
	readonly session: SessionId;
	readonly machine: MachineId;
	/** This device's home folder. */
	readonly home: string;
	readonly move: (folder: string) => Promise<void>;
};

/**
 * Opens the composer over `files` below This device's home: the session's, its agents working in `works` there, or the
 * start screen's in Team (`start`), whose host's location is that folder (`null`: This device's home, by no folder).
 */
export async function filesComposer({
	viewport,
	files,
	start = false,
	works,
}: {
	readonly viewport?: Viewport;
	readonly files: Readonly<Record<string, Node>>;
	readonly start?: boolean;
	readonly works: string | null;
}): Promise<FilesComposer> {
	const { page, where, draft, machine, home } = await mentionsPage(
		{ builtIns: ["files"], probes: false, ...(viewport === undefined ? {} : { viewport }) },
		async (tree) => {
			const machine = await thisDevice(tree);
			const home = await machineTree(files);
			await moveTo(tree.things, tree.session, { machine, folder: works === null ? home : `${home}/${works}` });
			return { machine, home };
		},
	);
	const { session } = where;
	const sent: Sent[] = [];
	const send = (parts: readonly SendPart[], _how: SendHow, _context: unknown, handOver?: HandOver) =>
		new Promise<null>((resolve, reject) =>
			sent.push({
				parts,
				handOver,
				answer: (refused) => (refused ? reject(new Error("refused")) : resolve(null)),
			}),
		);
	const location: Location | null = works === null ? null : { machine, folder: `${home}/${works}` as FolderPath };
	page.render(
		start ? (
			<Composer draft={`start/${page.team}`} location={location} send={send} where={{ workspace: page.team }} />
		) : (
			<Composer draft={draft} send={send} where={{ ...where, conversation: MAIN }} />
		),
	);
	await page.screen.findByRole("textbox", { name: "Message" });
	return { page, sent, session, machine, home, move: (folder) => moveTo(page.things, session, { machine, folder }) };
}

/** The suggestion `label` answering the current query. */
export const item = (label: string) =>
	document.querySelector<HTMLElement>(
		`[data-suggestions]:not([data-stale]) [data-suggestion=${JSON.stringify(label)}]`,
	);

/** Waits until suggestion `label` answers the current query (`message` names the wait). */
export const offers = (label: string, message = `${label} offered`) =>
	waitFor(() => assert.ok(item(label) !== null, message));

/** Goes into folder `label` by a press on its row's arrow, once the list answers the current query. */
export async function goInto(page: ComponentPage, label: string): Promise<void> {
	await offers(label);
	await page.user.click(item(label)!.querySelector<HTMLElement>("[data-suggestion-enter]")!);
}

/** Types `letters` in one task, each an input of its own: within the pause a search waits for. */
export function burst(letters: string): void {
	for (const letter of letters)
		if (!document.execCommand("insertText", false, letter)) throw new Error(`the field took no ${letter}`);
}

/** The said text of the field's file chip, its `@<label>` (none: `""`). */
export const chipText = () =>
	document.querySelector('[data-message] [data-mention-type="pi.files.file"] [data-file-chip="said"]')?.textContent ??
	"";

/** Waits until the field holds a file chip reading `text` (`message` names the wait). */
export const chipped = (text: string, message = `the chip ${text}`) =>
	waitFor(() => assert.equal(chipText(), text, message));

/** Waits until the field reads `text` (trimmed; `message` names the wait). */
export const reads = (text: string, message = `the field reads ${text}`) =>
	waitFor(() => assert.equal(field().textContent?.trim(), text, message));

/** The case's sends' parts, a mention as `{type, label, subject}`. */
export const sentParts = (sent: readonly Sent[]) =>
	sent.map(({ parts }) =>
		parts.map((part) =>
			typeof part === "string" ? part : { type: part.type, label: part.label, subject: part.subject },
		),
	);

/** Sends the field, waiting until the composer made its `count`th send. */
export async function sends(page: ComponentPage, sent: readonly Sent[], count: number): Promise<void> {
	await page.user.click(document.querySelector<HTMLElement>("[data-composer-send]")!);
	await waitFor(() => assert.equal(sent.length, count, "sent"));
}

/** The page's calls of `method` on This device's files: each its params and argument, in order. */
export const calls = (page: ComponentPage, method: string) =>
	page.calls.log
		.filter((call) => call.contract === Files.name && call.method === method)
		.map(({ params, args }) => ({ params, args: args[0] }));
