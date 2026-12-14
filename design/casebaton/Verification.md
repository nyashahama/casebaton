# Review evidence

**14 December 2026.** The deliverable is a local design study. The test data is fictional. The public site, staff service, GitHub default branch and existing pull request were left as found.

## What passed

| Question | Evidence |
| --- | --- |
| Does the example represent the application? | I checked 12 morning slots, five candidates, four readiness checks, two booking histories and five register rows against the pinned demo seed. The [capture manifest](source/screen/captures.json) identifies each of the 24 PNGs. |
| Can a visitor try the difficult paths? | Eight state and calculation tests passed. The browser checks exercised all 12 appointment details, refusal, a missing reply, partial verification, both dated holds, the successful callback, reset, manual interruption and playback. The nine role scenes each ran through three states at desktop and phone widths. |
| Do the new history links lead to the right outcome? | I checked two histories, three timestamps each, the work owner, the time due and the matching demo link. Keyboard checks included replaying older events, returning to the final event, following a field note, repeating a link and going back. [Confirmed](review/Booking-verified.png) · [Held](review/Booking-hold.png) |
| Does it fit? | [240 layout checks](review/checks/layout.json) across 16 route variants and 15 widths from 320 to 1,920 px reported zero missing images, bad main heading counts or detected page overflows. The touch simulation changed widths during a hold without losing a check. I also inspected [desktop](review/Home-desktop.png), [tablet](review/Home-tablet.png), [phone](review/Home-phone.png) and [phone verification](review/Phone-checks.png) renders. |
| Is it usable without automatic movement? | I exercised reduced motion, visible focus, keyboard menus, return focus, dialog dismissal, story pause and replay. The selected axe-core 4.12.0 rules reported [no violations](review/checks/axe-violations.json) in 17 states at four widths. The scan covers a sample and cannot establish accessibility conformance. |
| Do the destination links work? | A GET-only check in Chrome confirmed [21 public destinations](review/checks/public-links.json), including the 12 original capture routes, all nine role entries, the public legal pages and three preselected contact topics. No enquiry was submitted. No staff account or patient record was used on a public host. |
| Is the film usable? | The master, smaller player copy and repository MP4 each decode at 1,920 × 1,080 and 30 fps with 1,500 frames, 50 seconds, nine chapters and the same stereo AAC stream. The HTML player uses a separate [15-cue VTT](film/CaseBaton.vtt). The two downloadable films carry a subtitle track. The player displayed captions and supported chapter seeking in all three engines. [Frame review](review/15-Tour-export.png) · [Transcript](film/Transcript.txt) |
| Is the application real? | The separate staff browser rehearsal passed FR-01 through FR-13 using the Go service, signed-in UI, disposable PostgreSQL and ten synthetic accounts. It included a dropped response, stale funding, masked access, revoked access and facility controls. The identity provider was a fixture. The supervisor and manager share a workspace. [Report revision 2](repository/.github/staff-report.png) |
| Is the GitHub proposal usable? | The binary patch applied to a disposable Git archive of `bf919dc701823ec9d08ded84b68db1477f82bf80`. The 12 files matched the package byte for byte. No unrelated path changed. `make test-docs` checked 77 registered routes, 154 API components, 40 handbook chapters, nine diagrams and local links. The local README viewer passed six widths, light and dark modes, caption and transcript checks, media credits, anchors and a byte-identical README download. |
| What does it cost to load? | The [file measurement](review/checks/bundle.json) counts the entire offline package and separates the script from the embedded media. A fresh build of `main` passed its existing checks and showed 21.0 KB of compressed home-page JavaScript. The clean build had no form environment variables. The local prototype links to the configured public contact page. |

## Reproduction commands

Run from [source](source/). [Build instructions](source/README.md) describe the expected environment. The test environment used Node 24.15.0, npm 11.12.1, Chrome 159, Playwright Core 1.59.1 for Chrome and 1.62.1 with its bundled Firefox and WebKit, Python 3.14, Markdown 3.10.2, Inkscape 1.4.3 and FFmpeg 8.0.1. `REPO` identifies the trusted CaseBaton checkout with the normal local toolchain. `BROWSER_RUNTIMES` identifies the optional second Playwright Core entry. `AXE` points to axe.min.js.

