// SPDX-License-Identifier: AGPL-3.0-only
/**
 * starterPicker.ts
 *
 * The starter tabs chooser (1.12.0), drawn the same way over Gmail
 * (modals/starterModal.ts) and on the options page. Three layers, as in the
 * preview the owner approved on 2026-12-07: your labels, one pack, tidy-up
 * tabs. Nothing is picked for the user; "Add" stays off until something is.
 *
 * Every node is made with createElement and every string set with
 * textContent: label names are the user's data.
 */

import { Tab } from '../utils/storage';
import {
    SidebarLabel,
    StarterChoice,
    StarterPack,
    TIDY_ITEMS,
    TidyItem,
    countStarterAdditions,
    isOnBar,
    packTip,
    starterPacks,
    teamDomain,
} from './starterTabs';

/** How many of the user's labels show before "Show more". */
export const LABELS_SHOWN = 12;

export interface StarterPickerOptions {
    /** The user's labels not yet on the bar, busiest first. Empty hides the layer. */
    labels: SidebarLabel[];
    email: string | null;
    /** The bar as it is now, read whenever the count is worked out. */
    currentTabs: () => readonly Tab[];
    /** Save the choice. A rejection is shown in the picker and the choice is kept. */
    onAdd: (choice: StarterChoice) => Promise<void>;
    onSkip: () => void;
}

export interface StarterPickerHandle {
    element: HTMLElement;
    choice(): StarterChoice;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
}

/**
 * A hover and focus tooltip beside `target`, saying what pressing it does
 * (owner, 2026-12-07). A sibling, not a child, so it is not read as part of
 * the control's name; the control points at it with aria-describedby.
 */
let tipSeq = 0;
function attachTip(holder: HTMLElement, target: HTMLElement, text: string): void {
    const tip = el('span', 'glt-starter-tip', text);
    tip.id = `glt-starter-tip-${++tipSeq}`;
    tip.setAttribute('role', 'tooltip');
    target.setAttribute('aria-describedby', tip.id);
    holder.classList.add('glt-starter-has-tip');
    holder.appendChild(tip);
}

function sectionHead(title: string, hint: string): HTMLElement {
    const h = el('h4', 'glt-starter-h', title);
    h.appendChild(el('span', 'glt-starter-hint', ` · ${hint}`));
    return h;
}

/** The last part of a nested label's name, which is how a tab for it is titled. */
function shortName(name: string): string {
    return name.split('/').pop() || name;
}

