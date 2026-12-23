/*************************************************
 * STORE APPS
 * psa-report.js (v3.6)
 *
 * Dashboard › Total Sales Status Information (PSA)
 * - Store list: Store, Store Name, APSD Budget, APSD Sales, APSD Customer
 *   (month to date through the dashboard date).
 * - Click a store: daily sales by category for the whole month
 *   (1–16 and 17–end), like the PSA report: 1-Services … 8-Alcoholic,
 *   Tot. Sales and Tot. Cust per day, with a Total column.
 * - "Exclude Services": the 1-Services row is hidden and every sales
 *   figure (Tot. Sales, Total, MTD, APSD) leaves Services out.
 *
 * Data: the Daily Sales lists the dashboard already loads for the
 * month (home-dashboard.js › homeLoadMtdStorePerformance calls
 * psaSetData). Tot. Sales = the sum of the 8 categories.
 *************************************************/

const PSA_CATEGORIES = [
    ["services", "1-Services"],
    ["food", "2-Food"],
    ["beverage", "3-Beverage"],
    ["generalMerchandise", "4-General Merchandise"],
    ["tobacco", "5-Tobacco/Alcoholic"],
    ["supply", "6-Supply"],
    ["foodService", "7-Food Service"],
    ["alcoholic", "8-Alcoholic"]
];

const PSA_WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const PSA_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

let psaState = { selected: "", monthStart: "", stores: [], byStore: new Map(), q: "", excl: false, open: "" };

function psaEl(id){ return document.getElementById(id); }

function psaEsc(value){
    return String(value ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));
}

function psaNum(value){
    const n = parseFloat(String(value ?? "").replace(/,/g, ""));
    return isFinite(n) ? n : 0;
}

