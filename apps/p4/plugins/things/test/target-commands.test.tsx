// The commands on a hosted view's target (`target-commands.tsx`) on page stand-ins: a hosted view of `C` (the test
// app's child place, `HostedView` in a main area drawn as the chrome's frame draws it: with nothing focused a press goes
// into the view), the commands plugin loaded, run from the command menu: Copy link copies the target's link,
// absolute, at the Pi's public origin when one is named (`PublicOrigin`), offered only once that origin answered (the
// menu open meanwhile offers it then, never copying the page's own address before); Share… opens the place's Share in its sheet once the menu closed, on an entry of its own, Back closing it;
// Copy invite link… lists the roles a link may give, and a pick makes an invite link to the place (`Workspace.invite`)
// and copies it, absolute; a reader without Share there isn't offered it; none of them where no view is shown. A refused
// clipboard write or invite is said in the failure notice (each handler answers its call's promise), and an invite still
// out doesn't keep Copy link from copying (each its own action).
// The platform is Windows here, so `mod` is Ctrl.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, PublicOrigin } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandInAnswers,
	type StandInPlace,
} from "@earendil-works/p4/v1/testing/page";
import { HostedView } from "@earendil-works/p4/v1/web";
import { CommandScopeProvider, useMainCommandScope } from "@earendil-works/p4/v1/web/kit";
import { TargetCommands } from "@earendil-works/p4/v1/web/things";
import { waitFor } from "@testing-library/dom";
import type { ReactNode } from "react";
import { menuClosed, menuRows, openMenu, pickRow, piKeysStandIn } from "../../../test/command-menu-rows.ts";
import { onPlatform } from "../../../test/platform.ts";
import { TestApp, TestChild } from "../../../test/plugins/test-app/contract.ts";
import testApp from "../../../test/plugins/test-app/web.tsx";

const PI = ids.workspace("pi");
const A = ids.workspace("app");
const C = ids.workspace("child");

/** Pi > App > Child, the reader an editor at Child with `ticks` there. */
function tree(ticks: StandInPlace["ticks"]): StandInPlace {
	return {
		workspace: PI,
		kind: ids.kind("pi.things.pi"),
		name: "Root",
		ticks: "inert",
		children: [
			{
				workspace: A,
				kind: TestApp.name,
				name: "App",
				ticks: "inert",
				children: [{ workspace: C, kind: TestChild.name, name: "Child", ticks }],
			},
		],
	};
}

/** The main area, the main scope on its own element, as the chrome's frame draws it. */
function Main({ children }: { readonly children: ReactNode }) {
	const scope = useMainCommandScope();
	return (
		<main ref={scope.ref}>
			<CommandScopeProvider scope={scope}>{children}</CommandScopeProvider>
		</main>
	);
}

/**
 * The page: in the main area `shown` (by default Child's hosted view; `"commands"`: Child's target commands alone, as
 * a host drawing a view itself renders them, holding nothing for a view), the reader's ticks there `ticks`, calls
 * answered by `answers`.
 */
async function opened(
	options: {
		readonly shown?: "view" | "commands" | "nothing";
		readonly ticks?: StandInPlace["ticks"];
		readonly answers?: StandInAnswers;
		readonly publicOrigin?: string;
		/** The text whose first frame the gate holds back, with every frame after it, from the page's first render. */
		readonly gate?: string;
	} = {},
): Promise<PageStandIns> {
	const { shown = "view", ticks, gate, ...seed } = options;
	const target = { kind: "workspace", workspace: C } as const;
	const opening = await pageStandIns(
		{
			...seed,
			tree: tree(ticks ?? ["move", "rename", "hide", "share"]),
			builtIns: ["commands", "things", "preferences"],
			facets: [{ name: "test-app", facet: testApp }],
			serve: [piKeysStandIn()],
		},
		context,
	);
	if (gate !== undefined) opening.frames.gate(gate);
	opening.render(
		<Main>
			{shown === "view" ? <HostedView onPiece={() => undefined} piece={[]} target={target} /> : null}
			{shown === "commands" ? <TargetCommands target={target} /> : null}
		</Main>,
	);
	return opening;
}

