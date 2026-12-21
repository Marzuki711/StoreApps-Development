/*************************************************
 * STORE APPS
 * ot-list.js (v3.2)
 *
 * Manual OT Claim — list of claims per employee type
 * (Full Timer / Part Timer / Foreign Worker) with a Date from / to
 * filter. "Add OT Claim" opens the existing form; after a successful
 * save the form closes and the list reloads.
 *
 * Export Excel: downloads the selected tab's claims between the
 * selected dates as "Manual OT Claim Rymnet_<Type>_<ddmmyyyy>-<ddmmyyyy>.xlsx"
 * in the same layout as the Rymnet templates (js/xlsx-export.js).
 *
 * Data source: backend action "getOtClaims" (see
 * docs/apps-script/getOtClaims.gs). Until the backend has that action,
 * the list shows the claims saved from this device, with a notice.
 *************************************************/

const OT_LOCAL_KEY_PREFIX = "storeAppsOtClaims:";
const OT_LOCAL_DAYS = 62;

let otListState = { from: "", to: "", q: "", rows: [], source: "", full: false, loading: false, seq: 0 };
let otListBound = false;

function otlEl(id){ return document.getElementById(id); }

function otlEsc(value){
    return String(value ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));
}

function otlIso(d){
    return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
}

/* Accepts yyyy-mm-dd, dd/mm/yyyy or a Date-like string → yyyy-mm-dd ("" if unknown). */
function otlToIso(value){
    const text = String(value ?? "").trim();
    let m = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if(m) return `${m[1]}-${m[2]}-${m[3]}`;
    m = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if(m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
    const d = new Date(text);
    return text && !isNaN(d) ? otlIso(d) : "";
}

function otlDmy(iso){
    const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return m ? `${m[3]}/${m[2]}/${m[1]}` : String(iso || "—");
}

function otlTime(value){
    const m = String(value ?? "").match(/(\d{1,2}):(\d{2})/);
    return m ? m[1].padStart(2, "0") + ":" + m[2] : String(value ?? "");
}

function otlNum(value){
    const n = parseFloat(String(value ?? "").replace(/,/g, ""));
    return isFinite(n) ? n : 0;
}

function otlType(){
    return document.getElementById("employeeType")?.value || "Full Timer";
}

function otlUser(){
    const user = typeof getCurrentUser === "function" ? getCurrentUser() : null;
    return user || {};
}

/* ==========================================
   LOCAL COPY (claims saved from this device)
========================================== */

function otlLocalKey(){
    return OT_LOCAL_KEY_PREFIX + String(otlUser().username || "guest").toLowerCase();
}

function otlLocalRead(){
    try{
        const cutoff = Date.now() - OT_LOCAL_DAYS * 86400000;
        const list = JSON.parse(localStorage.getItem(otlLocalKey()) || "[]");
        return Array.isArray(list) ? list.filter(r => r && r.savedAt >= cutoff) : [];
    }catch(e){ return []; }
}

/* Called by save.js after the server confirmed a claim. */
function otListRemember(data){
    try{
        const list = otlLocalRead();
        list.unshift({ ...data, savedAt: Date.now() });
        localStorage.setItem(otlLocalKey(), JSON.stringify(list.slice(0, 1000)));
    }catch(e){ /* storage full: the server list still works */ }
}

/* ==========================================
   NORMALISE A CLAIM ROW (server or local)
========================================== */

function otlRow(r){
    const pick = (...keys) => {
        for(const k of keys){
            if(r[k] !== undefined && r[k] !== null && String(r[k]).trim() !== "") return r[k];
        }
        return "";
    };
    return {
        type: String(pick("employeeType", "Employee Type", "type")).trim(),
        date: otlToIso(pick("actualDate", "Actual Date", "date")),
        id: String(pick("employeeId", "Employee ID", "employeeNo")).trim(),
        name: String(pick("employeeName", "Employee Name", "name")).trim(),
        unit: String(pick("unit", "Unit")).trim(),
        position: String(pick("position", "Position")).trim(),
        firstIn: otlTime(pick("firstIn", "First In")),
        lastOut: otlTime(pick("lastOut", "Last Out")),
        workHours: otlNum(pick("workHours", "Work Hours")),
        ot: otlNum(pick("approvedOT", "Approved OT", "approvedOt", "otHours")),
        reason: String(pick("reasonOT", "Reason For Overtime", "reason", "Reason")).trim(),
        raw: r
    };
}

/* ==========================================
   LOAD
========================================== */

function otlIsUnsupported(result){
    if(!result || result.status) return false;
    if(result.transport) return false;
    return /action|unknown|invalid|not\s*found|unsupported/i.test(String(result.message || ""));
}

async function otListLoad(){
    if(!otlEl("otListBody")) return;

    const seq = ++otListState.seq;
    otListState.loading = true;
    otListRender();

    let result;
    try{
        const user = otlUser();
        result = await callAPI("getOtClaims", {
            employeeType: "",          /* all types: the tabs filter on this device */
            dateFrom: otListState.from,
            dateTo: otListState.to,
            username: user.username || "",
            role: typeof getCurrentUserRole === "function" ? getCurrentUserRole() : (user.role || "")
        });
    }catch(err){
        result = { status: false, transport: true, message: err?.message || "" };
    }

    if(seq !== otListState.seq) return;   /* a newer load started */

    if(result && result.status && Array.isArray(result.rows || result.data)){
        otListState.rows = (result.rows || result.data).map(otlRow);
        otListState.source = "server";
        otListState.full = result.full === true;   /* every column, needed for Export Excel */
    }else{
        otListState.rows = otlLocalRead().map(otlRow);
        otListState.full = true;                   /* saved form data has every field */
        otListState.source = otlIsUnsupported(result) ? "local-nobackend" : "local-offline";
    }

    otListState.loading = false;
    otListRender();
}

/* ==========================================
   RENDER
========================================== */

function otListRender(){
    const body = otlEl("otListBody");
    if(!body) return;

    const type = otlType();
    const q = otListState.q.trim().toLowerCase();
    const { from, to } = otListState;

    const rows = otListState.rows
        .filter(r => !r.type || r.type.toLowerCase() === type.toLowerCase())
        .filter(r => (!from || r.date >= from) && (!to || r.date <= to))
        .filter(r => !q || [r.id, r.name, r.unit].some(v => v.toLowerCase().includes(q)))
        .sort((a, b) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name));

    const isFT = type === "Full Timer";
    const otHead = otlEl("otListOtHead");
    if(otHead) otHead.textContent = type === "Part Timer" ? "After 8 Hrs" : "Approved OT";
    document.querySelectorAll(".otl-col-position").forEach(el => { el.hidden = !isFT; });

    otlEl("otListTitle").textContent = `${type} claims`;
    otlEl("otAddTitle").textContent = `Add OT Claim · ${type}`;

    const totalOt = rows.reduce((t, r) => t + r.ot, 0);
    const totalWh = rows.reduce((t, r) => t + r.workHours, 0);
    otlEl("otListSummary").textContent = otListState.loading
        ? "Loading…"
        : `${rows.length} claim${rows.length === 1 ? "" : "s"} · ${otlDmy(from)} – ${otlDmy(to)} · ${totalOt.toFixed(1)} hrs ${type === "Part Timer" ? "after 8 hours" : "approved OT"}`;

    const notice = otlEl("otListNotice");
    notice.hidden = otListState.source === "server" || otListState.loading || !otListState.source;
    notice.textContent = otListState.source === "local-nobackend"
        ? "Showing claims saved from this device only. The server list needs the getOtClaims backend update."
        : "Could not reach the server. Showing claims saved from this device only.";

    body.innerHTML = rows.map(r => `<tr>
        <td>${otlEsc(otlDmy(r.date))}</td>
        <td>${otlEsc(r.id)}</td>
        <td class="otl-name">${otlEsc(r.name)}</td>
        <td class="otl-unit">${otlEsc(r.unit)}</td>
        <td class="otl-col-position"${isFT ? "" : " hidden"}>${otlEsc(r.position || "—")}</td>
        <td>${otlEsc(r.firstIn)}</td>
        <td>${otlEsc(r.lastOut)}</td>
        <td class="num">${r.workHours.toFixed(2)}</td>
        <td class="num otl-ot">${r.ot.toFixed(1)}</td>
        <td>${otlEsc(r.reason || "—")}</td>
    </tr>`).join("");

    otlEl("otListFoot").innerHTML = rows.length ? `<tr>
        <td>${rows.length} claim${rows.length === 1 ? "" : "s"}</td>
        <td></td><td></td><td></td>
        <td class="otl-col-position"${isFT ? "" : " hidden"}></td>
        <td></td><td></td>
        <td class="num">${totalWh.toFixed(2)}</td>
        <td class="num">${totalOt.toFixed(1)}</td>
        <td></td>
    </tr>` : "";

    otlEl("otListEmpty").hidden = otListState.loading || rows.length > 0;
    otlEl("otListWrap").hidden = !rows.length;

    document.querySelectorAll("[data-employee-type]").forEach(btn => {
        const t = btn.getAttribute("data-employee-type");
        const count = otListState.rows.filter(r => (!r.type || r.type === t) && (!from || r.date >= from) && (!to || r.date <= to)).length;
        const badge = btn.querySelector(".otl-count");
        if(badge) badge.textContent = otListState.source ? count : "";
    });
}

