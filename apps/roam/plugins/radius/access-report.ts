// The access report (Rule 1, `docs/radius-sharing.md`): who may reach this Pi through Radius, computed here and sent
// to Radius whole (`PUT /v1/servers/<server>/access`) at every connect and every change while the link is kept. A
// failed report is repaired by the next change or connect; nothing retries on its own.
//
// What one report says is computed by `ReportedAccess` (`reported-access.ts`), held while a link is kept.

import { type Context, reportError, until, type Watchable, withAbortSignal } from "@earendil-works/pi-roam/v1";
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

/** What the reporting loop follows, live: the connects the host link told, and the set to report now. */
export type ReportState = { readonly connects: Connects; readonly set: AccessSet };

/** The connects the host link told (a count, so each is a change) and the server id of the last. */
export type Connects = { readonly count: number; readonly server: string };

/**
 * Reports `state`'s set as `access` after each connect counted after this began, and again after each change of it,
 * telling `committed` each set Radius took, until `stop` aborts (or `context`); a report under way is finished first
 * (sent with `context`), so a report sent after this resolved is never overtaken. A failure goes to the log and is
 * left to the next change or connect.
 */
export async function keepReported(
	access: RadiusAccessValue,
	state: Watchable<ReportState>,
	committed: (set: AccessSet) => void,
	stop: AbortSignal,
	context: Context,
): Promise<void> {
	const before = state.value.connects.count;
	const waiting = withAbortSignal(stop, context);
	let sent: ReportState | undefined;
	const due = ({ connects, set }: ReportState) =>
		connects.count > before &&
		(sent === undefined || sent.connects.count !== connects.count || !sameSet(sent.set, set));
	for (;;) {
		try {
			sent = await until(state, due, waiting);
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
