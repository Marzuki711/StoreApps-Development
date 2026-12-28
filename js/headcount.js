/*************************************************
 * STORE APPS
 * headcount.js (v3.9.1)
 *
 * Employee › Headcount.
 * Per store: SV (SV1+SV2), ASV, CM, PT, FW from Employee Record, Store Name,
 * Operating Hours and HC Required from the "Store Profile" sheet
 * (Apps Script action getHeadcount, docs/apps-script/Headcount.gs), and
 * Sales APSD of this month (1st to the latest day with data) from Daily Sales.
 * Click a store row to see its employees under it.
 *
 * Total FTE = SV + ASV + CM + PT × 0.5 + FW × 1.5
 * Difference = Total FTE − HC Required
 * Status     = Critical when Total FTE is below 4.0, else Non Critical
 *************************************************/

const HC_POSITIONS = ["sv", "asv", "cm", "pt", "fw"];
const HC_WEIGHT = { sv: 1, asv: 1, cm: 1, pt: 0.5, fw: 1.5 };
const HC_CRITICAL_BELOW = 4;

const HC_COLUMNS = [
    ["storeNo", "Store", ""], ["storeName", "Store Name", ""], ["oh", "OH", ""],
    ["sv", "SV", "ctr"], ["asv", "ASV", "ctr"], ["cm", "CM", "ctr"], ["pt", "PT", "ctr"], ["fw", "FW", "ctr"],
    ["total", "Total", "ctr"], ["fte", "Total FTE", "num"], ["req", "Required", "num"],
    ["diff", "Difference", "num"], ["status", "Status", "num"], ["apsd", "Sales APSD", "num"]
];

let hcRows = [];
let hcLoaded = false;
let hcLoading = false;
let hcQuery = "";
let hcFilter = "All";
let hcSort = { key: "storeNo", dir: 1 };
let hcOpen = new Set();
const HC_EMP_ORDER = { SV1: 0, SV2: 1, SV: 1, ASV: 2, CM: 3, PT: 4, FW: 5 };
let hcApsd = null;            /* { storeNo: apsd } once loaded, {} on failure */
let hcApsdMonth = "";
let hcApsdToken = 0;
let hcBound = false;

function hcEl(id){ return document.getElementById(id); }

function hcEsc(value){
    return String(value ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));
}

function hcKey(value){
    const text = String(value ?? "").trim().replace(/\.0$/, "");
    const digits = (text.split("-").pop().match(/\d+/) || [""])[0];
    return digits ? digits.slice(-4).padStart(4, "0") : "";
}

function hcNum(value){
    const text = String(value ?? "").replace(/,/g, "").trim();
    if(text === "") return null;
    const n = Number(text);
    return Number.isFinite(n) ? n : null;
}

function hcF1(n){ return (Math.round(n * 10) / 10).toFixed(1); }
function hcSigned(n){ const v = Math.round(n * 10) / 10; return (v > 0 ? "+" : "") + v.toFixed(1); }
function hcMoney(n){ return Math.round(n).toLocaleString("en-US"); }

function hcUser(){
    const user = typeof getCurrentUser === "function" ? getCurrentUser() : null;
    return { username: user?.username || "", role: user?.role || "" };
}

/* Build one row per store from the server answer. */
function hcBuildRows(res){
    const stores = Array.isArray(res?.stores) ? res.stores : [];
    const counts = res?.counts && typeof res.counts === "object" ? res.counts : {};
    const staff = res?.employees && typeof res.employees === "object" ? res.employees : {};
    const map = new Map();

    stores.forEach(s => {
        const key = hcKey(s.storeNo);
        if(key && !map.has(key)) map.set(key, { storeNo: key, storeName: s.storeName || "", oh: s.operatingHours || "", req: hcNum(s.hcRequired) });
    });
    Object.keys(counts).forEach(k => {
        const key = hcKey(k);
        if(key && !map.has(key)) map.set(key, { storeNo: key, storeName: "", oh: "", req: null });
    });

    return [...map.values()].map(row => {
        const c = counts[row.storeNo] || {};
        HC_POSITIONS.forEach(p => { row[p] = Number(c[p]) || 0; });
        row.total = HC_POSITIONS.reduce((a, p) => a + row[p], 0);
        row.fte = HC_POSITIONS.reduce((a, p) => a + row[p] * HC_WEIGHT[p], 0);
        row.diff = row.req == null ? null : row.fte - row.req;
        row.critical = row.fte < HC_CRITICAL_BELOW;
        const list = Object.keys(staff).filter(k => hcKey(k) === row.storeNo).flatMap(k => Array.isArray(staff[k]) ? staff[k] : []);
        row.emps = list.slice().sort((a, b) =>
            (HC_EMP_ORDER[String(a.positionCode).toUpperCase()] ?? 9) - (HC_EMP_ORDER[String(b.positionCode).toUpperCase()] ?? 9) ||
            String(a.employeeNo).localeCompare(String(b.employeeNo)));
        return row;
    });
}

