// A thing held through an interface on the page (target §5, §7): `useThingAs(Interface, workspace, thing)` holds the
// thing's own kind's object typed as the interface, as the server's `thingAs` does, with the page's authorities:
// the kind from `useLocate` (never from the caller; a list row's kind is only a hint), the kind's registration on this
// page (`things.pages`, its version chain), and the versions the server binds (`ThingKindsView`). The binding is the
// newest version both the server binds and this page knows that implements exactly the requested interface identity
// (`selectBinding`); the hold is the page's one reference to it (`useHeld`). It follows the page's kind registry and
// `ThingKindsView`: a mounted page holds once the kind's page facet loads, a reinstall heals without a remount, and a
// changed advertisement selects again (no match withdraws the reference). Refusals are told once per registration.
// Hooks only: the base bundle carries this file through `/v1/web`.

import { BACKGROUND_CONTEXT, PluginError, reportError } from "@earendil-works/p4/v1";
import { useHeld, useRegistry, useWatch } from "@earendil-works/p4/v1/web";
import { useEffect, useMemo } from "react";
import { type Bindable, type Selection, selectBinding } from "./binding.ts";
import type { InterfaceIdentity, ThingInterface } from "./interface.ts";
import type { InterfaceRef } from "./interface-ref.ts";
import type { KindVersion } from "./kind.ts";
import { type KindView, ThingKindsView } from "./kinds-view.ts";
import { useLocate } from "./lists-page.ts";
import { locatedThing } from "./locate.ts";
import { type ThingPage, ThingPages, useThingHold } from "./thing-page.ts";

/** One thing held as an interface: loading, denied (as for any hold), unavailable (why it can't be bound), or ready. */
export type InterfaceHold<I extends ThingInterface> =
	| { readonly kind: "loading" }
	| { readonly kind: "denied" }
	| { readonly kind: "unavailable"; readonly error: PluginError }
	| { readonly kind: "ready"; readonly ref: InterfaceRef<I> };

/** Thing `thing`, seen from `workspace`, held as `Interface` while the component is mounted (see the file's head). */
export function useThingAs<I extends ThingInterface>(Interface: I, workspace: string, thing: string): InterfaceHold<I> {
	const located = useLocate({ workspace, thing });
	const pages = useRegistry(ThingPages);
	const kinds = useKindsView();
	const kind = locatedThing(located)?.kind;
	const page = kind === undefined ? undefined : pages?.get(kind);
	const choice = useMemo(
		() =>
			kind === undefined || kinds === undefined || pages === undefined
				? undefined
				: choose(Interface, kind, page?.value, kinds),
		[Interface, kind, page, kinds, pages],
	);
	const bound = choice?.kind === "bound" ? choice.binding : undefined;
	const { hold } = useThingHold(
		bound?.contract ?? Interface.contract,
		bound === undefined ? undefined : { workspace, thing },
	);
	useEffect(() => {
		if (choice?.kind === "refused" && page !== undefined) reportOnce(page.value, Interface, choice.error);
	}, [choice, page, Interface]);
	if (located.kind === "denied") return DENIED;
	if (choice === undefined) return LOADING;
	if (choice.kind === "refused") return { kind: "unavailable", error: choice.error };
	if (hold.kind !== "ready") return hold;
	// The bound version implements `Interface` exactly (its identity), so its reference has the interface's members.
	return { kind: "ready", ref: hold.ref as unknown as InterfaceRef<I> };
}

/** Every kind's data the server advertises (`ThingKindsView`), held while the component is mounted. */
export function useKindsView():
	| { readonly kinds: ReadonlyMap<string, KindView>; readonly interfaces: Owners }
	| undefined {
	const ref = useHeld(ThingKindsView, {});
	const kinds = useWatch(ref?.kinds);
	const interfaces = useWatch(ref?.interfaces);
	return useMemo(
		() =>
			kinds === undefined || interfaces === undefined
				? undefined
				: { kinds: new Map(Object.entries(kinds)), interfaces },
		[kinds, interfaces],
	);
}

