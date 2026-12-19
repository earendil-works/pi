// The page's live read of one request and the actions of this visit, shared by cards and the Inbox.

import { type Context, checkValue, epochNow, isChordError, type JsonValue } from "@earendil-works/p4/v1";
import { PageConnection, useAction, useHeld, useRegistry } from "@earendil-works/p4/v1/web";
import { createElement, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Me } from "./me.ts";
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
	const { at, onRefresh } = options ?? {};
	const { session, conversation, entry } = at ?? {};
	// A queued transcript entry has no address the server can authorize.
	const hold = useHeld(
		Request,
		request === undefined || retaking || (at !== undefined && entry === undefined) ? undefined : { request },
		[],
	);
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
	const me = useHeld(Me, request === undefined ? undefined : {}, ["me"]);
	const account = me.kind === "ready" ? me.held.data.me : undefined;
	const person = account?.kind === "person" ? account.person : undefined;
	// A revision invalidates the projection, not the visit. Returning to the same held request starts a new visit.
	const visit = useMemo(
		() => ({
			held,
			request,
			person,
			address:
				session !== undefined && conversation !== undefined && entry !== undefined
					? { session, conversation, entry }
					: undefined,
		}),
		[held, request, person, session, conversation, entry],
	);
	const [attempt, setAttempt] = useState<{ visit: typeof visit; sent: boolean; revision: typeof revision }>();
	const sent = attempt?.visit === visit && attempt.sent;
	// A successful write that advanced revision has already triggered its reread.
	const refresh = attempt?.visit !== visit || (sent && attempt.revision !== revision) ? undefined : attempt;
	const generation = useMemo(
		() => ({ visit, revision, retry, connected, refresh }),
		[visit, revision, retry, connected, refresh],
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
					const { address } = visit;
					return { kind: "ready", view: await grant.read(address === undefined ? {} : { at: address }, ctx) };
				} catch (error) {
					return {
						kind: isChordError(error, "forbidden") || isChordError(error, "gone") ? "unavailable" : "failed",
					};
				}
			}).then((reply) => {
				if (current && active.current === generation && reply.kind === "done")
					setResult({ generation, read: reply.value });
			});
		});
		return () => {
			current = false;
		};
	}, [grant, read, generation, connected, loading, visit]);

	const showing = connected && !loading && result?.generation === generation ? result.read : undefined;
	const view = showing?.kind === "ready" ? showing.view : undefined;
	const unavailable =
		hold.kind === "unavailable" || (held !== undefined && grant === undefined) || showing?.kind === "unavailable";
	const failed = hold.kind === "failed" || showing?.kind === "failed";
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
	// Use the same registration for the selected request and the Inbox rows, without holding each row.
	const formFor = useCallback(
		(row: RequestView) => (row.available ? forms?.get(row.type)?.value : undefined),
		[forms],
	);
	const iconFor = useCallback((row: RequestView) => formFor(row)?.icon, [formFor]);
	const renderDescription = useCallback(
		(row: RequestView) => {
			const entry = formFor(row);
			if (!entry?.description || checkValue(entry.type.input, row.input) !== undefined) return row.description;
			return createElement(entry.description, { input: row.input });
		},
		[formFor],
	);
	const [draft, setDraft] = useState<{ visit: typeof visit; type: string; value: JsonValue }>();
	// The previous projection can keep an opted-in draft mounted, but never supply the visible request or its actions.
	const previous =
		connected && !showing && result?.generation.visit === visit && result.read.kind === "ready"
			? result.read.view
			: undefined;
	const source = view ?? previous;
	const form = source && formFor(source);
	const supported =
		form !== undefined &&
		(form.Form !== undefined || form.choices !== undefined) &&
		checkValue(form.type.input, source?.input) === undefined;
	const waiting =
		supported &&
		source !== undefined &&
		source.canAnswer &&
		(source.rule.kind !== "first" || (!source.youAnswered && !sent)) &&
		source.outcome === null &&
		respond !== undefined &&
		matches(source, at);
	const canAnswer = waiting && view !== undefined;
	useEffect(() => {
		if (draft !== undefined && (draft.visit !== visit || unavailable || (view !== undefined && !canAnswer)))
			setDraft(undefined);
	}, [draft, visit, unavailable, view, canAnswer]);
	const send = useCallback(
		async (response: { answer: JsonValue } | { why?: string }, context?: Context) => {
			if (respond === undefined || !canAnswer || write.pending || active.current !== generation) return;
			const reply = await write.run((ctx) => {
				if (!("answer" in response)) return respond.decline(response, context ?? ctx);
				// A page contribution can be out of step with the server or loaded from JavaScript.
				if (!form || checkValue(form.type.answer, response.answer) !== undefined)
					throw new Error("Invalid request answer");
				return respond.answer(response, context ?? ctx);
			});
			if (reply.kind === "busy" || active.current?.visit !== visit) return;
			setAttempt({ visit, sent: reply.kind === "done", revision });
			onRefresh?.();
		},
		[respond, canAnswer, write, generation, form, visit, revision, onRefresh],
	);
	const renderForm = useCallback(
		(openSheet?: () => void) => {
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
				draft: draft?.visit === visit && draft?.type === source.type ? draft.value : undefined,
				setDraft: (value) => {
					if (active.current?.visit === visit) setDraft({ visit, type: source.type, value });
				},
				answer: (answer, ctx) => send({ answer }, ctx),
				decline: (why, ctx) => send(why === undefined ? {} : { why }, ctx),
			};
			return form.Form === undefined
				? createElement(ChoiceForm, { ...props, choices: form.choices! })
				: createElement(form.Form, props);
		},
		[supported, source, form, view, waiting, canAnswer, write.pending, write.error, draft, visit, send],
	);
	const retryRead = useCallback(
		() => (hold.kind === "failed" ? setRetaking(true) : setRetry((before) => before + 1)),
		[hold.kind],
	);
	return useMemo(
		() => ({
			view,
			icon: view && form?.icon,
			title: view && (form?.title ?? view.title),
			canAnswer,
			supported,
			iconFor,
			renderDescription,
			renderForm,
			failed,
			unavailable,
			retry: retryRead,
		}),
		[view, form, canAnswer, supported, iconFor, renderDescription, renderForm, failed, unavailable, retryRead],
	);
}
