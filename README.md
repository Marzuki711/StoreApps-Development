# Store Apps

Store operations platform: Home sales dashboard, Daily Sales, Manual OT Claim, Management dashboard and User Management. Static front end (GitHub Pages / any static host) talking to two Google Apps Script Web Apps.

## Version 3.9.2 — Employee Record: import columns info

- An info button (ⓘ) left of **Import Excel** shows the Excel columns the import reads: Employee No, Employee Name, Branch Code, Division Code, Department Code, Section Code, Position Code, Birth Date, Employee Status, Date Joined, Superior No, Email, Mobile No, National Id. Click again, click outside or press Esc to close.

## Version 3.9.1 — Headcount: employees per store

- Click a store row (or its › button) to show the store's employees under it: Section, Employee No, Employee Name, Position, Superior Name, Date Joined, Mobile No, Status. Click again to close.
- Sales APSD is now this month, from the 1st to the latest day with sales data (e.g. "December 2026 (1–27 Dec)").
- The list is sorted by Store when the page opens.
- Apps Script: `getHeadcount` in `docs/apps-script/Headcount.gs` now also returns the employees of each store — replace the Headcount file and deploy a new version.

## Version 3.9.0 — Employee › Headcount

- New page **Employee › Headcount** (sidebar, for Admin and users with the *Headcount* or *Employee Database* permission).
- Per store: SV (SV1 + SV2), ASV, CM, PT, FW and Total from Employee Record; Store Name, Operating Hours and HC Required from the **Store Profile** sheet; Sales APSD of last full month from Daily Sales.
- Total FTE = SV + ASV + CM + PT × 0.5 + FW × 1.5. Difference = Total FTE − HC Required.
- Status: **Critical** when Total FTE is below 4.0, **Non Critical** from 4.0.
- Cards: Headcount, Total Required, Critical and Non Critical stores with their shortfall, and totals by position.
- Search, Critical / Non Critical filter and sortable columns. Footer: position totals, average FTE / Required / APSD.
- Apps Script: new `docs/apps-script/Headcount.gs` (action `getHeadcount`) and its `case` in `Code.gs`.

## Version 3.8.3 — Employee Record tidy list

- Mobile No removed from the Employee Record list. The table fits the page on a laptop (names wrap to two lines when the screen is narrow, other columns stay on one line); on a phone it scrolls sideways.
- The list shows **20 employees per page** with page buttons (‹ 1 2 3 ›) under the table; search and the position filter go back to page 1.
- Column labels: Employee Status → **Status**, Section Code → **Section** (list and import preview).

## Version 3.8.2 — Employee Record table columns

- The Employee Record list shows Date Joined, Birth Date and Employee Status after Superior Name (in place of OM and FM), then Mobile No. OM and FM are still saved and shown in the import preview.

## Version 3.8.1 — Employee Record saves by header

- Employee Record now writes every column of `Employee Database` by its header in row 1 (Employee No, Employee Name, Branch Code, Division Code, Department Code, Section Code, Position Code, Birth Date, Employee Status, Date Joined, Superior No, Superior Name, Email, Mobile No, National Id, OM, FM), so the sheet's own column order is kept. v3.8.0 assumed Section Code, Employee No, Employee Name, Position, OM, FM in A–F.
- **Position Code** is saved as the short name (OPS02 → OM, …); no extra Position or Updated At column.
- Manual OT Employee ID search (`getEmployeeDatabase` in `Code.gs`) also reads Section Code, Employee No, Employee Name, Position Code, OM and FM by header (A–F when the headers are missing).
- Apps Script: replace `EmployeeRecord.gs` and `getEmployeeDatabase()` in `Code.gs`, deploy a new version.

## Version 3.8.0 — Employee Record

