// The page's device, one for all plugins (`contract.web.ts` has their hooks). A phone app does what its `hello` names
// (`spec/README.md`, "Native capabilities"). Without it the browser shares, and the rest does nothing.

import { shareData, shareInBrowser } from "./browser-share.ts";
import type {
	DeviceHost,
	HostFeature,
	HostSupport,
	KeyRowEntry,
	ShareContent,
	SharedIn,
	ShareOutcome,
} from "./device-host.ts";
import { type HapticStyle, type HostKey, KEYS_MAX } from "./spec/native.ts";
import type { Capability, HostMessage, PageMessage } from "./spec/schemas.ts";
import { VERSION } from "./spec/wire.ts";

/** A phone app's message to the page. */
export type DeviceMessage = Extract<HostMessage, { readonly kind: "key" | "compose" | "discard" }>;

/** The device, as the page sees it (see the file's head). */
export class Device implements DeviceHost {
	/** Sends to the host during an answered visit; none in a browser and between visits. */
	#send: ((message: PageMessage) => void) | undefined;
	/** What the latest host `hello` named; kept between visits, so nothing on the page flickers. */
	#capabilities: ReadonlySet<string> = new Set();
	readonly #listeners = new Set<() => void>();
	readonly #rows = new Set<KeyRowEntry>();
	/** The row the host shows; `undefined` before the visit's first. */
	#row: readonly HostKey[] | null | undefined;
	/** What was shared into the app and no composer took yet, by the share's id; the ids taken on this page. */
	readonly #shared = new Map<string, SharedIn>();
	readonly #taken = new Set<string>();
	readonly #focusMoved = (): void => {
		// After the event: during `focusout` nothing has the focus yet, and the field to come would lose its row.
		queueMicrotask(() => this.#tellKeys());
	};

	/** Follows the page's focus, for the key row, until `stop`. */
	start(): void {
		addEventListener("focusin", this.#focusMoved);
		addEventListener("focusout", this.#focusMoved);
	}

	/** The host answered a visit: what it speaks from now on, and the row of keys told anew. */
	connect(capabilities: ReadonlySet<string>, send: (message: PageMessage) => void): void {
		this.#send = send;
		this.#capabilities = capabilities;
		this.#row = undefined;
		this.#tellKeys();
		this.#changed();
	}

	/** The visit ended: nothing goes to the host until the next, in which it sends the shares no composer has again. */
	disconnect(): void {
		this.#send = undefined;
		if (this.#shared.size === 0) return;
		this.#shared.clear();
		this.#changed();
	}

	/** Stops following the page's focus and sends nothing more. */
	stop(): void {
		this.disconnect();
		removeEventListener("focusin", this.#focusMoved);
		removeEventListener("focusout", this.#focusMoved);
	}

	/** Takes `message` of the phone app. */
	receive(message: DeviceMessage): void {
		switch (message.kind) {
			case "key":
				// A tap on a row replaced meanwhile names a key the row now shown may not have.
				if (this.#speaks("keys") && this.#row?.some(({ id }) => id === message.id))
					this.#focused()?.onKey(message.id);
				return;
			case "compose":
				if (this.#speaks("compose")) this.#compose(message);
				return;
			case "discard":
				if (this.#shared.delete(message.id)) this.#changed();
		}
	}

	readonly subscribe = (changed: () => void): (() => void) => {
		this.#listeners.add(changed);
		return () => {
			this.#listeners.delete(changed);
		};
	};

	support(feature: HostFeature): HostSupport {
		if (this.#speaks(feature)) return "native";
		return feature === "share" ? "web" : "none";
	}

	haptic(style: HapticStyle): void {
		if (this.#speaks("haptic")) this.#send?.({ kind: "haptic", version: VERSION, style });
	}

	async share(content: ShareContent): Promise<ShareOutcome> {
		if (!this.#speaks("share")) return shareInBrowser(content);
		const send = this.#send;
		if (send === undefined) return "failed";
		const data = shareData(content);
		if (!data.text && !data.url) return "failed";
		send({ kind: "share", version: VERSION, ...data });
		return "shared";
	}

	keyRow(entry: KeyRowEntry): () => void {
		this.#rows.add(entry);
		this.#tellKeys();
		return () => {
			this.#rows.delete(entry);
			// With the microtasks: a row replaced by its next version in one commit sends only the next.
			queueMicrotask(() => this.#tellKeys());
		};
	}

	readonly shared = (): SharedIn | undefined => this.#shared.values().next().value;

	#compose({ id, text, files = [] }: Extract<DeviceMessage, { readonly kind: "compose" }>): void {
		const composed = () => {
			if (this.#speaks("compose")) this.#send?.({ kind: "composed", version: VERSION, id });
		};
		// The host sends it again after each `hello` until it is told: one taken already is only told again.
		if (this.#taken.has(id)) {
			composed();
			return;
		}
		if (this.#shared.has(id)) return;
		const item: SharedIn = {
			id,
			text: text ?? "",
			files: files.map(({ name, type, data }) => new File([bytesOf(data)], name, { type })),
			taken: () => {
				if (!this.#shared.delete(id)) return;
				this.#taken.add(id);
				composed();
				this.#changed();
			},
		};
		this.#shared.set(id, item);
		this.#changed();
	}

	#speaks(capability: Capability): boolean {
		return this.#capabilities.has(capability);
	}

	#changed(): void {
		for (const listener of [...this.#listeners]) listener();
	}

	/** The row of the innermost element holding the focus, or `undefined`. */
	#focused(): KeyRowEntry | undefined {
		const active = document.activeElement;
		let found: KeyRowEntry | undefined;
		for (const entry of this.#rows)
			if (entry.within.contains(active) && (found === undefined || found.within.contains(entry.within)))
				found = entry;
		return found;
	}

	#tellKeys(): void {
		if (!this.#speaks("keys") || this.#send === undefined) return;
		const keys = this.#focused()?.keys.slice(0, KEYS_MAX) ?? [];
		const items = keys.length === 0 ? null : keys;
		if (this.#row !== undefined && sameRow(this.#row, items)) return;
		this.#row = items;
		this.#send({ kind: "keys", version: VERSION, items });
	}
}

/** Whether rows `a` and `b` show the same keys. */
function sameRow(a: readonly HostKey[] | null, b: readonly HostKey[] | null): boolean {
	if (a === null || b === null) return a === b;
	return (
		a.length === b.length &&
		a.every((key, at) => {
			const other = b[at]!;
			return (
				key.id === other.id &&
				key.label === other.label &&
				key.symbol === other.symbol &&
				key.pressed === other.pressed &&
				key.repeats === other.repeats
			);
		})
	);
}

/** The bytes `data` (base64, its alphabet checked by the schema) holds. */
function bytesOf(data: string): Uint8Array<ArrayBuffer> {
	const text = atob(data);
	const bytes = new Uint8Array(text.length);
	for (let at = 0; at < text.length; at++) bytes[at] = text.charCodeAt(at);
	return bytes;
}
