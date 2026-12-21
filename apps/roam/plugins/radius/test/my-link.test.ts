// A person's own link to Radius (`MyRadiusLink`, `my-link.ts`) on Pi Roam's server at Radius's own gateway: none
// without a Radius identity, linked once a Radius user's identity (`rosterProvider`) or the owner's through Radius
// (`RemoteOwnerSignIn`) is theirs, live, its account's settings at Radius's shell (`<shell>/account`); none for another
// provider's identity or another person's; at a gateway whose shell the Pi doesn't know, linked without an address; a
// caller who is no person refused. One server for the file: every case makes people of its own.

import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type PersonId, type PiRoamPrincipal, until } from "@earendil-works/pi-roam/v1";
import { SignInFlow } from "@earendil-works/pi-roam/v1/server/sign-in";
import {
	owner as machineOwner,
	person,
	refused,
	type TestServer,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { MyRadiusLink, type RadiusLink } from "../own.ts";
import { ADMISSION_PROVIDER, RemoteOwnerSignIn, rosterProvider } from "../remote-identities.ts";

/** Radius's own gateway and the settings of an account at its shell. */
const GATEWAY = "https://radius.pi.dev";
const ACCOUNT = "https://radius.earendil.com/account";

let t: TestServer;

before(async () => {
	t = await testServer({}, context);
});

after(() => t?.close(context));

/** Gives `person` the identity (`provider`, `subject`), as a provider's sign-in does. */
async function identify(provider: string, subject: string, person: PersonId): Promise<void> {
	const flow = await t.host.get(SignInFlow, {}, context);
	await flow.identify({ provider, subject, person }, context);
}

/**
 * Holds `principal`'s link to Radius, waits until it passes `first`, runs `then` (which changes it) and waits until it
 * passes `next`.
 */
function linkOf(
	principal: PiRoamPrincipal,
	first: (link: RadiusLink) => boolean,
	then?: () => Promise<void>,
	next?: (link: RadiusLink) => boolean,
): Promise<void> {
	return t.host.root(
		async (ctx) => {
			const ref = await ctx.get(MyRadiusLink, {});
			await until(ref.link, first, within("the first link", ctx));
			if (then === undefined || next === undefined) return;
			await then();
			await until(ref.link, next, within("the link after the change", ctx));
		},
		context,
		{ principal },
	);
}

const none = (link: RadiusLink) => link.kind === "none";
const linkedTo = (account: string | null) => (link: RadiusLink) => link.kind === "linked" && link.account === account;

describe("a person's own link to Radius", () => {
	it("is none without a Radius identity, and linked once a Radius user's is theirs, to its account's settings", async () => {
		const ann = await person(t, { name: "Ann" }, context);
		await linkOf(ann, none, () => identify(rosterProvider(GATEWAY), "user-ann", ann.person), linkedTo(ACCOUNT));
	});

	it("is linked for the owner through Radius", async () => {
		const owner = await machineOwner(t, context);
		await identify(RemoteOwnerSignIn.name, "principal-owner", owner.person);
		await linkOf(owner, linkedTo(ACCOUNT));
	});

	it("is none for another provider's identity, and for another person's Radius identity", async () => {
		const ben = await person(t, { name: "Ben" }, context);
		const cy = await person(t, { name: "Cy" }, context);
		await identify(ADMISSION_PROVIDER, "admission-ben", ben.person);
		await identify(rosterProvider(GATEWAY), "user-cy", cy.person);
		await linkOf(ben, none);
	});

	it("is linked without an address at a gateway whose shell the Pi doesn't know", async () => {
		const dee = await person(t, { name: "Dee" }, context);
		const gateway = "https://gateway.test";
		await identify(rosterProvider(gateway), "user-dee", dee.person);
		process.env.PI_ROAM_RADIUS_GATEWAY = gateway;
		try {
			await linkOf(dee, linkedTo(null));
		} finally {
			delete process.env.PI_ROAM_RADIUS_GATEWAY;
		}
	});

	it("refuses a caller who is no person", async () => {
		await t.host.root(async (ctx) => {
			await refused(
				ctx.get(MyRadiusLink, {}).then((ref) => ref.link.watch(ctx)),
				"forbidden",
			);
		}, context);
	});
});