/* ==========================================
   FORM OPEN / CLOSE
========================================== */

function otFormOpen(){
    const wrap = otlEl("otFormWrap");
    if(!wrap) return;
    wrap.hidden = false;
    otlEl("otAddBtn")?.setAttribute("aria-expanded", "true");
    if(typeof showForm === "function") showForm(otlType());
    setTimeout(() => wrap.scrollIntoView({ behavior: "smooth", block: "start" }), 30);
}

function otFormClose(){
    const wrap = otlEl("otFormWrap");
    if(wrap) wrap.hidden = true;
    otlEl("otAddBtn")?.setAttribute("aria-expanded", "false");
}

/* Called by save.js after a successful save. */
function otListAfterSave(data){
    otListRemember(data);
    otFormClose();
    otListLoad();
}

/* ==========================================
   INIT / ENTRY
========================================== */

function otListInit(){
    if(otListBound || !otlEl("otListBody")) return;
    otListBound = true;

    const today = new Date();
    otListState.to = otlIso(today);
    otListState.from = otlIso(new Date(today.getFullYear(), today.getMonth(), 1));
    otlEl("otDateFrom").value = otListState.from;
    otlEl("otDateTo").value = otListState.to;

    otlEl("otAddBtn").addEventListener("click", () => otlEl("otFormWrap").hidden ? otFormOpen() : otFormClose());
    otlEl("otFormClose").addEventListener("click", otFormClose);

    otlEl("otDateFrom").addEventListener("change", e => {
        otListState.from = e.target.value;
        if(otListState.to && otListState.from > otListState.to){
            otListState.to = otListState.from;
            otlEl("otDateTo").value = otListState.to;
        }
        otListLoad();
    });
    otlEl("otDateTo").addEventListener("change", e => {
        otListState.to = e.target.value;
        if(otListState.from && otListState.to < otListState.from){
            otListState.from = otListState.to;
            otlEl("otDateFrom").value = otListState.from;
        }
        otListLoad();
    });
    otlEl("otSearch").addEventListener("input", e => { otListState.q = e.target.value; otListRender(); });
    otlEl("otRefresh").addEventListener("click", otListLoad);
    otlEl("otExport").addEventListener("click", otExportExcel);
    otlEl("otReset").addEventListener("click", () => {
        const now = new Date();
        otListState.to = otlIso(now);
        otListState.from = otlIso(new Date(now.getFullYear(), now.getMonth(), 1));
        otListState.q = "";
        otlEl("otDateFrom").value = otListState.from;
        otlEl("otDateTo").value = otListState.to;
        otlEl("otSearch").value = "";
        otListLoad();
    });
}

