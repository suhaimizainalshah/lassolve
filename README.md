# Lassolve

**Capture, record and extract anything you can see.** Lassolve is a Chrome extension that puts screenshots, screen recording, a design inspector, a data scraper and a media finder behind one button. Everything runs on your device: no accounts, no servers, no tracking.

## Features

### Capture
- **Area:** drag to select (Alt+Shift+A).
- **Lasso:** draw any shape; the capture keeps only what's inside.
- **Element:** hover to highlight, scroll to step out to the parent or in to a child, then click.
- **Visible area** or **full page** (Alt+Shift+F). Full pages are scrolled and stitched automatically, and fixed headers appear only once.
- After selecting an area, lasso or element you can also **copy its text**, **find the media inside it**, or **scrape similar items**.

### New in 1.6.2

- **A capture never includes another tab.** Chrome captures whichever tab is showing. If you switch tabs, move the tab or change the window during a capture, Lassolve now throws that shot away and waits. Go back to carry on, or press Stop to keep what you have.
- **Hidden means hidden.** After you black out or blur part of a capture, its page text can no longer be downloaded. *Delete original and text* removes the stored original for good.
- **Evidence bundle.** One ZIP with the exported picture, the original, the page text and a list of SHA-256 fingerprints. Page source is optional and off by default. *Check a bundle* finds changed, missing or extra files without using the internet. It cannot prove that the page was genuine, and someone who rewrites the whole bundle can only be caught by comparing the bundle fingerprint you kept.
- **Reduced size is stated.** A very tall page that is saved smaller now says so.

### Fixes in 1.6.1

- **Contrast fixes throughout (WCAG AA).** The Enter hint chip inside the editor's Download button is readable again in light mode (it was white text on a pale chip, 1.14:1; now 8.5:1 or better). Filled buttons, the popup Capture button and its shortcut chip, warning notes, Delete and Stop buttons, toggle tracks, placeholders, focus outlines, disabled states and the progress badge were all measured and brought to AA in light and dark themes. Palette hex labels in the page toolkit now pick black or white by real contrast. See CHANGELOG.md for the full list with before/after ratios. No feature changes.

### New in 1.6.0 (Cap-inspired)

- **Present your capture.** The editor's Present panel puts the capture on a background (green gold, white, soft grey or dark) with padding, rounded corners and a soft shadow, ready to share in a deck or post. It applies to Copy, Download and PDF, and is remembered per capture.
- **Black out, not just blur.** A new Black out tool (X) covers a region completely, for names, avatars and private details that pixelation might still hint at. Blur stays for softer hiding.
- **Evidence record.** Every full-page capture now records how it was taken: mode, pages stitched, whether late-loading content was re-shot, and whether it was stopped early. *Download evidence JSON* exports that record with a SHA-256 fingerprint of the exported PNG, so a shared capture can be checked against the file later. The fingerprint proves the file has not changed since export; it does not prove the page itself was genuine.
- **Searchable page text.** The page's visible text is saved with each capture (in this browser only, like the image) and can be downloaded as a text file, so screenshots become searchable evidence. The text is refreshed while a full-page capture runs, so late-loading content is included.
- **Quick and Careful full-page modes.** Careful (the default) waits for late-loading content and re-shoots blank parts. Quick skips the settle wait for speed, and warns on the capture when the page was still loading, so you know when to re-capture in Careful mode.

### Fixes in 1.5.8

