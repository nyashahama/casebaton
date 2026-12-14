# What the theatre team should see

[Try Monday’s opening](CaseBaton.html) · [Compare two bookings](Design.html#website/hold) · [Review the drawings](Design.html#boards/3) · [Read the proposed README](GitHub.html)

A theatre clerk opens the page on Friday. The useful question is **who can take Monday at 08:00, and what happens to the two people involved?** The page should let the clerk answer it before signing in. A hospital manager should be able to tell whether the hospital actually completed an extra operation.

## What I took from YouShift

I inspected the public site at desktop and phone widths and tried the navigation, role controls and product demonstrations. [YouShift’s YC profile](https://www.ycombinator.com/companies/youshift) puts it in physician scheduling. The useful comparison for CaseBaton is how clearly it explains complex work.

| What I observed | Decision for CaseBaton |
| --- | --- |
| The [home page](https://www.youshift.com/) names the job and the buyer. I measured a 64 px headline at 1,440 px and about 40 px on a 390 px phone. The next large object is the schedule itself. | Start with a specific use of theatre time. Give the calendar room to show the old and proposed dates together. On a phone, show the open slot and the five candidates first. |
| The desktop home demonstration I inspected was a roughly 112-second movie. Its role selector changed both the task list and the demonstration. | Let visitors make a decision on the list. Offer a separate [50-second, captioned tour](film/CaseBaton.mp4). Each of the nine desks gets its own brief sequence, a real workspace capture and a demo link. |
| [Open shifts](https://www.youshift.com/open-shift-management) links a gap to eligibility and responses. [AI scheduling](https://www.youshift.com/ai-physician-scheduling) shows the inputs that drive a schedule. | Give each excluded person a specific reason. Show the source of each check for N.D. The hospital team decides whom to call. No AI claims or calendar edits are implied. |
| [Payroll](https://www.youshift.com/physician-payroll-software) connects an operational record to downstream financial work. [Health systems](https://www.youshift.com/for/health-systems) speaks to a broader buying group. | A paid operation needs both a register entry and matching payment evidence. A second booking alone does not increase the completed count. A pilot buyer can change that assumption and see the count respond. |
| The path to a [demonstration](https://www.youshift.com/demo) remains easy to find across the site. | Keep one visible way to arrange a walkthrough. Give operations, pilot and access discussions different agendas. Each opens the matching topic on the [existing enquiry form](https://casebaton.com/contact/). |

The new artwork uses CaseBaton’s own fictional lists, a proposed two-tab mark, and original diagrams. The illustrated staff are fictional. [Asset sources and prompt](assets/Provenance.md) explain how they were made. No customer logos, testimonials, adoption figures or projected savings have been added.

## Choosing the opening

I laid out a [calendar](design/01-Calendar.svg) and a [task queue](design/02-Worklist.svg) in editable layers before making the interaction. The queue gives each exception more room. I chose the [calendar and reserve list together](design/03-Theatre-2.svg) because the visitor can see both Monday’s gap and N.D.’s existing Wednesday booking without changing screens.

The [phone](design/04-Phone.svg) and [tablet](design/16-Tablet-and-phone.svg) use different arrangements. A phone shows both dates together when an offer is accepted. A tablet keeps the candidates visible when the user switches mornings. The [opening sequence](design/15-Opening-and-verification.svg) runs once, stops on interaction and respects reduced motion.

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
| [Lucide](https://lucide.dev/license) 1.91.0 and [Inter](https://rsms.me/inter/) | Icons and the existing site typeface. Text accompanies booking states. |
| [Inkscape](https://inkscape.org/) and [Preact](https://preactjs.com/) | Editable layered SVG studies and an isolated working prototype. The [source](source/README.md) includes the drawings’ generators, component code, exact package lock and tests. |
| [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M) via [kokoro-onnx](https://github.com/thewh1teagle/kokoro-onnx) | Local synthetic voice for the film. Its score is original. The film uses timed interface scenes, an editable script, a transcript and captions. |

I also compared the [Origin event calendar](https://github.com/origin-space/event-calendar), the [shadcn calendar](https://github.com/shadcn-ui/ui/blob/main/apps/v4/content/docs/components/base/calendar.mdx), [Radix Dialog](https://www.radix-ui.com/primitives/docs/components/dialog) and [Base UI Popover](https://base-ui.com/react/components/popover). The job needed timed blocks, a small anchored detail and ordinary keyboard controls. A new event editor, date picker and second UI system would add work unrelated to the decision. The design uses native buttons, checkboxes, select controls and dialogs. [Package notices](Notices.txt) travel with the preview.

## Where the evidence comes from

The public fictional workspace supplies the three mornings, five reserve candidates, booking histories and register rows. The [capture manifest](source/screen/captures.json) records the route, viewport and SHA-256 hash for each of 24 captures. The illustrative calendar and performance examples operate only in memory. The [README proposal](repository/README.md) also shows a [report from the signed-in rehearsal](repository/.github/staff-report.png) run against the Go service and disposable PostgreSQL. The public demo and signed-in application have different responsibilities.

## A constraint for the site build

The [existing site checker](https://github.com/nyashahama/casebaton/blob/bf919dc701823ec9d08ded84b68db1477f82bf80/site/scripts/check.ts) gives the home page 60,000 compressed JavaScript bytes and content pages 20,000. A fresh build of that revision used 21.0 KB on the home page and 19.9 KB on Product. The offline prototype packs every route, the movie and every capture into one file. Its [measured script](review/checks/bundle.json) is 120,662 compressed bytes before embedded media. FullCalendar accounts for 202,635 of the 381,853 minified script bytes. These are two different build layouts.

For a production port, preserve the site’s prerendered headline and route links. Render the three fixed mornings from the example at build time. Load detail interactions only where used, and fetch the film on demand. A lightweight first frame is especially important because this version of FullCalendar uses Preact 10 while the site ships Preact 11. Keep the existing enquiry transport and approved legal text. Verify each route against the actual build budget before publication. The review file is designed to run offline.
