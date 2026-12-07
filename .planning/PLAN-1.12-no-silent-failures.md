# PLAN 1.12: no silent dead ends

Written 2026-12-07T15:05:40+00:00. Owner's decision the same day (Tables R1 and R2 of that
session): Option B for drops on tabs that are not labels, and all six steps below. Recorded as
ADR-048 and ADR-049.

## The problem

Something the user does with the extension sometimes does nothing, and nothing says why. The
owner's example: a starter tab (Meetings, a saved search) took no drop, silently, and that reads
as "the extension is broken".

## Measured first (2026-12-07, live, in the 9226 browser)

| Question | Answer |
|---|---|
| Does Gmail's "Move to" menu offer the inbox? | Yes, in the inbox, a category tab and a label view: an item with no `title` whose text is the inbox's name, plus a hidden twin (`display: none`). Label items carry `title`; this one does not |
| And in a search or Sent? | No "Move to" there. The toolbar has a "Move to Inbox" button with no `jslog` |
| How is a row starred? | The row's star, `span.T-KT[role=button]`, takes a dispatched press. Not starred carries class `aXw`; starred loses it (and gains `xj`). `aria-label` is "Not starred" / "Starred" |
| Can a renamed or deleted label be detected? | Not reliably. `#label/NoSuch` shows "There are no conversations with this label", the same as an empty label, and the Atom feed answers 200 with `fullcount 0` for both. Only Gmail's own label menu knows, which a drop already opens |

## Steps

1. **One notice** (`src/modules/notice.ts`) for every surface, in three kinds: `ok` (green,
   tick, 1.8 s), `info` (grey, 5 s), `error` (red, 8 s, a close cross, `role=alert`). An optional
   action button. Hovering or focusing it holds it. One at a time. The same element and classes
   on the options page (options.css carries the block, as with the starter chooser). The old
   bottom-centre write-failure notice becomes this.
2. **Drops** (`dropToTab.ts`):
   - Inbox tab: "Move to" then the inbox item, or the toolbar's "Move to Inbox" where there is
     no "Move to". From the inbox or a category it is already there. Measured live afterwards:
     from a label view Gmail adds the inbox and keeps the label, so the drop setting does not
     apply and no exception is needed.
   - Starred tab: the row's own star. Already starred says so.
   - Any other tab that is not a label lights as refused while dragged over, and a drop there
     says why, in red.
   - A drop with none of Gmail's drag signs says so, in red, as well as in the health row.
   - Red for every failure outcome; grey stays for "the list changed" and "others are ticked".
   - A drop that finds the label missing marks that tab for the rest of the page's life.
3. **Shortcuts**: a number with no tab says so (grey); with shortcuts off, the first press on a
   page says they are off (grey). The key is still left alone.
4. **Starter tabs**: a choice whose tabs are all on the bar already says so beside the button.
5. **Health in Gmail**: the first time a definite break is recorded (not a slow menu, not a
   view with no list), one red notice with "Copy diagnostics", once per problem, again only
   after it has worked in between. Drops are left out: a drop already speaks for itself.
6. **No browser pop-ups**: every `alert()` becomes a notice; a guard test keeps them out.
   `confirm()` stays where it asks before something irreversible.
7. **Tests**: unit tests for each, the layout audit gains the notice, and a live run in 9226
   with a throwaway message.
