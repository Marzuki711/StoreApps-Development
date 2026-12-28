/**
 * STORE APPS — Employee › Employee Record (app v3.8.0)
 * Backend actions "getEmployeeRecords" and "saveEmployeeRecords".
 *
 * Sheet "Employee Database":
 *   Columns A–F stay where searchEmployee() (Manual OT, Employee ID search) reads them:
 *     A Section Code (unit, 4 digits)   B Employee No (8 digits)   C Employee Name
 *     D Position (OM, SV1, CM, …)       E OM                       F FM
 *   The other fields are found by their header in row 1; a header that is missing is
 *   added after the last column. Any other column in the sheet is left as it is.
 *
 * Import = by Employee No: a row already in the sheet is replaced (only the columns
 * above), a new Employee No is added at the bottom, rows not in the file stay.
 *
 * Who may use it: Admin, or a user with TRUE in the "Employee Database" column of
 * the Permissions sheet.
 *
 * INSTALL (main Apps Script project — the one with saveData / searchEmployee):
 * 1. Add a new script file "EmployeeRecord" and paste this whole file.
 * 2. In Code.gs › doPost, before `default:`, add:
 *
 *      case "getEmployeeRecords":
 *
 *        return ContentService
 *          .createTextOutput(JSON.stringify(getEmployeeRecords(request.data)))
 *          .setMimeType(ContentService.MimeType.JSON);
 *
 *      case "saveEmployeeRecords":
 *
 *        return ContentService
 *          .createTextOutput(JSON.stringify(saveEmployeeRecords(request.data)))
 *          .setMimeType(ContentService.MimeType.JSON);
 *
 * 3. Deploy › Manage deployments › (pencil) Edit › Version: New version › Deploy.
 *    Keep the same deployment so the /exec URL does not change.
 */

var EMP_DB_SHEET = "Employee Database";

/* [field, header written in row 1, other header names accepted] — A–F first, fixed. */
var EMP_DB_FIELDS = [
  ["sectionCode",    "Section Code",    ["unit", "section code", "store"]],
  ["employeeNo",     "Employee No",     ["employee id", "employee no", "emp no"]],
  ["employeeName",   "Employee Name",   ["employee name", "name"]],
  ["position",       "Position",        ["position"]],
  ["om",             "OM",              ["om"]],
  ["fm",             "FM",              ["fm"]],
  ["branchCode",     "Branch Code",     ["branch code"]],
  ["divisionCode",   "Division Code",   ["division code"]],
  ["departmentCode", "Department Code", ["department code"]],
  ["positionCode",   "Position Code",   ["position code"]],
  ["superiorNo",     "Superior No",     ["superior no"]],
  ["superiorName",   "Superior Name",   ["superior name"]],
  ["birthDate",      "Birth Date",      ["birth date"]],
  ["employeeStatus", "Employee Status", ["employee status", "status"]],
  ["dateJoined",     "Date Joined",     ["date joined"]],
  ["email",          "Email",           ["email"]],
  ["mobileNo",       "Mobile No",       ["mobile no", "contact number"]],
  ["nationalId",     "National Id",     ["national id"]],
  ["updatedAt",      "Updated At",      ["updated at"]]
];

var EMP_DB_FIXED = 6; /* A–F */

function empDbSheet_() {
  var ss = SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID);
  var sheet = ss.getSheetByName(EMP_DB_SHEET);
  if (!sheet) sheet = ss.insertSheet(EMP_DB_SHEET);
  return sheet;
}

function empDbPad_(value, size) {
  var text = String(value == null ? "" : value).trim().replace(/\.0$/, "");
  return /^\d+$/.test(text) ? ("00000000" + text).slice(-Math.max(size, text.length)) : text;
}

/* Column number (1-based) of every field; adds missing headers when `create` is true. */
function empDbColumns_(sheet, create) {
  var lastCol = Math.max(sheet.getLastColumn(), EMP_DB_FIXED);
  var headers = sheet.getRange(1, 1, 1, lastCol).getDisplayValues()[0]
    .map(function (h) { return String(h || "").trim().toLowerCase(); });

  var cols = {};
  var add = [];

  EMP_DB_FIELDS.forEach(function (f, i) {
    if (i < EMP_DB_FIXED) { cols[f[0]] = i + 1; return; }
    var found = -1;
    for (var c = EMP_DB_FIXED; c < headers.length; c++) {
      if (f[2].indexOf(headers[c]) >= 0) { found = c; break; }
    }
    if (found >= 0) cols[f[0]] = found + 1;
    else add.push(f);
  });

  if (create) {
    /* Name A–F when row 1 is empty there. */
    var fixed = sheet.getRange(1, 1, 1, EMP_DB_FIXED);
    var fixedHeads = fixed.getDisplayValues()[0];
    if (fixedHeads.join("") === "") {
      fixed.setValues([EMP_DB_FIELDS.slice(0, EMP_DB_FIXED).map(function (f) { return f[1]; })]);
    }
    add.forEach(function (f) {
      lastCol += 1;
      sheet.getRange(1, lastCol).setValue(f[1]);
      cols[f[0]] = lastCol;
    });
  }

  return cols;
}

