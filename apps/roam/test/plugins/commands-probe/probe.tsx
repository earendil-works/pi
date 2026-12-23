// The commands probe's page (`test/key-dispatch*.test.ts*`): the scopes a real page has, drawn as the base and the
// built-ins draw them, with the probe's handlers in them. Page-level handlers (the menu, reload, jump, bigger and smaller text, open
// a session by its args, move answering a page); the main area (the main scope on its own element, as the chrome's
// frame draws it) showing one session registering its handlers there, as an app does (`session`), two sessions in
// panes (`panes`), or a notes view with a list whose rows take Backspace (`notes`); in each session a composer
// listening for Send itself (`useKeyMatch`), a button, and a terminal keeping its control keys (`CommandScope
// keeps="control-keys"`) that clears and takes every other key unless a command takes it (`useCommandTakes`); a sheet
// (`SheetFrame`, whose save takes `mod+enter`), a modal scope of its own saving alike, a popover (`/v1/web`'s
// `Popover`, whose save does too), a popup drawing no scope (a bare `usePopup`), and the kiosk switch
// (`usePageCommands(false)`), each on a button or a prop. What ran, what the dispatcher decided, the pages answered and
// the keys the terminals typed are kept in `seen` (`globalThis.commandsProbe` in a browser). Test code: plain elements.

import {
	CommandScope,
	Popover,
	SheetFrame,
	useCommand,
	useCommandTakes,
	useKeyMatch,
	usePageCommands,
	usePopup,
	useSheet,
} from "@earendil-works/pi-roam/v1/web";
import {
	CommandScopeProvider,
	type KeyDecision,
	type KeyRulesValue,
	NamedCommandScope,
	useMainCommandScope,
} from "@earendil-works/pi-roam/v1/web/kit";
import { type ReactNode, useState } from "react";
import {
	Bigger,
	Clear,
	Delete,
	Fail,
	Jump,
	KeptChord,
	Move,
	NewTerminal,
	Open,
	OpenSession,
	PaneRight,
	Refuse,
	Reload,
	Remember,
	Save,
	SaveAll,
	Send,
	Smaller,
	Throw,
} from "./commands.ts";

/** What the probe saw (see the file's head). */
export const seen = {
	ran: [] as string[],
	decisions: [] as KeyDecision[],
	pages: [] as ReactNode[],
	typed: [] as string[],
	failures: [] as string[],
	/** Changes the key rules the probe contributes (its facet sets it). */
	setRules: undefined as ((rules: KeyRulesValue) => void) | undefined,
};

Object.assign(globalThis, { commandsProbe: seen });

/** Forgets what the probe saw. */
export function forget(): void {
	seen.ran.length = 0;
	seen.decisions.length = 0;
	seen.pages.length = 0;
	seen.typed.length = 0;
	seen.failures.length = 0;
}

/** What the main scope shows. */
export type Shows = "session" | "panes" | "notes";

/** The probe: the page-level handlers, the main scope, the overlays' buttons, and the kiosk switch while `kiosk`. */
export function CommandsProbe({ shows, kiosk = false }: { readonly shows: Shows; readonly kiosk?: boolean }) {
	return (
		<>
			<PageHandlers />
			{shows === "session" ? (
				<Main>
					<SessionBody name="session" />
				</Main>
			) : (
				<Main>
					{shows === "panes" ? (
						<>
							<NamedCommandScope name="pane left">
								<SessionBody name="left" />
							</NamedCommandScope>
							<NamedCommandScope name="pane right">
								<SessionBody name="right" />
							</NamedCommandScope>
						</>
					) : (
						<NamedCommandScope name="view notes">
							<Notes />
						</NamedCommandScope>
					)}
				</Main>
			)}
			<Overlays />
			{kiosk ? <Kiosk /> : null}
		</>
	);
}

/** The main area, the main scope on its own element, as the chrome's frame draws it. */
function Main({ children }: { readonly children: ReactNode }) {
	const scope = useMainCommandScope();
	return (
		<section data-main="" ref={scope.ref} tabIndex={-1}>
			<CommandScopeProvider scope={scope}>{children}</CommandScopeProvider>
		</section>
	);
}

/** The handlers with no view: the page-level scope's. */
function PageHandlers() {
	useCommand(Open, () => {
		seen.ran.push("open");
	});
	useCommand(Reload, () => {
		seen.ran.push("reload");
	});
	useCommand(Jump, () => {
		seen.ran.push("jump");
	});
	useCommand(KeptChord, () => {
		seen.ran.push("kept-chord");
	});
	useCommand(PaneRight, () => {
		seen.ran.push("pane-right");
	});
	useCommand(Bigger, () => {
		seen.ran.push("bigger");
	});
	useCommand(Smaller, () => {
		seen.ran.push("smaller");
	});
	useCommand(OpenSession, ({ session }) => {
		seen.ran.push(`open-session ${session}`);
	});
	useCommand(Move, () => ({ page: "move page" }));
	useCommand(Remember, remember);
	useCommand(Fail, () => Promise.reject(new Error("it broke")));
	useCommand(Refuse, () => Promise.resolve({ kind: "failed" as const, error: "Not allowed here" }));
	useCommand(Throw, () => {
		throw new Error("thrown at once");
	});
	return null;
}