/** The failure notice of `command` (a command's id, or a menu page's choice by its title), once shown: its text. */
async function noticeOf(command: string): Promise<string> {
	return waitFor(() => {
		const found = document.querySelector(`[data-command-failure="${command}"]`);
		if (found === null) throw new Error(`no notice of ${command}`);
		return String(found.textContent);
	});
}

/** Runs `body` with the clipboard refusing every write. */
async function clipboardRefusing(body: () => Promise<void>): Promise<void> {
	const clipboard = navigator.clipboard;
	const write = clipboard.writeText;
	Object.defineProperty(clipboard, "writeText", {
		value: async () => {
			throw new DOMException("Write permission denied.", "NotAllowedError");
		},
		configurable: true,
	});
	try {
		await body();
	} finally {
		Object.defineProperty(clipboard, "writeText", { value: write, configurable: true });
	}
}

/** The invite calls the page made: where, and what. */
function invites(page: PageStandIns): readonly unknown[] {
	return page.log.calls.flatMap(({ method, params, args }) =>
		method === "invite" ? [{ at: params.workspace, args }] : [],
	);
}

describe("the commands on a hosted view's target", () => {
	let page: PageStandIns | undefined;
	onPlatform("Win32");
	afterEach(async () => {
		const done = page;
		page = undefined;
		try {
			assert.deepEqual(done?.errors, []);
		} finally {
			await done?.close(context);
		}
	});

	describe("Copy link", () => {
		it("copies the shown target's link, absolute, at the page's origin where the Pi names no public one", async () => {
			page = await opened();
			await openMenu(page, "Copy link");
			await pickRow(page, "Copy link");
			await waitFor(menuClosed);
			await waitFor(async () => {
				const copied = await navigator.clipboard.readText();
				assert.ok(copied.startsWith(`${location.origin}/`) && copied.includes(C), copied);
			});
		});
	});

	describe("Copy link at a public origin", () => {
		it("copies the shown target's link at the Pi's public origin", async () => {
			const origin = "https://pi.relay.test";
			page = await opened({ publicOrigin: origin });
			await openMenu(page, "Copy link");
			await pickRow(page, "Copy link");
			await waitFor(menuClosed);
			await waitFor(async () => {
				const copied = await navigator.clipboard.readText();
				assert.ok(copied.startsWith(`${origin}/`) && copied.includes(C), copied);
			});
		});
	});

	describe("Copy link while the public origin is pending", () => {
		// Astra, review 2: copied before `PublicOrigin` answered, the link named the page's own address.
		it("offers Copy link only once the public origin answered, then copies at it", async () => {
			const origin = "https://pi.relay.test";
			// The commands alone: the page holds the public origin before a hosted view's own holds, which the gate (holding
			// every frame after the first it names) would hold back too.
			page = await opened({ shown: "commands", publicOrigin: origin, gate: PublicOrigin.name });
			await waitFor(() =>
				assert.ok(
					page!.frames.held().some((frame) => frame.kind === "hold" && frame.contract === PublicOrigin.name),
					"the public origin's hold held back",
				),
			);
			// Share… offered: the target's commands are handled, Copy link not among them.
			await openMenu(page, "Share…");
			assert.ok(!menuRows().includes("Copy link"), menuRows().join(", "));
			page.frames.release();
			await waitFor(() => assert.ok(menuRows().includes("Copy link"), "the open menu offers it once answered"));
			await pickRow(page, "Copy link");
			await waitFor(menuClosed);
			await waitFor(async () => {
				const copied = await navigator.clipboard.readText();
				assert.ok(copied.startsWith(`${origin}/`) && copied.includes(C), copied);
			});
		});
	});

	describe("Copy link, refused", () => {
		it("says a refused clipboard write in the failure notice", async () => {
			page = await opened();
			await openMenu(page, "Copy link");
			await clipboardRefusing(async () => {
				await pickRow(page!, "Copy link");
				assert.ok((await noticeOf("pi.things.copy-link")).startsWith("Copy link didn't work: "));
			});
		});
	});

	describe("Share…", () => {
		it("opens the place's Share in its sheet once the menu closed, on an entry of its own", async () => {
			page = await opened();
			await openMenu(page, "Share…");
			const before = page.log.moves.length;
			await pickRow(page, "Share…");
			await waitFor(() =>
				assert.ok(document.querySelector('[data-things-manage="share"]') !== null, "Share's sheet"),
			);
			menuClosed();
			assert.deepEqual(
				page.log.moves.slice(before).map(({ kind }) => kind),
				["traverse", "push"],
				"the menu's entry left, the sheet's own pushed",
			);
			page.back();
			await waitFor(() =>
				assert.ok(document.querySelector('[data-things-manage="share"]') === null, "Back closed it"),
			);
		});

		it("isn't offered where no view is shown, nor Copy link", async () => {
			page = await opened({ shown: "nothing" });
			await openMenu(page, "Log key presses");
			for (const title of ["Copy link", "Share…", "Copy invite link…"])
				assert.ok(!menuRows().includes(title), menuRows().join(", "));
		});
	});

	describe("Copy invite link…", () => {
		it("makes an invite link giving the role picked, and copies it, absolute", async () => {
			page = await opened({
				answers: ({ method }) =>
					method === "invite" ? { url: "/_pi-roam/invite#secret", invite: "i1" } : undefined,
			});
			await openMenu(page, "Copy invite link…");
			await pickRow(page, "Copy invite link…");
			await waitFor(() => assert.deepEqual(menuRows(), ["Viewer", "Participant", "Editor", "Admin"]));
			await pickRow(page, "Editor");
			await waitFor(menuClosed);
			await waitFor(() =>
				assert.deepEqual(invites(page!), [
					{ at: C, args: { role: "editor", uses: "unlimited", expires: 24 * 60 * 60 * 1000 } },
				]),
			);
			await waitFor(async () =>
				assert.equal(await navigator.clipboard.readText(), `${location.origin}/_pi-roam/invite#secret`),
			);
		});

		it("isn't offered to a reader without Share there", async () => {
			page = await opened({ ticks: ["move"] });
			await openMenu(page, "Share…");
			assert.ok(!menuRows().includes("Copy invite link…"), menuRows().join(", "));
		});

		it("says a refused invite in the failure notice", async () => {
			page = await opened({
				answers: ({ method }) => {
					if (method === "invite") throw new Error("no invites now");
					return undefined;
				},
			});
			await openMenu(page, "Copy invite link…");
			await pickRow(page, "Copy invite link…");
			await pickRow(page, "Editor");
			await waitFor(menuClosed);
			assert.ok((await noticeOf("Editor")).startsWith("Editor didn't work: "));
		});

		it("leaves Copy link free while an invite is still out", async () => {
			// The invite answers only at the case's end: its call stays out meanwhile.
			let answer: (value: unknown) => void = () => undefined;
			const late = new Promise((resolve) => {
				answer = resolve;
			});
			page = await opened({ answers: ({ method }) => (method === "invite" ? late : undefined) });
			await openMenu(page, "Copy invite link…");
			await pickRow(page, "Copy invite link…");
			await pickRow(page, "Viewer");
			await waitFor(menuClosed);
			await waitFor(() => assert.equal(invites(page!).length, 1));
			// Nothing on the clipboard before: what is there after is Copy link's.
			await navigator.clipboard.writeText("");
			await openMenu(page, "Copy link");
			await pickRow(page, "Copy link");
			await waitFor(async () => assert.ok((await navigator.clipboard.readText()).includes(C)));
			answer({ url: "/_pi-roam/invite#late", invite: "i2" });
		});
	});
});
