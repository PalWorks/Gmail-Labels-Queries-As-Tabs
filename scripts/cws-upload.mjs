#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
// Puts the packaged extension into the Chrome Web Store through the Chrome Web
// Store API v2, as a draft, and optionally submits that draft for review.
//
//   npm run package                          builds extension.zip from dist/
//   node scripts/cws-upload.mjs              dry run: checks everything, sends nothing
//   node scripts/cws-upload.mjs --confirm    uploads the zip as a draft
//   node scripts/cws-upload.mjs --submit     submits the uploaded draft for review
//
// Upload and submit are separate on purpose. The listing text, the privacy tab,
// the data usage answers and the video link are dashboard-only: the API cannot
// set them. They have to be right before a version goes to review, so the
// order is upload, fix the dashboard, then submit. Asking for both in one run
// is refused for the same reason.
//
// An upload is refused when the git tree has any change, tracked or untracked
// (other than the zip itself), or when the zip is older than the last commit:
// either way the zip may not be what the commit says it is. Run npm run package
// from a clean tree.
//
// Credentials are read from ~/.secrets and never printed. Which files hold
// them is named in ~/.config/gmail-labels-as-tabs/cws.json, outside this public
// repository, because the file names carry the developer account's address:
//   { "client": "<OAuth client JSON>", "refreshToken": "<file>", "publisherId": "<file>" }

import { readFileSync, existsSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { homedir } from 'node:os';
import { join, dirname, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ITEM_ID = 'jemjnjlplglfoiipcjhoacneigdgfmde';
const SECRETS = join(homedir(), '.secrets');
const SECRET_NAMES_FILE = join(homedir(), '.config', 'gmail-labels-as-tabs', 'cws.json');
function readSecretNames() {
    try {
        const names = JSON.parse(readFileSync(SECRET_NAMES_FILE, 'utf8'));
        for (const key of ['client', 'refreshToken', 'publisherId']) {
            if (typeof names[key] !== 'string' || !names[key]) throw new Error(`${key} is missing`);
        }
        return names;
    } catch (e) {
        console.error(
            `Stopped: ${SECRET_NAMES_FILE} must name the three credential files in ~/.secrets (${e.message})`
        );
        process.exit(1);
    }
}
const SECRET_FILES = readSecretNames();
const API = 'https://chromewebstore.googleapis.com';

const args = process.argv.slice(2);
const confirm = args.includes('--confirm');
const submit = args.includes('--submit');
const zipArg = args.indexOf('--zip') >= 0 ? args[args.indexOf('--zip') + 1] : null;
const ZIP = resolve(ROOT, zipArg ?? 'extension.zip');

if (confirm && submit) {
    fail('--confirm uploads and --submit submits; run them separately, with the dashboard checked in between');
}

function fail(message) {
    console.error(`Stopped: ${message}`);
    process.exit(1);
}

/** Every change in the tree, untracked files included, except the zip itself. */
function dirtyPaths() {
    let out;
    try {
        out = execFileSync('git', ['status', '--porcelain', '--untracked-files=all'], { cwd: ROOT, encoding: 'utf8' });
    } catch {
        fail('could not run git status; an upload needs a git checkout to check the zip against');
    }
    const zipRel = relative(ROOT, ZIP);
    return out
        .split('\n')
        .filter(Boolean)
        .map((line) => line.slice(3).replace(/^"|"$/g, ''))
        .filter((path) => path !== zipRel && path !== 'extension.zip');
}

function checkZipMatchesHead() {
    const dirty = dirtyPaths();
    if (dirty.length) {
        const shown = dirty
            .slice(0, 10)
            .map((p) => `  ${p}`)
            .join('\n');
        fail(
            `the git tree is not clean, so the zip may not match any commit:\n${shown}${dirty.length > 10 ? `\n  and ${dirty.length - 10} more` : ''}\nCommit or stash, then run npm run package.`
        );
    }
    const headTime = Number(execFileSync('git', ['log', '-1', '--format=%ct'], { cwd: ROOT, encoding: 'utf8' }).trim());
    const zipTime = Math.floor(statSync(ZIP).mtimeMs / 1000);
    if (zipTime < headTime) {
        fail(`${relative(ROOT, ZIP)} is older than the last commit; run npm run package`);
    }
}

function secret(name) {
    const path = join(SECRETS, name);
    if (!existsSync(path)) fail(`missing ${path}`);
    return readFileSync(path, 'utf8').trim();
}

function compareVersions(a, b) {
    const pa = a.split('.').map(Number);
    const pb = b.split('.').map(Number);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
        const d = (pa[i] ?? 0) - (pb[i] ?? 0);
        if (d) return Math.sign(d);
    }
    return 0;
}

async function accessToken() {
    const client = JSON.parse(secret(SECRET_FILES.client)).installed;
    if (!client?.client_id) fail('the OAuth client file is not a Desktop app client');
    const res = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        body: new URLSearchParams({
            client_id: client.client_id,
            client_secret: client.client_secret,
            refresh_token: secret(SECRET_FILES.refreshToken),
            grant_type: 'refresh_token',
        }),
    });
    const body = await res.json();
    if (!body.access_token) fail(`token refresh failed: ${body.error} ${body.error_description ?? ''}`);
    return body.access_token;
}

