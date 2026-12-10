// The host bridge's page facet: starts the signed-in bridge with the person's theme, follows changes, stops it at a
// reload or removal, and contributes the host's link base to the base's LinkBase. A browser tab has no host.

import { contribute, defineFacet } from "@earendil-works/p4/v1";
import { MyPreferences, readPreferenceValue } from "@earendil-works/p4/v1/preferences";
import { LinkBase } from "@earendil-works/p4/v1/web";
import { Theme } from "@earendil-works/p4/v1/web/chrome";
import { hostBridgePlugin } from "./plugin.ts";
import { removeSafeAreas } from "./safe-areas.ts";
import { SignedInBridge } from "./signed-in.ts";
import type { Appearance } from "./spec/schemas.ts";
import { hostTransport } from "./transport.ts";

// A host holds its cover until the handshake finishes. A slow or unavailable preference must not keep it covered.
const APPEARANCE_WAIT_MS = 1_000;

export default defineFacet((host) => {
	contribute(host, hostBridgePlugin.id("page"), (self) => {
		const linkBase = self.writable<string | null>(null);
		self.contribute(LinkBase, linkBase);
		const transport = hostTransport();
		if (transport === undefined) return;
		const opened = self.open(
			async () => {
				let bridge: SignedInBridge | undefined;
				const apply = (appearance: Appearance) => {
					clearTimeout(fallback);
					if (bridge === undefined)
						bridge = new SignedInBridge(transport, (base) => linkBase.set(base), appearance);
					else bridge.setAppearance(appearance);
				};
				const fallback = setTimeout(() => apply(Theme.default), APPEARANCE_WAIT_MS);
				return {
					apply,
					stop: () => {
						clearTimeout(fallback);
						bridge?.stop();
					},
				};
			},
			(bridge, reason) => {
				bridge.stop();
				// Replaced (reload), the properties stay until the next code's hello, so the layout does not jump.
				if (reason.kind === "end") removeSafeAreas();
			},
		);
		self.onLive(async (ctx) => {
			const { apply } = opened.value;
			const mine = await ctx.get(MyPreferences, { key: Theme.name });
			const watch = await mine.current.watch(ctx);
			ctx.abortSignal?.throwIfAborted();
			watch.start(async (call) => {
				if (call.kind === "value") apply(readPreferenceValue(Theme, call.value));
			});
			apply(readPreferenceValue(Theme, watch.value));
			const end = await watch.closed;
			if (end.kind === "failed" || end.kind === "listener_error") throw end.error;
		});
	});
});
