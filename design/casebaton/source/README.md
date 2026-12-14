# Editable CaseBaton study

The working design runs entirely from [CaseBaton.html](../CaseBaton.html). [Design.html](../Design.html) keeps the selected page and viewport when you switch between Exchange and the original calendar. It also opens the [identity guide](../Identity.html), 18 layered studies and the local README preview. Unzip the full folder before opening the viewer. No build is needed to review it.

## Rebuild the offline design

Run these commands inside `source`. They write to the parent folder. Make a working copy first if you want to keep the original exports. Node 24.15.0 and npm 11.12.1 were used.

```sh
export DESIGN="$(cd .. && pwd)"
npm ci --ignore-scripts --no-audit --no-fund --prefer-offline
node build.mjs
node --test test/flow.test.mjs test/mark.test.mjs
node test/measure.mjs
```

The build reads the included fonts, illustrations, logo, handout PDF, caption track, film, poster and 24 captures. It verifies the PNG hashes before embedding them. It writes the review window, the single-file prototype and `Notices.txt`. It writes only to this review folder. Open `CaseBaton.html` directly in a desktop browser. On a device that blocks scripts in local files, use the desktop viewer’s phone width.

## Where to edit

| File | Responsibility |
| --- | --- |
| [app/main.jsx](app/main.jsx), [app/shell.jsx](app/shell.jsx) | Public routes, navigation, footer and keyboard focus |
| [app/calendar.jsx](app/calendar.jsx), [app/desk.jsx](app/desk.jsx), [app/flow.mjs](app/flow.mjs) | Desktop calendar, changing dates, candidate checks, decisions, guarded playback and calculations |
| [app/team.jsx](app/team.jsx), [app/reel.jsx](app/reel.jsx), [app/role-scenes.jsx](app/role-scenes.jsx) | Nine role stories, swipe controls, pause, replay and motion preferences |
| [app/product.jsx](app/product.jsx), [app/captures.jsx](app/captures.jsx), [app/handoff.jsx](app/handoff.jsx) | Actual workspace captures, booking history and ledger comparison |
| [app/pilot.jsx](app/pilot.jsx), [app/security.jsx](app/security.jsx), [app/contact.jsx](app/contact.jsx), [app/notes.jsx](app/notes.jsx) | Hospital pilot, access model, topic-specific agendas and articles |
| [app/ui.jsx](app/ui.jsx) and numbered CSS files | Mark, faces, shared buttons, dialogs, anchored details, responsive style |
| [app/movie.jsx](app/movie.jsx), [movie](movie/) | Accessible film player and original timed material |
| [review-shell.html](review-shell.html), [app/pages.json](app/pages.json), [app/preview-link.mjs](app/preview-link.mjs) | Review window, named destinations and its link to the current example |
| [extract.mjs](extract.mjs), [app/example.mjs](app/example.mjs), [capture.mjs](capture.mjs) | Fictional data and capture provenance |

## Identity and print

[Lettering and shape studies](studies/letters.mjs) contain the outlines. [Mark timing](identity/mark.mjs) supplies the guide, animated SVG and film. The [palette](identity/palette.json) supplies the interactive colour table. [The guide](identity/book.html) and [its print styles](identity/book.css) are editable HTML and CSS. The [handout](identity/handout.html) uses the A5 cover and its own print layout.

Use the [layered SVGs](../identity/drawings/) directly in Inkscape. The typefaces are Newsreader and Inter. Embedded fonts work in the browser. For native editing, install the corresponding fonts locally if your editor needs them. The logo outlines do not need any installed fonts. The last four boards contain raster captures from the working example on separate layers from the typography. Edit the examples in [app](app/), then capture them again.

To redraw every master and export the book, use an existing Chrome and Playwright Core installation, Inkscape and FFmpeg. Set the environment variables as described below. The scripts overwrite generated files, so use a copy for edits to the SVGs.

```sh
node studies/brand.mjs
bash studies/export.sh
node studies/studies.mjs
node repository-art.mjs
node identity/build.mjs
node identity/print.mjs
node build.mjs
node studies/states.mjs
node test/art.mjs
node test/identity.mjs
node test/comparison.mjs
```

