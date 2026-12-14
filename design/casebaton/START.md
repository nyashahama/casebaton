# CaseBaton · Exchange

Open [Design.html](Design.html). Choose **Original** or **Exchange** to compare the same page in either design. The list at the left jumps to 32 examples. The screen controls keep the review at full width, 820 px or 390 px when there is room. Switching versions restarts a scenario.

**Start with the orange baton.** Select Wednesday’s date in the illustration, then Monday’s. They open the same two records as the calendar. Let N.D. decline the earlier date. Next, accept and choose **No hospital reply?**. Watch the task pass to the booker. Check all three facts to see the two follow-ups.

## What to open

| File | Purpose |
| --- | --- |
| [Website](CaseBaton.html) | Self-contained, interactive preview. The list, booking checks and nine team examples work offline. |
| [Identity](Identity.html) | Replay the mark, download the full logo or symbol, check colour pairs and see the artwork in use. |
| [Brand guide](CaseBaton-Identity.pdf) | Seven pages on the logo, colour, typography, illustration, tasks and print. |
| [Before the list](Before-the-list.pdf) | A four-page A5 exercise. Use the 10, 20 and 15-minute sections with fictional cases. |
| [Design studies](Design.html#boards/5) | Eighteen editable plates from the opening studies to phone and desktop examples. |
| [Film](film/CaseBaton.mp4) | The original 50-second story with new titles, illustrations and motion. [Captions](film/CaseBaton.vtt) and [transcript](film/Transcript.txt) are included. |
| [GitHub proposal](GitHub.html) | Light and dark README preview, signed-in rehearsal report, public demo captures and media. |
| [Design notes](Research.html) | The choices behind this direction and the first reference study. |
| [Checks and limits](Verification.html) | Evidence, exact commands and what still needs human review. |
| [Editable source](source/README.md) | Artwork generators, type, handout, component examples, tests, film and repository proposal. |

## What is real

This is a local design review for an existing application. All people and cases are fictional. Captures of the application and the illustrated calendar are identified separately. The website cannot edit bookings, contact a patient or submit a request. Enquiry links open the existing public form. Keep patient details out of that form.

## GitHub presentation

The [preview](GitHub.html) shows the application and the people who use it. The [social image](repository/social-preview.jpg) is separate. Choose only one patch if you decide to adopt the README and its eleven supporting files.

- [Clean base](CaseBaton-README.patch) targets `bf919dc701823ec9d08ded84b68db1477f82bf80`.
- [Local walkthrough edition](CaseBaton-README-local.patch) fits the working README at review time. It keeps the additional `make walkthrough` paragraph. Use it only with the corresponding local guide and Makefile changes.

[Verification](Verification.html) includes read-only checks for each version. Nothing has been applied to the working checkout, staff dashboard, public site or GitHub.

## The first edition

The [original website](reference/CaseBaton.html) is byte-identical to the approved calendar. Its complete editable package was committed first as `809fc6a9804e6b5a420b5a8af049f5578a6e9dea` and tagged `design/casebaton-calendar-v1`. This command makes a separate copy without disturbing a checkout.

```sh
git archive --format=zip --output=calendar-v1.zip design/casebaton-calendar-v1:design/casebaton
```

The [asset notes](assets/Provenance.md), [illustration prompts](assets/Illustrations.md) and [licences](Notices.txt) travel with the project.
