// The host bridge's page facet: starts the signed-in bridge at once, with the theme this browser saw last, and tells the
// chrome that the host keeps the page's sign-in (every host signs the page in again once it shows signed out: the apps
// with a fresh owner link, the Radius shell through its sign-in provider), so the page offers no Sign out. A browser tab
// has no host. It also serves the device to the plugins (`DeviceHosts`, `contract.web.ts`). The bridge's object reads no
// other plugin's registry, so its handshake never waits on an optional plugin: the mention files a drag offers come from
// a second object, through the bridge's own `DragMentions`.

import { contribute, defineFacet, isChordError, type RegistryValue, type TableItem } from "@earendil-works/pi-roam/v1";
import { MyPreferences, readPreferenceValue } from "@earendil-works/pi-roam/v1/preferences";
import { LinkBase } from "@earendil-works/pi-roam/v1/web";
import {
	HostKeepsSignIn,
	HostNeedsSeparateBar,
	HostPhoneRail,
	rememberedTheme,
	Theme,
} from "@earendil-works/pi-roam/v1/web/chrome";
import { type MentionTypeEntry, MentionTypes } from "@earendil-works/pi-roam/v1/web/mentions";
import { Device } from "./device.ts";
import { DeviceHosts } from "./device-host.ts";
import { dragData, dragFiles } from "./drag-files.ts";
import { DragMentions } from "./own.ts";
import { hostBridgePlugin } from "./plugin.ts";
import { removeSafeAreas } from "./safe-areas.ts";
import { SignedInBridge } from "./signed-in.ts";
import { appChannel, hostTransport } from "./transport.ts";

export default defineFacet((host) => {
	host.serve(DragMentions, { compose: (table) => table[0]?.value });
	host.serve(DeviceHosts, { compose: (table) => table[0]?.value });
	contribute(host, hostBridgePlugin.id("page"), (self) => {
		const linkBase = self.writable<string | null>(null);
		self.contribute(LinkBase, linkBase);
		// Also without a host: the browser has a share sheet.
		const device = new Device();
		self.contribute(DeviceHosts, device);
		self.open(
			async () => device.start(),
			() => device.stop(),
		);
		const transport = hostTransport();
		if (transport === undefined) return;
		self.contribute(HostKeepsSignIn, true);
		// Only the native apps keep a separate title bar. The Radius shell keeps sign-in too, but shares the row.
		const app = appChannel() !== undefined;
		if (app) self.contribute(HostNeedsSeparateBar, true);
		const rail = self.writable<number | null>(null);
		self.contribute(HostPhoneRail, rail);
		// Started at once with the theme this browser saw last, not after the person's preference answers: the host
		// holds its cover until `ready`, and the page draws before its connection is up. The preference follows.
		const opened = self.open(
			async () => {
				// The native apps turn off the trackpad's swipe through the history, so the root's sideways rubber band,
				// which reset.css keeps for a browser's swipe, would only bounce the whole page (WebKit).
				if (app) document.documentElement.style.overscrollBehaviorX = "none";
				return new SignedInBridge(
					transport,
					(base, left) => {
						linkBase.set(base);
						rail.set(left);
					},
					rememberedTheme(),
					// A cross-origin parent can speak the window protocol, but it is never a native device.
					app ? device : undefined,
				);
			},
			(bridge, reason) => {
				bridge.stop();
				// Replaced (reload), the properties stay until the next code's hello, so the layout does not jump.
				if (reason.kind !== "end") return;
				removeSafeAreas();
				document.documentElement.style.removeProperty("overscroll-behavior-x");
			},
		);
		self.onLive(async (ctx) => {
			const bridge = opened.value;
			const mine = await ctx.get(MyPreferences, { key: Theme.name });
			const watch = await mine.current.watch(ctx);
			ctx.abortSignal?.throwIfAborted();
			watch.start(async (call) => {
				if (call.kind === "value") bridge.setAppearance(readPreferenceValue(Theme, call.value));
			});
			bridge.setAppearance(readPreferenceValue(Theme, watch.value));
			const end = await watch.closed;
			if (end.kind === "failed" || end.kind === "listener_error") throw end.error;
		});
		// Served here: this object never parks on it.
		const reader = self.registry(DragMentions);
		self.onLive(async (ctx) => {
			const bridge = opened.value;
			// Each drag's files, while the host takes them: their addresses are made with this live context.
			const dragging = (event: DragEvent) => {
				if (bridge.takesFiles && event.dataTransfer !== null)
					bridge.offerFiles(reader.value?.(event.dataTransfer, ctx) ?? [], dragData(event.dataTransfer));
			};
			addEventListener("dragstart", dragging);
			try {
				await new Promise<void>((ended) =>
					ctx.abortSignal?.addEventListener("abort", () => ended(), { once: true }),
				);
			} finally {
				removeEventListener("dragstart", dragging);
			}
		});
	});
	contribute(host, hostBridgePlugin.id("drag-mentions"), (self) => {
		// Parks only this object while Mentions is absent; the reader is declared in the factory, as Chord requires.
		const types = self.registry(MentionTypes);
		self.contribute(DragMentions, (transfer, ctx) => {
			const known = mentionTypesNow(types);
			return known === undefined ? [] : dragFiles(transfer, known, ctx);
		});
	});
});

/**
 * Mentions' types now, or `undefined` while no plugin serves them: Mentions may go after the drag object went live, and
 * its registry's read then fails `unavailable/undeclared`. Any other failure is thrown.
 */
function mentionTypesNow(
	types: RegistryValue<ReadonlyMap<string, TableItem<MentionTypeEntry>>>,
): ReadonlyMap<string, TableItem<MentionTypeEntry>> | undefined {
	try {
		return types.value;
	} catch (error) {
		if (isChordError(error, "unavailable") && error.reason === "undeclared") return undefined;
		throw error;
	}
}
