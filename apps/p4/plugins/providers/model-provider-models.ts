// One model provider's models on the server (`ModelProviderModels { provider }`, target §14): one object per model
// provider thing, shared by every session and page that holds it. Its rows are the thing's own `models` list read as
// the server through the interface (`thingAs(self, ModelProviderV2)`), so any kind implementing it lists its models the
// same way; `models` is a list read whole over an ordered source (`ProviderModelRows`) that follows that list only
// while it is read, each change told as the splices that make it, so an unchanged model keeps its row and sends
// nothing; while the thing is removed or its place archived (its place, `ThingPlace`, denied to the server) it lists no
// models, no failure, and lists them again once the thing is restored or remade under its id. It holds the thing twice,
// on purpose: once for its `info` (the provider's name, for the object's life) and once for the rows (only while read),
// so the list's demand stays apart from the object's; and the thing's place (`ThingPlace`) for the object's life,
// because the server's hold of the thing itself isn't denied while its place is archived. Admitted to the server,
// sessions' workers and any signed-in person: its rows carry no secret and name no workspace or thing (`providerName`
// is the provider's name, never the thing's). Which model providers a session may use is `SessionModels`'.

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
	type P4Principal,
	PI_WORKSPACE,
	type RefState,
	sortedSplices,
	str,
	ThingPlace,
	untilAborted,
	type Watchable,
	withCancel,
} from "@earendil-works/p4/v1";
import { ServerRuntime, thingAs } from "@earendil-works/p4/v1/server";
import { type ModelInfo, type ModelProviderInfo, ModelProviderV2, ProviderId } from "./contract.ts";
import { ModelRows } from "./model-rows.ts";
import { ModelProviderModels } from "./own.ts";
import { providersPlugin } from "./plugin.ts";

/**
 * One model provider thing as the server reads it, for its `ModelProviderModels`: its provider's name (from its
 * `info`), and its models as an ordered member (`rows`) the remote object lists.
 */
const ProviderModelRows = providersPlugin.local("provider-model-rows", {
	// 2: the rows follow the thing's own `models` list (they were its `info`'s models).
	version: 2,
	params: { provider: ProviderId },
	members: { providerName: str(), rows: ModelRows },
});

/** Serves `ModelProviderModels` and its source (`ProviderModelRows`) on `host`. */
export function serveModelProviderModels(host: FacetHost<P4Principal>): void {
	host.serve(ProviderModelRows, ({ provider }, self) => {
		const runtime = self.registry(ServerRuntime);
		const asProvider = thingAs(self, ModelProviderV2);
		/** `read` of the thing, held as the server for as long as `lifetime` lasts. */
		const heldThing = async <T>(
			read: (ref: InterfaceRef<typeof ModelProviderV2>) => Watchable<T>,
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
		// The thing's `info` live for as long as this object lives.
		const info = self.follow<ModelProviderInfo>(async (observer, context) => {
			const { context: lifetime, cancel } = withCancel(context);
			try {
				const watch = await (await heldThing((ref) => ref.info, lifetime)).watch(lifetime);
				watch.start(async (call) => observer.advance(call, context));
				void watch.closed.then((end) => (lifetime.abortSignal?.aborted === true ? undefined : observer.end(end)));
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
		// while the thing lives in a live workspace, is denied while the thing is removed or its place archived (the
		// server's hold of the thing itself is not), and answers again once it is restored or remade under its id. Its
		// first answer is known before the object goes live; the rows list none while it is denied.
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
		return {
			providerName: self.derive([info], ([now]) => now.providerName),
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
					let before = watch.value.rows;
					let failed = false;
					watch.start(async (call, context) => {
						// A thing removed is denied to the server's hold (`forbidden`): no models are given then, none listed,
						// and they come back with the thing remade under its id. That is no failure of these rows; passed on,
						// Chord would report it as one (`follow_failed`). Any other failure is.
						if (call.kind === "failed" && !isChordError(call.error, "forbidden")) {
							failed = true;
							return observer.advance(call, context);
						}
						// A fresh array: `sortedSplices` puts the unchanged rows' objects back into it.
						const after = call.kind === "failed" ? NO_MODELS : call.value.rows.slice();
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
			return { providerName: source.providerName, models: self.list("models", source.rows).value };
		},
		{ admit: admitSignedIn },
	);
}

/** The rows of a thing not given here (removed, or its place archived); never changed. */
const NO_MODELS: ModelInfo[] = [];

/** Everyone admitted, with no data. */
const ADMITTED: Admission<Record<never, never>> = allow({});

/** Admits the server, sessions' workers and any signed-in person: nothing in the object is secret. */
function admitSignedIn(_params: object, _principal: P4Principal, _self: AdmitSelf): Watchable<Admission<object>> {
	return constant(ADMITTED);
}
