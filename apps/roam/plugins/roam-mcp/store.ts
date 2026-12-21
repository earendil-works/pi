// Connected apps, their credentials and recent activity. Only server code supplies the person; no token is stored.

import {
	and,
	bool,
	type Ctx,
	EpochMs,
	epochNow,
	eq,
	type FacetHost,
	forbidden,
	gt,
	inArray,
	int,
	invalid,
	method,
	NO_TIME,
	nul,
	obj,
	oneOf,
	PersonId,
	type PiRoamPrincipal,
	queries,
	query,
	type Rung,
	str,
	type TableOf,
	type Tx,
	union,
	uuidv7,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import {
	hashToken,
	matchesHash,
	newToken,
	People,
	PersonsRemoved,
	type PersonsRemovedStep,
} from "@earendil-works/pi-roam/v1/server";
import { ActionId, AppAction, type AppGrant, AppId, appGrantFields, ConnectedApp } from "./contract.ts";
import { messages } from "./messages.ts";
import { roamMcpPlugin } from "./plugin.ts";

/** The server's store. The lists and authentication return public details only; issue returns the credential once. */
export const AppStore = roamMcpPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		allowGuests: bool(),
		setAllowGuests: method(obj({ allow: bool() })),
		apps: queries(ConnectedApp, { ofPerson: obj({ person: PersonId }), one: obj({ person: PersonId, app: AppId }) }),
		activity: queries(AppAction, { ofPerson: obj({ person: PersonId }) }),
		issue: method(obj({ ...appGrantFields, person: PersonId, workspaceName: str() }), obj({ token: str() })),
		revoke: method(obj({ person: PersonId, app: AppId }), bool()),
		authenticate: method(obj({ token: str() }), union([obj({ person: PersonId, app: ConnectedApp }), nul()])),
		start: method(obj({ person: PersonId, app: AppId, workspace: WorkspaceId, tool: str() }), ActionId),
		finish: method(obj({ action: ActionId, outcome: oneOf("completed", "failed") })),
	},
});

const Policy = roamMcpPlugin.document("policy", {
	version: 1,
	schema: obj({ allowGuests: bool() }),
	initial: () => ({ allowGuests: false }),
	persist: true,
	checkpointWhen: () => true,
});

const appColumns = {
	app: str<AppId>(),
	label: str(),
	workspace: WorkspaceId,
	workspaceName: str(),
	role: str<Rung>(),
	readOnly: bool(),
	descendants: bool(),
	createdAt: EpochMs,
	lastUsedAt: EpochMs,
};

const Apps = roamMcpPlugin.table("apps", {
	version: 1,
	columns: { ...appColumns, person: PersonId, hash: str() },
	key: ["app"],
	indexes: { by_person_created: ["person", "createdAt", "app"] },
});

const actionColumns = {
	action: str<ActionId>(),
	app: str<AppId>(),
	label: str(),
	workspace: WorkspaceId,
	tool: str(),
	at: EpochMs,
	outcome: str<AppAction["outcome"]>(),
};

// The label stays with each action after revocation. Sequence numbers order starts even on a clock reset.
const Activity = roamMcpPlugin.table("activity", {
	version: 1,
	columns: { ...actionColumns, person: PersonId, sequence: int() },
	key: ["action"],
	indexes: { by_person_sequence: ["person", "sequence", "action"] },
});

/** Serves the Pi's guest policy and every person's apps and activity. */
export function serveAppStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(AppStore, (_params, self) => {
		const policy = self.document(Policy);
		const apps = self.table(Apps);
		const activity = self.table(Activity);
		const remove: PersonsRemovedStep = (persons, ctx) =>
			self.tx(async (tx) => {
				tx.deleteWhere(apps, (r) => inArray(r.person, persons));
				tx.deleteWhere(activity, (r) => inArray(r.person, persons));
			}, ctx);
		self.contribute(PersonsRemoved, remove);
		self.onLive((ctx) => removeOrphans(apps, activity, remove, ctx));
		return {
			allowGuests: self.derive([policy], ([p]) => p.allowGuests),
			setAllowGuests: ({ allow }, ctx) =>
				policy.change((draft) => {
					draft.allowGuests = allow;
					return null;
				}, ctx),
			// Index `by_person_created` backwards. Exclude the verifier even from the SELECT.
			apps: self.queries(
				apps,
				{ reads: Object.keys(appColumns), map: (row): ConnectedApp => row },
				{
					ofPerson: appsOf,
					one: ({ person, app }: { person: PersonId; app: AppId }) =>
						query(Apps).where((row) => and(eq(row.app, app), eq(row.person, person))),
				},
			),
			// Index `by_person_sequence` backwards, newest start first.
			activity: self.queries(
				activity,
				{ reads: Object.keys(actionColumns), map: (row): AppAction => row },
				{
					ofPerson: ({ person }: { person: PersonId }) => actionsOf(person, "desc"),
				},
			),
			issue: (grant, ctx) => self.tx((tx) => issue(tx, apps, grant), ctx),
			revoke: ({ person, app }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(apps, { app }))?.person !== person) return false;
					tx.delete(apps, { app });
					return true;
				}, ctx),
			authenticate: ({ token }, ctx) => {
				// The client's token: 12 random bytes of public lookup key followed by 32 secret bytes, both base64url.
				// No dot: never an ordinary Roam sign-in. Only a matching verifier authenticates the parsed app id.
				const match = /^pr_mcp_([A-Za-z0-9_-]{16})[A-Za-z0-9_-]{43}$/.exec(token);
				if (!match) return Promise.resolve(null);
				const app = match[1] as AppId;
				return self.tx((tx) => authenticate(tx, apps, app, token), ctx);
			},
			start: (call, ctx) =>
				self.tx(async (tx) => {
					// Revocation and this check share one transaction queue. Never record or dispatch for a missing app.
					const row = await tx.get(apps, { app: call.app });
					const at = epochNow();
					if (row?.person !== call.person || expired(row, at)) throw forbidden("roam-mcp: app unavailable");
					return append(tx, activity, { ...call, label: row.label, at });
				}, ctx),
			finish: ({ action, outcome }, ctx) =>
				self.tx(async (tx) => {
					// An action may outlive its app, but finishing cannot recreate activity removed in the meantime.
					tx.update(activity, { action }, { outcome });
					return null;
				}, ctx),
		};
	});
}

