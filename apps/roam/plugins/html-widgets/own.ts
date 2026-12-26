// The HTML widgets plugin's own names, which its facets share: not its public API, so no other plugin imports them.

import type { JsonValue, WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ErrorReport, FrameAnswer, FrameSeen, WidgetId, WidgetState } from "./contract.ts";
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

/**
 * The global `pi.state`'s module (`state-bridge.ts`, its code posted by the view) leaves its factory under, for the
 * inline bridge (`frame.ts`) to take and remove.
 */
export const STATE_GLOBAL = "__piWidgetState";

/** The `channel` field of every message a framed widget posts to the view showing it. */
export const BRIDGE_CHANNEL = "pi.html-widgets";

/**
 * What a framed widget posts (`frame.ts`'s script): an error it hit (`source`: its console's errors, an uncaught error
 * or rejection, a CSP violation), that it listens (`ready`), its answer to code it ran (what it returned as JSON text,
 * or what it threw), a value it sends to the agent, or a change of its state (Chord Delta's ops, checked by the
 * store), its live value for the others (`pi.presence.set`, JSON text), or a file it asks to save (`pi.download`, its
 * name already a plain file name). Untrusted: the view checks each field.
 */
export type BridgeMessage =
	| { readonly kind: "error"; readonly report: ErrorReport }
	| { readonly kind: "ready" }
	| { readonly kind: "answer"; readonly answer: FrameAnswer }
	| { readonly kind: "send"; readonly id: string; readonly json: string }
	| { readonly kind: "change"; readonly id: string; readonly ops: unknown[] }
	| { readonly kind: "presence-set"; readonly json: string }
	| { readonly kind: "download"; readonly id: string; readonly file: Blob; readonly name: string };

/** What became of a file a frame asked to save: whether the person saved it, or why they weren't asked. */
export type DownloadAnswer =
	| { readonly ok: true; readonly saved: boolean }
	| { readonly ok: false; readonly error: string };

/**
 * One open frame as a framed widget sees it (`pi.presence`): who, whether it is this frame, whether it is in front, its
 * live value.
 */
export type PresentPerson = {
	readonly frame: string;
	readonly name: string;
	readonly person: string | undefined;
	readonly me: boolean;
	readonly since: number;
	readonly visible: boolean;
	readonly value: JsonValue;
};

/**
 * What the view posts to its framed widget: code to run, whether one of its sends was delivered, `pi.state`'s module
 * (once the bridge listens, before the state), the widget's state (each time it changes, and once the bridge listens),
 * who has it open with their live values (likewise), whether one of its changes was applied (the revision that
 * holds it) or refused, and what became of a file it asked to save.
 */
export type ViewMessage =
	| { readonly channel: typeof BRIDGE_CHANNEL; readonly kind: "run"; readonly id: string; readonly code: string }
	| { readonly channel: typeof BRIDGE_CHANNEL; readonly kind: "state-module"; readonly code: string }
	| { readonly channel: typeof BRIDGE_CHANNEL; readonly kind: "presence"; readonly people: readonly PresentPerson[] }
	| ({ readonly channel: typeof BRIDGE_CHANNEL; readonly kind: "state" } & WidgetState)
	| {
			readonly channel: typeof BRIDGE_CHANNEL;
			readonly kind: "changed";
			readonly id: string;
			readonly ok: true;
			readonly revision: number;
	  }
	| {
			readonly channel: typeof BRIDGE_CHANNEL;
			readonly kind: "changed";
			readonly id: string;
			readonly ok: false;
			readonly error: string;
	  }
	| ({ readonly channel: typeof BRIDGE_CHANNEL; readonly kind: "downloaded"; readonly id: string } & DownloadAnswer)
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
