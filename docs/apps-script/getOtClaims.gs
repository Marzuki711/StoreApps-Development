/**
 * STORE APPS — backend action "getOtClaims" (Manual OT Claim list, app v3.2)
 *
 * HOW TO INSTALL (main Apps Script project, the one that has "saveData"):
 * 1. Paste this whole file into the project (File › New › Script).
 * 2. In doPost, where the other actions are handled, add:
 *
 *        case "getOtClaims":
 *          return jsonOutput_(getOtClaims(data));     // use your project's own JSON helper
 *
 *    (if doPost uses if/else: `if (action === "getOtClaims") return ...getOtClaims(data)...`)
 * 3. Check OT_CLAIM_SHEETS below: the sheet name(s) where saveData writes the claims.
 * 4. Deploy › Manage deployments › Edit › Version: New version › Deploy (same URL).
 *
 * Request  : { employeeType: "" | "Full Timer" | "Part Timer" | "Foreign Worker",
 *              dateFrom: "yyyy-mm-dd", dateTo: "yyyy-mm-dd", username, role }
 * Response : { status: true, rows: [ { employeeType, actualDate, employeeId, employeeName,
 *              unit, position, firstIn, lastOut, workHours, approvedOT, reasonOT } ] }
 */

/* Sheet that holds each employee type's claims. If all types are in ONE sheet,
   put the same name three times — the "Employee Type" column is then used. */
var OT_CLAIM_SHEETS = {
  "Full Timer": "Full Timer",
  "Part Timer": "Part Timer",
  "Foreign Worker": "Foreign Worker"
};

/* Header names accepted for each field (case and spaces ignored). */
var OT_CLAIM_HEADERS = {
  employeeType: ["employee type", "employeetype", "type"],
  actualDate:   ["actual date", "actualdate", "date"],
  employeeId:   ["employee id", "employeeid", "employee no", "staff id"],
  employeeName: ["employee name", "employeename", "name"],
  unit:         ["unit", "store", "store no"],
  position:     ["position"],
  firstIn:      ["first in", "firstin"],
  lastOut:      ["last out", "lastout"],
  workHours:    ["work hours", "workhours", "work hour"],
  approvedOT:   ["approved ot", "approvedot", "approve ot"],
  reasonOT:     ["reason for overtime", "reasonot", "reason ot", "reason"]
};

function getOtClaims(data) {
  data = data || {};
  var from = String(data.dateFrom || "");
  var to = String(data.dateTo || "");
  var wanted = String(data.employeeType || "");
  var tz = Session.getScriptTimeZone();
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var rows = [];
  var done = {};

  Object.keys(OT_CLAIM_SHEETS).forEach(function (type) {
    if (wanted && wanted !== type) return;
    var name = OT_CLAIM_SHEETS[type];
    var sheet = ss.getSheetByName(name);
    if (!sheet || done[name]) return;
    done[name] = true;

    var values = sheet.getDataRange().getValues();
    if (values.length < 2) return;

    var norm = function (h) { return String(h).toLowerCase().replace(/\s+/g, " ").trim(); };
    var header = values[0].map(norm);
    var col = {};
    Object.keys(OT_CLAIM_HEADERS).forEach(function (key) {
      col[key] = -1;
      OT_CLAIM_HEADERS[key].some(function (h) {
        var i = header.indexOf(h);
        if (i >= 0) { col[key] = i; return true; }
        return false;
      });
    });

    var cell = function (row, key) { return col[key] >= 0 ? row[col[key]] : ""; };
    var iso = function (v) {
      if (v instanceof Date) return Utilities.formatDate(v, tz, "yyyy-MM-dd");
      var s = String(v || "");
      var m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
      if (m) return m[3] + "-" + ("0" + m[2]).slice(-2) + "-" + ("0" + m[1]).slice(-2);
      return s.slice(0, 10);
    };
    var hhmm = function (v) {
      if (v instanceof Date) return Utilities.formatDate(v, tz, "HH:mm");
      return String(v || "");
    };

    for (var r = 1; r < values.length; r++) {
      var row = values[r];
      var date = iso(cell(row, "actualDate"));
      if (!date) continue;
      if (from && date < from) continue;
      if (to && date > to) continue;
      var rowType = String(cell(row, "employeeType") || type);
      if (wanted && rowType !== wanted) continue;

      rows.push({
        employeeType: rowType,
        actualDate: date,
        employeeId: String(cell(row, "employeeId")),
        employeeName: String(cell(row, "employeeName")),
        unit: String(cell(row, "unit")),
        position: String(cell(row, "position")),
        firstIn: hhmm(cell(row, "firstIn")),
        lastOut: hhmm(cell(row, "lastOut")),
        workHours: Number(cell(row, "workHours")) || 0,
        approvedOT: Number(cell(row, "approvedOT")) || 0,
        reasonOT: String(cell(row, "reasonOT"))
      });
    }
  });

  return { status: true, rows: rows };
}
