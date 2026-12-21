// A drag's data as page stand-ins carry it: jsdom has no `DataTransfer`, so a test hands Testing Library's drag events
// this one (`fireEvent.dragStart(row, { dataTransfer })`). It keeps what `setData` put, by type, answers `types` in
// the order they were put, and reads back as a drop target reads, `""` for a type it doesn't hold.

/** A drag's data: `DataTransfer`'s parts drag sources and drop targets use. */
export type DragData = Pick<DataTransfer, "types" | "files" | "setData" | "getData" | "effectAllowed" | "dropEffect">;

/** An empty drag's data, as a drag starts with; `files` are those dragged from the device. */
export function dragData(files: readonly File[] = []): DragData {
	const data = new Map<string, string>();
	return {
		get types() {
			return [...(files.length === 0 ? [] : ["Files"]), ...data.keys()];
		},
		// The parts of a `FileList` the page reads: its length and its iterator.
		files: files as unknown as FileList,
		setData: (type, value) => void data.set(type, value),
		getData: (type) => data.get(type) ?? "",
		effectAllowed: "uninitialized",
		dropEffect: "none",
	};
}
