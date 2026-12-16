// Main view: the transcript of the open session with its composer, or the new-session screen; the model commands of
// the command menu (commands.tsx).

import {
	Access,
	BACKGROUND_CONTEXT,
	defineFacet,
	expandComposerText,
	fileReferences,
	grantMode,
	isChordError,
	liveWith,
	plainReferences,
	type Ref,
	renameReferences,
	serveKeyed,
	UI_LINGER,
	whenLive,
} from "@p2/app/v1";
import {
	ALT_KEY,
	BranchFrom,
	buildTranscript,
	ChevronIcon,
	CloseIcon,
	CommandPages,
	Commands,
	type CommandTarget,
	ContextUsage,
	CostPanel,
	closeLayers,
	conversationKey,
	conversationRoute,
	type Detail,
	DownIcon,
	type DraftInput,
	ErrorToast,
	errorText,
	type FileCompletion,
	FileCompletionPopover,
	FillGap,
	FolderIcon,
	forgetSession,
	type Gap,
	type Kept,
	KeyboardKey,
	KeyboardShortcut,
	keep,
	keepSessions,
	keptSizes,
	knownMain,
	ListIcon,
	LockIcon,
	lightTap,
	loadKept,
	locationLabel,
	Menu,
	MenuIcon,
	Messages,
	type ModelChoice,
	MoreIcon,
	modelName,
	moreVerb,
	NEW_SESSION,
	navigate,
	OneShotAgents,
	OpenConversation,
	OpenTerminal,
	OpenWorkspaceFile,
	openCommandPage,
	openLayer,
	openSidebar,
	type PickedFile,
	PiLogo,
	PlusIcon,
	ReplyTo,
	RevealEntry,
	referencedFiles,
	revealEntry,
	revealRequest,
	rowEstimates,
	SendIcon,
	SessionId,
	SessionStats,
	Sheet,
	Slot,
	SlotList,
	Slots,
	StarIcon,
	StopIcon,
	seedSizes,
	ToolActivities,
	ToolActivityContext,
	type Transcript,
	takeReveal,
	thinkingLevels,
	transcriptOf,
	transcriptRows,
	useChatScroll,
	useCommandRouteTarget,
	useComposerState,
	useConnected,
	useFileCompletion,
	useHost,
	useLongPress,
	useNavigation,
	useNewSessionState,
	useObject,
	useOffline,
	useOptimisticCall,
	useOwner,
	usePointerKind,
	useReadable,
	useRegistry,
	useRoute,
	useSelected,
	useShareEnded,
	useSheet,
	useStatus,
	WorkingDirectory,
} from "@p2/app/v1/web";
import {
	type ComponentProps,
	createContext,
	Fragment,
	type ReactNode,
	useCallback,
	useContext,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
	useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import { Drafts } from "../drafts/contract.ts";
import { Envs } from "../envs/contract.ts";
import { DirectoryPicker, directoryPickerLayer } from "../envs/contract.web.tsx";
import { Models } from "../models/contract.ts";
import type { ResourceSnapshot } from "../models/resources.ts";
import { SESSIONS_OWNER, type Session, Sessions } from "../sessions/contract.ts";
import { PiDots } from "../sessions/contract.web.tsx";
import { SessionMetrics, SessionStatus, WorkerControl } from "../status/contract.ts";
import { type Child, conversationLocation, SubagentControl, Subagents } from "../subagents/contract.ts";
import { openMain } from "../subagents/contract.web.ts";
import { SessionTree } from "../tree/contract.ts";
import { configure, MODEL_COMMANDS, MODEL_PAGES } from "./commands.tsx";
import { CHAT_PARTICIPANT, Chat, ChatCosts, conversationTargetId, TranscriptEntries } from "./contract.ts";
import { DraftEditor } from "./draft-editor.tsx";
import { isDefaultChoice, newSessionChoice, thinkingLevelOf } from "./model-choice.ts";
import { useModelScreen } from "./model-screens.ts";
import { type Outgoing, outboxOf } from "./outbox.ts";
import { sessionStart } from "./session-start.ts";

/** An upload the server answered with an error status. */
class UploadError extends Error {
	readonly status: number;
	constructor(message: string, status: number) {
		super(message);
		this.status = status;
	}
}

/** Uploads a file to the session (the files plugin's route); returns its upload ID. */
async function upload(session: string, file: File): Promise<string> {
	const query = new URLSearchParams({ session, name: file.name });
	const response = await fetch(`/upload?${query}`, { method: "POST", body: file, credentials: "same-origin" });
	const result = (await response.json().catch(() => ({}))) as { id?: string; error?: string };
	if (!response.ok || !result.id)
		throw new UploadError(`Upload of ${file.name} failed: ${result.error ?? response.status}`, response.status);
	return result.id;
}

/**
 * Whether a failed send refuses the message for good: not allowed, invalid (a template that does not exist), an upload
 * the server rejects. Anything else (the connection, a restarting worker) is retried by the outbox.
 */
function refused(error: unknown): boolean {
	if (error instanceof UploadError) return error.status >= 400 && error.status < 500;
	return isChordError(error) && ["forbidden", "invalid", "contract_mismatch", "upgrade_required"].includes(error.code);
}

/** The owner on an outgoing message before the transcript has shown one of theirs (the default owner name). */
const OWNER_AUTHOR = { kind: "owner", id: "owner", name: "Owner" } as const;

/** A session without subagents: one value, so a chat reading its session's subagents sees no change. */
const NO_AGENTS: readonly Child[] = [];

/** A message sent from here as the transcript will show it, until the server shows it (outbox.ts). */
function outgoingItem(id: string, text: string, author: Outgoing["item"]["author"]): Outgoing["item"] {
	return {
		type: "user",
		key: `outgoing-${id}`,
		text,
		images: [],
		// Its files show where their references are.
		files: [],
		...(author ? { author } : {}),
	};
}

/** A transcript of only messages sent from here: what shows before the server has the conversation (a new session). */
const outgoingTranscript = (messages: readonly Outgoing[]): Transcript => ({
	items: messages.map((message) => message.item),
	earlier: false,
	busy: false,
	working: false,
	compactions: [],
	queued: [],
	agent: {},
});

/** Picked files: pills in the draft where their references are; the attach button and pasted images add more. */
type Attaching = {
	readonly files: readonly PickedFile[];
	readonly add: (files: File[]) => void;
};

/**
 * The images a paste attaches, or none to leave the paste to the textarea. Plain text wins: Office apps put a rendered
 * picture of the copied cells beside the text, and Chrome on macOS pastes a Finder file as its icon beside its name.
 */
function pastedImages(data: DataTransfer): File[] {
	if (data.getData("text/plain") !== "") return [];
	return [...data.items]
		.filter((item) => item.kind === "file" && item.type.startsWith("image/"))
		.map((item) => item.getAsFile())
		.filter((file) => file !== null)
		.map((file) =>
			// The server infers an upload's image type from its extension; a nameless paste gets one from its type.
			/\.[a-z0-9]+$/i.test(file.name)
				? file
				: new File([file], `pasted-image.${file.type.slice(6).replace("jpeg", "jpg")}`, { type: file.type }),
		);
}

/** The composer's attachments from its state. */
const attachingOf = ({ files, addFiles }: ReturnType<typeof useComposerState>): Attaching => ({
	files,
	add: addFiles,
});

/**
 * The page-wide objects the conversation screens read, held once by `Main`: a screen is keyed by its conversation, so
 * holding them in it would hold them anew, and receive their whole state again, at every switch.
 */
type PageObjects = {
	readonly sessions: Ref<typeof Sessions> | undefined;
	readonly access: Ref<typeof Access> | undefined;
	readonly subagents: Ref<typeof Subagents> | undefined;
	readonly status: Ref<typeof SessionStatus> | undefined;
	/** The owner's only. */
	readonly models: Ref<typeof Models> | undefined;
	/** The owner's only. */
	readonly envs: Ref<typeof Envs> | undefined;
};

const PageObjectsContext = createContext<PageObjects | undefined>(undefined);

function usePageObjects(): PageObjects {
	const objects = useContext(PageObjectsContext);
	if (objects === undefined) throw new Error("usePageObjects outside Main");
	return objects;
}

/**
 * The owner's model catalog and settings, with the default model as just chosen: `setDefault` shows the choice as the
 * default at once (the picker's mark) and rolls back if the server refuses it.
 */
function useModelResources(fail: (error: unknown) => void) {
	const { models } = usePageObjects();
	const [resources, guess] = useOptimisticCall(
		useReadable(models?.resources),
		(snapshot, choice: ModelChoice) =>
			snapshot && {
				...snapshot,
				settings: { ...snapshot.settings, defaultModel: choice.model, thinkingLevel: choice.thinkingLevel },
			},
		fail,
	);
	const setDefault = (choice: ModelChoice) => {
		if (models)
			guess(choice, () =>
				models.setDefault({ ...choice.model, thinkingLevel: choice.thinkingLevel }, BACKGROUND_CONTEXT),
			);
	};
	return [resources, setDefault] as const;
}

/** Where this device remembers settings.json's `detail` (the owner's), for the moment before the settings arrive. */
const DETAIL_KEY = "p2-detail";
const detailOf = (value: unknown): Detail | undefined =>
	value === 1 || value === 2 || value === 3 || value === 4 ? value : undefined;

/**
 * settings.json's `detail` (undefined: the default): from the owner's settings once they arrive, and until then (each
 * chat holds them anew, a page loads) as this device last saw it, so a chat opens laid out as it will stay instead of
 * regrouping its turns a moment later.
 */
function useDetail(resources: ResourceSnapshot | undefined): Detail | undefined {
	// null: the settings arrived and name no level (the default).
	const known = resources ? (detailOf(resources.settings.detail) ?? null) : undefined;
	useEffect(() => {
		if (known === undefined) return;
		try {
			localStorage.setItem(DETAIL_KEY, known === null ? "" : String(known));
		} catch {
			// Storage unavailable (private mode): only this page's later chats lose it.
		}
	}, [known]);
	if (known !== undefined) return known ?? undefined;
	try {
		return detailOf(Number(localStorage.getItem(DETAIL_KEY)));
	} catch {
		return undefined;
	}
}

/**
 * The footer's model links: the model and the thinking level open the command menu's pages for `target` (what the
 * screen shows), and while the two are not the default for new sessions a star saves them as the default. Without a
 * target (a read-only screen) or before the catalog arrived the links are disabled.
 */
function ModelControls({
	resources,
	choice,
	target,
	onDefault,
}: {
	resources: ResourceSnapshot | undefined;
	choice: ModelChoice | undefined;
	target: CommandTarget | undefined;
	onDefault: (choice: ModelChoice) => void;
}) {
	const name = choice ? modelName(resources, choice.model) : "Choose model";
	// A model without adjustable thinking has no thinking link.
	const level = choice && thinkingLevels(resources, choice.model).length > 1 ? choice.thinkingLevel : undefined;
	const disabled = !resources || !target;
	const described = `${name}${level ? ` · ${level}` : ""}`;
	return (
		<span className="model-controls">
			<button
				type="button"
				className="model-control footer-action"
				aria-label="Model"
				title={name}
				onClick={() => openCommandPage("models", target)}
				disabled={disabled}
			>
				{name}
			</button>
			{level && (
				<>
					<span className="model-separator" aria-hidden="true">
						·
					</span>
					<button
						type="button"
						className="thinking-control footer-action"
						aria-label="Thinking level"
						title={`Thinking: ${level}`}
						onClick={() => openCommandPage("thinking", target)}
						disabled={disabled}
					>
						{level}
					</button>
				</>
			)}
			{!disabled && choice && !isDefaultChoice(resources, choice) && (
				<button
					type="button"
					className="default-control"
					aria-label="Make default for new sessions"
					title={`Make ${described} the default for new sessions`}
					onClick={() => onDefault(choice)}
				>
					<StarIcon size={13} />
				</button>
			)}
		</span>
	);
}

/** One way to send the composer's message: its menu label and what it does. */
type SendChoice = { readonly label: string; readonly run: () => void };

/**
 * The draft's editor (text with file pills) with send, stop and attachments. Enter (with a fine pointer) and a tap on Send do `send`; Alt+Enter does
 * `alternate` (while a run is busy: a follow-up instead of steering; idle: the message in a new branch). Where there is
 * an alternate, Send also opens a menu of both: a long press (touch), a right-click, the Menu key or Shift+F10,
 * or ArrowUp while it has focus (Elanor's menu). Escape stops a busy run.
 */
function Composer({
	busy,
	disabled,
	send,
	alternate,
	onStop,
	attaching,
	replying,
	completion,
	inputRef,
	children,
}: {
	busy: boolean;
	disabled: boolean;
	send: SendChoice;
	/** The other way to send, if there is one here. */
	alternate?: SendChoice;
	onStop?: () => void;
	attaching?: Attaching;
	/** The message being answered, shown above the text with a way to drop the reply. */
	replying?: { name: string; onCancel: () => void };
	/** `@` and Tab file completion (p2 addition, src/web/file-completion.tsx); only where a session exists. */
	completion?: FileCompletion;
	inputRef?: React.RefObject<DraftInput | null>;
	children?: React.ReactNode;
}) {
	// The draft straight from the app's composer state, not through the screen's dock content: that arrives a layout
	// effect after a keystroke, so the input rendered the previous text first, which put the caret at the end on every
	// keystroke and broke a phone keyboard's composition (its first tap on Send only closed the keyboard).
	const { draftKey, draft, setDraft, registerInput, files } = useComposerState();
	// Files travel as references in the text, so a draft with only pills has text too.
	const content = draft.trim() !== "";
	const [choosing, setChoosing] = useState(false);
	const choices = alternate && content && !disabled ? [send, alternate] : undefined;
	const offered = choices !== undefined;
	// The menu closes when its choices go (sent, no way to branch now).
	useEffect(() => {
		if (!offered) setChoosing(false);
	}, [offered]);
	const sendButton = useRef<HTMLButtonElement>(null);
	const press = useLongPress(() => {
		if (offered) setChoosing(true);
	});
	const pointer = usePointerKind();
	// Opened from the keyboard or a mouse, the menu's first item takes the focus (no trigger tells Elanor's menu how it
	// opened); a touch leaves it on the menu.
	const popup = useRef<HTMLDivElement>(null);
	const focusFirst = useRef(false);
	const openFromKeys = () => {
		focusFirst.current = true;
		setChoosing(true);
	};
	return (
		<form
			className="composer"
			onPointerDown={keepComposerFocus}
			onSubmit={(event) => {
				event.preventDefault();
				// A form in a sheet a composer control opened (chat-mode's name) is a React child: its submit bubbles here.
				if (event.target === event.currentTarget) send.run();
			}}
		>
			{replying && (
				<div className="replying">
					<span>
						Replying to <strong>{replying.name}</strong>
					</span>
					<button type="button" aria-label="Cancel reply" onClick={replying.onCancel}>
						<CloseIcon />
					</button>
				</div>
			)}
			{completion && <FileCompletionPopover completion={completion} />}
			<DraftEditor
				scope={draftKey}
				draft={draft}
				setDraft={setDraft}
				files={files}
				register={registerInput}
				{...(inputRef ? { inputRef } : {})}
				placeholder={busy ? "Steer the current run…" : "Message Pi…"}
				onEdit={() => completion?.update()}
				onPaste={(event) => {
					if (!attaching) return;
					const images = pastedImages(event.clipboardData);
					if (!images.length) return;
					event.preventDefault();
					attaching.add(images);
				}}
				onFocus={() => completion?.onFocus()}
				onBlur={() => completion?.onBlur()}
				onCompositionStart={() => completion?.onCompositionStart()}
				onCompositionEnd={() => completion?.onCompositionEnd()}
				onKeyDown={(event) => {
					// An open completion popover owns Enter, Tab, the arrows and Escape (section 8.4).
					if (completion?.onKeyDown(event)) return;
					if (event.key === "Escape" && busy && onStop) {
						event.preventDefault();
						onStop();
						return;
					}
					if (event.key === "Enter" && !event.shiftKey && window.matchMedia("(pointer: fine)").matches) {
						event.preventDefault();
						// Without another way here (a guest, a subagent), Alt+Enter sends as Enter does.
						(event.altKey && alternate && !disabled ? alternate : send).run();
					}
				}}
			/>
			<div className="composer-bar">
				{attaching && (
					<label className="round attach" aria-label="Attach files" title="Attach files">
						<PlusIcon />
						<input
							type="file"
							multiple
							hidden
							onChange={(event) => {
								attaching.add([...(event.target.files ?? [])]);
								event.target.value = "";
							}}
						/>
					</label>
				)}
				{children}
				<span className="spacer" />
				{busy && onStop && (
					<button type="button" className="round stop" aria-label="Stop" onClick={onStop}>
						<StopIcon />
					</button>
				)}
				{choices && (
					// Elanor's menu, opened by Send's own gestures (a trigger would open on the click that sends). It takes the
					// focus and gives it back when it closes.
					<Menu.Root
						open={choosing}
						onOpenChange={setChoosing}
						onOpenChangeComplete={(open) => {
							if (open && focusFirst.current)
								popup.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus();
							focusFirst.current = false;
						}}
						modal={false}
					>
						<Menu.Portal>
							<Menu.Positioner className="send-menu" anchor={sendButton} side="top" align="end" sideOffset={4}>
								<Menu.Popup ref={popup} className="send-options" aria-label="Ways to send">
									{choices.map((choice, index) => (
										<Menu.Item
											key={choice.label}
											onClick={choice.run}
											// A touch-only device sends with the button, never with Enter (onKeyDown above).
											endAdornment={
												pointer !== "touch" && (
													<KeyboardShortcut>
														{index === 0 ? (
															<KeyboardKey>Enter</KeyboardKey>
														) : (
															<>
																<KeyboardKey>{ALT_KEY}</KeyboardKey>+<KeyboardKey>Enter</KeyboardKey>
															</>
														)}
													</KeyboardShortcut>
												)
											}
										>
											{choice.label}
										</Menu.Item>
									))}
								</Menu.Popup>
							</Menu.Positioner>
						</Menu.Portal>
					</Menu.Root>
				)}
				{(!busy || content) && (
					<button
						ref={sendButton}
						type="submit"
						className="round send"
						aria-label="Send"
						title={choices ? `${send.label} (${moreVerb(pointer)} for more)` : send.label}
						disabled={!content || disabled}
						{...(choices ? { "aria-haspopup": "menu" as const, "aria-expanded": choosing } : {})}
						{...press.handlers}
						onContextMenu={(event) => {
							if (!choices) return;
							event.preventDefault();
							// Android's long press fires this too: the press opens the list once, and its touch makes no click.
							if (press.touching()) press.fire();
							else openFromKeys();
						}}
						onKeyDown={(event) => {
							if (!choices || event.key !== "ArrowUp") return;
							event.preventDefault();
							openFromKeys();
						}}
					>
						<SendIcon />
					</button>
				)}
			</div>
		</form>
	);
}

/**
 * Keeps the focus in the composer's textarea when anything in the composer but a text field is pressed: Send and Stop,
 * and the space around them. A press that blurs the textarea closes a phone's keyboard and the page grows back under
 * the finger: a thumb landing a few pixels beside Send (the composer's padding, the bar's gaps) only closed the
 * keyboard, and the second tap sent. The click still fires.
 */
function keepComposerFocus(event: React.PointerEvent<HTMLFormElement>): void {
	// Pointer events target elements, never text nodes.
	const target = event.target as Element;
	// Presses in a sheet a composer control opened (a portal) bubble here in React; they are not in the composer.
	if (!event.currentTarget.contains(target) || target.closest("textarea, input, select, [contenteditable]")) return;
	event.preventDefault();
}

/** The composer's settings from the screen in the frame; the frame owns its textarea (`Frame.composer`). */
type ComposerProps = Omit<Parameters<typeof Composer>[0], "inputRef">;

/**
 * What the chat's dock shows for the screen in the frame: a bar above (a subagent's), and the composer's place with the
 * scroll-down button, holding either a bar (read-only, unavailable, connecting) or the queued inputs, the composer
 * and its footer. Absent: nothing below the bar above (a one-shot agent's view).
 */
type DockContent = {
	/** The screen's key (`conversationKey`): an open's focus request goes to the composer of its own screen. */
	readonly screen: string;
	readonly above?: ReactNode;
	readonly composer?: { readonly toBottom?: ReactNode } & (
		| { readonly kind: "bar"; readonly bar: ReactNode }
		| {
				readonly kind: "composer";
				readonly queued?: ReactNode;
				readonly props: ComposerProps;
				readonly footer: ReactNode;
		  }
	);
};

/** The dock's content, set by the screen in the frame after each of its renders. */
class DockContents {
	#content: DockContent | undefined;
	readonly #listeners = new Set<() => void>();
	subscribe = (listener: () => void): (() => void) => {
		this.#listeners.add(listener);
		return () => this.#listeners.delete(listener);
	};
	snapshot = (): DockContent | undefined => this.#content;
	set(content: DockContent | undefined): void {
		this.#content = content;
		for (const listener of [...this.#listeners]) listener();
	}
}

/**
 * The chat's frame (`Main`), kept while screens change (the new-session screen, a conversation, another one): the
 * place of a screen's transcript in `.chat`, the dock floating over the transcript's bottom, what the dock shows, and
 * the composer's textarea. There is one composer: opening the session a new session's first message started keeps it,
 * with its focus (and a phone's keyboard) and what was typed meanwhile.
 */
type Frame = {
	readonly view: HTMLDivElement | null;
	readonly dock: HTMLDivElement | null;
	readonly contents: DockContents;
	readonly composer: React.RefObject<DraftInput | null>;
};
const ChatFrame = createContext<Frame | undefined>(undefined);

/**
 * A screen in the chat's frame: `dock` is what the dock shows while it does, and `room` (its transcript's
 * `useChatScroll().dock`) keeps room for the dock. Returns where the transcript goes.
 */
function useChatScreen(
	dock: DockContent | undefined,
	room?: (dock: HTMLDivElement) => (() => void) | undefined,
): (transcript: ReactNode) => ReactNode {
	const { view, dock: docked, contents } = useFrame();
	// After the transcript's scroller is attached: it is rendered into `view`, a child of this screen.
	useLayoutEffect(() => (view && docked && room ? room(docked) : undefined), [view, docked, room]);
	useLayoutEffect(() => contents.set(dock));
	// The next screen sets its own in the same commit, after this cleanup: the dock never shows nothing in between.
	useLayoutEffect(() => () => contents.set(undefined), [contents]);
	return (transcript) => (view ? createPortal(transcript, view) : null);
}

/** The chat's frame, for a screen in it. */
function useFrame(): Frame {
	const frame = useContext(ChatFrame);
	if (!frame) throw new Error("Missing the chat frame");
	return frame;
}

/** The dock: what the screen in the frame says, around the one composer. */
function Dock({ frame, dockRef }: { frame: Frame; dockRef: (element: HTMLDivElement | null) => void }) {
	const content = useSyncExternalStore(frame.contents.subscribe, frame.contents.snapshot);
	const composer = content?.composer;
	const { screenShown } = useComposerState();
	// After the commit that put the screen's composer, or none, in place: the textarea is the one this screen shows.
	useLayoutEffect(() => screenShown(content?.screen), [content, screenShown]);
	// A list page replaces the chat: no chat screen shows, so opening the one shown before waits for it again.
	useLayoutEffect(() => () => screenShown(undefined), [screenShown]);
	return (
		<div className="dock" ref={dockRef}>
			{content?.above}
			{composer && (
				<div className="composer-wrap">
					{composer.toBottom}
					{composer.kind === "bar" ? (
						composer.bar
					) : (
						<>
							{composer.queued}
							<Composer {...composer.props} inputRef={frame.composer} />
							{composer.footer}
						</>
					)}
				</div>
			)}
		</div>
	);
}

function TopBar({
	session,
	child,
	owner = false,
	moving = false,
	onAgentOptions,
}: {
	session?: Session;
	child?: Child;
	owner?: boolean;
	/** The session is being moved (a relocation job runs). */
	moving?: boolean;
	/** Opens the viewed subagent's sheet (its actions), as the main conversation's dots open the Session sheet. */
	onAgentOptions?: () => void;
}) {
	const offline = useOffline();
	// Only the owner reads environments (`PageObjects.envs`): guests see the location without the sandbox lock.
	const objects = usePageObjects();
	const envs = useReadable(objects.envs?.envs);
	const sandboxed = envs?.find((env) => env.name === session?.env)?.config.type === "gondolin";
	const lock = sandboxed && (
		<span className="title-lock">
			<LockIcon size={11} />
		</span>
	);
	return (
		<header className="topbar">
			<button type="button" className="icon-button menu sidebar-open" onClick={openSidebar} aria-label="Sessions">
				<MenuIcon />
				<Slot name="menu-badge" />
			</button>
			<SlotList prefix="topbar-start" />
			<div className="title">
				{child ? (
					<>
						<h1>
							<span className="sub-tag">{child.kind === "agent" ? "agent" : "subagent"}</span> {child.name}
						</h1>
						<button type="button" className="crumb" onClick={() => session && openMain(session.id, session.main)}>
							← {session?.title}
						</button>
					</>
				) : (
					<>
						<h1>{session?.title ?? "New session"}</h1>
						{session &&
							(owner ? (
								<button
									type="button"
									className="title-cwd"
									onClick={() => openLayer(directoryPickerLayer(session.env ?? null, session.cwd))}
									{...(sandboxed ? { title: `Sandbox ${session.env}: tools run in its VM` } : {})}
								>
									{moving ? (
										"Moving…"
									) : (
										<>
											{lock}
											{locationLabel(session.env, session.cwd)}
										</>
									)}
								</button>
							) : (
								<p>{locationLabel(session.env, session.cwd)}</p>
							))}
					</>
				)}
			</div>
			{offline && <span className="offline">Offline</span>}
			<Slot name="view-actions" />
			<Slot name="artifact-actions" />
			<Slot name="tree-actions" />
			<Slot name="terminal-actions" />
			<Slot name="workspace-actions" />
			<Slot name="session-options" />
			{onAgentOptions && (
				<button type="button" className="icon-button" aria-label="Subagent options" onClick={onAgentOptions}>
					<MoreIcon />
				</button>
			)}
			<Slot name="session-actions" />
		</header>
	);
}

/** The viewed conversation's transcript (see `TranscriptStore`), and its store. */
function useTranscriptPages(key: string, chat: Ref<typeof Chat> | undefined) {
	const host = useHost();
	const store = chat
		? transcriptOf(host, key, { view: chat.view, entries: (query) => chat.entries(query, BACKGROUND_CONTEXT) })
		: undefined;
	const subscribe = useCallback((onChange: () => void) => store?.subscribe(onChange) ?? (() => {}), [store]);
	const read = useCallback(() => store?.value, [store]);
	return [useSyncExternalStore(subscribe, read, read), store] as const;
}

/**
 * What this device kept of conversation `key` (conversation-cache.ts), once loaded; only for the owner. Its measured row
 * heights seed the transcript's, so the kept transcript opens where it was laid out.
 */
function useKept(key: string, owner: boolean): Kept | undefined {
	const [kept, setKept] = useState<{ key: string; value: Kept | undefined }>();
	useEffect(() => {
		if (!owner) return;
		let current = true;
		void loadKept(key).then((value) => {
			if (!current) return;
			if (value) seedSizes(key, value.sizes);
			setKept({ key, value });
		});
		return () => {
			current = false;
		};
	}, [key, owner]);
	return kept?.key === key ? kept.value : undefined;
}

/** Joins restored texts and the current draft into one draft, skipping empty parts. */
const joinDraft = (...parts: readonly string[]): string => parts.filter((part) => part.trim()).join("\n\n");

/**
 * Inputs of this author withdrawn by someone else (Stop, a queue edit) come back into the composer. Each is
 * claimed once, so only one of the author's tabs gets it.
 */
function useRestoredDrafts(
	sessionId: string,
	conversationId: number,
	participant: boolean,
	restore: (texts: readonly string[]) => void,
): void {
	const drafts = useObject(Drafts, participant ? { session: sessionId, conversation: conversationId } : undefined);
	const pending = useReadable(drafts?.drafts);
	useEffect(() => {
		if (!drafts || !pending?.length) return;
		drafts
			.claim({ ids: pending.map((item) => item.id) }, BACKGROUND_CONTEXT)
			.then(({ texts }) => restore(texts))
			.catch(() => {});
	}, [drafts, pending, restore]);
}

/**
 * What the command menu acts on while a conversation shows: a subagent's conversation, else the session while its own
 * conversation shows; nothing for a one-shot agent (read-only) or before the session and its subagents are known.
 */
function viewTarget(
	session: Session | undefined,
	conversation: number,
	child: Child | undefined,
): CommandTarget | undefined {
	if (!session || child?.kind === "agent") return undefined;
	if (child)
		return {
			type: "conversation",
			id: conversationTargetId(session.id, conversation),
			kind: "Conversation",
			label: child.name,
		};
	return session.main === conversation
		? { type: "session", id: session.id, kind: "Session", label: session.title }
		: undefined;
}

/**
 * The bar above the main conversation's composer while the session's subagents or one-shot agents run: pi's dots and
 * their names, each opening its conversation. The main conversation idle shows no wheel, so this says work goes on.
 */
function RunningAgents({ agents, onOpen }: { agents: readonly Child[]; onOpen: (conversation: number) => void }) {
	return (
		<div className="composer-wrap subagent-wrap">
			<div className="subagent-bar running-agents">
				<PiDots />
				<span className="running-agents-names">
					{agents.length > 1 ? `${agents.length} agents running: ` : "Running: "}
					{agents.map((agent, index) => (
						<Fragment key={agent.conversationId}>
							{index > 0 && ", "}
							<button type="button" className="running-agent" onClick={() => onOpen(agent.conversationId)}>
								{agent.name}
							</button>
						</Fragment>
					))}
				</span>
			</div>
		</div>
	);
}

/**
 * Forgets what this device kept of sessions the server no longer has (deleted elsewhere), once the listed sessions
 * change. Apart from the chat, which reads its own session's entry only (`useSelected`).
 */
function KeptSessions() {
	const listed = useReadable(liveWith(usePageObjects().sessions, "sessions")?.sessions);
	const kept = useRef<ReadonlySet<string>>(new Set());
	useEffect(() => {
		if (!listed) return;
		const ids = new Set(listed.map((entry) => entry.id));
		// Most changes are a session's activity: the same sessions, nothing to forget.
		if (ids.size === kept.current.size && [...ids].every((id) => kept.current.has(id))) return;
		kept.current = ids;
		void keepSessions(ids);
	}, [listed]);
	return null;
}

/** The directory picker of the chat's location: recent folders from the listed sessions, read only while it shows. */
function SessionsDirectoryPicker(props: Omit<ComponentProps<typeof DirectoryPicker>, "sessions">) {
	const listed = useReadable(liveWith(usePageObjects().sessions, "sessions")?.sessions);
	return <DirectoryPicker {...props} sessions={listed} />;
}

function SessionChat({ sessionId, conversationId }: { sessionId: string; conversationId: number }) {
	const nav = useNavigation();
	const openConversation = useCallback(
		(conversation: number) => {
			void nav.push(conversationRoute(nav.route, sessionId, conversation));
		},
		[nav, sessionId],
	);
	const openWorkspaceFile = useCallback(
		(path: string, line?: number) => {
			const current = nav.route;
			void nav.push({
				...current,
				workspace: {
					...(current.workspace ?? { tab: "files", directory: "" }),
					file: { path, view: "file", line },
				},
			});
		},
		[nav],
	);
	// The terminal panel where it is open (the workspace's tab), else below the chat.
	const openTerminal = useCallback(
		(terminalId: string) => {
			const current = nav.route;
			void nav.push(
				current.workspace?.tab === "terminal"
					? { ...current, workspace: { ...current.workspace, terminal: terminalId, startTerminal: undefined } }
					: { ...current, terminal: terminalId, startTerminal: undefined },
			);
		},
		[nav],
	);
	const connected = useConnected();
	const host = useHost();
	const objects = usePageObjects();
	// The catalog as the owner or a guest sees it (`worker` is a session worker's).
	const sessions = liveWith(objects.sessions, "sessions");
	// This session's entry only (null: not listed): a change of another session's leaves the chat alone. Many subagents
	// working change the list, the subagents and the statuses several times a second.
	const listedHere = useSelected(sessions?.sessions, (list) => list.find((entry) => entry.id === sessionId) ?? null);
	const session = listedHere ?? undefined;
	// A session archived or removed elsewhere while viewed: the new-session screen replaces it, and the toast says why
	// (Pi Mobile's attach errors). Archiving from this view navigates first, so it never shows here.
	const { setError: toast } = useComposerState();
	useEffect(() => {
		const current = nav.route;
		if (listedHere !== undefined && (!session || session.archivedAt !== null) && current.session === sessionId) {
			// What this device kept of a session the server no longer has goes with it (an archived one stays).
			if (!session) void forgetSession(sessionId);
			toast(session ? "Session is archived" : "Session not found");
			void nav.replace(NEW_SESSION, current);
		}
	}, [listedHere, session, nav, sessionId, toast]);
	// Who this browser is, as the server last said: kept while reconnecting (`useOwner`), so the composer stays.
	const { access } = objects;
	const liveGrant = useReadable(liveWith(access, "grant")?.grant);
	const owner = useOwner();
	const lastGrant = useRef(liveGrant);
	// Taken while the object is live, a removed grant (null) included.
	if (useStatus(access) === "live") lastGrant.current = liveGrant;
	const grant = owner ? undefined : lastGrant.current;
	const { fail } = useComposerState();
	const [resources, setDefault] = useModelResources(fail);
	const subagents = liveWith(objects.subagents, "children");
	// This session's subagents (empty: none; undefined: not known yet).
	const agents = useSelected(subagents?.children, (children) => children[sessionId] ?? NO_AGENTS);
	const child = agents?.find((entry) => entry.conversationId === conversationId);
	// A code mode script's one-shot agent: read-only, opened from the script's tool card.
	const oneShot = child?.kind === "agent";
	const target = viewTarget(session, conversationId, child);
	useCommandRouteTarget(target);
	// Where the viewed conversation works: a subagent may have its own location (e.g. a git worktree, or another machine).
	const viewLocation = conversationLocation(session, child);
	const viewCwd = viewLocation?.cwd;
	// The same map while the one-shot agents stay: their tool cards read it (a context), the other subagents change.
	const madeOneShots = useRef<ReadonlyMap<string, number>>(new Map());
	const oneShots = useMemo(() => {
		const made = new Map(
			(agents ?? []).flatMap((agent) =>
				agent.kind === "agent" && agent.callId ? [[agent.callId, agent.conversationId] as const] : [],
			),
		);
		const before = madeOneShots.current;
		if (made.size === before.size && [...made].every(([call, conversation]) => before.get(call) === conversation))
			return before;
		madeOneShots.current = made;
		return made;
	}, [agents]);
	// Only subagents and the main conversation are shown: an earlier `/tree` branch (another device switched, or a link
	// from before) and unknown conversations open the main one.
	const main = session?.main;
	useEffect(() => {
		const current = nav.route;
		if (
			agents &&
			main !== undefined &&
			conversationId !== main &&
			!child &&
			current.session === sessionId &&
			current.conversation === conversationId
		)
			void nav.replace(conversationRoute(current, sessionId, main), current);
	}, [agents, child, conversationId, main, nav, sessionId]);
	const workers = liveWith(objects.status, "statuses");
	const worker = useSelected(workers?.statuses, (statuses) => statuses[sessionId]);
	const workerError = worker?.error;
	// The session's other agents that run while its main conversation shows (the main one's own work is in its transcript).
	const busyAgents = worker?.busy;
	const runningAgents = useMemo(
		() =>
			main === conversationId && busyAgents?.length
				? (agents ?? []).filter((agent) => busyAgents.includes(agent.conversationId))
				: [],
		[main, conversationId, busyAgents, agents],
	);
	const [activationError, setActivationError] = useState<string>();
	const failure = workerError ?? activationError;
	// A rejected reference is released rather than repeatedly asking a broken worker to start. Chat lingers
	// (`CLIENT_LINGER`): switching to a subagent and back finds this conversation still held, its pages still loaded.
	const chat = useObject(Chat, failure ? undefined : { session: sessionId, conversation: conversationId });
	useEffect(() => {
		let current = true;
		void (chat ? whenLive(chat) : Promise.resolve()).catch((reason: unknown) => {
			if (current) setActivationError(errorText(reason));
		});
		return () => {
			current = false;
		};
	}, [chat]);
	const control = useObject(WorkerControl, owner ? { session: sessionId } : undefined);
	const [retrying, setRetrying] = useState(false);
	const retry = async (): Promise<void> => {
		if (!control || retrying) return;
		setRetrying(true);
		try {
			await control.restart(BACKGROUND_CONTEXT);
			setActivationError(undefined);
		} catch (reason) {
			setActivationError(errorText(reason));
		} finally {
			setRetrying(false);
		}
	};
	const status = useStatus(chat);
	const liveView = useReadable(chat?.view);
	// The conversation as kept on this device (the owner's; conversation-cache.ts): shown until the live view arrives.
	const cacheKey = `${sessionId}#${conversationId}`;
	const kept = useKept(cacheKey, owner);
	// The window as the server or this device has it (its newest entries); the transcript holds more (`pages`).
	const view = liveView ?? kept?.view;
	// The members only a participant has (send, stop, queue edits, configure).
	const writer = liveWith(chat, ...CHAT_PARTICIPANT);
	const participant = writer !== undefined;
	// Who may write decides what shows (as Pi Mobile's `canWrite`), not whether the chat object is live yet: during a
	// load, a cold start or a reconnect the composer stays and only Send waits.
	const canWrite = owner || grantMode(grant, sessionId) === "full";
	// Held with the view, not once the subagent list names the child: Archive works right after load.
	const subagentControl = useObject(SubagentControl, canWrite ? { session: sessionId } : undefined);
	// The sheet's Archive and Restore flip at the tap.
	const [archived, archive] = useOptimisticCall(child?.archived ?? false, (_, next: boolean) => next, fail);
	const composer = useComposerState();
	const {
		draft,
		setDraft,
		setDraftAt,
		setError,
		files,
		setFiles,
		viewer,
		stopped,
		setStopped,
		replyTo,
		setReplyTo,
		canReply,
		mentionName,
		focus,
	} = composer;
	// `/tree` from a message (docs/tree.md): the owner, in the main conversation. A reference of its own, as the switch
	// reaches the session row (whose `main` moves this view) before its result; a user message's text fills the composer.
	const branchFrom = useCallback(
		(entry: number) => {
			// The reader may open another screen meanwhile: the switch then leaves the route alone.
			const from = nav.route;
			const held = host.hold(SessionTree, { session: sessionId }, BACKGROUND_CONTEXT);
			whenLive(held)
				.then(() => {
					const tree = liveWith(held);
					if (!tree) throw new Error("Only the owner branches the session");
					return tree.navigate({ entry }, BACKGROUND_CONTEXT);
				})
				.then(({ conversation, text }) => {
					if (text !== null) setDraftAt(conversationKey({ session: sessionId, conversation }), text);
					void nav.replace(conversationRoute(from, sessionId, conversation), from);
				})
				.catch((reason: unknown) => setError(errorText(reason)))
				.finally(() => held.release());
		},
		[host, nav, sessionId, setDraftAt, setError],
	);
	const canBranch = owner && conversationId === session?.main;
	// Replies exist while a plugin allows them here (chat-mode, in chat mode); the reply action fills the composer.
	const startReply = useCallback(
		(target: { entryId: number; name: string }) => {
			setReplyTo(target);
			focus();
		},
		[setReplyTo, focus],
	);
	// Kept while reconnecting, as the composer is (`canWrite`).
	const replying = canWrite && canReply ? replyTo : undefined;
	// `@`/Tab file completion for participants; in chat mode (`canReply`) the agent's mention (`@pi`) is offered first.
	const { composer: composerRef } = useFrame();
	const fileCompletion = useFileCompletion(
		composerRef,
		setDraft,
		canWrite ? { session: sessionId, conversation: conversationId } : undefined,
		{ mention: canReply ? mentionName : undefined },
	);
	const metrics = useObject(SessionMetrics, { session: sessionId, viewer });
	const clients = useReadable(metrics?.clients) ?? 0;
	const usage = useReadable(metrics?.usage) ?? undefined;
	const cwdSheet = useSheet("cwd");
	const costSheet = useSheet("cost");
	const agentSheet = useSheet("subagent");
	/**
	 * Restored text goes into the composer, which takes the focus, as in Pi Mobile; sending it again is a new message
	 * (each send has its own request ID). Stop and others' withdrawals put it before the draft, a queue edit after.
	 */
	const restore = useCallback(
		(texts: readonly string[], after = false) => {
			if (!texts.length) return;
			setDraft((current) => (after ? joinDraft(current, ...texts) : joinDraft(...texts, current)));
			focus();
		},
		[setDraft, focus],
	);
	// Who may write is known before the chat object is live (`canWrite`): drafts hold at once.
	useRestoredDrafts(sessionId, conversationId, canWrite, restore);
	const [pages, transcriptStore] = useTranscriptPages(cacheKey, chat);
	// What this device kept starts the transcript; the live view is merged into it when it continues it.
	useEffect(() => {
		if (kept && transcriptStore) transcriptStore.seed(kept.view);
	}, [kept, transcriptStore]);
	// The live state is kept for the next start (a second after it settles, or when the page is hidden); older pages
	// arriving are a change too.
	// biome-ignore lint/correctness/useExhaustiveDependencies: `pages` changes when pages arrive; read at write time.
	useEffect(() => {
		const store = transcriptStore;
		if (!owner || !liveView || !store?.value) return;
		keep(cacheKey, () => ({ view: store.value!.view, sizes: [...keptSizes(cacheKey)] }));
	}, [owner, liveView, pages, transcriptStore, cacheKey]);
	const perform = useCallback((action: Promise<unknown> | undefined) => void action?.catch(fail), [fail]);
	// Plugins show their own display-only entry kinds (chat-mode's chat messages) as people's messages.
	const entryKinds = useRegistry(TranscriptEntries);
	const display = useCallback((kind: string, data: unknown) => entryKinds.get(kind)?.(data), [entryKinds]);
	const transcript = useMemo(
		() => (pages ? buildTranscript(pages.view, display, pages.filling) : undefined),
		[pages, display],
	);
	const stats = useReadable(chat?.stats) ?? undefined;
	// Messages sent from here that the server does not show yet (outbox.ts): shown as they will look, a person's
	// message at the end, or a queued input while a run is busy. An accepted one is shown by the server once the view
	// has an entry newer than any before it was sent, or, if a run was busy when its send started, once its queued input
	// is listed. One sent to an idle conversation is listed as queued only until the run it starts takes it, and the
	// server's state can arrive before the send's answer: it stays a message until its entry shows, never turning into a
	// queued row for a moment (the composer would move).
	const outbox = outboxOf(`${sessionId}#${conversationId}`);
	const outgoing = useSyncExternalStore(outbox.subscribe, outbox.snapshot);
	const newestEntry = view?.entries.at(-1)?.id ?? 0;
	const newest = useRef(newestEntry);
	newest.current = newestEntry;
	const busy = transcript?.busy ?? false;
	// Where each message's first send started: the newest entry then, and whether no run was busy (written by the sender).
	const started = useRef(new Map<string, { after: number; idle: boolean }>()).current;
	const queuedIds = useMemo(() => new Set(transcript?.queued.map((item) => item.id)), [transcript]);
	const shownByServer = useCallback(
		(message: Outgoing) =>
			message.sent !== undefined &&
			((!started.get(message.id)?.idle && queuedIds.has(message.sent.submissionId)) ||
				newestEntry > message.sent.after),
		[started, queuedIds, newestEntry],
	);
	useEffect(() => {
		outbox.settle(shownByServer);
		for (const id of started.keys()) if (!outgoing.some((message) => message.id === id)) started.delete(id);
	}, [outbox, shownByServer, started, outgoing]);
	// Not shown by the server yet; a message in flight whose entry has arrived before the answer already is.
	const pending = useMemo(
		() =>
			outgoing.filter((message) => {
				const start = started.get(message.id);
				return !shownByServer(message) && (!start || newestEntry <= start.after);
			}),
		[outgoing, shownByServer, started, newestEntry],
	);
	const pendingQueued = useMemo(
		() => (busy ? pending.filter((message) => !started.get(message.id)?.idle) : []),
		[pending, busy, started],
	);
	// The server's queued inputs, without those still shown as messages sent from here.
	const serverQueued = useMemo(() => {
		const sentIds = new Set(pending.map((message) => message.sent?.submissionId));
		return transcript?.queued.filter((item) => !sentIds.has(item.id)) ?? [];
	}, [transcript, pending]);
	// Before the server shows the conversation (a new session's first message), the messages sent from here show alone.
	const shown = useMemo(() => {
		const messages = pending.filter((message) => !pendingQueued.includes(message));
		if (!messages.length) return transcript;
		return transcript
			? { ...transcript, items: [...transcript.items, ...messages.map((message) => message.item)] }
			: outgoingTranscript(messages);
	}, [transcript, pending, pendingQueued]);
	// Until the live view arrives (the kept copy shows), whether the agent works is not known yet.
	const known = liveView !== undefined;
	// How tools' calls show: contributed by the plugins that own them.
	const tools = useRegistry(ToolActivities);
	// How much of a turn the transcript shows (settings.json `detail`, the owner's; guests see the default).
	const detail = useDetail(resources);
	const rows = useMemo(
		// Anything else: the default (`transcriptRows`' `DEFAULT_DETAIL`).
		() => (shown ? transcriptRows(shown.items, tools, shown.working, known, detail) : undefined),
		[shown, tools, known, detail],
	);
	const follow = useChatScroll({
		cache: `${sessionId}#${conversationId}`,
		...(rows ? { rows } : {}),
		estimates: rowEstimates,
		...(transcript && pages
			? { history: { more: transcript.earlier, loading: pages.loadingEarlier, size: transcript.items.length } }
			: {}),
		onEarlier: () => void loadEarlier(),
	});
	const attaching = attachingOf(composer);
	// The author the server will record, as the transcript last showed it: the outgoing message looks the same.
	const author = useMemo(() => {
		const own = transcript?.items.findLast(
			(item) =>
				item.type === "user" &&
				item.author !== undefined &&
				(owner ? item.author.kind === "owner" : item.author.kind === "guest" && item.author.name === grant?.name),
		);
		return own?.type === "user" ? own.author : undefined;
	}, [transcript, owner, grant]);
	/**
	 * Sends the composer's message without waiting for the connection: it leaves the composer and shows at once, and
	 * the outbox delivers it when it can (outbox.ts). Sending keeps the reader's scroll position; the scroll-down button
	 * follows the answer when wanted.
	 */
	const send = (whenBusy: "steer" | "followUp") => {
		const text = draft.trim();
		if (!text || !canWrite) return;
		lightTap();
		setStopped(undefined);
		const id = crypto.randomUUID();
		outbox.add({
			id,
			text,
			files: referencedFiles(text, files),
			whenBusy,
			...(replying ? { replyTo: replying } : {}),
			item: outgoingItem(id, text, author ?? (owner ? OWNER_AUTHOR : undefined)),
		});
		fileCompletion.reset();
		setDraft("");
		setFiles([]);
		setReplyTo(undefined);
	};
	/**
	 * Sends the composer's message in a new branch (docs/tree.md): the worker forks this conversation at its end and
	 * makes the fork the main one (`SessionTree.branch`, labelled with the message); the message then goes to the fork's
	 * outbox and the view follows. This conversation keeps ending where it did. A refused branch puts the message back.
	 */
	const sendInBranch = () => {
		const text = draft.trim();
		if (!text) return;
		lightTap();
		setStopped(undefined);
		const picked = referencedFiles(text, files);
		fileCompletion.reset();
		setDraft("");
		setFiles([]);
		setReplyTo(undefined);
		const from = nav.route;
		const held = host.hold(SessionTree, { session: sessionId }, BACKGROUND_CONTEXT);
		whenLive(held)
			.then(() => {
				const tree = liveWith(held);
				if (!tree) throw new Error("Only the owner branches the session");
				const label = plainReferences(text);
				return tree.branch({ conversation: conversationId, label }, BACKGROUND_CONTEXT);
			})
			.then(({ conversation }) => {
				const id = crypto.randomUUID();
				outboxOf(`${sessionId}#${conversation}`).add({
					id,
					text,
					files: picked,
					whenBusy: "steer",
					item: outgoingItem(id, text, author ?? OWNER_AUTHOR),
				});
				void nav.replace(conversationRoute(from, sessionId, conversation), from);
			})
			.catch((reason: unknown) => {
				restore([text]);
				setFiles((current) => [...picked, ...current]);
				setError(errorText(reason));
			})
			.finally(() => held.release());
	};
	// Idle, the other way to send is a new branch: the owner, in the main conversation, once it has entries. While a
	// run is busy, Send steers it and the other way queues a follow-up.
	const branchable = canBranch && known && newestEntry > 0;
	const branching = useMemo(
		() => (canBranch ? { from: branchFrom, end: newestEntry } : undefined),
		[canBranch, branchFrom, newestEntry],
	);
	const sends: { send: SendChoice; alternate?: SendChoice } = busy
		? {
				send: { label: "Steer", run: () => send("steer") },
				alternate: { label: "Follow up", run: () => send("followUp") },
			}
		: {
				send: { label: "Send", run: () => send("steer") },
				...(branchable ? { alternate: { label: "Send in a new branch", run: sendInBranch } } : {}),
			};
	// The outbox sends while this conversation's chat object is live; the latest values, for its sender.
	const latest = useRef({ chat: writer, host, sessionId, conversationId, busy });
	latest.current = { chat: writer, host, sessionId, conversationId, busy };
	const live = connected && status === "live" && writer !== undefined;
	useEffect(() => {
		if (!live) {
			outbox.connect(undefined);
			return;
		}
		outbox.connect({
			send: async (message) => {
				const { chat: current, host: client, sessionId: session, conversationId: conversation } = latest.current;
				if (!current) throw new Error("not connected");
				// The first try's: a retry after a lost answer must not count the entry the first one wrote.
				const start = started.get(message.id) ?? { after: newest.current, idle: !latest.current.busy };
				started.set(message.id, start);
				const { after } = start;
				// Uploads run side by side; one kept from an earlier try of this send is reused.
				const attachments = await Promise.all(
					message.files.map(async (file) => {
						if (file.session !== session) {
							file.uploaded = undefined;
							file.session = session;
						}
						file.uploaded ??= await upload(session, file.file);
						return file.uploaded;
					}),
				);
				// The references name the picked files by their keys; the session knows them by their upload IDs. The other
				// references are uploads already (a message brought back by Edit or from the queue): they go as they are.
				const uploads = new Map(message.files.map((file, index) => [file.key, attachments[index]!]));
				const referenced = renameReferences(message.text, (key) => uploads.get(key) ?? key);
				const ids = [...new Set(fileReferences(referenced).map((reference) => reference.id))];
				// `/template args` and `/skill:name args` expand on the session worker first (10.8).
				const text = referenced.startsWith("/")
					? await expandComposerText(client, session, conversation, referenced)
					: referenced;
				const { submissionId } = await current.send(
					{
						text,
						requestId: message.id,
						whenBusy: message.whenBusy,
						...(ids.length ? { attachments: ids } : {}),
						...(message.replyTo ? { replyTo: message.replyTo.entryId } : {}),
					},
					BACKGROUND_CONTEXT,
				);
				return { submissionId, after };
			},
			refused,
			restore: (message, error) => {
				restore([message.text]);
				setFiles((current) => [...message.files, ...current]);
				if (message.replyTo) setReplyTo((current) => current ?? message.replyTo);
				setError(errorText(error));
			},
		});
		return () => outbox.connect(undefined);
	}, [live, outbox, started, restore, setFiles, setReplyTo, setError]);
	// Leaving the page loses what the outbox has not delivered: the browser asks first.
	useEffect(() => {
		if (outgoing.every((message) => message.sent)) return;
		const warn = (event: BeforeUnloadEvent) => event.preventDefault();
		window.addEventListener("beforeunload", warn);
		return () => window.removeEventListener("beforeunload", warn);
	}, [outgoing]);
	const stop = () => {
		// What the outbox has not sent comes back to the composer, as the server's queued inputs do.
		const unsent = outbox.takeUnsent();
		if (unsent.length) {
			restore(unsent.map((message) => message.text));
			setFiles((current) => [...unsent.flatMap((message) => message.files), ...current]);
		}
		if (!writer) return;
		perform(
			writer.stop(BACKGROUND_CONTEXT).then(({ restored }) => {
				restore(restored);
				setStopped({ sessionId, conversationId });
			}),
		);
	};
	/** Pages earlier entries into the transcript (Pi Mobile's `loadOlder`). */
	const loadEarlier = async () => {
		try {
			await transcriptStore?.loadEarlier();
		} catch (reason) {
			setError(errorText(reason));
		}
	};
	/** Loads the missing entries of a gap, a page at a time. */
	const fillGap = useCallback(
		(gap: Gap) => {
			transcriptStore?.fillGap(gap).catch((reason: unknown) => setError(errorText(reason)));
		},
		[transcriptStore, setError],
	);
	/** Loads entries until `entryId` is shown (a quoted message, a search hit); false when it is not here. */
	const reveal = useCallback(
		async (entryId: number): Promise<boolean> => {
			if (!transcriptStore) return false;
			try {
				return await transcriptStore.loadThrough(entryId);
			} catch (reason) {
				setError(errorText(reason));
				return false;
			}
		},
		[transcriptStore, setError],
	);
	// A search hit opened this conversation at one of its messages.
	const revealRequests = useSyncExternalStore(revealRequest.subscribe, revealRequest.count);
	const loaded = pages !== undefined;
	useEffect(() => {
		const entryId = revealRequests >= 0 ? takeReveal(sessionId, conversationId, loaded) : undefined;
		if (entryId !== undefined) void revealEntry(entryId, reveal);
	}, [sessionId, conversationId, loaded, reveal, revealRequests]);
	const agentModel = transcript?.agent.model;
	const contextWindow = resources?.models.find(
		(entry) => entry.provider === agentModel?.provider && entry.modelId === agentModel?.modelId,
	)?.contextWindow;
	// Once earlier pages were loaded, the transcript's top edge marks the conversation's start.
	const first = pages?.view.items.find((item) => item.kind === "entry");
	const paged = (first?.kind === "entry" ? first.entry.id : Number.POSITIVE_INFINITY) < (view?.entries[0]?.id ?? 0);
	const earlier = transcript?.earlier ? (pages?.loadingEarlier ? "loading" : "more") : paged ? "start" : undefined;
	// The chip and the picker show a model change at once; the conversation's state replaces it with the answer.
	const [choice, chooseModel] = useOptimisticCall<ModelChoice | undefined, ModelChoice>(
		session
			? {
					model: agentModel ?? session.model,
					thinkingLevel: transcript?.agent.thinkingLevel ?? thinkingLevelOf(session.thinkingLevel),
				}
			: undefined,
		(_, next) => next,
		fail,
	);
	// A move is long work (a job): the top bar says "Moving…" from the tap until the job is done; a refused move
	// (a busy session) shows as a failed operation in the sidebar.
	const operations = useReadable(liveWith(sessions, ...SESSIONS_OWNER)?.operations);
	const moveRunning =
		operations?.some(
			(operation) =>
				operation.phase === "running" && operation.kind === "relocate" && operation.session === sessionId,
		) ?? false;
	const [moving, relocate] = useOptimisticCall(moveRunning, () => true, fail);
	// A clone or fork into this session whose files are still being copied: nothing is sent until its worker runs.
	const copyTarget =
		operations?.some((operation) => operation.phase === "running" && operation.target === sessionId) ?? false;
	// A move of this session the worker refused (busy) or that failed: said in the toast once; the sidebar row keeps it
	// until dismissed.
	const failedMove = operations?.find(
		(operation) => operation.phase === "failed" && operation.kind === "relocate" && operation.session === sessionId,
	);
	const failedMoveText = failedMove?.phase === "failed" ? `Move failed: ${failedMove.error}` : undefined;
	useEffect(() => {
		if (failedMoveText) toast(failedMoveText);
	}, [failedMoveText, toast]);
	// Removed queued inputs leave the queue at once.
	const [queued, dequeue] = useOptimisticCall(
		serverQueued,
		(items, submissionId: number) => items.filter((item) => item.id !== submissionId),
		fail,
	);
	// The menu's model pages and commands change the model through here, so the footer shows it at once; before the
	// chat is live the change goes through a hold of its own.
	useModelScreen(owner ? target : undefined, choice, {
		choose: (next) =>
			chooseModel(next, () =>
				writer ? writer.configure(next, BACKGROUND_CONTEXT) : configure(host, sessionId, conversationId, next),
			),
		makeDefault: () => {
			if (choice) setDefault(choice);
		},
	});
	const modelControl = owner ? (
		<ModelControls resources={resources} choice={choice} target={target} onDefault={setDefault} />
	) : (
		<span className="model-control static">{grant?.name} · guest</span>
	);
	const footer = (
		<SessionStats
			usage={usage}
			cacheUsage={stats?.latestAssistantUsage}
			clients={clients}
			context={
				stats && contextWindow && contextWindow > 0
					? { used: stats.contextTokens, limit: contextWindow }
					: // The owner gets the bar once the model's context window is known: its space stays meanwhile.
						owner
						? "pending"
						: undefined
			}
			onCost={() => openLayer({ kind: "sheet", name: "cost" })}
			onClients={owner ? () => openLayer({ kind: "sheet", name: "share" }) : undefined}
			controls={modelControl}
		/>
	);
	const toBottom = !follow.atBottom && (
		<button type="button" className="to-bottom" onClick={follow.toBottom} aria-label="Scroll to bottom">
			<DownIcon />
		</button>
	);
	// The dock (`Dock`): a one-shot agent's bar above (it has no composer), then the composer, or a bar in its place for
	// those who may not write.
	const subagentBar = oneShot && (
		<div className="composer-wrap subagent-wrap">
			{toBottom}
			<div className="subagent-bar">
				<span>One-shot agent of a script · read-only</span>
				{canWrite && busy && (
					<button type="button" className="round stop" aria-label="Stop" onClick={stop}>
						<StopIcon />
					</button>
				)}
			</div>
		</div>
	);
	// A subagent's actions, in its sheet behind the top bar's dots.
	const agentActions = canWrite && child && !oneShot && subagentControl ? { child, subagentControl } : undefined;
	const readOnlyBar = (!canWrite || failure) && (
		<div className="subagent-bar">
			<span>{failure ? "Session unavailable" : grant ? `Joined as ${grant.name} · read-only` : "Connecting…"}</span>
		</div>
	);
	const queuedRows = queued.length + pendingQueued.length > 0 && (
		<div className="queued">
			{pendingQueued.map((message) => (
				<div key={`outgoing-${message.id}`}>
					<button
						type="button"
						className="queue-edit"
						title="Move back to editor"
						onClick={() => {
							if (!outbox.take(message.id)) return;
							restore([message.text], true);
							setFiles((current) => [...current, ...message.files]);
						}}
					>
						<span>{message.whenBusy === "steer" ? "Steer" : "Queued"}</span> {plainReferences(message.text)}
					</button>
					<button
						type="button"
						className="queue-remove"
						aria-label="Remove from queue"
						onClick={() => outbox.remove(message.id)}
					>
						<CloseIcon />
					</button>
				</div>
			))}
			{queued.map((item) => (
				<div key={item.id}>
					<button
						type="button"
						className="queue-edit"
						title="Move back to editor"
						onClick={() =>
							writer &&
							dequeue(item.id, async () => {
								const { text } = await writer.dequeue(
									{ submissionId: item.id, restore: true },
									BACKGROUND_CONTEXT,
								);
								if (text) restore([text], true);
							})
						}
					>
						<span>{item.mode === "steer" ? "Steer" : "Queued"}</span> {plainReferences(item.text)}
					</button>
					<button
						type="button"
						className="queue-remove"
						aria-label="Remove from queue"
						onClick={() =>
							writer && dequeue(item.id, () => writer.dequeue({ submissionId: item.id }, BACKGROUND_CONTEXT))
						}
					>
						<CloseIcon />
					</button>
				</div>
			))}
		</div>
	);
	const place = useChatScreen(
		{
			screen: conversationKey({ session: sessionId, conversation: conversationId }),
			above:
				subagentBar ||
				(runningAgents.length > 0 && <RunningAgents agents={runningAgents} onOpen={openConversation} />),
			// A one-shot agent's view has no composer: its bar above has the Stop.
			...(oneShot && canWrite
				? {}
				: {
						composer: readOnlyBar
							? // As in Pi Mobile, the read-only bar has no scroll-down button.
								{ kind: "bar", bar: readOnlyBar }
							: {
									kind: "composer",
									toBottom,
									queued: queuedRows,
									props: {
										busy,
										disabled: copyTarget,
										...sends,
										onStop: stop,
										attaching,
										completion: fileCompletion,
										...(replying
											? { replying: { name: replying.name, onCancel: () => setReplyTo(undefined) } }
											: {}),
										children: <SlotList prefix="composer" />,
									},
									footer,
								},
					}),
		},
		follow.dock,
	);
	return (
		<>
			<TopBar
				session={session}
				child={child}
				owner={owner}
				moving={moving}
				{...(agentActions ? { onAgentOptions: () => openLayer({ kind: "sheet", name: "subagent" }) } : {})}
			/>
			{agentSheet && agentActions && (
				<Sheet title="Subagent" onClose={closeLayers}>
					<div className="list">
						<button
							type="button"
							className={`row-button ${archived ? "" : "danger"}`}
							onClick={() => {
								closeLayers();
								archive(!archived, () =>
									agentActions.subagentControl.archive(
										{ conversation: agentActions.child.conversationId, archived: !archived },
										BACKGROUND_CONTEXT,
									),
								);
							}}
						>
							<span>{archived ? "Restore" : "Archive"}</span>
						</button>
					</div>
				</Sheet>
			)}
			{owner && <KeptSessions />}
			{cwdSheet && owner && session && (
				<SessionsDirectoryPicker
					value={session.cwd}
					env={session.env ?? null}
					moving={{ env: session.env ?? null }}
					onClose={closeLayers}
					onChange={(env, cwd) => {
						const catalog = liveWith(sessions, ...SESSIONS_OWNER);
						if (catalog) relocate(true, () => catalog.relocate({ id: sessionId, env, cwd }, BACKGROUND_CONTEXT));
						closeLayers();
					}}
				/>
			)}
			{costSheet && (
				<CostPanel
					load={async () => {
						const costs = host.hold(
							ChatCosts,
							{ session: sessionId, conversation: conversationId },
							BACKGROUND_CONTEXT,
						);
						try {
							return await costs.costs(BACKGROUND_CONTEXT);
						} finally {
							costs.release();
						}
					}}
					onClose={closeLayers}
				/>
			)}

			<ErrorToast />
			{place(
				<div className="scroller transcript" ref={follow.scroller}>
					{failure && connected ? (
						<div className="hero worker-start-error">
							<h2>Session unavailable</h2>
							<p className="error" role="alert">
								{failure}
							</p>
							{owner ? (
								<div className="actions">
									<button type="button" className="button" disabled={retrying} onClick={() => void retry()}>
										{retrying ? "Retrying…" : "Retry"}
									</button>
									<button
										type="button"
										className="button"
										onClick={() =>
											openLayer({ kind: "sheet", name: "logs", locator: `session:${sessionId}` })
										}
									>
										Show logs
									</button>
								</div>
							) : (
								<p className="muted">Ask the owner to retry this session.</p>
							)}
						</div>
					) : shown ? (
						shown.items.length && rows ? (
							<SessionId.Provider value={sessionId}>
								<WorkingDirectory.Provider value={viewCwd}>
									<ToolActivityContext.Provider value={tools}>
										<OpenConversation.Provider value={openConversation}>
											<OneShotAgents.Provider value={oneShots}>
												<OpenWorkspaceFile.Provider value={canWrite ? openWorkspaceFile : undefined}>
													<OpenTerminal.Provider value={owner ? openTerminal : undefined}>
														<ReplyTo.Provider value={participant && canReply ? startReply : undefined}>
															<BranchFrom.Provider value={branching}>
																<RevealEntry.Provider value={reveal}>
																	<FillGap.Provider value={fillGap}>
																		<Messages
																			transcript={shown}
																			rows={rows}
																			list={follow.list}
																			range={follow.range}
																			stopped={
																				stopped?.sessionId === sessionId &&
																				stopped?.conversationId === conversationId &&
																				!view?.entries.some((entry) =>
																					entry.model?.some(
																						(message) =>
																							message.role === "assistant" &&
																							message.stopReason === "aborted",
																					),
																				)
																			}
																			earlier={earlier}
																			onEarlier={() => void loadEarlier()}
																		/>
																	</FillGap.Provider>
																</RevealEntry.Provider>
															</BranchFrom.Provider>
														</ReplyTo.Provider>
													</OpenTerminal.Provider>
												</OpenWorkspaceFile.Provider>
											</OneShotAgents.Provider>
										</OpenConversation.Provider>
									</ToolActivityContext.Provider>
								</WorkingDirectory.Provider>
							</SessionId.Provider>
						) : (
							<div className="hero small-hero">
								<p className="muted">Send a message to start.</p>
							</div>
						)
					) : (
						<div className="hero">
							<div className="spinner large" />
						</div>
					)}
				</div>,
			)}
		</>
	);
}

/** The new-session screen as the command menu's target: a model change there applies to the session about to start. */
const NEW_SESSION_TARGET: CommandTarget = { type: "new-session", id: "new", kind: "New session", label: "" };

function NewSession() {
	const connected = useConnected();
	const host = useHost();
	const owner = useOwner();
	const catalog = usePageObjects().sessions;
	const listed = useReadable(liveWith(catalog, "sessions")?.sessions);
	// Only the owner creates sessions.
	const sessions = liveWith(catalog, ...SESSIONS_OWNER);
	const [resources, setDefault] = useModelResources(useComposerState().fail);
	const recent = useMemo(() => (listed ?? []).toSorted((a, b) => b.updatedAt - a.updatedAt), [listed]);
	const {
		location: selectedLocation,
		setLocation,
		join,
		setJoin,
		choice: selectedChoice,
		setChoice,
	} = useNewSessionState();
	// Unless chosen, the session starts where the latest session that is not archived works: the first of the recent
	// folders the folder button lists.
	const latest = recent.find((session) => session.archivedAt === null);
	const location =
		selectedLocation ?? (latest ? { env: latest.env ?? null, cwd: latest.cwd } : { env: null, cwd: "~" });
	const choice = newSessionChoice(selectedChoice, resources, recent[0]);
	useCommandRouteTarget(NEW_SESSION_TARGET);
	useModelScreen(owner ? NEW_SESSION_TARGET : undefined, choice, {
		choose: setChoice,
		makeDefault: () => {
			if (choice) setDefault(choice);
		},
	});
	const contextWindow = resources?.models.find(
		(entry) => entry.provider === choice?.model.provider && entry.modelId === choice?.model.modelId,
	)?.contextWindow;
	const composer = useComposerState();
	const { draft, setDraft, files, setFiles, setError, setStopped } = composer;
	const cwdSheet = useSheet("cwd");
	const attaching = attachingOf(composer);
	// The first messages, shown at once while the session is created (session-start.ts).
	const start = useSyncExternalStore(sessionStart.subscribe, sessionStart.snapshot);
	const outgoing = useMemo(() => (start ? outgoingTranscript(start.messages) : undefined), [start]);
	const tools = useRegistry(ToolActivities);
	const rows = useMemo(() => (outgoing ? transcriptRows(outgoing.items, tools) : undefined), [outgoing, tools]);
	const follow = useChatScroll({ ...(rows ? { rows } : {}), estimates: rowEstimates });
	/**
	 * Sends the composer's message without waiting for the session or the connection: it leaves the composer and shows
	 * at once; the session is created when the page is connected, and its outbox delivers the message (session-start.ts).
	 */
	const send = () => {
		const text = draft.trim();
		if (!text || !owner) return;
		if (!choice) {
			openCommandPage("models", NEW_SESSION_TARGET);
			return;
		}
		lightTap();
		setStopped(undefined);
		const id = crypto.randomUUID();
		sessionStart.add(
			{
				id,
				text,
				files: referencedFiles(text, files),
				whenBusy: "steer",
				item: outgoingItem(id, text, OWNER_AUTHOR),
			},
			// The page chooses the session's ID: a retried creation answers the same session.
			{ session: crypto.randomUUID(), location, choice, ...(join ? { join } : {}) },
		);
		setDraft("");
		setFiles([]);
	};
	// The session is created while the owner's catalog is live; the session opens once it exists, if this screen still
	// shows (the outbox delivers the messages whenever the session is opened).
	const shownHere = useRef(true);
	useEffect(() => {
		shownHere.current = true;
		return () => {
			shownHere.current = false;
		};
	}, []);
	useEffect(() => {
		if (!connected || !sessions) {
			sessionStart.connect(undefined);
			return;
		}
		sessionStart.connect({
			create: async ({ session, location, choice, join }) => {
				// The new session's worker starts beside the creation, not after it (its start waits for the row): held
				// here and lingering for the session's view, which holds it next.
				const chat = host.hold(Chat, { session, conversation: 1 }, BACKGROUND_CONTEXT);
				try {
					await sessions.create(
						{
							id: session,
							env: location.env,
							cwd: location.cwd,
							model: choice.model,
							thinkingLevel: choice.thinkingLevel,
						},
						BACKGROUND_CONTEXT,
					);
					UI_LINGER.release(chat, Chat.name);
				} catch (error) {
					chat.release();
					throw error;
				}
				// A project's "+": the session joins the project once it exists, so a refused creation leaves no membership
				// behind; a failed join leaves the session as it is, and the toast says why.
				if (join) void join.run(session).catch(composer.fail);
			},
			// The server's own errors (a missing directory, an unknown model) refuse; a lost connection is tried again.
			refused: (error) => !isChordError(error) || refused(error),
			created: (session) => {
				// The next new session starts in no project unless its "+" is used again.
				setJoin(undefined);
				if (!shownHere.current) return;
				// What was typed here meanwhile goes on in the session (its first conversation).
				composer.moveDraft(conversationKey(NEW_SESSION), conversationKey({ session, conversation: 1 }));
				navigate({ session }, { replace: true });
			},
			restore: (messages, error) => {
				setDraft((current) => joinDraft(...messages.map((message) => message.text), current));
				setFiles((current) => [...messages.flatMap((message) => message.files), ...current]);
				setError(errorText(error));
			},
		});
		return () => sessionStart.connect(undefined);
	}, [connected, sessions, host, setDraft, setFiles, setError, setJoin, composer.fail, composer.moveDraft]);
	// Leaving the page loses a session not created yet: the browser asks first.
	useEffect(() => {
		if (!start) return;
		const warn = (event: BeforeUnloadEvent) => event.preventDefault();
		window.addEventListener("beforeunload", warn);
		return () => window.removeEventListener("beforeunload", warn);
	}, [start]);
	const place = useChatScreen(
		{
			screen: conversationKey(NEW_SESSION),
			composer: owner
				? {
						kind: "composer",
						props: { busy: false, disabled: false, send: { label: "Send", run: send }, attaching },
						footer: (
							<div className="session-usage">
								<div className="session-controls">
									<ModelControls
										resources={resources}
										choice={choice}
										target={NEW_SESSION_TARGET}
										onDefault={setDefault}
									/>
								</div>
								{/* The session's context bar, empty: the dock keeps its height when Send opens the session. */}
								<ContextUsage {...(contextWindow ? { used: 0, limit: contextWindow } : {})} />
							</div>
						),
					}
				: {
						kind: "bar",
						bar: (
							<div className="subagent-bar">
								<span>Connecting…</span>
							</div>
						),
					},
		},
		follow.dock,
	);
	return (
		<>
			<TopBar />
			{cwdSheet && (
				<DirectoryPicker
					value={location.cwd}
					env={location.env}
					sessions={listed}
					onChange={(env, cwd) => {
						setLocation({ env, cwd });
						closeLayers();
					}}
					onClose={closeLayers}
				/>
			)}
			<ErrorToast />
			{place(
				<div className={outgoing ? "scroller transcript" : "scroller"} ref={follow.scroller}>
					{outgoing && rows ? (
						<Messages transcript={outgoing} rows={rows} list={follow.list} range={follow.range} />
					) : (
						<div className="hero">
							<div className="hero-title">
								<PiLogo />
								<h2>What should Pi do?</h2>
							</div>
							{/* The project the session joins, then where it starts: each opens its own picker. */}
							<div className="new-session-choices">
								{owner && (
									<button
										type="button"
										className="project-pick"
										aria-label={`Project: ${join?.label ?? "No project"}`}
										onClick={() => openCommandPage("new-session-project", NEW_SESSION_TARGET)}
									>
										<ListIcon />
										<span>{join?.label ?? "No project"}</span>
										<ChevronIcon size={14} />
									</button>
								)}
								<button
									type="button"
									className="cwd-pick"
									onClick={() => openLayer(directoryPickerLayer(location.env, location.cwd))}
								>
									<FolderIcon />
									<span>{locationLabel(location.env, location.cwd)}</span>
									<ChevronIcon size={14} />
								</button>
							</div>
							{owner && resources && !resources.credentials.length && (
								<button
									type="button"
									className="button"
									onClick={() => openLayer({ kind: "sheet", name: "providers" })}
								>
									Sign in to a provider
								</button>
							)}
						</div>
					)}
				</div>,
			)}
		</>
	);
}

/** A guest's share ended: Pi Mobile clears the view and says so in its toast; nothing reconnects. */
function ShareEnded() {
	const place = useChatScreen(undefined);
	return (
		<>
			<TopBar />
			<button type="button" className="toast">
				This share has ended.
			</button>
			{place(<div className="scroller" />)}
		</>
	);
}

function Main() {
	const nav = useNavigation();
	const route = useRoute();
	const ended = useShareEnded();
	const owner = useOwner();
	const access = useObject(Access, {});
	const sessions = useObject(Sessions, {});
	const subagents = useObject(Subagents, {});
	const status = useObject(SessionStatus, {});
	const models = useObject(Models, owner ? {} : undefined);
	const envs = useObject(Envs, owner ? {} : undefined);
	const objects = useMemo(
		() => ({ sessions, access, subagents, status, models, envs }),
		[sessions, access, subagents, status, models, envs],
	);
	const grant = useReadable(liveWith(access, "grant")?.grant);
	// A guest stays within the sessions shared with it; anywhere else it lands in the one shared or joined last.
	useEffect(() => {
		if (grant && !grantMode(grant, route.session)) void nav.replace(conversationRoute(route, grant.session), route);
	}, [grant, route, nav]);
	// The frame outlives the screens in it: its dock, with the one composer, stays while they change.
	const [view, setView] = useState<HTMLDivElement | null>(null);
	const [dock, setDock] = useState<HTMLDivElement | null>(null);
	const [contents] = useState(() => new DockContents());
	const composer = useRef<DraftInput>(null);
	const frame = useMemo(() => ({ view, dock, contents, composer }), [view, dock, contents]);
	// A short link (`/s/<id>`) opens the session's main conversation as last known here: no hold of conversation 1
	// first and no redirect after the catalog arrives (the conversation view corrects a stale guess).
	const shownConversation = route.session && route.conversation === 1 ? knownMain(route.session) : route.conversation;
	useEffect(() => {
		if (route.session && shownConversation !== route.conversation)
			void nav.replace(conversationRoute(route, route.session, shownConversation), route);
	}, [route, shownConversation, nav]);
	const conversation = route.session && `${route.session}:${shownConversation}`;
	return (
		<PageObjectsContext.Provider value={objects}>
			<ChatFrame.Provider value={frame}>
				{ended ? (
					<ShareEnded />
				) : route.session ? (
					<Slot name="chat-content">
						<Slot name="chat-attribution">
							<SessionChat key={conversation} sessionId={route.session} conversationId={shownConversation} />
						</Slot>
					</Slot>
				) : route.newSession ? (
					<NewSession />
				) : (
					// Home: what a plugin shows there (the Familiar opens its session), else the new-session screen.
					<Slot name="home" fallback={<NewSession />} />
				)}
				{/* The transcript of the screen above goes into the view (`useChatScreen`), the dock floats over its bottom. */}
				<div className="chat">
					<div className="chat-view" ref={setView} />
					<Dock frame={frame} dockRef={setDock} />
				</div>
				{/* Below the chat, per conversation (the bottom terminal panel). */}
				{conversation && !ended && <Slot key={conversation} name="chat-bottom" />}
			</ChatFrame.Provider>
		</PageObjectsContext.Provider>
	);
}

export default defineFacet((host, self) => {
	// The chat plugin defines the transcript's entry displays (chat-mode adds its own): served on the page too.
	serveKeyed(host, TranscriptEntries);
	self.contribute(Slots, { main: Main });
	self.contribute(Commands, MODEL_COMMANDS);
	self.contribute(CommandPages, MODEL_PAGES);
});
