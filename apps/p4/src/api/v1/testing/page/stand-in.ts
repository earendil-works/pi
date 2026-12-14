// What a test serves on a page stand-in's server beside the things layer's objects (`pageStandIns`' `serve`): a kind's
// object for each of its things (`standIn`), admitted by the ticks the model gives the person on the thing where it is
// held, of that kind (live: a ticks change grants or denies it as the things layer would) and named by its row, each
// of its methods recorded as it is called; the rows of a list such an object shows (`standInRows`: a source the test
// sets live, read by the object as a Chord list, so its rows keep their identity and page as the real list's do); a
// value it shows (`standInValue`); and any other contract, served by the test itself (a `StandIn` of its own: `serve`
// gets the server's host and the calls' log, or with `session` that session's stand-in worker host).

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
	memberNames,
	type OrderedMember,
	type OrderedRows,
	type P4Principal,
	type Schema,
	type Self,
	type SessionId,
	type Static,
	type ThingId,
	type TickName,
	type WholeList,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { DENIED } from "../../../../things/admission.ts";
import { callerOfPrincipal } from "../../../../things/callers.ts";
import type { StandInCall } from "./calls.ts";
import { ThingGrants } from "./objects.ts";
import { standInsPlugin } from "./plugin.ts";
import { StandInRows, StandInValue } from "./sources.ts";

/**
 * What a page stand-in's server serves for a test: given its host (`host.serve(Contract, factory, { admit })`) and the
 * calls' log, where a method records its call as it is made (`record`) or records it and answers it as the test's
 * `answers` say (`answer`). With `session`, it is served by that session's stand-in worker host instead (a contract a
 * session's worker serves, `hostAddress: Session({ session })`): a host at that address linked to the stand-in server as
 * a worker is, one per session named, closed with the page.
 */
export type StandIn = {
	readonly session?: SessionId;
	readonly serve: (
		host: FacetHost<P4Principal>,
		calls: {
			record(call: StandInCall): void;
			answer(call: StandInCall, context: Context): Promise<never>;
			respond(call: StandInCall, context: Context): Promise<never>;
		},
	) => void;
};

/**
 * What a kind's stand-in builds its object from: the thing, where it is held, who holds it and what they are granted,
 * the object's `self`, and `answer`, which answers a method's call (recorded already, as every method's is) as the
 * test's `answers` say.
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
 * the thing's row's), each method recorded as it is called (`log.calls`); admitted with the person's ticks on the thing
 * where it is held, denied without any and for a thing of another kind.
 */
export function standIn<K extends AnyKind>(
	Kind: K,
	implement: (args: StandInThingArgs<K>) => Omit<Implementation<K["contract"]>, "name">,
): StandIn {
	return {
		serve: (host, calls) => {
			const methods = new Set(memberNames(Kind.contract).methods);
			const factory = (
				{ workspace, thing }: ThingParams,
				_principal: P4Principal,
				{ granted, caller }: ThingAdmitted,
				self: Self<P4Principal>,
			) => {
				const params = { workspace, thing };
				const grant = self.get(ThingGrants, params).grant;
				const members: Record<string, unknown> = implement({
					workspace,
					// The model's thing held as this kind's: its admission denies a thing of another kind.
					thing: thing as IdOf<K>,
					caller,
					granted: granted as ReadonlySet<TickName<K["contract"]>>,
					self,
					answer: (method, args, context) => calls.respond({ contract: Kind.name, params, method, args }, context),
				});
				const recorded = Object.fromEntries(
					Object.entries(members).map(([name, member]) =>
						methods.has(name)
							? [name, recording(member as Method, Kind.name, params, name, calls)]
							: [name, member],
					),
				);
				return { ...recorded, name: self.derive([grant], ([{ name }]) => name) };
			};
			const admit = ({ workspace, thing }: ThingParams, principal: P4Principal, self: AdmitSelf) =>
				self.derive([self.get(ThingGrants, { workspace, thing }).grant], ([{ ticks, kind }]) =>
					ticks.length === 0 || kind !== Kind.name
						? DENIED
						: allow({ granted: ticks, caller: callerOfPrincipal(principal) }),
				);
			// Every kind's contract has the things layer's params and admission (`ThingParams`, `ThingAdmitted`), and the
			// members `implement` builds are its own: a type parameter's contract TypeScript can't resolve to them.
			host.serve(Kind.contract, factory as never, { admit } as never);
		},
	};
}

/** A method as Chord calls it: with its arguments and the call's context, or with the context alone (no arguments). */
type Method = (...args: unknown[]) => unknown;

/** `method` recording each call in `calls` as it is made (its arguments: none for a method taking only its context). */
function recording(
	method: Method,
	contract: string,
	params: StandInCall["params"],
	name: string,
	calls: { record(call: StandInCall): void },
): Method {
	return (...args) => {
		calls.record({ contract, params, method: name, args: args.length > 1 ? args[0] : undefined });
		return method(...args);
	};
}

/** A thing's object's params (`THING_PARAMS`). */
type ThingParams = { readonly workspace: WorkspaceId; readonly thing: ThingId };

/** What a thing's object is admitted with (`ThingAdmission`, and Chord's `granted`). */
type ThingAdmitted = { readonly granted: ReadonlySet<string>; readonly caller: Caller };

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
