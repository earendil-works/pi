// A widget's send on the server (`WidgetKind.send`, `pi.send` in a widget): what an open frame sent, delivered to the
// main agent of the session the widget lives in, by the person whose frame sent it. Who sent it is the call's principal
// (the person's signed-in link), never anything the widget says. The harness places it (`SessionInputs`, as the server)
// as an input of the widget's own entry kind (`WidgetSend`), which the plugin's renderer draws; the model reads the
// person's sender block, then the send in a `widget-send` block naming the widget.

import {
	type Ctx,
	forbidden,
	type Host,
	invalid,
	type KindName,
	type P4Principal,
	sessionOf,
	until,
	type Watchable,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { SessionInputs } from "@earendil-works/p4/v1/harness";
import { callerKey, SessionAccess } from "@earendil-works/p4/v1/server";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { type WidgetId, WidgetSend, type WidgetSendData } from "./contract.ts";
import { tag } from "./own.ts";

/** Where a send goes and what it reads: the widget as its caller sees it, and the objects the kind's factory got. */
export type SendTarget = {
	/** The server's host: the send is delivered as the server, which alone `SessionInputs` admits. */
	readonly host: Pick<Host<P4Principal>, "root">;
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
	ctx: Ctx<P4Principal>,
): Promise<null> {
	const principal = ctx.principal;
	if (principal?.kind !== "person") throw forbidden("html-widgets: only a person's frame sends");
	try {
		JSON.parse(json);
	} catch {
		throw invalid("args", "html-widgets: a send is JSON");
	}
	// Living in `workspace` itself, not coming down to it from above, and that a session.
	const answers = await until(given, () => true, ctx);
	const answer = Object.hasOwn(answers, widget) ? answers[widget] : undefined;
	if (answer?.depth !== 0 || (await until(place, () => true, ctx)) !== SessionWorkspace.name)
		throw invalid("args", "html-widgets: this widget lives in no session seen here");
	const session = sessionOf(workspace);
	const access = await ctx.get(SessionAccess, { session, callerKey: callerKey(principal) });
	let may: boolean;
	try {
		// `null`: not let in on the session's agent thing.
		may = access.answer.value?.ticks.includes("send") === true;
	} finally {
		access.release();
	}
	if (!may) throw forbidden("html-widgets: you may not send to this session's agent");
	const name = answer.name;
	const data: WidgetSendData = { widget, name, version, json };
	await host.root(
		async (root) =>
			(await root.get(SessionInputs, { session })).submit(
				{
					text: tag("widget-send", { widget, name, version: String(version) }, json),
					author: { kind: "person", person: principal.person, name: principal.name },
					entry: { kind: WidgetSend.kind, data },
					requestId,
					whenBusy: "followUp",
				},
				root,
			),
		ctx,
	);
	return null;
}
