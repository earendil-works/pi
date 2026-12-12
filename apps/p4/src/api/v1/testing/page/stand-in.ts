// What a test serves on a page stand-in's server beside the things layer's objects (`pageStandIns`' `serve`): a kind's
// object for each of its things (`standIn`), admitted by the ticks the model gives the person on the thing where it is
// held (live: a ticks change grants or denies it as the things layer would) and named by its row; the rows of a list such
// an object shows (`standInRows`: a source the test sets live, read by the object as a Chord list, so its rows keep their
// identity and page as the real list's do); and a value it shows (`standInValue`).

import {
	type AdmitSelf,
	type AnyKind,
	allow,
	type Caller,
	type Context,
	type FacetHost,
	type IdOf,
	type Implementation,
	type JsonValue,
	type ListHandle,
	type ListOptions,
	type OrderedMember,
	type OrderedRows,
	type P4Principal,
	type Schema,
	type Self,
	type Static,
	type ThingId,
	type TickName,
	type WholeList,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { DENIED } from "../../../../things/admission.ts";
import { callerOfPrincipal } from "../../../../things/callers.ts";
import type { StandInCalls } from "./calls.ts";
import type { StandInModel } from "./model.ts";
import { ThingGrants } from "./objects.ts";
import { standInsPlugin } from "./plugin.ts";
import { StandInRows, StandInValue } from "./sources.ts";

/** What a page stand-in's server serves for a test: given its host, its model and its calls' log. */
export type StandIn = {
	readonly serve: (host: FacetHost<P4Principal>, model: StandInModel, calls: StandInCalls) => void;
};

/**
 * What a kind's stand-in builds its object from: the thing, where it is held, who holds it and what they are granted,
 * the object's `self`, and `answer`, which records a method's call (`log.calls`) and answers it as the test's `answers`
 * say.
 */
export type StandInThingArgs<K extends AnyKind> = {
	readonly workspace: WorkspaceId;
	readonly thing: IdOf<K>;
	readonly caller: Caller;
	readonly granted: ReadonlySet<TickName<K["contract"]>>;
	readonly self: Self<P4Principal>;
	readonly answer: (method: string, args: unknown, context: Context) => Promise<never>;
};

/**
 * A stand-in of `Kind`'s object for every thing of the kind the model has: `implement` builds its members (`name` is
 * the thing's row's), admitted with the person's ticks on the thing where it is held, denied without any.
 */
export function standIn<K extends AnyKind>(
	Kind: K,
	implement: (args: StandInThingArgs<K>) => Omit<Implementation<K["contract"]>, "name">,
): StandIn {
	return {
		serve: (host, _model, calls) => {
			const factory = (
				{ workspace, thing }: ThingParams,
				_principal: P4Principal,
				{ granted, caller }: ThingAdmitted,
				self: Self<P4Principal>,
			) => {
				const params = { workspace, thing };
				const grant = self.get(ThingGrants, params).grant;
				const members = implement({
					workspace,
					// The model's thing held as this kind's: its stand-in is held only as that kind's.
					thing: thing as IdOf<K>,
					caller,
					granted: granted as ReadonlySet<TickName<K["contract"]>>,
					self,
					answer: (method, args, context) => calls.answer({ contract: Kind.name, params, method, args }, context),
				});
				return { ...members, name: self.derive([grant], ([{ name }]) => name) };
			};
			const admit = ({ workspace, thing }: ThingParams, principal: P4Principal, self: AdmitSelf) =>
				self.derive([self.get(ThingGrants, { workspace, thing }).grant], ([{ ticks, name }]) =>
					ticks.length === 0 ? DENIED : allow({ granted: ticks, caller: callerOfPrincipal(principal), name }),
				);
			// Every kind's contract has the things layer's params and admission (`ThingParams`, `ThingAdmitted`), and the
			// members `implement` builds are its own: a type parameter's contract TypeScript can't resolve to them.
			host.serve(Kind.contract, factory as never, { admit } as never);
		},
	};
}

/** A thing's object's params (`THING_PARAMS`). */
type ThingParams = { readonly workspace: WorkspaceId; readonly thing: ThingId };

/** What a thing's object is admitted with (`ThingAdmission`, and Chord's `granted`). */
type ThingAdmitted = { readonly granted: ReadonlySet<string>; readonly caller: Caller; readonly name: string };

/** A value a stand-in object shows (`watch(self)`), set live by the test (`set`). */
export function standInValue<T extends JsonValue>(initial: T): StandInValue<T> {
	return new StandInValue(initial);
}

/**
 * Rows a stand-in object's list shows (`list(self, …)`), in their member's `order`, set live by the test (`set`):
 * named `name` (kebab case) among the page stand-in's sources, which `serve` serves.
 */
export function standInRows<S extends Schema>(
	name: string,
	order: OrderedMember<S>,
	rows: readonly Static<S>[],
): StandInList<S> {
	return new StandInList(name, order, rows);
}

/** A list's rows a test serves and sets (see `standInRows`). */
export class StandInList<S extends Schema> extends StandInRows<S> implements StandIn {
	readonly #source;

	constructor(name: string, order: OrderedMember<S>, rows: readonly Static<S>[]) {
		super(order, rows);
		// The source's rows are `S`'s; its contract keeps their schema erased, read back as `S`'s below.
		this.#source = standInsPlugin.local(`rows-${name}`, {
			version: 1,
			params: {},
			members: { rows: order as unknown as OrderedMember },
		});
	}

	readonly serve = (host: FacetHost<P4Principal>): void => {
		host.serve(this.#source, (_params, self) => ({ rows: this.ordered(self) as OrderedRows<unknown> }));
	};

	/** The rows as the list `list` of the object `self` builds: whole, or a page at a time (`options.first`). */
	list(self: Self<P4Principal>, list: string): WholeList<Static<S>>;
	list(self: Self<P4Principal>, list: string, options: ListOptions): ListHandle<Static<S>>;
	list(self: Self<P4Principal>, list: string, options?: ListOptions): WholeList<Static<S>> | ListHandle<Static<S>> {
		// The source's rows are `S`'s (see the constructor).
		const rows = self.get(this.#source, {}).rows as OrderedRows<Static<S>>;
		return options === undefined ? self.list(list, rows) : self.list(list, rows, options);
	}
}
