# Spike: dragging emails onto a tab

Last updated: 2026-12-03T05:54:42+00:00

Requested 2026-12-02 in the uninstall survey (Brazil): "Faltou permitir mover/arrastar os
emails para o Tab" (it lacked moving or dragging emails onto a tab).

## What was measured

Against live Gmail on 2026-12-03, headless Chrome on a copy of a signed-in profile, the 1.10.0
build loaded, driven through the real input pipeline (`page.mouse`, not dispatched events).
The first inbox row was dragged onto a tab of ours and released there. Nothing was dropped on
a Gmail label, so no mail changed: 53 rows before and after, still on `#inbox`.

**Table SP1: Findings**

| Question | Answer |
|---|---|
| Is Gmail's row drag HTML5 drag and drop? | No. Rows carry `draggable="false"` and no `dragstart`, `dragover` or `drop` fired anywhere. Gmail drives the drag from mouse events itself |
| Can we tell a Gmail drag is in progress? | Yes. Gmail appends a proxy to `<body>` and sets a closed-hand cursor on `<body>`. The proxy's words change with the view ("Move 1 conversation" in the inbox, "Label 1 conversation" in a search) and with the language, so the cursor is the signal to use, not the text |
| Does our tab see the pointer during the drag? | Yes: `mouseover`, `mouseenter` and `mousemove` reach it, so it can light up as a target |
| Does our tab see the release? | Not on the tab: Gmail takes the `mouseup`. A capture-phase listener on `window` does see it, with the pointer over the tab (measured 2026-12-03, second run) |
| Does releasing over our tab do anything today? | No. Gmail treats it as a drop on nothing |

## Second run, 2026-12-03, in the owner's browser

The owner's Chrome, with the 1.10.0 build and Hiver loaded, driven through CDP without taking
focus. A throwaway message was mailed to the account for the test and deleted afterwards.

**Table SP3: Applying the label with dispatched events**

| Step | Event source | Result |
|---|---|---|
| Tick the conversation's checkbox | Dispatched `mousedown`, `mouseup`, `click` | Ticked |
| Open the toolbar's "Labels" menu | Same | Opened, listing every label as a `menuitemcheckbox` |
| Click "Bills/Finance" in it | Same | Gmail applied the label at once and closed the menu; a `label:bills-finance` search found the message |
| The reverse, to clean up | Same | Label removed; the message then deleted |

So the open question below is answered: a content script can apply a label through Gmail's
own menu, with no API and no new host. What remains is design: whether a drop on a tab means
"add this label" (the Labels menu) or "move here" (the "Move to" menu, which also takes the
conversation out of the inbox, as a drop on Gmail's own sidebar does), and a canary check for
the menu, which Gmail could change.

## What was not known at the first run

How to apply the label once the drop is detected. The extension has no Gmail API and must not
gain a new host (AGENTS.md constraint 1), so it would have to drive Gmail's own "Move to" or
"Labels" menu for the dragged conversation. Gmail closes its menus on `mousedown` and ignores
some dispatched events (the 1.7.0 label menu item, which only a real mouse exposed). Whether
dispatched events can drive those menus from the content script is the open question, and
answering it means labelling a real message in a test account and then removing the label.

## Options

**Table SP2: Ways to apply the label**

| Option | Pros | Cons |
|---|---|---|
| Drive Gmail's "Move to" menu after the drop | Same result as dropping on a sidebar label; no new permission | Depends on dispatched events working on Gmail's menus; needs a canary check |
| Treat the drop as "open this tab with the conversation selected" | No menu driving at all | Not what the user asked for |
| Do not build it | Nothing to break | The request stays open |

**Recommendation (updated after the second run):** build it as "Move to", matching what a
drop on Gmail's own sidebar does, for label tabs only (a search tab has no single label to
apply), with Undo from Gmail's own snackbar, and a canary check that the Labels and Move to
menus still list labels as `menuitemcheckbox` and `menuitem`.
