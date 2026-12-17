// The page's live read of one request and the actions of this visit, shared by cards and the Inbox.

import { type Context, checkValue, epochNow, isChordError, type JsonValue } from "@earendil-works/p4/v1";
import { PageConnection, useAction, useHeld, useRegistry } from "@earendil-works/p4/v1/web";
import { createElement, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Request, type RequestId, RequestInbox, type RequestView } from "./request-contract.ts";
import { ChoiceForm, type RequestFormProps, type RequestLocation, RequestViews } from "./request-forms.ts";

type Detail = { kind: "ready"; view: RequestView } | { kind: "failed" | "unavailable" };

/** An inline action belongs only to the committed entry at the server's authorized address. */
function matches(view: RequestView, at: RequestLocation | undefined): boolean {
	if (at === undefined) return true;
	const origin = view.conversation;
	return (
		at.entry !== undefined &&
		origin?.session === at.session &&
		origin.key === at.conversation &&
		origin.entry === at.entry
	);
}

/** Read the selected request. A revision, reconnect or write invalidates both the displayed data and the actions. */
export function useRequest(request: RequestId | undefined, options?: { at?: RequestLocation; onRefresh?: () => void }) {
	const [retaking, setRetaking] = useState(false);
	const hold = useHeld(Request, request === undefined || retaking ? undefined : { request }, []);
	useEffect(() => {
		if (retaking) setRetaking(false);
	}, [retaking]);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const grant = held?.can.view;
	const respond = held?.can.respond;
	const inbox = useHeld(RequestInbox, grant === undefined ? undefined : {}, ["revision"]);
	const revision = inbox.kind === "ready" ? inbox.held.data.revision : undefined;
	const connection = useRegistry(PageConnection);
	const connected = connection === undefined || connection === "connected";
	const read = useAction(held).overlap;
	const write = useAction(held);
	const [retry, setRetry] = useState(0);
	const [attempt, setAttempt] = useState<{ held: typeof held; sent: boolean; revision: typeof revision }>();
	// A successful write that advanced revision has already triggered its reread.
	const refresh = attempt?.sent && attempt.revision !== revision ? undefined : attempt;
	const { session, conversation, entry } = options?.at ?? {};
	const generation = useMemo(
		() => ({ held, revision, retry, connected, refresh, session, conversation, entry }),
		[held, revision, retry, connected, refresh, session, conversation, entry],
	);
	const active = useRef<typeof generation | undefined>(undefined);
	useLayoutEffect(() => {
		active.current = generation;
		return () => {
			active.current = undefined;
		};
	}, [generation]);
	const [result, setResult] = useState<{ generation: typeof generation; read: Detail }>();
	const loading = inbox.kind === "loading";
	useEffect(() => {
		if (grant === undefined || !connected || loading) return;
		let current = true;
		queueMicrotask(() => {
			if (!current) return;
			void read(async (ctx): Promise<Detail> => {
				try {
					return { kind: "ready", view: await grant.read({}, ctx) };
				} catch (error) {
					return {
						kind: isChordError(error, "forbidden") || isChordError(error, "gone") ? "unavailable" : "failed",
					};
				}
			}).then((reply) => {
				if (current && reply.kind === "done") setResult({ generation, read: reply.value });
			});
		});
		return () => {
			current = false;
		};
	}, [grant, read, generation, connected, loading]);

	const showing = connected && !loading && result?.generation === generation ? result.read : undefined;
	const view = showing?.kind === "ready" ? showing.view : undefined;
	const unavailable =
		hold.kind === "unavailable" || (held !== undefined && grant === undefined) || showing?.kind === "unavailable";
	const failed = hold.kind === "failed" || showing?.kind === "failed";
	const onRefresh = options?.onRefresh;
	const deadline = view?.outcome === null && view.canAnswer ? view.expiresAt : undefined;
	const checked = useRef<{ request: RequestId | undefined; deadline: typeof deadline } | undefined>(undefined);
	useEffect(() => {
		if (deadline === undefined || (checked.current?.request === request && checked.current?.deadline === deadline))
			return;
		let timer: ReturnType<typeof setTimeout>;
		const atDeadline = () => {
			const left = deadline - epochNow();
			if (left > 0) timer = setTimeout(atDeadline, Math.min(left, 2 ** 31 - 1));
			else {
				// A fast device may still get a fresh invitation to answer. Only the server decides expiry.
				checked.current = { request, deadline };
				setRetry((before) => before + 1);
				onRefresh?.();
			}
		};
		timer = setTimeout(atDeadline, Math.max(0, Math.min(deadline - epochNow(), 2 ** 31 - 1)));
		return () => clearTimeout(timer);
	}, [deadline, request, onRefresh]);

	const forms = useRegistry(RequestViews);
	function renderDescription(row: RequestView) {
		const entry = row.available ? forms?.get(row.type)?.value : undefined;
		if (!entry?.description || checkValue(entry.type.input, row.input) !== undefined) return row.description;
		return createElement(entry.description, { input: row.input });
	}
	const [draft, setDraft] = useState<{ held: typeof held; type: string; value: JsonValue }>();
	useEffect(() => {
		if (unavailable || held !== draft?.held) setDraft(undefined);
	}, [unavailable, held, draft]);
	// Only a form that explicitly keeps the person's own draft mounted may render during a reread.
	const previous =
		connected && !showing && held !== undefined && result?.generation.held === held && result.read.kind === "ready"
			? result.read.view
			: undefined;
	const source = view ?? previous;
	const form = source?.available ? forms?.get(source.type)?.value : undefined;
	const supported =
		form !== undefined &&
		(form.Form !== undefined || form.choices !== undefined) &&
		checkValue(form.type.input, source?.input) === undefined;
	const waiting =
		supported &&
		source !== undefined &&
		source.canAnswer &&
		(source.rule.kind !== "first" || (!source.youAnswered && !(attempt?.held === held && attempt?.sent))) &&
		source.outcome === null &&
		respond !== undefined &&
		matches(source, options?.at);
	const canAnswer = waiting && view !== undefined;
	async function send(response: { answer: JsonValue } | { why?: string }, context?: Context) {
		if (respond === undefined || !canAnswer || write.pending || active.current !== generation) return;
		const reply = await write.run((ctx) => {
			if (!("answer" in response)) return respond.decline(response, context ?? ctx);
			// A page contribution can be out of step with the server or loaded from JavaScript.
			if (!form || checkValue(form.type.answer, response.answer) !== undefined)
				throw new Error("Invalid request answer");
			return respond.answer(response, context ?? ctx);
		});
		if (reply.kind === "busy" || active.current?.held !== held) return;
		setAttempt({ held, sent: reply.kind === "done", revision });
		onRefresh?.();
	}
	function renderForm(openSheet?: () => void) {
		if (!supported || !source || !form || (!view && !(waiting && form.keepDraft))) return null;
		const mine = source.yourAnswer;
		const props: RequestFormProps<JsonValue, JsonValue> & { key: string } = {
			key: source.request,
			request: source.request,
			workspace: source.workspace,
			place: source.place,
			session: source.conversation?.session,
			input: source.input,
			asker: source.asker,
			why: source.why,
			mine: source.youDeclined
				? null
				: mine !== undefined && checkValue(form.type.answer, mine) === undefined
					? mine
					: undefined,
			progress: { answered: source.answered, declined: source.declined ?? 0, of: source.eligible },
			status: source.outcome?.kind ?? "open",
			canAnswer,
			refreshing: !view,
			compact: openSheet !== undefined,
			openSheet: openSheet ?? (() => {}),
			pending: write.pending,
			failed: write.error !== undefined,
			draft: draft?.held === held && draft?.type === source.type ? draft.value : undefined,
			setDraft: (value) => setDraft({ held, type: source.type, value }),
			answer: (answer, ctx) => send({ answer }, ctx),
			decline: (why, ctx) => send(why === undefined ? {} : { why }, ctx),
		};
		return form.Form === undefined
			? createElement(ChoiceForm, { ...props, choices: form.choices! })
			: createElement(form.Form, props);
	}
	return {
		view,
		icon: view && form?.icon,
		title: view && (form?.title ?? view.title),
		canAnswer,
		supported,
		renderDescription,
		renderForm,
		failed,
		unavailable,
		retry: () => (hold.kind === "failed" ? setRetaking(true) : setRetry((before) => before + 1)),
	};
}
