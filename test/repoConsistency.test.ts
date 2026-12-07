// SPDX-License-Identifier: AGPL-3.0-only
export {};
/**
 * repoConsistency.test.ts
 *
 * Guards against documentation and stylesheets drifting away from the code.
 *
 * Both failure modes have already happened here. In v1.4.0 five documents
 * still said the extension made "zero external network requests" months after
 * a feedback relay shipped, including AGENTS.md rule 1 — which would have told
 * the next agent that the feedback feature was a blocking defect to remove.
 * And five CSS rules survived the components they styled, found only by
 * reading the stylesheet line by line.
 *
 * Prose cannot be typechecked, but the specific claims that matter can be.
 */

import * as fs from 'fs';
import * as path from 'path';

const ROOT = path.join(__dirname, '..');

function read(rel: string): string {
    return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function walk(dir: string, predicate: (name: string) => boolean): string[] {
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git') return [];
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) return walk(full, predicate);
        return predicate(entry.name) ? [full] : [];
    });
}

/**
 * Point-in-time records, not current guidance. A phase plan is a log of what
 * was decided in March; rewriting it to match September would destroy the
 * record. `.planning/phases/README.md` says so where a reader will find it.
 */
const ARCHIVED = (rel: string): boolean => rel.startsWith('.planning/phases/') || rel === 'IMPLEMENTATION_PLAN.md';

const MARKDOWN = walk(ROOT, (n) => n.endsWith('.md'))
    .filter((f) => !f.includes(`${path.sep}website${path.sep}`))
    .map((f) => path.relative(ROOT, f).split(path.sep).join('/'));

const LIVE_DOCS = MARKDOWN.filter((rel) => !ARCHIVED(rel));

// ---------------------------------------------------------------------------
// Claims the code contradicts
// ---------------------------------------------------------------------------