[Board catalogue](studies/catalogue.json) holds captions, routes and widths. The first nine plates explore directions and applications. Plates 10 to 14 present the symbol studies, repository crops and cover. Plates 15 to 18 show the final desktop and phone interaction states. `bash render.sh 06-The-mark 10-Symbols` exports specific boards through Inkscape. The PDF export transcodes embedded raster images at their original resolution and keeps the surrounding type and symbols as vectors.

The original [calendar edition](../reference/CaseBaton.html) is an immutable comparison fixture. From the CaseBaton repository root, the first study and its editable source can be extracted to a new file with `git archive --format=zip --output=calendar-v1.zip design/casebaton-calendar-v1:design/casebaton`.

## Browser and application evidence

The browser scripts use an existing Playwright Core installation. Point `PLAYWRIGHT_CORE` at its absolute `index.mjs` path. Chrome defaults to `/usr/bin/google-chrome`. The shared prototype tests also accept `CHROME` and `ENGINE`. Set `AXE` to an existing axe-core `axe.min.js` for accessibility scans. Scripts that need the private project accept `REPO`, an absolute path to a trusted CaseBaton checkout with its normal development tooling installed. These tools, credentials and the private repository are excluded from the bundle.

```sh
node extract.mjs "$REPO" --check
node test/smoke.mjs
node test/handoff.mjs 1440 390
node test/design.mjs
```

[Verification](../Verification.md) lists the full set of commands and findings. The included study data is sufficient for normal work. Only refresh it from the fictional workspace. The exporter rejects an unfamiliar seed digest. The capture tool serves an existing standalone browser build on loopback and rejects staff API traffic. Never use a live staff session as a source of marketing images.

## Film

The 50-second [master](../film/CaseBaton.mp4) and the smaller HTML copy share the same audio. [movie/copy.json](movie/copy.json) contains the chapter copy, [movie/timing.json](movie/timing.json) sets the cues, [movie/scenes.jsx](movie/scenes.jsx) and [movie/film.css](movie/film.css) draw the frames. [movie/mix.wav](movie/mix.wav) is the finished narration and original score. The render scripts use Chrome and FFmpeg. A full render produces a temporary `movie/rendering.mp4` before it copies the completed file.

```sh
node movie/captions.mjs
node movie/render.mjs --board
node movie/render.mjs
bash movie/web-copy.sh
bash test/video.sh video-check
node build.mjs
```

To change the spoken text, use [movie/narrate.py](movie/narrate.py) before the caption and render steps. Supply a local [Kokoro v1.0](https://github.com/thewh1teagle/kokoro-onnx) model folder with `kokoro.onnx` and `voices.bin`. The voice is `bf_emma`. The original environment used kokoro-onnx 0.6.1, numpy 2.5.5, scipy 1.18.1 and onnxruntime 1.32.0 on CPU. Run `python movie/narrate.py /path/to/models`. Align the cue breaks in [movie/captions.mjs](movie/captions.mjs) with the new speech. It checks its words against the script. The model weights are separate.

## Repository presentation

[The proposed README](../repository/README.md) is Markdown for the repository root. Relative project links resolve against the private project. [GitHub.html](../GitHub.html) gives a local approximation of the result in light and dark mode. The standalone social image stays outside the patch. Refresh the media and build the candidate in an archive of the pinned base using these commands.

```sh
node repo-images.mjs
node repo-media.mjs
python3 repository-kit.py "$REPO"
node repo-verify.mjs
```

`repository-kit.py` uses Git and the project’s existing Python environment. It compares the changed paths, tests the patch, runs the documentation checks and writes the patch and README-only ZIP in the review folder. This does not update the checkout, a remote branch or a pull request.

The included staff image comes from a previous verified synthetic run. For a fresh rehearsal use `bash test/rehearse.sh "$REPO" signed-in`, inspect the resulting images, then `node repo-media.mjs signed-in`. The rehearsal uses local disposable resources. Rerun the repository kit commands after any change to its media.

## Review notes

Run `"$REPO/.venv/bin/python" read-notes.py` from `source` to rebuild the styled research and verification pages after editing the two Markdown files at the root of the package. This uses Python Markdown. The offline examples and the design gallery do not require Python to open.
