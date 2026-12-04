# Product video

`gmail-labels-as-tabs-demo-1080p.mp4`: 1920x1080, 30 fps, H.264, 95 seconds, no audio.
Re-recorded 2026-12-04T16:05:55+00:00 by [scripts/store-assets/record-video.mjs](../../scripts/store-assets/record-video.mjs)
from the 1.11.0 build in a real, signed-in Gmail, with the new inbox-tabs logo on the title and
end cards. Every row is blurred except six demo emails sent to the account from
`support@palworks.ai` for the recording (deleted afterwards, with the two demo labels); the label
sidebar, the account avatar, Gmail's "Happening soon" card, the search box's suggestions and the
options page's account picker are blurred too. Every second of it was checked for readable
personal content before it was kept.

New since the 2026-09-30 cut: dropping an email on a tab, with the green "Moved to" notice
(1.10.0 and 1.11.0), and the three-step cleanup setup with its next-step panel (1.11.0). It shows
1.11.0. The owner made it public on 2026-12-04; it goes onto the store listing with the 1.11.0
submission. The YouTube description's chapter times assume the 95 s cut (Studio reports 1:35).

`thumbnail-1280x720.png`: the title card, for YouTube's custom thumbnail.

The earlier cut (1.8.0, 91 seconds) is `https://youtu.be/PtjGAnSIG5o`.

## Where it goes

1. **YouTube**: uploaded 2026-12-04 to the palworks-ai channel through YouTube Studio
   (`studio-upload.mjs`) as [`https://youtu.be/D7nxxl-SSFU`](https://youtu.be/D7nxxl-SSFU),
   with the title, description, chapters and tags below; public since 2026-12-04. The 1.8.0
   cut, `PtjGAnSIG5o`, stays up.
2. **Chrome Web Store**: the listing takes a YouTube link, not a file. The dashboard's Store
   listing tab, "Global promo video", is set to the new link with the 1.11.0 submission.
3. **The website** embeds it on the homepage, with VideoObject structured data whose
   chapters are Clips, a video sitemap entry and a line in llms.txt. Its id lives in the
   website repository's `content/video.ts`; a new upload changes it there.

## Re-recording and uploading

```bash
npm run build
NODE_PATH=$(npm root -g) node scripts/store-assets/record-video.mjs [--profile <dir>] [--out <dir>]
```

It copies the signed-in Chrome profile to a throwaway directory, runs headless Chrome with
sync off, loads `dist/` unpacked, blurs the personal content listed above, records each
scene with the DevTools screencast and joins the clips with ffmpeg. The copy is deleted
afterwards. It needs a global Playwright and ffmpeg. The title and end cards, and the
thumbnail, come from [scripts/store-assets/cards.html](../../scripts/store-assets/cards.html).

Since 2026-12-04 the upload goes through YouTube Studio in a debuggable Chrome that is signed in
to the channel, because API uploads from an unaudited project stay Private:

```bash
node scripts/store-assets/studio-upload.mjs --dry-run   # what would be uploaded
node scripts/store-assets/studio-upload.mjs             # uploads as Unlisted, prints the link
# options: --port 9226 (the debuggable Chrome), --file <mp4>, --thumbnail <png>
```

Record in a named account of a profile with `--profile <dir> --account <address>`.

The API route, kept for when the project passes YouTube's audit:

```bash
node scripts/store-assets/youtube-upload.mjs --check    # sign in, print the channel
node scripts/store-assets/youtube-upload.mjs            # dry run: what would be uploaded, sends nothing
node scripts/store-assets/youtube-upload.mjs --confirm  # upload with the metadata below, then set the thumbnail
```

The uploader uses the YouTube Data API and has no dependencies. It needs a Desktop app
OAuth client saved as `~/.config/gmail-labels-as-tabs/youtube-client.json`, and keeps its
refresh token beside it. Until the Cloud project passes YouTube's API audit, every upload
it makes is restricted to private, whatever `--privacy` says.

## YouTube metadata

**Title** (under 70 characters, the query first):

```
Gmail labels and searches as tabs: Chrome extension demo
```

**Description:**

```
Gmail Labels and Search Queries as Tabs is a free, open source Chrome extension that puts your Gmail labels and saved searches in a tab bar above the inbox, one click per view, with live unread counts.

In this 95 second demo:
0:00 Your labels and searches, as tabs
0:04 One click opens the view
0:17 Run any Gmail search, press +, and it stays as a tab
0:32 Drag an email onto a tab to label it
0:40 Colour the views that matter, and drag tabs into your order
0:57 The one-minute tour
1:15 Cleanup rules in your own Google account: copy, paste, press Run
1:25 Privacy

It never reads, stores or sends your mail. No analytics, no account, no paid tier. Each Gmail account keeps its own tabs, and they sync through Chrome.

Install (free): https://chromewebstore.google.com/detail/gmail-labels-and-search-q/jemjnjlplglfoiipcjhoacneigdgfmde?utm_source=youtube&utm_medium=video
Website: https://palworks.github.io/Gmail-Labels-As-Tabs/
How to add custom tabs to Gmail, every option compared: https://palworks.github.io/Gmail-Labels-As-Tabs/gmail-custom-tabs/
Every Gmail search operator, with examples: https://palworks.github.io/Gmail-Labels-As-Tabs/gmail-search-operators/
Source code: https://github.com/PalWorks/Gmail-Labels-Queries-As-Tabs

Inbox content is blurred for privacy. Not affiliated with Google. Gmail and Chrome are trademarks of Google LLC.
```

**Tags:** `gmail tabs, gmail labels, gmail custom tabs, gmail search operators, gmail extension, chrome extension, gmail productivity, gmail organize inbox, saved searches gmail, gmail multiple inboxes alternative`

**Category:** Science & Technology. **Audience:** not made for kids. **Visibility:** public
once checked. **Language:** English.
