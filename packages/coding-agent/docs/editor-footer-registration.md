# Editor and footer on the first frame

Replacing components from `session_start` happens after the interactive UI starts. To avoid showing the built-in editor or footer first, register their factories while the extension loads:

```ts
import { CustomEditor, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { truncateToWidth } from "@earendil-works/pi-tui";

export default function (pi: ExtensionAPI) {
  pi.registerEditor((tui, theme, keybindings) =>
    new CustomEditor(tui, theme, keybindings)
  );
  pi.registerFooter((_tui, theme, footerData) => ({
    render(width) {
      const branch = footerData.getGitBranch() ?? "no branch";
      return [truncateToWidth(theme.fg("dim", `Registered footer | ${branch}`), width)];
    },
    invalidate() {}
  }));
}
```

`registerEditor` takes the same `EditorFactory` as `ctx.ui.setEditorComponent`. `registerFooter` takes the same `FooterFactory` as `ctx.ui.setFooter`. Factories are constructed only in interactive mode, with the current theme, keybindings and footer data.

The factory receives the **current theme at construction time**. Terminal color queries may still resolve after the extension loads; avoid hardcoding colors from the factory parameter in `render()` methods. If your footer emits styled text, read the theme inside `render()` so terminal auto-discovery and theme switches apply consistently.

The first extension in load order that registers a component wins. Repeated registrations inside that extension replace its earlier declaration. A factory that throws produces an extension error and falls back to the built-in component.

`session_start` still runs after the UI starts, so its handlers can open dialogs. `ctx.ui.setEditorComponent` and `ctx.ui.setFooter` remain available for runtime changes, including restoring the built-in component with `undefined`. A runtime change is not replaced again when startup finishes.

Reloading extensions or switching sessions constructs the new session's registered components before its `session_start`. The previous custom footer's optional `dispose()` runs when it is removed.

See [the runnable example](../examples/extensions/registered-editor-footer.ts).
