// The composer with the `file` mention type on page stand-ins, for the files plugin's composer cases
// (`file-mention-web.stand-ins.test.tsx`, `path-completion.stand-ins.test.tsx`): the mentions world (`test/mentions-stand-ins.ts`: Anna in
// the session "Deploy fix" in Team) with the files plugin's page facet, This device at Pi (`m1`), the session's agent
// thing working at a folder of the case's tree (its main conversation `1`; `move` has it work at another), and the
// case's machine (`FakeFiles`). The
// composer is the session's, writing in its main conversation, or the start screen's (a place's, with the location a
// session there would work at); its sends are kept for the case to read and answer.

import assert from "node:assert/strict";
import { type Context, constant, ordered } from "@earendil-works/pi-roam/v1";
import { type MachineId, MachineV1, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { AgentKind, ConversationInfo, ConversationSetting, type SendPart } from "@earendil-works/pi-roam/v1/sessions";
import { ids, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { insertText, type PageStandIns, standIn, standInRows } from "@earendil-works/pi-roam/v1/testing/page";
import { Composer, type HandOver, type SendHow } from "@earendil-works/pi-roam/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import { conversationStandIn } from "../../../test/conversation-stand-in.ts";
import { mentionsStandIns, SESSION, SESSION_PLACE, TEAM } from "../../../test/mentions-stand-ins.ts";
import type { FakeFiles } from "./files-stand-in.ts";

/** This device, the machine every case's files are on. */
export const DEVICE = ids.thing("m1", ThisDevice);
export const MACHINE = DEVICE as unknown as MachineId;

/** The session's main conversation. */
export const MAIN = ids.conversation("1");

/** The session's agent thing. */
const AGENT = ids.thing("agent", AgentKind);

/** The session's one conversation, idle. */
const ROWS: readonly ConversationInfo[] = [
	{
		conversation: MAIN,
		name: "agent-1",
		model: null,
		location: null,
		run: { kind: "idle" },
		lastActivityAt: ids.epochMs(1),
	},
];

/**
 * A send the case answers: its parts, its handover (the start screen's: the case hands it over to the session it
 * says), and how to settle it.
 */
export type Sent = {
	readonly parts: readonly SendPart[];
	readonly handOver: HandOver | undefined;
	readonly answer: (refused: boolean) => void;
};

/**
 * Where the composer is: the session's (its agent thing working at `folder`), or the start screen's in Team, at
 * `folder` on This device (`null`: the location its host chose is This device's home).
 */
export type ComposerAt =
	| { readonly kind: "session"; readonly folder: string }
	| { readonly kind: "start"; readonly folder: string | null };

/**
 * A case's page: its composer, every send it made, in order, `move`: the session's agents work at `folder` now, and
 * `close`: closes what the page's stand-ins hold beside it (after the page closed).
 */
export type FilesComposer = {
	readonly page: PageStandIns;
	readonly sent: Sent[];
	readonly move: (folder: string) => void;
	readonly close: (context: Context) => Promise<void>;
};

/** Opens the composer `at` over `files` at `viewport`; `opened` gets the page at once (the case's teardown). */
export async function filesComposer(
	viewport: Viewport,
	files: FakeFiles,
	at: ComposerAt,
	context: Context,
	opened: (page: PageStandIns) => void,
): Promise<FilesComposer> {
	const conversations = standInRows("conversations", ordered(ConversationInfo, { key: ["conversation"] }), ROWS);
	const settings = standInRows("settings", ordered(ConversationSetting, { key: ["conversation"] }), []);
	const location = at.folder === null ? null : { machine: MACHINE, folder: ids.folder(at.folder) };
	// The agent thing's location as the page holds it (one object: one person, one thing), once it is held.
	let move = (_folder: string) => {};
	// The start screen's send goes on into the session it made: its conversation, held with Send (closed with the page).
	const conversation = at.kind === "start" ? await conversationStandIn(SESSION, context) : undefined;
	const page = await mentionsStandIns(
		viewport,
		context,
		{},
		{
			builtIns: ["files"],
			probes: false,
			piThings: [
				{ thing: DEVICE, kind: ThisDevice.name, implements: MachineV1.name, name: "This device", ticks: ["use"] },
			],
			sessionThings: [{ thing: AGENT, kind: AgentKind.name, name: "Agents", ticks: ["read"] }],
			serve: [
				...(conversation === undefined ? [] : [conversation.standIn]),
				files,
				conversations,
				settings,
				standIn(AgentKind, ({ self, answer }) => {
					const works = self.writable(location);
					move = (folder) => works.set({ machine: MACHINE, folder: ids.folder(folder) });
					return {
						conversations: conversations.list(self, "conversations").value,
						subagents: constant({ rows: [], moreAfter: false }),
						archivedSubagents: constant({ rows: [], moreAfter: false }),
						settings: settings.list(self, "settings").value,
						model: constant(null),
						location: self.derive([works], ([at]) => at),
						main: constant(MAIN),
						setModel: (args, ctx) => answer("setModel", args, ctx),
						moveLocation: (args, ctx) => answer("moveLocation", args, ctx),
						setCompaction: (args, ctx) => answer("setCompaction", args, ctx),
						setMain: (args, ctx) => answer("setMain", args, ctx),
						addAgent: (args, ctx) => answer("addAgent", args, ctx),
						setTools: (args, ctx) => answer("setTools", args, ctx),
						archiveAgent: (args, ctx) => answer("archiveAgent", args, ctx),
					};
				}),
			],
		},
	);
	opened(page);
	const sent: Sent[] = [];
	const send = (parts: readonly SendPart[], _how: SendHow, _context: Context, handOver?: HandOver) =>
		new Promise<null>((resolve, reject) =>
			sent.push({
				parts,
				handOver,
				answer: (refused) => (refused ? reject(new Error("refused")) : resolve(null)),
			}),
		);
	page.render(
		at.kind === "session" ? (
			<Composer
				draft={`${SESSION}/1`}
				send={send}
				where={{ workspace: SESSION_PLACE, session: SESSION, conversation: MAIN }}
			/>
		) : (
			<Composer draft={`start/${TEAM}`} location={location} send={send} where={{ workspace: TEAM }} />
		),
	);
	await page.screen.findByRole("textbox", { name: "Message" });
	return {
		page,
		sent,
		move: (folder) => move(folder),
		close: async (ctx) => {
			await conversation?.close(ctx);
		},
	};
}

/** The composer's field. */
export const field = () => document.querySelector<HTMLElement>("[data-message]")!;

/**
 * Writes `text` into the field at its caret in one input (focusing it first if it isn't), as the browser cases'
 * `Input.insertText` does: no key events, so no list answers a prefix of it on the way.
 */
export async function type(page: PageStandIns, text: string): Promise<void> {
	if (document.activeElement !== field()) await page.user.click(field());
	insertText(field(), text);
}

/** The suggestion `label` answering the current query. */
export const item = (label: string) =>
	document.querySelector<HTMLElement>(
		`[data-suggestions]:not([data-stale]) [data-suggestion=${JSON.stringify(label)}]`,
	);

/** Waits until suggestion `label` answers the current query (`message` names the wait). */
export const offers = (label: string, message = `${label} offered`) =>
	waitFor(() => assert.ok(item(label) !== null, message));

/** Picks suggestion `label` by a press on its row, once the list answers the current query. */
export async function pick(page: PageStandIns, label: string): Promise<void> {
	await offers(label);
	await page.user.click(item(label)!);
}

/** Goes into folder `label` by a press on its row's arrow, once the list answers the current query. */
export async function goInto(page: PageStandIns, label: string): Promise<void> {
	await offers(label);
	await page.user.click(item(label)!.querySelector<HTMLElement>("[data-suggestion-enter]")!);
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
export async function sends(page: PageStandIns, sent: readonly Sent[], count: number): Promise<void> {
	await page.user.click(document.querySelector<HTMLElement>("[data-composer-send]")!);
	await waitFor(() => assert.equal(sent.length, count, "sent"));
}