- **Stop a capture part-way.** During a full-page capture (including one through a nested scroll container), the popup shows live progress ("Captured 3 of 8 pages so far") with a **Stop** button. Pressing it stitches and saves what has been captured so far, as a valid image, with a note saying it was stopped early — instead of carrying on to the bottom or to the size limits. While a capture is being set up, an on-page bar shows the same Stop button; a Stop pressed then still counts.
- **Pages that keep loading are captured in full.** A full-page capture used to measure the page height once at the start, so a page that loads more content as you scroll only captured what had loaded by then. It now re-measures after each step and extends the capture when more content loads. It stops extending when the height is stable for 3 checks, or when the size limit is reached (30,000 px tall), so a truly endless page cannot loop forever. The live progress shows the growing height.
- **A full-page capture no longer saves a blank shell from a slow page.** A page that renders its content after load can be a short empty shell at capture time and grow seconds later; the capture used to shoot that shell in ~100 ms and save it blank, because the re-check only ran when the page had not fit in one viewport. The re-check now runs on every full-page capture, so it waits for the page to grow and captures the rendered content.
- **Content that lands in an already-captured region is re-shot.** When the page grows mid-capture, the first step is captured again, so text that filled in above the old bottom is not left empty in the stitch. Stop still works: the re-shoot sits after the first step, so a Stop pressed early still halts before it.

### Fixes in 1.5.7

- **Full-page capture through nested scroll containers.** Some pages show their content inside a fixed viewer overlay whose content scrolls in a nested scroller (for example the Nesta report page, where the report sits in a fixed viewer with a `.pdf-report__scroller` inside), while the window itself does not scroll. Lassolve only scrolled the window, so the stitched result was cut off mid-page and the page underneath leaked in. Lassolve now detects the scroll container that actually holds the content, scrolls that container instead of the window, and captures a fixed viewer overlay's content on its own, leaving the underlying page out. The capture carries a note when it is a viewer's content only ("close the viewer first for a full-page capture of the page underneath"). Fixed and sticky elements are still hidden after the first step so they do not repeat in the stitch, but the scroll container, the overlay holding it, and everything between them are never hidden. Pages with no nested scroller and no overlay use exactly the old window scroll-and-stitch path.

### Fixes in 1.5.5
- **The popup opens at its full size again.** 1.5.2 to 1.5.4 limited the popup to the window's width; but Chrome sizes a popup window to fit its content, so each waited for the other and the popup opened as a sliver. The popup now keeps its natural width, and shrinks to fit only if Chrome gives it a narrower window (as with heavy browser zoom). A test now opens it the way Chrome does.
- **Download stays in one place.** In the editor, Format, Copy and Download sit together in the top-right corner at every window width, and the header stays in view as you scroll; the tools wrap beside or below them.
- **Enter downloads,** straight after a Visible or Full page capture too. While you are typing a label, Enter finishes the label instead.

### Accessibility (1.5.2)
- **The popup always fits its window.** With browser zoom or large text, Chrome gives the popup fewer pixels to lay out in; it now steps down from four columns to three, then two, and labels wrap, so nothing is out of reach on the right. (Before 1.5.2, at 150% or 200% zoom, up to 18 buttons could sit past the right edge.)
- **Open in a tab:** the footer link shows Lassolve in a full tab, at any size. Tools there act on the page you opened it from. The first time you use a tool from the tab, Chrome asks for access to web pages, because its one-time permission from clicking the icon doesn’t apply in a separate tab; if you'd rather not, open Lassolve on the page with Alt+Shift+L.

### Edit captures
Arrow, box, circle, pen, highlighter, text, numbered steps, blur to hide private details, and crop. Undo and redo. Copy to the clipboard or download as PNG, JPG, WebP or **PDF**: either one page the size of the capture, or A4 pages ready to print (long captures are split across pages). In **My captures**, *Save all as one PDF* combines every capture into a single document. Your last 30 captures are kept in **My captures** so you can come back to them.

### Record
Record a tab, a window or the whole screen, with sound from the tab or screen, your microphone, or both. Optional floating camera bubble for window and screen recordings, a 3-second countdown, 720p or 1080p, 30 or 60 frames a second, pause and resume, mute the mic, then review and download as MP4 (or WebM).

**Your voice:** switch on **Microphone** to narrate. A meter checks your microphone before you start ("Speak to test"), and shows your voice while you record. The video keeps the sound.