- New page **Employee › Employee Record** (permission column **Employee Database** in the `Permissions` sheet; Admin always). The "Employee" menu label shows when the user has Attendance or Employee Database.
- **Import Excel** reads the HR Profile export in the browser and shows a preview: New (added), Already saved (replaced), Not in this file (kept as is). **Save to Employee Database** writes to the `Employee Database` sheet, matched by Employee No.
- On import: Position = short name of Position Code (OPS02 OM, OPS66 SV1, OPS73 SV2, OPS67 ASV, OPS68 CM, OPS08 SM, OPS09 ASM, OPS15 PT, OPS52 FW, OPS71 FC, OPS62 SC); Section Code = the number after the last "-", 4 digits (FM208-735 → 0735, CS-3428 → 3428, NA stays NA); Superior Name = Employee Name of Superior No; OM = Employee Name of the OM above the employee; FM = the saved FM, else REPORT PORTAL ADMIN.
- Columns A–F of `Employee Database` stay Section Code, Employee No, Employee Name, Position, OM, FM, so Manual OT's Employee ID search keeps working (its cache is cleared on save). The other fields are written under their own headers; other columns are not touched.
- Apps Script: add `docs/apps-script/EmployeeRecord.gs`, the two `case`s in `doPost` (`getEmployeeRecords`, `saveEmployeeRecords`, see `Code.gs`) and deploy a new version.

## Version 3.5.1 — Attendance permission

- The Attendance page and its "Employee" menu section now use their own **Attendance** permission (column "Attendance" in the `Permissions` sheet) in place of Employee Database. Admins keep full access.

## Version 3.5.0 — Export Excel for Manual OT Claim

- Manual OT Claim has an **Export Excel** button. It downloads the selected tab's claims (Full Timer, Part Timer or Foreign Worker) between Date from and Date to.
- File name: `Manual OT Claim Rymnet_<Type>_<ddmmyyyy>-<ddmmyyyy>.xlsx`, e.g. `Manual OT Claim Rymnet_Full Timer_01122026-21122026.xlsx`.
- Layout follows the Rymnet templates: the same 19 headers, yellow bold header row, thin borders, column widths, frozen panes, no gridlines, and date `d-mmm`, time `h:mm`, hours `0.0`. Foreign Worker keeps Remark hidden, as in its template.
- The file is built in the browser (`js/xlsx-export.js`, no library).
- Apps Script: `getOtClaims.gs` now returns every column by field name (`full: true`). Update `OtClaims.gs` and deploy a new version; until then Export shows a message asking for the update.

## Version 3.4.0 — OM and FM for Full Timer and Part Timer

- Full Timer and Part Timer forms have **OM** and **FM** fields (filled by Employee ID search, like Foreign Worker) and send them when saving.
- Apps Script: the Full Timer and Part Timer sheets now start with **OM, FM** (columns A–B), so `saveData` writes 19 columns for them and `getOtClaims` reads the new positions (`docs/apps-script/Code.gs`, `getOtClaims.gs`). The OT list rows also carry `om` and `fm`.

## Version 3.3.0 — Contact Number for users

- User Management has a **Contact Number** field (Add/Edit User) and column (click to call); search also matches it.
- Apps Script (`docs/apps-script/Auth.gs`, `UserManagement.gs`, `Code.gs`): the `Users` sheet is now read **by header name** (Employee ID, Full Name, Email, Contact Number, Username, Password, Role, Status, Last Login), so columns can be in any order. Contact Number is saved as text so the leading 0 stays. Login, last login, change password and User Management all use this.

## Version 3.2.1 — OT list matches the real sheets

- `docs/apps-script/getOtClaims.gs` now reads the Full Timer / Part Timer / Foreign Worker sheets by the exact column layout `saveData` writes (no header guessing), with the exact `doPost` case to add.
- Part Timer list shows **After 8 Hrs** in place of Approved OT; Foreign Worker shows Position.
- `docs/apps-script/CLEANUP.md`: which Apps Script files can be removed.
- Every date box (OT list Date from/to, Actual Date in the OT forms) now shows **dd/mm/yyyy**, whatever the computer's language setting (`js/date-dmy.js`). The calendar picker and the saved value are unchanged.

## Version 3.2.0 — Manual OT Claim list

