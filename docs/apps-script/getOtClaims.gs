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
 * Response: { status: true, rows: [...] }  — Part Timer "approvedOT" = After 8 hours.
 */

var OT_CLAIM_LAYOUT = {
  "Full Timer": {
    sheet: function () { return CONFIG.SHEETS.FULL_TIMER; }, width: 19,
    col: { om: 0, fm: 1, unit: 2, employeeId: 3, employeeName: 4, position: 5, actualDate: 6, firstIn: 7,
           lastOut: 8, workHours: 9, approvedOT: 11, reasonOT: 17 }
  },
  "Part Timer": {
    sheet: function () { return CONFIG.SHEETS.PART_TIMER; }, width: 19,
    col: { om: 0, fm: 1, unit: 2, employeeId: 3, employeeName: 4, actualDate: 5, firstIn: 6, lastOut: 7,
           workHours: 8, approvedOT: 12, reasonOT: 17 }
  },
  "Foreign Worker": {
    sheet: function () { return CONFIG.SHEETS.FOREIGN_WORKER; }, width: 19,
    col: { om: 0, fm: 1, unit: 2, employeeId: 3, employeeName: 4, position: 5, actualDate: 6, firstIn: 7, lastOut: 8,
           workHours: 9, approvedOT: 11, reasonOT: 17 }
  }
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

    Object.keys(OT_CLAIM_LAYOUT).forEach(function (type) {

      if (wanted && wanted !== type) return;

      var layout = OT_CLAIM_LAYOUT[type];
      var sheet = ss.getSheetByName(layout.sheet());
      if (!sheet) return;

      var lastRow = sheet.getLastRow();
      if (lastRow < 2) return;

      var values = sheet.getRange(2, 1, lastRow - 1, layout.width).getValues();
      var c = layout.col;

      values.forEach(function (row) {

        var date = iso(row[c.actualDate]);
        if (!date) return;
        if (from && date < from) return;
        if (to && date > to) return;

        var id = String(row[c.employeeId] || "").trim();
        if (!id) return;

        rows.push({
          employeeType: type,
          actualDate: date,
          employeeId: id,
          employeeName: String(row[c.employeeName] || ""),
          unit: String(row[c.unit] || ""),
          om: String(row[c.om] || ""),
          fm: String(row[c.fm] || ""),
          position: c.position === undefined ? "" : String(row[c.position] || ""),
          firstIn: hhmm(row[c.firstIn]),
          lastOut: hhmm(row[c.lastOut]),
          workHours: num(row[c.workHours]),
          approvedOT: num(row[c.approvedOT]),
          reasonOT: String(row[c.reasonOT] || "")
        });

      });

    });

    return { status: true, rows: rows };

  } catch (err) {

    Logger.log(err);

    return { status: false, message: err.toString() };

  }

}
