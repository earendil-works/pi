// What two copies of a contract file's code hand each other outside any contract keeps its format, both ways: a plugin
// written for 1.12.0 carries that release's functions, and today's Pi writes and reads the same stored messages, drags,
// copies, kept pane trees and carry-over file. Each is written by one and read by the other. A format that has to change
// gets a name or a type of its own beside the old one. The drag onto a pane layout: `test/plugins/test-app`.

import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import * as harnessNow from "@earendil-works/pi-roam/v1/harness";
import * as backupNow from "@earendil-works/pi-roam/v1/server/backup";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import type * as layoutNow from "@earendil-works/pi-roam/v1/web/layout";
import type * as mentionsNow from "@earendil-works/pi-roam/v1/web/mentions";
import type { CarryOverFile } from "../plugins/backup/own.server.ts";
import { loadPageModules } from "../scripts/contracts/page-modules.ts";
import { releasedModules } from "../scripts/contracts/released-packages.ts";
import { haveReleased, RELEASED } from "./released-package.ts";

type Harness = typeof harnessNow;
type Backup = typeof backupNow;
type Layout = typeof layoutNow;
type Mentions = typeof mentionsNow;

/** The code of 1.12.0's contract files, and today's. */
type Code = {
	readonly harness: Harness;
	readonly backup: Backup;
	readonly layout: Layout;
	readonly mentions: Mentions;
};
let then: Code;
let now: Code;

/** The address `mention-drag.ts` puts on a drag: a page's. */
const page = globalThis as { location?: { readonly origin: string } };

before(async () => {
	await haveReleased("1.12.0");
	loadPageModules();
	const old = await releasedModules(
		join(RELEASED, "1.12.0"),
		"plugins/harness/contract",
		"plugins/backup/contract.server",
		"plugins/layout/contract.web",
		"plugins/mentions/contract.web",
	);
	// The files 1.12.0 was released with: their exports are of its types, which today's keep.
	then = {
		harness: old["plugins/harness/contract"] as Harness,
		backup: old["plugins/backup/contract.server"] as Backup,
		layout: old["plugins/layout/contract.web"] as Layout,
		mentions: old["plugins/mentions/contract.web"] as Mentions,
	};
	// Here, not above: a page's modules load only once `loadPageModules` ran.
	const layout: Layout = await import("@earendil-works/pi-roam/v1/web/layout");
	const mentions: Mentions = await import("@earendil-works/pi-roam/v1/web/mentions");
	now = { harness: harnessNow, backup: backupNow, layout, mentions };
	page.location = { origin: "https://pi.test" };
});

after(() => {
	delete page.location;
});

/** Each way a value goes: who writes it, who reads it. */
const WAYS = [
	["1.12.0 writes, today's Pi reads", () => [then, now]],
	["today's Pi writes, 1.12.0 reads", () => [now, then]],
] as const;

/** `value` as it is stored or sent. */
const json = <T>(value: T): T => JSON.parse(JSON.stringify(value));

for (const [way, pair] of WAYS)
	describe(way, () => {
		it("a message's stored entry: who said it, its words, what it mentions, the chat with it", () => {
			const [writer, reader] = pair().map(({ harness }) => harness) as [Harness, Harness];
			const author = { kind: "person", name: "Ann", person: ids.person("ann") } as const;
			const mention = {
				mention: { type: "file", subject: null, label: "file", at: 0, end: 5, outcome: "expanded" },
				content: [{ type: "text", text: "METADATA" }],
			} as unknown as Parameters<Harness["inputDraft"]>[2][number];
			const chat = { text: "CHAT", messages: 1 };
			const { content, entry } = json(writer.inputDraft(author, "@file yes", [mention], undefined, chat));
			assert.deepEqual(reader.inputAuthor(entry), author);
			assert.deepEqual(reader.saidParts(content as never[], entry), [{ type: "text", text: "@file yes" }]);
			assert.equal(reader.inputMentions(entry).length, 1);
			assert.equal(reader.inputChat(entry)?.messages, 1);
			const drawn = json(writer.inputDraft(author, "news", [], { kind: "news", data: { payload: "data" } }));
			assert.deepEqual(reader.drawnInput(drawn.entry), { author, data: { payload: "data" } });
		});

		it("mentions dragged and copied", () => {
			const [writer, reader] = pair().map(({ mentions }) => mentions) as [Mentions, Mentions];
			const data = transfer();
			const mention = { kind: "mention", type: "file", label: "File", subject: { id: "a" } } as const;
			type Dragged = Parameters<Mentions["dragMentions"]>[1];
			const dragged = { from: ids.workspace("w1"), mentions: [mention] } as unknown as Dragged;
			writer.dragMentions(data, dragged, "File");
			writer.copyMentionParts(data, ["see ", dragged.mentions[0]!]);
			assert.ok(reader.carriesMentions(data) && reader.carriesMentions(data, [dragged.mentions[0]!.type]));
			assert.deepEqual(reader.droppedMentions(data), dragged);
			assert.deepEqual(reader.pastedMentionParts(data), ["see ", mention]);
		});

		it("a kept pane tree", () => {
			const [writer, reader] = pair().map(({ layout }) => layout) as [Layout, Layout];
			const panes = ["a", "b"] as unknown as Parameters<Layout["paneTree"]>[0];
			const tree = writer.paneTree(panes);
			assert.deepEqual(reader.parsePaneTree(json(tree)), tree);
		});
	});

it("the carry-over file a restore writes is read by 1.12.0's `carryOverPending`, with all it can hold", async () => {
	const dir = await mkdtemp(join(tmpdir(), "carry-over-"));
	try {
		const record = { name: "acme.keys", stage: "sign-ins", applied: false } as const;
		const sealed = [{ vault: ids.thing("v"), fingerprint: "a".repeat(64), nonce: "", ciphertext: "", tag: "" }];
		// Every field there is: one added to the file is missing here, and 1.12.0 takes no field it doesn't know.
		const file: Required<CarryOverFile> = {
			version: 1,
			records: [{ ...record, sealed } satisfies Required<CarryOverFile["records"][number]>],
			cleanups: [{ name: "acme.other", checkpoint: null }],
		};
		await writeFile(join(dir, now.backup.CARRY_OVER_FILE), JSON.stringify(file));
		for (const { backup } of [then, now]) {
			assert.equal(backup.CARRY_OVER_FILE, now.backup.CARRY_OVER_FILE);
			assert.equal(await backup.carryOverPending(dir, "acme.keys"), true);
			assert.equal(await backup.carryOverPending(dir, "acme.none"), false);
		}
	} finally {
		await rm(dir, { recursive: true });
	}
});

/** A drag's or a copy's data, as a browser holds it: text by type. */
function transfer(): DataTransfer {
	const held = new Map<string, string>();
	return {
		get types() {
			return [...held.keys()];
		},
		setData: (type: string, text: string) => void held.set(type, text),
		getData: (type: string) => held.get(type) ?? "",
		effectAllowed: "none",
	} as unknown as DataTransfer;
}