- Manual OT Claim now opens on a **list of claims** with tabs **Full Timer / Part Timer / Foreign Worker** (each with its own list and count).
- **Date from / Date to** filter (default: 1st of this month → today), search by Employee ID, name or unit, Refresh and Reset.
- **Add OT Claim** opens the existing form for the selected tab; after a successful save the form closes and the list reloads.
- Data comes from a new backend action **`getOtClaims`**. Install it from `docs/apps-script/getOtClaims.gs` (paste, add the `case` in `doPost`, check the sheet names, deploy a new version).
- Until the backend has it, the list shows the claims saved **from this device** with a notice.

## Version 3.1.0 — monthly budget on the Dashboard

- Dashboard info strip: **Monthly budget** next to APSD budget — total budget for the whole month for all stores.
- Same figure as Management "Total Budget": daily store budget × days in the month; a store opening during the month is counted from its Opening Date.

## Version 3.0.0 — new look (Roboto, green)

- Whole app: **Roboto** font and a **green** accent (buttons, active menu, logo, focus, donuts) in place of red.
- KPI cards across the app: white card with a coloured left edge, uppercase label, bold number (no icon).
- Shared building blocks for monitoring pages: green **tabs** (`.sa-tabs`) and a **filter bar** (`.sa-filters`) with removable filter chips.
- Attendance page rebuilt in this style:
  - Tabs: Executive Summary · Verification Status · OT Justification · Details.
  - Filters: status (All / Pending only / Verified only), Stores with OT only, store number search, Import Excel, Clear data, Reset all.
  - Verification Status KPIs: Most records pending, Highest non-compliance (% unverified), Outstanding OT hrs (pending), Stores pending.
  - Details tab lists every pending record.
- To return to red, change `--brand*` in `css/app.css` (and the few hard-coded greens).

## Version 2.11.0 — OT Justification check

- Attendance page: new **OT Justification** section at the bottom.
- Lists every record where **Approve Ot has a value** but **Ot Justification is "NO"** (store, employee, date, in/out, work hour, Approve OT, verification status), with a count badge and total hours.
- **Share to WhatsApp** sends the list grouped by store. When there is nothing to report it shows "Every Approve Ot has a justification."
- Re-import the file once after updating so the Ot Justification column is read.

## Version 2.10.0 — Attendance verification progress

- Attendance page: **Store Verification** and **Record Verification** donut cards (same style as Store Submission).
- Shows verified / total; reaches **100%** (green) only when nothing is pending — while anything is pending it shows at most 99%.
- **View** on the pending line filters the table to stores with pending verification.

## Version 2.9.0 — Employee › Attendance

- New **Employee › Attendance** page. Import the daily TMS *Employee Attendance Report* (.xlsx) with **Import Excel** or drag and drop.
- Dashboard: **Total Stores** (unique Section Code; sections without a store number such as `NA`/HQ are excluded), **Pending Verification** (Status `P`), **Outstanding OT (hrs)** (sum of Approve Ot, with the part still pending).
- **By Section Code** table: store number only, 4 digits (`CS-1123` → `1123`, `FM333-48` → `0048`), sort by any column, filter All / With pending.
- Click a pending store to list its pending records; **Share to WhatsApp** for one store or **Share pending** for all stores.
- The file is read in the browser (no upload, no extra library). The last import is kept on this device per user; a new import replaces it.
- Access: permission `employee_database` (Admin always).

## Version 2.8.0 — hide / show the sidebar

- On computers (wider than 1024px) a button at the top left of the header hides the sidebar so pages use the full width; the same button (or **Ctrl+B**) shows it again.
- The sidebar is shown by default. The choice is remembered on the device and restored before the page paints, so there is no flicker.
- Phones and tablets keep the slide-out menu.

## Version 2.7.0 — sort and filter MTD by Store

- **Sort:** click any column header. Click again to reverse. Numbers start highest first; Store and Store Name start A→Z. The arrow shows the active column. The sort is kept when the data refreshes or the date changes.
- **Search:** Store No or Store Name.
- **Status filter:** All / Achieved / Not Achieved, each with its count.
- The store chip shows "N OF M STORES" while filtered, and the Total MTD / Avg rows are calculated from the stores shown.

## Version 2.6.0 — MTD by Store columns

