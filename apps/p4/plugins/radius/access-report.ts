// The access report (Rule 1, `docs/radius-sharing.md`): who may reach this Pi through Radius, computed here and sent
// to Radius whole (`PUT /v1/servers/<server>/access`) at every connect and every change while the link is kept. A
// failed report is repaired by the next change or connect; nothing retries on its own.
//
// `users`: the Radius user ids of the persons with an identity of the gateway's provider who have a role at a live
// place (`RolePersons`), the owner's left out. `admissions`: the admissions of the live sign-ins that came by link
// (the admission identities' sign-ins: an admission lives as long as one of them).

import { type Context, type PersonId, reportError, until, type Watchable } from "@earendil-works/p4/v1";
import type { RadiusAccessValue } from "./contract.server.ts";
import { messages } from "./messages.ts";
import { radiusError } from "./problems.ts";
import { radiusRequest } from "./radius-api.ts";

/** What one report says: Radius user ids and admission ids, each sorted. */
export type AccessSet = { readonly users: string[]; readonly admissions: string[] };

/** The report that lets no one in: sent first when remote access is turned off on purpose. */
export const NO_ACCESS: AccessSet = { users: [], admissions: [] };

/** The most users one report names (Radius's limit). */
export const USERS_MAX = 1_000;

/** The most admissions one report names (Radius's limit). */
export const ADMISSIONS_MAX = 10_000;

/**
 * The Radius user ids to report: of `identities` (one provider's, each with its person), those whose person is in
 * `persons` (`RolePersons`, sorted), `owner`'s left out, sorted, at most `USERS_MAX` (more is reported).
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

/** What the reporting loop follows, live: the connects the host link told, and the set to report now. */
export type ReportState = { readonly connects: Connects; readonly set: AccessSet };

/** The connects the host link told (a count, so each is a change) and the server id of the last. */
export type Connects = { readonly count: number; readonly server: string };

/**
 * Reports `state`'s set as `access` after each connect counted after this began, and again after each change of it,
 * until `context` aborts, telling `committed` each set Radius took; a failure goes to the log and is left to the next
 * change or connect.
 */
export async function keepReported(
	access: RadiusAccessValue,
	state: Watchable<ReportState>,
	committed: (set: AccessSet) => void,
	context: Context,
): Promise<void> {
	const before = state.value.connects.count;
	let sent: ReportState | undefined;
	const due = ({ connects, set }: ReportState) =>
		connects.count > before &&
		(sent === undefined || sent.connects.count !== connects.count || !sameSet(sent.set, set));
	for (;;) {
		try {
			sent = await until(state, due, context);
		} catch {
			// The link is no longer kept.
			return;
		}
		const { set } = sent;
		await putAccess(access, sent.connects.server, set, context).then(
			() => committed(set),
			(error: unknown) => {
				if (!context.abortSignal?.aborted) reportError("radius: reporting who may reach this Pi", error, context);
			},
		);
	}
}

/** Sends `set` as server `server`'s access (`204` once Radius committed it); a refusal rejects. */
export async function putAccess(
	access: RadiusAccessValue,
	server: string,
	set: AccessSet,
	context: Context,
): Promise<void> {
	if (set.users.length > USERS_MAX || set.admissions.length > ADMISSIONS_MAX) {
		reportError(
			"radius: more people may reach this Pi than Radius takes; the first are reported",
			new Error(`${set.users.length} users, ${set.admissions.length} admissions`),
			context,
		);
	}
	const body = { users: set.users.slice(0, USERS_MAX), admissions: set.admissions.slice(0, ADMISSIONS_MAX) };
	const bearer = await access.token(context);
	const path = `/v1/servers/${encodeURIComponent(server)}/access`;
	const response = await radiusRequest(access.gateway, bearer, "PUT", path, context, body);
	if (!response.ok) {
		await response.body?.cancel();
		throw radiusError(messages.message("radiusFailed"), `Radius answered ${response.status}`);
	}
}

/** Whether two access sets name the same ids, in order. */
function sameSet(a: AccessSet, b: AccessSet): boolean {
	return a === b || (sameIds(a.users, b.users) && sameIds(a.admissions, b.admissions));
}

/** Whether two sorted id lists are the same. */
function sameIds(a: readonly string[], b: readonly string[]): boolean {
	return a.length === b.length && a.every((id, at) => id === b[at]);
}
