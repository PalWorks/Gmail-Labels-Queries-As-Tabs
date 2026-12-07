// SPDX-License-Identifier: AGPL-3.0-only
/**
 * missingLabels.ts
 *
 * Label tabs whose label Gmail no longer has, as far as this page has seen
 * (1.12.0, ADR-049). A renamed or deleted label cannot be detected up front:
 * measured 2026-12-07, Gmail shows "There are no conversations with this
 * label" for a label that does not exist, exactly as for an empty one, and
 * its Atom feed answers the same way for both. Gmail's own label menu does
 * know, and a drop already opens it; when a drop finds the label missing, its
 * tab is marked here, with a warning dot and a tooltip, until the page
 * reloads or the tab is edited.
 *
 * Kept in memory only: nothing about labels is stored or sent.
 */

const missing = new Set<string>();
let onChange: (() => void) | null = null;

function key(label: string): string {
    return label.trim().toLowerCase();
}

/** Who to tell when the set changes, so the bar can redraw. */
export function setMissingLabelsListener(listener: (() => void) | null): void {
    onChange = listener;
}

export function markLabelMissing(label: string): void {
    const k = key(label);
    if (!k || missing.has(k)) return;
    missing.add(k);
    onChange?.();
}

export function isLabelMissing(label: string): boolean {
    return missing.has(key(label));
}

/** Forget a label, when its tab is edited or the label is seen working again. */
export function clearLabelMissing(label: string): void {
    if (missing.delete(key(label))) onChange?.();
}

/** Test-only reset. */
export function resetMissingLabelsForTests(): void {
    missing.clear();
    onChange = null;
}
