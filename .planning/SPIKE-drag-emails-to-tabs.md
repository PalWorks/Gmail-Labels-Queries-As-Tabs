# Spike: dragging emails onto a tab

Last updated: 2026-12-03T04:58:38+00:00

Requested 2026-12-02 in the uninstall survey (Brazil): "Faltou permitir mover/arrastar os
emails para o Tab" (it lacked moving or dragging emails onto a tab).

## What was measured

Against live Gmail on 2026-12-03, headless Chrome on a copy of a signed-in profile, the 1.9.1
build loaded, driven through the real input pipeline (`page.mouse`, not dispatched events).
The first inbox row was dragged onto a tab of ours and released there. Nothing was dropped on
a Gmail label, so no mail changed: 53 rows before and after, still on `#inbox`.

**Table SP1: Findings**

| Question | Answer |
|---|---|
| Is Gmail's row drag HTML5 drag and drop? | No. Rows carry `draggable="false"` and no `dragstart`, `dragover` or `drop` fired anywhere. Gmail drives the drag from mouse events itself |
| Can we tell a Gmail drag is in progress? | Yes. Gmail appends a proxy to `<body>` reading "Move 1 conversation", and sets a closed-hand cursor on `<body>` |
| Does our tab see the pointer during the drag? | Yes: `mouseover`, `mouseenter` and `mousemove` reach it, so it can light up as a target |
| Does our tab see the release? | Not on the tab: Gmail takes the `mouseup`. [Unverified] A capture-phase listener on `window` should see it first; not yet measured |
| Does releasing over our tab do anything today? | No. Gmail treats it as a drop on nothing |

## What is not known yet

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

**Recommendation:** run the menu-driving test on a throwaway message in the canary account,
with the owner's go-ahead, before any build work.