- **Customer → APSD Customer:** MTD customers ÷ the store's active days this month (from the 1st, or from its Opening Date), the same way APSD Sales is calculated. The Total row adds the stores' APSD Customer; the Avg row averages it.
- **New "Variance %"** next to Variance: (APSD Sales − APSD Budget) ÷ APSD Budget × 100, green when positive and red when negative. The Total and Avg rows use their own APSD Sales and APSD Budget.

## Version 2.5.0 — pending stores list

On Home, **"N PENDING"** in Store Submission is now a button (with "View" when there are pending stores). It opens a list of the stores that are open on the selected date but have no Daily Sales record: Store No, Store Name and Person In Charge. **Share list** sends the list through the phone's share sheet (WhatsApp etc.), or copies it on a computer. The pending count is the number of stores in that list.

## Version 2.4.0 — store Opening Date

A store now only appears from its **Opening Date** (Area / store list). Before that date:

- **Home:** it is not counted in Stores, Submission, Pending, APSD Sales/Customer or the budget. Weekly APSD counts only the store-days on which each store was open. Week-on-week compares against the stores open on that earlier date. The MTD table does not list it.
- **Management:** it is left out of the store budgets. A store that opened during the month is budgeted from its Opening Date, and the note shows how many stores were prorated.
- **Daily Sales:** it is not in the Store No list for the chosen Business Date, and not in "Store Not Submitted". Saving Daily Sales for a date before the Opening Date is refused. Changing the date to one before the store opens clears the store.
- **All pages:** Daily Sales rows dated before the store's Opening Date are ignored.

Shared rules live in `js/store-dates.js`. Opening Dates may be `yyyy-mm-dd`, `dd/mm/yyyy`, `dd-Mon-yyyy` or a Sheets date timestamp. A store with no Opening Date is always shown.

## Version 2.3.0 — faster login and data

Measured with every Apps Script call taking 1.5 s:

| | Before | After |
|---|---|---|
| Login → KPI figures shown | 6.1 s | 3.1 s |
| Login → week comparison | 6.1 s | 4.6 s |
| Login → MTD table | 7.6 s | 6.1 s |
| Refresh / reopen → KPI figures shown | 4.6 s | 0.1 s |

What changed:

- **KPI cards first.** The store list and the selected date are requested first, with priority, and the KPI cards, submission and budget panels are shown as soon as they arrive. Week comparison and MTD fill in after; MTD now loads alongside the week comparison instead of after it.
- **Saved copy on this device.** Daily Sales results are kept in localStorage per user. On refresh or reopening the app the saved figures appear at once, then a fresh copy is fetched in the background and the page redraws if anything changed. The saved copy is removed on logout and after any save.
- **Server warm-up.** While the login screen is open (and again when Sign in is pressed) each Apps Script Web App gets a tiny `ping` request so it is not cold-starting when the real requests arrive. The backend can ignore the unknown `ping` action.
- **Up to 8 Daily Sales requests at once** (was 6).
- **Faster app start.** Components are loaded with `?v=VERSION` and every versioned file is served from the service-worker cache. **Bump `CONFIG.VERSION` and the `?v=` numbers in index.html on every release**, or users keep the previous files.
- Preconnect to the Apps Script hosts.

Further speed needs the backend: one `getDailySalesRange` action (start date → end date) would replace the ~30 single-day calls the dashboards make.

## Version 2.2.0 — duplicate data protection

Why the same data could be saved more than once, and what changed:

| Cause | Fix (front end) |
|---|---|
| The app gave up after 20–25 s and said "try again", but Apps Script often finished the save afterwards. Pressing Save again wrote a second row. | Saves wait up to 90 s. A Daily Sales save that loses its connection is checked against the server and treated as saved when the record is there. A Manual OT claim that loses its connection shows "it may already be saved", not "try again". |
| Daily Sales "Add" did not check whether the store had already submitted for that business date (from another device, or before the list refreshed). | Before saving, the app asks the server (uncached) for that store + date. If a record exists, the user can update the existing record instead of adding a second one. |
| Manual OT had no check for the same claim. | Each claim sent from a device is remembered for 62 days (type + Employee ID + Actual Date). Sending the same claim again asks for confirmation. |
| User Management stayed in "Add" mode after a user was added, so pressing Save again added the user twice. | After an add the form switches to edit mode. A username or Employee ID that already exists is refused before the request is sent. |
| Duplicate rows already in the Daily Sales sheet were counted twice in totals. | Lists keep one row per Store No + Business Date (the last one). The Daily Sales page shows a notice when duplicates were found so the sheet can be cleaned. |

