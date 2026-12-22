// One model provider's models on the server (`ModelProviderModels`, target §14), shared by every session and page.
// Its rows are the thing's own `models` list read as the server through the interface, at the version a session's
// worker holds (`ModelProvider`), so any kind implementing it lists its models the same way, and a kind too old for
// the worker to run is refused here (`interface_version`, reported once) and lists none. Rows without thinking
// levels get them here (`withLevels`). The list is followed only while read, each change told as splices, so an
// unchanged model sends nothing. While the thing is removed or its place archived it lists no models (and keeps the
// provider's last name and refresh), no failure.
//
// For this plugin's own kinds it also follows the thing's account's `defined` (which composition its definitions are,
// held as the server, its kind read once: a thing's kind never changes), so a worker fetches the models in use again
// when a configuration changed a definition no row shows.
//
// It holds the thing three times, on purpose: for its `info` and for its `modelsRefreshedAt` (each for the object's
// life, a hold per followed member), and for the rows (only while read), so the list's demand stays apart from the
// object's; each only while the thing is given here. Whether it is, the thing's place (`ThingPlace`, held for the
// object's life) tells: the server's holds of the thing are denied (`forbidden`) while it is removed or its place
// archived, and the place says when it is restored or remade.
//
// Admitted to the server, sessions' workers and any signed-in person: its rows carry no secret and name no workspace or
// thing (`providerName` is the provider's name, never the thing's).

