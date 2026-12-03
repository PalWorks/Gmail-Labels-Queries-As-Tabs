// SPDX-License-Identifier: AGPL-3.0-only
export {};
/**
 * gmailHash.test.ts
 *
 * The one decoder every Gmail hash goes through (src/utils/gmailHash.ts).
 */
import { advancedSearchToSearchHash, decodeGmailHashSegment, hashTabTarget, viewOfHash } from '../src/utils/gmailHash';
import { deriveTitleFromUrl } from '../src/modules/tabManager';
import { tabToGmailLabel } from '../src/modules/rules';

describe('decodeGmailHashSegment', () => {
    test.each([
        ['Team+Updates', 'Team Updates'],
        ['Parent%2FChild', 'Parent/Child'],
        ['C%2B%2B', 'C++'],
        ['is%3Aunread+from%3Aboss', 'is:unread from:boss'],
        ['100%', '100%'],
        ['caf%C3%A9', 'café'],
    ])('%s reads as %s', (raw, expected) => {
        expect(decodeGmailHashSegment(raw)).toBe(expected);
    });
});

describe('callers use it', () => {
    test('a pasted label URL with a literal plus gets the right title', () => {
        expect(deriveTitleFromUrl('#label/C%2B%2B')).toBe('C++');
    });

    test('a hand-typed hash with a stray percent does not break rule targets', () => {
        expect(() => tabToGmailLabel({ id: 'a', title: 'x', type: 'hash', value: '#label/100% done' })).not.toThrow();
        expect(tabToGmailLabel({ id: 'a', title: 'x', type: 'hash', value: '#label/100% done' })).toBe('100% done');
    });
});

// Each expected query is what Gmail itself wrote in the search box for the
// same link, measured against live Gmail on 2026-12-03, with two deliberate
// differences: the words of "Has the words" are always grouped in parentheses
// (Gmail groups them only around OR, and the meaning is the same), and the
// date window becomes a rolling newer_than:.
describe('advancedSearchToSearchHash', () => {
    const search = (q: string): string => `#search/${encodeURIComponent(q).replace(/%20/g, '+')}`;

    test.each([
        [
            'from=alice&to=bob&subject=hello+world&subset=all&has=foo+bar&hasnot=baz&within=1d&size=2&sizeoperator=s_sl&sizeunit=s_smb',
            'from:alice to:bob subject:(hello world) (foo bar) -baz larger:2M',
        ],
        ['subset=inbox&has=foo&within=1d&size=5&sizeoperator=s_ss&sizeunit=s_skb', 'in:inbox foo smaller:5K'],
        ['subset=starred&has=foo&within=1y', 'is:starred foo'],
        ['subset=unread&has=foo', 'is:unread foo'],
        ['subset=all&has=foo&attach=true&within=1d', 'foo has:attachment'],
        ['subset=all&hasnot=a+b&has=foo&within=1d', 'foo -{a b}'],
        ['subset=all&from=alice+smith&has=foo&within=1d', 'from:(alice smith) foo'],
        ['subset=all&has=foo&size=300&sizeoperator=s_sl&sizeunit=s_sb&within=1d', 'foo larger:300'],
        ['subset=all&has=label%3Awork+OR+label%3Ahome&within=1d', '(label:work OR label:home)'],
        // The tab a user reported on 2026-12-02, with the date Gmail's form adds.
        [
            'subset=all&has=has%3Agreen-check&within=1m&sizeoperator=s_sl&sizeunit=s_smb&date=2026/12/02',
            'has:green-check newer_than:1m',
        ],
        ['subset=all&has=foo&within=1w&date=2026%2F11%2F15', 'foo newer_than:7d'],
    ])('#advanced-search/%s searches %s', (params, query) => {
        expect(advancedSearchToSearchHash(`#advanced-search/${params}`)).toBe(search(query));
    });

    test('the search it builds reads back as the same query', () => {
        const hash = advancedSearchToSearchHash('#advanced-search/subset=all&has=C%2B%2B+100%25&within=1d')!;
        expect(decodeGmailHashSegment(hash.slice('#search/'.length))).toBe('(C++ 100%)');
    });

    test.each([
        ['not an advanced search', '#search/foo'],
        ['a label in the Search dropdown', '#advanced-search/subset=Work&has=foo'],
        ['a key it does not know', '#advanced-search/has=foo&query=bar'],
        ['a size that is not a number', '#advanced-search/has=foo&size=big'],
        ['a date window it does not know', '#advanced-search/has=foo&within=5y&date=2026/12/02'],
        ['nothing to search for', '#advanced-search/subset=all&within=1d&sizeoperator=s_sl&sizeunit=s_smb'],
    ])('leaves the link alone for %s', (_why, hash) => {
        expect(advancedSearchToSearchHash(hash)).toBeNull();
        expect(hashTabTarget(hash)).toBe(hash);
    });
});

describe('viewOfHash (1.10.0 audit)', () => {
    test.each([
        ['#label/Work/FMfcgzQbgClcJBgGqJVCRrRqQpgLDLPG', '#label/Work'],
        ['#search/is%3Aunread/FMfcgzQbgClcJBgG', '#search/is%3Aunread'],
        ['#inbox/1a23ad5d468a718a', '#inbox'],
        ['#label/Work/p2', '#label/Work'],
        ['#label/Bills%2FFinance', '#label/Bills%2FFinance'],
        ['#starred', '#starred'],
    ])('%s shows the view %s', (hash, view) => {
        expect(viewOfHash(hash)).toBe(view);
    });
});
