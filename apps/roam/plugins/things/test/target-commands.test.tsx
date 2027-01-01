// The commands on a hosted view's target (`target-commands.tsx`) in a page: a hosted view of `C` (the test
// app's child place, `HostedView` in a main area drawn as the chrome's frame draws it: with nothing focused a press goes
// into the view), the commands plugin loaded, run from the command menu: Copy link copies the target's link,
// absolute, at the Pi's public base when one is named (`PublicBase`), offered only once that base answered (the
// menu open meanwhile offers it then, never copying the page's own address before); Share… opens the place's Share in its sheet once the menu closed, on an entry of its own, Back closing it,
// and is offered only to who may share the place, or the thing, and for a kind shared on its own;
// Copy invite link… lists the roles a link may give, and a pick makes an invite link to the place (`Workspace.invite`)
// and copies it, absolute; a reader without Share there isn't offered it; none of them where no view is shown. A refused
// clipboard write or invite is said in the failure notice (each handler answers its call's promise), and an invite still
// out doesn't keep Copy link from copying (each its own action).
// The platform is Windows here, so `mod` is Ctrl.
// roam-test: plugins test/plugins/test-app test/plugins/relay-address test/plugins/chrome-kinds

import assert from "node:assert/strict";
import { beforeEach, describe, it, type TestContext } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	PublicBase,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { HostedView, interfaceHeading, LinkIcon } from "@earendil-works/pi-roam/v1/web";
import { CommandScopeProvider, useMainCommandScope } from "@earendil-works/pi-roam/v1/web/kit";
import { TargetCommands } from "@earendil-works/pi-roam/v1/web/things";
import { waitFor } from "@testing-library/dom";
import type { ReactNode } from "react";
import { menuClosed, menuRows, openMenu, pickRow } from "../../../test/command-menu.ts";
import { CardKind, label, Shape, TagKind } from "../../../test/plugins/chrome-kinds/contract.ts";
import chromeKinds from "../../../test/plugins/chrome-kinds/web.tsx";
import { RELAY_BASE, RelayAddress } from "../../../test/plugins/relay-address/contract.ts";
import { TestApp, TestChild } from "../../../test/plugins/test-app/contract.ts";
import testApp from "../../../test/plugins/test-app/web.tsx";
import { gone, present, worldPage } from "../../../test/world-page.tsx";

/** The fixtures' page whose cards are shared only through their place, as their interface's owner says. */
const shapesSharedByPlace = defineFacet((host, self) => {
	chromeKinds.setup(host, self);
	interfaceHeading(self, Shape, { title: label("shape"), icon: LinkIcon, face: { share: false } });
});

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
 * The page of a reader who is in Child alone (an Admin there, or an Editor, without Share), below an App in Pi: in the
 * main area `shown` (by default Child's hosted view; `"commands"`: Child's target commands alone, as
 * a host drawing a view itself renders them, holding nothing for a view); the Pi reached by a relay with `relay`.
 */
async function opened(
	options: {
		readonly shown?: "view" | "commands" | "nothing";
		readonly role?: "admin" | "editor";
		readonly relay?: true;
		/** The text whose first frame is held back, with every frame after it, from the page's first render. */
		readonly gate?: string;
	} = {},
): Promise<{ readonly page: ComponentPage; readonly child: WorkspaceId }> {
	const { shown = "view", role: rung = "admin", relay, gate } = options;
	const { page, child } = await worldPage(
		{
			as: "outsider",
			builtIns: ["commands", "things", "preferences"],
			facets: [{ name: "test-app", facet: testApp }],
		},
		async ({ pi, place, role }) => {
			const child = await place("Child", await place("App", pi, TestApp), TestChild);
			await role(child, rung);
			return { child };
		},
	);
	if (relay) await (await page.host.get(RelayAddress, {}, context)).turn({ on: true }, context);
	const target = { kind: "workspace", workspace: child } as const;
	if (gate !== undefined) page.frames.gate(gate);
	page.render(
		<Main>
			{shown === "view" ? <HostedView onPiece={() => undefined} piece={[]} target={target} /> : null}
			{shown === "commands" ? <TargetCommands target={target} /> : null}
		</Main>,
	);
	if (gate === undefined) await page.loaded();
	return { page, child };
}