import {
	type Admission,
	type AdmitSelf,
	allow,
	awaitWithContext,
	type Context,
	constant,
	type FacetHost,
	type InterfaceRef,
	isChordError,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	type RefState,
	sortedSplices,
	str,
	ThingPlace,
	untilAborted,
	type Watchable,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import { THINKING_LEVELS } from "@earendil-works/pi-roam/v1/harness";
import { ServerRuntime, Things, thingAs } from "@earendil-works/pi-roam/v1/server";
import { type ModelInfo, ModelProvider, type ModelProviderInfo, ModelsRefreshedAt, ProviderId } from "./contract.ts";
import { ModelRows } from "./model-rows.ts";
import { ModelProviderAccount } from "./own.server.ts";
import { accountTypeOf, ModelProviderModels } from "./own.ts";
import { providersPlugin } from "./plugin.ts";

/**
 * One model provider thing as the server reads it, for its `ModelProviderModels`: its provider's name (from its
 * `info`), when its models were last refreshed (`refreshedAt`, its `modelsRefreshedAt`: a refresh may change their
 * definitions alone), which composition its account's definitions are (`defined`: of this plugin's kinds, whose
 * configuration may change a definition no row shows; `""` for another plugin's kind), and its models as an ordered
 * member (`rows`) the remote object lists.
 */
export const ProviderModelRows = providersPlugin.local("provider-model-rows", {
	version: 2,
	params: { provider: ProviderId },
	members: { providerName: str(), refreshedAt: ModelsRefreshedAt, defined: str(), rows: ModelRows },
});

/** Serves `ModelProviderModels` and its source (`ProviderModelRows`) on `host`. */
export function serveModelProviderModels(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(ProviderModelRows, ({ provider }, self) => {
		const runtime = self.registry(ServerRuntime);
		const asProvider = thingAs(self, ModelProvider);
		/** `read` of the thing, held as the server for as long as `lifetime` lasts. */
		const heldThing = async <T>(
			read: (ref: InterfaceRef<typeof ModelProvider>) => Watchable<T>,
			lifetime: Context,
		): Promise<Watchable<T>> => {
			const held = Promise.withResolvers<Watchable<T>>();
			// The server sees every thing wherever it is linked: no workspace narrows its hold.
			const root = runtime.value.host.root(async (ctx) => {
				held.resolve(read(await asProvider({ workspace: PI_WORKSPACE, thing: provider }, ctx)));
				await untilAborted(lifetime);
			}, lifetime);
			root.catch((error: unknown) => held.reject(error));
			return held.promise;
		};
		/**
		 * Which composition the thing's account's definitions are, held as the server for as long as `lifetime` lasts:
		 * its account's `defined` for this plugin's kinds (a thing's kind never changes), else none.
		 */
		const heldDefined = async (lifetime: Context): Promise<Watchable<string>> => {
			const held = Promise.withResolvers<Watchable<string>>();
			const root = runtime.value.host.root(async (ctx) => {
				const kind = await (await ctx.get(Things, {})).kindOf({ thing: provider }, ctx);
				const providerType = kind === null ? undefined : accountTypeOf(kind);
				held.resolve(
					providerType === undefined
						? NOT_DEFINED
						: (await ctx.get(ModelProviderAccount, { provider, providerType })).defined,
				);
				await untilAborted(lifetime);
			}, lifetime);
			root.catch((error: unknown) => held.reject(error));
			return held.promise;
		};
		/** The watchable `source` holds for as long as its lifetime lasts, live for as long as this object lives. */
		const followedFrom = <T>(source: (lifetime: Context) => Promise<Watchable<T>>) =>
			self.follow<T>(async (observer, context) => {
				const { context: lifetime, cancel } = withCancel(context);
				try {
					const watch = await (await source(lifetime)).watch(lifetime);
					watch.start(async (call) => observer.advance(call, context));
					void watch.closed.then((end) =>
						lifetime.abortSignal?.aborted === true ? undefined : observer.end(end),
					);
					return { value: watch.value, detach: cancel };
				} catch (error) {
					cancel();
					throw error;
				}
			});
		// The attach waiting for the thing's first models (a list that fails before its first value is waited for
		// through failures; after `info.catalog`, only a broken kind's does). At most one waits per object: it is let go
		// at the next attach (Chord attaches a source again only after letting go of the one before), at the first value
		// or at the object's end (its context is the attempt's). Not sooner: Chord tells a runtime nothing when it lets
		// go of an attachment still pending, so a wait outlives its last window until one of those.
		let waiting: (() => void) | undefined;
		// Whether the thing is given here: its place (`ThingPlace`, held as the server for the object's life) answers
		// while the thing lives in a live workspace, is denied while the thing is removed or its place archived, and
		// answers again once it is restored or remade under its id. Its first answer is known before the object goes
		// live; the rows list none while it is denied, `info` and `modelsRefreshedAt` keep their last values.
		const given = self.writable(false);
		self.open(
			async (context) => {
				const place = runtime.value.host.hold(ThingPlace, { thing: provider }, context);
				try {
					const answered = Promise.withResolvers<void>();
					const seen = (state: RefState) => {
						if (state.kind === "live") given.set(true);
						else if (state.kind === "failed" && state.cause.kind === "denied") {
							given.set(false);
							// No longer given: an attach waiting for the thing's first models is let go now.
							waiting?.();
						} else return;
						answered.resolve();
					};
					const watch = await place.state.watch(context);
					seen(watch.value);
					watch.start(async (call) => {
						if (call.kind === "value") seen(call.value);
					});
					await awaitWithContext(answered.promise, context);
					return place;
				} catch (error) {
					// The open given up before its first answer (its last reader gone): the close below never gets the hold,
					// and ending its context ends the watch, not the hold.
					place.release();
					throw error;
				}
			},
			(place) => place.release(),
		);
		/**
		 * Member `read` of the thing, live while this object lives and the thing is given here (as the rows, it is gone to
		 * the server's hold while removed or its place archived, `forbidden`: no failure); while not given, its last
		 * value, `none` before it had one, and attached anew once it is given again.
		 */
		const followed = <T>(read: (ref: InterfaceRef<typeof ModelProvider>) => Watchable<T>, none: T) => {
			let last = none;
			return self.follow<boolean, T>(given, async (isGiven, observer, context) => {
				if (!isGiven) return { value: last, detach: () => {} };
				const { context: lifetime, cancel } = withCancel(context);
				try {
					const watch = await (await heldThing(read, lifetime)).watch(lifetime);
					last = watch.value;
					watch.start(async (call) => {
						if (call.kind === "failed" && isChordError(call.error, "forbidden")) return;
						if (call.kind === "value") last = call.value;
						observer.advance(call, context);
					});
					void watch.closed.then((end) =>
						lifetime.abortSignal?.aborted === true ? undefined : observer.end(end),
					);
					return { value: watch.value, detach: cancel };
				} catch (error) {
					cancel();
					// Gone before this attach (and before its place's denial arrived): `given` attaches again once it is back.
					if (isChordError(error, "forbidden")) return { value: last, detach: () => {} };
					throw error;
				}
			});
		};
		const info = followed<ModelProviderInfo | null>((ref) => ref.info, null);
		return {
			providerName: self.derive([info], ([now]) => now?.providerName ?? ""),
			refreshedAt: followed<ModelsRefreshedAt>((ref) => ref.modelsRefreshedAt, NOTHING_TO_REFRESH),
			defined: followedFrom(heldDefined),
			// Attached only while a list reads it and the thing is given: the thing's models now (held as the server for
			// as long), in its list's order (the interface's), then each change told as the splices that make it; while
			// not given, none, and attached anew once it is.
			rows: self.ordered(given, async (isGiven, observer, ctx) => {
				if (!isGiven) return { value: NO_MODELS, detach: () => {} };
				waiting?.();
				const { context: lifetime, cancel } = withCancel(ctx);
				waiting = cancel;
				try {
					const watch = await (await heldThing((ref) => ref.models, lifetime)).watch(lifetime);
					if (waiting === cancel) waiting = undefined;
					void watch.closed.then((end) =>
						lifetime.abortSignal?.aborted === true ? undefined : observer.end(end),
					);
					let before = watch.value.rows.map(withLevels);
					let failed = false;
					watch.start(async (call, context) => {
						// A thing removed or archived is denied to the server's hold (`forbidden`): no models are given then,
						// none listed, and they come back with the thing restored or remade under its id. That is no failure of these rows; passed on,
						// Chord would report it as one (`follow_failed`). Any other failure is.
						if (call.kind === "failed" && !isChordError(call.error, "forbidden")) {
							failed = true;
							return observer.advance(call, context);
						}
						// A fresh array: `sortedSplices` puts the unchanged rows' objects back into it.
						const after = call.kind === "failed" ? NO_MODELS : call.value.rows.map(withLevels);
						// After a failure the next value is told whole, also when it is the same: a failed member waits for a
						// value.
						const ops = failed ? [["r", after] as const] : sortedSplices(before, after, ModelRows);
						failed = false;
						before = after;
						if (ops.length > 0) observer.advance({ kind: "value", value: after, ops, retired: false }, context);
					});
					return { value: before, detach: cancel };
				} catch (error) {
					if (waiting === cancel) waiting = undefined;
					cancel();
					// Removed before this attach (and before its place's denial arrived): no models, no failure; `given`
					// attaches again once it is back.
					if (isChordError(error, "forbidden")) return { value: NO_MODELS, detach: () => {} };
					throw error;
				}
			}),
		};
	});
	host.serve(
		ModelProviderModels,
		({ provider }, _principal, _admitted, self) => {
			const source = self.get(ProviderModelRows, { provider });
			// Read whole: a model list shows every model of its provider.
			return {
				providerName: source.providerName,
				refreshedAt: source.refreshedAt,
				defined: source.defined,
				models: self.list("models", source.rows).value,
			};
		},
		{ admit: admitSignedIn },
	);
}

/** The definitions of another plugin's kind: none of this plugin's compositions. Never changed. */
const NOT_DEFINED: Watchable<string> = constant("");

/** The refresh of a thing not given here when first read: nothing to refresh. */
const NOTHING_TO_REFRESH: ModelsRefreshedAt = { kind: "none" };

/** The rows of a thing not given here (removed, or its place archived); never changed. */
const NO_MODELS: ModelInfo[] = [];

/** Everyone admitted, with no data. */
const ADMITTED: Admission<Record<never, never>> = allow({});

/** Admits the server, sessions' workers and any signed-in person: nothing in the object is secret. */
export function admitSignedIn(
	_params: object,
	_principal: PiRoamPrincipal,
	_self: AdmitSelf,
): Watchable<Admission<object>> {
	return constant(ADMITTED);
}

/** A model's row as listed, perhaps without its thinking levels. */
type ListedRow = Omit<ModelInfo, "thinkingLevels"> & Partial<Pick<ModelInfo, "thinkingLevels">>;

/**
 * `row` with its thinking levels: a provider plugin written before `ModelInfo` had them runs on this Pi all the same
 * (built against its contracts, no type check), its rows without. Then every level while the model reasons (nothing says
 * which it lacks; a request is clamped as it is sent), `off` alone when it doesn't.
 */
function withLevels(row: ListedRow): ModelInfo {
	// The row itself, an unchanged model's object kept; TypeScript doesn't narrow a row by its field.
	if (row.thinkingLevels !== undefined) return row as ModelInfo;
	return { ...row, thinkingLevels: row.reasoning ? [...THINKING_LEVELS] : ["off"] };
}
