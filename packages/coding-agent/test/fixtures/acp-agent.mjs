// A stdio ACPv2 peer. Exercise both legal orderings of the prompt reply and the user echo.
import { appendFileSync } from "node:fs";
import { createInterface } from "node:readline";

const send = (frame) => console.log(JSON.stringify({ jsonrpc: "2.0", ...frame }));
const sessionId = "test-session";
const update = (sessionUpdate, fields) => send({ method: "session/update", params: { sessionId, update: { sessionUpdate, ...fields } } });
const text = (value) => ({ type: "text", text: value });
const stop = (stopReason) => update("state_update", { state: "idle", stopReason });
let turn = 0;
for await (const line of createInterface({ input: process.stdin })) {
	const { id, method, params, result } = JSON.parse(line);
	if (method === "initialize") {
		if (params.protocolVersion !== 2) throw new Error("Expected v2");
		send({ id, result: { protocolVersion: process.argv[3] === "v1" ? 1 : 2, info: { name: "test", version: "1" }, capabilities: {} } });
	} else if (method === "session/new") {
		send({ id, result: { sessionId } });
	} else if (method === "session/prompt") {
		if (params.sessionId !== sessionId || params.prompt.length !== 1) throw new Error("Unexpected session or transcript");
		const input = params.prompt[0].text;
		const messageId = "prompt-" + ++turn;
		const accept = () => send({ id, result: { messageId } });
		if (turn === 1) accept();
		stop("end_turn"); // unrelated snapshot, before this prompt's insertion
		if (turn > 1) update("state_update", { state: "running" });
		update("user_message", { messageId, content: params.prompt });
		if (input === "stale") stop("cancelled");
		if (turn === 1) update("state_update", { state: "running" });
		if (input === "permission") {
			update("state_update", { state: "requires_action" });
			send({id:"permission",method:"session/request_permission",params:{
				sessionId,title:"Allow action?",options:[{optionId:"yes",name:"Allow",kind:"allow_once"}]
			}});
			continue;
		}
		update("agent_thought_chunk", { messageId: "thought-" + turn, content: text("fixture") });
		update("agent_thought_chunk", { messageId: "thought-" + turn, content: text(" summary") });
		if (input === "wait") continue;
		if (input === "drop") process.exit(0);
		update("tool_call_update", { toolCallId: "remote-" + turn, name: "bash", status: "completed" });
		update("agent_message_chunk", { messageId: "reply-" + turn, content: text("answer ") });
		update("agent_message", { messageId: "reply-" + turn, content: [text("answer " + turn + ": " + input)] });
		if (input === "patch") {
			update("agent_thought", { messageId: "thought-" + turn, content: [text("corrected")] });
			update("agent_message", { messageId: "reply-" + turn, content: [text("final")] });
		}
		stop("end_turn");
		if (turn !== 1) accept();
	} else if (id === "permission") {
		update("agent_message", { messageId: "reply", content: [text(result.outcome.outcome)] });
		stop("end_turn");
	} else if (method === "session/cancel") {
		if (process.argv[2]) appendFileSync(process.argv[2], params.sessionId);
		stop("cancelled");
	} else if (method === "session/close") {
		send({ id, result: {} });
	}
}