### Offline design

```sh
export DESIGN="$(cd .. && pwd)"
export PLAYWRIGHT_CORE="$REPO/staffweb/node_modules/playwright-core/index.mjs"
npm ci --ignore-scripts --no-audit --no-fund --prefer-offline
node extract.mjs "$REPO" --check
node build.mjs
node test/measure.mjs
node --test test/flow.test.mjs
node test/smoke.mjs
node test/routes.mjs
node test/theatre.mjs
node test/contact-tabs.mjs
node test/responsive.mjs
node test/movie.mjs
node test/play.mjs 1440 390 320
node test/roles-motion.mjs 1440 390
node test/scenes.mjs
node test/handoff.mjs 1440 1080 1024 900 800 799 768 390 320
node test/sections.mjs
node test/layout.mjs 320 375 390 600 601 699 700 768 820 899 900 1024 1280 1440 1920
node test/access.mjs 1440 768 375 320
node test/design.mjs
```

### Other browser engines

```sh
for engine in webkit firefox
do
  for suite in smoke routes movie responsive sections design
  do
    ENGINE="$engine" PLAYWRIGHT_CORE="$BROWSER_RUNTIMES" node "test/$suite.mjs"
  done
  ENGINE="$engine" PLAYWRIGHT_CORE="$BROWSER_RUNTIMES" node test/handoff.mjs 1440 390
done
```

The shared browser harness rejects HTTP and HTTPS requests during offline tests. WebKit blocks local files under its emulated offline switch, so its tests use request interception alone. The other two engines also have the offline switch enabled. Only the explicit public-destination check below visits the public hosts.

### Source and publication checks

```sh
git -C "$REPO" ls-remote origin refs/heads/main
git -C "$REPO" diff --exit-code bf919dc701823ec9d08ded84b68db1477f82bf80 HEAD -- workspace/
python3 test/site.py "$REPO"
node test/public-links.mjs
bash test/rehearse.sh "$REPO" signed-in
node repo-images.mjs
node repo-media.mjs signed-in
python3 repository-kit.py "$REPO"
node repo-verify.mjs
```

The site and staff scripts use separate temporary archives of the pinned commit. The staff script checks lockfiles and copies the corresponding local build dependencies. It builds the embedded browser UI and the Go binary with the archive revision before `make -o build test-staff-browser`. The README kit runs `git apply --check`, applies only to a disposable copy, compares the result and calls `make test-docs`. The tested base and the clean presentation worktree had identical workspace code. The commands above require the private checkout. Ordinary design review does not.

### Film and visual checks

```sh
node movie/render.mjs --board
bash test/video.sh video-checked
cmp video-checked/CaseBaton.audio video-checked/overview.audio
node test/look.mjs 'home|1440|1190|1|/|top' 'phone|390|1130|1|/|top'
```

FFmpeg measured −15.4 LUFS integrated loudness and −3.5 dBFS peak. The smaller encode scored 0.997602 SSIM against the master. I checked the script against a local automated transcription using `qa-env/bin/python test/speech.py "$DESIGN"/film/CaseBaton.mp4` with `ASR_MODEL` pointing to the local English base model. Normalised sequence similarity was 0.9742. The remaining differences included compound-word and British/US spelling variants. This is an automated speech check.

### What remains unverified

- No physical handset, screen reader or hospital staff usability session was available. The working example is a simulation and the staff rehearsal used synthetic records. No hospital, clinical or financial performance claim follows from these results.
- The proposed mark, typography, illustrations, examples, copy and walkthrough agendas are design decisions for review. The public privacy and terms destinations remain authoritative.
- The offline file includes all routes and the video. It is not suitable for deployment as the site bundle. [Research notes](Research.md) describe the production constraints.
- [GitHub.html](GitHub.html) simulates the README layout. GitHub’s own sanitizer, the uploaded social card and an actual hosted rendering of the proposed revision have not been tested. The patch targets the pinned default branch and is separate from draft PR 97.
