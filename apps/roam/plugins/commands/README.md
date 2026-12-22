# Commands and keys

Commands are the named actions of the page (New terminal, Stop run, Rename session) that the command menu lists and a
key, the menu or a button runs. This plugin gives the command menu (Cmd+K, Ctrl+K), a person's own keyboard shortcuts
with their editor, and the Pi's and the device policy's `keybindings.json`, which change the keys for everyone.

## What it adds

- **The command menu** (command `pi.commands.open`, keys `mod+k`, and `mod+shift+k` off a Mac): the commands the place
  where the focus is can run and the destinations found by mention sources. On a phone it opens in a
  bottom drawer. Apps place its button (`CommandMenuButton`) where their navigation is.
- **Keyboard shortcuts** (preference `pi.commands.keys`): a person's own changes to the keys, per command `{ add,
  remove }`, edited in their settings.
- **`keybindings.json`**: the Pi's keys, and the device policy's, read live from the config folders, never written.
- **Log key presses** (command `pi.commands.log-keys`, in the menu): a line per press in the browser console.
- Failure notices: a command that failed says so at the bottom of the window ("Stop run didn't work: …").
- For other plugins' menu pages: `CommandGroup`, `CommandItem`, `CommandResultContent`, `useCommandMenuQuery`
  and `useOpenCommandMenu` (`/v1/web/commands`).

## For people

- **The menu.** Press Cmd+K (Ctrl+K elsewhere, or Ctrl+Shift+K in a terminal). The menu opens with the commands
  available where the focus was. A command without its own icon shows ⌘. Commands keep their shortcuts
  and **⋯ → Change keys…** as you type.
  On desktop, hover over a command or tab to its ⋯ to see it. On a phone ⋯ always shows.
  The best match across commands and destinations comes first. A command wins a tie with a destination.
  Once you move with the arrow keys, new results appear below the existing rows until you edit the query.
  The Session search plugin adds **Search messages for “…”** after the matches and searches only when picked.
  A command ending in "…" opens a page of its own (Switch session…, Set default model…). Its
  title becomes a chip in the field, and Backspace in the empty field goes back (a menu a button opened on a page
  closes). Escape or Back closes the menu.
- **Keyboard shortcuts** (your settings, "Your preferences"): every command by plugin, with its keys as key caps and
  where each comes from (From device policy, From this Pi, Yours), "Also on: …" when a key runs other commands too.
  For a command with more than three keys, **Show all** reveals the rest and **Show fewer keys** folds them again.
  + records a key (a press with Cmd, Ctrl, Alt or the Windows key, or a function key; a second press within a second
  makes a two-step key such as `mod+k s`), or type its name (`escape`); × removes one, Restore brings a removed
  default back, Reset drops your changes to a command. Search by title, or by pressing keys. The ⋯ beside the search:
  Edit as JSON, Import, Export, Copy as JSON.
- Owners also see how each layer of `keybindings.json` stands: a file that can't be read, entries skipped and why.

## Rules

- Keys apply in layers: each command's defaults, then the device policy's file, then the Pi's, then the person's, each
  taking keys away (`remove`) and adding its own (`add`). A change naming a command no plugin declares is kept and
  ignored; one holding a key that doesn't parse is skipped whole.
- A key runs the nearest command bound to it from where the focus is (or the view shown, with nothing focused),
  walking outwards to the page; nobody handling it, the key goes on to the browser. Two commands on one key are fine
  where different views handle them.
- Plain keys (no Cmd, Ctrl, Alt or Windows key, no function key) run no command while typing in a text field, but
  for the second step of a two-step key.
- In a terminal, a control key (Ctrl+C, Ctrl+R) is the terminal's; other keys work as anywhere.
- Key names: steps of modifiers (`mod`: Cmd on a Mac, Ctrl elsewhere; `ctrl`, `alt`, `shift`, `super`) and one key
  (`a`-`z`, `0`-`9`, `escape`, `enter`, `tab`, `space`, `up`, `f1`-`f12`, unshifted symbols such as `=`, or a physical
  key `[KeyA]`), joined by `+`; two steps one space apart (`mod+; right`).
- The Pi's keys are everyone's defaults: every person signed in reads them; only owners see the files' state.

## Configuration

`keybindings.json` (jsonc: comments and trailing commas read), a map from command id to `{ add, remove }`, `add`
holding keys or `{ key, args? }`, and an optional `$schema`:
- the Pi's, in its config folder beside `pi.json` (`~/.config/pi/server/<name>/keybindings.json`);
- the device policy's, `/etc/pi/keybindings.json` and `/etc/pi/keybindings.d/*.json` (macOS:
  `/Library/Application Support/Pi/`), applied below the Pi's.

An edit reaches every page as it is saved. A file that stops parsing keeps its last good content while the server
runs. `pi-roam config check` reports skipped entries; `pi-roam config` shows a key by its text.

```jsonc
{
	// Cmd+Shift+T no longer opens a terminal; Cmd+Shift+Enter does
	"pi.terminals.new": { "add": ["mod+shift+enter"], "remove": ["mod+shift+t"] }
}
```

## More
The page-side extension points of this plugin and every other, with code: `pi:ui-extension-points`.

`pi:target-api` ("Commands and keys", "28. Configuration files"). Related plugins: `pi.preferences` (where the person's
keys are kept), `pi.mentions` (Go to's search), `pi.layout` (the pane grid's `mod+;` keys), `pi.transcript` (the
composer's Send, Queue and Stop keys).
