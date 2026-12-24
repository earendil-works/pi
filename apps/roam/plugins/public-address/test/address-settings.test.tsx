// The public address's Settings part (`address-settings.tsx`) in a page of its own on the real server. With Edit: a row per
// host name, the page's own marked; what is typed is added as a host name (a URL cut to its host), something else refused in words
// with nothing sent; a row's ✕ asks first, then removes; its ✎ opens a sheet changing the name (one change: the old
// removed, the new added); the names other plugins allow are said under them. A reader sees the names and no
// control. Under them, for the reader too, the sign-in plugin's "Sign in another device" (its page facet's), whose
// press asks for a link at the page's origin.
// roam-test: server test/own-server.ts
// roam-test: plugins test/plugins/redirect-probe

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Rung, WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { useThing } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { ownerCalls } from "../../../test/owner-calls.node.ts";
import { present, worldPage } from "../../../test/world-page.tsx";
import { AddressSettings, SETTINGS_READ } from "../address-settings.tsx";
import { type PublicAddressId, PublicAddressKind } from "../contract.ts";

/** Pi's public address. */
type At = { readonly workspace: WorkspaceId; readonly thing: PublicAddressId };

/** The part, held as its host holds it. */
function Settings({ workspace, thing, readOnly }: At & { readonly readOnly: boolean }) {
	const hold = useThing(PublicAddressKind, workspace, thing, SETTINGS_READ);
	return hold.kind === "ready" ? (
		<AddressSettings
			held={hold.held}
			readOnly={readOnly}
			kept={null}
			route={NO_ROUTE}
			thing={thing}
			workspace={workspace}
		/>
	) : null;
}

/** A part's route: none. */
const NO_ROUTE = { value: undefined, inner: [], go: () => {}, replace: () => {} };

/** The part for a person with `role` in Pi, its host names "a.example" and the page's own. */
async function opened({
	role = "admin",
	readOnly = false,
}: {
	readonly role?: Rung;
	readonly readOnly?: boolean;
} = {}) {
	const { page, at } = await worldPage({ as: "outsider", builtIns: ["things", "sign-in"] }, async (tree) => {
		await tree.role(tree.pi, role);
		const row = (await tree.things.placesIn(tree.pi)).find(({ kind }) => kind === PublicAddressKind.name);
		// The seeded thing of the kind.
		const at: At = { workspace: tree.pi, thing: row!.thing as PublicAddressId };
		await ownerCalls(PublicAddressKind.name, at, "change", { add: ["a.example", location.host] });
		return { at };
	});
	page.render(<Settings {...at} readOnly={readOnly} />);
	await page.screen.findByText("a.example");
	await page.loaded();
	return { page, at };
}

/** The changes the part sent, in order. */
const changesOf = (page: ComponentPage) =>
	page.calls.log.flatMap(({ method, args }) => (method === "change" ? [args[0]] : []));