/* Called when the page opens and when the employee type tab changes. */
function otListOpen(){
    otListInit();
    otListLoad();
}

function otListTypeChanged(){
    if(!otlEl("otListBody")) return;
    otlEl("otAddTitle").textContent = `Add OT Claim · ${otlType()}`;
    otListRender();
}

/* ==========================================
   EXPORT EXCEL (Rymnet template layout)
========================================== */

const OT_EXPORT_COLS_FT = [
    { min: 1, max: 2, width: 25.57 }, { min: 3, max: 3, width: 6.86 }, { min: 4, max: 4, width: 10.86 },
    { min: 5, max: 5, width: 45.71 }, { min: 6, max: 6, width: 14.14 }, { min: 7, max: 9, width: 7.86 },
    { min: 10, max: 11, width: 9.43 }, { min: 12, max: 12, width: 10.43 }, { min: 13, max: 14, width: 12.14 },
    { min: 15, max: 15, width: 11.86 }, { min: 16, max: 16, width: 67.29 }, { min: 17, max: 17, width: 18.86 },
    { min: 18, max: 19, width: 57.57 }
];

const OT_EXPORT = {
    "Full Timer": {
        fields: ["om", "fm", "unit", "employeeId", "employeeName", "position", "actualDate", "firstIn", "lastOut",
                 "workHours", "appHours", "approvedOT", "publicHoliday", "restDay", "nightShift", "reason",
                 "reportNo", "reasonOT", "remark"],
        header: ["OM", "FM", "Unit", "Employee ID", "Employee Name", "Postion", "Actual Date", "First In", "Last Out",
                 "Work Hours", "App Work Hours", "Approved OT", "Public Holiday", "Restday", "Night Shift ", "Reason",
                 "Report Number", "Reason for Overtime", "Remark"],
        styles: ["text", "text", "int", "text", "text", "text", "date", "time", "time",
                 "num1", "general", "general", "text", "text", "text", "text", "text", "text", "left"],
        cols: OT_EXPORT_COLS_FT,
        freeze: { col: 9, row: 1 },
        rowHeight: 16.5
    },
    "Part Timer": {
        fields: ["om", "fm", "unit", "employeeId", "employeeName", "actualDate", "firstIn", "lastOut", "workHours",
                 "floorHours", "firstFour", "secondFour", "afterEight", "publicHoliday", "restDay", "reason",
                 "reportNo", "reasonOT", "remark"],
        header: ["OM", "FM", "Unit", "Employee ID", "Employee Name", "Actual Date", "First In", "Last Out", "Work Hours",
                 "Work Hours", "1st 4 hrs", "2nd 4 hrs", "After 8 hrs", "Public Holiday", "Restday",
                 "Reason Not Captured in System", "Report Number", "Reason for Overtime", "Remark"],
        styles: ["text", "text", "general", "text", "text", "date", "time", "time", "num1",
                 "num1", "num1", "num1", "num1", "text", "text", "text", "text", "text", "left"],
        cols: [
            { min: 1, max: 2, width: 25.57 }, { min: 3, max: 3, width: 6.86 }, { min: 4, max: 4, width: 10.86 },
            { min: 5, max: 5, width: 39.29 }, { min: 6, max: 8, width: 7.86 }, { min: 9, max: 13, width: 9.43 },
            { min: 14, max: 15, width: 13.86 }, { min: 16, max: 16, width: 69.86 }, { min: 17, max: 17, width: 18.86 },
            { min: 18, max: 19, width: 57.57 }
        ],
        freeze: { col: 8, row: 1 },
        rowHeight: 15
    },
    "Foreign Worker": {
        fields: ["om", "fm", "unit", "employeeId", "employeeName", "position", "actualDate", "firstIn", "lastOut",
                 "workHours", "appHours", "approvedOT", "publicHoliday", "restDay", "replacementLeave", "reason",
                 "reportNo", "reasonOT", "remark"],
        header: ["OM", "FM", "Unit", "Employee ID", "Employee Name", "Postion", "Actual Date", "First In", "Last Out",
                 "Work Hours", "App Work Hours", "Approved OT", "Paid Public Holiday", "Restday",
                 "Replacement Leave (PH)", "Reason", "Report Number", "Reason for Overtime", "Remark"],
        styles: ["text", "text", "int", "text", "text", "text", "date", "time", "time",
                 "num1", "general", "general", "text", "text", "text", "text", "text", "text", "left"],
        cols: [
            { min: 1, max: 2, width: 25.57 }, { min: 3, max: 3, width: 6.86 }, { min: 4, max: 4, width: 10.86 },
            { min: 5, max: 5, width: 45.71 }, { min: 6, max: 6, width: 14.14 }, { min: 7, max: 9, width: 7.86 },
            { min: 10, max: 11, width: 9.43 }, { min: 12, max: 12, width: 10.43 }, { min: 13, max: 14, width: 12.14 },
            { min: 15, max: 15, width: 14.29 }, { min: 16, max: 16, width: 67.14 }, { min: 17, max: 17, width: 18.86 },
            { min: 18, max: 18, width: 57.57 }, { min: 19, max: 19, width: 57.57, hidden: true }   /* Remark hidden, as in the template */
        ],
        freeze: { col: 9, row: 1 },
        rowHeight: 16.5
    }
};

