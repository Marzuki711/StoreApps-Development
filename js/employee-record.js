/*************************************************
 * STORE APPS
 * employee-record.js (v3.8.1)
 *
 * Employee › Employee Record.
 * Imports the HR "Profile" export (.xlsx) in the browser, shows a preview
 * and saves it to the "Employee Database" sheet (Apps Script actions
 * getEmployeeRecords / saveEmployeeRecords, docs/apps-script/EmployeeRecord.gs).
 *
 * On import:
 *   Position Code = short name (OPS02 → OM, …)
 *   Section Code  = number after the last "-", 4 digits (FM208-735 → 0735)
 *   Superior Name = Employee Name of the Superior No
 *   OM            = Employee Name of the OM above the employee
 *   FM            = FM of the file, else the saved FM, else REPORT PORTAL ADMIN
 * The .xlsx is read with the reader in attendance.js (attReadXlsx).
 *************************************************/

const ER_POSITIONS = {
    OPS02: "OM", OPS66: "SV1", OPS73: "SV2", OPS67: "ASV", OPS68: "CM", OPS08: "SM",
    OPS09: "ASM", OPS15: "PT", OPS52: "FW", OPS71: "FC", OPS62: "SC"
};
const ER_POSITION_ORDER = ["OM", "SV1", "SV2", "ASV", "CM", "SM", "ASM", "PT", "FW", "FC", "SC"];
const ER_DEFAULT_FM = "REPORT PORTAL ADMIN";

const ER_COLUMNS = {
    employeeNo:     ["employee no", "employee id", "emp no"],
    employeeName:   ["employee name", "name"],
    branchCode:     ["branch code"],
    divisionCode:   ["division code"],
    departmentCode: ["department code"],
    sectionCode:    ["section code"],
    positionCode:   ["position code"],
    birthDate:      ["birth date"],
    employeeStatus: ["employee status"],
    dateJoined:     ["date joined"],
    superiorNo:     ["superior no"],
    email:          ["email"],
    mobileNo:       ["mobile no"],
    nationalId:     ["national id"],
    fm:             ["fm"]
};

let erRecords = [];
let erLoaded = false;
let erLoading = false;
let erLastImport = "";
let erQuery = "";
let erPos = "All";
let erPage = 1;
const ER_PAGE_SIZE = 20;
let erPending = null;          /* { fileName, records:[…], isNew:{no:true} } */
let erBound = false;

function erEl(id){ return document.getElementById(id); }

function erEsc(value){
    return String(value ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));
}

function erText(value){ return String(value ?? "").trim(); }

function erPad(value, size){
    const text = erText(value).replace(/\.0$/, "");
    return /^\d+$/.test(text) ? text.padStart(size, "0") : text;
}

/* "FM265-1044" → "1044", "FM208-735" → "0735", "CS-3428" → "3428", "NA" → "NA" */
function erSection(value){
    const raw = erText(value);
    const last = raw.split("-").pop();
    const digits = (last.match(/\d+/) || [""])[0];
    return digits ? digits.slice(-4).padStart(4, "0") : raw;
}

function erPosition(code){
    const key = erText(code).toUpperCase();
    return ER_POSITIONS[key] || key;
}

function erDate(value){
    if(value === "" || value == null) return "";
    if(typeof value === "number" && typeof attDate === "function") return attDate(value);
    return erText(value);
}

/* Numbers lose their leading 0 in Excel: put it back for phone and IC numbers. */
function erMobile(value){
    if(typeof value === "number"){
        const text = String(value);
        return text.startsWith("0") ? text : "0" + text;
    }
    return erText(value);
}

function erNationalId(value){
    if(typeof value === "number") return String(value).padStart(12, "0");
    return erText(value);
}

function erStatusText(status){
    const s = erText(status).toUpperCase();
    if(s === "ACTV" || s === "ACTIVE") return "Active";
    return erText(status);
}

function erUsername(){
    const user = typeof getCurrentUser === "function" ? getCurrentUser() : null;
    return user?.username || "";
}

/* ==========================================
   LOAD SAVED RECORDS
========================================== */

