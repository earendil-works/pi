// A thing held through an interface on the page (target §5, §7): `useThingAs(Interface, workspace, thing)` holds the
// thing's own kind's object typed as the interface, as the server's `thingAs` does, with the page's authorities:
// the kind from `useLocate` (never from the caller; a list row's kind is only a hint), the kind's registration on this
// page (`pi.things.pages`, its version chain), and the versions the server binds (`ThingKindsView`).
// The binding is the newest version both the server binds and this page knows that implements exactly the requested
// interface identity (`pageBinding`); the hold is the page's one reference to it (`useHeld`). It follows the page's
// kind registry and `ThingKindsView`: a mounted page holds once the kind's page facet loads, a reinstall heals without
// a remount, and a changed advertisement selects again (no match withdraws the reference). Refusals are told once per
// registration. Hooks only, in the base's page code (`/v1/web`).

import { BACKGROUND_CONTEXT, type PluginError, reportError, type WorkspaceId } from "@earendil-works/p4/v1";
import { useHeld, useRegistry, useWatch } from "@earendil-works/p4/v1/web";
import { useEffect, useMemo } from "react";
import { answerCache } from "../api/v1/web/answer-cache.ts";
import { type Advertised, advertisedKinds, INTERFACE_MISMATCH, INTERFACE_VERSION, pageBinding } from "./binding.ts";
import type { ThingInterface } from "./interface.ts";
import type { InterfaceRef } from "./interface-ref.ts";
import type { IdOf } from "./kind.ts";
import { ThingKindsView } from "./kinds-view.ts";
import { useLocate } from "./lists-page.ts";
import { locatedThing } from "./locate.ts";
import { type ThingPage, ThingPages, thingHoldOf, useThingHold } from "./thing-page.ts";

/** One thing held as an interface: loading, denied (as for any hold), unavailable (why it can't be bound), or ready. */
export type InterfaceHold<I extends ThingInterface> =
	| { readonly kind: "loading" }
	| { readonly kind: "denied" }
	| { readonly kind: "unavailable"; readonly error: PluginError }
	| { readonly kind: "ready"; readonly ref: InterfaceRef<I> };

/** Thing `thing`, seen from `workspace`, held as `Interface` while the component is mounted (see the file's head). */
export function useThingAs<I extends ThingInterface>(
	Interface: I,
	workspace: WorkspaceId,
	thing: IdOf<I>,
): InterfaceHold<I> {
	const located = useLocate({ workspace, thing });
	const pages = useRegistry(ThingPages);
	const kinds = useKindsView();
	const kind = locatedThing(located)?.kind;
	const page = kind === undefined ? undefined : pages?.get(kind);
	const choice = useMemo(
		() =>
			kind === undefined || kinds === undefined || pages === undefined
				? undefined
				: pageBinding(Interface.identity, kind, page?.value.info.versions, kinds),
		[Interface, kind, page, kinds, pages],
	);
	const bound = choice?.kind === "bound" ? choice.binding : undefined;
	const hold = thingHoldOf(
		useThingHold(bound?.contract ?? Interface.contract, bound === undefined ? undefined : { workspace, thing }),
	);
	useEffect(() => {
		if (choice?.kind === "refused" && page !== undefined) reportOnce(page.value, Interface, choice.error);
	}, [choice, page, Interface]);
	if (located.kind === "denied") return DENIED;
	if (choice === undefined) return LOADING;
	if (choice.kind === "refused") return unavailableOf(choice);
	if (hold.kind !== "ready") return hold;
	// The bound version implements `Interface` exactly (its identity), so its reference has the interface's members.
	return readyOf(hold) as InterfaceHold<I>;
}

/** A refused binding as the hook answers it: one answer per refusal. */
const unavailableOf = answerCache(
	(choice: { readonly error: PluginError }) => ({ kind: "unavailable", error: choice.error }) as const,
);

/** A ready hold as the interface's: one answer per hold answer (a new one per state and grant). */
const readyOf = answerCache(
	(hold: { readonly ref: unknown }): InterfaceHold<ThingInterface> => ({
		kind: "ready",
		ref: hold.ref as InterfaceRef<ThingInterface>,
	}),
);

/** Every kind's data the server advertises (`ThingKindsView`), held while the component is mounted. */
export function useKindsView(): Advertised | undefined {
	const ref = useHeld(ThingKindsView, {});
	const kinds = useWatch(ref?.kinds);
	const interfaces = useWatch(ref?.interfaces);
	return useMemo(
		() =>
			kinds === undefined || interfaces === undefined ? undefined : { kinds: advertisedKinds(kinds), interfaces },
		[kinds, interfaces],
	);
}

const LOADING = { kind: "loading" } as const;

const DENIED = { kind: "denied" } as const;

/** The registrations a refusal was told for, per interface: each told once per registration of the kind. */
const told = new WeakMap<ThingPage, Set<string>>();

/** The refusals a holder reports: the ones naming a party to update; `UNINSTALLED` and `NOT_ON_THIS_HOST` aren't. */
const REPORTED: ReadonlySet<string> = new Set([INTERFACE_VERSION, INTERFACE_MISMATCH]);

/** Reports `error` for holding a thing of `page`'s kind as `Interface`, once per registration and interface. */
export function reportOnce(page: ThingPage, Interface: ThingInterface, error: PluginError): void {
	if (!REPORTED.has(error.code)) return;
	const names = told.get(page) ?? new Set<string>();
	const key = `${Interface.name}@${Interface.version}`;
	if (names.has(key)) return;
	names.add(key);
	told.set(page, names);
	reportError(`things: holding a thing as ${Interface.name} v${Interface.version}`, error, BACKGROUND_CONTEXT);
}
