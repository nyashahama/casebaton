# The desk

The desk is the workspace on the fictional Friday shift (`make workspace`). It puts the shift's decisions on one screen. The calendar shows **where** a change would happen. The work column shows **who** acts next. The handover explains **why** someone is still waiting.

It is the reviewed CaseBaton workspace design (December 2026), ported from Preact to React with its behaviour unchanged.

## In the live workspace

The live workspace (`make staff`) is moving to the desk one stage at a time. So far it uses the desk's shell: `live-shell.jsx` draws the demo's sidebar, header, search dialog and Switch workspace dialog for the signed-in person, their workspaces and grants. Where the demo has no live data yet (notifications, the greeting, On duty and Handover) the shell leaves it out; those arrive with the pages that use that data. Light and dark mode and Sign out are in the Switch workspace dialog's footer, where the demo keeps its preview options. The clerk's Today is the desk's board (`live-board.jsx`): the calendar beside the work column (`live-work.jsx`), which draws the live shift as the demo's My work, with Waiting and Team behind a switch, contact holds, and the handover from the duty roster. Theatre lists for the clerk, manager and booker are the board's lists page: the calendar on the facility's sessions, with the demo's session details. A booking opens the live case record until its desk panel is wired. The other pages are still the earlier live pages in `src/App.tsx` (`deskPage` names the ones that have moved), with the desk's palette and type from `src/styles/identity.css`.

The calendar reads everything it shows from `d.sessions`: one column per list in start order, the dates, the theatre (or each list's theatre when there are several), and an axis from the hour at or before the earliest list to past the latest end, in 45-minute rows. The demo's five Theatre 2 lists from 08:00 are one case of that.

Those pages render inside a `.legacy` element. Both sets of stylesheets use plain class names such as `.row` and `.top`, so the live build runs `workspace/css-regions.js`, which confines the earlier sheets to `.legacy` and the desk's sheets to everything outside it. A page that moves to a desk screen stops rendering `.legacy`. `styles/live.css` holds the few rules the live shell needs beyond the demo's, such as links in place of buttons.

## How it fits the workspace

| Piece | Where | What it does |
| --- | --- | --- |
| Records | `src/data/seed.ts`, `src/data/store.tsx` | The desk reads `state` from the shared demo store. Changes last for the tab in `sessionStorage`. |
| Actions | `src/data/demo-actions.ts` | The one set of demo actions. The store and the desk both use it. |
| Rules | `model.js` | `play(records, action, ...args)` checks that the person may act, applies the action to a copy and returns it. The desk commits the copy to the store. `tiles`, `queue` and `eligible` derive the calendar and the work column. |
| Pages | `structure.js` | The pages in each workspace and their addresses: `/clerk`, `/clerk/worklist`, `/booker/history`. |
| Addresses | `app.jsx`, `src/router.tsx` | The address names the workspace and page. `/clerk/openings/O-1` also opens that record. Selected records, dialogs and calendar views stay in memory. |
| Screens | the other `.jsx` files | Shell and header (`app.jsx`), calendar (`calendar.jsx`), work column (`next.jsx`), details (`detail.jsx` and the record files), pages (`pages.jsx` and the list files), dialogs (`utility.jsx`). |
| Styles | `styles/` | `theme.css` holds the palette, type and dark theme. The other sheets follow the screens. `mobile.css` covers tablets and phones. |

Switching workspace signs in as that person and opens their page. A handoff such as **Switch to Sipho** keeps the record open for them.

## Code

The screens are JavaScript, as reviewed. `npm run build` checks them with `tsconfig.desk.json`, the settings the design was verified with: types are inferred, with no strict null checks. `src/desk/css.d.ts` types the CSS variables the screens pass to the stylesheets.

`icons.js` holds only the [Lucide](https://lucide.dev) glyphs the screens name. Add a glyph by copying its node list from Lucide.

## Tests

```sh
node --test workspace/test/desk-day.test.mjs     # rules: offers, holds, calls, roles
CHROME_BIN=$(command -v google-chrome) node workspace/test/desk.mjs           # every check
CHROME_BIN=$(command -v google-chrome) node workspace/test/desk.mjs journey   # one check
```

`desk.mjs` starts Vite and Chrome. Each page fails on any script error, React warning or request that leaves the workspace.

| Check | What it covers |
| --- | --- |
| `journey` | Wednesday to Monday at five sizes: blocked candidate, offer, booker, missing reply, verified move, call, refusal, retry and search |
| `roles` | List recheck, queues, practice evidence, import rows, release approval, rejected change, contact hold, finance, membership, reload, linked addresses |
| `keys` | Calendar arrows, Enter, Escape and focus return, search and the view menu |
| `calendar` | The connector avoids other bookings at four widths. Times and blocker labels fit at 18 widths. |
| `coverage` | All 36 pages and a record on each, for nine roles at five sizes: no overflow or empty pages, and no patient details for finance, stock or administration |

## Sources and licences

The design worked from CaseBaton at 5be1221. Its Friday shift is `seed.ts` and its actions are the store's, so the two cannot drift. Every person, number and reference is fictional.

- The light and dark signatures (`assets/signature-*.svg`), the symbol and the favicon match `site/public/brand`. The staff portrait sheet (`assets/staff.webp`) and the receiver, handoff, ledger and lens illustrations match `site/public/media`. They were made for CaseBaton with image generation. No customer photographs are included.
- Inter and Newsreader are the files in `public/fonts`, with their licences.
- The glyphs in `icons.js` are from Lucide ([licence](assets/lucide-LICENSE.txt)).

The review also looked at how [YouShift](https://www.youshift.com/) presents availability, how [FullCalendar’s time grid](https://fullcalendar.io/docs/timegrid-view) compares days and how [Linear’s display options](https://linear.app/docs/display-options) offer other views of the same work. No code, artwork or screenshots from them are included.