### Recommended backend guard (Apps Script)

The front end cannot stop two devices saving at the same instant. Add this check on the server too. It goes at the top of the add branch of `saveDailySales` (and similarly in `saveData` with Employee ID + Actual Date + Employee Type):

```javascript
const lock = LockService.getScriptLock();
lock.waitLock(30000);
try {
  const rows = sheet.getDataRange().getValues();
  const exists = rows.some(r =>
    String(r[STORE_NO_COL]).trim() === String(data.storeNo).trim() &&
    Utilities.formatDate(new Date(r[BUSINESS_DATE_COL]), "Asia/Kuala_Lumpur", "dd/MM/yyyy") === data.businessDate);
  if (data.mode === "add" && exists) {
    return { status: false, message: "This store already has Daily Sales for " + data.businessDate + "." };
  }
  // ... existing append / update code ...
} finally {
  lock.releaseLock();
}
```

`STORE_NO_COL` and `BUSINESS_DATE_COL` are the 0-based column indexes in your sheet.

## Version 2.0.0 — audit and redesign

### What changed for users

- **New app shell.** A fixed sidebar and header on every screen. Before, the sidebar only existed on Home, so Daily Sales, Manual OT, Management and User Management had to go "Home" first, and Home showed two headers.
- **Modern UI.** One design system (`css/app.css`) for colours, type (Plus Jakarta Sans), cards, forms, tables, modals and alerts. Login has a split hero layout. Mobile uses a slide-out drawer, a sticky Save bar and touch-sized controls.
- **Manual OT.**
  - Employee Type is a three-way switch instead of a dropdown.
  - The form is in three numbered sections, and the calculated hours stand out.
  - Reset asks before clearing a filled form.
  - Missing fields scroll into view, and their red outline goes away once they are fixed.
- **Remembers the session.** Refreshing the page keeps you signed in on the same screen. The session is per tab and ends when the tab closes.
- **Faster dashboards.** Read requests to the Daily Sales API are cached for 2 minutes, identical requests share one call, and at most 6 run at once. A typical session went from **79 → 25** API calls. Refresh still fetches fresh data.
- Inline login errors, Enter-to-sign-in, an online/offline indicator, toasts, and keyboard support (Esc closes menus and modals; password eye icons work with the keyboard).

### Bugs fixed