describe('documentation claims match the code', () => {
    test('finds the documents it is meant to check', () => {
        expect(MARKDOWN).toContain('README.md');
        expect(MARKDOWN).toContain('AGENTS.md');
        expect(MARKDOWN).toContain('SECURITY.md');
        expect(MARKDOWN.length).toBeGreaterThan(10);
    });

    test('the extension really does contact an external origin', () => {
        // The premise of the next test. If the feedback relay is ever removed,
        // this fails first and tells you to relax the claim check rather than
        // leaving a guard that silently guards nothing.
        const feedback = read('src/modules/feedback.ts');
        expect(feedback).toMatch(/https:\/\/[a-z0-9.-]+\//i);
    });

    test('no document claims the extension makes no network requests', () => {
        const FORBIDDEN = [
            /zero external network requests/i,
            /no external network requests/i,
            /makes no network requests/i,
            /never makes (?:any )?network requests/i,
            /does not make (?:any )?network requests/i,
        ];

        // A superseded ADR keeps its original title on purpose: the record of
        // what was once decided is the point of an ADR. What matters is that
        // the section says it no longer holds.
        const SUPERSEDED = /superseded|amended by|no longer|used to|previously|was corrected|becomes|until v1\.\d/i;

        // Quoting the claim in order to discuss it is not making it. A plan
        // that says it will guard against "zero external network requests",
        // or an ADR naming the decision it retired, must not trip this.
        const quotedClaim = (line: string, re: RegExp): boolean => {
            const m = re.exec(line);
            if (!m) return false;
            const before = line[m.index - 1];
            const after = line[m.index + m[0].length];
            return (before === '"' && after === '"') || (before === '`' && after === '`');
        };

        const offenders: string[] = [];
        for (const rel of LIVE_DOCS) {
            const lines = read(rel).split('\n');
            const headings = lines.flatMap((l, i) => (/^#{1,3} /.test(l) ? [i] : []));

            lines.forEach((line, i) => {
                const hit = FORBIDDEN.find((re) => re.test(line));
                if (!hit) return;
                if (quotedClaim(line, new RegExp(hit.source, 'i'))) return;

                // Judge the whole enclosing section, not a fixed window: an
                // ADR states its supersession in a paragraph at the end, which
                // can be a long way below the title that carries the claim.
                const start = headings.filter((h) => h <= i).pop() ?? 0;
                const end = headings.find((h) => h > i) ?? lines.length;
                if (SUPERSEDED.test(lines.slice(start, end).join('\n'))) return;

                offenders.push(`  ${rel}:${i + 1}  ${line.trim()}`);
            });
        }

        if (offenders.length > 0) {
            throw new Error(
                `Documents claim the extension makes no network requests, but it contacts a ` +
                    `feedback relay when the user presses Send:\n${offenders.join('\n')}`
            );
        }
    });

    test('the claim check still fires on an unquoted assertion', () => {
        // Mutation check: the exemptions above must not have neutered it.
        const FORBIDDEN = /zero external network requests/i;
        const asserted = 'The extension makes zero external network requests.';
        const quoted = 'Guard against the "zero external network requests" claim.';

        const isQuoted = (line: string): boolean => {
            const m = FORBIDDEN.exec(line);
            if (!m) return false;
            const b = line[m.index - 1];
            const a = line[m.index + m[0].length];
            return (b === '"' && a === '"') || (b === '`' && a === '`');
        };

        expect(FORBIDDEN.test(asserted) && !isQuoted(asserted)).toBe(true);
        expect(FORBIDDEN.test(quoted) && !isQuoted(quoted)).toBe(false);
    });

    test('the manifest and package versions agree', () => {
        const manifest = JSON.parse(read('manifest.json'));
        const pkg = JSON.parse(read('package.json'));
        expect(manifest.version).toBe(pkg.version);
    });
});

// ---------------------------------------------------------------------------
// Paths referenced in prose
// ---------------------------------------------------------------------------

describe('documentation points at files that exist', () => {
    /** Directories whose contents docs link to; anything else is a URL or anchor. */
    // No 'website/': the marketing site moved to PalWorks/Gmail-Labels-As-Tabs
    // in v1.5.0, so a backticked `website/...` in prose now names a path in
    // another repository and cannot be resolved from here. Markdown links to
    // it are still caught below, which is the case that would mislead.
    const REPO_DIRS = ['src/', 'test/', 'scripts/', 'worker/', '.planning/', '.github/', 'store-assets/'];

    function referencedPaths(text: string): string[] {
        const out = new Set<string>();

        // Markdown links: [label](path)
        for (const m of text.matchAll(/\]\(([^)\s]+)\)/g)) {
            const target = m[1].split('#')[0];
            if (!target || /^[a-z]+:/i.test(target)) continue;
            out.add(target);
        }
        // Inline code spans that look like repo paths
        for (const m of text.matchAll(/`([^`\n]+)`/g)) {
            const candidate = m[1].trim();
            if (REPO_DIRS.some((d) => candidate.startsWith(d)) && !candidate.includes(' ')) out.add(candidate);
        }
        return [...out];
    }

    /** Documented on purpose, absent on purpose. */
    const INTENTIONALLY_ABSENT = new Set(['.env.local']);

    test('every repo path named in a document resolves', () => {
        const missing: string[] = [];

        for (const rel of LIVE_DOCS) {
            const docDir = path.dirname(path.join(ROOT, rel));
            for (const target of referencedPaths(read(rel))) {
                // Skip globs, wildcards and shell fragments.
                if (/[*?<>|]/.test(target)) continue;
                if (INTENTIONALLY_ABSENT.has(target)) continue;
                const isRepoPath =
                    REPO_DIRS.some((d) => target.startsWith(d)) || /^[A-Za-z0-9_.-]+\.(md|json|js)$/.test(target);
                if (!isRepoPath) continue;
                // A markdown link is relative to its own file; try that first.
                if (fs.existsSync(path.join(docDir, target))) continue;
                if (fs.existsSync(path.join(ROOT, target))) continue;
                missing.push(`  ${rel} -> ${target}`);
            }
        }

        if (missing.length > 0) {
            throw new Error(`Documents reference paths that do not exist:\n${missing.join('\n')}`);
        }
    });
});

// ---------------------------------------------------------------------------
// The source map keeps up with the source
// ---------------------------------------------------------------------------

describe('CONTEXT_MAP covers the source tree', () => {
    const contextMap = read('CONTEXT_MAP.md');

    const modules = [...walk(path.join(ROOT, 'src'), (n) => n.endsWith('.ts'))].map((f) =>
        path.relative(ROOT, f).split(path.sep).join('/')
    );

    test('finds the modules it is meant to check', () => {
        expect(modules).toContain('src/utils/storage.ts');
        expect(modules.length).toBeGreaterThan(20);
    });

    test('every source module appears in the map', () => {
        // This is the check that would have caught five modules added in July
        // and mapped in September.
        const missing = modules.filter((m) => !contextMap.includes(m));
        if (missing.length > 0) {
            throw new Error(
                `These modules are not in CONTEXT_MAP.md, so nobody reading it would know ` +
                    `they exist:\n${missing.map((m) => `  ${m}`).join('\n')}`
            );
        }
    });
});

// ---------------------------------------------------------------------------
// No browser pop-ups (1.12.0, ADR-049)
// ---------------------------------------------------------------------------

describe('nothing says anything through a browser pop-up', () => {
    test('no alert() anywhere in src/: failures and answers use the one notice (notice.ts)', () => {
        // A pop-up blocks the page, looks like nothing else here and, in Gmail,
        // sits over the very thing it is about. confirm() is still allowed: it
        // asks before something that cannot be undone, which is what it is for.
        const offenders = [...walk(path.join(ROOT, 'src'), (n) => n.endsWith('.ts'))].flatMap((file) =>
            fs
                .readFileSync(file, 'utf8')
                .split('\n')
                .map((line, i) => ({ line, n: i + 1 }))
                .filter(({ line }) => /(^|[^\w.'"-])(window\.)?alert\s*\(/.test(line) && !/^\s*(\*|\/\/)/.test(line))
                .map(({ n }) => `${path.relative(ROOT, file)}:${n}`)
        );
        expect(offenders).toEqual([]);
    });
});

// ---------------------------------------------------------------------------
// Dead CSS
// ---------------------------------------------------------------------------

describe('no stylesheet rule outlives what it styled', () => {
    const STYLESHEETS = ['src/options.css', 'src/welcome.css', 'src/ui/toolbar.css'];

    /**
     * Classes nothing in this repo mentions by name, and why that is correct.
     * Everything else must appear somewhere in the source.
     */
    const EXTERNALLY_APPLIED = new Set<string>([
        // Applied by the browser or by Gmail, not by our code. Empty today;
        // kept because the next such class should be named here with a reason
        // rather than silently tolerated.
    ]);

    /**
     * Some class names are built at runtime from a prefix plus a token, e.g.
     * `tab-color-${color}` in colors.ts. The full name never appears in the
     * source, but the prefix does, and a prefix that appears nowhere at all is
     * still the thing worth reporting.
     */
    const MIN_PREFIX = 8;
    function isReferenced(name: string, haystack: string): boolean {
        if (haystack.includes(name)) return true;
        let prefix = name;
        while (prefix.includes('-')) {
            prefix = prefix.slice(0, prefix.lastIndexOf('-') + 1);
            if (prefix.length >= MIN_PREFIX && haystack.includes(prefix)) return true;
            prefix = prefix.slice(0, -1);
        }
        return false;
    }

    function classNames(css: string): string[] {
        // Strip comments so a commented-out rule is not counted as live.
        const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
        const names = new Set<string>();
        for (const m of withoutComments.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)) names.add(m[1]);
        return [...names];
    }

    const sources = [
        ...walk(path.join(ROOT, 'src'), (n) => n.endsWith('.ts') || n.endsWith('.html')),
        ...walk(path.join(ROOT, 'test'), (n) => n.endsWith('.ts')),
        ...walk(path.join(ROOT, 'scripts'), (n) => n.endsWith('.mjs') || n.endsWith('.html')),
    ]
        .map((f) => fs.readFileSync(f, 'utf8'))
        .join('\n');

    test('reads the stylesheets and the sources', () => {
        STYLESHEETS.forEach((s) => expect(fs.existsSync(path.join(ROOT, s))).toBe(true));
        expect(sources).toContain('force-dark');
        expect(sources.length).toBeGreaterThan(50_000);
    });

    test.each(STYLESHEETS)('%s mentions no class the code never uses', (sheet) => {
        const css = read(sheet);
        const orphans = classNames(css).filter((name) => !EXTERNALLY_APPLIED.has(name) && !isReferenced(name, sources));

        if (orphans.length > 0) {
            throw new Error(
                `${sheet} styles classes that appear nowhere in src/, test/ or scripts/:\n` +
                    orphans.map((o) => `  .${o}`).join('\n') +
                    '\n\nDelete the rule, or add the class to EXTERNALLY_APPLIED with a reason.'
            );
        }
    });

    test('the detector actually finds an orphan', () => {
        // Mutation check. The name is assembled at runtime so this very file
        // does not contain it and count as a usage.
        //
        // The segments are deliberately not English. An earlier version used
        // 'orphaned-rule-probe-…', and the prefix rule above then matched the
        // literal 'orphaned-' the moment a comment elsewhere in src/ described
        // an orphaned content script: a self-check that failed because of
        // prose, which is the least useful kind of red build.
        const name = ['zqx', 'zqy', 'zqz', Date.now().toString(36)].join('-');
        // Derived, never written literally: a literal here would appear in
        // `sources`, since this file is one of them, and the check would
        // fail on itself.
        expect(sources).not.toContain(name.slice(0, name.indexOf('-') + 1));
        const orphans = classNames(`.${name} { color: red; }`).filter((n) => !isReferenced(n, sources));
        expect(orphans).toEqual([name]);
    });

    test('the detector accepts a dynamically composed name', () => {
        // `tab-color-red` never appears literally; `tab-color-` does.
        expect(isReferenced('tab-color-red', 'const c = `tab-color-${color}`;')).toBe(true);
        expect(isReferenced('tab-nonsense-red', 'const c = `tab-color-${color}`;')).toBe(false);
    });

    test('the detector ignores a commented-out rule', () => {
        expect(classNames('/* .old-thing { color: red; } */\n.kept {}')).toEqual(['kept']);
    });
});

// ---------------------------------------------------------------------------
// Extension pages must be themed before they paint
// ---------------------------------------------------------------------------

/**
 * Reported as a black flash: the options page painted its dark base tokens,
 * then its elements, then the real theme once chrome.storage answered.
 *
 * The fix is a synchronous script that stamps the last painted theme before
 * any content is parsed. Its whole value is its position: the same script at
 * the bottom of the page, or deferred, or in the page's own bundle, fixes
 * nothing and looks identical in review. So the position is what is guarded.
 */
describe('every extension page is themed before its content', () => {
    const PAGES = ['src/options.html', 'src/popup.html', 'src/welcome.html'];
    const BOOT = 'js/themeBoot.js';

    /** Position of the boot script relative to the first content element. */
    function bootBeforeContent(html: string): boolean {
        const boot = html.indexOf(BOOT);
        if (boot === -1) return false;
        const bodyOpen = html.search(/<body[^>]*>/i);
        if (bodyOpen === -1 || boot < bodyOpen) return boot !== -1; // in <head> is earlier still
        // The first element inside <body> that is not the script itself.
        const after = html.slice(bodyOpen);
        const firstDiv = after.search(/<(div|main|header|nav|section)\b/i);
        return firstDiv === -1 || boot - bodyOpen < firstDiv;
    }

    test('finds the pages it is meant to check', () => {
        for (const page of PAGES) expect(read(page)).toContain('<body');
    });

    test('each page loads the boot script before anything it would paint', () => {
        const late = PAGES.filter((p) => !bootBeforeContent(read(p)));
        if (late.length > 0) {
            throw new Error(
                `These pages paint before they are themed:\n` +
                    late.map((p) => `  ${p}`).join('\n') +
                    `\n\nLoad ${BOOT} as the first thing inside <body>.`
            );
        }
    });

    test('the position check fails on a page that loads it late', () => {
        // Mutation check: a detector that only looked for the filename would
        // pass on this, and this is the version that does not work.
        const late = `<body>\n<div class="app"></div>\n<script src="${BOOT}"></script>\n</body>`;
        expect(bootBeforeContent(late)).toBe(false);
        const early = `<body>\n<script src="${BOOT}"></script>\n<div class="app"></div>\n</body>`;
        expect(bootBeforeContent(early)).toBe(true);
    });

    test('the boot script is a build entry point, or it ships as nothing', () => {
        expect(read('build.js')).toContain('src/themeBoot.ts');
    });

    test('the options page carries the default theme in its markup', () => {
        // The boot script covers a browser that has painted before. A first
        // ever load has nothing to read, and the options page stylesheet is
        // dark by default, so the markup has to carry the stored default.
        expect(read('src/options.html')).toMatch(/<body[^>]*class="[^"]*theme-light/);
    });
});

// ---------------------------------------------------------------------------
// Every outbound host the extension can reach must be disclosed
// ---------------------------------------------------------------------------

/**
 * The uninstall URL shipped for four versions disclosed in no document, no
 * privacy page and no store listing. It is back by an explicit product
 * decision (ADR-014), so the disclosure is now a build gate rather than a
 * promise: name a host in the service worker and it must appear in every
 * place a user or a reviewer would go looking for it.
 */
describe('outbound hosts are disclosed wherever a user would look', () => {
    const DISCLOSURE_FILES = ['SECURITY.md', 'src/options.html', 'STORE_LISTING.md'];

    /**
     * Every source that can make a request of its own. The service worker was
     * the only one until sender icons, which fetch website icons from the
     * content script when, and only when, the user turned them on.
     */
    const REQUESTING_SOURCES = ['src/background.ts', 'src/modules/senderIcons.ts'];

    function hostsIn(source: string): string[] {
        const urls = source.match(/https?:\/\/[^\s'"`)]+/g) ?? [];
        const hosts: string[] = [];
        for (const u of urls) {
            // A scheme with nothing after it (`'https://' + domain`) is
            // building a URL, not naming a host.
            try {
                const host = new URL(u).host;
                if (host) hosts.push(host);
            } catch {
                /* not a URL on its own */
            }
        }
        return [...new Set(hosts)];
    }

    test('sender icons name the hosts they fetch icons from', () => {
        // The premise of the check below for the second source: if these ever
        // move behind a variable, the disclosure check passes vacuously.
        expect(hostsIn(read('src/modules/senderIcons.ts')).sort()).toEqual(['t0.gstatic.com', 'www.google.com']);
    });

    test('each host a requesting source names is disclosed in every required place', () => {
        const missing = REQUESTING_SOURCES.flatMap((file) => undisclosed(read(file)).map((m) => `${file}: ${m}`));
        if (missing.length > 0) {
            throw new Error(
                'An outbound host is undisclosed:\n' +
                    missing.map((m) => `  ${m}`).join('\n') +
                    '\n\nDisclose it, or remove the host from the source that names it.'
            );
        }
    });

    // Found by the 1.10.0 audit: the options page loaded a web font from
    // fonts.googleapis.com on every open, a request nobody turned on and no
    // privacy text disclosed, because this guard only read the two scripts.
    test('extension pages and stylesheets load nothing from another origin', () => {
        const files = fs
            .readdirSync(path.join(ROOT, 'src'), { recursive: true })
            .map(String)
            .filter((f) => /\.(html|css)$/.test(f))
            .map((f) => path.join('src', f));
        const loads = files.flatMap((file) => {
            const text = read(file);
            const found = [
                ...text.matchAll(
                    /<(?:link|script|img|iframe|source|video|audio)\b[^>]*\b(?:href|src)\s*=\s*["']https?:\/\/[^"']+/gi
                ),
                ...text.matchAll(/url\(\s*["']?https?:\/\/[^)'"]+/gi),
                ...text.matchAll(/@import\s+(?:url\()?["']?https?:\/\/[^)'";]+/gi),
            ];
            return found.map((m) => `${file}: ${m[0].slice(0, 100)}`);
        });
        expect(loads).toEqual([]);
    });

    test('the service worker names at least one outbound host', () => {
        // If this ever goes to zero the guard below passes vacuously, which
        // would be the quiet failure all over again.
        expect(hostsIn(read('src/background.ts')).length).toBeGreaterThan(0);
    });

    /** Returns one line per (host, document) pair where the host is missing. */
    function undisclosed(source: string): string[] {
        return hostsIn(source).flatMap((host) =>
            DISCLOSURE_FILES.filter((file) => !read(file).includes(host)).map(
                (file) => `${host} is not mentioned in ${file}`
            )
        );
    }

    test('each host the service worker names is disclosed in every required place', () => {
        const missing = undisclosed(read('src/background.ts'));
        if (missing.length > 0) {
            throw new Error(
                'An outbound host is undisclosed:\n' +
                    missing.map((m) => `  ${m}`).join('\n') +
                    '\n\nDisclose it, or remove the host from src/background.ts.'
            );
        }
    });

    test('the same check fails on a service worker with an undisclosed host', () => {
        // Mutation check: run the real predicate over a synthetic source whose
        // host is deliberately nowhere in the repo. Without this, a detector
        // that silently found no hosts would let the test above pass forever.
        const fake = `https://undisclosed-${Date.now().toString(36)}.example`;
        expect(undisclosed(`chrome.runtime.setUninstallURL('${fake}/x');`)).toHaveLength(DISCLOSURE_FILES.length);
    });
});

// ---------------------------------------------------------------------------
// Documented test counts must agree with each other
// ---------------------------------------------------------------------------

/**
 * Four live documents each stated a different total (563, 564, 563, 479)
 * within one release, because each was updated at a different moment. None
 * was wrong when written, which is exactly why nobody noticed.
 *
 * This cannot check the real count without running the suite, but it can
 * insist the documents tell one story, which is what catches a partial sweep.
 */
describe('current-state documents agree on the test count', () => {
    // Deliberately not the .planning documents or the CHANGELOG: those are
    // records of a moment and must keep the number that was true then.
    const LIVE_DOCS = ['AUDIT.md', 'ARCHITECTURE.md', 'TESTING.md', 'README.md', 'STORE_LISTING.md'];

    /** "30 suites, 569 tests" and "569 tests across 30 suites" and "569 automated tests". */
    const COUNT = /(\d{3,4})\s+(?:automated\s+)?tests?\b(?!\s+across\s+\d+\s+suites\s+in\s+v1\.)/g;

    function countsIn(rel: string): number[] {
        const lines = read(rel).split('\n');
        const found: number[] = [];
        for (const line of lines) {
            // Release-history bullets and blockquoted refresh notes record
            // what was true at a moment; rewriting them destroys the record.
            if (/^\s*>/.test(line)) continue;
            if (/^\s*-\s+Expanded|^\s*\|\s*v\d/.test(line)) continue;
            for (const m of line.matchAll(COUNT)) found.push(Number(m[1]));
        }
        return found;
    }

    test('every stated total is the same number', () => {
        const stated = new Map<string, number[]>();
        for (const doc of LIVE_DOCS) {
            const counts = countsIn(doc);
            if (counts.length > 0) stated.set(doc, counts);
        }
        const all = [...new Set([...stated.values()].flat())];
        if (all.length > 1) {
            throw new Error(
                'Documents disagree on how many tests there are:\n' +
                    [...stated].map(([d, c]) => `  ${d}: ${c.join(', ')}`).join('\n') +
                    '\n\nUpdate them all, or drop the number from the ones that do not need it.'
            );
        }
        expect(all).toHaveLength(1);
    });

    test('the check would notice a disagreement', () => {
        const a = countsIn('TESTING.md');
        expect(a.length).toBeGreaterThan(0);
        expect(new Set([...a, a[0] + 1]).size).toBeGreaterThan(1);
    });
});

// ---------------------------------------------------------------------------
// The marketing site lives in another repository, and links must survive that
// ---------------------------------------------------------------------------

/**
 * Two GitHub Pages sites answered for this product until v1.5.0. The website
 * was split out into PalWorks/Gmail-Labels-As-Tabs in March 2026, but the
 * `website/` folder left behind here kept deploying a second copy, so the
 * privacy policy existed twice and drifted. The listing named one, the
 * extension's own help button linked to the other, and the policy that was
 * actually correct was on the copy nobody pointed at.
 *
 * The duplicate is gone. What remains is a cross-repository dependency, which
 * nothing in a build can resolve, so these guards pin the one thing that can
 * be checked from here: every URL we ship or publish names the surviving site.
 */
describe('links point at the marketing site that still exists', () => {
    const SITE = 'https://palworks.github.io/Gmail-Labels-As-Tabs/';

    /** Files that can send a user or a reviewer to the marketing site. */
    const OUTWARD_FACING = [
        'STORE_LISTING.md',
        'README.md',
        'SECURITY.md',
        'src/options.html',
        'src/modules/modals/settingsModal.ts',
    ];

    /**
     * A backticked host is being discussed, which the explanation of the
     * retirement has to do; a URL with a scheme is a link somebody can click.
     * Only the second is a defect. Same distinction the doc-claims guard makes.
     */
    function retiredLinks(body: string): string[] {
        return (body.match(/https:\/\/palworks\.github\.io\/[^\s`)|"'<]*/g) ?? []).filter((u) =>
            u.includes('Gmail-Labels-Queries-As-Tabs')
        );
    }

    test('nothing links to the retired Pages site', () => {
        const offenders = OUTWARD_FACING.flatMap((f) => retiredLinks(read(f)).map((u) => `${f}: ${u}`));
        if (offenders.length > 0) {
            throw new Error(
                `These still link to the retired Pages site, which no longer serves:\n` +
                    offenders.map((o) => `  ${o}`).join('\n') +
                    `\n\nUse ${SITE} instead.`
            );
        }
    });

    test('the link detector ignores a backticked mention but catches a link', () => {
        expect(retiredLinks('the old `palworks.github.io/Gmail-Labels-Queries-As-Tabs` site')).toEqual([]);
        expect(retiredLinks('see https://palworks.github.io/Gmail-Labels-Queries-As-Tabs/#/privacy')).toHaveLength(1);
    });

    test('the extension ships a help link to a route that exists on that site', () => {
        const source = read('src/modules/modals/settingsModal.ts');
        expect(source).toContain(`${SITE}contact/`);
        // `#/#contact` is not a route; it silently degrades to the homepage.
        // Checked on the call, not the file, so the comment explaining it is fine.
        expect(source).not.toMatch(/window\.open\(\s*'[^']*#\/#/);
    });

    test('the listing names the surviving site for privacy, homepage and support', () => {
        const listing = read('STORE_LISTING.md');
        expect(listing).toContain(`${SITE}privacy/`);
        // The site has real pages now; a #/ route only survives as a redirect.
        expect(listing).not.toContain(`${SITE}#/`);
        const urls = listing.match(/https:\/\/palworks\.github\.io\/[^\s`)|]*/g) ?? [];
        const wrong = [...new Set(urls.filter((u) => !u.startsWith(SITE)))];
        if (wrong.length > 0) {
            throw new Error(
                `The listing names a palworks.github.io URL outside the live site:\n` +
                    wrong.map((u) => `  ${u}`).join('\n')
            );
        }
    });

    test('this repository no longer builds a website of its own', () => {
        // The duplicate came back once already, as a folder nobody deleted.
        expect(fs.existsSync(path.join(ROOT, 'website'))).toBe(false);
        const workflows = walk(path.join(ROOT, '.github', 'workflows'), () => true);
        for (const wf of workflows) {
            expect(fs.readFileSync(wf, 'utf8')).not.toMatch(/upload-pages-artifact|deploy-pages/);
        }
    });

    test('every workflow is manually triggered', () => {
        // Actions minutes are spent deliberately. A `push:` trigger creeping
        // back in is the kind of thing nobody notices until the bill does.
        const workflows = walk(path.join(ROOT, '.github', 'workflows'), (n) => n.endsWith('.yml'));
        expect(workflows.length).toBeGreaterThan(0);
        for (const wf of workflows) {
            const body = fs.readFileSync(wf, 'utf8');
            const triggers = /\non:\n([\s\S]*?)(?=\n[a-z]+:\n)/.exec(body)?.[1] ?? '';
            expect(triggers).toContain('workflow_dispatch');
            expect(triggers).not.toMatch(/^\s{2}(push|pull_request|schedule):/m);
        }
    });
});

// ---------------------------------------------------------------------------
// A content script may only reach extension resources that are web-accessible
// ---------------------------------------------------------------------------

/**
 * The content script runs in Gmail, so any navigation it starts has
 * `https://mail.google.com` as its initiator. Chrome refuses such a
 * navigation to a `chrome-extension://` URL unless that exact path is in
 * `web_accessible_resources`, and the refusal is silent to the page:
 * ERR_BLOCKED_BY_CLIENT in a tab nobody is watching.
 *
 * That is how the "Manage all accounts" link did nothing at all from v1.2.1
 * to v1.5.0. It called `window.open(chrome.runtime.getURL('options.html'))`,
 * every test mocked `window.open`, and the failure only became visible when
 * somebody clicked it in a real browser.
 *
 * Adding `options.html` to `web_accessible_resources` would fix the symptom
 * and create a worse problem, because any script on the Gmail page could then
 * frame or probe the settings UI. So the rule is the other way round: code
 * bundled into the content script may only name a resource that is already
 * web-accessible, and anything else goes through the service worker.
 */
describe('content script only reaches web-accessible resources', () => {
    /** Everything esbuild bundles into `dist/js/content.js`. */
    const CONTENT_SCRIPT_SOURCES = [
        path.join(ROOT, 'src', 'content.ts'),
        ...walk(path.join(ROOT, 'src', 'modules'), (n) => n.endsWith('.ts')),
    ];

    function webAccessiblePaths(): Set<string> {
        const manifest = JSON.parse(read('manifest.json'));
        const out = new Set<string>();
        for (const entry of manifest.web_accessible_resources ?? []) {
            for (const resource of entry.resources ?? []) out.add(resource);
        }
        return out;
    }

    /** Every literal path passed to `chrome.runtime.getURL` in a file. */
    function requestedResources(source: string): string[] {
        return [...source.matchAll(/chrome\.runtime\.getURL\(\s*['"`]([^'"`]+)['"`]/g)].map((m) => m[1]);
    }

    test('the manifest declares at least one web-accessible resource', () => {
        // Otherwise every assertion below passes for the wrong reason.
        expect(webAccessiblePaths().size).toBeGreaterThan(0);
    });

    test('every resource the content script asks for is web-accessible', () => {
        const accessible = webAccessiblePaths();
        const offenders: string[] = [];
        for (const file of CONTENT_SCRIPT_SOURCES) {
            for (const resource of requestedResources(fs.readFileSync(file, 'utf8'))) {
                if (!accessible.has(resource)) {
                    offenders.push(`${path.relative(ROOT, file)} -> ${resource}`);
                }
            }
        }
        if (offenders.length > 0) {
            throw new Error(
                'The content script names an extension resource that is not in ' +
                    'web_accessible_resources, so Chrome will block it silently:\n' +
                    offenders.map((o) => `  ${o}`).join('\n') +
                    '\n\nAsk the service worker to do it instead. Do not widen ' +
                    'web_accessible_resources to make this pass.'
            );
        }
    });

    test('the detector catches a resource that is not declared', () => {
        // Mutation check: options.html is the real historical case.
        const accessible = webAccessiblePaths();
        expect(requestedResources("window.open(chrome.runtime.getURL('options.html'))")).toEqual(['options.html']);
        expect(accessible.has('options.html')).toBe(false);
    });
});

// ---------------------------------------------------------------------------
// Unhandled promises are a lint error, not a review habit
// ---------------------------------------------------------------------------

/**
 * Every user-visible bug fixed in v1.5.0 was the same bug: a promise whose
 * rejection nobody held. The options page could not be opened, a theme click
 * did nothing, Uninstall removed its own dialog and sent nothing. Each was
 * found by a person clicking, one at a time, weeks apart.
 *
 * A type-aware sweep found twenty-five of them in one pass. Keeping that
 * sweep on is the only reason the twenty-sixth will not ship, so this asserts
 * the rule is still enabled and still an error. See ADR-017.
 */
describe('floating promises stay a build failure', () => {
    const config = JSON.parse(fs.readFileSync(path.join(ROOT, '.eslintrc.json'), 'utf8'));

    /** The override that turns on type-aware linting for the extension source. */
    const typed = (config.overrides ?? []).find((o: { rules?: Record<string, unknown> }) =>
        Object.keys(o.rules ?? {}).some((r) => r.includes('no-floating-promises'))
    );

    test('the src override exists and is type-aware', () => {
        // Both rules need type information. Without `project` they are
        // silently inert: eslint reports nothing and the config still looks
        // correct to a reader.
        expect(typed).toBeDefined();
        expect(typed.parserOptions?.project).toBeTruthy();
        expect(typed.files).toContain('src/**/*.ts');
    });

    test('both promise rules are errors, not warnings', () => {
        // `npm run lint` is gated on 0 errors and tolerates warnings, so a
        // downgrade to "warn" would retire the guard without failing anything.
        const level = (rule: string): string => {
            const v = typed.rules[rule];
            return Array.isArray(v) ? v[0] : v;
        };
        expect(level('@typescript-eslint/no-floating-promises')).toBe('error');
        expect(level('@typescript-eslint/no-misused-promises')).toBe('error');
    });

    test('the tsconfig the rules rely on still covers src', () => {
        const tsconfig = JSON.parse(
            fs.readFileSync(path.join(ROOT, typed.parserOptions.project.replace(/^\.\//, '')), 'utf8')
        );
        expect(tsconfig.include).toEqual(expect.arrayContaining(['src/**/*']));
    });
});

// ---------------------------------------------------------------------------
// 'system' means Gmail's theme, never the operating system's
// ---------------------------------------------------------------------------

/**
 * The rule is stated at the top of src/modules/theme.ts and it is the whole
 * point of that module: Gmail's theme is an account setting, so a user on a
 * dark desktop can be reading a light Gmail. Matching the OS there makes the
 * tab bar stand out instead of blending in, which is the one thing it must
 * not do.
 *
 * The onboarding wizard shipped in 1.6.0 broke it by calling `matchMedia`
 * directly, and rendered itself dark over a light Gmail. Nothing caught it,
 * because every theme test asserted a forced 'light' or 'dark' and none
 * exercised 'system' on a machine where the two sources disagree.
 *
 * So: any file allowed to ask the OS must also consult Gmail. This does not
 * prove the order is right, but it catches a file that never asks Gmail at
 * all, which is exactly how the bug arrived.
 */
describe("'system' theme resolves from Gmail, not the OS", () => {
    const OS_QUERY = 'prefers-color-scheme';

    /** Any of these means the file knows Gmail's theme is the real answer. */
    const GMAIL_SOURCES = [
        'detectGmailTheme',
        'resolveSystemTheme',
        'DETECTED_GMAIL_THEME_KEY',
        'detectedGmailTheme',
        'resolveSystem',
    ];

    const tsFiles = walk(path.join(ROOT, 'src'), (n) => n.endsWith('.ts') && !n.endsWith('.test.ts'));

    /**
     * Strip comments before scanning.
     *
     * Without this the guard reads prose. The comment in content.ts
     * explaining why the theme is applied before the first paint mentions
     * `prefers-color-scheme` by name, and the first version of this check
     * failed on it — the same self-matching mistake the dead-CSS probe made.
     */
    function code(body: string): string {
        return body.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
    }

    test('finds the source files it is meant to scan', () => {
        expect(tsFiles.length).toBeGreaterThan(10);
    });

    test('no module asks the OS without also asking Gmail', () => {
        const offenders: string[] = [];

        for (const file of tsFiles) {
            const body = code(fs.readFileSync(file, 'utf8'));
            if (!body.includes(OS_QUERY)) continue;
            if (GMAIL_SOURCES.some((source) => body.includes(source))) continue;
            offenders.push(path.relative(ROOT, file));
        }

        if (offenders.length > 0) {
            throw new Error(
                "These read prefers-color-scheme but never consult Gmail's own theme:\n" +
                    offenders.map((f) => '  ' + f).join('\n') +
                    "\n\n'system' must mean Gmail's rendered theme, with the OS only as a fallback " +
                    'when Gmail cannot be read. See the header of src/modules/theme.ts and ADR-019.'
            );
        }
    });

    test('the check would catch a module that only asks the OS', () => {
        // Mutation: the shape of the 1.6.0 regression, verified against the
        // same predicate the real check uses rather than a re-implementation.
        const regression = code("const dark = window.matchMedia('(prefers-color-scheme: dark)').matches;");
        const offends = regression.includes(OS_QUERY) && !GMAIL_SOURCES.some((s) => regression.includes(s));
        expect(offends).toBe(true);
    });

    test('and would pass a module that asks Gmail first', () => {
        const correct = code(
            'const detected = detectGmailTheme();\n' +
                "if (!detected) return window.matchMedia('(prefers-color-scheme: dark)').matches;"
        );
        const offends = correct.includes(OS_QUERY) && !GMAIL_SOURCES.some((s) => correct.includes(s));
        expect(offends).toBe(false);
    });

    test('a comment mentioning the OS query is not mistaken for code', () => {
        // content.ts has exactly this comment, and it is not a violation.
        const commentOnly = code('// falls back to its `prefers-color-scheme` block\nconst x = 1;');
        expect(commentOnly.includes(OS_QUERY)).toBe(false);
    });

    test('theme.ts still states the rule it exists to enforce', () => {
        // A guard that points at a comment is only as good as the comment.
        const themeModule = fs.readFileSync(path.join(ROOT, 'src', 'modules', 'theme.ts'), 'utf8');
        expect(themeModule).toMatch(/source of truth for 'system' mode is \*Gmail's own\* rendered theme/);
    });
});

// ---------------------------------------------------------------------------
// Gmail's obfuscated class names stay in one file
// ---------------------------------------------------------------------------

describe("Gmail's own class names live only in the selector registry", () => {
    /**
     * Gmail's classes are obfuscated (`J-N`, `aj0`, `.G-atb`) and change when
     * Gmail ships a build. They are not randomised per user, so hardcoding one
     * is not wrong for some people and right for others: it is right until the
     * day it is wrong for everybody at once.
     *
     * Two strategies exist in this repository, and the difference matters:
     *
     *  - `src/utils/selectors.ts` hardcodes five of them, deliberately and in
     *    one place, so a Gmail change is one file to edit.
     *  - `src/modules/labelMenu.ts` hardcodes none. It finds an element by its
     *    ARIA role, clones it and inherits whatever Gmail calls it that day.
     *
     * The second strategy is the one that survives a Gmail redesign, and it is
     * exactly the kind that erodes quietly: the first person debugging a menu
     * at 11pm pastes `J-N` into a selector, the bug goes away, and the design
     * is gone with no diff that looks wrong. This guard is what stops that.
     */
    const REGISTRY = 'src/utils/selectors.ts';

    /**
     * What tells Gmail's names apart from ours, mechanically.
     *
     * Gmail's are short and initialised: `J-N`, `J-M-ayU`, `aj0`, `G-atb`,
     * `bsU`, `nH`, `wT`, `aim`, `pM`. Ours are lowercase English words:
     * `nav-item`, `tab-name`, `gmail-tabs-bar`, `health-pill`, `is-active`.
     *
     * So: every hyphenated segment is four characters or fewer AND at least
     * one segment carries an uppercase letter or a digit; or there is no
     * hyphen at all and the whole name is three characters or fewer.
     *
     * A three-character class of our own would be caught by the second rule.
     * That is the intended trade: the failure message says what to do, and a
     * name that short is worth a second look anyway.
     */
    function looksObfuscated(token: string): boolean {
        if (!token) return false;
        const segments = token.split('-');
        if (segments.length > 1) {
            return segments.every((s) => s.length > 0 && s.length <= 4) && /[A-Z0-9]/.test(token);
        }
        return token.length <= 3 && /^[A-Za-z][A-Za-z0-9]*$/.test(token);
    }

    /** Every class name mentioned in a selector string. */
    function classesIn(selector: string): string[] {
        return Array.from(selector.replace(/\[[^\]]*\]/g, ' ').matchAll(/\.([A-Za-z][\w-]*)/g)).map((m) => m[1]);
    }

    function selectorLiterals(source: string): string[] {
        const found: string[] = [];
        // Only strings that are used as selectors: the argument to a query.
        for (const m of source.matchAll(
            /(?:querySelector|querySelectorAll|closest|matches)\(\s*(['"`])([^'"`\n]+)\1/g
        )) {
            found.push(m[2]);
        }
        // And classList work, where the class is named on its own.
        for (const m of source.matchAll(/classList\.(?:add|remove|contains|toggle)\(\s*(['"`])([^'"`\n]+)\1/g)) {
            found.push('.' + m[2]);
        }
        return found;
    }

    const SOURCES = walk(path.join(ROOT, 'src'), (n) => n.endsWith('.ts'))
        .map((f) => path.relative(ROOT, f).split(path.sep).join('/'))
        .filter((rel) => rel !== REGISTRY);

    test('no module outside the registry hardcodes one', () => {
        const offenders: string[] = [];
        for (const rel of SOURCES) {
            for (const selector of selectorLiterals(read(rel))) {
                // Attribute and role selectors are semantic, not obfuscated.
                const guilty = classesIn(selector).filter(looksObfuscated);
                if (guilty.length > 0) {
                    offenders.push(`  ${rel}: ${JSON.stringify(selector)}`);
                }
            }
        }
        if (offenders.length > 0) {
            throw new Error(
                `Gmail class names belong in ${REGISTRY}, where one Gmail change is one file to edit:\n` +
                    `${offenders.join('\n')}\n` +
                    `If the module can find the element by role or attribute instead, prefer that: ` +
                    `see src/modules/labelMenu.ts.`
            );
        }
    });

    test('the guard rejects what it is supposed to reject', () => {
        // Mutation test. A guard that cannot fail reads like coverage.
        for (const hostile of ['.J-M.J-M-ayU.aka', '.J-N', '.pM.aj0', '.J-Kh', '.G-atb', '.bsU', '.nH', '.aim']) {
            const guilty = classesIn(hostile).filter(looksObfuscated);
            expect(guilty.length).toBeGreaterThan(0);
        }
    });

    test('the guard tolerates what it is supposed to tolerate', () => {
        const fine = [
            `document.querySelectorAll('[role="menuitem"]');`,
            `target.closest('[data-label-name]');`,
            `menu.querySelector('[role="menu"] [aria-haspopup]');`,
            `el.classList.add('gmail-tabs-bar');`,
            `bar.querySelectorAll('.tab-name');`,
            `list.querySelectorAll('.nav-item');`,
            `row.querySelector('.up-btn');`,
            `pill.classList.add('is-active');`,
        ].join('\n');
        for (const selector of selectorLiterals(fine)) {
            expect(classesIn(selector).filter(looksObfuscated)).toEqual([]);
        }
    });

    test('the registry is still the place they live', () => {
        // If this file ever stops holding any, the rule above has quietly
        // become vacuous and should be revisited rather than left standing.
        const registry = read(REGISTRY);
        expect(registry).toMatch(/\.G-atb|\.bsU|\.nH|\.wT/);
    });
});

// ---------------------------------------------------------------------------
// The worker injects exactly what the manifest declares
// ---------------------------------------------------------------------------

/**
 * Chrome injects the content script into every Gmail tab loaded from now on.
 * The worker injects it into the tabs that were already open. Those are two
 * separate lists of file paths for one thing, and a drift between them fails
 * silently in the worst way: the injection succeeds, and the tab comes up
 * unstyled, or running a stale file that the build no longer produces.
 *
 * See `adoptGmailTab` in src/background.ts and ADR-025.
 */
describe('the worker injects what the manifest declares', () => {
    const manifest = JSON.parse(read('manifest.json'));
    const worker = read('src/background.ts');
    const declared = (manifest.content_scripts ?? []).find((entry: { matches?: string[] }) =>
        (entry.matches ?? []).some((m: string) => m.includes('mail.google.com'))
    );

    /** The string array assigned to a `const` in the worker. */
    function listInWorker(name: string): string[] {
        const match = worker.match(new RegExp(`const ${name} = \\[([^\\]]*)\\]`));
        if (!match) throw new Error(`${name} is gone from src/background.ts`);
        return [...match[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
    }

    test('the manifest still declares a Gmail content script', () => {
        // Otherwise both assertions below pass against an empty list.
        expect(declared?.js?.length).toBeGreaterThan(0);
        expect(declared?.css?.length).toBeGreaterThan(0);
    });

    test('the injected script is the declared script', () => {
        expect(listInWorker('CONTENT_SCRIPT_FILES')).toEqual(declared.js);
    });

    test('the injected stylesheets are the declared stylesheets', () => {
        // A tab bar injected without these renders as unstyled Gmail-coloured
        // text, which looks like a broken extension rather than a missing one.
        expect(listInWorker('CONTENT_STYLE_FILES')).toEqual(declared.css);
    });

    test('injecting needs the permission that makes it possible', () => {
        expect(manifest.permissions).toContain('scripting');
    });

    test('every injected file has a source that produces it', () => {
        // Deliberately not a check against `dist`. The suite runs before the
        // build in CI, so a `dist` check passes locally, where a build is
        // lying around, and fails on a clean checkout: a guard that depends
        // on build state tests the working directory, not the repository.
        const sourceOf = (file: string) =>
            file.startsWith('js/')
                ? path.join(ROOT, 'src', file.replace(/^js\//, '').replace(/\.js$/, '.ts'))
                : path.join(ROOT, 'src', 'ui', file.replace(/^css\//, ''));
        for (const file of [...declared.js, ...declared.css]) {
            expect({ file, source: fs.existsSync(sourceOf(file)) }).toEqual({ file, source: true });
        }
    });
});
