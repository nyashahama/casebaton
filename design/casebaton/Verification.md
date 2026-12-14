# What we checked

This is a design review of CaseBaton. [Exchange](CaseBaton.html) is a fictional rehearsal. The [original calendar](reference/CaseBaton.html) is preserved so you can judge what changed. The [viewer](Design.html) switches editions on the same page and at the same width. Each switch starts a fresh scenario.

## Evidence

| Question | Result |
| --- | --- |
| Can we get the original back? | The first commit was `809fc6a9804e6b5a420b5a8af049f5578a6e9dea`. All 224 files in its manifest passed a clean archive check. The website in this comparison is byte-identical. Its SHA-256 is `8ebb80ff6d22f9fdbfd83b0faab4fe08cb2d0356bccd454f9ef81147bc39fe0f`. |
| Does the identity work? | [The book](Identity.html) offers four finishes for both the signature and the symbol. Tests verified SVG and PNG downloads, motion preferences, colour pairs and all three task states. The [artwork](identity/README.md) includes 13 SVG assets, 21 PNGs and 18 editable studies. The browser checked light and dark tab icons. |
| Does the calendar tell a coherent story? | Both illustrated dates open the matching calendar entries. The checks follow a refusal, the two holds, the booker’s task, the hospital reply and the clerk’s next call. [Hold](review/Booking-hold.png) · [Confirmed move](review/Booking-verified.png) |
| Do the examples match the application? | The extract matched 12 slots, five candidates, four readiness examples and five register rows. The build verified 24 captures. Nine role examples each have three scenes and a replay. [Desktop teams](review/Teams.png) · [Phone teams](review/Teams-phone.png) |
| Does it fit? | The [layout log](review/checks/layout.json) covers 16 pages or states at 15 widths from 320 to 1920 px. All 240 checks passed. The [home page](review/Home-desktop.png), [tablet calendar](review/Home-tablet.png), [phone calendar](review/Home-phone.png), [walkthrough](review/Walkthrough.png) and [field notes](review/Field-notes.png) were also inspected visually. |
| Can people use the controls? | Keyboard, focus, reduced motion, replay and page recovery were exercised. axe-core 4.12 reported [zero violations](review/checks/axe-violations.json) across 17 states at four widths. This is automated coverage. |
| Which browsers? | Chrome, Firefox and WebKit passed the core journeys, movie, comparison, identity and handout checks. WebKit exposed an early focus read and residual transitions under reduced motion. The revised test waits for focus and the design removes the transitions. Both affected suites passed on rerun. |
| Can the paper pieces be used? | All seven [identity pages](CaseBaton-Identity.pdf) and four [A5 exercise pages](Before-the-list.pdf) were rendered and inspected. The exercise includes a working reserve-list link. The offline download matched the source PDF. |
| Can the film be followed? | The 50-second master has 1,500 frames at 30 fps. The smaller encode shares the same audio, covers nine chapters and has 15 caption cues. Integrated level was −15.4 LUFS, peak −3.5 dBFS and video similarity to the master was 0.999037 SSIM. [Storyboard](review/13-Storyboard.png) · [Transcript](film/Transcript.txt) |
| Where do enquiries go? | The [21 public addresses](review/checks/public-links.json) returned HTTP 200 on the check. The contact links selected their intended topics. The check made no submission. |
| How large is this review? | The website includes all media and pages in one file of 14,922,976 bytes. The script alone compresses to 121,570 bytes. See [measurements](review/checks/bundle.json) and the [site budget](Research.html#a-constraint-for-the-site-build). |

## Repository presentation

The [GitHub preview](GitHub.html) was checked at six widths, in both themes, including media, credits, captions, anchors and the downloaded README. The [signed-in report](repository/.github/staff-report.png) comes from the earlier synthetic rehearsal. Its original log records FR-01 through FR-13 with ten accounts, a disposable database and a fixture identity provider. I checked the log and reused the verified report. I did not rerun the staff system for this visual revision.

Both patches change the README and the same eleven media files. Each was applied in a separate disposable copy. The resulting files matched the expected bytes. The documentation checks covered 77 operations, 154 API components, 40 chapters, nine diagrams and local links. The local edition also preserved the full walkthrough paragraph and reversed cleanly.

Run these read-only checks from [source](source/). Set `REPO` to the CaseBaton checkout. The second check expects the local README with SHA-256 `369c64673ea89463d222da773d2155b322307917736de31746baf37dbbfe68bf`, the walkthrough guide and its Makefile target. A mismatch means the checkout has changed. Review the difference before using a patch.

```sh
export DESIGN="$(cd .. && pwd)"
base=bf919dc701823ec9d08ded84b68db1477f82bf80
clean=$(mktemp -d)
git -C "$REPO" archive "$base" | tar -xf - -C "$clean"
git -C "$clean" apply --check --whitespace=error-all "$DESIGN/CaseBaton-README.patch"
sha256sum "$REPO/README.md"
git -C "$REPO" apply --check --whitespace=error-all "$DESIGN/CaseBaton-README-local.patch"
```

## Reproduction commands

Run from [source](source/README.md) in a working copy of the package. The build commands overwrite the exports. Browser checks use the paths to the installed Playwright Core modules and axe script. Chrome used Playwright Core 1.59.1. Firefox and WebKit used version 1.62.1. The build used Node 24.15.0, npm 11.12.1, Chrome 159, Python Markdown, Inkscape 1.4.3, Poppler and FFmpeg 8.0.1. The extract and repository tests need the original project. No tooling is needed to open the designs.

### Identity, print and website

```sh
export DESIGN="$(cd .. && pwd)"
export PLAYWRIGHT_CORE="$REPO/staffweb/node_modules/playwright-core/index.mjs"
npm ci --ignore-scripts --no-audit --no-fund --prefer-offline
node extract.mjs "$REPO" --check
node studies/brand.mjs
bash studies/export.sh
node studies/studies.mjs
node repository-art.mjs
node identity/build.mjs
node identity/print.mjs
node build.mjs
node studies/states.mjs
node test/measure.mjs
node --test test/flow.test.mjs test/mark.test.mjs
node test/art.mjs
node test/identity.mjs 320 390 730 731 768 850 851 1024 1280 1440
node test/handout.mjs
pdftoppm -png -scale-to 450 ../CaseBaton-Identity.pdf /tmp/casebaton-guide
pdftoppm -png -scale-to 450 ../Before-the-list.pdf /tmp/casebaton-exercise
```

### Browser journeys

`AXE` points to the local axe.min.js and `BROWSER_RUNTIMES` points to the Playwright Core module for the second pair of engines.

```sh
for suite in smoke routes theatre contact-tabs responsive movie exchange sections design comparison
do
  node "test/$suite.mjs" || exit 1
done
node test/play.mjs 1440 390 320
node test/roles-motion.mjs 1440 390
node test/scenes.mjs
node test/handoff.mjs 1440 1080 1024 900 800 799 768 390 320
node test/layout.mjs 320 375 390 600 601 699 700 768 820 899 900 1024 1280 1440 1920
node test/access.mjs 1440 768 375 320
for engine in webkit firefox
do
  for suite in smoke exchange routes movie responsive sections handoff identity handout design comparison
  do
    ENGINE="$engine" PLAYWRIGHT_CORE="$BROWSER_RUNTIMES" node "test/$suite.mjs" || exit 1
  done
done
node test/public-links.mjs
"$REPO/.venv/bin/python" read-notes.py
node test/notes.mjs
```

### Film and GitHub

The rendering commands rebuild the film. Run the website build again after replacing any of the embedded assets. The repository kit tests the clean patch in a temporary archive and runs `make test-docs` there.

```sh
node movie/render.mjs --board
node movie/render.mjs
bash movie/web-copy.sh
check=$(mktemp -d)
bash test/video.sh "$check"
cmp "$check/CaseBaton.audio" "$check/overview.audio"
node build.mjs
node repo-images.mjs
node repo-media.mjs
python3 repository-kit.py "$REPO"
node repo-verify.mjs
```

### Recovery and integrity

From the top of the unpacked folder, check the included files before rebuilding. To restore the earlier edition into its own directory use a checkout with the local tag.

```sh
sha256sum -c SHA256SUMS
original=$(mktemp -d)
git -C "$REPO" archive design/casebaton-calendar-v1:design/casebaton | tar -xf - -C "$original"
(cd "$original" && sha256sum -c SHA256SUMS)
cmp "$original/CaseBaton.html" reference/CaseBaton.html
```

## Limits

- All patients and staff in the examples are fictional. The calendar cannot make a real booking. The product captures are separate from the proposed components.
- Phone and tablet views use browser emulation. No physical device, screen reader, print proof, hospital usability test or trademark clearance is included.
- The logo, illustrations, wording, agendas and colour system are proposals. The [artwork record](assets/Illustrations.md) identifies the generated images and the paper mock-up.
- The local viewer approximates GitHub. A hosted README, social card, production bundle and live site update remain outside this review. The staff dashboard is unchanged.
