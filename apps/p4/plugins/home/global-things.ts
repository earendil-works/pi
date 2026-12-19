// Global's things as Home draws them (`useGlobalThings`; `GlobalThingsOf`, the token's component, hands them to another
// plugin's page): the things living in Pi the reader is let in on, each with its
// kind's icon and whether it is in effect, and apart from them the model providers (the floor's slot, the strip's new
// square). In effect is decided per kind Home knows: the Radius thing while the Pi is signed in to Radius (then with a
// tick), the backup while it is on and has a target (off: coming soon, since backups can't be turned on yet; on
// without a target: not set up), the public address while others reach the Pi somewhere: at a public origin (Radius's
// remote access, on) or a host name of its own (else only on this device); every other thing is in effect. Home's floor leaves out what
// stands for a model provider and what a provider's sign-in brings in besides it (`useFloorThings`).

import { type IdOf, idOf, type KindName, PublicOrigin, type ThingId, type WorkspaceId } from "@earendil-works/p4/v1";
import { BackupKind } from "@earendil-works/p4/v1/backup";
import { McpServerKind } from "@earendil-works/p4/v1/mcp";
import { ModelProviderV5 } from "@earendil-works/p4/v1/providers";
import { PublicAddressKind } from "@earendil-works/p4/v1/public-address";
import { RadiusAccount } from "@earendil-works/p4/v1/radius";
import { SessionDefaultsKind } from "@earendil-works/p4/v1/sessions";
import { useHeld, useHeldEach, useKindIcon, useMessages, useThing, useThings } from "@earendil-works/p4/v1/web";
import { type ComponentType, type ReactNode, useMemo } from "react";
import { messages } from "./messages.ts";

/** Whether a thing is in effect, and if not why (its square muted, the reason in its name). */
export type ThingEffect = { readonly kind: "on" } | { readonly kind: "off"; readonly why: string };

/** What sits on a thing's square besides its icon: nothing, or a tick (the Radius thing signed in). */
export type ThingBadge = "none" | "tick";

/** One of Global's things (see the file's head). */
export type GlobalThing = {
	readonly thing: ThingId;
	readonly kind: KindName;
	readonly name: string;
	readonly Icon: ComponentType;
	readonly effect: ThingEffect;
	readonly badge: ThingBadge;
	/** Session defaults: the thing the connected act is about, set beside the act. */
	readonly defaults: boolean;
};

/** Global's things, as a list's hold: the things (providers left out), in Home's order, the providers, the Radius thing. */
export type GlobalThings =
	| { readonly kind: "loading" }
	| { readonly kind: "unavailable" }
	| { readonly kind: "failed"; readonly error: string }
	| {
			readonly kind: "ready";
			readonly things: readonly GlobalThing[];
			readonly providers: readonly GlobalThing[];
			/** The Radius thing (none without the Radius plugin). */
			readonly radius: IdOf<typeof RadiusAccount> | undefined;
	  };

/** What `GlobalThingsOf` takes: Pi, and what to draw with its things as they stand. */
export type GlobalThingsOfProps = {
	readonly pi: WorkspaceId;
	readonly children: (things: GlobalThings) => ReactNode;
};

/** Draws `children` with Global's things at `pi` (see `useGlobalThings`). */
export function GlobalThingsOf({ pi, children }: GlobalThingsOfProps): ReactNode {
	return children(useGlobalThings(pi));
}

/** What Home reads of the Radius thing: the sign-in. */
const ACCOUNT = ["account"] as const;

/** What Home reads of the backup thing: whether it is on, and where it goes. */
const BACKUP = ["enabled", "target"] as const;

/** What Home reads of the public address: its own host names. */
const HOSTS = ["hosts"] as const;

/** What Home reads of the Pi's public origin. */
const ORIGIN = ["origin"] as const;

