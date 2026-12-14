# Why the handoff belongs to CaseBaton

[See the identity](Identity.html) · [Try the calendar](CaseBaton.html) · [Switch versions](Design.html#website/list) · [See the README](GitHub.html)

A person gives up Monday at 08:00. Another patient could come in two days earlier. A clerk can make the offer, a booker has to check both places, and the first patient still needs a new date. **Who has the next task?** That question gives the name CaseBaton a job on the page.

## Three directions

I kept the three mornings and five candidates from the [original calendar](reference/CaseBaton.html) in each study. This made it possible to compare the opening, the illustration and the typography while the product example stayed the same.

| First drawing | What it brings to the page |
| --- | --- |
| [Exchange](identity/drawings/01-Exchange.svg) | Hands bring a person into the story. The angled baton works as a small symbol, a timeline marker and the point where the next person takes over. |
| [First opening](identity/drawings/02-First-opening.svg) | The clock makes the available time immediately clear. It gives no clue about the two patients involved. |
| [Iris](identity/drawings/03-Iris.svg) | The radial drawing suggests ophthalmology. It has less to say about the work of the clerk, practice and booker. |

I chose Exchange. In the [fourth drawing](identity/drawings/04-Delivery.svg) the print sat beside the headline. In the [fifth](identity/drawings/05-Transfer.svg) it acquired dates. In the working design, selecting either date opens the corresponding appointment. The picture, calendar and next task all change together.

## What should travel into the product

- **The symbol.** [Twelve studies](identity/drawings/10-Symbols.svg) tested the ends, angle and gaps. Drawing seven keeps two curves open around one orange stroke. The wordmark is drawn as outlines. The same gesture shows who owns the task, marks a point in the booking history and joins the two sides of the closing mark in the film.
- **A readable list.** Newsreader asks the public question. Inter carries every case, status and time. Keep the three mornings aligned on a large screen. Keep both places visible on a phone when the hospital has to check a move. Compare the [wide](identity/drawings/15-Calendar.svg) and [phone](identity/drawings/16-Phone.svg) examples.
- **The colour rule.** A short stroke of orange is a pointer. A booking always has a text label. The [identity guide](Identity.html#colour) shows contrast values, including the weak contrast of small orange type on light paper. A later dashboard can keep the names, colour roles and calendar spacing without taking illustrations into dense tables.
- **Two calls.** Keep the patient who cancelled visible after someone else takes Monday. The next action should name a person, the task and the time due when known. The [paper exercise](Before-the-list.pdf) makes a theatre team decide who calls whom.

The illustrations use fine lines and one bright detail. A ledger stands for the official record, a receiver for the outstanding call and a lens for the register. The empty theatre is fictional. [Illustrations and prompts](assets/Illustrations.md) and [staff portrait sources](assets/Provenance.md) document their origin. The cover on the green folder is a visual mock-up.

## What the first review learned from YouShift

I inspected the public site at desktop and phone widths and tried the navigation, role controls and product demonstrations. [YouShift’s YC profile](https://www.ycombinator.com/companies/youshift) puts it in physician scheduling. The useful comparison for CaseBaton is how clearly it explains complex work.

| What I observed | Decision for CaseBaton |
| --- | --- |
| The [home page](https://www.youshift.com/) names the job and the buyer. I measured a 64 px headline at 1,440 px and about 40 px on a 390 px phone. The next large object is the schedule itself. | Start with a specific use of theatre time. Give the calendar room to show the old and proposed dates together. On a phone, show the open slot and the five candidates first. |
| The desktop home demonstration I inspected was a roughly 112-second movie. Its role selector changed both the task list and the demonstration. | Let visitors make a decision on the list. Offer a separate [50-second, captioned tour](film/CaseBaton.mp4). Each of the nine desks gets its own brief sequence, a real workspace capture and a demo link. |
| [Open shifts](https://www.youshift.com/open-shift-management) links a gap to eligibility and responses. [AI scheduling](https://www.youshift.com/ai-physician-scheduling) shows the inputs that drive a schedule. | Give each excluded person a specific reason. Show the source of each check for N.D. The hospital team decides whom to call. No AI claims or calendar edits are implied. |
| [Payroll](https://www.youshift.com/physician-payroll-software) connects an operational record to downstream financial work. [Health systems](https://www.youshift.com/for/health-systems) speaks to a broader buying group. | A paid operation needs both a register entry and matching payment evidence. A second booking alone does not increase the completed count. A pilot buyer can change that assumption and see the count respond. |
| The path to a [demonstration](https://www.youshift.com/demo) remains easy to find across the site. | Keep one visible way to arrange a walkthrough. Give operations, pilot and access discussions different agendas. Each opens the matching topic on the [existing enquiry form](https://casebaton.com/contact/). |

The useful standard is how quickly a visitor can understand the work and try a representative decision. The [case comparison](Design.html#website/hold) opens the same example in either design. Changing editions resets the actions inside that example. The original is preserved verbatim in the archive.

## Three tests of the design

1. **A decline.** Choose N.D. and decline Monday. Wednesday must remain booked. J.R., the person who gave up Monday, still needs follow-up. Then inspect a different candidate and find the reason an offer cannot proceed.
2. **A missing reply.** Open [Booking changes](CaseBaton.html#/product/?view=handoff) and compare K.M. with W.S. Follow the timestamps. W.S. has a reference and one positive check. Contact stays on hold. The booker has a task before 15:00. K.M.’s verified change passes to the clerk with a 14:30 call due. [Desktop and phone studies](Design.html#boards/17) show how the two dates converge.
3. **A second operation.** Change Wednesday from booked to completed on [Hospital pilot](CaseBaton.html#/pilot/). Now inspect the [register and ledger](CaseBaton.html#/product/?view=register). A completed procedure and a collected payment are separate facts.

These are criteria for a review with hospital staff. I tested the software paths. I have no evidence yet of how quickly a new visitor understands them or how the design affects enquiries.

## Open-source components I used

| Component | What it does here |
| --- | --- |
| [FullCalendar standard TimeGrid](https://fullcalendar.io/docs/timegrid-view) 6.1.22 | Lays out the desktop mornings to the minute. CaseBaton supplies the records, controls and statuses. The [standard licence](https://fullcalendar.io/license) covers the plugins used. There is no premium resource view. |
| [Floating UI](https://floating-ui.com/docs/autoupdate) 1.8.0 | Anchors an appointment or readiness detail to its control. The popover can flip or shift when space is tight. |
| [Embla Carousel](https://www.embla-carousel.com/) 8.6.0 | Supports dragging across roles, alongside explicit role buttons and next and previous controls. |
| [Motion](https://motion.dev/docs/animate) 15.0.2 | The small animate entry point handles brief transitions. The calendar, booking diagram and role examples retain readable resting states. |
| [Lucide](https://lucide.dev/license) 1.91.0, [Inter](https://rsms.me/inter/) and [Newsreader](https://github.com/productiontype/Newsreader) | Icons and two type families already present in the project. Text accompanies booking states. |
| [Inkscape](https://inkscape.org/) and [Preact](https://preactjs.com/) | Editable layered SVG studies and an isolated working prototype. The [source](source/README.md) includes the drawings’ generators, component code, exact package lock and tests. |
| [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M) via [kokoro-onnx](https://github.com/thewh1teagle/kokoro-onnx) | Local synthetic voice for the film. Its score is original. The film uses timed interface scenes, an editable script, a transcript and captions. |

I also compared the [Origin event calendar](https://github.com/origin-space/event-calendar), the [shadcn calendar](https://github.com/shadcn-ui/ui/blob/main/apps/v4/content/docs/components/base/calendar.mdx), [Radix Dialog](https://www.radix-ui.com/primitives/docs/components/dialog) and [Base UI Popover](https://base-ui.com/react/components/popover). The job needed timed blocks, a small anchored detail and ordinary keyboard controls. A new event editor, date picker and second UI system would add work unrelated to the decision. The design uses native buttons, checkboxes, select controls and dialogs. [Package notices](Notices.txt) travel with the preview.

## Where the evidence comes from

The public fictional workspace supplies the three mornings, five reserve candidates, booking histories and register rows. The [capture manifest](source/screen/captures.json) records the route, viewport and SHA-256 hash for each of 24 captures. The illustrative calendar and performance examples operate only in memory. The [README proposal](repository/README.md) also shows a [report from the signed-in rehearsal](repository/.github/staff-report.png) run against the Go service and disposable PostgreSQL. The public demo and signed-in application have different responsibilities.

## A constraint for the site build

The [existing site checker](https://github.com/nyashahama/casebaton/blob/bf919dc701823ec9d08ded84b68db1477f82bf80/site/scripts/check.ts) gives the home page 60,000 compressed JavaScript bytes and content pages 20,000. The offline design contains every route, the film, the handout and the full set of captures. Its [script measurement](review/checks/bundle.json) is 121,570 gzipped bytes before the embedded files. FullCalendar accounts for 202,635 of the 384,517 minified script bytes. These figures describe the local prototype.

For a production port, preserve the site’s prerendered headline and route links. Render the three fixed mornings from the example at build time. Load detail interactions only where used, and fetch the film and PDF on demand. A lightweight first frame is especially important because this version of FullCalendar uses Preact 10 while the site ships Preact 11. Keep the existing enquiry transport and approved legal text. Verify each route against the actual build budget before publication. The review file is designed to run offline.
