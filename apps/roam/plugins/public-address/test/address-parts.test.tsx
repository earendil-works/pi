// The public address's part where a link works only on this device (`address-parts.tsx`) in a page of its own on the
// real server: for a holder with Edit on the public address, what a host name does and a link to its Settings; for a reader, nothing.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PI_WORKSPACE, type Rung, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useThing, useThings, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { present, worldPage } from "../../../test/world-page.tsx";
import { HostNameOffer } from "../address-parts.tsx";
import { type PublicAddressId, PublicAddressKind } from "../contract.ts";
import { messages } from "../messages.ts";

/** The offer on a page whose person has `role` in Pi, everything it holds held. */
async function opened(role: Rung) {
	const { page, address } = await worldPage({ as: "outsider", builtIns: ["things"] }, async (at) => {
		await at.role(at.pi, role);
		const row = (await at.things.placesIn(at.pi)).find(({ kind }) => kind === PublicAddressKind.name);
		// The seeded thing of the kind.
		return { address: row!.thing as PublicAddressId };
	});
	page.render(
		<>
			<HostNameOffer />
			<Held address={address} pi={page.pi} />
		</>,
	);
	await present("[data-test-held]");
	await page.loaded();
	return { page, address };
}

/** What the offer holds (Pi, its things of the kind, the public address), held alike and marked once all are ready. */
function Held({ pi, address }: { readonly pi: WorkspaceId; readonly address: PublicAddressId }) {
	const workspace = useWorkspace(PI_WORKSPACE, ["info"]);
	const listed = useThings(pi, { kind: PublicAddressKind });
	const hold = useThing(PublicAddressKind, pi, address, []);
	const ready =
		workspace.kind === "ready" &&
		workspace.held.data.info.present &&
		listed.kind === "ready" &&
		hold.kind === "ready";
	return ready ? <span data-test-held="" /> : null;
}

describe("the offer of a host name", () => {
	it("says what a host name does and links to the public address's Settings, for a holder with Edit", async () => {
		const { page, address } = await opened("admin");
		await page.screen.findByText(messages("offerHost"));
		const link = await page.screen.findByRole("link", { name: messages("offerOpen") });
		assert.ok(link.getAttribute("href")?.includes(address), link.getAttribute("href") ?? "");
	});

	it("is nothing for a reader", async () => {
		await opened("viewer");
		assert.ok(document.querySelector("[data-public-address-offer]") === null);
	});
});