async function call(token, method, url, init = {}) {
    const res = await fetch(url, { method, ...init, headers: { authorization: `Bearer ${token}`, ...init.headers } });
    const text = await res.text();
    if (!res.ok) fail(`${method} ${url.replace(API, '')} returned ${res.status}: ${text}`);
    return text ? JSON.parse(text) : {};
}

const itemPath = () => `publishers/${secret(SECRET_FILES.publisherId)}/items/${ITEM_ID}`;

/**
 * The draft's version, when fetchStatus reports one. The field is looked for
 * rather than assumed, so a response without it prints nothing instead of
 * a wrong answer.
 */
function draftVersion(status) {
    for (const [key, rev] of Object.entries(status)) {
        if (!/draft/i.test(key) || !rev || typeof rev !== 'object') continue;
        const v =
            rev.distributionChannels
                ?.map((c) => c.crxVersion)
                .filter(Boolean)
                .join(', ') || rev.crxVersion;
        if (v) return `${v} (${rev.state ?? key})`;
    }
    return null;
}

function describe(status) {
    const published = status.publishedItemRevisionStatus;
    const submitted = status.submittedItemRevisionStatus;
    const version = (rev) =>
        rev?.distributionChannels?.map((c) => `${c.crxVersion} at ${c.deployPercentage}%`).join(', ');
    console.log(`Live:      ${published ? `${published.state}, ${version(published)}` : 'nothing published'}`);
    console.log(`In review: ${submitted ? `${submitted.state}, ${version(submitted)}` : 'nothing'}`);
    if (status.lastAsyncUploadState) console.log(`Last upload: ${status.lastAsyncUploadState}`);
    const draft = draftVersion(status);
    if (draft) console.log(`Draft:     ${draft}`);
    if (status.takenDown || status.warned)
        console.log(`Warnings: takenDown=${!!status.takenDown} warned=${!!status.warned}`);
}

// Local checks first: they need no network, and an upload that would be
// refused should be refused before anything is fetched.
if (!submit) {
    if (!existsSync(ZIP)) fail(`no zip at ${ZIP}; run npm run package`);
    checkZipMatchesHead();
}

const token = await accessToken();
const status = await call(token, 'GET', `${API}/v2/${itemPath()}:fetchStatus`);
describe(status);
const liveVersion = status.publishedItemRevisionStatus?.distributionChannels?.[0]?.crxVersion ?? '0';

if (submit) {
    const pending = status.submittedItemRevisionStatus?.state;
    if (pending && pending !== 'CANCELLED') fail('a version is already in review; withdraw it in the dashboard first');
    const draft = draftVersion(status);
    console.log(
        draft
            ? `Submitting the draft: ${draft}`
            : 'Submitting the draft (fetchStatus does not report its version; check the dashboard)'
    );
    const res = await call(token, 'POST', `${API}/v2/${itemPath()}:publish`, {
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ publishType: 'DEFAULT_PUBLISH' }),
    });
    console.log(`Submitted for review: state ${res.state}`);
    for (const w of res.warningInfo?.warnings ?? []) console.log(`Warning: ${w.reason} ${w.description ?? ''}`);
    process.exit(0);
}

if (!existsSync(ZIP)) fail(`no zip at ${ZIP}; run npm run package`);
const manifest = JSON.parse(execFileSync('unzip', ['-p', ZIP, 'manifest.json'], { encoding: 'utf8' }));
console.log(
    `Zip:       ${ZIP.replace(ROOT + '/', '')}, version ${manifest.version}, ${(statSync(ZIP).size / 1024).toFixed(0)} KB`
);
if (compareVersions(manifest.version, liveVersion) <= 0) {
    fail(`the zip's version ${manifest.version} is not higher than the live ${liveVersion}`);
}
// A cancelled submission is a draft again (the dashboard says so when you
// cancel), and the next upload replaces it. Anything else is still with a
// reviewer.
const reviewState = status.submittedItemRevisionStatus?.state;
if (reviewState && reviewState !== 'CANCELLED') {
    fail('a version is in review; uploading now would replace what the reviewer sees');
}

if (!confirm) {
    console.log('Dry run: nothing sent. Add --confirm to upload this zip as a draft.');
    process.exit(0);
}

const up = await call(token, 'POST', `${API}/upload/v2/${itemPath()}:upload?uploadType=media`, {
    headers: { 'content-type': 'application/zip' },
    body: readFileSync(ZIP),
});
let state = up.uploadState;
for (let i = 0; state === 'UPLOAD_IN_PROGRESS' && i < 30; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    state = (await call(token, 'GET', `${API}/v2/${itemPath()}:fetchStatus`)).lastAsyncUploadState;
}
console.log(`Uploaded as a draft: version ${up.crxVersion ?? manifest.version}, state ${state}`);
if (state !== 'SUCCEEDED') fail(`upload did not succeed (${state}); check the dashboard`);
console.log('Next: update the dashboard fields, then run with --submit.');