/** The failure notice of `command` (a command's id, or a menu page's choice by its title), once shown: its text. */
const noticeOf = async (command: string) => (await present(`[data-command-failure="${command}"]`)).textContent ?? "";

/** Has the clipboard refuse every write for the rest of the case. */
function refuseClipboard(t: TestContext): void {
	t.mock.method(navigator.clipboard, "writeText", async () => {
		throw new DOMException("Write permission denied.", "NotAllowedError");
	});
}

/** The invite calls the page made: where, and what. */
const invites = (page: ComponentPage) =>
	page.calls.log.flatMap(({ method, params, args }) => (method === "invite" ? [{ params, args }] : []));

/** Waits until what is copied is Child's own address at `base`, whole. */
const copied = (base: string, child: WorkspaceId) =>
	waitFor(async () => assert.equal(await navigator.clipboard.readText(), `${base}/at/w/${child}`));

describe("the commands on a hosted view's target", () => {
	beforeEach(async () => {
		Object.defineProperty(navigator, "platform", { value: "Win32", configurable: true });
		// The clipboard is the browser's: nothing on it of a case before.
		await navigator.clipboard.writeText("");
	});

	describe("Copy link", () => {
		it("copies the shown target's link, absolute, at the page's origin where the Pi names no public one", async () => {
			const { page, child } = await opened();
			await openMenu(page, "Copy link");
			await pickRow(page, "Copy link");
			await waitFor(menuClosed);
			await copied(location.origin, child);
		});
	});

	describe("Copy link at a public base", () => {
		it("copies the shown target's link at the Pi's public base", async () => {
			const { page, child } = await opened({ relay: true });
			await openMenu(page, "Copy link");
			await pickRow(page, "Copy link");
			await waitFor(menuClosed);
			await copied(RELAY_BASE, child);
		});
	});

	describe("Copy link while the public base is pending", () => {
		// Astra, review 2: copied before `PublicBase` answered, the link named the page's own address.
		it("offers Copy link only once the public base answered, then copies at it", async () => {
			// The commands alone: the page holds the public base before a hosted view's own holds, which the gate (holding
			// every frame after the first it names) would hold back too.
			const { page, child } = await opened({ shown: "commands", relay: true, gate: PublicBase.name });
			await waitFor(() =>
				assert.ok(
					page.frames.held().some((frame) => frame.kind === "hold" && frame.contract === PublicBase.name),
					"the public base's hold held back",
				),
			);
			await openMenu(page, "Log key presses");
			assert.ok(!menuRows().includes("Copy link"), menuRows().join(", "));
			page.frames.release();
			await waitFor(() => assert.ok(menuRows().includes("Copy link"), "the open menu offers it once answered"));
			await pickRow(page, "Copy link");
			await waitFor(menuClosed);
			await copied(RELAY_BASE, child);
		});
	});

	describe("Copy link, refused", () => {
		it("says a refused clipboard write in the failure notice", async (t) => {
			const { page } = await opened();
			await openMenu(page, "Copy link");
			refuseClipboard(t);
			await pickRow(page, "Copy link");
			assert.ok((await noticeOf("pi.things.copy-link")).startsWith("Copy link didn't work: "));
		});
	});

	describe("Share…", () => {
		it("opens the place's Share in its sheet once the menu closed, on an entry of its own", async () => {
			const { page } = await opened();
			await openMenu(page, "Share…");
			const before = page.moves.length;
			await pickRow(page, "Share…");
			await present('[data-things-manage="share"]');
			menuClosed();
			assert.deepEqual(
				page.moves.slice(before).map(({ kind }) => kind),
				["traverse", "push"],
				"the menu's entry left, the sheet's own pushed",
			);
			history.back();
			await gone('[data-things-manage="share"]');
		});

		it("isn't offered to a reader who may not share the place", async () => {
			const { page } = await opened({ role: "editor" });
			await openMenu(page, "Copy link");
			assert.ok(!menuRows().includes("Share…"), `no Share on the place: ${menuRows().join(", ")}`);
		});

		for (const [what, Kind, rung, offered, facet] of [
			["a thing its reader may share", CardKind, "admin", true, chromeKinds],
			["a thing its reader may only see and edit", CardKind, "editor", false, chromeKinds],
			["a thing of a kind shared only through its place", TagKind, "admin", false, chromeKinds],
			["a thing whose interface is shared only through its place", CardKind, "admin", false, shapesSharedByPlace],
		] as const)
			it(`is ${offered ? "" : "not "}offered on ${what}`, async () => {
				const { page, child, thing } = await worldPage(
					{
						as: "outsider",
						builtIns: ["commands", "things", "preferences"],
						facets: [{ name: "chrome-kinds", facet }],
					},
					async ({ pi, place, role, thing }) => {
						const child = await place("Child", pi);
						await role(child, rung);
						return { child, thing: await thing(Kind, "Plan", child) };
					},
				);
				page.render(
					<Main>
						<TargetCommands target={{ kind: "thing", workspace: child, thing }} />
					</Main>,
				);
				await page.loaded();
				await openMenu(page, "Copy link");
				assert.equal(menuRows().includes("Share…"), offered, menuRows().join(", "));
				assert.equal(menuRows().includes("Copy invite link…"), offered, menuRows().join(", "));
				if (!offered) return;
				await pickRow(page, "Share…");
				await present('[data-things-manage="share"]');
				await waitFor(() =>
					assert.equal(document.querySelector("[data-sheet-frame] h2")?.textContent, "Share Plan"),
				);
			});

		it("isn't offered where no view is shown, nor Copy link", async () => {
			const { page } = await opened({ shown: "nothing" });
			await openMenu(page, "Log key presses");
			for (const title of ["Copy link", "Share…", "Copy invite link…"])
				assert.ok(!menuRows().includes(title), menuRows().join(", "));
		});
	});

	describe("Copy invite link…", () => {
		it("makes an invite link giving the role picked, and copies it, absolute", async () => {
			const { page, child } = await opened();
			await openMenu(page, "Copy invite link…");
			await pickRow(page, "Copy invite link…");
			await waitFor(() => assert.deepEqual(menuRows(), ["Viewer", "Participant", "Editor", "Admin"]));
			await pickRow(page, "Editor");
			await waitFor(menuClosed);
			const start = `${location.origin}/_pi-roam/invite/#`;
			const link = await waitFor(async () => {
				const text = await navigator.clipboard.readText();
				assert.ok(text.startsWith(start), text);
				return text.slice(start.length);
			});
			assert.deepEqual(invites(page), [
				{
					params: { workspace: child },
					args: [{ role: "editor", uses: "unlimited", expires: 24 * 60 * 60 * 1000 }],
				},
			]);
			assert.equal((await page.things.redeemInvite({ link, name: "Kim" })).kind, "made", "the link lets one in");
		});

		it("isn't offered to a reader without Share there", async () => {
			const { page } = await opened({ role: "editor" });
			await openMenu(page, "Copy link");
			assert.ok(!menuRows().includes("Copy invite link…"), menuRows().join(", "));
		});

		it("says a refused invite in the failure notice", async () => {
			const { page } = await opened();
			page.calls.refuse(Workspace, "invite", new Error("no invites now"));
			await openMenu(page, "Copy invite link…");
			await pickRow(page, "Copy invite link…");
			await pickRow(page, "Editor");
			await waitFor(menuClosed);
			assert.ok((await noticeOf("Editor")).startsWith("Editor didn't work: "));
		});

		it("leaves Copy link free while an invite is still out", async () => {
			const { page, child } = await opened();
			const invite = page.calls.hold(Workspace, "invite");
			await openMenu(page, "Copy invite link…");
			await pickRow(page, "Copy invite link…");
			await pickRow(page, "Viewer");
			await waitFor(menuClosed);
			await invite.made;
			await openMenu(page, "Copy link");
			await pickRow(page, "Copy link");
			await copied(location.origin, child);
			// The invite's own link is copied once it is answered.
			invite.release();
			await waitFor(async () => assert.match(await navigator.clipboard.readText(), /\/_pi-roam\/invite\/#/));
		});
	});
});