/* ==========================================
   LOAD
========================================== */

function hcLoadErrorText(message){
    if(/invalid action/i.test(message || "")){
        return "Headcount is not installed on the server yet. Add Headcount.gs to Apps Script and deploy a new version.";
    }
    return message || "Could not load Headcount.";
}

function hcMessage(html, isError){
    const body = hcEl("hcBody");
    if(body) body.innerHTML = `<tr><td colspan="${HC_COLUMNS.length}" class="er-empty${isError ? " is-error" : ""}">${html}</td></tr>`;
    const foot = hcEl("hcFoot");
    if(foot) foot.innerHTML = "";
}

async function hcLoad(){
    if(hcLoading) return;
    hcLoading = true;
    if(!hcLoaded) hcMessage('<i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i> Loading headcount…');

    try{
        const res = await callAPI("getHeadcount", { username: hcUser().username });
        if(!res || res.status !== true){
            hcMessage(hcEsc(hcLoadErrorText(res?.message)), true);
            return;
        }
        hcRows = hcBuildRows(res);
        hcLoaded = true;
        hcRender();
        hcLoadApsd();
    }finally{
        hcLoading = false;
    }
}

/* This month: the 1st up to today, as YYYY-MM-DD. */
function hcThisMonth(today){
    const d = today ? new Date(today) : new Date();
    const pad = n => String(n).padStart(2, "0");
    const dates = [];
    for(let i = 1; i <= d.getDate(); i++) dates.push(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(i)}`);
    return { dates, label: d.toLocaleString("en-US", { month: "long", year: "numeric" }), short: d.toLocaleString("en-US", { month: "short" }) };
}

/* Last day (1–31) of the month that has any sales row. */
function hcLastDataDay(responses){
    let last = 0;
    (Array.isArray(responses) ? responses : []).forEach((res, i) => {
        if(res?.status && Array.isArray(res.rows) && res.rows.length) last = i + 1;
    });
    return last;
}

/* APSD per store = sales of the month ÷ days the store has sales data. */
function hcApsdFrom(responses){
    const map = {};
    (Array.isArray(responses) ? responses : []).forEach(res => {
        if(!res?.status || !Array.isArray(res.rows)) return;
        res.rows.forEach(row => {
            const key = hcKey(row.storeNo);
            if(!key) return;
            if(!map[key]) map[key] = { sales: 0, days: 0 };
            map[key].sales += Number(String(row.totalMerchandiseSales ?? "").replace(/,/g, "")) || 0;
            map[key].days += 1;
        });
    });
    const out = {};
    Object.keys(map).forEach(k => { if(map[k].days) out[k] = map[k].sales / map[k].days; });
    return out;
}

async function hcLoadApsd(){
    const month = hcThisMonth();
    const stamp = month.dates[month.dates.length - 1];
    if(hcApsd && hcApsd._stamp === stamp) return;
    if(!hcApsdMonth) hcApsdMonth = month.label;
    if(typeof callDailySalesAPI !== "function"){ hcApsd = { _stamp: stamp }; hcRender(); return; }

    const token = ++hcApsdToken;
    hcApsd = null;
    hcRender();

    const { username, role } = hcUser();
    let responses = [];
    try{
        responses = await Promise.all(month.dates.map(date =>
            callDailySalesAPI("getDailySalesList", { username, role, date }).catch(() => null)
        ));
    }catch(e){ responses = []; }

    if(token !== hcApsdToken) return;
    const last = hcLastDataDay(responses);
    hcApsdMonth = last ? `${month.label} (1–${last} ${month.short})` : month.label;
    hcApsd = { ...hcApsdFrom(responses), _stamp: stamp };
    hcRender();
}

/* ==========================================
   RENDER
========================================== */

function hcSortValue(row, key){
    if(key === "storeNo" || key === "storeName") return String(row[key] || "").toLowerCase();
    if(key === "status") return row.critical ? 0 : 1;
    if(key === "apsd") return hcApsd && hcApsd[row.storeNo] != null ? hcApsd[row.storeNo] : -Infinity;
    if(key === "oh") return parseFloat(row.oh) || 0;
    const v = row[key];
    return v == null ? -Infinity : v;
}

function hcVisibleRows(){
    const q = hcQuery.trim().toLowerCase();
    const rows = hcRows.filter(r =>
        (hcFilter === "All" || (hcFilter === "Critical") === r.critical) &&
        (!q || (r.storeNo + " " + r.storeName).toLowerCase().includes(q))
    );
    const { key, dir } = hcSort;
    return rows.sort((a, b) => {
        const x = hcSortValue(a, key), y = hcSortValue(b, key);
        const c = typeof x === "string" ? x.localeCompare(y, undefined, { numeric: true }) : x - y;
        return (c || a.storeNo.localeCompare(b.storeNo)) * dir;
    });
}

function hcRenderHead(){
    const head = hcEl("hcHead");
    if(!head) return;
    head.innerHTML = HC_COLUMNS.map(([key, label, cls]) => {
        const on = hcSort.key === key;
        const aria = on ? (hcSort.dir === 1 ? "ascending" : "descending") : "none";
        return `<th scope="col" class="${cls}${on ? " is-sorted" : ""}" data-hc-sort="${key}" aria-sort="${aria}"><button type="button" class="th-sort">${label}<i class="sort-ico" aria-hidden="true"></i></button></th>`;
    }).join("");
}

function hcRender(){
    if(!hcLoaded) return;
    const all = hcRows;
    const sum = (list, fn) => list.reduce((a, r) => a + fn(r), 0);
    const crit = all.filter(r => r.critical), ok = all.filter(r => !r.critical);
    const withReq = all.filter(r => r.req != null);
    const totalFte = sum(all, r => r.fte);
    const totalReq = sum(withReq, r => r.req);
    const totalDiff = sum(withReq, r => r.diff);
    const diffText = n => `<span class="${n < 0 ? "hc-neg" : "hc-pos-v"}">${hcSigned(n)}</span>`;

    const set = (id, html) => { const el = hcEl(id); if(el) el.innerHTML = html; };
    set("hcKpiTotal", sum(all, r => r.total));
    set("hcKpiFte", hcF1(totalFte));
    set("hcKpiReq", totalReq);
    set("hcKpiDiff", diffText(totalDiff));
    set("hcKpiCrit", `${crit.length} <small>stores</small>`);
    set("hcKpiCritDiff", diffText(sum(crit.filter(r => r.req != null), r => r.diff)));
    set("hcKpiOk", `${ok.length} <small>stores</small>`);
    set("hcKpiOkDiff", diffText(sum(ok.filter(r => r.req != null), r => r.diff)));

    const totals = {};
    HC_POSITIONS.forEach(p => { totals[p] = sum(all, r => r[p]); });
    set("hcPos", HC_POSITIONS.map(p => `<div class="hc-pos-card"><span>${p.toUpperCase()}</span><strong>${totals[p]}</strong></div>`).join(""));

    const meta = [`${all.length} stores`];
    if(hcApsdMonth) meta.push(`Sales APSD ${hcApsdMonth}`);
    set("hcMeta", hcEsc(meta.join(" · ")));

    const chips = hcEl("hcChips");
    if(chips){
        chips.innerHTML = ["All", "Critical", "Non Critical"].map(c =>
            `<button type="button" class="er-chip${c === hcFilter ? " is-on" : ""}" data-hc-filter="${c}" aria-pressed="${c === hcFilter}">${c}</button>`
        ).join("");
    }

    hcRenderHead();

    const rows = hcVisibleRows();
    const body = hcEl("hcBody");
    const apsdCell = r => {
        if(!hcApsd) return '<i class="fa-solid fa-spinner fa-spin hc-muted" aria-label="Loading"></i>';
        const v = hcApsd[r.storeNo];
        return v == null ? '<span class="hc-muted">–</span>' : hcMoney(v);
    };
    const zero = n => n === 0 ? `<span class="hc-zero">0</span>` : n;

    if(body){
        body.innerHTML = rows.length ? rows.map(r => {
            const open = hcOpen.has(r.storeNo);
            return `
            <tr class="hc-row${open ? " is-open" : ""}" data-hc-store="${hcEsc(r.storeNo)}">
                <td class="hc-no"><button type="button" class="hc-toggle" aria-expanded="${open}" aria-label="Show employees of store ${hcEsc(r.storeNo)}"><i class="fa-solid fa-chevron-right" aria-hidden="true"></i>${hcEsc(r.storeNo)}</button></td>
                <td>${hcEsc(r.storeName) || '<span class="hc-muted">–</span>'}</td>
                <td class="hc-muted">${hcEsc(r.oh) || "–"}</td>
                ${HC_POSITIONS.map(p => `<td class="ctr">${zero(r[p])}</td>`).join("")}
                <td class="ctr hc-strong">${r.total}</td>
                <td class="num hc-bold">${hcF1(r.fte)}</td>
                <td class="num">${r.req == null ? '<span class="hc-muted">–</span>' : r.req}</td>
                <td class="num hc-strong">${r.diff == null ? '<span class="hc-muted">–</span>' : diffText(r.diff)}</td>
                <td class="num"><span class="hc-badge ${r.critical ? "is-crit" : "is-ok"}">${r.critical ? "Critical" : "Non Critical"}</span></td>
                <td class="num">${apsdCell(r)}</td>
            </tr>${open ? hcDetailRow(r) : ""}`;
        }).join("")
            : `<tr><td colspan="${HC_COLUMNS.length}" class="er-empty">No stores found.</td></tr>`;
    }

    const foot = hcEl("hcFoot");
    if(foot){
        if(!rows.length){ foot.innerHTML = ""; return; }
        const n = rows.length;
        const req = rows.filter(r => r.req != null);
        const apsdVals = hcApsd ? rows.map(r => hcApsd[r.storeNo]).filter(v => v != null) : [];
        const avg = '<small class="hc-avg">avg</small>';
        foot.innerHTML = `<tr>
            <td colspan="3">Total</td>
            ${HC_POSITIONS.map(p => `<td class="ctr">${sum(rows, r => r[p])}</td>`).join("")}
            <td class="ctr">${sum(rows, r => r.total)}</td>
            <td class="num">${(sum(rows, r => r.fte) / n).toFixed(2)} ${avg}</td>
            <td class="num">${req.length ? (sum(req, r => r.req) / req.length).toFixed(2) + " " + avg : "–"}</td>
            <td class="num">${req.length ? diffText(sum(req, r => r.diff)) : "–"}</td>
            <td></td>
            <td class="num">${apsdVals.length ? hcMoney(apsdVals.reduce((a, v) => a + v, 0) / apsdVals.length) + " " + avg : "–"}</td>
        </tr>`;
    }
}

function hcDetailRow(r){
    const dash = v => hcEsc(v) || '<span class="hc-muted">–</span>';
    const list = r.emps || [];
    const rows = list.length ? list.map(e => `
        <tr>
            <td class="hc-muted">${dash(e.sectionCode)}</td>
            <td class="hc-no">${dash(e.employeeNo)}</td>
            <td class="hc-wrap">${dash(e.employeeName)}</td>
            <td>${e.positionCode ? `<span class="er-pos">${hcEsc(e.positionCode)}</span>` : dash("")}</td>
            <td class="hc-wrap hc-muted">${dash(e.superiorName)}</td>
            <td>${dash(e.dateJoined)}</td>
            <td>${dash(e.mobileNo)}</td>
            <td class="er-status">${dash(e.employeeStatus)}</td>
        </tr>`).join("")
        : `<tr><td colspan="8" class="er-empty">No employees in Employee Record for this store.</td></tr>`;
    return `<tr class="hc-detail"><td colspan="${HC_COLUMNS.length}">
        <table class="hc-emp">
            <thead><tr><th scope="col">Section</th><th scope="col">Employee No</th><th scope="col">Employee Name</th><th scope="col">Position</th><th scope="col">Superior Name</th><th scope="col">Date Joined</th><th scope="col">Mobile No</th><th scope="col">Status</th></tr></thead>
            <tbody>${rows}</tbody>
        </table>
    </td></tr>`;
}

/* ==========================================
   EVENTS
========================================== */

function initHeadcount(){
    if(hcBound) return;
    const page = document.querySelector(".hc-page");
    if(!page) return;
    hcBound = true;

    hcEl("hcSearch")?.addEventListener("input", e => { hcQuery = e.target.value || ""; hcRender(); });

    page.addEventListener("click", e => {
        const chip = e.target.closest("[data-hc-filter]");
        if(chip){ hcFilter = chip.getAttribute("data-hc-filter"); hcRender(); return; }
        const row = e.target.closest("tr.hc-row");
        if(row){
            const key = row.getAttribute("data-hc-store");
            if(hcOpen.has(key)) hcOpen.delete(key); else hcOpen.add(key);
            hcRender();
            page.querySelector(`tr.hc-row[data-hc-store="${key}"] .hc-toggle`)?.focus();
            return;
        }
        const th = e.target.closest("th[data-hc-sort]");
        if(th){
            const key = th.getAttribute("data-hc-sort");
            if(hcSort.key === key) hcSort.dir = -hcSort.dir;
            else hcSort = { key, dir: ["storeNo", "storeName", "oh", "fte", "diff", "status"].includes(key) ? 1 : -1 };
            hcRender();
        }
    });
}

function openHeadcount(){
    if(typeof showView === "function" && !showView("headcount")) return;
    initHeadcount();
    hcLoad();
}

if(typeof module !== "undefined" && module.exports){
    module.exports = { hcBuildRows, hcApsdFrom, hcThisMonth, hcLastDataDay, hcKey };
}
