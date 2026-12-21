/*************************************************
 * STORE APPS
 * attendance.js (v2.9)
 *
 * Employee › Attendance dashboard.
 * Imports the TMS "Employee Attendance Report" (.xlsx) in the browser
 * and reports, per store (Section Code):
 *   - Total stores        → unique Section Code (sections without a
 *                           store number, e.g. "NA" for HQ, are excluded)
 *   - Pending Verification → rows with Status P
 *   - Outstanding OT hrs   → sum of Approve Ot
 *
 * The .xlsx is read with a small built-in reader (zip + XML), so no
 * third-party library is needed. The last import is kept on this device
 * so the report is still there after a refresh.
 *************************************************/

const ATT_STORAGE_PREFIX = "storeAppsAttendance:";

const ATT_COLUMNS = {
    section:  ["section code"],
    status:   ["status"],
    ot:       ["approve ot", "approved ot"],
    empNo:    ["employee no", "employee id", "emp no"],
    name:     ["employee name", "name"],
    date:     ["actual date", "date"],
    firstIn:  ["first in"],
    lastOut:  ["last out"],
    workHour: ["work hour", "work hours"],
    indicator:["indicator"],
    leave:    ["leave"],
    absent:   ["absent"],
    otJust:   ["ot justification"]
};

let attData = null;              /* { fileName, importedAt, rows:[...] } */
let attFilter = "all";
let attSort = { key: "store", dir: 1 };
let attOpenStore = "";
let attBound = false;
let attLoadedKey = "";

/* ==========================================
   SMALL HELPERS
========================================== */

function attEl(id){ return document.getElementById(id); }

function attEsc(value){
    return String(value ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));
}

function attNum(value){
    const n = parseFloat(String(value ?? "").replace(/,/g, ""));
    return isFinite(n) ? n : 0;
}

function attHrs(value){ return (Math.round(value * 100) / 100).toFixed(1); }

/* "CS-1123" → "1123", "FM333-48" → "0048", "NA" → "" (not a store). */
function attStoreNo(section){
    const last = String(section ?? "").trim().split("-").pop();
    const digits = (last.match(/\d+/) || [""])[0];
    return digits ? digits.slice(-4).padStart(4, "0") : "";
}

function attIsPending(status){ return /^p/i.test(String(status ?? "").trim()); }

function attTitleCase(text){
    return String(text ?? "").toLowerCase().replace(/(^|[\s/(-])([a-z])/g, (m, a, b) => a + b.toUpperCase());
}

/* Excel serial → dd/mm/yyyy (strings are kept as they are). */
function attDate(value){
    if(value === "" || value == null) return "";
    if(typeof value === "number" || /^\d+(\.\d+)?$/.test(String(value))){
        const d = new Date(Date.UTC(1899, 11, 30) + Math.round(Number(value) * 86400000));
        return String(d.getUTCDate()).padStart(2, "0") + "/" + String(d.getUTCMonth() + 1).padStart(2, "0") + "/" + d.getUTCFullYear();
    }
    const iso = String(value).match(/^(\d{4})-(\d{2})-(\d{2})/);
    return iso ? `${iso[3]}/${iso[2]}/${iso[1]}` : String(value).trim();
}

/* dd/mm/yyyy → yyyymmdd for sorting/ranges. */
function attDateKey(text){
    const m = String(text).match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    return m ? m[3] + m[2] + m[1] : String(text);
}

/* Excel time fraction or "15:01:00" → "15:01". */
function attTime(value){
    if(value === "" || value == null) return "";
    if(typeof value === "number" || /^0?\.\d+$|^[01]$/.test(String(value))){
        const mins = Math.round((Number(value) % 1) * 1440);
        return String(Math.floor(mins / 60) % 24).padStart(2, "0") + ":" + String(mins % 60).padStart(2, "0");
    }
    const m = String(value).match(/(\d{1,2}):(\d{2})/);
    return m ? m[1].padStart(2, "0") + ":" + m[2] : String(value);
}

/* ==========================================
   XLSX READER (zip + XML, first worksheet)
========================================== */

async function attUnzip(buffer){
    const view = new DataView(buffer);
    const bytes = new Uint8Array(buffer);
    const decoder = new TextDecoder();

    /* End of central directory: last occurrence of PK\x05\x06 */
    let eocd = -1;
    for(let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--){
        if(view.getUint32(i, true) === 0x06054b50){ eocd = i; break; }
    }
    if(eocd < 0) throw new Error("NOT_XLSX");

    const count = view.getUint16(eocd + 10, true);
    let ptr = view.getUint32(eocd + 16, true);
    const entries = {};

    for(let n = 0; n < count; n++){
        if(view.getUint32(ptr, true) !== 0x02014b50) throw new Error("NOT_XLSX");
        const method = view.getUint16(ptr + 10, true);
        const size = view.getUint32(ptr + 20, true);
        const nameLen = view.getUint16(ptr + 28, true);
        const extraLen = view.getUint16(ptr + 30, true);
        const commentLen = view.getUint16(ptr + 32, true);
        const local = view.getUint32(ptr + 42, true);
        const name = decoder.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen));
        entries[name] = { method, size, local };
        ptr += 46 + nameLen + extraLen + commentLen;
    }

    return async function read(name){
        const e = entries[name];
        if(!e) return "";
        const start = e.local + 30 + view.getUint16(e.local + 26, true) + view.getUint16(e.local + 28, true);
        const raw = bytes.subarray(start, start + e.size);
        if(e.method === 0) return decoder.decode(raw);
        if(e.method !== 8) throw new Error("UNSUPPORTED_ZIP");
        if(typeof DecompressionStream === "undefined") throw new Error("OLD_BROWSER");
        const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
        return await new Response(stream).text();
    };
}

