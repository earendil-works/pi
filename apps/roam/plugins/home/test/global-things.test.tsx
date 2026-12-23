// Home's Global things (`global-things.ts`) in a page: the public address is in effect while others reach the Pi
// somewhere, at a public base (`PublicBase`: Radius's remote access, on, or a host name of its own); with neither it is
// muted, only on this device. Remote access is a relay's address of the Pi (`test/plugins/relay-address`).
// roam-test: plugins test/plugins/relay-address

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, idOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { PublicAddressKind } from "@earendil-works/pi-roam/v1/public-address";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { RelayAddress } from "../../../test/plugins/relay-address/contract.ts";
import { useGlobalThings } from "../global-things.ts";

/** The owner's page drawing the public address of a Pi with no public base and no host name: muted. */
async function addressPage() {
	const page = await componentPage({ builtIns: ["things"], as: "owner" });
	page.render(<Effect pi={page.pi} />);
	await waitFor(() => assert.equal(effect(), "Only on this device"));
	return page;
}

/** The public address's effect as Home draws it. */
function Effect({ pi }: { readonly pi: WorkspaceId }) {
	const things = useGlobalThings(pi);
	const thing =
		things.kind === "ready" ? things.things.find((each) => each.kind === PublicAddressKind.name) : undefined;
	return <output data-effect={thing === undefined ? "" : thing.effect.kind === "on" ? "on" : thing.effect.why} />;
}

const effect = () => document.querySelector<HTMLElement>("[data-effect]")?.dataset.effect;

describe("Home's public address square", () => {
	it("is muted, only on this device, with no public base and no host name", async () => {
		const page = await addressPage();
		await page.loaded();
		assert.equal(effect(), "Only on this device");
	});

	it("is in effect at a public base (remote access on)", async () => {
		const page = await addressPage();
		const relay = await page.host.get(RelayAddress, {}, context);
		await relay.turn({ on: true }, context);
		await waitFor(() => assert.equal(effect(), "on"));
	});

	it("is in effect with a host name of its own", async () => {
		const page = await addressPage();
		const places = await page.things.placesIn(page.pi);
		const thing = places.map((place) => idOf(PublicAddressKind, place)).find((id) => id !== undefined)!;
		const address = await page.host.get(PublicAddressKind.contract, { workspace: page.pi, thing }, context);
		// The owner has Edit.
		await address.change!({ add: ["p4.example.com"] }, context);
		await waitFor(() => assert.equal(effect(), "on"));
	});
});
