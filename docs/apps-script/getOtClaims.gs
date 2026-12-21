/**
 * STORE APPS — backend action "getOtClaims" (Manual OT Claim list, app v3.2+)
 *
 * Matches the column layout written by saveData() in Code.gs:
 *   Full Timer     (19 cols): OM, FM, Unit, Employee ID, Name, Position, Actual Date, First In, Last Out,
 *                              Work Hours, App Hours, Approved OT, PH, Rest Day, Night Shift,
 *                              Reason, Report No, Reason OT, Remark
 *   Part Timer     (19 cols): OM, FM, Unit, Employee ID, Name, Actual Date, First In, Last Out, Work Hours,
 *                              Floor Hours, 1st 4, 2nd 4, After 8, PH, Rest Day, Reason, Report No,
 *                              Reason OT, Remark
 *   Foreign Worker (19 cols): OM, FM, Unit, Employee ID, Name, Position, Actual Date, First In,
 *                              Last Out, Work Hours, App Hours, Approved OT, PH, Rest Day,
 *                              Replacement Leave, Reason, Report No, Reason OT, Remark
 *
 * INSTALL (main Apps Script project — the one with saveData):
 * 1. Add a new script file "OtClaims" and paste this whole file.
 * 2. In Code.gs › doPost, before `default:`, add:
 *
 *      case "getOtClaims":
 *
 *        return ContentService
 *          .createTextOutput(
 *            JSON.stringify(
 *              getOtClaims(request.data)
 *            )
 *          )
 *          .setMimeType(ContentService.MimeType.JSON);
 *
 * 3. Deploy › Manage deployments › (pencil) Edit › Version: New version › Deploy.
 *    Keep the same deployment so the /exec URL does not change.
 *
 * Request : { employeeType: "" (all) | "Full Timer" | "Part Timer" | "Foreign Worker",
 *             dateFrom: "yyyy-mm-dd", dateTo: "yyyy-mm-dd" }
 * Response: { status: true, full: true, rows: [...] } — each row has every column by field name
 *           (see OT_CLAIM_FIELDS); Part Timer "approvedOT" = After 8 hours.
 */

/* Column order of each sheet = field names saveData() writes (A, B, C, ...). */
var OT_CLAIM_FIELDS = {
  "Full Timer": ["om", "fm", "unit", "employeeId", "employeeName", "position", "actualDate",
                 "firstIn", "lastOut", "workHours", "appHours", "approvedOT", "publicHoliday",
                 "restDay", "nightShift", "reason", "reportNo", "reasonOT", "remark"],
  "Part Timer": ["om", "fm", "unit", "employeeId", "employeeName", "actualDate", "firstIn",
                 "lastOut", "workHours", "floorHours", "firstFour", "secondFour", "afterEight",
                 "publicHoliday", "restDay", "reason", "reportNo", "reasonOT", "remark"],
  "Foreign Worker": ["om", "fm", "unit", "employeeId", "employeeName", "position", "actualDate",
                     "firstIn", "lastOut", "workHours", "appHours", "approvedOT", "publicHoliday",
                     "restDay", "replacementLeave", "reason", "reportNo", "reasonOT", "remark"]
};

var OT_CLAIM_SHEETS = {
  "Full Timer": function () { return CONFIG.SHEETS.FULL_TIMER; },
  "Part Timer": function () { return CONFIG.SHEETS.PART_TIMER; },
  "Foreign Worker": function () { return CONFIG.SHEETS.FOREIGN_WORKER; }
};

function getOtClaims(data) {

  try {

    data = data || {};
    var from = String(data.dateFrom || "");
    var to = String(data.dateTo || "");
    var wanted = String(data.employeeType || "");
    var tz = Session.getScriptTimeZone();
    var ss = SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID);
    var rows = [];

    var iso = function (v) {
      if (v instanceof Date) return Utilities.formatDate(v, tz, "yyyy-MM-dd");
      var s = String(v || "").trim();
      var m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
      if (m) return m[1] + "-" + ("0" + m[2]).slice(-2) + "-" + ("0" + m[3]).slice(-2);
      m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
      if (m) return m[3] + "-" + ("0" + m[2]).slice(-2) + "-" + ("0" + m[1]).slice(-2);
      return "";
    };
    var hhmm = function (v) {
      if (v instanceof Date) return Utilities.formatDate(v, tz, "HH:mm");
      return String(v || "").trim();
    };
    var num = function (v) {
      var n = parseFloat(String(v === null || v === undefined ? "" : v).replace(/,/g, ""));
      return isFinite(n) ? n : 0;
    };

    Object.keys(OT_CLAIM_FIELDS).forEach(function (type) {

      if (wanted && wanted !== type) return;

      var fields = OT_CLAIM_FIELDS[type];
      var sheet = ss.getSheetByName(OT_CLAIM_SHEETS[type]());
      if (!sheet) return;

      var lastRow = sheet.getLastRow();
      if (lastRow < 2) return;

      var values = sheet.getRange(2, 1, lastRow - 1, fields.length).getValues();
      var c = {};
      fields.forEach(function (f, i) { c[f] = i; });

      values.forEach(function (row) {

        var date = iso(row[c.actualDate]);
        if (!date) return;
        if (from && date < from) return;
        if (to && date > to) return;

        var id = String(row[c.employeeId] || "").trim();
        if (!id) return;

        /* Every column, by field name (used by Export Excel). */
        var claim = { employeeType: type };
        fields.forEach(function (f, i) {
          var v = row[i];
          if (f === "actualDate") v = date;
          else if (f === "firstIn" || f === "lastOut") v = hhmm(v);
          else if (v instanceof Date) v = Utilities.formatDate(v, tz, "yyyy-MM-dd");
          else v = (v === null || v === undefined) ? "" : v;
          claim[f] = v;
        });

        claim.employeeId = id;
        claim.workHours = num(row[c.workHours]);
        /* List column "Approved OT": Part Timer uses After 8 hours */
        claim.approvedOT = num(row[c.approvedOT !== undefined ? c.approvedOT : c.afterEight]);

        rows.push(claim);

      });

    });

    return { status: true, full: true, rows: rows };

  } catch (err) {

    Logger.log(err);

    return { status: false, message: err.toString() };

  }

}
