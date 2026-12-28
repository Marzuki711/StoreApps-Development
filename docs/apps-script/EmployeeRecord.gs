/**
 * STORE APPS — Employee › Employee Record (app v3.8.1)
 * Backend actions "getEmployeeRecords" and "saveEmployeeRecords".
 *
 * Sheet "Employee Database": every column is found by its header in row 1, so the
 * columns can be in any order. The headers used:
 *   Employee No, Employee Name, Branch Code, Division Code, Department Code,
 *   Section Code (4 digits), Position Code (OM, SV1, CM, …), Birth Date,
 *   Employee Status, Date Joined, Superior No, Superior Name, Email, Mobile No,
 *   National Id, OM, FM
 * A header that is missing is added after the last column. Other columns are left
 * as they are.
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
 * 3. Replace getEmployeeDatabase() in Code.gs with the one in docs/apps-script/Code.gs
 *    (it now reads the Manual OT search columns by header too).
 * 4. Deploy › Manage deployments › (pencil) Edit › Version: New version › Deploy.
 *    Keep the same deployment so the /exec URL does not change.
 */

var EMP_DB_SHEET = "Employee Database";

/* [field, header written in row 1 when missing, header names accepted] */
var EMP_DB_FIELDS = [
  ["employeeNo",     "Employee No",     ["employee no", "employee id", "emp no"]],
  ["employeeName",   "Employee Name",   ["employee name", "name"]],
  ["branchCode",     "Branch Code",     ["branch code"]],
  ["divisionCode",   "Division Code",   ["division code"]],
  ["departmentCode", "Department Code", ["department code"]],
  ["sectionCode",    "Section Code",    ["section code", "unit"]],
  ["positionCode",   "Position Code",   ["position code", "position"]],
  ["birthDate",      "Birth Date",      ["birth date"]],
  ["employeeStatus", "Employee Status", ["employee status", "status"]],
  ["dateJoined",     "Date Joined",     ["date joined"]],
  ["superiorNo",     "Superior No",     ["superior no"]],
  ["superiorName",   "Superior Name",   ["superior name"]],
  ["email",          "Email",           ["email"]],
  ["mobileNo",       "Mobile No",       ["mobile no", "contact number"]],
  ["nationalId",     "National Id",     ["national id"]],
  ["om",             "OM",              ["om"]],
  ["fm",             "FM",              ["fm"]]
];

function empDbHeader_(h) {
  return String(h || "").trim().toLowerCase().replace(/\s+/g, " ");
}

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

/* Column number (1-based) of every field, by header; adds missing headers when `create` is true. */
function empDbColumns_(sheet, create) {
  var lastCol = Math.max(sheet.getLastColumn(), 1);
  var headers = sheet.getRange(1, 1, 1, lastCol).getDisplayValues()[0].map(empDbHeader_);

  var cols = {};
  var used = {};
  var add = [];

  EMP_DB_FIELDS.forEach(function (f) {
    var found = -1;
    for (var n = 0; n < f[2].length && found < 0; n++) {
      for (var c = 0; c < headers.length; c++) {
        if (!used[c] && headers[c] === f[2][n]) { found = c; break; }
      }
    }
    if (found >= 0) { cols[f[0]] = found + 1; used[found] = true; }
    else add.push(f);
  });

  if (create && add.length) {
    var next = headers.join("") === "" ? 0 : lastCol;
    add.forEach(function (f) {
      next += 1;
      sheet.getRange(1, next).setValue(f[1]);
      cols[f[0]] = next;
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
    rec.position = rec.positionCode;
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
      if (rowOf[no]) { writes.push([rowOf[no], rec]); replaced++; }
      else { writes.push([nextRow++, rec]); added++; }
    });

    var lastRow = nextRow - 1;
    if (lastRow < 2) return { status: false, message: "No employees to save." };

    /* One column at a time: other columns of the sheet are never touched. */
    EMP_DB_FIELDS.forEach(function (f) {
      var c = cols[f[0]];
      if (!c) return;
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
    CacheService.getScriptCache().removeAll(["EMPLOYEE_DATABASE", "EMPLOYEE_DATABASE_V2"]);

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
