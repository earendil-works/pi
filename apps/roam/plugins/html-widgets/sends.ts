// A widget's send on the server (`WidgetKind.send`, `pi.send` in a widget): what an open frame sent, delivered to the
// main agent of the session the widget lives in, by the person whose frame sent it. Who sent it is the call's principal
// (the person's signed-in link), never anything the widget says; their Send on the session's agent is held through the
// delivery, so a Send withdrawn meanwhile stops it. The value is JSON of a bounded depth, kept as its compact text (one
// text for the model and the transcript, whatever spacing or duplicate keys the widget sent). It is placed as the
// server through the sessions plugin's `SessionControl` as an input of the widget's own entry kind (`WidgetSend`),
// which the plugin's renderer draws; the model reads the person's sender block, then the send in a `widget-send` block
// naming the widget.

import {
	type Ctx,
	forbidden,
	type Host,
	invalid,
	type KindName,
	type PiRoamPrincipal,
	sessionOf,
	until,
	type Watchable,
	type WorkspaceId,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { callerKey, SessionAccess } from "@earendil-works/pi-roam/v1/server";
import { SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { type WidgetId, WidgetSend, type WidgetSendData } from "./contract.ts";
import { tag } from "./own.ts";

/** Where a send goes and what it reads: the widget as its caller sees it, and the objects the kind's factory got. */
export type SendTarget = {
	/** The server's host: the send is delivered as the server, which alone `SessionControl` admits. */
	readonly host: Pick<Host<PiRoamPrincipal>, "root">;
	readonly workspace: WorkspaceId;
	readonly widget: WidgetId;
	/** What the caller gets where they see the widget (`Gives`' answers): whether it lives there, and its name. */
	readonly given: Watchable<Readonly<Record<string, { readonly depth: number; readonly name: string }>>>;
	/** The workspace kind of where they see it (`WorkspaceKindOf`): whether that is a session. */
	readonly place: Watchable<KindName | null>;
};

/**
 * Delivers what a frame of widget `widget` sent (`pi.send`) to the main agent of the session the widget lives in, by the
 * person who sent it: refused for anyone but a person, for a value that is no JSON, for a widget that lives in no session
 * (or is seen from elsewhere than where it lives), and for a person who may not send to that session's agents.
 */
export async function sent(
	{ host, workspace, widget, given, place }: SendTarget,
	{ version, json, requestId }: { readonly version: number; readonly json: string; readonly requestId: string },
	ctx: Ctx<PiRoamPrincipal>,
): Promise<null> {
	const principal = ctx.principal;
	if (principal?.kind !== "person") throw forbidden("html-widgets: only a person's frame sends");
	const value = compactJson(json);
	// Living in `workspace` itself, not coming down to it from above, and that a session.
	const answers = await until(given, () => true, ctx);
	const answer = Object.hasOwn(answers, widget) ? answers[widget] : undefined;
	if (answer?.depth !== 0 || (await until(place, () => true, ctx)) !== SessionWorkspace.name)
		throw invalid("args", "html-widgets: this widget lives in no session seen here");
	const session = sessionOf(workspace);
	const access = await ctx.get(SessionAccess, { session, callerKey: callerKey(principal) });
	// Held until the input is placed: Send withdrawn meanwhile (`null`: not let in on the agent thing) stops it.
	const lost = new AbortController();
	const watching = new AbortController();
	try {
		const sends = (answer: { readonly ticks: readonly string[] } | null) => answer?.ticks.includes("send") === true;
		// Its first answer once loaded (`undefined` until then), as `terminals/locations.ts` waits for it.
		if (!sends(await until(access.answer, (now) => now !== undefined, ctx)))
			throw forbidden("html-widgets: you may not send to this session's agent");
		void until(access.answer, (now) => !sends(now), withAbortSignal(watching.signal, ctx)).then(
			() => lost.abort(),
			// The watch ended: the session's access is gone; else the delivery is over and stopped watching.
			() => {
				if (!watching.signal.aborted) lost.abort();
			},
		);
		const name = answer.name;
		const data: WidgetSendData = { widget, name, version, json: value };
		await host.root(
			async (root) =>
				(await root.get(SessionControl, { session })).send(
					{
						text: tag("widget-send", { widget, name, version: String(version) }, value),
						author: { kind: "person", person: principal.person, name: principal.name },
						entry: { kind: WidgetSend.kind, data },
						// Per widget: one widget's send never passes for another's with the same id.
						requestId: `${widget}:${requestId}`,
						whenBusy: "followUp",
					},
					root,
				),
			withAbortSignal(lost.signal, ctx),
		);
	} catch (error) {
		if (lost.signal.aborted) throw forbidden("html-widgets: you may not send to this session's agent");
		throw error;
	} finally {
		watching.abort();
		access.release();
	}
	return null;
}

/** The deepest a sent value nests: deeper JSON is refused (laid out, it would outgrow what the transcript draws). */
const SEND_DEPTH_MAX = 32;

/**
 * `json` as compact JSON text: refused when it is no JSON or nests deeper than `SEND_DEPTH_MAX` (a trust boundary: the
 * widget's text).
 */
function compactJson(json: string): string {
	let value: unknown;
	try {
		value = JSON.parse(json);
	} catch {
		throw invalid("args", "html-widgets: a send is JSON");
	}
	if (depthOf(value) > SEND_DEPTH_MAX) {
		throw invalid("args", `html-widgets: a send nests at most ${SEND_DEPTH_MAX} deep`);
	}
	return JSON.stringify(value);
}

/** How deep `value` nests: 0 for a scalar, one more per array or object around the deepest part (no recursion). */
function depthOf(value: unknown): number {
	let deepest = 0;
	const open: [unknown, number][] = [[value, 0]];
	for (let next = open.pop(); next !== undefined; next = open.pop()) {
		const [part, depth] = next;
		if (typeof part !== "object" || part === null) continue;
		deepest = Math.max(deepest, depth + 1);
		if (deepest > SEND_DEPTH_MAX) return deepest;
		for (const child of Array.isArray(part) ? part : Object.values(part)) open.push([child, depth + 1]);
	}
	return deepest;
}
