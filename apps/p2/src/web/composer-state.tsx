// Mobile's app-scoped editor state: navigation must not discard an unsent draft, attachments or acknowledgement. Each
// conversation (and the new-session screen) keeps its own draft and files.
import {
	createContext,
	type Dispatch,
	type ReactNode,
	type SetStateAction,
	useCallback,
	useContext,
	useEffect,
	useRef,
	useState,
} from "react";
import { fileReferences, referenceText, renameReferences } from "../runtime/references.ts";
import { errorText, useRoute } from "../runtime/web.tsx";
import { ComposerFocus, conversationKey } from "./composer-focus.ts";
export type PickedFile = { key: string; file: File; preview?: string; uploaded?: string; session?: string };
/**
 * The composer's input as the page's code uses it: the draft's text with the caret as offsets into it (UTF-16, as a
 * textarea's), focus, and placing picked files' references at the caret or at a point (a drop).
 */
export type DraftInput = {
	readonly value: string;
	readonly selectionStart: number;
	setSelectionRange(start: number, end: number): void;
	focus(): void;
	insertFiles(files: readonly PickedFile[], at?: { readonly x: number; readonly y: number }): void;
};

/** A picked file's reference in the draft: `![name](attachment:<key>)` for an image, `[name](attachment:<key>)` else. */
export function pickedReference(file: PickedFile): string {
	return referenceText(file.file.name, file.key, file.preview !== undefined);
}

/** The picked files the draft references, in the draft's order: what a send uploads (removed pills' files stay out). */
export function referencedFiles(draft: string, files: readonly PickedFile[]): PickedFile[] {
	const byKey = new Map(files.map((file) => [file.key, file]));
	const picked = new Set<PickedFile>();
	for (const reference of fileReferences(draft)) {
		const file = byKey.get(reference.id);
		if (file) picked.add(file);
	}
	return [...picked];
}
/** The message the next send answers: an entry of the current conversation, and whose it is (for display only). */
export type ReplyTarget = { entryId: number; name: string };
type State = {
	/** The shown conversation's key (`conversationKey`): whose draft `draft` is. */
	draftKey: string;
	/** The shown conversation's draft; `setDraft` and `setFiles` are bound to it at render. */
	draft: string;
	setDraft: Dispatch<SetStateAction<string>>;
	files: PickedFile[];
	setFiles: Dispatch<SetStateAction<PickedFile[]>>;
	/** Sets the draft of the conversation with `key` (`conversationKey`), shown or not. */
	setDraftAt: (key: string, action: SetStateAction<string>) => void;
	/** Moves the draft and files under `from` to `to`, after any draft there (a created session takes the new screen's). */
	moveDraft: (from: string, to: string) => void;
	error: string | undefined;
	setError: Dispatch<SetStateAction<string | undefined>>;
	/** Shows a failed call's error in the app's toast (an optimistic guess rolled back, an action refused). */
	fail: (error: unknown) => void;
	stopped: { sessionId: string; conversationId: number } | undefined;
	setStopped: Dispatch<SetStateAction<{ sessionId: string; conversationId: number } | undefined>>;
	viewer: string;
	/** Picks files and places their references at the composer's caret, or at `at` (a drop's point) when it is in it. */
	addFiles: (files: File[], at?: { readonly x: number; readonly y: number }) => void;
	replyTo: ReplyTarget | undefined;
	setReplyTo: Dispatch<SetStateAction<ReplyTarget | undefined>>;
	/** Whether this conversation accepts replies now; a plugin turns it on (chat-mode, while chat mode is on). */
	canReply: boolean;
	setCanReply: Dispatch<SetStateAction<boolean>>;
	/** The agent's name to mention here (chat-mode's setting, "Pi" by default), offered as `@name` with replies. */
	mentionName: string;
	setMentionName: Dispatch<SetStateAction<string>>;
	/** Focuses the composer now, for an action in the conversation shown (a reply, restored text, dropped files). */
	focus: ComposerFocus["focus"];
	/** Focuses an opened conversation's composer when it shows, unless a touch opened it (`ComposerFocus`). */
	focusWhenOpen: ComposerFocus["focusWhenOpen"];
	/** The composer's input, as it mounts (and null as it goes). */
	registerInput: (input: DraftInput | null) => void;
	/** The chat's dock tells which screen it shows, after the commit that put its composer in place. */
	screenShown: ComposerFocus["shown"];
};
const Context = createContext<State | undefined>(undefined);

/** One conversation's unsent input. */
type Draft = { readonly text: string; readonly files: PickedFile[] };

const EMPTY: Draft = { text: "", files: [] };

const STORAGE_KEY = "p2-drafts";

/** The tab's saved drafts (text only: their files went with the page, references to them keep only their names). */
function savedDrafts(): ReadonlyMap<string, Draft> {
	const drafts = new Map<string, Draft>();
	try {
		// Trust boundary: sessionStorage may hold anything.
		const saved: unknown = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? "null");
		if (saved && typeof saved === "object")
			for (const [key, text] of Object.entries(saved))
				if (typeof text === "string" && text)
					drafts.set(key, { text: renameReferences(text, () => undefined), files: [] });
	} catch {}
	return drafts;
}

