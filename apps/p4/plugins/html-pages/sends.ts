// A page's send on the server (`HtmlPagesKind.send`, `pi.send` in a page): what an open frame sent, delivered to the
// main agent of the session the page lives in, by the person whose frame sent it. Who sent it is the call's principal
// (the person's signed-in link), never anything the page says. The harness places it (`SessionInputs`, as the server)
// as an input of the page's own entry kind (`PageSend`), which the plugin's renderer draws; the model reads the
// person's sender block, then the send in a `page-send` block naming the page.

import {
	type Ctx,
	forbidden,
	type Host,
	invalid,
	type KindName,
	type P4Principal,
	type Reference,
	type SessionId,
	until,
	type Watchable,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { SessionInputs } from "@earendil-works/p4/v1/harness";
import { callerKey, SessionAccess, type Things } from "@earendil-works/p4/v1/server";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { type PageId, PageSend, type PageSendData } from "./contract.ts";

/** Where a send goes and what it reads: the page as its caller sees it, and the objects the kind's factory got. */
export type SendTarget = {
	/** The server's host: the send is delivered as the server, which alone `SessionInputs` admits. */
	readonly host: Pick<Host<P4Principal>, "root">;
	readonly workspace: WorkspaceId;
	readonly page: PageId;
	/** What the caller gets where they see the page (`Gives`' answers): whether the page lives there. */
	readonly given: Watchable<Readonly<Record<string, { readonly depth: number }>>>;
	/** The workspace kind of where they see it (`WorkspaceKindOf`): whether that is a session. */
	readonly place: Watchable<KindName | null>;
	readonly things: Reference<typeof Things>;
};

/**
 * Delivers what a frame of page `page` sent (`pi.send`) to the main agent of the session the page lives in, by the
 * person who sent it: refused for anyone but a person, for a value that is no JSON, for a page that lives in no session
 * (or is seen from elsewhere than where it lives), and for a person who may not send to that session's agents.
 */
export async function sent(
	{ host, workspace, page, given, place, things }: SendTarget,
	{ version, json, requestId }: { readonly version: number; readonly json: string; readonly requestId: string },
	ctx: Ctx<P4Principal>,
): Promise<null> {
	const principal = ctx.principal;
	if (principal?.kind !== "person") throw forbidden("html-pages: only a person's frame sends");
	try {
		JSON.parse(json);
	} catch {
		throw invalid("args", "html-pages: a send is JSON");
	}
	// Living in `workspace` itself, not coming down to it from above, and that a session.
	const answers = await until(given, () => true, ctx);
	const lives = answers !== undefined && Object.hasOwn(answers, page) && answers[page]!.depth === 0;
	if (!lives || (await until(place, () => true, ctx)) !== SessionWorkspace.name)
		throw invalid("args", "html-pages: this page lives in no session seen here");
	// A session's workspace is the session.
	const session = workspace as string as SessionId;
	const access = await ctx.get(SessionAccess, { session, callerKey: callerKey(principal) });
	let may: boolean;
	try {
		// `null`: not let in on the session's agent thing.
		may = access.answer.value?.ticks.includes("send") === true;
	} finally {
		access.release();
	}
	if (!may) throw forbidden("html-pages: you may not send to this session's agent");
	const name = (await things.nameOf({ thing: page }, ctx)) ?? "";
	const data: PageSendData = { page, name, version, json };
	await host.root(
		async (root) =>
			(await root.get(SessionInputs, { session })).submit(
				{
					text: tag("page-send", { page, name, version: String(version) }, json),
					author: { kind: "person", person: principal.person, name: principal.name },
					entry: { kind: PageSend.kind, data },
					requestId,
					whenBusy: "followUp",
				},
				root,
			),
		ctx,
	);
	return null;
}

/** An element `name` with `attributes` (each value escaped: names are chosen by people) and `body` (its markup escaped). */
function tag(name: string, attributes: Readonly<Record<string, string>>, body: string): string {
	const said = Object.entries(attributes)
		.map(([key, value]) => `${key}="${inElement(value).replaceAll('"', "&quot;")}"`)
		.join(" ");
	return `<${name} ${said}>${inElement(body)}</${name}>`;
}

/** `text` safe inside an element: a value's quotes stay readable, its markup can't close the block. */
function inElement(text: string): string {
	return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}