/** The interfaces' owners as `ThingKindsView` advertises them, by name. */
type Owners = Readonly<Record<string, { readonly plugin: string; readonly versions: readonly InterfaceIdentity[] }>>;

/** A version the page may bind: one the server binds and this page knows, with this page's contract handle. */
type PageBinding = Bindable & { readonly contract: KindVersion["contract"] };

const LOADING = { kind: "loading" } as const;

const DENIED = { kind: "denied" } as const;

/**
 * The binding of `kind` for `Interface` on this page, its registration `page` (none: its page facet isn't loaded),
 * the server's advertisement `kinds`: among the versions both bind (`selectBinding`), or why none fits.
 */
function choose<I extends ThingInterface>(
	Interface: I,
	kind: string,
	page: ThingPage | undefined,
	kinds: NonNullable<ReturnType<typeof useKindsView>>,
): Selection<PageBinding> {
	const served = kinds.kinds.get(kind);
	const owned = kinds.interfaces[Interface.name];
	const owner = owned === undefined ? undefined : { value: { versions: owned.versions }, plugin: owned.plugin };
	if (served === undefined) return selectBinding(Interface.identity, kind, undefined, owner);
	// What the server would bind decides first: its refusals name the party to update.
	const onServer = selectBinding(Interface.identity, kind, item(served, served.served), owner);
	if (onServer.kind === "refused") return onServer;
	if (page === undefined) return notOnThisPage(kind, served.plugin, "its page facet isn't loaded");
	const chosen = selectBinding(Interface.identity, kind, item(served, shared(served, page.info.versions)), owner);
	// The server binds a fitting version this page doesn't know: this page has another build of the kind.
	return chosen.kind === "bound" ? chosen : notOnThisPage(kind, served.plugin, "this page has another build of it");
}

/** The versions `served` binds that `chain` (this page's) knows too, each with this page's contract handle. */
function shared(served: KindView, chain: readonly KindVersion[]): readonly PageBinding[] {
	return served.served.flatMap((binding) => {
		const known = chain.find(
			({ contract }) => contract.version === binding.version && contract.fingerprint === binding.fingerprint,
		);
		return known === undefined ? [] : [{ ...binding, contract: known.contract }];
	});
}

/** `served` as `selectBinding` takes a registration: its plugin and the versions it may bind. */
function item<B extends Bindable>(served: KindView, bindings: readonly B[]) {
	return { value: { served: bindings }, plugin: served.plugin };
}

/** The refusal of a kind whose registration this page lacks (its plugin's page facet, or the same build of it). */
function notOnThisPage(kind: string, plugin: string, why: string): Selection<PageBinding> {
	return {
		kind: "refused",
		error: new PluginError(
			"not_on_this_host",
			`things: ${kind} isn't on this page (${why}): reload the page or check the ${plugin} plugin's web facet`,
			{
				kind,
				plugin,
			},
		),
	};
}

/** The registrations a refusal was told for, per interface: each told once per registration of the kind. */
const told = new WeakMap<ThingPage, Set<string>>();

/** The refusals a holder reports: the ones naming a party to update; `uninstalled` and `not_on_this_host` aren't. */
const REPORTED: ReadonlySet<string> = new Set(["interface_version", "interface_mismatch"]);

/** Reports `error` for holding a thing of `page`'s kind as `Interface`, once per registration and interface. */
function reportOnce(page: ThingPage, Interface: ThingInterface, error: PluginError): void {
	if (!REPORTED.has(error.code)) return;
	const names = told.get(page) ?? new Set<string>();
	const key = `${Interface.name}@${Interface.version}`;
	if (names.has(key)) return;
	names.add(key);
	told.set(page, names);
	reportError(`things: holding a thing as ${Interface.name} v${Interface.version}`, error, BACKGROUND_CONTEXT);
}