function attXml(text){
    return new DOMParser().parseFromString(text, "application/xml");
}

function attColIndex(ref){
    const letters = String(ref).replace(/\d+/g, "");
    let n = 0;
    for(const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
    return n - 1;
}

async function attReadXlsx(buffer){
    const read = await attUnzip(buffer);

    /* First sheet in workbook order */
    let sheetPath = "xl/worksheets/sheet1.xml";
    const wb = attXml(await read("xl/workbook.xml"));
    const firstSheet = wb.getElementsByTagName("sheet")[0];
    const rid = firstSheet && (firstSheet.getAttribute("r:id") || firstSheet.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id"));
    if(rid){
        const rels = attXml(await read("xl/_rels/workbook.xml.rels")).getElementsByTagName("Relationship");
        for(const rel of rels){
            if(rel.getAttribute("Id") === rid){
                const target = rel.getAttribute("Target").replace(/^\/?xl\//, "").replace(/^\//, "");
                sheetPath = "xl/" + target;
            }
        }
    }

    const shared = [];
    const sst = await read("xl/sharedStrings.xml");
    if(sst){
        for(const si of attXml(sst).getElementsByTagName("si")){
            let text = "";
            for(const t of si.getElementsByTagName("t")) text += t.textContent;
            shared.push(text);
        }
    }

    const sheetXml = await read(sheetPath);
    if(!sheetXml) throw new Error("NO_SHEET");

    const rows = [];
    for(const row of attXml(sheetXml).getElementsByTagName("row")){
        const out = [];
        let next = 0;
        for(const c of row.getElementsByTagName("c")){
            const ref = c.getAttribute("r");
            const idx = ref ? attColIndex(ref) : next;
            next = idx + 1;
            const type = c.getAttribute("t");
            let value = "";
            if(type === "inlineStr"){
                for(const t of c.getElementsByTagName("t")) value += t.textContent;
            }else{
                const v = c.getElementsByTagName("v")[0];
                const raw = v ? v.textContent : "";
                if(type === "s") value = shared[Number(raw)] ?? "";
                else if(type === "str" || type === "e") value = raw;
                else if(type === "b") value = raw === "1" ? "TRUE" : "FALSE";
                else value = raw === "" ? "" : Number(raw);
            }
            out[idx] = value;
        }
        rows.push(out);
    }
    return rows;
}

/* ==========================================
   ROWS → NORMALISED RECORDS
========================================== */

function attMapRows(sheetRows){
    const headerIndex = sheetRows.findIndex(r => r && r.some(v => String(v ?? "").trim().toLowerCase() === "section code"));
    if(headerIndex < 0) throw new Error("MISSING:Section Code");

    const header = sheetRows[headerIndex].map(v => String(v ?? "").trim().toLowerCase().replace(/\s+/g, " "));
    const col = {};
    Object.keys(ATT_COLUMNS).forEach(key => {
        col[key] = header.findIndex(h => ATT_COLUMNS[key].includes(h));
    });

    const missing = [["section", "Section Code"], ["status", "Status"], ["ot", "Approve Ot"]]
        .filter(([key]) => col[key] < 0).map(([, label]) => label);
    if(missing.length) throw new Error("MISSING:" + missing.join(", "));

    const get = (row, key) => col[key] >= 0 ? row[col[key]] : "";
    const records = [];

    for(let i = headerIndex + 1; i < sheetRows.length; i++){
        const row = sheetRows[i];
        if(!row || !row.some(v => String(v ?? "").trim() !== "")) continue;

        const section = String(get(row, "section") ?? "").trim();
        const status = String(get(row, "status") ?? "").trim();
        if(!section && !status) continue;

        const remark = [get(row, "indicator"), get(row, "leave"), get(row, "absent")]
            .map(v => String(v ?? "").trim()).filter(Boolean);

        records.push({
            section,
            store: attStoreNo(section),
            status: status.toUpperCase(),
            pending: attIsPending(status),
            ot: attNum(get(row, "ot")),
            empNo: String(get(row, "empNo") ?? "").trim(),
            name: attTitleCase(String(get(row, "name") ?? "").trim()),
            date: attDate(get(row, "date")),
            firstIn: attTime(get(row, "firstIn")),
            lastOut: attTime(get(row, "lastOut")),
            workHour: attNum(get(row, "workHour")),
            remark: [...new Set(remark)].join(" · "),
            otJust: String(get(row, "otJust") ?? "").trim().toUpperCase()
        });
    }

    if(!records.length) throw new Error("EMPTY");
    records.hasOtJust = col.otJust >= 0;
    return records;
}

/* ==========================================
   STORAGE (per user, on this device)
========================================== */

function attStorageKey(){
    const user = typeof getCurrentUser === "function" ? getCurrentUser() : null;
    return ATT_STORAGE_PREFIX + String(user?.username || "guest").toLowerCase();
}

function attLoadSaved(){
    try{
        const saved = JSON.parse(localStorage.getItem(attStorageKey()) || "null");
        return saved && Array.isArray(saved.rows) ? saved : null;
    }catch(e){ return null; }
}

function attSave(){
    try{
        if(attData) localStorage.setItem(attStorageKey(), JSON.stringify(attData));
        else localStorage.removeItem(attStorageKey());
    }catch(e){ /* quota — the report still works for this visit */ }
}

/* ==========================================
   AGGREGATION
========================================== */

function attSummary(){
    const rows = attData ? attData.rows : [];
    const stores = new Map();
    const otherSections = new Set();

    rows.forEach(r => {
        if(!r.store){ otherSections.add(r.section || "—"); return; }
        let s = stores.get(r.store);
        if(!s){
            s = { store: r.store, sections: new Set(), employees: new Set(), records: 0, pending: 0, verified: 0, ot: 0, pendingOt: 0, pendingRows: [] };
            stores.set(r.store, s);
        }
        s.sections.add(r.section);
        if(r.empNo) s.employees.add(r.empNo);
        s.records++;
        s.ot += r.ot;
        if(r.pending){
            s.pending++;
            s.pendingOt += r.ot;
            s.pendingRows.push(r);
        }else{
            s.verified++;
        }
    });

    const list = [...stores.values()].map(s => ({
        ...s,
        employees: s.employees.size,
        status: s.pending ? "Pending" : "All verified"
    }));

    const dates = rows.map(r => r.date).filter(Boolean).sort((a, b) => attDateKey(a).localeCompare(attDateKey(b)));

    return {
        list,
        otherSections: [...otherSections],
        from: dates[0] || "",
        to: dates[dates.length - 1] || "",
        pending: list.reduce((t, s) => t + s.pending, 0),
        pendingStores: list.filter(s => s.pending).length,
        ot: list.reduce((t, s) => t + s.ot, 0),
        pendingOt: list.reduce((t, s) => t + s.pendingOt, 0)
    };
}

function attPeriod(sum){
    if(!sum.from) return "";
    return sum.from === sum.to ? sum.from : `${sum.from} – ${sum.to}`;
}

/* ==========================================
   RENDER
========================================== */

function renderAttendance(){
    const has = !!(attData && attData.rows.length);

    attEl("attEmpty").hidden = has;
    attEl("attDashboard").hidden = !has;
    attEl("attClear").hidden = !has;
    attEl("attFileMeta").hidden = !has;
    if(!has) return;

    const sum = attSummary();

    attEl("attFileMeta").textContent =
        `${attData.fileName} · ${attData.rows.length} rows` + (attPeriod(sum) ? ` · ${attPeriod(sum)}` : "") +
        (attData.importedAt ? ` · imported ${attData.importedAt}` : "");

    attEl("attKpiStores").textContent = sum.list.length;
    attEl("attKpiStoresFoot").textContent = "Unique Section Code" +
        (sum.otherSections.length ? ` · ${sum.otherSections.join(", ")} excluded` : "");
    attEl("attKpiPending").textContent = sum.pending;
    attEl("attKpiPendingFoot").textContent = `Status P · ${sum.pendingStores} store${sum.pendingStores === 1 ? "" : "s"}`;
    attEl("attKpiOt").textContent = attHrs(sum.ot);
    attEl("attKpiOtFoot").textContent = `Sum of Approve Ot · ${attHrs(sum.pendingOt)} hrs on pending`;

    const totalRecords = sum.list.reduce((t, x) => t + x.records, 0);
    attRenderVerify("attStoreVer", sum.list.length - sum.pendingStores, sum.list.length, "STORE", "STORES");
    attRenderVerify("attRecVer", totalRecords - sum.pending, totalRecords, "RECORD", "RECORDS");

    attEl("attCountAll").textContent = sum.list.length;
    attEl("attCountPending").textContent = sum.pendingStores;
    attEl("attShareAll").disabled = !sum.pendingStores;

    document.querySelectorAll("[data-att-filter]").forEach(btn => {
        const on = btn.getAttribute("data-att-filter") === attFilter;
        btn.classList.toggle("is-active", on);
        btn.setAttribute("aria-pressed", on ? "true" : "false");
    });

    document.querySelectorAll("[data-att-sort]").forEach(th => {
        const on = th.getAttribute("data-att-sort") === attSort.key;
        th.classList.toggle("is-sorted", on);
        th.setAttribute("aria-sort", on ? (attSort.dir > 0 ? "ascending" : "descending") : "none");
    });

    const key = attSort.key;
    const rows = sum.list
        .filter(s => attFilter === "all" || s.pending)
        .sort((a, b) => {
            const x = a[key], y = b[key];
            const diff = typeof x === "number" ? x - y : String(x).localeCompare(String(y));
            return (diff || a.store.localeCompare(b.store)) * attSort.dir;
        });

    attEl("attBody").innerHTML = rows.length ? rows.map(s => {
        const open = s.pending && s.store === attOpenStore;
        return `<tr class="${s.pending ? "is-clickable" : ""}${open ? " is-open" : ""}" data-att-store="${s.pending ? attEsc(s.store) : ""}">
            <td class="att-store">${s.pending
                ? `<button type="button" class="att-store-btn" data-att-store="${attEsc(s.store)}" aria-expanded="${open}" title="${attEsc([...s.sections].join(", "))}">${attEsc(s.store)}</button>`
                : `<span title="${attEsc([...s.sections].join(", "))}">${attEsc(s.store)}</span>`}</td>
            <td class="num">${s.employees}</td>
            <td class="num">${s.records}</td>
            <td class="num att-pending${s.pending ? "" : " is-zero"}">${s.pending}</td>
            <td class="num">${s.verified}</td>
            <td class="num att-ot">${attHrs(s.ot)}</td>
            <td><span class="att-chip ${s.pending ? "is-pending" : "is-ok"}">${s.status}</span></td>
        </tr>`;
    }).join("") : `<tr><td colspan="7" class="att-none">No store with pending verification.</td></tr>`;

    const t = k => rows.reduce((a, s) => a + s[k], 0);
    attEl("attFoot").innerHTML = rows.length ? `<tr>
        <td>${rows.length} store${rows.length === 1 ? "" : "s"}</td>
        <td class="num">${t("employees")}</td>
        <td class="num">${t("records")}</td>
        <td class="num att-pending">${t("pending")}</td>
        <td class="num">${t("verified")}</td>
        <td class="num">${attHrs(t("ot"))}</td>
        <td></td>
    </tr>` : "";

    renderAttendanceDetail(sum);
    renderAttendanceOtJust();
}

function renderAttendanceDetail(sum){
    const store = (sum || attSummary()).list.find(s => s.store === attOpenStore && s.pending);
    const panel = attEl("attDetail");

    if(!store){
        panel.hidden = true;
        return;
    }

    panel.hidden = false;
    attEl("attDetailTitle").textContent = `Store ${store.store} · pending verification`;
    attEl("attDetailSub").textContent = `${store.pending} record${store.pending === 1 ? "" : "s"} pending · ${attHrs(store.pendingOt)} hrs Approve OT`;

    const list = store.pendingRows.slice().sort((a, b) =>
        attDateKey(a.date).localeCompare(attDateKey(b.date)) || a.name.localeCompare(b.name));

    attEl("attDetailBody").innerHTML = list.map(r => `<tr>
        <td>${attEsc(r.empNo)}</td>
        <td class="att-name">${attEsc(r.name)}</td>
        <td>${attEsc(r.date)}</td>
        <td>${attEsc(r.firstIn)}</td>
        <td>${attEsc(r.lastOut)}</td>
        <td class="num">${r.workHour.toFixed(2)}</td>
        <td class="num att-ot">${attHrs(r.ot)}</td>
        <td class="att-remark">${attEsc(r.remark || "—")}</td>
    </tr>`).join("");
}

/* Donut card: 100% only when nothing is pending. */
function attRenderVerify(prefix, done, total, one, many){
    const pending = total - done;
    const pct = total ? (pending ? Math.min(99, Math.round(done / total * 100)) : 100) : 0;
    const donut = attEl(prefix + "Donut");
    donut.style.setProperty("--pct", (total ? done / total * 360 : 0) + "deg");
    donut.classList.toggle("is-complete", total > 0 && !pending);
    donut.closest(".panel")?.classList.toggle("is-complete", total > 0 && !pending);
    attEl(prefix + "Pct").textContent = pct + "%";
    attEl(prefix + "Done").textContent = done;
    attEl(prefix + "Total").textContent = total;
    attEl(prefix + "DoneLabel").textContent = `${done} VERIFIED`;
    attEl(prefix + "PendingLabel").textContent = `${pending} PENDING`;
    const btn = attEl(prefix + "PendingBtn");
    btn.disabled = !pending;
    btn.classList.toggle("has-pending", pending > 0);
    btn.setAttribute("aria-label", `${pending} ${pending === 1 ? one : many} pending${pending ? " – show stores" : ""}`.toLowerCase());
}

function attShowPendingStores(){
    attFilter = "pending";
    renderAttendance();
    document.querySelector(".att-table")?.closest(".panel")?.scrollIntoView({ behavior: "smooth", block: "start" });
}

/* ==========================================
   SHARE (WhatsApp)
========================================== */

function attOpenWhatsApp(text){
    window.open("https://wa.me/?text=" + encodeURIComponent(text), "_blank", "noopener,noreferrer");
}

function attShareStore(){
    const sum = attSummary();
    const store = sum.list.find(s => s.store === attOpenStore);
    if(!store) return;

    const list = store.pendingRows.slice().sort((a, b) => attDateKey(a.date).localeCompare(attDateKey(b.date)));
    const lines = [
        `*Pending Verification – Store ${store.store}*`,
        attPeriod(sum) ? `TMS ${attPeriod(sum)}` : "",
        `${store.pending} record${store.pending === 1 ? "" : "s"} · ${attHrs(store.pendingOt)} hrs Approve OT`,
        ""
    ].filter((l, i) => l || i === 3);

    list.forEach((r, i) => {
        lines.push(`${i + 1}. ${r.empNo} ${r.name}`);
        lines.push(`    ${r.date} · ${r.firstIn || "--:--"}–${r.lastOut || "--:--"} · OT ${attHrs(r.ot)}${r.remark ? " · " + r.remark : ""}`);
    });

    attOpenWhatsApp(lines.join("\n"));
}

/* ==========================================
   OT JUSTIFICATION — Approve Ot with Ot Justification "NO"
========================================== */

function attOtJustRows(){
    if(!attData) return [];
    return attData.rows
        .filter(r => r.store && r.ot > 0 && r.otJust === "NO")
        .sort((a, b) => a.store.localeCompare(b.store) || attDateKey(a.date).localeCompare(attDateKey(b.date)) || a.name.localeCompare(b.name));
}

function renderAttendanceOtJust(){
    const panel = attEl("attOtJust");
    if(!panel || !attData) return;

    const known = attData.hasOtJust !== undefined ? attData.hasOtJust : attData.rows.some(r => "otJust" in r);
    const list = attOtJustRows();
    const hrs = list.reduce((t, r) => t + r.ot, 0);
    const stores = new Set(list.map(r => r.store)).size;

    attEl("attOtJustCount").textContent = list.length;
    attEl("attOtJustCount").classList.toggle("is-zero", !list.length);
    attEl("attOtJustSub").textContent = list.length
        ? `${list.length} record${list.length === 1 ? "" : "s"} · ${stores} store${stores === 1 ? "" : "s"} · ${attHrs(hrs)} hrs Approve OT without justification`
        : "Approve Ot with Ot Justification = NO";
    attEl("attShareOtJust").hidden = !list.length;
    attEl("attOtJustWrap").hidden = !list.length;

    const empty = attEl("attOtJustEmpty");
    empty.hidden = !!list.length;
    empty.innerHTML = known
        ? '<i class="fa-solid fa-circle-check" aria-hidden="true"></i>Every Approve Ot has a justification.'
        : '<i class="fa-solid fa-circle-info" aria-hidden="true"></i>This file has no Ot Justification column. Import the full TMS report to check it.';
    empty.classList.toggle("is-info", !known);

    attEl("attOtJustBody").innerHTML = list.map(r => `<tr>
        <td class="att-store">${attEsc(r.store)}</td>
        <td>${attEsc(r.empNo)}</td>
        <td class="att-name">${attEsc(r.name)}</td>
        <td>${attEsc(r.date)}</td>
        <td>${attEsc(r.firstIn)}</td>
        <td>${attEsc(r.lastOut)}</td>
        <td class="num">${r.workHour.toFixed(2)}</td>
        <td class="num att-ot">${attHrs(r.ot)}</td>
        <td><span class="att-chip ${r.pending ? "is-pending" : "is-ok"}">${r.pending ? "Pending" : "Verified"}</span></td>
    </tr>`).join("");
}

function attShareOtJust(){
    const sum = attSummary();
    const list = attOtJustRows();
    if(!list.length) return;

    const lines = [
        "*OT Justification – NO*",
        attPeriod(sum) ? `TMS ${attPeriod(sum)}` : "",
        `${list.length} record${list.length === 1 ? "" : "s"} · ${attHrs(list.reduce((t, r) => t + r.ot, 0))} hrs Approve OT`,
        ""
    ].filter((l, i) => l || i === 3);

    let store = "";
    list.forEach(r => {
        if(r.store !== store){
            store = r.store;
            lines.push(`*Store ${store}*`);
        }
        lines.push(`• ${r.empNo} ${r.name}`);
        lines.push(`   ${r.date} · ${r.firstIn || "--:--"}–${r.lastOut || "--:--"} · OT ${attHrs(r.ot)}`);
    });

    attOpenWhatsApp(lines.join("\n"));
}

function attShareAll(){
    const sum = attSummary();
    const stores = sum.list.filter(s => s.pending).sort((a, b) => b.pending - a.pending || a.store.localeCompare(b.store));
    if(!stores.length) return;

    const lines = [
        "*Pending Verification – Attendance*",
        attPeriod(sum) ? `TMS ${attPeriod(sum)}` : "",
        `${stores.length} store${stores.length === 1 ? "" : "s"} · ${sum.pending} record${sum.pending === 1 ? "" : "s"} pending`,
        ""
    ].filter((l, i) => l || i === 3);

    stores.forEach((s, i) => lines.push(`${i + 1}. Store ${s.store} – ${s.pending} pending`));

    attOpenWhatsApp(lines.join("\n"));
}

/* ==========================================
   IMPORT
========================================== */

function attErrorText(err){
    const code = String(err && err.message || err);
    if(code.startsWith("MISSING:")) return `This file has no ${code.slice(8)} column. Please import the TMS Employee Attendance Report.`;
    if(code === "OLD_BROWSER") return "This browser cannot read Excel files. Please update Chrome, Edge or Safari.";
    if(code === "EMPTY") return "The file has no attendance rows.";
    return "Could not read this file. Please import the .xlsx file exported from TMS.";
}

async function attImportFile(file){
    if(!file) return;

    if(!/\.xlsx$/i.test(file.name)){
        showError("Please choose an .xlsx file. Old .xls files: open in Excel and Save As .xlsx.");
        return;
    }

    const btn = attEl("attImportBtn");
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i>Reading…';

    try{
        const rows = attMapRows(await attReadXlsx(await file.arrayBuffer()));
        const now = new Date();
        attData = {
            fileName: file.name,
            importedAt: String(now.getDate()).padStart(2, "0") + "/" + String(now.getMonth() + 1).padStart(2, "0") + "/" + now.getFullYear() +
                " " + String(now.getHours()).padStart(2, "0") + ":" + String(now.getMinutes()).padStart(2, "0"),
            hasOtJust: rows.hasOtJust,
            rows
        };
        attOpenStore = "";
        attSave();
        renderAttendance();
        if(typeof showToast === "function") showToast(`${rows.length} rows imported`);
    }catch(err){
        console.error("Attendance import:", err);
        showError(attErrorText(err));
    }finally{
        btn.disabled = false;
        btn.innerHTML = '<i class="fa-solid fa-file-arrow-up" aria-hidden="true"></i>Import Excel';
        attEl("attFile").value = "";
    }
}

async function attClear(){
    if(typeof Swal !== "undefined"){
        const res = await Swal.fire({
            ...(typeof SWAL_BASE === "object" ? SWAL_BASE : {}),
            icon: "question",
            title: "Clear attendance data?",
            text: "The imported report will be removed from this device.",
            showCancelButton: true,
            confirmButtonText: "Clear",
            confirmButtonColor: "#C1121F"
        });
        if(!res.isConfirmed) return;
    }
    attData = null;
    attOpenStore = "";
    attFilter = "all";
    attSave();
    renderAttendance();
}

/* ==========================================
   EVENTS / ENTRY
========================================== */

function attToggleStore(store){
    attOpenStore = attOpenStore === store ? "" : store;
    renderAttendance();
    if(attOpenStore){
        setTimeout(() => attEl("attDetail")?.scrollIntoView({ behavior: "smooth", block: "nearest" }), 30);
    }
}

function initAttendance(){
    if(attBound || !attEl("attImportBtn")) return;
    attBound = true;

    const fileInput = attEl("attFile");
    const drop = attEl("attEmpty");

    attEl("attImportBtn").addEventListener("click", () => fileInput.click());
    fileInput.addEventListener("change", () => attImportFile(fileInput.files[0]));
    attEl("attClear").addEventListener("click", attClear);

    drop.addEventListener("click", () => fileInput.click());
    drop.addEventListener("keydown", e => {
        if(e.key === "Enter" || e.key === " "){ e.preventDefault(); fileInput.click(); }
    });
    ["dragenter", "dragover"].forEach(type => drop.addEventListener(type, e => {
        e.preventDefault();
        drop.classList.add("is-over");
    }));
    ["dragleave", "drop"].forEach(type => drop.addEventListener(type, () => drop.classList.remove("is-over")));
    drop.addEventListener("drop", e => {
        e.preventDefault();
        attImportFile(e.dataTransfer?.files?.[0]);
    });

    document.querySelectorAll("[data-att-filter]").forEach(btn => btn.addEventListener("click", () => {
        attFilter = btn.getAttribute("data-att-filter");
        renderAttendance();
    }));

    document.querySelectorAll("[data-att-sort]").forEach(th => th.querySelector(".th-sort")?.addEventListener("click", () => {
        const key = th.getAttribute("data-att-sort");
        const text = key === "store" || key === "status";
        attSort = attSort.key === key ? { key, dir: -attSort.dir } : { key, dir: text ? 1 : -1 };
        renderAttendance();
    }));

    attEl("attBody").addEventListener("click", e => {
        const row = e.target.closest("[data-att-store]");
        const store = row && row.getAttribute("data-att-store");
        if(store) attToggleStore(store);
    });

    attEl("attDetailClose").addEventListener("click", () => { attOpenStore = ""; renderAttendance(); });
    attEl("attShareStore").addEventListener("click", attShareStore);
    attEl("attShareAll").addEventListener("click", attShareAll);
    attEl("attShareOtJust").addEventListener("click", attShareOtJust);
    attEl("attStoreVerPendingBtn").addEventListener("click", attShowPendingStores);
    attEl("attRecVerPendingBtn").addEventListener("click", attShowPendingStores);
}

function openAttendance(){
    if(typeof showView === "function" && !showView("attendance")) return;
    initAttendance();
    const key = attStorageKey();
    if(attLoadedKey !== key){
        attLoadedKey = key;
        attData = attLoadSaved();
        attOpenStore = "";
    }
    renderAttendance();
}