### GIFs
- **After a recording:** choose the part you want while watching it back (**Set start here**, **Set end here**), the width, the smoothness and whether it loops, then **Create GIF**.
- **Video to GIF:** turn part of any MP4, WebM or MOV file into a GIF. Open it from the recorder, or go straight to `recorder.html#gif`.
- **Made for screen recordings:** one palette built from the clip's own colours keeps text crisp, and each frame stores only the pixels that changed, so a still screen costs almost nothing. In a test, a 6-second tutorial clip at 640 px came to 66 KB, against 474 KB with a fixed palette.
- GIFs cannot hold sound: your voice stays in the video download. Everything is made on your device.

### Page effects
Great for tutorials, demos and accessibility: cursor highlight, click ripples, show keystrokes, spotlight, magnifier, reading ruler, dark page, grayscale, layout outlines and pause animations.

### Visual inspector
- **Fonts and styles:** hover anything to see its font, size, weight, line height, colours, padding and radius; click to copy the CSS.
- **Pick colour:** sample any pixel on screen and copy its hex code.
- **Page palette:** the page's most-used colours and fonts.

### Extract
- **Scrape data:** detects tables and repeated lists (products, search results, listings) and turns them into columns such as title, link, image, price, date and rating. Also lists every link (internal and external), contact details (emails, phones, social profiles), meta tags, headings and structured data. Export CSV (Excel-friendly), JSON, or copy straight into Google Sheets.
- **Point and pick:** click one item and Lassolve finds all the similar ones on the page.
- **Media and files:** finds images (including high-resolution srcset versions, CSS backgrounds, inline SVGs, share images and icons), videos, audio and documents (PDF, Word, Excel, PowerPoint, ZIP and more), including ones the page has hidden or loaded in the background. Filter by type and size, then download what you select into a `Lassolve/<site>` folder.
- **Hidden items:** hidden text (collapsed sections, menus, pop-ups) with a one-click reveal, developer comments in the page source, hidden form fields and embedded frames.

### Everywhere
Right-click any page and choose **Lassolve** for the main tools. Shortcuts can be changed at `chrome://extensions/shortcuts`.

## Responsible use
Lassolve only saves files that a page already serves openly. It does not bypass logins, paywalls, DRM or streaming protection (streaming video is shown as "can't be saved"; use Record instead). Respect copyright, each site's terms of service and robots rules, and privacy law when handling personal data such as contact details.

## Install for testing
1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and choose this folder.
3. Pin Lassolve from the puzzle-piece menu.

Works in Chrome 116 or later and other Chromium browsers (Edge, Brave, Opera, Vivaldi, Arc). Chrome doesn't allow extensions on its own pages, the Chrome Web Store or its PDF viewer; recording still works there.

## Publish on the Chrome Web Store
1. Zip this folder without `store/`, `tests/` and the `.md` files, then upload it in the Chrome Web Store Developer Dashboard.
2. Copy the listing text and permission reasons from `store/STORE_LISTING.md`, and upload the screenshots and promo tile from `store/`.
3. Privacy policy URL: `https://github.com/suhaimizainalshah/Lassolve/blob/main/PRIVACY.md`.

## Files
```
manifest.json    Manifest V3 settings
background.js    tools, screenshot capture and stitching, storage, downloads, menus, shortcuts
toolkit.js       on-page tools in a Shadow DOM: selection, effects, inspector, scraper, media, hidden items
tests/           the popup's opening size and fit at 100–250% zoom; Download's position and Enter in the editor; tab switches, hidden parts and evidence bundles
popup.html/js    the toolbar panel
editor.html/js   capture editor and My captures library
bundle.js        makes and checks evidence bundles
verify.html/js   the page that checks a bundle
recorder.html/js screen recorder (with voice meters)
recorder-gif.js, gifpanel.js, gifmaker.js  GIFs from recordings and video files
vendor/gifenc.esm.js  GIF encoder (gifenc 1.0.3 by Matt DesLauriers, MIT licence: vendor/gifenc-LICENSE.md)
welcome.html     first-run page
privacy.html, PRIVACY.md  privacy policy
icons/  store/   icons, Web Store screenshots and listing text
```

## Licence
MIT
