/**
 * STORE APPS — Employee › Headcount (app v3.9.1)
 * Backend action "getHeadcount".
 *
 * Returns, per store:
 *   - Store Name, Operating Hours and HC Required from the "Store Profile" sheet
 *     (columns found by header in row 1: Store No, Store Name, Operating Hours,
 *     HC Required)
 *   - SV (SV1 + SV2), ASV, CM, PT and FW counted from the "Employee Database" sheet
 *     (Section Code = Store No, Position Code). Section "NA" is left out.
 *   - the employees of each store (Section, Employee No, Employee Name, Position,
 *     Superior Name, Date Joined, Mobile No, Status), shown when a store row is opened
 * Sales APSD is worked out in the app from Daily Sales.
 *
 * Who may use it: Admin, or a user with TRUE in the "Headcount" or the
 * "Employee Database" column of the Permissions sheet.
 *
 * INSTALL (main Apps Script project — the one with EmployeeRecord.gs):
 * 1. Add a new script file "Headcount" and paste this whole file.
 * 2. If "Store Profile" is in ANOTHER spreadsheet, put that spreadsheet's ID in
 *    HC_STORE_PROFILE_SPREADSHEET_ID below (the long code in its URL between
 *    /d/ and /edit). Leave it "" when the sheet is in the main spreadsheet.
 * 3. In Code.gs › doPost, before `default:`, add:
 *
 *      case "getHeadcount":
 *
 *        return ContentService
 *          .createTextOutput(JSON.stringify(getHeadcount(request.data)))
 *          .setMimeType(ContentService.MimeType.JSON);
 *
 * 4. (Optional) Add a column "Headcount" to the Permissions sheet, TRUE for users
 *    who may see Headcount without Employee Record.
 * 5. Deploy › Manage deployments › (pencil) Edit › Version: New version › Deploy.
 */

var HC_STORE_PROFILE_SHEET = "Store Profile";
var HC_STORE_PROFILE_SPREADSHEET_ID = "";

var HC_PROFILE_FIELDS = [
  ["storeNo",        ["store no", "store code", "store", "store number"]],
  ["storeName",      ["store name", "name"]],
  ["operatingHours", ["operating hours", "operating hour", "oh"]],
  ["hcRequired",     ["hc required", "headcount required", "required"]]
];

/* Position Code (short name) → Headcount column */
var HC_POSITION_GROUP = { SV: "sv", SV1: "sv", SV2: "sv", ASV: "asv", CM: "cm", PT: "pt", FW: "fw",
  OPS66: "sv", OPS73: "sv", OPS67: "asv", OPS68: "cm", OPS15: "pt", OPS52: "fw" };

function hcCanUse_(username) {
  username = String(username || "").trim();
  if (!username) return false;

  var users = getUsersCache();
  var role = "";
  for (var i = 0; i < users.length; i++) {
    if (String(users[i][3] || "").trim().toLowerCase() === username.toLowerCase()) {
      role = String(users[i][5] || "").trim().toLowerCase();
      break;
    }
  }
  if (role === "admin") return true;
  if (!role) return false;

  var perms = getUserPermissions(username, role);
  return perms["headcount"] === true || perms["employee_database"] === true;
}

function hcStoreKey_(value) {
  var text = String(value == null ? "" : value).trim().replace(/\.0$/, "");
  var digits = (text.split("-").pop().match(/\d+/) || [""])[0];
  return digits ? ("0000" + digits).slice(-4) : "";
}

function hcReadProfile_() {
  var ss = HC_STORE_PROFILE_SPREADSHEET_ID
    ? SpreadsheetApp.openById(HC_STORE_PROFILE_SPREADSHEET_ID)
    : SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID);
  var sheet = ss.getSheetByName(HC_STORE_PROFILE_SHEET);
  if (!sheet) return null;

  var lastRow = sheet.getLastRow();
  var lastCol = sheet.getLastColumn();
  if (lastRow < 2 || lastCol < 1) return [];

  var values = sheet.getRange(1, 1, lastRow, lastCol).getDisplayValues();
  var headers = values[0].map(empDbHeader_);
  var cols = {};
  HC_PROFILE_FIELDS.forEach(function (f) {
    for (var n = 0; n < f[1].length && cols[f[0]] == null; n++) {
      var c = headers.indexOf(f[1][n]);
      if (c >= 0) cols[f[0]] = c;
    }
  });
  if (cols.storeNo == null) return [];

  var stores = [];
  for (var r = 1; r < values.length; r++) {
    var row = values[r];
    var key = hcStoreKey_(row[cols.storeNo]);
    if (!key) continue;
    stores.push({
      storeNo: key,
      storeName: cols.storeName != null ? String(row[cols.storeName] || "").trim() : "",
      operatingHours: cols.operatingHours != null ? String(row[cols.operatingHours] || "").trim() : "",
      hcRequired: cols.hcRequired != null ? String(row[cols.hcRequired] || "").trim() : ""
    });
  }
  return stores;
}

/* ==========================================
   getHeadcount  { username }
========================================== */

function getHeadcount(data) {
  try {
    data = data || {};
    if (!hcCanUse_(data.username)) {
      return { status: false, message: "You do not have permission to view Headcount." };
    }

    var profile = hcReadProfile_();
    if (profile === null) {
      return { status: false, message: 'Sheet "' + HC_STORE_PROFILE_SHEET + '" was not found.' };
    }

    var sheet = empDbSheet_();
    var employees = empDbRead_(sheet, empDbColumns_(sheet, false));

    var counts = {};
    var staff = {};
    employees.forEach(function (e) {
      var key = hcStoreKey_(e.sectionCode);
      var group = HC_POSITION_GROUP[String(e.positionCode || "").trim().toUpperCase()];
      if (!key || !group) return;
      if (!counts[key]) counts[key] = { sv: 0, asv: 0, cm: 0, pt: 0, fw: 0 };
      counts[key][group] += 1;
      if (!staff[key]) staff[key] = [];
      staff[key].push({
        sectionCode: e.sectionCode,
        employeeNo: e.employeeNo,
        employeeName: e.employeeName,
        positionCode: e.positionCode,
        superiorName: e.superiorName,
        dateJoined: e.dateJoined,
        mobileNo: e.mobileNo,
        employeeStatus: e.employeeStatus
      });
    });

    return {
      status: true,
      stores: profile,
      counts: counts,
      employees: staff,
      lastImport: PropertiesService.getScriptProperties().getProperty("EMPLOYEE_DB_LAST_IMPORT") || ""
    };
  } catch (err) {
    return { status: false, message: err.toString() };
  }
}
