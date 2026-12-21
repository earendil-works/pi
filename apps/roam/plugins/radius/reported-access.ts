// Who may reach this Pi through Radius now (Rule 1, `docs/radius-sharing.md`): the set the access report sends
// (`access-report.ts`), computed only while a host link holds it, so a Pi with remote access off follows no roles,
// identities or sign-ins for it.
//
// `users`: the Radius user ids of the persons with an identity of the gateway's provider who have a role at a live
// place (`RolePersons`), the owner's left out. `admissions`: the admissions of the live sign-ins that came by link
// (the admission identities' sign-ins: an admission lives as long as one of them). Each read is capped far above what
// Radius takes; a cap reached is reported.

import {
	arr,
	type FacetHost,
	obj,
	type PersonId,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	reportError,
	str,
} from "@earendil-works/pi-roam/v1";
import { RolePersons } from "@earendil-works/pi-roam/v1/server";
import { SignInFlow, SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import type { AccessSet } from "./access-report.ts";
import { radiusPlugin } from "./plugin.ts";
import { ADMISSION_PROVIDER } from "./remote-identities.ts";

/**
 * The set to report for the Pi whose Radius users' identities are of `provider` and whose owner is the Radius
 * principal `owner` (left out of it), live.
 */
export const ReportedAccess = radiusPlugin.local("reported-access", {
	version: 1,
	params: { provider: str(), owner: str() },
	members: { set: obj({ users: arr(str()), admissions: arr(str()) }) },
});

/** The most identities of the roster's provider read: far more than an organization's people. */
const IDENTITIES_MAX = 100_000;

/** The most sign-ins of admissions read: each admission's, far more than Radius takes. */
const SIGN_INS_MAX = 100_000;

/** Serves `ReportedAccess` on `host`. */
export function serveReportedAccess(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(ReportedAccess, ({ provider, owner }, self) => {
		const identities = self.liveQuery(
			self.get(SignInFlow, {}).identities.ofProvider,
			{ provider },
			{ first: IDENTITIES_MAX },
		);
		const roles = self.get(RolePersons, { workspace: PI_WORKSPACE }).persons;
		const admissions = self.liveQuery(
			self.get(SignIns, {}).rows.ofProvider,
			{ provider: ADMISSION_PROVIDER },
			{ first: SIGN_INS_MAX },
		);
		self.on(identities, ({ value }, ctx) => {
			if (value.more) reportError("radius: more identities than the access report reads", IDENTITIES_MAX, ctx);
		});
		self.on(admissions, ({ value }, ctx) => {
			if (value.more) reportError("radius: more admission sign-ins than the access report reads", SIGN_INS_MAX, ctx);
		});
		return {
			set: self.derive(
				[identities, roles, admissions],
				([{ rows }, persons, signIns]): AccessSet => ({
					users: usersOf(rows, persons, owner),
					admissions: admissionsOf(signIns.rows),
				}),
			),
		};
	});
}

/**
 * The Radius user ids to report: of `identities` (one provider's, each with its person), those whose person is in
 * `persons` (`RolePersons`, sorted), `owner`'s left out, sorted (`putAccess` sends at most `USERS_MAX`).
 */
export function usersOf(
	identities: readonly { readonly subject: string; readonly person: PersonId }[],
	persons: readonly PersonId[],
	owner: string | undefined,
): string[] {
	const withRole = new Set(persons);
	const users: string[] = [];
	for (const { subject, person } of identities) if (subject !== owner && withRole.has(person)) users.push(subject);
	users.sort();
	return users;
}

/**
 * The admission ids to report: the subjects of `signIns` (the live sign-ins of admission identities, by subject), each
 * once, sorted.
 */
export function admissionsOf(signIns: readonly { readonly subject: string }[]): string[] {
	const admissions: string[] = [];
	for (const { subject } of signIns) if (admissions.at(-1) !== subject) admissions.push(subject);
	return admissions;
}
