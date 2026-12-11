// Radius's party picker contribution: on-demand people and groups for the Pi's currently signed-in organization.

import {
	arr,
	type Context,
	checkValue,
	contribute,
	type FacetHost,
	lit,
	obj,
	opt,
	type P4Principal,
	type Schema,
	str,
} from "@earendil-works/p4/v1";
import {
	type PartyPickerCandidate,
	type PartyPickerSource,
	PartyPickerSources,
} from "@earendil-works/p4/v1/server/things";
import { RadiusAccess, type RadiusAccessValue } from "./contract.server.ts";
import { messages } from "./messages.ts";
import { open, principalOf } from "./oauth.ts";
import { radiusPlugin } from "./plugin.ts";
import { radiusError } from "./problems.ts";

/** Contributes a source for the current sign-in without listing anyone until asked. */
export function servePartyPickerSource(host: FacetHost<P4Principal>): void {
	contribute(host, radiusPlugin.id("party-picker-candidates"), (self) => {
		const access = self.registry(RadiusAccess);
		const source = self.writable<PartyPickerSource | undefined>(undefined);
		let shown: RadiusAccessValue | undefined;
		const follow = (current: RadiusAccessValue | undefined) => {
			if (current === shown) return;
			shown = current;
			if (current === undefined) {
				source.set(undefined);
				return;
			}
			const list = async (kind: "members" | "groups", context: Context) => {
				// An old picker may still hold this source, or the account may change while a request is in flight.
				if (access.value !== current) throw accountChanged();
				const candidates = await listCandidates(current, kind, context);
				if (access.value !== current) throw accountChanged();
				return candidates;
			};
			source.set({ people: (context) => list("members", context), groups: (context) => list("groups", context) });
		};
		self.open(
			async () => follow(access.value),
			() => {},
		);
		self.on(access, ({ value }) => follow(value));
		self.contribute(PartyPickerSources, source);
	});
}

/** Radius's list answers: only the fields the picker uses. */
const MembersAnswer = open(
	obj({
		ok: lit(true),
		members: arr(open(obj({ user_id: str({ min: 1 }), email: str({ min: 1 }), display_name: opt(str()) }))),
	}),
);
const GroupsAnswer = open(
	obj({ ok: lit(true), groups: arr(open(obj({ id: str({ min: 1 }), name: str({ min: 1 }) }))) }),
);

const REQUEST_MS = 30_000;

/** Lists just the requested kind. A group's rows never need a membership lookup. */
async function listCandidates(
	access: RadiusAccessValue,
	kind: "members" | "groups",
	context: Context,
): Promise<readonly PartyPickerCandidate[]> {
	context.abortSignal?.throwIfAborted();
	const bearer = await access.token(context);
	const timeout = AbortSignal.timeout(REQUEST_MS);
	const signal = context.abortSignal === undefined ? timeout : AbortSignal.any([context.abortSignal, timeout]);
	const path = `/v1/organizations/${encodeURIComponent(access.organization)}/${kind}`;
	let rows: readonly PartyPickerCandidate[];
	if (kind === "members") {
		// The owner is already in Pi. Exclude their exact Radius ID, never an email match.
		const actor = await principalOf(access.gateway, bearer, signal);
		if (actor.organization !== access.organization) throw accountChanged();
		const { members } = await listJson(MembersAnswer, new URL(path, access.gateway), bearer, signal, context);
		rows = members
			.filter((member) => member.user_id !== actor.principal)
			.map(({ user_id, display_name, email }) => {
				const label = display_name?.trim() || email;
				return { key: user_id, label, ...(label === email ? {} : { detail: email }) };
			});
	} else {
		const { groups } = await listJson(GroupsAnswer, new URL(path, access.gateway), bearer, signal, context);
		rows = groups.map(({ id, name }) => ({ key: id, label: name }));
	}
	if (new Set(rows.map(({ key }) => key)).size !== rows.length)
		throw radiusError(messages.message("radiusFailed"), "duplicate candidate IDs in the Radius listing");
	return rows;
}

/** Reads Radius's wire answer without logging the bearer or the contents of either listing. */
async function listJson<T>(
	schema: Schema<T>,
	url: URL,
	bearer: string,
	signal: AbortSignal,
	context: Context,
): Promise<T> {
	let response: Response;
	try {
		response = await fetch(url, {
			headers: { authorization: `Bearer ${bearer}`, accept: "application/json" },
			redirect: "error",
			signal,
		});
	} catch {
		context.abortSignal?.throwIfAborted();
		throw radiusError(messages.message("unreachable"), "could not read the Radius organization listing");
	}
	if (!response.ok) {
		await response.body?.cancel().catch(() => {});
		throw radiusError(
			messages.message(response.status === 401 ? "signInRefused" : "radiusFailed"),
			`Radius answered ${response.status}`,
		);
	}
	const answer: unknown = await response.json().catch(() => {
		context.abortSignal?.throwIfAborted();
		throw radiusError(messages.message("radiusFailed"), "the Radius organization listing was not JSON");
	});
	if (checkValue(schema, answer) !== undefined)
		throw radiusError(messages.message("radiusFailed"), "unexpected Radius organization listing");
	// Checked against the wire schema above.
	return answer as T;
}

function accountChanged(): Error {
	return radiusError(messages.message("radiusFailed"), "the Radius account changed");
}