function erLoadErrorText(message){
    if(/invalid action/i.test(message || "")){
        return "Employee Record is not installed on the server yet. Add EmployeeRecord.gs to Apps Script and deploy a new version.";
    }
    return message || "Could not load Employee Record.";
}

async function erLoad(){
    if(erLoading) return;
    erLoading = true;
    erRenderMessage('<i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i> Loading employees…');

    try{
        const res = await callAPI("getEmployeeRecords", { username: erUsername() });
        if(!res || res.status !== true){
            erRenderMessage(erEsc(erLoadErrorText(res?.message)), true);
            return;
        }
        erRecords = (Array.isArray(res.records) ? res.records : [])
            .sort((a, b) => String(a.employeeNo).localeCompare(String(b.employeeNo)));
        erLastImport = res.lastImport || "";
        erLoaded = true;
        erRender();
    }finally{
        erLoading = false;
    }
}

/* ==========================================
   LIST
========================================== */

function erRenderMessage(html, isError){
    const body = erEl("erBody");
    if(body) body.innerHTML = `<tr><td colspan="9" class="er-empty${isError ? " is-error" : ""}">${html}</td></tr>`;
    const count = erEl("erCount");
    if(count) count.textContent = "";
    erRenderPager(0);
}

function erFiltered(){
    const q = erQuery.toLowerCase();
    return erRecords.filter(r =>
        (erPos === "All" || r.position === erPos) &&
        (!q || [r.employeeNo, r.employeeName, r.sectionCode].join(" ").toLowerCase().includes(q))
    );
}

function erRenderChips(){
    const wrap = erEl("erChips");
    if(!wrap) return;
    const present = new Set(erRecords.map(r => r.position).filter(Boolean));
    const list = ["All", ...ER_POSITION_ORDER.filter(p => present.has(p)),
        ...[...present].filter(p => !ER_POSITION_ORDER.includes(p)).sort()];
    if(!list.includes(erPos)) erPos = "All";
    wrap.innerHTML = list.map(p =>
        `<button type="button" class="er-chip${p === erPos ? " is-on" : ""}" data-er-pos="${erEsc(p)}" aria-pressed="${p === erPos}">${erEsc(p)}</button>`
    ).join("");
}

function erRender(){
    const meta = erEl("erMeta");
    if(meta){
        meta.innerHTML = 'Saved in the <strong>Employee Database</strong> sheet' +
            (erLastImport ? ' · last import ' + erEsc(erLastImport) : "");
    }

    const count = (fn) => erRecords.filter(fn).length;
    erEl("erKpiTotal").textContent = erRecords.length.toLocaleString("en-US");
    erEl("erKpiStore").textContent = count(r => erText(r.branchCode).toUpperCase() === "STORE").toLocaleString("en-US");
    erEl("erKpiFw").textContent = count(r => r.position === "FW").toLocaleString("en-US");
    erEl("erKpiSv").textContent = count(r => ["SV1", "SV2", "ASV"].includes(r.position)).toLocaleString("en-US");

    erRenderChips();

    if(!erRecords.length){
        erRenderMessage("No employees yet. Use <strong>Import Excel</strong> to add the employee file.");
        return;
    }

    const all = erFiltered();
    const pages = Math.max(1, Math.ceil(all.length / ER_PAGE_SIZE));
    erPage = Math.min(Math.max(1, erPage), pages);
    const first = (erPage - 1) * ER_PAGE_SIZE;
    const rows = all.slice(first, first + ER_PAGE_SIZE);
    const body = erEl("erBody");

    body.innerHTML = rows.length ? rows.map(r => `
        <tr>
            <td class="er-no">${erEsc(r.employeeNo)}</td>
            <td class="er-name">${erEsc(r.employeeName)}</td>
            <td>${r.position ? `<span class="er-pos">${erEsc(r.position)}</span>` : ""}</td>
            <td>${erEsc(r.branchCode)}</td>
            <td>${erEsc(r.sectionCode)}</td>
            <td class="er-name">${erEsc(r.superiorName) || "—"}</td>
            <td>${erEsc(r.dateJoined)}</td>
            <td>${erEsc(r.birthDate)}</td>
            <td><span class="er-status">${erEsc(erStatusText(r.employeeStatus))}</span></td>
        </tr>`).join("")
        : `<tr><td colspan="9" class="er-empty">No employees match this search.</td></tr>`;

    const fmt = n => n.toLocaleString("en-US");
    const shown = all.length ? `${fmt(first + 1)}–${fmt(first + rows.length)} of ${fmt(all.length)}` : "0";
    erEl("erCount").textContent = all.length === erRecords.length
        ? `${shown} employees`
        : `${shown} employees (filtered from ${fmt(erRecords.length)})`;
    erRenderPager(pages);
}

