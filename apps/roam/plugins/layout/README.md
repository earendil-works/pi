# Pane layout

The pane grid that apps draw their panes in: on a desktop, splits you resize and tab groups whose tabs you reorder,
move and split by dragging; on a phone, one pane at a time under a row of chips. This plugin gives apps the grid and
gives people its tabs, its drags and its keyboard commands.

## What it adds

- **The pane layout** (`PaneLayout`, the component `pi.layout.panes`): a tree of splits and tab groups an app places
  its panes in, the app keeping the tree. The coding app's session area is one: the conversation and the views beside
  it.
- **The band and its tabs as tokens** (`PaneTabBar`, `PaneTab`, `/v1/web/layout`): a plugin replaces either with its
  own look for every pane layout on a desktop, over the model the layout gives (the tabs, the actions, the marks a drop
  and the title row read), keeping the drags, drops and focus.
- **A tab's own menu, open to plugins** (`TabMenuActions`, `/v1/web/layout`): a plugin adds an item for what a tab shows
  (a thing, a place, a side view), in the tab's menu on a desktop and on a phone. An app that places the grid says what
  each pane shows (`Pane.shows`).
- **The pane commands**: focus, move, split, close and zoom a pane, switch tabs, and Select all, in the command menu
  and on keys.

## For people

On a desktop (a viewport of 48rem or more):

- A group shows its panes as tabs. Drag a tab to reorder it, to another group, or to a group's edge to split it off;
  drag a divider to resize. The ⋯ at the band's end ("Tab actions") lists the group's tabs in order, marks the
  current one and offers Close, Close others, Close to the right and Close all when applicable.
- Right-click a tab, in use or not, for its own menu: what plugins offer for it, then its close actions. The ⋯ offers the
  same for the tab its pane shows, under that tab's name.
- Close a tab with its ×, a middle click or the close menu (only a pane that may close).
- A pending tab (a preview, its title in italics) is replaced by the next preview opened in its group until you keep
  it with a double-click on its tab.
- A dot on a tab, "New" for a screen reader, marks a pane new to you.
- Choosing a tab is a step Back returns from; a press inside another pane moves the focus there in place.

On a phone: one pane at a time under its chips; tap a chip or swipe to the neighbour (a double tap keeps a pending
pane). The same ⋯ opens a sheet of all open panes and the shown pane's close actions. Where a plugin offers something for
a pane, its row has a ⋯ that turns the sheet to that pane's page (an arrow goes back to the list).

The commands act on the focused pane, the keys two steps behind `mod+;` (Cmd on a Mac, Ctrl elsewhere):

| Command | Keys after `mod+;` |
| --- | --- |
| Focus the pane to the left, right, above, below | arrows |
| Move the pane left, right, up, down | shift+arrows |
| Split the pane to the right / down | `\` / `-` |
| Close the pane | `w` |
| Zoom the pane (its group alone, again to end) | `z` |
| Previous tab / next tab | `[` / `]` |
| Go to tab… (the nth of its group) | `1` to `9` |

Select all (`mod+a`) selects the focused pane's selectable region (a transcript's text); in a text field it selects
the field's text, and in a pane without one the browser selects as it does.

## Rules

- On a phone no pane command is handled: one pane shows at a time.
- Each command applies only where it can: a move or focus only toward a neighbouring group, a split only while the
  pane shares its group, the tab commands only in a group of two tabs or more.
- Layouts nest (a grid inside a pane): drops go to the innermost layout's own groups, and its commands act there.
- The arrangement is the app's to keep: the layout tells it each change, so it survives a reload of this plugin.
- `mod+;` types no character: off a Mac it reaches the commands from a terminal pane too.

## More
The page-side extension points of this plugin and every other, with code: `pi:ui-extension-points`.

`pi:target-api` ("The pane grid"), `pi:page` ("Phone and desktop", "Commands and keys"); related plugins: `pi.coding`
(its session area), `pi.commands` (the command menu and keys).
