# Apps Script (main project) — what can be removed

Main project = the one deployed at `CONFIG.WEB_APP_URL` (Manual OT / login / users).
The Store Apps web app on GitHub Pages is now the only user interface, and it talks to this
project only through `doPost` with these actions:
`login`, `updateLastLogin`, `changePassword`, `searchEmployee`, `saveData`,
`getUserManagementData`, `saveUser` (+ `getOtClaims` after installing `getOtClaims.gs`).

## Safe to remove

| File / code | Why |
|---|---|
| `Index.html` | Old built-in web page (served by `doGet`). Replaced by the GitHub Pages app. |
| `Script.html` | Old page script (`google.script.run`), only used by `Index.html`. |
| `Style.html` | Old page styles, only used by `Index.html`. |
| `FullTimer.html`, `PartTimer.html`, `ForeignWorker.html` | Old forms, only used by `Index.html`. |
| `Code.gs` › `include()` | Only used by the old HTML files. |
| `Code.gs` › `doGet()` | Only serves the old page. Replace it with the small version below so opening the URL in a browser still answers. |
| `Config.gs` › `testEmployee()` | Debug helper, never called. Keep `CONFIG`. |

Replacement `doGet` (optional, recommended):

```js
function doGet() {
  return ContentService
    .createTextOutput(JSON.stringify({ status: true, app: "Store Apps API" }))
    .setMimeType(ContentService.MimeType.JSON);
}
```

## Remove after checking

| File / code | Check first |
|---|---|
| `DailySales.gs` and the `getDailySalesStores`, `getDailySalesList`, `saveDailySales` cases in `doPost` | The app sends Daily Sales to a **different** Apps Script URL (`CONFIG.DAILY_SALES_API_URL`) as a JSON body, which this `doPost` cannot read (it only reads `e.parameter.payload`). Open the Daily Sales project and confirm it has its own `DailySales.gs` and `doPost`. If yes, this copy is unused here. |

## Keep

`Code.gs` (`doPost`, `getSheet`, `saveData`, `searchEmployee`, `getEmployeeDatabase`, `changePassword`),
`Config.gs` (`CONFIG`), `Auth.gs`, `UserManagement.gs`.

## After any change

Deploy › Manage deployments › Edit (pencil) › Version: **New version** › Deploy — keep the same deployment so the URL does not change. Then log in to the app and test: login, employee search, save an OT claim, User Management.