/* Page buttons: ‹ 1 2 3 … › (first, last and two around the current page). */
function erRenderPager(pages){
    const pager = erEl("erPager");
    if(!pager) return;
    if(pages <= 1){ pager.innerHTML = ""; pager.hidden = true; return; }
    pager.hidden = false;

    const nums = [];
    for(let p = 1; p <= pages; p++){
        if(p === 1 || p === pages || Math.abs(p - erPage) <= 1) nums.push(p);
        else if(nums[nums.length - 1] !== "…") nums.push("…");
    }

    const btn = (label, page, opts = {}) =>
        `<button type="button" class="er-page-btn${opts.on ? " is-on" : ""}" data-er-page="${page}"${opts.disabled ? " disabled" : ""}` +
        `${opts.on ? ' aria-current="page"' : ""} aria-label="${opts.aria || "Page " + page}">${label}</button>`;

    pager.innerHTML =
        btn('<i class="fa-solid fa-chevron-left" aria-hidden="true"></i>', erPage - 1, { disabled: erPage === 1, aria: "Previous page" }) +
        nums.map(p => p === "…" ? '<span class="er-page-gap" aria-hidden="true">…</span>' : btn(p, p, { on: p === erPage })).join("") +
        btn('<i class="fa-solid fa-chevron-right" aria-hidden="true"></i>', erPage + 1, { disabled: erPage === pages, aria: "Next page" });
}

/* ==========================================
   IMPORT → PREVIEW RECORDS
========================================== */

function erBuildRecords(sheetRows){
    const headerIndex = sheetRows.findIndex(r => r && r.some(v => ER_COLUMNS.employeeNo.includes(erText(v).toLowerCase())));
    if(headerIndex < 0) throw new Error("MISSING:Employee No");

    const header = sheetRows[headerIndex].map(v => erText(v).toLowerCase().replace(/\s+/g, " "));
    const col = {};
    Object.keys(ER_COLUMNS).forEach(key => { col[key] = header.findIndex(h => ER_COLUMNS[key].includes(h)); });

    const missing = [["employeeName", "Employee Name"], ["positionCode", "Position Code"], ["superiorNo", "Superior No"], ["sectionCode", "Section Code"]]
        .filter(([key]) => col[key] < 0).map(([, label]) => label);
    if(missing.length) throw new Error("MISSING:" + missing.join(", "));

    const get = (row, key) => col[key] >= 0 ? row[col[key]] : "";
    const records = [];
    const seen = new Set();

    for(let i = headerIndex + 1; i < sheetRows.length; i++){
        const row = sheetRows[i];
        if(!row) continue;
        const no = erPad(get(row, "employeeNo"), 8);
        if(!no || seen.has(no)) continue;
        seen.add(no);

        const positionCode = erText(get(row, "positionCode")).toUpperCase();
        records.push({
            sectionCode:    erSection(get(row, "sectionCode")),
            employeeNo:     no,
            employeeName:   erText(get(row, "employeeName")),
            position:       erPosition(positionCode),
            om:             "",
            fm:             erText(get(row, "fm")),
            branchCode:     erText(get(row, "branchCode")),
            divisionCode:   erText(get(row, "divisionCode")),
            departmentCode: erText(get(row, "departmentCode")),
            positionCode:   erPosition(positionCode),   /* saved in "Position Code": OPS02 → OM */
            superiorNo:     erPad(get(row, "superiorNo"), 8),
            superiorName:   "",
            birthDate:      erDate(get(row, "birthDate")),
            employeeStatus: erText(get(row, "employeeStatus")),
            dateJoined:     erDate(get(row, "dateJoined")),
            email:          erText(get(row, "email")),
            mobileNo:       erMobile(get(row, "mobileNo")),
            nationalId:     erNationalId(get(row, "nationalId"))
        });
    }

    if(!records.length) throw new Error("EMPTY");

    /* Look-ups: the file first, then what is already saved. */
    const fileByNo = new Map(records.map(r => [r.employeeNo, r]));
    const savedByNo = new Map(erRecords.map(r => [erPad(r.employeeNo, 8), r]));
    const find = no => fileByNo.get(no) || savedByNo.get(no) || null;

    const fileOms = records.filter(r => r.position === "OM");
    const onlyOm = fileOms.length === 1 ? fileOms[0].employeeName : "";

    records.forEach(r => {
        r.superiorName = find(r.superiorNo)?.employeeName || "";

        if(r.position !== "OM"){
            let cur = r, om = "";
            const visited = new Set([r.employeeNo]);
            for(let step = 0; step < 20; step++){
                const sup = find(cur.superiorNo);
                if(!sup || visited.has(sup.employeeNo)) break;
                visited.add(sup.employeeNo);
                if(sup.position === "OM"){ om = sup.employeeName; break; }
                cur = sup;
            }
            r.om = om || onlyOm;
        }

        if(!r.fm) r.fm = erText(savedByNo.get(r.employeeNo)?.fm) || ER_DEFAULT_FM;
    });

    return records;
}

