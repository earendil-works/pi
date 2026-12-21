// The links `FileLinks` gives what it holds (`file-links.tsx`) on page stand-ins, over a machine's tree
// (`files-stand-in.ts`) in a session whose agent thing names its location, inside a session area of the test's own that
// records what it opens: a path links from its form alone (full, or in the session's folder), nothing asked while it
// draws; a press asks its machine once: a file opens in the File pane's pending tab as the machine named it, its line
// asked (`AskedLines`) for the pane to mark and bring into sight; a path naming no file there is searched for below the
// session's folder: the one file ending in it opens (a bare `app.ts` its `src/app.ts`), none is said in a popover at
// the link, which stays a link; a refusal (a file outside the folders a reader without Use may see) is said there,
// nothing opened; nothing links where the session shows without an area.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { constant, BACKGROUND_CONTEXT as context, ordered, sessionOf } from "@earendil-works/pi-roam/v1";
import { type MachineId, MachineV1, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import {
	AgentKind,
	ConversationInfo,
	ConversationSetting,
	SessionWorkspace,
} from "@earendil-works/pi-roam/v1/sessions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, standIn, standInRows } from "@earendil-works/pi-roam/v1/testing/page";
import { slotOf } from "@earendil-works/pi-roam/v1/web";
import { type SessionSide, SessionSideProvider, type SideOpenOptions } from "@earendil-works/pi-roam/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import type { ReactNode } from "react";
import { AskedLines } from "../asked-line.ts";
import type { FilesReach } from "../contract.ts";
import { FilePane, useFileLink } from "../contract.web.ts";
import { FileLinksPart } from "../file-links.tsx";
import { fileKey } from "../file-open.ts";
import { FakeFiles, FILES_WORDS } from "./files-stand-in.ts";

const pi = ids.workspace("pi");
const place = ids.workspace("deploy-fix");
const session = sessionOf(place);
const agent = ids.thing("agent", AgentKind);
const device = ids.thing("m1", ThisDevice);
const machine = device as unknown as MachineId;
const main = ids.conversation("1");

/** The session's folder: `/w` holding `a.txt` and `src/app.ts`. */
const DIR = "/w";

/** The session's one conversation, idle. */
const ROWS: readonly ConversationInfo[] = [
	{
		conversation: main,
		name: "agent-1",
		model: null,
		location: null,
		run: { kind: "idle" },
		lastActivityAt: ids.epochMs(1),
	},
];

/** A link to `path`, a button opening it at `line` once it links; its path as words before. */
function Probe({ path, line }: { readonly path: string; readonly line?: number }) {
	const open = useFileLink(path);
	return open === undefined ? (
		<span data-probe-words={path}>{path}</span>
	) : (
		<button data-probe-link={path} onClick={(event) => open(line, event.currentTarget)} type="button">
			{path}
		</button>
	);
}

describe("the links to a session's files", () => {
	let page: PageStandIns;
	/** What the session area opened: each entry, its value, and whether as the pending tab. */
	let opened: { readonly entry: unknown; readonly value: unknown; readonly pending: boolean }[];

	afterEach(() => page.close(context));

	/** A page on the session at `DIR`, its machine's tree seeded, reached as `reach` says (left out: Use). */
	const open = async (reach?: FilesReach) => {
		opened = [];
		const files = new FakeFiles(
			"/home/anna",
			{
				[`${DIR}/a.txt`]: { kind: "file", text: "first line" },
				[`${DIR}/src/app.ts`]: { kind: "file", text: "export const app = 1;" },
				"/home/anna/notes.txt": { kind: "file", text: "private" },
			},
			{ reach },
		);
		const conversations = standInRows("conversations", ordered(ConversationInfo, { key: ["conversation"] }), ROWS);
		const settings = standInRows("settings", ordered(ConversationSetting, { key: ["conversation"] }), []);
		page = await pageStandIns(
			{
				tree: {
					workspace: pi,
					kind: ids.kind("pi.things.pi"),
					name: "Root",
					things: [
						{
							thing: device,
							kind: ThisDevice.name,
							implements: MachineV1.name,
							name: "This device",
							ticks: ["use"],
						},
					],
					children: [
						{
							workspace: place,
							kind: SessionWorkspace.name,
							name: "Deploy fix",
							things: [{ thing: agent, kind: AgentKind.name, name: "Agents", ticks: ["read"] }],
						},
					],
				},
				facets: [FILES_WORDS],
				serve: [
					files,
					conversations,
					settings,
					standIn(AgentKind, ({ self, answer }) => ({
						conversations: conversations.list(self, "conversations").value,
						subagents: constant({ rows: [], moreAfter: false }),
						archivedSubagents: constant({ rows: [], moreAfter: false }),
						settings: settings.list(self, "settings").value,
						model: constant(null),
						location: constant({ machine, folder: DIR } as never),
						main: constant(main),
						setModel: (args, ctx) => answer("setModel", args, ctx),
						moveLocation: (args, ctx) => answer("moveLocation", args, ctx),
						setCompaction: (args, ctx) => answer("setCompaction", args, ctx),
						setMain: (args, ctx) => answer("setMain", args, ctx),
						addAgent: (args, ctx) => answer("addAgent", args, ctx),
						setTools: (args, ctx) => answer("setTools", args, ctx),
						archiveAgent: (args, ctx) => answer("archiveAgent", args, ctx),
					})),
				],
			},
			context,
		);
	};

	/** A session area recording what it opens. */
	const SIDE = {
		area: "area",
		open: (entry: unknown, value?: unknown, options?: SideOpenOptions) => {
			opened.push({ entry, value, pending: options?.pending === true });
		},
	} as SessionSide;

	/** `children` inside the session's links, in the session's area. */
	function InArea({ children }: { readonly children: ReactNode }) {
		return (
			<SessionSideProvider value={SIDE}>
				<FileLinksPart session={session}>{children}</FileLinksPart>
			</SessionSideProvider>
		);
	}

	/** The paths that link now. */
	const links = () => [...document.querySelectorAll("[data-probe-link]")].map((link) => link.textContent);

	it("links paths from their form, asking nothing; a press on one naming no file searches, says none, keeps the link", async () => {
		await open();
		page.render(
			<InArea>
				<Probe path="a.txt" />
				<Probe path="a.txt" />
				<Probe path={`${DIR}/src/app.ts`} />
				<Probe path="missing.ts" />
				<Probe path="src" />
				<Probe path="app.ts" />
			</InArea>,
		);
		const all = ["a.txt", "a.txt", `${DIR}/src/app.ts`, "missing.ts", "src", "app.ts"];
		await waitFor(() => assert.deepEqual(links(), all));
		const asked = () =>
			page.log.calls.filter((call) => call.method === "info" || call.method === "search").map((call) => call.method);
		assert.deepEqual(asked(), [], "drawing asks nothing");
		for (const path of ["missing.ts", "src"]) {
			const link = document.querySelector<HTMLElement>(`[data-probe-link="${path}"]`);
			assert.ok(link !== null);
			await page.user.click(link);
			await waitFor(() =>
				assert.match(document.querySelector("[data-files-link-none]")?.textContent ?? "", new RegExp(path), path),
			);
			await page.user.keyboard("{Escape}");
		}
		assert.deepEqual(links(), all, "every path still links");
		assert.equal(opened.length, 0, "nothing opened");
		await page.user.click(document.querySelector<HTMLElement>('[data-probe-link="app.ts"]')!);
		await waitFor(() => assert.equal(opened.length, 1, "the one file ending in it"));
		assert.deepEqual(opened[0]!.value, { machine, path: `${DIR}/src/app.ts` });
		assert.deepEqual(
			asked(),
			["info", "search", "info", "search", "info", "search"],
			"an info and a search per press",
		);
		assert.deepEqual(page.errors, []);
	});

	it("opens the file in the File pane's pending tab, its line asked for the pane", async () => {
		await open();
		page.render(
			<InArea>
				<Probe path="src/app.ts" line={12} />
			</InArea>,
		);
		const link = await waitFor(() => {
			const found = document.querySelector<HTMLElement>('[data-probe-link="src/app.ts"]');
			assert.ok(found !== null, "it links");
			return found;
		});
		await page.user.click(link);
		const spot = { machine, path: `${DIR}/src/app.ts` };
		await waitFor(() => assert.equal(opened.length, 1));
		assert.ok(opened[0]!.entry === FilePane, "the File pane");
		assert.deepEqual({ value: opened[0]!.value, pending: opened[0]!.pending }, { value: spot, pending: true });
		assert.deepEqual(slotOf(page.host, AskedLines, fileKey(spot)).read(), { line: 12, reveal: true });
		assert.deepEqual(page.errors, []);
	});

	it("says why a file outside the folders a reader without Use may see doesn't open", async () => {
		await open({ kind: "read", folders: [DIR] });
		page.render(
			<InArea>
				<Probe path="/home/anna/notes.txt" />
			</InArea>,
		);
		const link = await waitFor(() => {
			const found = document.querySelector<HTMLElement>('[data-probe-link="/home/anna/notes.txt"]');
			assert.ok(found !== null, "it links");
			return found;
		});
		await page.user.click(link);
		await waitFor(() =>
			assert.equal(
				document.querySelector("[data-files-link-refused]")?.textContent,
				"Only people who may use this machine can open files outside this place's folders.",
			),
		);
		assert.equal(opened.length, 0, "nothing opened");
		assert.deepEqual(page.errors, []);
	});

	it("links nothing where the session shows without an area", async () => {
		await open();
		page.render(
			<FileLinksPart session={session}>
				<Probe path="a.txt" />
			</FileLinksPart>,
		);
		await waitFor(() => assert.ok(document.querySelector('[data-probe-words="a.txt"]') !== null));
		assert.deepEqual(links(), []);
		assert.deepEqual(
			page.log.calls.filter((call) => call.method === "info"),
			[],
			"nothing asked",
		);
		assert.deepEqual(page.errors, []);
	});
});
