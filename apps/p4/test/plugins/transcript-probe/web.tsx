// The probe's page: the page's one slot showing a session's conversation (`?session=<id>&conversation=<key>`): the
// transcript above the composer, its `onShown` reports kept for the test (`window.transcriptShown`), an answer's Quote
// quoting into the composer; a card for the probe's tool and a renderer for its entry kind. With `controlled`, the
// composer alone with a send the test answers (`window.answerSend[text](refused)`); with `senders`, the sender line
// (`SenderLine`) of each kind of sender in a message bubble.

import { Message } from "@earendil-works/elanor-react";
import { defineFacet, defineMessages, Translations } from "@earendil-works/p4/v1";
import {
	Composer,
	type ComposerHandle,
	entryRenderer,
	PageRoot,
	SenderLine,
	SessionComposer,
	Transcript,
	toolCard,
} from "@earendil-works/p4/v1/web";
import { useRef, useState } from "react";
import { ProbeNote } from "./contract.ts";

declare global {
	interface Window {
		/** Every time the transcript reported as shown, in order. */
		transcriptShown: number[];
		/** With `controlled`: each send's answer, by its text (refused with an error, or taken). */
		answerSend: Record<string, (refused: boolean) => void>;
	}
}

/** The probe card's words. */
const messages = defineMessages("probe", {
	en: { probed: "Probed", probes: (count: number) => (count === 1 ? "Probed once" : `Probed ${count} times`) },
});

export default defineFacet((_host, self) => {
	self.contribute(PageRoot, ProbePage);
	self.contribute(Translations, messages.translations);
	toolCard(self, "probe_tool", {
		describe: (call) => ({
			label: {
				kind: "tool",
				verb: messages.message("probed"),
				object: call.args.kind === "object" ? String(call.args.value.what) : undefined,
			},
		}),
		summary: (count) => ({ message: messages.message("probes", count), count }),
		hasResult: () => "after",
		Result: ({ call }) => <p data-probe-result="">{`${call.status}: ${call.output}`}</p>,
	});
	entryRenderer(self, ProbeNote, ({ entry }) => <p data-probe-note="">{`${entry.data.from}: ${entry.data.text}`}</p>);
});

/**
 * The page: the conversation the address names, or the `other` session's main one after the switch; the transcript
 * hidden (`display: none`, as a phone pane not shown) after its button; no composer with `composer=0` (a host drawing
 * the transcript alone); with `twins`, a second composer of the same conversation (two placements of one draft).
 */
function ProbePage() {
	const params = new URLSearchParams(location.search);
	const [session, setSession] = useState(params.get("session") ?? "");
	const [hidden, setHidden] = useState(false);
	const conversation = params.get("conversation") ?? "1";
	const other = params.get("other") ?? "";
	const composer = useRef<ComposerHandle>(null);
	window.transcriptShown ??= [];
	if (params.has("controlled")) return <ControlledComposer session={session} />;
	if (params.has("senders")) return <Senders />;
	return (
		<main data-probe-page="" style={{ display: "flex", flexDirection: "column", height: "100dvh" }}>
			<div style={{ display: "flex" }}>
				<button
					type="button"
					data-probe-switch=""
					onClick={() => setSession(session === other ? (params.get("session") ?? "") : other)}
				>
					switch
				</button>
				<button type="button" data-probe-hide="" onClick={() => setHidden(!hidden)}>
					hide
				</button>
			</div>
			<div style={{ display: hidden ? "none" : "flex", flexDirection: "column", flex: 1, minHeight: 0 }}>
				<Transcript
					key={session}
					session={session}
					conversation={conversation}
					onShown={(at) => window.transcriptShown.push(at)}
					onQuote={(quote) => composer.current?.quote(quote)}
				/>
			</div>
			{params.get("composer") === "0" ? null : (
				<SessionComposer session={session} conversation={conversation} ref={composer} />
			)}
			{params.has("twins") ? (
				<div data-second-composer="">
					<SessionComposer session={session} conversation={conversation} />
				</div>
			) : null}
		</main>
	);
}

/** The composer alone, its sends answered by the test (`window.answerSend`). */
function ControlledComposer({ session }: { readonly session: string }) {
	window.answerSend ??= {};
	return (
		<Composer
			workspace={session}
			draft={`controlled/${session}`}
			send={(text) =>
				new Promise((resolve, reject) => {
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
		{ kind: "subagent", name: "reviewer", intent: "answered" },
		{ kind: "subagent", name: "scout", intent: "failed" },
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