function erImportErrorText(err){
    const msg = String(err?.message || err || "");
    if(msg.startsWith("MISSING:")) return "This file is missing: " + msg.slice(8) + ". Please import the employee Profile file.";
    if(msg === "EMPTY") return "No employees were found in this file.";
    if(msg === "OLD_BROWSER") return "This browser cannot read .xlsx files. Please update the browser.";
    return "Could not read this file. Please import the employee Profile .xlsx file.";
}

async function erImportFile(file){
    if(!file) return;
    if(!/\.xlsx$/i.test(file.name)){
        showError("Please choose an .xlsx file. Old .xls files: open in Excel and Save As .xlsx.");
        return;
    }
    if(!erLoaded){
        showError("Employee Record is still loading or could not be loaded. Please try again.");
        return;
    }

    const btn = erEl("erImportBtn");
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i>Reading…';

    try{
        const records = erBuildRecords(await attReadXlsx(await file.arrayBuffer()));
        const saved = new Set(erRecords.map(r => erPad(r.employeeNo, 8)));
        erPending = { fileName: file.name, records, saved };
        erOpenPreview();
    }catch(err){
        console.error("Employee Record import:", err);
        showError(erImportErrorText(err));
    }finally{
        btn.disabled = false;
        btn.innerHTML = '<i class="fa-solid fa-file-arrow-up" aria-hidden="true"></i>Import Excel';
        erEl("erFile").value = "";
    }
}

/* ==========================================
   PREVIEW MODAL
========================================== */

function erOpenPreview(){
    const modal = erEl("erModal");
    if(!modal || !erPending) return;
    if(modal.parentElement !== document.body) document.body.appendChild(modal);

    const { records, saved, fileName } = erPending;
    const fileNos = new Set(records.map(r => r.employeeNo));
    const added = records.filter(r => !saved.has(r.employeeNo)).length;

    erEl("erModalFile").textContent = fileName;
    erEl("erSumNew").textContent = added.toLocaleString("en-US");
    erEl("erSumReplace").textContent = (records.length - added).toLocaleString("en-US");
    erEl("erSumKeep").textContent = [...saved].filter(no => !fileNos.has(no)).length.toLocaleString("en-US");

    erEl("erPreviewBody").innerHTML = records.map(r => {
        const isNew = !saved.has(r.employeeNo);
        return `<tr>
            <td class="er-no">${erEsc(r.employeeNo)}</td>
            <td>${erEsc(r.employeeName)}</td>
            <td>${erEsc(r.position)}</td>
            <td>${erEsc(r.sectionCode)}</td>
            <td>${erEsc(r.superiorName) || "—"}</td>
            <td>${erEsc(r.om) || "—"}</td>
            <td class="er-muted">${erEsc(r.fm)}</td>
            <td><span class="er-result ${isNew ? "is-new" : "is-replace"}">${isNew ? "New" : "Replace"}</span></td>
        </tr>`;
    }).join("");

    const save = erEl("erSave");
    save.disabled = false;
    save.textContent = "Save to Employee Database";

    modal.hidden = false;
    document.body.classList.add("er-modal-open");
    setTimeout(() => erEl("erModalClose")?.focus(), 30);
}