// PersonsRemoved isn't replayed after a disable. Seek once per person in each index, including history-only
// people after revocation. On a failed read onLive retries; only a complete People answer can trigger deletion.
async function removeOrphans(
	apps: TableOf<typeof Apps>,
	activity: TableOf<typeof Activity>,
	remove: PersonsRemovedStep,
	ctx: Ctx<PiRoamPrincipal>,
) {
	const people = await ctx.get(People, {});
	const byCreation = query(Apps)
		.orderBy((r) => r.person)
		.orderBy((r) => r.createdAt);
	const bySequence = query(Activity)
		.orderBy((r) => r.person)
		.orderBy((r) => r.sequence);
	const batch = 100;
	for (const seek of [
		(after: PersonId) =>
			apps.page(
				byCreation.where((r) => gt(r.person, after)),
				1,
				ctx,
			),
		(after: PersonId) =>
			activity.page(
				bySequence.where((r) => gt(r.person, after)),
				1,
				ctx,
			),
	]) {
		let last = "" as PersonId; // Before every person id.
		for (;;) {
			const persons: PersonId[] = [];
			while (persons.length < batch) {
				const [row] = (await seek(last)).items;
				if (!row) break;
				last = row.person;
				persons.push(last);
			}
			if (!persons.length) break;
			const gone = new Set(persons);
			let after: string | undefined;
			do {
				const page = await people.persons.ofIds.page({ persons }, batch, ctx, { after });
				for (const row of page.items) gone.delete(row.person);
				after = page.next;
			} while (after !== undefined);
			if (gone.size) await remove([...gone], ctx);
			if (persons.length < batch) break;
		}
	}
}

function appsOf({ person }: { person: PersonId }) {
	return query(Apps)
		.where((r) => eq(r.person, person))
		.orderBy((r) => r.createdAt, "desc")
		.orderBy((r) => r.app, "desc");
}

function actionsOf(person: PersonId, order: "asc" | "desc") {
	return query(Activity)
		.where((r) => eq(r.person, person))
		.orderBy((r) => r.sequence, order)
		.orderBy((r) => r.action, order);
}

const APPS_MAX = 100;

async function issue(
	tx: Tx,
	apps: TableOf<typeof Apps>,
	grant: AppGrant & { person: PersonId; workspaceName: string },
) {
	const createdAt = epochNow();
	// Issuance alone reads this person's bounded range. Idle apps never occupy a slot.
	const { items } = await tx.page(apps, appsOf(grant), APPS_MAX);
	let active = 0;
	for (const row of items) {
		if (expired(row, createdAt)) tx.delete(apps, { app: row.app });
		else active++;
	}
	if (active >= APPS_MAX)
		throw invalid("args", "roam-mcp: too many connected apps", { message: messages.message("appLimit") });
	// The public key of this token is also the app id for revocation and attribution.
	const app = newToken(12) as AppId;
	const token = `pr_mcp_${app}${newToken()}`;
	tx.put(apps, { ...grant, app, hash: hashToken(token), createdAt, lastUsedAt: NO_TIME });
	return { token };
}

const IDLE_MS = 400 * 24 * 60 * 60_000;

function expired(app: ConnectedApp, now: EpochMs): boolean {
	return now - (app.lastUsedAt || app.createdAt) >= IDLE_MS;
}

// Like a sign-in, touch on first use and at most once per minute thereafter, not on every HTTP request.
const TOUCH_MS = 60_000;

async function authenticate(tx: Tx, apps: TableOf<typeof Apps>, app: AppId, token: string) {
	const row = await tx.get(apps, { app });
	if (!row || !matchesHash(token, row.hash)) return null;
	const now = epochNow();
	if (expired(row, now)) {
		tx.delete(apps, { app });
		return null;
	}
	const { person, hash: _hash, ...shown } = row;
	if (shown.lastUsedAt === NO_TIME || now - shown.lastUsedAt >= TOUCH_MS) {
		tx.update(apps, { app }, { lastUsedAt: now });
		shown.lastUsedAt = now;
	}
	return { person, app: shown };
}

const ACTIONS_MAX = 200;

async function append(
	tx: Tx,
	activity: TableOf<typeof Activity>,
	call: Omit<AppAction, "action" | "outcome"> & { person: PersonId },
) {
	// Two single-row seeks at most. A keyed eviction lets other people's open lists skip the write.
	const [latest] = (await tx.page(activity, actionsOf(call.person, "desc"), 1)).items;
	const sequence = (latest?.sequence ?? 0) + 1;
	if (sequence > ACTIONS_MAX) {
		const [oldest] = (await tx.page(activity, actionsOf(call.person, "asc"), 1)).items;
		tx.delete(activity, { action: oldest!.action });
	}
	// Each start mints a new id, never reused when an old action falls off the list.
	const action = uuidv7() as ActionId;
	tx.put(activity, { ...call, action, sequence, outcome: "started" });
	return action;
}