/** Global's things at Pi `pi`. */
export function useGlobalThings(pi: WorkspaceId): GlobalThings {
	const { t } = useMessages(messages);
	const iconOf = useKindIcon();
	const listed = useThings(pi, { from: "here" });
	const rows = listed.kind === "ready" ? listed.rows : undefined;
	const radiusId = rows?.map((row) => idOf(RadiusAccount, row)).find(Boolean);
	const backupId = rows?.map((row) => idOf(BackupKind, row)).find(Boolean);
	const addressId = rows?.map((row) => idOf(PublicAddressKind, row)).find(Boolean);
	const radius = useThing(RadiusAccount, pi, radiusId, ACCOUNT);
	const backup = useThing(BackupKind, pi, backupId, BACKUP);
	const address = useThing(PublicAddressKind, pi, addressId, HOSTS);
	const origin = useHeld(PublicOrigin, {}, ORIGIN);
	const account = radius.kind === "ready" ? radius.held.data.account.status : undefined;
	// Both read on every path (a member read and never used is warned of).
	const backupEnabled = backup.kind === "ready" ? backup.held.data.enabled : undefined;
	const backupTarget = backup.kind === "ready" ? backup.held.data.target : undefined;
	const backupOff = backupEnabled === false ? t("comingSoon") : backupTarget === null ? t("notSetUp") : undefined;
	// Both read on every path, as the backup's.
	const hosts = address.kind === "ready" ? address.held.data.hosts.length : undefined;
	const publicOrigin = origin.kind === "ready" ? origin.held.data.origin : undefined;
	const addressOff = hosts === 0 && publicOrigin === null ? t("onlyThisDevice") : undefined;
	return useMemo((): GlobalThings => {
		if (listed.kind === "loading") return LOADING;
		if (listed.kind === "unavailable") return UNAVAILABLE;
		if (listed.kind === "failed") return { kind: "failed", error: listed.error };
		const things: GlobalThing[] = [];
		const providers: GlobalThing[] = [];
		for (const row of listed.rows) {
			if (!row.letIn || row.hidden) continue;
			const provider = row.implements === ModelProviderV5.name;
			const isRadius = row.kind === RadiusAccount.name;
			const off =
				isRadius && account !== undefined && account !== "signedIn"
					? t("notSignedIn")
					: row.kind === BackupKind.name
						? backupOff
						: row.kind === PublicAddressKind.name
							? addressOff
							: undefined;
			(provider ? providers : things).push({
				thing: row.thing,
				kind: row.kind,
				name: row.name,
				Icon: iconOf(row.kind),
				effect: off === undefined ? ON : { kind: "off", why: off },
				badge: isRadius && account === "signedIn" ? "tick" : "none",
				defaults: row.kind === SessionDefaultsKind.name,
			});
		}
		return { kind: "ready", things: ordered(things), providers, radius: radiusId };
	}, [listed, account, backupOff, addressOff, iconOf, t, radiusId]);
}

const ON: ThingEffect = { kind: "on" };
const LOADING: GlobalThings = { kind: "loading" };
const UNAVAILABLE: GlobalThings = { kind: "unavailable" };

/** Where Session defaults goes among the things: the end of the floor's second row, right under the slot. */
const DEFAULTS_AT = 10;

/**
 * Home's order: by name, Session defaults moved to the end of the floor's second row (beside the act that is about
 * it), or last with fewer things.
 */
function ordered(things: readonly GlobalThing[]): readonly GlobalThing[] {
	const sorted = things.toSorted((a, b) => a.name.localeCompare(b.name));
	const defaults = sorted.findIndex((thing) => thing.defaults);
	if (defaults < 0) return sorted;
	const [moved] = sorted.splice(defaults, 1);
	sorted.splice(Math.min(DEFAULTS_AT, sorted.length), 0, moved);
	return sorted;
}

/** What the floor reads of an MCP server: the sign-in source it is reached through. */
const SOURCE = ["source"] as const;

/**
 * Global's `things` as Home's floor shows them (`floorOf`): the same things before and after a model provider lands in
 * the slot, so the floor keeps its squares and their places. The provider's square is its plugin's, so what its
 * plugin's sign-in brings into Global besides it stays off the floor: the things of a provider's plugin (Radius's
 * machines, made by its sync once signed in), and an MCP server reached through a plugin's sign-in (its `source`: only
 * that plugin's server code makes one, at the source's address), which waits off the floor until its source is read; a
 * server added by hand has no source and stays. The Pi's Radius account stands for that provider, so it is left out
 * before one lands too. By kind and by the server's own data, so Home names no other plugin's thing.
 */
export function useFloorThings(pi: WorkspaceId, things: readonly GlobalThing[]): readonly GlobalThing[] {
	const listed = useThings(pi, { from: "here" });
	const providerKinds = useMemo(
		() =>
			listed.kind === "ready"
				? listed.rows
						.filter((row) => row.letIn && !row.hidden && row.implements === ModelProviderV5.name)
						.map((row) => row.kind)
				: NO_KINDS,
		[listed],
	);
	const servers = useMemo(() => things.filter((thing) => thing.kind === McpServerKind.name), [things]);
	const params = useMemo(() => servers.map((server) => ({ workspace: pi, thing: server.thing })), [servers, pi]);
	const sources = useHeldEach(McpServerKind.contract, params, SOURCE);
	return useMemo(() => {
		const throughPlugin = new Set<ThingId>();
		servers.forEach((server, index) => {
			const held = sources[index];
			if (held?.kind !== "ready" || held.held.data.source !== null) throughPlugin.add(server.thing);
		});
		return floorOf(things, providerKinds, throughPlugin);
	}, [things, providerKinds, servers, sources]);
}

const NO_KINDS: readonly KindName[] = [];

/**
 * The floor's things of `things` (see `useFloorThings`): without the Pi's Radius account, the things of the plugin of
 * a provider in Global (`providerKinds`, the providers' kinds), and the MCP servers `throughPlugin` names.
 */
export function floorOf(
	things: readonly GlobalThing[],
	providerKinds: readonly KindName[],
	throughPlugin: ReadonlySet<ThingId>,
): readonly GlobalThing[] {
	const brought = new Set(providerKinds.map(pluginOf));
	return things.filter(
		(thing) =>
			thing.kind !== RadiusAccount.name && !brought.has(pluginOf(thing.kind)) && !throughPlugin.has(thing.thing),
	);
}

/** The plugin that declared kind `kind`: its name before the last dot (as `plugin(...)` makes a kind's name). */
function pluginOf(kind: KindName): string {
	return kind.slice(0, kind.lastIndexOf("."));
}