/** A handler typed to answer nothing whose arrow answers a value (as `() => slot.set(x)` answers `true`). */
const remember: () => void = () => seen.ran.push("remember") > 0;

/** A session: a composer, a button and a terminal, its handlers in the scope it is drawn in. */
function SessionBody({ name }: { readonly name: string }) {
	useCommand(NewTerminal, () => {
		seen.ran.push(`new-terminal ${name}`);
	});
	useCommand(SaveAll, () => {
		seen.ran.push(`save-all ${name}`);
	});
	const isSend = useKeyMatch(Send);
	return (
		<section data-session={name}>
			{/* biome-ignore lint/a11y/noStaticElementInteractions: a stand-in for the composer's editor, which takes keys. */}
			<div
				contentEditable
				data-composer={name}
				onKeyDown={(event) => {
					if (!isSend(event.nativeEvent)) return;
					event.preventDefault();
					seen.ran.push(`send ${name}`);
				}}
			/>
			<button type="button" data-button={name}>
				{name}
			</button>
			<CommandScope keeps="control-keys">
				<Terminal name={name} />
			</CommandScope>
		</section>
	);
}

/** A terminal (its input, a text area as a terminal's is): clears, and takes every key a command doesn't (types it). */
function Terminal({ name }: { readonly name: string }) {
	useCommand(Clear, () => {
		seen.ran.push(`clear ${name}`);
	});
	const takes = useCommandTakes();
	return (
		<textarea
			data-terminal={name}
			onKeyDown={(event) => {
				if (takes(event.nativeEvent)) return;
				// Held alone it types nothing (`keyboard-input.ts` of the terminals plugin).
				if (["Alt", "Control", "Meta", "Shift"].includes(event.key)) return;
				event.preventDefault();
				seen.typed.push(`${name}:${event.key}`);
			}}
		/>
	);
}

/** A notes view: a title field and a list whose rows take Backspace in a scope of its own. */
function Notes() {
	return (
		<section data-notes>
			<input data-notes-title defaultValue="Notes" />
			<CommandScope>
				<NotesList />
			</CommandScope>
		</section>
	);
}

/** The list: Backspace deletes the row. */
function NotesList() {
	useCommand(Delete, () => {
		seen.ran.push("delete");
	});
	return (
		<button type="button" data-note-row>
			a note
		</button>
	);
}

/**
 * The overlays' buttons: a sheet (`SheetFrame`, the things plugin's), a modal scope of its own (what a sheet's frame
 * draws, without the things plugin), a popover, a popup drawing no scope.
 */
function Overlays() {
	const sheet = useSheet();
	const bare = usePopup();
	const [modal, setModal] = useState(false);
	return (
		<>
			<button type="button" data-open-modal onClick={() => setModal(true)}>
				modal
			</button>
			{modal ? (
				<CommandScope modal>
					<Saving where="modal" />
				</CommandScope>
			) : null}
			<button type="button" data-open-sheet onClick={() => sheet.open("sheet")}>
				sheet
			</button>
			{sheet.isOpen("sheet") ? (
				<SheetFrame title="A sheet" onClose={sheet.close}>
					<Saving where="sheet" />
				</SheetFrame>
			) : null}
			<Popover.Root>
				<Popover.Trigger data-open-popover>popover</Popover.Trigger>
				<Popover.Portal>
					<Popover.Positioner>
						<Popover.Popup data-popover>
							<Saving where="popover" />
						</Popover.Popup>
					</Popover.Positioner>
				</Popover.Portal>
			</Popover.Root>
			<button type="button" data-open-bare onClick={() => bare.onOpenChange(!bare.open)}>
				{bare.open ? "close bare popup" : "bare popup"}
			</button>
			{bare.open ? <div data-bare-popup>a popup drawing no scope</div> : null}
		</>
	);
}

/** A sheet's or a popover's content: saves on `mod+enter`, a field to focus. */
function Saving({ where }: { readonly where: string }): ReactNode {
	useCommand(Save, () => {
		seen.ran.push(`save ${where}`);
	});
	return <input data-field={where} />;
}

/** An app keeping the reader in: the page-level scope off. */
function Kiosk() {
	usePageCommands(false);
	return null;
}
