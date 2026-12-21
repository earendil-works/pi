// The host bridge's own names, which its page facet's objects share: not its public API (it has no contract), so no
// other plugin contributes to them.

import type { Ctx, PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import type { OfferedFile } from "./file-drag.ts";
import { hostBridgePlugin } from "./plugin.ts";

/** The mention files of a drag, read with the drag listener's live context; none while Mentions isn't there. */
export type DragReader = (transfer: DataTransfer, ctx: Ctx<PiRoamPrincipal>) => readonly OfferedFile[];

/**
 * The drag reader: served by the host bridge itself, one value or none. The object that opens the bridge reads it
 * (never parking on it, since the bridge serves it); the object that reads Mentions' types contributes it, so only that
 * object waits while Mentions is absent, and the bridge's handshake never does.
 */
export const DragMentions = hostBridgePlugin.registry<DragReader, DragReader | undefined>("drag-mentions", {
	version: 1,
});
