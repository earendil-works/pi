// The probe's page: the page's one slot showing a session's conversation (`?session=<id>&conversation=<key>`): the
// transcript above the composer, its `onShown` reports kept for the test (`window.transcriptShown`), an answer's Quote
// quoting into the composer; a card for the probe's tool (its result after the turn's answer, or in place for a call of
// `what` "in place"; its renders and the `call` objects it got counted in `window.probeResults`, the calls its
// `describe` got in `window.describeCalls`) and a renderer for its entry kind. With `controlled`, the composer alone
// with a send the test answers (`window.answerSend[text](refused)`; how each went, `window.sentAs[text]`), and with
// `lateCheck` a `check` that never answers (`window.stuckChecks` counts its asks) until the test calls
// `window.giveCheck()`, which gives one that does (a mention of the subject id `secret` unavailable), and with
// `noSession` writing where no session is (a new-session screen's composer); with `senders`, the sender line
// (`SenderLine`) of each kind of sender in a message bubble.

import { Message } from "@earendil-works/elanor-react";
import { defineFacet, type EpochMs, type SessionId, Translations } from "@earendil-works/p4/v1";
import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import type { WhenBusy } from "@earendil-works/p4/v1/sessions";
import { PageRoot } from "@earendil-works/p4/v1/web/kit";
import {
	type CardCall,
	Composer,
	entryRenderer,
	SenderLine,
	SessionComposer,
	type SessionComposerHandle,
	type ToolCall,
	Transcript,
	toolCard,
} from "@earendil-works/p4/v1/web/transcript";
import { useRef, useState } from "react";
import { ProbeNote } from "./contract.ts";
import { transcriptProbePlugin } from "./plugin.ts";

declare global {
	interface Window {
		/** Every time the transcript reported as shown, in order. */
		transcriptShown: EpochMs[];
		/** With `controlled`: each send's answer, by its text (refused with an error, or taken). */
		answerSend: Record<string, (refused: boolean) => void>;
		/** With `controlled`: how each send reaches a working agent, by its text. */
		sentAs: Record<string, WhenBusy>;
		/** With `controlled` and `lateCheck`: gives the composer a `check` that answers. */
		giveCheck: () => void;
		/** With `controlled` and `lateCheck`: how often the `check` that never answers was asked. */
		stuckChecks: number;
		/** Every call the probe card's `describe` was given, in order. */
		describeCalls: CardCall[];
		/** The probe card's `Result` renders, by call, and the `call` objects each got. */
		probeResults: Record<string, { renders: number; calls: Set<unknown> }>;
	}
}

/** The probe card's words. */
const messages = transcriptProbePlugin.messages({
	en: { probed: "Probed", probes: (count: number) => (count === 1 ? "Probed once" : `Probed ${count} times`) },
});

export default defineFacet((_host, self) => {
	self.contribute(PageRoot, ProbePage);
	self.contribute(Translations, messages.translations);
	toolCard(self, "probe_tool", {
		describe: (call) => {
			window.describeCalls ??= [];
			window.describeCalls.push(call);
			return {
				kind: "tool",
				verb: messages.message("probed"),
				object: call.args.kind === "object" ? String(call.args.value.what) : undefined,
			};
		},
		summary: (count) => ({ message: messages.message("probes", count), count }),
		// A call of `what` "in place" shows its result right after it; any other after its turn's answer.
		hasResult: (call) => (call.args.kind === "object" && call.args.value.what === "in place" ? "inline" : "after"),
		result: ProbeResult,
	});
	entryRenderer(self, ProbeNote, ({ entry, committed }) => (
		// Whether Durable placed it yet: a queued drawn input has no entry of its own.
		<p data-probe-note="" data-probe-placed={committed === undefined ? "no" : "yes"}>
			{`${entry.data.from}: ${entry.data.text}`}
		</p>
	));
});

/** The probe card's result: the call's status and output; its renders and the `call` objects it got kept by call. */
function ProbeResult({ call }: { readonly call: ToolCall }) {
	window.probeResults ??= {};
	const seen = window.probeResults[call.toolCall] ?? { renders: 0, calls: new Set() };
	window.probeResults[call.toolCall] = seen;
	seen.renders += 1;
	seen.calls.add(call);
	return <p data-probe-result="">{`${call.status}: ${call.output}`}</p>;
}