describe("the public address's Settings", () => {
	it("lists the host names, the page's own marked, and what other plugins allow", async () => {
		const { page } = await opened();
		await waitFor(() =>
			assert.ok(
				document.querySelector(`[data-public-address-host="${location.host}"]`)?.textContent?.includes("This page"),
			),
		);
		await page.screen.findByText("Other plugins allow: pi.example.test.");
	});

	it("adds what is typed as a host name, and refuses what names none with nothing sent", async () => {
		const { page } = await opened();
		const field = (await present("input[data-public-address-new]")) as HTMLInputElement;
		await page.user.type(field, "not a host");
		await page.user.keyboard("{Enter}");
		await page.screen.findByText(/Not a host name/);
		assert.deepEqual(changesOf(page), []);
		await page.user.clear(field);
		await page.user.type(field, "https://B.Example/path");
		await page.user.keyboard("{Enter}");
		await waitFor(() => assert.deepEqual(changesOf(page), [{ add: ["b.example"] }]));
		await page.screen.findByText("b.example");
	});

	it("adds by button without losing the next draft while that change is pending", async () => {
		const { page } = await opened();
		const pending = page.calls.hold(PublicAddressKind.contract, "change");
		const field = page.screen.getByRole<HTMLInputElement>("textbox", { name: "Host name" });
		await page.user.type(field, "b.example");
		await page.user.click(page.screen.getByRole("button", { name: "Add" }));
		await page.user.clear(field);
		await page.user.type(field, "next.example");
		await page.user.keyboard("{Enter}");
		pending.release();
		await page.screen.findByText("b.example");
		await waitFor(() => assert.ok(!page.screen.getByRole("button", { name: "Add" }).hasAttribute("aria-busy")));
		assert.equal(field.value, "next.example");
		assert.deepEqual(changesOf(page), [{ add: ["b.example"] }]);
	});

	it("asks before removing a host name, then removes it", async () => {
		const { page } = await opened();
		await page.user.click(page.screen.getByRole("button", { name: "Remove a.example" }));
		await page.user.click(await page.screen.findByRole("button", { name: "Remove" }));
		await waitFor(() => assert.deepEqual(changesOf(page), [{ remove: ["a.example"] }]));
	});

	it("changes a host name in a sheet: the old removed, the new added, in one change", async () => {
		const { page } = await opened();
		await page.user.click(page.screen.getByRole("button", { name: "Change a.example" }));
		const field = (await present("input[data-public-address-changed]")) as HTMLInputElement;
		await page.user.clear(field);
		await page.user.type(field, "c.example");
		await page.user.click(page.screen.getByRole("button", { name: "Save" }));
		await waitFor(() => assert.deepEqual(changesOf(page), [{ remove: ["a.example"], add: ["c.example"] }]));
	});

	it("warns about losing the current page and cancels without a write", async () => {
		const { page } = await opened();
		await page.user.click(page.screen.getByRole("button", { name: `Change ${location.host}` }));
		await page.screen.findByText(/page stops working once it changes/);
		await page.user.click(page.screen.getByRole("button", { name: "Cancel" }));
		await waitFor(() => assert.ok(document.querySelector("[data-public-address-change]") === null));
		assert.deepEqual(changesOf(page), []);
	});

	it("dismisses the draft when another writer removes the original host", async () => {
		const { page, at } = await opened();
		await page.user.click(page.screen.getByRole("button", { name: "Change a.example" }));
		await page.screen.findByRole("button", { name: "Save" });
		await ownerCalls(PublicAddressKind.name, at, "change", { remove: ["a.example"] });
		await waitFor(() => assert.ok(document.querySelector("[data-public-address-change]") === null));
		assert.deepEqual(changesOf(page), []);
	});

	it("rejects invalid or duplicate edits, then retries the same Enter submission after refusal", async () => {
		const { page } = await opened();
		const first = page.calls.hold(PublicAddressKind.contract, "change");
		await page.user.click(page.screen.getByRole("button", { name: "Change a.example" }));
		const save = await page.screen.findByRole("button", { name: "Save" });
		const field = document.querySelector<HTMLInputElement>("[data-public-address-changed]")!;
		assert.ok(save.hasAttribute("data-disabled"));
		await page.user.clear(field);
		await page.user.type(field, "https://A.Example/path");
		await page.user.keyboard("{Enter}");
		assert.ok(save.hasAttribute("data-disabled"));
		await page.user.clear(field);
		await page.user.type(field, "not a name");
		await page.user.keyboard("{Enter}");
		await page.screen.findByText(/Not a host name/);
		await page.user.clear(field);
		await page.user.type(field, `${location.host}`);
		await page.user.keyboard("{Enter}");
		await page.screen.findByText("Already in the list.");
		assert.deepEqual(changesOf(page), []);
		await page.user.clear(field);
		await page.user.type(field, "https://B.example/x");
		await page.user.keyboard("{Enter}");
		await first.made;
		assert.ok(field.readOnly);
		assert.equal(save.getAttribute("aria-busy"), "true");
		first.refuse(new Error("Request refused"));
		await page.screen.findByRole("alert");
		assert.equal(field.value, "https://B.example/x");
		await page.user.click(save);
		await page.screen.findByText("b.example");
		const change = { remove: ["a.example"], add: ["b.example"] };
		assert.deepEqual(changesOf(page), [change, change]);
	});

	it("keeps inherited Settings read-only even for a holder with Edit", async () => {
		const { page } = await opened({ readOnly: true });
		assert.ok(document.querySelector("[data-public-address-new], [data-public-address-change-open]") === null);
		assert.ok(page.screen.queryByRole("button", { name: "Remove a.example" }) === null);
	});

	it("shows a reader the host names and no control", async () => {
		const { page } = await opened({ role: "viewer" });
		assert.ok(document.querySelector("[data-public-address-new]") === null, "no field adding one");
		assert.ok(page.screen.queryByRole("button", { name: "Remove a.example" }) === null, "no remove");
		assert.ok(page.screen.queryByRole("button", { name: "Change a.example" }) === null, "no change");
	});

	it("offers a reader too to sign in another device, a link at the page's origin", async () => {
		const { page } = await opened({ role: "viewer" });
		await page.screen.findByText("Sign in from another device");
		// The Pi has host names, this page's among them: the link opens on another device too.
		await page.user.click(await page.screen.findByRole("button", { name: "Sign in another device" }));
		const url = ((await present("[data-device-link-url]")) as HTMLInputElement).value;
		const link = new URL(url);
		assert.equal(`${link.origin}${link.pathname}${link.search}`, `${location.origin}/_pi-roam/sign-in/link/`);
		assert.ok(link.hash.startsWith(`#${page.person}.`), `the person's: ${link.hash}`);
		assert.ok(link.hash.length > `#${page.person}.`.length, "its secret after it");
	});
});