| # | Area | Problem | Fix |
|---|------|---------|-----|
| 1 | OT calculator | On Safari/iPhone (and the installed iOS PWA), `new Date("2000-01-01 08:00")` is *Invalid Date*, so Work Hours / Approved OT showed **NaN**. | Times are parsed as minutes, with no `Date` parsing. Results match the old formula for every minute of the day (unit-tested). |
| 2 | OT calculator | Full Timer with **no Position** got App Hours = 0, so every worked hour counted as Approved OT. | OT is only calculated once a Position is chosen. |
| 3 | OT validation | Report Number was required for *every* reason except "Ot Capped", including "Training at HQ" and "Replacement Leave (PH)", even though the form says it is only for a device malfunction. | Report Number is required only for *Sistem/Device Malfunction*. The field shows "not required" otherwise. |
| 4 | OT save | Double-tapping SAVE could submit the same claim twice. `showError(result.message)` could show "undefined". | Save is locked while a request is running, and a fallback message is used. Future Actual Dates are rejected. |
| 5 | Employee search | Used the non-standard global `event` (undefined in Firefox). It put the button into loading, restored it immediately, then set it to loading again. | The button is passed in explicitly, with a single loading state and double-click protection. Missing fields no longer write "undefined". |
| 6 | Home dashboard | The Business Date / Total Record / Total Store / APSD Budget cards were **never filled in**. The script meant to fill them sat inside `home.html`, and scripts inserted with `innerHTML` never run. | These values are now filled by `home-dashboard.js` as a summary strip. The dead scripts and about 1,400 lines of inline CSS were removed. |
| 7 | Home dashboard | Changing dates quickly could let a slower, older response overwrite the newer date. The MTD table hid and re-appeared on every reload (layout jump). | A request token drops stale responses, and the table updates in place. |
| 8 | Home dashboard | Store names were inserted into the MTD table without escaping (HTML injection). | Store names are escaped. |
| 9 | Navigation | Seven copy-pasted show/hide functions disagreed, e.g. opening Daily Sales did not hide Management, and two different `openUserManagement()` existed. | A single router, `js/router.js` → `showView()`. |
| 10 | Logout | Only hid containers, so the previous user's figures, forms and cached data stayed in memory on shared store devices. | Logout clears the session and reloads the page. |
| 11 | Auth | `currentUser` was an undeclared implicit global. | It is declared properly, and passwords are never written to storage. |
| 12 | Management | "Stores With Growth Potential" could list stores that were already **above** budget, in red. | Only stores below budget are listed. |
| 13 | API | When Apps Script returned an HTML page (permissions/deployment problem), users saw `Unexpected token '<'`. The 10 s timeout was too short for cold starts. | Friendly message, 20–25 s timeout, and offline detection before sending. |
| 14 | PWA | `apple-touch-icon` pointed to a missing file. The service worker had no fetch handler, so the app did not work offline. | Correct icon path. The service worker is network-first with an offline fallback for the app shell, and it never caches API calls. |
| 15 | Files | `components/user-management` had no extension. `js/script.js` (942 lines) and `js/employee.js` were not loaded anywhere. `css/style.css` duplicated the new styles. Two `checkInternet()` definitions existed. | Renamed to `.html`, dead files removed, duplicates merged. |
| 16 | HTML | The OT forms had mis-nested `<div class="row">` blocks. Labels were not linked to their inputs. | Rewritten with valid nesting and `label for=` links. Every field ID and option value is unchanged. |

### ⚠️ Needs attention on the backend (cannot be fixed in the front end)

1. **No server-side session.** The front end sends `username` / `adminUsername` in each request, and there is no token. Anyone who knows the Web App URL can call `getUserManagementData` or `saveUser` while claiming to be an admin. *Recommendation:* when `login` succeeds, return a random token and store it with an expiry (for example in `CacheService`). Then require that token on every action and look the role up on the server.
2. **Permissions are enforced only in the browser.** Hiding a menu item does not stop the API from being called. Check permissions inside each Apps Script action as well.
3. **Passwords:** make sure they are stored hashed and salted (for example SHA-256 with a per-user salt via `Utilities.computeDigest`), not in plain text in the sheet.
4. **Inconsistent "Reason" values:** Full Timer saves `Sistem/Device Malfunction`, but Part Timer and Foreign Worker save `Sistem/Device Malfunction (Please Provide Report Number at the Column "O")`. These were left unchanged so existing reports keep working. Standardise them when convenient.
5. `js/daily-sales-ocr.js` (receipt scanning) exists but is not loaded in `index.html`. Add `<script src="js/daily-sales-ocr.js"></script>` if you want it back.

### Project structure

```
index.html                  App shell (sidebar, header, views, modals)
components/*.html           Screens loaded at start-up
css/app.css                 Design system + shell + login + forms
css/dashboard.css           Home dashboard
css/modules.css             Brings Daily Sales / Management / Users onto the design system
css/daily-sales.css, css/management-dashboard.css, css/user-management.css   Module styles
js/config.js                API URLs
js/api.js                   Main API client
js/router.js                Navigation (showView)
js/auth.js, js/account.js   Login, session, logout, change password
js/roles.js                 Permissions
js/calculator.js, js/save.js, js/script-search.js   Manual OT
js/home-dashboard.js, js/management-dashboard.js, js/daily-sales.js, js/user-management.js
sw.js, manifest.json        PWA
```

### Deploying

No build step is needed. Push to the GitHub Pages branch as before. Component files are fetched with `cache: "no-cache"`, and the service worker is network-first, so users get the new version on their next load.
