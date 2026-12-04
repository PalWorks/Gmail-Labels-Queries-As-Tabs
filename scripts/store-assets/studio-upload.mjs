// SPDX-License-Identifier: AGPL-3.0-only
/**
 * studio-upload.mjs: upload the product video through YouTube Studio in a
 * Chrome that is already signed in to the channel, as Unlisted.
 *
 * Why not youtube-upload.mjs: videos uploaded through an unaudited YouTube Data
 * API project are locked to Private. Studio in the browser has no such limit.
 * Adapted from the Reply Wizard publishing scripts (2026-10-29).
 *
 *   node scripts/store-assets/studio-upload.mjs [--port 9226] [--file <mp4>] [--thumbnail <png>] [--dry-run]
 *
 * Needs a debuggable Chrome (--remote-debugging-port) with a studio.youtube.com
 * tab open on the channel. Drives that tab in the background through CDP and
 * never brings it forward. Title, description and tags come from
 * store-assets/video/README.md. Prints the new video's link; it stays Unlisted
 * until someone makes it Public in Studio.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const arg = (n, d) => {
    const i = process.argv.indexOf(n);
    return i !== -1 ? process.argv[i + 1] : d;
};
const PORT = Number(arg('--port', '9226'));
const FILE = path.resolve(arg('--file', path.join(ROOT, 'store-assets/video/gmail-labels-as-tabs-demo-1080p.mp4')));
const THUMB = path.resolve(arg('--thumbnail', path.join(ROOT, 'store-assets/video/thumbnail-1280x720.png')));
const DRY = process.argv.includes('--dry-run');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Title, description and tags, read from the fenced blocks in the video README. */
function metadata() {
    const md = fs.readFileSync(path.join(ROOT, 'store-assets/video/README.md'), 'utf8');
    const block = (heading) => {
        const at = md.indexOf(heading);
        if (at < 0) throw new Error(`README has no ${heading}`);
        const m = md.slice(at).match(/```\n([\s\S]*?)\n```/);
        return m[1].trim();
    };
    const tags = (md.match(/\*\*Tags:\*\* `([^`]+)`/) || [])[1];
    if (!tags) throw new Error('README has no tags line');
    return { title: block('**Title**'), description: block('**Description:**'), tags: tags.split(',').map((t) => t.trim()) };
}

async function connect(port) {
    const v = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
    const ws = new WebSocket(v.webSocketDebuggerUrl);
    await new Promise((r, j) => {
        ws.onopen = r;
        ws.onerror = j;
    });
    let id = 0;
    const pending = new Map();
    ws.onmessage = (e) => {
        const m = JSON.parse(e.data);
        if (m.id && pending.has(m.id)) {
            const p = pending.get(m.id);
            pending.delete(m.id);
            if (m.error) p.j(new Error(JSON.stringify(m.error)));
            else p.r(m.result);
        }
    };
    const send = (method, params = {}, sessionId) =>
        new Promise((r, j) => {
            const i = ++id;
            pending.set(i, { r, j });
            ws.send(JSON.stringify({ id: i, method, params, sessionId }));
        });
    return { ws, send };
}

/** Studio is built of shadow roots: these find elements through them. */
const DEEP = `window.__deepAll = (sel, root = document) => { const out = []; const walk = (r) => { r.querySelectorAll(sel).forEach((e) => out.push(e)); r.querySelectorAll('*').forEach((e) => { if (e.shadowRoot) walk(e.shadowRoot); }); }; walk(root); return out; };
window.__deep = (sel) => window.__deepAll(sel)[0] || null;`;

const meta = metadata();
for (const f of [FILE, THUMB]) if (!fs.existsSync(f)) throw new Error(`missing ${f}`);
console.log('file:', path.relative(ROOT, FILE), `${(fs.statSync(FILE).size / 1e6).toFixed(1)} MB`);
console.log('title:', meta.title);
console.log('tags:', meta.tags.length, 'description:', meta.description.length, 'characters');
if (meta.title.length > 100) throw new Error('title over 100 characters');
if (DRY) process.exit(0);

const c = await connect(PORT);
const { targetInfos } = await c.send('Target.getTargets');
const target = targetInfos.find((t) => t.type === 'page' && t.url.startsWith('https://studio.youtube.com/channel/'));
if (!target) throw new Error('open YouTube Studio on the channel in that Chrome first');
const channel = target.url.match(/channel\/([\w-]+)/)[1];
const { sessionId } = await c.send('Target.attachToTarget', { targetId: target.targetId, flatten: true });
const s = (m, p) => c.send(m, p, sessionId);
const ev = async (expr) => {
    await s('Runtime.evaluate', { expression: DEEP });
    const r = await s('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 400));
    return r.result.value;
};
const until = async (expr, ms = 90000) => {
    const t = Date.now();
    while (Date.now() - t < ms) {
        if (await ev(expr)) return;
        await sleep(700);
    }
    throw new Error('timed out waiting for ' + expr);
};
const key = async (k, code, vk) => {
    await s('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: vk, text: k === 'Enter' ? '\r' : undefined });
    await s('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk });
};
const click = async (x, y) => {
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased'])
        await s('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
};
const clickEl = async (sel) => {
    const r = await ev(`(() => { const e = __deepAll(${JSON.stringify(sel)}).find(x => x.getBoundingClientRect().width > 0); e.scrollIntoView({block:'center'}); const b = e.getBoundingClientRect(); return {x: b.x + b.width / 2, y: b.y + b.height / 2}; })()`);
    await click(r.x, r.y);
};
/** A hidden tab takes no focus from a click, so the box is focused and its contents selected by script. */
async function typeInto(sel, text) {
    let ok = false;
    for (let i = 0; i < 8 && !ok; i++) {
        ok = await ev(`(() => { const e = __deep(${JSON.stringify(sel)}); e.scrollIntoView({block:'center'}); e.focus();
            const r = document.createRange(); r.selectNodeContents(e); window.getSelection().removeAllRanges(); window.getSelection().addRange(r);
            const a = e.getRootNode().activeElement; return a === e || e.contains(a); })()`);
        if (!ok) await sleep(1000);
    }
    if (!ok) throw new Error('could not focus ' + sel);
    await key('Backspace', 'Backspace', 8);
    const lines = text.split('\n');
    for (let i = 0; i < lines.length; i++) {
        if (lines[i]) await s('Input.insertText', { text: lines[i] });
        if (i < lines.length - 1) await key('Enter', 'Enter', 13);
    }
    await sleep(300);
    const got = await ev(`__deep(${JSON.stringify(sel)}).innerText.trim().length`);
    if (got < text.trim().length * 0.9) throw new Error(`${sel} holds ${got} of ${text.length} characters`);
}
async function fileInto(selector, file) {
    const { root } = await s('DOM.getDocument', { depth: -1, pierce: true });
    const { nodeIds } = await s('DOM.querySelectorAll', { nodeId: root.nodeId, selector });
    if (!nodeIds.length) throw new Error('no ' + selector);
    await s('DOM.setFileInputFiles', { nodeId: nodeIds[0], files: [file] });
}

try {
    await s('Emulation.setFocusEmulationEnabled', { enabled: true });
    await s('Page.navigate', { url: `https://studio.youtube.com/channel/${channel}/videos/upload?d=ud` });
    await sleep(7000);
    await fileInto('input[type=file][name=Filedata]', FILE);
    await until(`!!__deep('#title-textarea #textbox')`);
    await sleep(4000);
    await typeInto('#title-textarea #textbox', meta.title);
    await typeInto('#description-textarea #textbox', meta.description);
    await fileInto('input#file-loader', THUMB);
    await sleep(3000);
    await ev(`__deep('tp-yt-paper-radio-button[name=VIDEO_MADE_FOR_KIDS_NOT_MFK]').click()`);
    await ev(`__deepAll('ytcp-button#toggle-button').find(b => /show more/i.test(b.innerText))?.click()`);
    await sleep(1500);
    await clickEl('#tags-container input');
    for (const t of meta.tags) {
        await s('Input.insertText', { text: t });
        await key('Enter', 'Enter', 13);
        await sleep(120);
    }
    await ev(`(() => { for (const n of ['VIDEO_PAID_PRODUCT_PLACEMENT_NO', 'VIDEO_HAS_ALTERED_CONTENT_NO']) { const r = __deep('tp-yt-paper-radio-button[name=' + n + ']'); if (r && r.getAttribute('aria-checked') !== 'true') r.click(); } })()`);
    // The category: Studio's own wording is "Science and technology" in some locales and
    // "Science & Technology" in others, and the menu opens only to real input.
    const CAT = '(People|Science|Education|Entertainment|Film|Gaming|Howto|Music|News|Nonprofits|Pets|Sports|Travel|Comedy|Autos)';
    const pos = await ev(`(() => { const d = __deepAll('ytcp-form-select').find(d => /^Category/.test(d.innerText.trim()) || new RegExp('${CAT}[^\\n]*$').test(d.innerText.trim()) && /Category/i.test(d.innerText)); if (!d) return null; if (/Science (&|and) [Tt]echnology/.test(d.innerText)) return 'set'; d.scrollIntoView({block:'center'}); const b = d.getBoundingClientRect(); return {x: b.x + b.width/2, y: b.y + b.height/2}; })()`);
    if (pos && pos !== 'set') {
        await click(pos.x, pos.y);
        await sleep(1500);
        const item = await ev(`(() => { const i = __deepAll('tp-yt-paper-item, [role=option]').find(i => /^Science (&|and) [Tt]echnology$/.test((i.innerText||'').trim()) && i.getBoundingClientRect().width > 0); if (!i) return null; i.scrollIntoView({block:'center'}); const b = i.getBoundingClientRect(); return {x: b.x + b.width/2, y: b.y + b.height/2}; })()`);
        if (item) await click(item.x, item.y);
        await sleep(800);
    }
    console.log(
        'details:',
        await ev(`(__deepAll('ytcp-form-select').map(d => d.innerText.replace(/\\s+/g, ' ')).find(t => /Category/i.test(t)) || 'category not found') + ', tags ' + (__deep('#tags-container').innerText.split('\\n').length - 2)`)
    );
    for (let i = 0; i < 3; i++) {
        await ev(`__deep('ytcp-button#next-button').click()`);
        await sleep(2500);
    }
    await ev(`__deep('tp-yt-paper-radio-button[name=UNLISTED]').click()`);
    await sleep(1000);
    const link = await ev(`(__deep('ytcp-uploads-dialog').innerText.match(/https:\\/\\/youtu\\.be\\/[\\w-]+/) || [''])[0]`);
    await ev(`__deep('ytcp-button#done-button').click()`);
    await sleep(5000);
    console.log('RESULT', link || '(no link read: check Studio)');
} finally {
    c.ws.close();
}
process.exit(0);