function empDbCanUse_(username) {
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
  return perms["employee_database"] === true;
}

function empDbRead_(sheet, cols) {
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];

  var lastCol = sheet.getLastColumn();
  var values = sheet.getRange(2, 1, lastRow - 1, lastCol).getDisplayValues();
  var records = [];

  values.forEach(function (row, i) {
    var rec = { _row: i + 2 };
    EMP_DB_FIELDS.forEach(function (f) {
      var c = cols[f[0]];
      rec[f[0]] = c && c <= lastCol ? String(row[c - 1] || "").trim() : "";
    });
    rec.employeeNo = empDbPad_(rec.employeeNo, 8);
    if (rec.employeeNo) records.push(rec);
  });

  return records;
}

/* ==========================================
   getEmployeeRecords  { username }
========================================== */

function getEmployeeRecords(data) {
  try {
    data = data || {};
    if (!empDbCanUse_(data.username)) {
      return { status: false, message: "You do not have permission to view Employee Record." };
    }

    var sheet = empDbSheet_();
    var cols = empDbColumns_(sheet, false);
    var records = empDbRead_(sheet, cols).map(function (r) { delete r._row; return r; });

    return {
      status: true,
      records: records,
      lastImport: PropertiesService.getScriptProperties().getProperty("EMPLOYEE_DB_LAST_IMPORT") || ""
    };
  } catch (err) {
    return { status: false, message: err.toString() };
  }
}

/* ==========================================
   saveEmployeeRecords  { username, fileName, records:[{field: value}] }
========================================== */

function saveEmployeeRecords(data) {
  var lock = LockService.getScriptLock();
  try {
    data = data || {};
    if (!empDbCanUse_(data.username)) {
      return { status: false, message: "You do not have permission to import Employee Record." };
    }

    var incoming = Array.isArray(data.records) ? data.records : [];
    if (!incoming.length) return { status: false, message: "No employees to save." };

    lock.waitLock(30000);

    var sheet = empDbSheet_();
    var cols = empDbColumns_(sheet, true);
    var existing = empDbRead_(sheet, cols);

    var rowOf = {};
    existing.forEach(function (r) { rowOf[r.employeeNo] = r._row; });

    var now = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "dd/MM/yyyy HH:mm");
    var nextRow = Math.max(sheet.getLastRow(), 1) + 1;
    var writes = [];   /* [row, record] */
    var added = 0, replaced = 0, seen = {};

    incoming.forEach(function (rec) {
      var no = empDbPad_(rec.employeeNo, 8);
      if (!no || seen[no]) return;
      seen[no] = true;
      rec.employeeNo = no;
      rec.updatedAt = now;
      if (rowOf[no]) { writes.push([rowOf[no], rec]); replaced++; }
      else { writes.push([nextRow++, rec]); added++; }
    });

    var lastRow = nextRow - 1;
    if (lastRow < 2) return { status: false, message: "No employees to save." };

    /* One column at a time: other columns of the sheet are never touched. */
    EMP_DB_FIELDS.forEach(function (f) {
      var c = cols[f[0]];
      var range = sheet.getRange(2, c, lastRow - 1, 1);
      var values = range.getDisplayValues();
      writes.forEach(function (w) {
        var v = w[1][f[0]];
        values[w[0] - 2][0] = v == null ? "" : String(v);
      });
      range.setNumberFormat("@");
      range.setValues(values);
    });

    SpreadsheetApp.flush();
    CacheService.getScriptCache().remove("EMPLOYEE_DATABASE");

    var stamp = now + " · " + String(data.username || "").trim();
    PropertiesService.getScriptProperties().setProperty("EMPLOYEE_DB_LAST_IMPORT", stamp);

    return {
      status: true,
      added: added,
      replaced: replaced,
      total: existing.length + added,
      lastImport: stamp,
      message: "Saved Successfully"
    };
  } catch (err) {
    return { status: false, message: err.toString() };
  } finally {
    try { lock.releaseLock(); } catch (e) {}
  }
}
