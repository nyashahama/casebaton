# The desk

The desk puts the shift's decisions on one screen. The calendar shows where a change would happen. The work column shows who acts next. The handover explains why someone is still waiting. The standalone React demo uses one fictional shift. The signed-in application uses the facility's records and permissions.

## In the signed-in workspace

`live-shell.jsx` shows only the workspaces and actions available to the signed-in user. It provides search, appearance, workspace switching and sign out.

- `live-board.jsx` shows Today for the clerk and Theatre lists for the clerk, manager and booker. `live-work.jsx` shows assigned work, waiting replies, team work, contact holds and handover.
- `src/data/live-calendar.ts` matches bookings and openings by session. The signed-in calendar aligns actual slot boundaries across rooms. Funding status describes one check. A stale hospital list needs a recheck even when funding was verified.
- `live-openings.jsx` uses the service's candidate order, evidence requests, priority decisions and offer receipts. The clerk reviews the full list before an offer. Acceptance holds the dates for the booker.
- `src/App.tsx` selects the page for each role. The specialist forms in `src/views/` use the same palette and type through `src/styles/identity.css`.

Those forms render inside a `.legacy` element. Both sets of stylesheets use plain class names such as `.row` and `.top`, so the live build runs `workspace/css-regions.js`, which confines the earlier sheets to `.legacy` and the desk's sheets to everything outside it. A page that moves to a desk screen stops rendering `.legacy`. `styles/live.css` holds the few rules the live shell needs beyond the demo's, such as links in place of buttons.

## How it fits the workspace

| Piece | Where | What it does |
| --- | --- | --- |
| Records | `src/data/seed.ts`, `src/data/store.tsx` | The desk reads `state` from the shared demo store. Changes last for the tab in `sessionStorage`. |
| Actions | `src/data/demo-actions.ts` | The one set of demo actions. The store and the desk both use it. |
| Rules | `model.js` | `play(records, action, ...args)` checks that the person may act, applies the action to a copy and returns it. The desk commits the copy to the store. `tiles`, `queue` and `eligible` derive the calendar and the work column. |
| Pages | `structure.js` | The pages in each workspace and their addresses: `/clerk`, `/clerk/worklist`, `/booker/history`. |
| Addresses | `app.jsx`, `src/router.tsx` | A record link such as `/clerk/openings/O-1` opens the reserve list beside the calendar. `/clerk/lists?session=mon` selects Monday. Access follows the demo role and active membership. |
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
