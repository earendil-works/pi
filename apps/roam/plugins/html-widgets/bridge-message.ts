// What a framed widget's bridge posts, as the view takes it (`frame.ts` writes it): a trust boundary, every field
// checked. Values past their bounds are no message, or an answer that says so, so that no call waits on them.

import { type AskId, ERROR_MAX, PRESENCE_MAX, RUN_VALUE_MAX, SEND_MAX, STATE_OPS_MAX } from "./contract.ts";
import { downloadName } from "./download-name.ts";
import { BRIDGE_CHANNEL, type BridgeMessage } from "./own.ts";

/** A message from a framed widget as the bridge sends it, or `undefined` for anything else. */
export function bridgeMessage(data: unknown): BridgeMessage | undefined {
	if (typeof data !== "object" || data === null) return undefined;
	const message = data as Record<string, unknown>;
	if (message.channel !== BRIDGE_CHANNEL) return undefined;
	switch (message.kind) {
		case "error": {
			if (typeof message.text !== "string" || message.text === "") return undefined;
			const kind = message.source === "console" || message.source === "blocked" ? message.source : "uncaught";
			return { kind: "error", report: { kind, text: message.text.slice(0, ERROR_MAX) } };
		}
		case "ready":
			return { kind: "ready" };
		case "answer":
			// The id is the frame's text: the hub settles only an ask of that frame with it (`frames.ts`).
			return isId(message.id) && typeof message.ok === "boolean"
				? answerOf(message.id as AskId, message)
				: undefined;
		case "send":
			if (!isId(message.id) || typeof message.json !== "string" || message.json === "") return undefined;
			return { kind: "send", id: message.id, json: message.json };
		case "change":
			// The ops themselves are the store's to check (Delta's validator, the state's bound): here their count.
			if (!isId(message.id) || !Array.isArray(message.ops)) return undefined;
			if (message.ops.length === 0 || message.ops.length > STATE_OPS_MAX) return undefined;
			return { kind: "change", id: message.id, ops: message.ops };
		case "presence-set":
			// The JSON itself is the server's to parse.
			if (typeof message.json !== "string" || message.json === "" || message.json.length > PRESENCE_MAX)
				return undefined;
			return { kind: "presence-set", json: message.json };
		case "download":
			if (!isId(message.id) || !(message.file instanceof Blob) || typeof message.name !== "string") return undefined;
			return { kind: "download", id: message.id, file: message.file, name: downloadName(message.name) };
		default:
			return undefined;
	}
}

/** An answer to ask `id`: what its code returned, or what it threw; a value past `RUN_VALUE_MAX` says so. */
function answerOf(id: AskId, message: Record<string, unknown>): BridgeMessage | undefined {
	if (message.ok === false) {
		const error = typeof message.error === "string" ? message.error.slice(0, ERROR_MAX) : "";
		return { kind: "answer", answer: { id, ok: false, error } };
	}
	if (message.json === undefined) return { kind: "answer", answer: { id, ok: true } };
	if (typeof message.json !== "string") return undefined;
	if (message.json.length > RUN_VALUE_MAX) {
		const error = `The value is ${message.json.length} characters of JSON; at most ${RUN_VALUE_MAX}`;
		return { kind: "answer", answer: { id, ok: false, error } };
	}
	return { kind: "answer", answer: { id, ok: true, json: message.json } };
}

/** The longest id an ask, a send or a download has: an ask's is the server's (`AskId`), the others' the bridge's. */
const ID_MAX = 64;

/** Whether `value` is an id as the bridge and the server make them. */
function isId(value: unknown): value is string {
	return typeof value === "string" && value !== "" && value.length <= ID_MAX;
}

/** Whether a send's JSON text is within `SEND_MAX`: the bridge refuses a longer one before it posts. */
export function withinSend(json: string): boolean {
	return json.length <= SEND_MAX;
}
