// `configure_session`: the agent sets up its own session. Title, chat or work and the report target are written by
// `TabsSetup` on the server; the model and the working folder through the session's agent thing, held as the agent
// (its Configure tick: `setModel`, `moveLocation`), for the calling conversation. Offered to the model directly and to
// the session's top-level conversations only: it acts on the session itself.

import {
	AgentKind,
	type Context,
	type Ctx,
	conversationKey,
	forbidden,
	invalid,
	type ModelChoice,
	nul,
	obj,
	oneOf,
	opt,
	type P4Principal,
	SessionModels,
	str,
	union,
	until,
	withTicks,
} from "@earendil-works/p4/v1";
import { chord, defineTool, type HarnessSession } from "@earendil-works/p4/v1/worker";
import { type SessionSetup, type SetupDiff, TabsSetup } from "./contract.ts";

/** Session `session`'s setup as the server has it now (with its agent thing's id once known). */
export async function setupNow(session: HarnessSession, context: Context): Promise<SessionSetup> {
	return chord(async (ctx) => {
		const ref = withTicks(await ctx.get(TabsSetup, { session: session.session }), "read");
		if (ref === undefined) throw forbidden("configure_session: this session's setup is not given to its agent");
		return until(ref.setup, () => true, ctx);
	}, context);
}

/** The tool `configure_session` for session `session`. */
export function configureTool(session: HarnessSession) {
	return defineTool({
		name: "configure_session",
		description:
			"Configures this session: each field given is set, the others stay. `title`: a short title for the session " +
			"list. `use`: `chat` (a conversation with the person) or `work` (a piece of work that reports back to another " +
			"session). `model`: a model's id (or its unique name) among the models this session may use. `report_to`: " +
			"the id of the session a piece of work reports to (`null`: none). `cwd`: a full path to work in on the " +
			"machine this conversation works on. Answers JSON with what changed. Call it once when a session starts, and " +
			"again when the work moves.",
		parameters: obj({
			title: opt(str({ min: 1, max: 200 })),
			use: opt(oneOf("chat", "work")),
			model: opt(str({ min: 1, max: 200 })),
			report_to: opt(union([str({ min: 1, max: 200 }), nul()])),
			cwd: opt(str({ min: 1, max: 4096 })),
		}),
		direct: true,
		scope: "main",
		execute: async ({ title, use, model, report_to, cwd }, api, context) => {
			const conversation = conversationKey(api.conversationId);
			// Where this conversation works now: a moved folder stays on its machine.
			const at = cwd === undefined ? undefined : await session.location(api.conversationId, context);
			if (cwd !== undefined && at === undefined) {
				throw invalid("args", "configure_session: this conversation works on no machine, so `cwd` can't be set");
			}
			const changes = await chord(async (ctx) => {
				const setup = withTicks(await ctx.get(TabsSetup, { session: session.session }), "edit");
				if (setup === undefined)
					throw forbidden("configure_session: this session may not be configured by its agent");
				const found: SetupDiff[] = [];
				if (cwd !== undefined || model !== undefined) {
					const { agent } = await until(setup.setup, (value) => value.agent !== "", ctx);
					const ref = withTicks(
						await ctx.get(AgentKind.contract, { workspace: session.session, thing: agent }),
						"configure",
					);
					if (ref === undefined)
						throw forbidden("configure_session: this agent may not change its model or folder");
					if (cwd !== undefined && at !== undefined && at.folder !== cwd) {
						// The server checks the agent's Work on the machine and the path, with the words the agent reads.
						await ref.moveLocation({ conversation, location: { machine: at.machine, folder: cwd } }, ctx);
						found.push({ field: "cwd", from: at.folder, to: cwd });
					}
					if (model !== undefined) {
						const current = await until(ref.model, () => true, ctx);
						const picked = await modelNamed(session.session, model, current?.thinking ?? "medium", ctx);
						if (current?.provider !== picked.provider || current.model !== picked.model) {
							await ref.setModel({ conversation, model: picked }, ctx);
							found.push({ field: "model", from: current?.model ?? "the default", to: picked.model });
						}
					}
				}
				const answer = await setup.configure(
					{
						...(title === undefined ? {} : { title }),
						...(use === undefined ? {} : { use }),
						...(report_to === undefined ? {} : { reportTo: report_to }),
					},
					ctx,
				);
				return [...answer.changes, ...found];
			}, context);
			return { output: [{ type: "text", text: JSON.stringify({ changes }) }] };
		},
	});
}

/**
 * The model `named` names among those session `session` may use (`SessionModels.list`): a model's id, or a name only
 * one model has, case aside; with `thinking`, the level the session uses now.
 */
async function modelNamed(
	session: string,
	named: string,
	thinking: ModelChoice["thinking"],
	ctx: Ctx<P4Principal>,
): Promise<ModelChoice> {
	const ref = await ctx.get(SessionModels, { session });
	const models = withTicks(ref, "worker");
	if (models === undefined) throw forbidden("configure_session: this session's models are not given to its agent");
	// The list answers the set as it is now: once complete, it names every provider the session's agents get.
	await until(ref.complete, (complete) => complete, ctx);
	const rows = await models.list({}, ctx);
	const all = rows.flatMap(({ id, models }) => models.map((model) => ({ provider: id, model })));
	const wanted = named.toLowerCase();
	const byId = all.filter(({ model }) => model.id.toLowerCase() === wanted);
	const found = byId.length > 0 ? byId : all.filter(({ model }) => model.name.toLowerCase() === wanted);
	const [first] = found;
	if (first === undefined) {
		const offered = all.map(({ model }) => model.id).join(", ");
		throw invalid("args", `configure_session: no model ${named} here. Models: ${offered}`);
	}
	if (found.length > 1) throw invalid("args", `configure_session: ${named} names ${found.length} models: give its id`);
	return { provider: first.provider, model: first.model.id, thinking };
}
