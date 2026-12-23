// A drag's data: the browser's own in a component test, sent with `drag` (Testing Library's `fireEvent` copies a real
// one empty); on page stand-ins, where jsdom has none, this one for `fireEvent.dragStart(row, { dataTransfer })`: it keeps what `setData` put, by type, answers
// `types` in the order they were put, and reads back as a drop target reads, `""` for a type it doesn't hold.

/** A drag's data: `DataTransfer`'s parts drag sources and drop targets use. */
export type DragData = Pick<DataTransfer, "types" | "files" | "setData" | "getData" | "effectAllowed" | "dropEffect">;

/** An empty drag's data, as a drag starts with; `files` are those dragged from the device. */
export function dragData(files: readonly File[] = []): DragData {
	if (typeof DataTransfer === "undefined") return plainDragData(files);
	const data = new DataTransfer();
	for (const file of files) data.items.add(file);
	return data;
}

/** The same as a plain object, for what reads and writes it outside a drag: the browser keeps no `effectAllowed` there. */
export function plainDragData(files: readonly File[] = []): DragData {
	const kept = new Map<string, string>();
	return {
		get types() {
			return [...(files.length === 0 ? [] : ["Files"]), ...kept.keys()];
		},
		// The parts of a `FileList` the page reads: its length and its iterator.
		files: files as unknown as FileList,
		setData: (type, value) => void kept.set(type, value),
		getData: (type) => kept.get(type) ?? "",
		effectAllowed: "uninitialized",
		dropEffect: "none",
	};
}

/** Sends `element` the drag event `type` with `data`, as the browser does while a drag is over it. */
export function drag(element: Element, type: "dragstart" | "dragover" | "dragleave" | "drop", data: DragData): void {
	element.dispatchEvent(
		new DragEvent(type, { bubbles: true, cancelable: true, composed: true, dataTransfer: data as DataTransfer }),
	);
}