/* yyyy-mm-dd → ddmmyyyy (file name) */
function otlCompactDate(iso){
    const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return m ? m[3] + m[2] + m[1] : "";
}

function otlExportValue(row, field){
    const raw = row.raw || {};
    if(field === "actualDate") return row.date;
    if(field === "firstIn" || field === "lastOut") return otlTime(raw[field]);
    let v = raw[field];
    if(v === undefined || v === null) return "";
    if(field === "employeeId"){
        v = String(v).trim();
        return /^\d{1,7}$/.test(v) ? v.padStart(8, "0") : v;
    }
    return v;
}

function otExportExcel(){
    const type = otlType();
    const layout = OT_EXPORT[type];
    const { from, to } = otListState;

    if(!layout) return;
    if(otListState.loading){
        showError("Please wait, the claims are still loading.");
        return;
    }
    if(!from || !to){
        showError("Please select Date from and Date to.");
        return;
    }
    if(otListState.source === "server" && !otListState.full){
        showError("Export needs the latest OtClaims.gs in Apps Script (all columns). Please update it and deploy a new version.");
        return;
    }

    const rows = otListState.rows
        .filter(r => !r.type || r.type.toLowerCase() === type.toLowerCase())
        .filter(r => r.date >= from && r.date <= to)
        .sort((a, b) => a.date.localeCompare(b.date) || a.unit.localeCompare(b.unit, undefined, { numeric: true }) || a.name.localeCompare(b.name));

    if(!rows.length){
        showError(`No ${type} claims between ${otlDmy(from)} and ${otlDmy(to)}.`);
        return;
    }

    const blob = saXlsxBlob({
        sheetName: type,
        cols: layout.cols,
        freeze: layout.freeze,
        headerHeight: 24,
        rowHeight: layout.rowHeight,
        header: layout.header,
        styles: layout.styles,
        rows: rows.map(r => layout.fields.map(f => otlExportValue(r, f)))
    });

    const fileName = `Manual OT Claim Rymnet_${type}_${otlCompactDate(from)}-${otlCompactDate(to)}.xlsx`;
    saDownloadBlob(blob, fileName);

    if(typeof showSuccess === "function") showSuccess(`Exported ${rows.length} ${type} claim${rows.length === 1 ? "" : "s"}.`);
}