export function ComposerState({ children }: { children: ReactNode }) {
	const route = useRoute();
	const [drafts, setDrafts] = useState(savedDrafts);
	const key = conversationKey(route);
	const current = drafts.get(key) ?? EMPTY;
	const draft = current.text;
	const files = current.files;
	const update = useCallback((at: string, change: (draft: Draft) => Draft) => {
		setDrafts((all) => {
			const before = all.get(at) ?? EMPTY;
			const after = change(before);
			if (after.text === before.text && after.files === before.files) return all;
			const next = new Map(all);
			if (!after.text && !after.files.length) next.delete(at);
			else next.set(at, after);
			return next;
		});
	}, []);
	const setDraftAt = useCallback(
		(at: string, action: SetStateAction<string>) =>
			update(at, (before) => ({ ...before, text: typeof action === "function" ? action(before.text) : action })),
		[update],
	);
	// Bound to the conversation shown at render: a late callback (restored text, a failed start) fills its own draft.
	const setDraft = useCallback((action: SetStateAction<string>) => setDraftAt(key, action), [setDraftAt, key]);
	const setFiles = useCallback(
		(action: SetStateAction<PickedFile[]>) =>
			update(key, (before) => ({ ...before, files: typeof action === "function" ? action(before.files) : action })),
		[update, key],
	);
	const moveDraft = useCallback(
		(from: string, to: string) =>
			setDrafts((all) => {
				const moved = all.get(from);
				if (!moved || from === to) return all;
				const there = all.get(to);
				const next = new Map(all);
				next.delete(from);
				next.set(
					to,
					there
						? {
								text: [there.text, moved.text].filter(Boolean).join("\n\n"),
								files: [...there.files, ...moved.files],
							}
						: moved,
				);
				return next;
			}),
		[],
	);
	const [error, setError] = useState<string>();
	const fail = useCallback((failure: unknown) => setError(errorText(failure)), []);
	const [stopped, setStopped] = useState<State["stopped"]>();
	const viewer = useRef(crypto.randomUUID());
	const [replyTo, setReplyTo] = useState<ReplyTarget>();
	const [canReply, setCanReply] = useState(false);
	const [mentionName, setMentionName] = useState("Pi");
	const [composerFocus] = useState(() => new ComposerFocus());
	const input = useRef<DraftInput | null>(null);
	const registerInput = useCallback(
		(element: DraftInput | null) => {
			input.current = element;
			composerFocus.register(element);
		},
		[composerFocus],
	);
	// Whether the person's last press was a touch, for the opens that focus a composer.
	useEffect(() => composerFocus.listen(), [composerFocus]);
	// A reply target is an entry of one conversation: switching conversations drops it.
	// biome-ignore lint/correctness/useExhaustiveDependencies: runs when the conversation changes.
	useEffect(() => setReplyTo(undefined), [key]);
	// The Stop notice belongs to the conversation it was given in, as in Pi Mobile: another conversation clears it.
	// biome-ignore lint/correctness/useExhaustiveDependencies: runs when the conversation changes.
	useEffect(() => setStopped(undefined), [key]);
	// Saved for a reload of the tab; a change of files only (same texts) writes the same again.
	useEffect(() => {
		try {
			if (drafts.size)
				sessionStorage.setItem(
					STORAGE_KEY,
					JSON.stringify(Object.fromEntries([...drafts].map(([at, entry]) => [at, entry.text]))),
				);
			else sessionStorage.removeItem(STORAGE_KEY);
		} catch {}
	}, [drafts]);
	const addFiles = (chosen: File[], at?: { readonly x: number; readonly y: number }) => {
		const large = chosen.find((file) => file.size > 25 * 1024 * 1024);
		if (large) setError(`${large.name} is larger than 25 MB`);
		const picked: PickedFile[] = chosen
			.filter((file) => file.size <= 25 * 1024 * 1024)
			.map((file) => ({
				key: crypto.randomUUID(),
				file,
				...(file.type.startsWith("image/") ? { preview: URL.createObjectURL(file) } : {}),
			}));
		if (!picked.length) return;
		setFiles((current) => [...current, ...picked]);
		// Without a composer on screen the references go at the draft's end.
		if (input.current) input.current.insertFiles(picked, at);
		else setDraft((current) => current + picked.map(pickedReference).join(" "));
	};
	return (
		<Context.Provider
			value={{
				draftKey: key,
				draft,
				setDraft,
				files,
				setFiles,
				setDraftAt,
				moveDraft,
				error,
				setError,
				fail,
				stopped,
				setStopped,
				viewer: viewer.current,
				addFiles,
				replyTo,
				setReplyTo,
				canReply,
				setCanReply,
				mentionName,
				setMentionName,
				focus: composerFocus.focus,
				focusWhenOpen: composerFocus.focusWhenOpen,
				registerInput,
				screenShown: composerFocus.shown,
			}}
		>
			{children}
		</Context.Provider>
	);
}
export function useComposerState(): State {
	const state = useContext(Context);
	if (!state) throw new Error("Missing app composer state");
	return state;
}
