// Every host's principal key is `callerKey`: a person's sign-ins (`signIn`) are one caller,
// so the objects served for a person are one per person, not one per device; Chord's default key (the principal as
// canonical JSON) would make one per sign-in.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	allow,
	constant,
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	obj,
	type PiRoamPrincipal,
	plugin,
	Server,
	str,
} from "@earendil-works/pi-roam/v1";
import { callerKey } from "@earendil-works/pi-roam/v1/server";
import { ids } from "@earendil-works/pi-roam/v1/testing";

const testNames = plugin("test");

/** A per-caller object whose factory counts its runs. */
const Desk = testNames.remote("desk", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { who: str() },
	ticks: {},
});

/** How many objects `principals` hold one each of, on a server keyed by `key` (default: Chord's). */
async function objectsFor(principals: readonly PiRoamPrincipal[], key?: typeof callerKey): Promise<number> {
	let built = 0;
	const host = createHost<PiRoamPrincipal>({
		address: Server(),
		principal: { kind: "server" },
		onError: (error) => console.error(error),
		...(key === undefined ? {} : { principalKey: key }),
	});
	await host.load(
		[
			{
				name: "test",
				facet: defineFacet((h) =>
					h.serve(
						Desk,
						(_params, principal) => {
							built++;
							return { who: constant(principal.kind) };
						},
						{ admit: () => constant(allow({})) },
					),
				),
			},
		],
		context,
	);
	// Every principal holds its reference at once (a released object would go before the next hold).
	const all = Promise.withResolvers<void>();
	let holding = 0;
	await Promise.all(
		principals.map((principal) =>
			host.root(
				async (ctx) => {
					await ctx.get(Desk, {});
					if (++holding === principals.length) all.resolve();
					await all.promise;
				},
				context,
				{ principal },
			),
		),
	);
	await host.close(context);
	return built;
}

describe("the principal key", () => {
	it("is one per person over their sign-ins: one object for a person's two devices", async () => {
		const laptop: PiRoamPrincipal = {
			kind: "person",
			person: ids.person("ada"),
			name: "Ada",
			signIn: ids.signIn("s1"),
		};
		const phone: PiRoamPrincipal = {
			kind: "person",
			person: ids.person("ada"),
			name: "Ada",
			signIn: ids.signIn("s2"),
		};
		assert.equal(await objectsFor([laptop, phone], callerKey), 1);
		// Chord's default key: one per sign-in.
		assert.equal(await objectsFor([laptop, phone]), 2);
	});
});