export function createStarterPicker(opts: StarterPickerOptions): StarterPickerHandle {
    const picked = new Set<string>();
    let pack: StarterPack['id'] | null = null;
    const tidy = new Map<TidyItem['id'], boolean>(); // id -> with rule
    /** Extra repaint steps a layer registers, run on every change. */
    const updaters: (() => void)[] = [];

    const choice = (): StarterChoice => ({
        labels: opts.labels.map((l) => l.name).filter((n) => picked.has(n)),
        pack,
        tidy: Array.from(tidy, ([id, withRule]) => ({ id, withRule })),
    });

    const root = el('div', 'glt-starter');

    // --- Layer 1: your labels -------------------------------------------------
    const chipButtons: HTMLButtonElement[] = [];
    if (opts.labels.length > 0) {
        const section = el('section', 'glt-starter-section');
        const head = el('div', 'glt-starter-row');
        head.appendChild(sectionHead('Your labels', 'busiest first'));
        const all = el('button', 'glt-starter-link');
        all.type = 'button';
        head.appendChild(all);
        section.appendChild(head);

        const chips = el('div', 'glt-starter-chips');
        opts.labels.forEach((label, i) => {
            const chip = el('button', 'glt-starter-chip');
            chip.type = 'button';
            chip.setAttribute('aria-pressed', 'false');
            chip.title = label.name;
            chip.appendChild(el('span', 'glt-starter-mark', '+'));
            chip.appendChild(el('span', '', shortName(label.name)));
            if (label.count > 0) chip.appendChild(el('span', 'glt-starter-count', String(label.count)));
            if (i >= LABELS_SHOWN) chip.hidden = true;
            chip.addEventListener('click', () => {
                if (picked.has(label.name)) picked.delete(label.name);
                else picked.add(label.name);
                update();
            });
            chipButtons.push(chip);
            chips.appendChild(chip);
        });
        section.appendChild(chips);

        if (opts.labels.length > LABELS_SHOWN) {
            const more = el('button', 'glt-starter-link', `Show ${opts.labels.length - LABELS_SHOWN} more`);
            more.type = 'button';
            more.addEventListener('click', () => {
                chipButtons.forEach((c) => (c.hidden = false));
                more.remove();
            });
            section.appendChild(more);
        }

        all.addEventListener('click', () => {
            const everyPicked = opts.labels.every((l) => picked.has(l.name));
            opts.labels.forEach((l) => (everyPicked ? picked.delete(l.name) : picked.add(l.name)));
            if (!everyPicked) chipButtons.forEach((c) => (c.hidden = false));
            update();
        });
        const paintAll = (): void => {
            const everyPicked = opts.labels.every((l) => picked.has(l.name));
            all.textContent = everyPicked ? 'Clear' : `Add all ${opts.labels.length}`;
        };
        updaters.push(paintAll);
        root.appendChild(section);
    }

    // --- Layer 2: one pack ----------------------------------------------------
    const packs = starterPacks(opts.email);
    const packSection = el('section', 'glt-starter-section');
    packSection.appendChild(sectionHead('How do you use email?', 'pick one, or none'));
    const cards = el('div', 'glt-starter-packs');
    const packButtons = new Map<StarterPack['id'], HTMLButtonElement>();
    for (const p of packs) {
        const card = el('button', 'glt-starter-pack');
        card.type = 'button';
        card.setAttribute('aria-pressed', 'false');
        const name = el('span', 'glt-starter-pack-name');
        name.appendChild(el('span', 'glt-starter-mark', '+'));
        name.appendChild(el('span', '', p.name));
        card.appendChild(name);
        card.appendChild(el('span', 'glt-starter-pack-blurb', p.blurb));
        const list = el('span', 'glt-starter-pack-tabs');
        for (const t of p.tabs) list.appendChild(el('span', 'glt-starter-pack-tab', t.title));
        card.appendChild(list);
        card.addEventListener('click', () => {
            pack = pack === p.id ? null : p.id;
            update();
        });
        packButtons.set(p.id, card);
        const holder = el('div', 'glt-starter-pack-holder');
        holder.appendChild(card);
        attachTip(holder, card, packTip(p));
        cards.appendChild(holder);
    }
    packSection.appendChild(cards);
    const domain = teamDomain(opts.email);
    if (domain) {
        packSection.appendChild(el('p', 'glt-starter-note', `"My team" shows mail from @${domain}.`));
    }
    root.appendChild(packSection);

    // --- Layer 3: tidy-up tabs ------------------------------------------------
    const tidySection = el('section', 'glt-starter-section');
    tidySection.appendChild(sectionHead('Tidy-up tabs', 'keep the clutter in one place'));
    const tidyRows: { item: TidyItem; box: HTMLInputElement; rule: HTMLInputElement | null }[] = [];
    for (const item of TIDY_ITEMS) {
        if (isOnBar(opts.currentTabs(), item.tab.value)) continue;
        const row = el('div', 'glt-starter-tidy');
        const box = el('input');
        box.type = 'checkbox';
        box.id = `glt-starter-tidy-${item.id}`;
        const label = el('label', 'glt-starter-tidy-text');
        label.htmlFor = box.id;
        label.appendChild(el('span', 'glt-starter-tidy-name', item.tab.title));
        label.appendChild(el('code', 'glt-starter-tidy-query', item.shows));
        row.append(box, label);
        let rule: HTMLInputElement | null = null;
        if (item.rule) {
            const ruleLabel = el('label', 'glt-starter-tidy-rule');
            rule = el('input');
            rule.type = 'checkbox';
            rule.disabled = true;
            ruleLabel.append(rule, el('span', '', item.rule.text));
            row.appendChild(ruleLabel);
        }
        const ruleBox = rule;
        box.addEventListener('change', () => {
            if (box.checked) tidy.set(item.id, !!ruleBox?.checked);
            else tidy.delete(item.id);
            update();
        });
        ruleBox?.addEventListener('change', () => {
            if (tidy.has(item.id)) tidy.set(item.id, ruleBox.checked);
            update();
        });
        attachTip(row, box, item.tip);
        tidyRows.push({ item, box, rule: ruleBox });
        tidySection.appendChild(row);
    }
    if (tidyRows.some((r) => r.rule)) {
        tidySection.appendChild(el('p', 'glt-starter-note', 'Rules run once cleanup is set up in Automation rules.'));
    }
    if (tidyRows.length > 0) root.appendChild(tidySection);

    // --- Footer -----------------------------------------------------------------
    const error = el('p', 'glt-starter-error');
    error.setAttribute('role', 'alert');
    error.hidden = true;
    const foot = el('div', 'glt-starter-foot');
    const skip = el('button', 'glt-starter-skip', 'Skip for now');
    skip.type = 'button';
    skip.addEventListener('click', () => opts.onSkip());
    const add = el('button', 'glt-starter-add primary-btn btn-primary');
    add.type = 'button';
    // Why "Add" stays off when something is picked (1.12.0, ADR-049).
    const allThere = el('p', 'glt-starter-allthere', 'Already on your bar.');
    allThere.setAttribute('role', 'status');
    allThere.hidden = true;
    foot.append(skip, allThere, add);
    root.append(error, foot);

    let busy = false;
    add.addEventListener('click', () => {
        if (busy || add.disabled) return;
        busy = true;
        error.hidden = true;
        add.disabled = true;
        add.textContent = 'Adding…';
        opts.onAdd(choice())
            .catch((e: unknown) => {
                error.textContent =
                    e instanceof Error && e.message
                        ? `Nothing was added: ${e.message}`
                        : 'Nothing was added. Please try again.';
                error.hidden = false;
            })
            .finally(() => {
                busy = false;
                update();
            });
    });

    function update(): void {
        for (const chip of chipButtons) {
            const on = picked.has(chip.title);
            chip.setAttribute('aria-pressed', String(on));
            chip.querySelector('.glt-starter-mark')!.textContent = on ? '✓' : '+';
        }
        for (const [id, card] of packButtons) {
            const on = pack === id;
            card.setAttribute('aria-pressed', String(on));
            card.querySelector('.glt-starter-mark')!.textContent = on ? '✓' : '+';
        }
        for (const { item, box, rule } of tidyRows) {
            box.checked = tidy.has(item.id);
            if (rule) {
                rule.disabled = !box.checked;
                if (!box.checked) rule.checked = false;
            }
        }
        updaters.forEach((u) => u());
        if (busy) return;
        const picks = choice();
        const n = countStarterAdditions(picks, opts.currentTabs(), opts.email);
        add.disabled = n === 0;
        allThere.hidden = !(n === 0 && (picks.labels.length > 0 || picks.pack !== null || picks.tidy.length > 0));
        add.textContent = n === 0 ? 'Add tabs' : n === 1 ? 'Add 1 tab' : `Add ${n} tabs`;
    }

    update();
    return { element: root, choice };
}