/**
 * The page: the conversation the address names, or the `other` session's main one after the switch; the transcript
 * hidden (`display: none`, as a phone pane not shown) after its button; no composer with `composer=0` (a host drawing
 * the transcript alone).
 */
function ProbePage() {
	const params = new URLSearchParams(location.search);
	// The test's address names a session and a conversation (a test plugin can't use `ids`: it mints them here).
	const first = (params.get("session") ?? "") as SessionId;
	const [session, setSession] = useState(first);
	const [hidden, setHidden] = useState(false);
	const conversation = (params.get("conversation") ?? "1") as ConversationKey;
	const other = (params.get("other") ?? "") as SessionId;
	const composer = useRef<SessionComposerHandle>(null);
	window.transcriptShown ??= [];
	if (params.has("controlled")) return <ControlledComposer session={session} />;
	if (params.has("senders")) return <Senders />;
	return (
		<main data-probe-page="" style={{ display: "flex", flexDirection: "column", height: "100dvh" }}>
			<div style={{ display: "flex" }}>
				<button type="button" data-probe-switch="" onClick={() => setSession(session === other ? first : other)}>
					switch
				</button>
				<button type="button" data-probe-hide="" onClick={() => setHidden(!hidden)}>
					hide
				</button>
			</div>
			<div style={{ display: hidden ? "none" : "flex", flexDirection: "column", flex: 1, minHeight: 0 }}>
				<Transcript
					session={session}
					conversation={conversation}
					onShown={(at) => window.transcriptShown.push(at)}
					onQuote={(quote) => composer.current?.quote(quote)}
				/>
			</div>
			{params.get("composer") === "0" ? null : (
				<SessionComposer session={session} conversation={conversation} ref={composer} />
			)}
		</main>
	);
}

/** The composer alone, its sends answered by the test (`window.answerSend`). */
function ControlledComposer({ session }: { readonly session: SessionId }) {
	window.answerSend ??= {};
	window.sentAs ??= {};
	const params = new URLSearchParams(location.search);
	const late = params.has("lateCheck");
	const [answering, setAnswering] = useState(!late);
	window.giveCheck = () => setAnswering(true);
	return (
		<Composer
			where={params.has("noSession") ? { workspace: session } : { workspace: session, session }}
			draft={`controlled/${session}`}
			check={
				answering
					? async (mentions) =>
							mentions.map(({ subject }) =>
								(subject as { id?: string } | null)?.id === "secret" ? "unavailable" : "readable",
							)
					: () => {
							window.stuckChecks = (window.stuckChecks ?? 0) + 1;
							return new Promise(() => undefined);
						}
			}
			send={(parts, { whenBusy }) =>
				new Promise((resolve, reject) => {
					const text = parts.map((part) => (typeof part === "string" ? part : `@${part.label}`)).join("");
					window.sentAs[text] = whenBusy;
					window.answerSend[text] = (refused) => (refused ? reject(new Error("refused")) : resolve(null));
				})
			}
		/>
	);
}

/** A message bubble per kind of sender, each under its sender line. */
function Senders() {
	const senders = [
		{ kind: "person", name: "Leo" },
		{ kind: "person", name: undefined },
		{ kind: "subagent", name: "reviewer", conversation: "3" as ConversationKey, outcome: "answered" },
		{ kind: "subagent", name: "scout", conversation: "4" as ConversationKey, outcome: "failed" },
		{ kind: "agent", title: "Deploy fix" },
		{ kind: "agent", title: undefined },
	] as const;
	return (
		<main data-probe-senders="">
			{senders.map((sender, index) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: a fixed list.
				<Message.Root key={index} align="start" data-probe-sender="">
					<Message.Bubble>
						<SenderLine sender={sender} />
						<Message.Text>
							<p>said</p>
						</Message.Text>
					</Message.Bubble>
				</Message.Root>
			))}
		</main>
	);
}