function psaMoney(n){
    return (Number(n) || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function psaWhole(n){
    return Math.round(Number(n) || 0).toLocaleString("en-US");
}

function psaKey(value){
    const digits = String(value || "").replace(/\D/g, "");
    return digits ? digits.padStart(4, "0") : "";
}

function psaDmy(iso){
    const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return m ? `${m[3]}/${m[2]}/${m[1]}` : "—";
}

/* Sales of one day for one store (sum of the categories, Services left out when excluded). */
function psaDaySales(day){
    if(!day) return 0;
    return PSA_CATEGORIES.reduce((t, [key]) => t + (psaState.excl && key === "services" ? 0 : (day[key] || 0)), 0);
}

/* ==========================================
   DATA (called by home-dashboard.js)
========================================== */

function psaSetData(responses, dates, stores, selectedDate){
    const byStore = new Map();

    (responses || []).forEach((response, i) => {
        const date = dates[i];
        if(!date || !response || !response.status || !Array.isArray(response.rows)) return;
        response.rows.forEach(row => {
            const key = psaKey(row.storeNo);
            if(!key) return;
            if(!byStore.has(key)) byStore.set(key, new Map());
            const days = byStore.get(key);
            const day = days.get(date) || { cust: 0 };
            PSA_CATEGORIES.forEach(([field]) => { day[field] = (day[field] || 0) + psaNum(row[field]); });
            day.cust += psaNum(row.totalCustomer);
            days.set(date, day);
        });
    });

    psaState.byStore = byStore;
    psaState.selected = selectedDate;
    psaState.monthStart = dates[0] || "";
    psaState.stores = (stores || []).slice().sort((a, b) => psaKey(a.storeNo).localeCompare(psaKey(b.storeNo)));

    psaBind();
    const section = psaEl("homeDsrSection");
    if(section) section.hidden = !psaState.stores.length;
    psaRenderList();
    if(psaState.open) psaRenderReport();
}

function psaHide(){
    const section = psaEl("homeDsrSection");
    if(section) section.hidden = true;
    psaClose();
}

/* MTD figures of one store, through the dashboard date. */
function psaMetrics(store){
    const key = psaKey(store.storeNo);
    const days = psaState.byStore.get(key) || new Map();
    let sales = 0, cust = 0;
    days.forEach((day, date) => {
        if(date > psaState.selected) return;
        sales += psaDaySales(day);
        cust += day.cust || 0;
    });

    const opening = typeof storeOpeningISO === "function" ? storeOpeningISO(store) : "";
    const start = opening && opening > psaState.monthStart ? opening : psaState.monthStart;
    const activeDays = typeof homeCalendarDaysInclusive === "function"
        ? homeCalendarDaysInclusive(start, psaState.selected)
        : 0;

    return {
        key,
        sales, cust, activeDays,
        apsdSales: activeDays > 0 ? sales / activeDays : 0,
        apsdCust: activeDays > 0 ? cust / activeDays : 0,
        budget: psaNum(store.budgetSales)
    };
}

/* ==========================================
   STORE LIST
========================================== */

function psaRenderList(){
    const body = psaEl("homeDsrBody");
    if(!body) return;

    const q = psaState.q.trim().toLowerCase();
    const list = psaState.stores.filter(s => !q || `${s.storeNo} ${s.storeName}`.toLowerCase().includes(q));

    psaEl("homeDsrSub").textContent = `MTD THROUGH ${psaDmy(psaState.selected)} · Click a store to see its daily sales by category`;
    psaEl("homeDsrCount").textContent = `${list.length} STORE${list.length === 1 ? "" : "S"}`;
    psaEl("homeDsrSalesHead").textContent = psaState.excl ? "APSD Sales (excl. Services)" : "APSD Sales";
    psaEl("homeDsrExclServices").checked = psaState.excl;

    if(!list.length){
        body.innerHTML = '<tr><td colspan="5" class="dsr-empty">No stores match this search.</td></tr>';
        psaEl("homeDsrFoot").innerHTML = "";
        return;
    }

    let tBudget = 0, tSales = 0, tCust = 0;
    body.innerHTML = list.map(store => {
        const m = psaMetrics(store);
        tBudget += m.budget; tSales += m.apsdSales; tCust += m.apsdCust;
        const tone = psaState.excl || !m.budget ? "" : (m.apsdSales >= m.budget ? " is-good" : " is-bad");
        return `<tr class="dsr-row" data-psa-store="${psaEsc(m.key)}">
            <td><button type="button" class="dsr-store" data-psa-store="${psaEsc(m.key)}" aria-label="Open daily sales report for store ${psaEsc(store.storeNo)}">${psaEsc(m.key || store.storeNo)}</button></td>
            <td>${psaEsc(store.storeName)}</td>
            <td class="num">${psaMoney(m.budget)}</td>
            <td class="num dsr-sales${tone}">${psaMoney(m.apsdSales)}</td>
            <td class="num">${psaWhole(m.apsdCust)}</td>
        </tr>`;
    }).join("");

    psaEl("homeDsrFoot").innerHTML = `<tr>
        <td>${list.length} STORE${list.length === 1 ? "" : "S"}</td>
        <td>Total</td>
        <td class="num">${psaMoney(tBudget)}</td>
        <td class="num">${psaMoney(tSales)}</td>
        <td class="num">${psaWhole(tCust)}</td>
    </tr>`;
}

/* ==========================================
   STORE REPORT (modal)
========================================== */

function psaOpen(key){
    const store = psaState.stores.find(s => psaKey(s.storeNo) === key);
    if(!store) return;
    psaState.open = key;
    psaRenderReport();
    const modal = psaEl("homeDsrModal");
    modal.hidden = false;
    document.body.classList.add("dsr-open");
    setTimeout(() => psaEl("homeDsrClose")?.focus(), 30);
}

function psaClose(){
    const modal = psaEl("homeDsrModal");
    if(!modal || modal.hidden) { psaState.open = ""; return; }
    const key = psaState.open;
    modal.hidden = true;
    psaState.open = "";
    document.body.classList.remove("dsr-open");
    document.querySelector(`.dsr-store[data-psa-store="${CSS.escape(key)}"]`)?.focus();
}

function psaRenderReport(){
    const store = psaState.stores.find(s => psaKey(s.storeNo) === psaState.open);
    if(!store) return;

    const m = psaMetrics(store);
    const [y, mo] = psaState.selected.split("-").map(Number);
    const daysInMonth = new Date(y, mo, 0).getDate();
    const days = psaState.byStore.get(m.key) || new Map();
    const excl = psaState.excl;
    const note = excl ? " (excl. Services)" : "";

    psaEl("homeDsrTitle").textContent = `${m.key || store.storeNo} · ${store.storeName || ""}`;
    psaEl("homeDsrPeriod").textContent = `${PSA_MONTHS[mo - 1]} ${y} · through ${psaDmy(psaState.selected)}`;
    psaEl("homeDsrKpiSalesLabel").textContent = "MTD Sales" + note;
    psaEl("homeDsrKpiApsdLabel").textContent = "APSD Sales" + note;
    psaEl("homeDsrKpiSales").textContent = psaMoney(m.sales);
    psaEl("homeDsrKpiCust").textContent = psaWhole(m.cust);
    psaEl("homeDsrKpiApsd").textContent = psaMoney(m.apsdSales);
    psaEl("homeDsrKpiApsdCust").textContent = psaWhole(m.apsdCust);
    psaEl("homeDsrExclServices2").checked = excl;

    const iso = d => `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    const cats = PSA_CATEGORIES.filter(([key]) => !(excl && key === "services"));

    const half = (from, to) => {
        const list = [];
        for(let d = from; d <= to; d++) list.push(d);
        const future = d => iso(d) > psaState.selected;
        const dayOf = d => future(d) ? null : days.get(iso(d));
        const cell = (n, d, fmt) => `<td class="num${future(d) ? " is-future" : ""}">${fmt(n)}</td>`;

        const head = `<tr><th scope="col" class="dsr-label">Date</th>${list.map(d =>
            `<th scope="col" class="num">${d} ${PSA_WEEKDAYS[new Date(y, mo - 1, d).getDay()]}</th>`).join("")}<th scope="col" class="num dsr-total">Total</th></tr>`;

        const catRows = cats.map(([key, label]) => {
            const vals = list.map(d => dayOf(d)?.[key] || 0);
            return `<tr><th scope="row" class="dsr-label">${label}</th>${vals.map((n, i) => cell(n, list[i], psaMoney)).join("")}<td class="num dsr-total">${psaMoney(vals.reduce((t, n) => t + n, 0))}</td></tr>`;
        }).join("");

        const sales = list.map(d => psaDaySales(dayOf(d)));
        const cust = list.map(d => dayOf(d)?.cust || 0);
        const salesRow = `<tr class="dsr-sum dsr-sum-first"><th scope="row" class="dsr-label">Tot. Sales${note}</th>${sales.map((n, i) => cell(n, list[i], psaMoney)).join("")}<td class="num dsr-total">${psaMoney(sales.reduce((t, n) => t + n, 0))}</td></tr>`;
        const custRow = `<tr class="dsr-sum"><th scope="row" class="dsr-label">Tot. Cust</th>${cust.map((n, i) => cell(n, list[i], psaWhole)).join("")}<td class="num dsr-total">${psaWhole(cust.reduce((t, n) => t + n, 0))}</td></tr>`;

        return `<div class="dsr-half">
            <h4>${from} – ${to} ${PSA_MONTHS[mo - 1]} ${y}</h4>
            <div class="dsr-scroll"><table class="dsr-grid"><thead>${head}</thead><tbody>${catRows}${salesRow}${custRow}</tbody></table></div>
        </div>`;
    };

    psaEl("homeDsrHalves").innerHTML = half(1, 16) + half(17, daysInMonth);
}

/* ==========================================
   EVENTS
========================================== */

function psaSetExcl(value){
    psaState.excl = !!value;
    psaRenderList();
    if(psaState.open) psaRenderReport();
}

function psaBind(){
    /* The Dashboard component is loaded again on each visit: bind once per section element. */
    const section = psaEl("homeDsrSection");
    if(!section || section.dataset.psaBound) return;
    section.dataset.psaBound = "1";
    psaState.open = "";
    psaState.q = "";
    document.body.classList.remove("dsr-open");

    psaEl("homeDsrSearch").addEventListener("input", e => { psaState.q = e.target.value; psaRenderList(); });
    psaEl("homeDsrExclServices").addEventListener("change", e => psaSetExcl(e.target.checked));
    psaEl("homeDsrExclServices2").addEventListener("change", e => psaSetExcl(e.target.checked));

    psaEl("homeDsrBody").addEventListener("click", e => {
        const row = e.target.closest("[data-psa-store]");
        if(row) psaOpen(row.getAttribute("data-psa-store"));
    });

    /* The page container can trap a fixed overlay: move the report to <body>,
       replacing the one left there by an earlier visit. */
    const modal = section.parentElement.querySelector("#homeDsrModal") || psaEl("homeDsrModal");
    document.querySelectorAll("body > #homeDsrModal").forEach(m => { if(m !== modal) m.remove(); });
    document.body.appendChild(modal);
    psaEl("homeDsrClose").addEventListener("click", psaClose);
    modal.addEventListener("click", e => { if(e.target === modal) psaClose(); });
    modal.addEventListener("keydown", e => { if(e.key === "Escape") psaClose(); });

    psaEl("homeDsrPrint").addEventListener("click", () => {
        /* Margin 0 drops the browser's own header and footer (title, date, URL);
           the page padding is put back on the report itself. */
        const page = document.createElement("style");
        page.id = "dsrPrintPage";
        page.textContent = "@page{ size:A4 landscape; margin:0; } @media print{ body.dsr-printing #homeDsrModal{ padding:10mm 10mm 8mm !important; } }";
        document.head.appendChild(page);
        document.body.classList.add("dsr-printing");
        const done = () => { document.body.classList.remove("dsr-printing"); page.remove(); window.removeEventListener("afterprint", done); };
        window.addEventListener("afterprint", done);
        window.print();
        setTimeout(done, 1500);
    });
}
