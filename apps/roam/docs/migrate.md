# Migrating a Pi to Pi Roam's first release

Pi Roam's first release starts its stored data clean: every table, document and kind is declared once, at version 1
([ERNDL-1192](https://linear.app/earendil/issue/ERNDL-1192)). A Pi made before that keeps its data, but converts it
once with `pi-roam migrate`. This page is the how-to, written so you or your agent can follow it step by step.

A Pi made by the first release or later needs nothing.

## Do you need it

Start your Pi with the new build. If it says

```text
pi-roam: <data directory> holds a Pi's data from before Pi Roam's first release: convert it first with pi-roam migrate
```

this page is for you. Nothing was changed by that refused start.

## What the command does

- It works on a stopped Pi only, and refuses one whose server still runs, or with a restore pending.
- It never edits your data directory in place. It copies it beside it (`<data>.migrating`), converts and checks the
  copy, then swaps: your old directory stays, renamed to `<data>.pre-reset-<time>`. Delete that once you're happy.
- It refuses anything it doesn't recognise, changing nothing, and says why.
- Your user plugins' data is left as it is.
- `--dry-run` does everything except the swap, then removes the copy.

What goes: the old backup sync state (the next backup uploads in full), the stores' outboxes, and data of built-in
plugins that no longer exist (old notes, HTML pages, document versions).

## Before you start

The command converts data written by **the last build before the reset**: main at commit `4b44326bab`. If your Pi
last ran an older build, its data is behind, and the command refuses it ("behind the pre-reset build's …: start this Pi
once with the pre-reset build"). Then run that Pi once on that commit first, so its own migrations run, and stop it
again. A desktop app's Pi too: quit the app, the checkout runs the same Pi (the same data directory).

```sh
git -C <your pi checkout> fetch origin
git -C <your pi checkout> checkout 4b44326bab
cd <your pi checkout> && npm ci --ignore-scripts && npm run build
cd apps/roam && node --conditions=source src/bin.ts [--pi <name> | --dir <path>] start   # wait until it runs
node --conditions=source src/bin.ts [--pi <name> | --dir <path>] stop
```

Every Pi of the machine is its own data directory: `pi-roam list` names them. Migrate each one.

## From a checkout (Linux, macOS, Windows)

```sh
# 1. stop the Pi (and every app that starts it, the desktop app included)
pi-roam [--pi <name> | --dir <path>] stop

# 2. the new build
git -C <your pi checkout> checkout main && git -C <your pi checkout> pull
cd <your pi checkout> && npm ci --ignore-scripts && npm run build

# 3. try it, then do it
cd apps/roam
node --conditions=source src/bin.ts [--pi <name> | --dir <path>] migrate --dry-run
node --conditions=source src/bin.ts [--pi <name> | --dir <path>] migrate

# 4. start it again
node --conditions=source src/bin.ts [--pi <name> | --dir <path>] start
```

With the command-line install (`pi-roam` on your PATH), update it, then run `pi-roam [--pi <name>] migrate --dry-run`
and `pi-roam [--pi <name>] migrate`.

## With the macOS app

The app carries its own Pi Roam; it puts no `pi-roam` on your PATH. Run the new app's own copy:

1. Quit the old app. Answer **Stop** when it asks about the Pis, so none keeps running (check with the commands
   below: `list` shows each Pi's state).
2. Install the new app, but don't open it yet.
3. Migrate each Pi:

   ```sh
   R="/Applications/Pi Roam.app/Contents/Resources/runtime"
   PI_ROAM="$R/pi-roam/node_modules/@earendil-works/pi-roam/dist/pi-roam.js"
   "$R/node/bin/node" "$PI_ROAM" list
   "$R/node/bin/node" "$PI_ROAM" [--pi <name>] migrate --dry-run
   "$R/node/bin/node" "$PI_ROAM" [--pi <name>] migrate
   ```

4. Open the new app. It signs you in once more (its web view starts a new profile).

## With the Windows app

The Windows app shows a Pi that `pi-roam` runs; it never starts one itself. Stop the Pi, update your `pi-roam`
(the command-line install or your checkout), migrate as above, then start it and open the app. A Pi still run by a
build from before 2026-12-21 (its pipes named `p4-…`) is found and stopped by the new `pi-roam stop` and
`pi-roam restart` too; `pi-roam status` says it runs, and `pi-roam migrate` refuses while it does.

## If something goes wrong

- A refusal changes nothing: read its reasons, fix what it says (stop the server, run the pre-reset build once),
  run it again.
- A failed check also changes nothing: the copy is removed or left as `<data>.migrating` for a look; your directory
  is as it was. Report the output.
- After a migration, going back is only by hand: stop the Pi, move `<data>` aside, rename `<data>.pre-reset-<time>`
  back to `<data>`, and run the pre-reset build. A pre-reset build refuses a converted store, so it never damages it.
- A swap cut off (the machine stopped mid-way) is finished by the next `pi-roam migrate`.
