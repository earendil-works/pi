// A thing held through an interface on the page (target §5, §7): `useThingAs(Interface, workspace, thing)` holds the
// thing's own kind's object typed as the interface, as the server's `thingAs` does, with the page's authorities:
// the kind from `useLocate` (never from the caller; a list row's kind is only a hint), the kind's registration on this
// page (`pi.things.pages`, its version chain), and the versions the server binds (`ThingKindsView`).
// The binding is the newest version both the server binds and this page knows that implements exactly the requested
// interface identity (`pageBinding`); the hold is the page's one reference to it (`useHeld`). It follows the page's
// kind registry and `ThingKindsView`: a mounted page holds once the kind's page facet loads, a reinstall heals without
// a remount, and a changed advertisement selects again (no match withdraws the reference). Refusals are told once per
// registration. Hooks only, in the base's page code (`/v1/web`).

import {
	BACKGROUND_CONTEXT,
	type Contract,
	type PluginError,
	reportError,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { type Hold, type Read, useHeld, useRegistry } from "@earendil-works/p4/v1/web";
import { useEffect, useMemo } from "react";
import { answerCache } from "../api/v1/web/answer-cache.ts";
import { type Advertised, advertisedKinds, INTERFACE_MISMATCH, INTERFACE_VERSION, pageBinding } from "./binding.ts";
import type { ThingInterface } from "./interface.ts";
import type { IdOf } from "./kind.ts";
import { ThingKindsView } from "./kinds-view.ts";
import { useLocate } from "./lists-page.ts";
import { locatedThing } from "./locate.ts";
import { useErrorText } from "./texts.ts";
import { type ThingPage, ThingPages } from "./thing-page.ts";

/**
 * Thing `thing` (none: nothing held, loading), seen from `workspace`, held as `Interface` while the component is
 * mounted, reading what `read` names (see the file's head): unavailable also where no binding fits (the refusal told
 * once per registration where it names a party to update).
 */
export function useThingAs<I extends ThingInterface, const R extends Read<I["contract"]> = readonly []>(
	Interface: I,
	workspace: WorkspaceId,
	thing: IdOf<I> | undefined,
	read: R,
): Hold<I["contract"], R> {
	const located = useLocate(thing === undefined ? undefined : { workspace, thing });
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
	const errorText = useErrorText();
	const hold = useHeld<Contract, readonly string[]>(
		bound?.contract ?? Interface.contract,
		bound === undefined || thing === undefined ? undefined : { workspace, thing },
		read as readonly string[],
	);
	useEffect(() => {
		if (choice?.kind === "refused" && page !== undefined) reportOnce(page.value, Interface, choice.error);
	}, [choice, page, Interface]);
	if (located.kind === "denied") return UNAVAILABLE;
	if (choice?.kind === "refused") return refusedOf(choice.error, errorText);
	if (choice === undefined) return LOADING;
	// The bound version implements `Interface` exactly (its identity): its members are the interface's, by name.
	return hold as Hold<I["contract"], R>;
}

/** What a holder of the kinds' data reads. */
const KINDS_VIEW = ["kinds", "interfaces"] as const;

/** Every kind's data the server advertises (`ThingKindsView`), held while the component is mounted. */
export function useKindsView(): Advertised | undefined {
	const hold = useHeld(ThingKindsView, {}, KINDS_VIEW);
	const data = hold.kind === "ready" ? hold.held.data : undefined;
	return useMemo(
		() => (data === undefined ? undefined : { kinds: advertisedKinds(data.kinds), interfaces: data.interfaces }),
		[data],
	);
}

const LOADING = { kind: "loading" } as const;

const UNAVAILABLE = { kind: "unavailable", why: undefined } as const;

/** A binding refused, as the hook answers it: unavailable, why in its words; one answer per refusal and words. */
const refusedOf = answerCache(
	(error: PluginError, errorText: (error: unknown) => string) =>
		({ kind: "unavailable", why: errorText(error) }) as const,
);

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
