// One model provider's models on the server (`ModelProviderModels { provider }`, target §14): one object per model
// provider thing, shared by every session and page that holds it. Its rows are the thing's `info` read as the server
// through the interface (`thingAs(self, ModelProviderV1)`), so any kind implementing it lists its models the same way;
// `models` is a list read whole over an ordered source (`ProviderModelRows`), each change of the thing's models told as
// the splices that make it, so an unchanged model keeps its row and sends nothing; followed only while watched; a thing
// removed or archived lists no models (no failure) until it is back. Admitted to the server, sessions' workers and any
// signed-in person: its rows carry no secret and name no workspace or thing (`providerName` is the provider's name,
// never the thing's).
// Which model providers a session may use is `SessionModels`'.

import {
	type Admission,
	type AdmitSelf,
	allow,
	BACKGROUND_CONTEXT,
	constant,
	type FacetHost,
	isChordError,
	ordered,
	type P4Principal,
	PI_WORKSPACE,
	sortedSplices,
	str,
	untilAborted,
	type Watchable,
	withCancel,
} from "@earendil-works/p4/v1";
import { ServerRuntime, thingAs } from "@earendil-works/p4/v1/server";
import { ModelInfo, type ModelProviderInfo, ModelProviderV1, ProviderId } from "./contract.ts";
import { ModelProviderModels } from "./own.ts";
import { providersPlugin } from "./plugin.ts";

/** A provider's models by name, then id, as Chord compares them (by UTF-16 code unit), so `sortedModels` agrees. */
const ModelRows = ordered(ModelInfo, { key: ["model"], order: ["name", "model"] });

/**
 * One model provider thing's `info` as the server reads it, for its `ModelProviderModels`: its provider's name, and its
 * models as an ordered member (`rows`) the remote object lists.
 */
const ProviderModelRows = providersPlugin.local("provider-model-rows", {
	version: 1,
	params: { provider: ProviderId },
	members: { providerName: str(), rows: ModelRows },
});

/** Serves `ModelProviderModels` and its source (`ProviderModelRows`) on `host`. */
export function serveModelProviderModels(host: FacetHost<P4Principal>): void {
	host.serve(ProviderModelRows, ({ provider }, self) => {
		const runtime = self.registry(ServerRuntime);
		const asProvider = thingAs(self, ModelProviderV1);
		// The thing held as the server for as long as this object follows it: its `info` live.
		const info = self.follow<ModelProviderInfo>(async (observer, context) => {
			const { context: lifetime, cancel } = withCancel(BACKGROUND_CONTEXT);
			const held = Promise.withResolvers<Watchable<ModelProviderInfo>>();
			// The server sees every thing wherever it is linked: no workspace narrows its hold.
			const root = runtime.value.host.root(async (ctx) => {
				held.resolve((await asProvider({ workspace: PI_WORKSPACE, thing: provider }, ctx)).info);
				await untilAborted(lifetime);
			}, lifetime);
			root.catch((error: unknown) => held.reject(error));
			try {
				const watch = await (await held.promise).watch(lifetime);
				// Detached while it was made: the watch is stopped already.
				if (lifetime.abortSignal?.aborted === true) return { value: watch.value, detach: cancel };
				watch.start(async (call) => observer.advance(call, context));
				void watch.closed.then((end) => (lifetime.abortSignal?.aborted === true ? undefined : observer.end(end)));
				return { value: watch.value, detach: cancel };
			} catch (error) {
				cancel();
				throw error;
			}
		});
		return {
			providerName: self.derive([info], ([now]) => now.providerName),
			// Attached only while a list reads it: the models now, then each change told as the splices that make it. It
			// watches the follow itself, never a derive over it: a live follow always has a value to open at (a paused
			// derive over a failed follow has none, and its watch would throw).
			rows: self.ordered(async (observer, ctx) => {
				const watch = await info.watch(ctx);
				let before = sortedModels(watch.value.models);
				watch.start(async (call, context) => {
					// A thing removed or archived is denied to the server's hold (`forbidden`, the things layer's "nothing
					// given here"): no models are given then, none listed, and they come back with the thing. That is no
					// failure of these rows; passed on, Chord would report it as one (`follow_failed`). Any other failure is.
					if (call.kind === "failed" && !isChordError(call.error, "forbidden"))
						return observer.advance(call, context);
					const after = call.kind === "failed" ? NO_MODELS : sortedModels(call.value.models);
					const ops = sortedSplices(before, after, ModelRows);
					before = after;
					if (ops.length > 0) observer.advance({ kind: "value", value: after, ops, retired: false }, context);
				});
				return { value: before, detach: () => void watch.stop() };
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

/** The rows of a thing not given to the server (removed or archived); never changed. */
const NO_MODELS: ModelInfo[] = [];

/** `models` in `ModelRows`' order: by name, then id, by UTF-16 code unit (as Chord compares them). */
function sortedModels(models: readonly ModelInfo[]): ModelInfo[] {
	return [...models].sort((a, b) =>
		a.name !== b.name ? (a.name < b.name ? -1 : 1) : a.model < b.model ? -1 : a.model > b.model ? 1 : 0,
	);
}

/** Everyone admitted, with no data. */
const ADMITTED: Admission<Record<never, never>> = allow({});

/** Admits the server, sessions' workers and any signed-in person: nothing in the object is secret. */
function admitSignedIn(_params: object, _principal: P4Principal, _self: AdmitSelf): Watchable<Admission<object>> {
	return constant(ADMITTED);
}
