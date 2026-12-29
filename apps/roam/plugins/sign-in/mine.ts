// `MySignIns` on the server: a person's own sign-ins, served from `SignIns`' rows of that person, and their device
// links (`device-link.ts`). One object per person, held by every device of theirs: nothing in it is one device's.

import { type FacetHost, forbidden, invalid, mapShared, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { Http, PublicAddresses } from "@earendil-works/pi-roam/v1/server";
import { type SignInProvider, SignInProviders, SignIns } from "./contract.server.ts";
import { type MySignIn, MySignIns } from "./contract.ts";
import { DeviceLinks, deviceLinkOrigin, deviceLinkUrl } from "./device-link.ts";
import { messages } from "./messages.ts";

/** Serves `MySignIns` on `host`. */
export function serveMine(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(MySignIns, (_params, principal, self) => {
		if (principal.kind !== "person") throw forbidden("sign-in: `MySignIns` is a person's own");
		const signIns = self.get(SignIns, {});
		const providers = self.registry(SignInProviders);
		const links = self.get(DeviceLinks, {});
		const router = self.registry(Http);
		const addresses = self.registry(PublicAddresses);
		const person = principal.person;
		// A `listOf` member: Chord follows the list only while the caller watches it.
		const list = self.list("mine", [[signIns.rows.ofPersonByLastUse, { person }]], { first: PAGE });
		// One mapper per providers value: a row that did not change keeps its shown object, so a sign-in's use makes one
		// new row, not every row again.
		let naming:
			| { readonly byName: ReadonlyMap<string, SignInProvider>; readonly map: (rows: readonly Row[]) => MySignIn[] }
			| undefined;
		return {
			list: self.derive([list.value, providers], ([{ rows, moreAfter }, byName]) => {
				if (naming?.byName !== byName) naming = { byName, map: mapShared((row: Row) => shown(row, byName)) };
				return { rows: naming.map(rows), moreAfter };
			}),
			more: (ctx) => list.more(ctx),
			revoke: ({ signIn }, ctx) => signIns.revoke({ person, signIn }, ctx),
			linkDevice: async ({ origin }, ctx) => {
				// The calling sign-in, not the object's principal: one object serves every sign-in of the person. A
				// principal that names none came from no provider (another authenticator's), so none refuses it.
				const caller = ctx.principal;
				const signIn = caller?.kind === "person" ? caller.signIn : undefined;
				if (signIn !== undefined) checkLinks(await signIns.providerOf(signIn, ctx), providers.value);
				// Where the link opens is decided first: a page that can't have one leaves the previous link as it was.
				const hosted = addresses.value.find((address) => address.kind === "host")?.origin;
				const at = deviceLinkOrigin(origin, router.value.hosts, hosted);
				const { token, expiresAt } = await links.mint({ person }, ctx);
				return { url: deviceLinkUrl(at, token), expiresAt };
			},
		};
	});
}

/**
 * Refuses a device link to a sign-in of provider `provider` when it says its sign-ins make none (`linksDevices: false`),
 * and to one with no row (`null`): it ended since the call was authenticated, and what its provider said isn't known any
 * more (an id another authenticator made has none either: refused too). A provider not registered now refuses none:
 * some never are (a relay's admissions), and their sign-ins may.
 */
function checkLinks(provider: string | null, providers: ReadonlyMap<string, SignInProvider>): void {
	if (provider !== null && providers.get(provider)?.linksDevices !== false) return;
	throw invalid("args", "sign-in: this sign-in makes no links for other devices", {
		message: messages.message("linkNotHere"),
	});
}

/** A row of `SignIns` as the list reads it. */
type Row = Omit<MySignIn, "via">;

/** How many sign-ins a page of the list holds. */
const PAGE = 50;

/**
 * A row of `SignIns` as the caller reads it: without its subject or principal, with its provider's title from the
 * providers there now (`byName`, live).
 */
function shown(row: Row, byName: ReadonlyMap<string, SignInProvider>): MySignIn {
	const { signIn, provider, label, kind, createdAt, lastUsedAt } = row;
	const via = byName.get(provider)?.title;
	return { signIn, provider, ...(via === undefined ? {} : { via }), label, kind, createdAt, lastUsedAt };
}
