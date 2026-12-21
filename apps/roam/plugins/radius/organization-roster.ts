// Reads Radius's organization roster, validating people and group membership independently at the API boundary.

import { arr, type Context, lit, obj, opt, type Schema, type Static, str } from "@earendil-works/pi-roam/v1";
import type { RadiusAccessValue } from "./contract.server.ts";
import { checked, open, radiusRequest } from "./radius-api.ts";

const Roster = open(
	obj({
		ok: lit(true),
		members: arr(open(obj({ user_id: str({ min: 1 }), email: str({ min: 1 }), display_name: opt(str()) }))),
	}),
);

const Membership = open(
	obj({
		user_id: str({ min: 1 }),
		groups: arr(open(obj({ id: str({ min: 1 }) }))),
	}),
);

const Memberships = open(obj({ members: arr(Membership) }));

/** A complete people roster; `memberships: null` means the people were verified but their group data was not. */
export async function readRoster(access: RadiusAccessValue, bearer: string, ctx: Context) {
	const answer = await readOrganizationList(access, bearer, "members", ctx);
	const { members } = checkedRoster(Roster, answer, "members");
	const people = members.map(({ user_id, email, display_name }) => ({
		subject: user_id,
		name: (display_name?.trim() || email.trim()).slice(0, 200),
	}));
	// An ambiguous people roster is not evidence that someone left.
	if (people.some(({ name }) => name === "") || new Set(people.map(({ subject }) => subject)).size !== people.length)
		throw new RosterReadError("Radius members response contained empty names or repeated user IDs");
	const memberships = readMemberships(answer);
	return { people, memberships };
}

function readMemberships(answer: unknown): readonly Static<typeof Membership>[] | null {
	try {
		return checked(Memberships, answer).members;
	} catch {
		return null;
	}
}

const Groups = open(
	obj({ ok: lit(true), groups: arr(open(obj({ id: str({ min: 1 }), name: str({ min: 1, max: 200 }) }))) }),
);

/** A verified group snapshot, including empty groups and the built-in groups (`@owners`, `@admins`, `@members`). */
export async function readGroups(
	access: RadiusAccessValue,
	bearer: string,
	memberships: readonly Static<typeof Membership>[],
	ctx: Context,
) {
	const { groups } = checkedRoster(Groups, await readOrganizationList(access, bearer, "groups", ctx), "groups");
	const found = new Map(groups.map(({ id, name }) => [id, { subject: id, name, members: [] as string[] }]));
	if (found.size !== groups.length) throw new RosterReadError("Radius groups response contained repeated group IDs");
	for (const member of memberships) {
		// A connecting account can still have an enrollment from an earlier connection by someone else.
		if (member.user_id === access.principal) continue;
		// Radius lists built-in group memberships with the rest, so no group needs the member's role.
		for (const { id } of member.groups) found.get(id)?.members.push(member.user_id);
	}
	return [...found.values()];
}

/** A roster failure safe to log: fixed words and HTTP status, never the organization, body or thrown error. */
export class RosterReadError extends Error {}

function checkedRoster<T>(schema: Schema<T>, answer: unknown, list: "members" | "groups"): T {
	try {
		return checked(schema, answer);
	} catch {
		// The schema diagnostic can contain data from the roster.
		throw new RosterReadError(`Radius ${list} response did not contain a valid roster`);
	}
}

async function readOrganizationList(
	{ gateway, organization }: RadiusAccessValue,
	bearer: string,
	list: "members" | "groups",
	ctx: Context,
): Promise<unknown> {
	const path = `/v1/organizations/${encodeURIComponent(organization)}/${list}`;
	const response = await radiusRequest(gateway, bearer, "GET", path, ctx).catch(() => {
		throw new RosterReadError(`Radius ${list} request failed or timed out`);
	});
	if (response.status !== 200) {
		// A failed cancellation should not hide the status we already received.
		await response.body?.cancel().catch(() => {});
		throw new RosterReadError(`Radius ${list} request returned HTTP ${response.status}`);
	}
	return response.json().catch((error: unknown) => {
		throw new RosterReadError(
			error instanceof SyntaxError
				? `Radius ${list} response was not JSON`
				: `Could not read the Radius ${list} body`,
		);
	});
}
