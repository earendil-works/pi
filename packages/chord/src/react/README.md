# react

React bindings (slice 11 §3, decision "Slice 11, P7"): `@earendil-works/chord/react`; optional (React is an optional
peer), non-React apps never load it. No components, no styling.

- `HostProvider({ host })`, `useHost()`.
- `useHold(Type, params)`: a reference held while the component is mounted, released on unmount, held again when its
  params change (compared by value); `undefined` on the first render.
- `useWatch(watchable)`: its current value (`undefined` while it has none), re-rendering on change
  (`useSyncExternalStore` over `watchStore`).
- `useRegistry(R)`: the registry's composed value (`undefined` while it loads, or for an `R` undefined: no registry to
  read; never another registry's or host's value after `R` or the host changes). A value usable when the component
  renders (`host.usableRegistry`) is in its first render, one commit; otherwise it comes once usable (`host.registry`,
  up to its `readyTimeout`). `useRefState(ref)`: the reference's state.
- `useLive(ref)` (slice 15 §1.5): `ref` while it is live, and while it loads again after it last settled live (a rebind, a link
  drop), `undefined` otherwise (no reference, its first load, failed or denied, ended), re-rendering when that changes
  and when its `granted` changes: its given members (`ref.add`, `ref.history`) come and go in the same render as
  the grant. `useRefState(ref)` says why there is none. True of the render that read it, not across an `await`.
  `useWatch(undefined)` and `useEvents(undefined, …)` do nothing, so a component needs no branch per right.
- `useEvents(member, listener)`: an event member (a reference's, decision "Events: fire-and-forget members")
  subscribed while the component is mounted (and while `member` stays the same object): each event calls the latest
  `listener` (a new function per render subscribes nothing again); nothing without a member; events re-render nothing
  by themselves.
- `useMessages(t)`: `{ t, locale }`, a plugin's messages bound to the host's language (followed by `startPage`),
  re-rendering when the locale or a translation changes; before a language is followed, the first catalog.
- `usePageState(key, initial)`: `useState`'s pair, the value kept by the page (its host's life) under `key`
  (`surfaces/page-state.ts`, shared with `TuiScope.pageState`), so a component remounted by a plugin reload keeps it.
- Optimistic UI needs no hook of Chord's: React's `useOptimistic` and `startTransition` over a call. A call settles in
  the page after every change its answering host (and a host relaying its answer) committed before answering, so the
  optimistic value is replaced by the real one, never by the old (design §3, decision "A call's answer follows its
  state"; changes committed after the answer or on a host that does not relay it are not covered). The guide's
  "Optimistic UI" (`docs/guide-plugins-hosts/book.md`) shows it.
- A component unmounted by a reload has not left (design §21): its releases are plain releases. A component of a
  reloaded plugin is a new function and remounts, its `useState` starting over: what must survive is page state.

Tests: `test/node/react/` (`stores.test.ts` in Node, `hooks.test.ts` in a real browser); the page state alone in
`test/surfaces/page-state.test.ts`, the live reading alone in `test/surfaces/live.test.ts`.
