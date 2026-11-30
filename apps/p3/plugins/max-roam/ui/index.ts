// p2 Elanor's own components: what Elanor (`@earendil-works/elanor-react`) does not have, built the way Elanor builds
// its components. Ported into this plugin from p2 Elanor's `src/ui`; the plugin imports them from this barrel.
export { CodeSnippet, type CodeSnippetProps } from "./code-snippet/code-snippet.tsx";
export * as Composer from "./composer/index.ts";
export * as Dropdown from "./dropdown/index.ts";
export * as SearchableDropdown from "./dropdown/searchable-dropdown/index.ts";
export * as FileCard from "./file-card/index.ts";
export {
	IconButton,
	type IconButtonHierarchy,
	type IconButtonProps,
	type IconButtonSize,
} from "./icon-button/icon-button.tsx";
export {
	Markdown,
	type MarkdownAlign,
	type MarkdownComponents,
	type MarkdownHeadingDepth,
	type MarkdownProps,
} from "./markdown/markdown.tsx";
export { markdownComponents } from "./markdown/markdown-components.tsx";
export { Marker, type MarkerProps, type MarkerState } from "./marker/marker.tsx";
export * as Message from "./message/index.ts";
export * as Notice from "./notice/index.ts";
export * as PromptEditor from "./prompt-editor/index.ts";
export * as ScrollArea from "./scroll-area/index.ts";
export * as SelectionMenu from "./selection-menu/index.ts";
export * as Sheet from "./sheet/index.ts";
export * as SidePanel from "./side-panel/index.ts";
export { Skeleton, type SkeletonFit, type SkeletonProps } from "./skeleton/skeleton.tsx";
export { type LoadingState, loadingDelay, useLoading } from "./skeleton/use-loading.ts";
export * as StepLabel from "./step-label/index.ts";
export { setTheme, type ThemePreference, useTheme } from "./theme.ts";
export * as Ticker from "./ticker/index.ts";
export * as Timeline from "./timeline/index.ts";
export * as ToolCall from "./tool-call/index.ts";
export * as Tooltip from "./tooltip/index.ts";
export { type Haptic, haptic, hasNativeHaptics } from "./utils/haptics.ts";
export { easingFunction, tokenNumber, tokenTime, transitionToken } from "./utils/motion.ts";
export { isApple } from "./utils/platform.ts";
export * as ViewLayout from "./views/layout.ts";
export { ViewGrid, type ViewGridProps, type ViewGridView } from "./views/view-grid.tsx";
export { VirtualList, type VirtualListHandle, type VirtualListProps } from "./virtual-list/index.ts";
