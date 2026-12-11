// One model provider's models on the server (`ModelProviderModels { provider }`, target §14): one object per model
// provider thing, shared by every session and page that holds it. Its rows are the thing's `info` read as the server
// through the interface (`thingAs(self, ModelProviderV1)`), so any kind implementing it lists its models the same way;
// `models` is computed and sent only while watched. Admitted to the server, sessions' workers and any signed-in person:
// its rows carry no secret and name no workspace or thing (`providerName` is the provider's name, never the thing's).
// Which model providers a session may use is `SessionModels`'.

import {
	type Admission,
	type AdmitSelf,
	allow,
	BACKGROUND_CONTEXT,
	constant,
	type FacetHost,
	type P4Principal,
	PI_WORKSPACE,
	untilAborted,
	type Watchable,
	withCancel,
} from "@earendil-works/p4/v1";
import { ServerRuntime, thingAs } from "@earendil-works/p4/v1/server";
import { type ModelProviderInfo, ModelProviderV1 } from "./contract.ts";
import { ModelProviderModels } from "./own.ts";

/** Serves `ModelProviderModels` on `host`. */
export function serveModelProviderModels(host: FacetHost<P4Principal>): void {
	host.serve(
		ModelProviderModels,
		({ provider }, _principal, _admitted, self) => {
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
					void watch.closed.then((end) =>
						lifetime.abortSignal?.aborted === true ? undefined : observer.end(end),
					);
					return { value: watch.value, detach: cancel };
				} catch (error) {
					cancel();
					throw error;
				}
			});
			return {
				providerName: self.derive([info], ([now]) => now.providerName),
				models: self.derive([info], ([now]) => now.models),
			};
		},
		{ admit: admitSignedIn },
	);
}

/** Everyone admitted, with no data. */
const ADMITTED: Admission<Record<never, never>> = allow({});

/** Admits the server, sessions' workers and any signed-in person: nothing in the object is secret. */
function admitSignedIn(_params: object, _principal: P4Principal, _self: AdmitSelf): Watchable<Admission<object>> {
	return constant(ADMITTED);
}
