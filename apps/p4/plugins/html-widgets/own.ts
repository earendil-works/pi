// The HTML widgets plugin's own names, which its facets share: not its public API, so no other plugin imports them.

import type { WorkspaceId } from "@earendil-works/p4/v1";
import type { ErrorReport, FrameAnswer, FrameSeen, WidgetId } from "./contract.ts";
import { htmlWidgetsPlugin } from "./plugin.ts";

/** The widget route's path: below it, the widget's workspace, its id and the version's number. */
export const FRAME_PATH = htmlWidgetsPlugin.route("frame");

/**
 * The widget route's address of version `version` of `widget` from `workspace`: the target is in the path, so a sign-in
 * for the address (`WidgetKind.frame`'s URL) is one for that version only.
 */
export function framePath(workspace: WorkspaceId, widget: WidgetId, version: number): string {
	return `${FRAME_PATH}/${encodeURIComponent(workspace)}/${encodeURIComponent(widget)}/${version}`;
}

/** The `channel` field of every message a framed widget posts to the view showing it. */
export const BRIDGE_CHANNEL = "pi.html-widgets";

/**
 * What a framed widget posts (`frame.ts`'s script): an error it hit (`source`: its console's errors, an uncaught error
 * or rejection, a CSP violation), that it listens (`ready`), its answer to code it ran (what it returned as JSON text,
 * or what it threw), or a value it sends to the agent. Untrusted: the view checks each field.
 */
export type BridgeMessage =
	| { readonly kind: "error"; readonly report: ErrorReport }
	| { readonly kind: "ready" }
	| { readonly kind: "answer"; readonly answer: FrameAnswer }
	| { readonly kind: "send"; readonly id: string; readonly json: string };

/** What the view posts to its framed widget: code to run, and whether one of its sends was delivered. */
export type ViewMessage =
	| { readonly channel: typeof BRIDGE_CHANNEL; readonly kind: "run"; readonly id: string; readonly code: string }
	| { readonly channel: typeof BRIDGE_CHANNEL; readonly kind: "sent"; readonly id: string; readonly ok: true }
	| {
			readonly channel: typeof BRIDGE_CHANNEL;
			readonly kind: "sent";
			readonly id: string;
			readonly ok: false;
			readonly error: string;
	  };

/** `text` safe inside a double-quoted attribute or an element of text the model reads: markup and quotes escaped. */
export function escaped(text: string): string {
	return text.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

/**
 * An element `name` the model reads, with `attributes` (each value escaped: names are chosen by people) and `body` (its
 * markup escaped, its quotes kept: a JSON value stays readable).
 */
export function tag(name: string, attributes: Readonly<Record<string, string>>, body: string): string {
	const said = Object.entries(attributes)
		.map(([key, value]) => `${key}="${escaped(value)}"`)
		.join(" ");
	const inside = body.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
	return `<${name} ${said}>${inside}</${name}>`;
}

/** Whether two reports of a frame say the same: its size and whether it is in front. */
export function sameSeen(a: FrameSeen, b: FrameSeen): boolean {
	return a.width === b.width && a.height === b.height && a.visible === b.visible;
}
