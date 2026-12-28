# Lassolve changelog

## 1.6.3 (28 December 2026): growing pages are saved again

- **Fixed: a full-page capture in Careful mode was lost when the page's text grew while it was being captured.** The final save used a variable that no longer existed, so nothing was saved. This has been there since 1.6.0.

## 1.6.2 (28 December 2026): right tab, hidden parts, evidence bundle

- **Fixed: another tab could be saved into a capture.** Each shot is now checked before and after. A shot taken during a tab switch or window move is discarded, and the capture waits.
- **Fixed: blacked-out text could still be downloaded** from the saved page text. The download is blocked once anything is hidden, and the stored original can be deleted.
- **Fixed:** a blur drawn over a black box showed a blurred copy of what was under it.
- **Fixed:** tools started from "Open in a tab" ran on Lassolve's own tab, not on the page.
- **Fixed:** a second capture can no longer start while one is running.
- **Added:** evidence bundle, and a page to check one offline.
- **Added:** a note when a very large page is saved at a reduced scale.
- **Removed:** a menu button whose code was never in this repo, so it did nothing.

## 1.6.1 (19 December 2026) — contrast fixes

No feature changes. Every fix below was measured against WCAG AA (4.5:1 for normal text, 3:1 for large text and UI components) from the actual CSS colours, in light and dark themes. Ported from the research build's contrast sweep (research 1.6.2); research-only capture features are not included.

- **Editor Download button, Enter chip (the reported defect):** the chip inherited the pale `--soft` background from the base `kbd` rule while showing the button's white text — 1.14:1 in light mode. It now has its own dark translucent background (`rgba(0,0,0,.3)`) with white text: 8.5:1 or better at every point of the button gradient, both themes.
- **Filled-button gradient (editor, recorder, welcome step numbers, page toolkit):** white text on the old cyan end was 2.43:1 (light) and 1.81:1 (dark). Filled surfaces now use `--fill1 #4f46e5` to `--fill2 #0e7490` in both themes; white text is 5.36:1 or better along the whole gradient. Accent colours for text and icons on panels are unchanged (they already passed).
- **Popup Capture area button:** gradient cyan end darkened (`#0aa1c2` to `#0e7490`, 3.05:1 to 5.36:1) and its `Alt+Shift+A` chip given the same dark-chip treatment (was 2.50:1 on the cyan end, now 8.5:1+).
- **Editor side-panel warning note:** was `#c05621` in both themes (4.57:1 light, 3.69:1 dark). Now `--note`: `#b34a1d` light (5.37:1), `#f0a35e` dark (8.12:1). The capture-note line in the info panel uses the same variable.
- **Editor Delete hover:** `#dc2626` on the hover background was 4.24:1 light, 3.09:1 dark. Now `#b91c1c` light (5.68:1), `#f87171` dark (5.39:1).
- **Popup Stop button:** inline `#b91c1c` was 2.60:1 on the dark card. Now a themed class: `#b91c1c` light (6.47:1), `#f87171` dark (6.08:1).
- **Recorder Stop button:** white on `#ef4444` was 3.76:1. Now `#dc2626` (4.83:1). The recording dot keeps `--rec`.
- **Page toolkit element label:** white on the dark accent was 2.98:1; now on `--fill1` (6.29:1). Palette hex labels now pick black or white by real contrast (the old brightness guess could land near 3.5:1; the new picker guarantees 4.5:1+). Added visible keyboard focus, a progress-button edge that survives dark mode, and an inspector swatch edge visible in dark mode.
- **Placeholders:** editor, recorder, toolkit and MarkKit inputs now set an explicit placeholder colour (the muted tone, 5:1 or better in both themes) instead of relying on browser defaults.
- **MarkKit dark focus outline:** `#1f4fd1` was 2.46:1 on the dark card; dark theme now uses `#8ab4ff` (7.98:1).
- **Toggle tracks (popup effects, recorder switches):** off-state track was 1.26:1 against the card. Now `--track` (`#8b93a7` light, `#6e7688` dark) at 3:1 or better, so the switch shape is identifiable without relying on the knob shadow.
- **Disabled controls:** opacity raised (editor tools .35 to .55, popup .45 to .6, recorder .5 to .65). WCAG exempts inactive controls, but popup and recorder disabled text now meets AA outright.
- **Toolbar badge:** progress badge colours set explicitly (white on `#4f46e5`, 6.29:1) instead of browser defaults.

Checked and already passing, left unchanged: muted text on panels (5.06:1 or better everywhere), toasts, shortcut `kbd` chips outside filled buttons, badges and warning notes in the popup, MarkKit hints and pressed states, the toolkit hint bar and its `kbd`, and the recorder countdown (large text, 4.34:1 worst case over a white page).

Deferred, with reasons: annotation ink colours and their swatches (editor and MarkKit) are drawing colours the user picks for their own screenshots, not interface text; the white swatch is identified by its border and position. The canvas transparency checkerboard and stage backgrounds carry no text.