function erClose(){
    const modal = erEl("erModal");
    if(!modal || modal.hidden) return;
    modal.hidden = true;
    document.body.classList.remove("er-modal-open");
    erPending = null;
}

async function erSave(){
    if(!erPending) return;
    const save = erEl("erSave");
    save.disabled = true;
    save.innerHTML = '<i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i> Saving…';

    const res = await callAPI("saveEmployeeRecords", {
        username: erUsername(),
        fileName: erPending.fileName,
        records: erPending.records
    });

    if(!res || res.status !== true){
        save.disabled = false;
        save.textContent = "Save to Employee Database";
        showError(erLoadErrorText(res?.message) || "Could not save. Please try again.");
        return;
    }

    erClose();
    if(typeof showToast === "function"){
        showToast(`${Number(res.added || 0)} added · ${Number(res.replaced || 0)} replaced`);
    }
    await erLoad();
}

/* ==========================================
   OPEN / BIND
========================================== */

function initEmployeeRecord(){
    if(erBound || !erEl("erImportBtn")) return;
    erBound = true;

    const file = erEl("erFile");
    erEl("erImportBtn").addEventListener("click", () => file.click());

    const infoBtn = erEl("erInfoBtn"), infoPop = erEl("erInfoPop");
    const setInfo = open => { infoPop.hidden = !open; infoBtn.setAttribute("aria-expanded", String(open)); };
    infoBtn.addEventListener("click", e => { e.stopPropagation(); setInfo(infoPop.hidden); });
    document.addEventListener("click", e => { if(!infoPop.hidden && !e.target.closest(".er-info")) setInfo(false); });
    document.addEventListener("keydown", e => { if(e.key === "Escape" && !infoPop.hidden){ setInfo(false); infoBtn.focus(); } });
    file.addEventListener("change", () => erImportFile(file.files[0]));

    erEl("erSearch").addEventListener("input", e => { erQuery = e.target.value.trim(); erPage = 1; if(erLoaded) erRender(); });
    erEl("erChips").addEventListener("click", e => {
        const chip = e.target.closest("[data-er-pos]");
        if(!chip) return;
        erPos = chip.getAttribute("data-er-pos");
        erPage = 1;
        erRender();
    });

    erEl("erPager").addEventListener("click", e => {
        const b = e.target.closest("[data-er-page]");
        if(!b || b.disabled) return;
        erPage = Number(b.getAttribute("data-er-page"));
        erRender();
        erEl("erPager").querySelector(".is-on")?.focus();
        document.querySelector(".er-panel")?.scrollIntoView({ block: "start", behavior: "smooth" });
    });

    erEl("erModalClose").addEventListener("click", erClose);
    erEl("erCancel").addEventListener("click", erClose);
    erEl("erSave").addEventListener("click", erSave);
    document.addEventListener("keydown", e => {
        if(e.key === "Escape" && !erEl("erModal")?.hidden) erClose();
    });
}

function openEmployeeRecord(){
    if(typeof showView === "function" && !showView("employee-record")) return;
    initEmployeeRecord();
    erLoad();
}

if(typeof module !== "undefined" && module.exports){
    module.exports = { erSection, erPosition, erPad, erBuildRecords, erMobile, erNationalId,
        _setSaved: list => { erRecords = list; } };
}
