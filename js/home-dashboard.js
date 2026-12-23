/* DASHBOARD UI LOCK — ONLY REQUESTED VISUAL FIXES */
/*
 * Store Apps - Home Sales Dashboard
 * ============================================================
 * DASHBOARD UI LOCK
 * Data/API logic only. Do not change Dashboard layout/design.
 * ============================================================
 */

let homeSalesDate = "";
let homeSalesStores = [];
/* Open stores with no Daily Sales on the selected date (Pending list). */
let homePendingList = [];
let homeSalesDashboardInitialized = false;
/* Guards against an older, slower response overwriting a newer date. */
let homeLoadToken = 0;

function homeCurrentUser(){
    try{
        if(typeof getCurrentUser === "function"){
            return getCurrentUser() || {};
        }
    }catch(e){}

    try{
        if(typeof currentUser !== "undefined" && currentUser){
            return currentUser;
        }
    }catch(e){}

    try{
        return JSON.parse(sessionStorage.getItem("currentUser") || "{}");
    }catch(e){
        return {};
    }
}

function homeYesterdayISO(){
    const d = new Date();
    d.setDate(d.getDate() - 1);

    return [
        d.getFullYear(),
        String(d.getMonth()+1).padStart(2,"0"),
        String(d.getDate()).padStart(2,"0")
    ].join("-");
}

function homePreviousWeekISO(iso){
    const parts = String(iso || "").split("-").map(Number);
    if(parts.length !== 3 || parts.some(Number.isNaN)) return "";

    const d = new Date(parts[0], parts[1] - 1, parts[2]);
    d.setDate(d.getDate() - 7);

    return [
        d.getFullYear(),
        String(d.getMonth()+1).padStart(2,"0"),
        String(d.getDate()).padStart(2,"0")
    ].join("-");
}

function homeWeeklyDates(endISO){
    const parts = String(endISO || "").split("-").map(Number);
    if(parts.length !== 3 || parts.some(Number.isNaN)) return [];

    const end = new Date(parts[0], parts[1] - 1, parts[2]);
    const dates = [];

    for(let i = 6; i >= 0; i--){
        const d = new Date(end);
        d.setDate(end.getDate() - i);
        dates.push([
            d.getFullYear(),
            String(d.getMonth()+1).padStart(2,"0"),
            String(d.getDate()).padStart(2,"0")
        ].join("-"));
    }

    return dates;
}

function homeWeeklyApsdFromResponses(responses,totalStores,dates,stores){
    const storeCount = Number(totalStores) || 0;
    if(!storeCount) return { sales:0, customer:0 };

    let sales = 0;
    let customer = 0;

    (Array.isArray(responses) ? responses : []).forEach(response => {
        const rows =
            response && response.status && Array.isArray(response.rows)
                ? response.rows
                : [];

        rows.forEach(row => {
            sales +=
                Number(String(row.totalMerchandiseSales ?? "").replace(/,/g,"")) || 0;
            customer +=
                Number(String(row.totalCustomer ?? "").replace(/,/g,"")) || 0;
        });
    });

    // APSD is based on every store that was OPEN on each day of the period.
    // A store that has not submitted contributes zero for that day; a store
    // before its Opening Date is not counted at all.
    const denominator =
        Array.isArray(dates) && Array.isArray(stores) && typeof storeOpenDays === "function"
            ? storeOpenDays(stores, dates)
            : storeCount * 7;

    if(!denominator) return { sales:0, customer:0 };

    return {
        sales: sales / denominator,
        customer: customer / denominator
    };
}

function homeShortDate(iso){
    const p = String(iso || "").split("-").map(Number);
    if(p.length !== 3 || p.some(Number.isNaN)) return "—";
    return new Date(p[0], p[1]-1, p[2]).toLocaleDateString("en-GB",{ day:"numeric", month:"short" });
}

function homeSetWeeklyApsdPeriod(id,startISO,endISO){
    homeSetText(
        id,
        homeShortDate(startISO) + " – " + homeShortDate(endISO)
    );
}

function homeSetWeeklyApsdChange(id,current,previous){
    homeSetWowChange(id,current,previous);
}

function homeSetWowChange(id, current, previous){
    const el = document.getElementById(id);
    if(!el) return;

    const now = Number(current) || 0;
    const old = Number(previous) || 0;
    const pct = old !== 0 ? ((now - old) / Math.abs(old)) * 100 : (now > 0 ? 100 : 0);
    const direction = pct > 0.004 ? "up" : pct < -0.004 ? "down" : "flat";

    el.className = "sa-wow-change is-" + direction;
    el.innerHTML =
        (direction === "up"
            ? '<i class="fa-solid fa-arrow-trend-up"></i>'
            : direction === "down"
                ? '<i class="fa-solid fa-arrow-trend-down"></i>'
                : '<i class="fa-solid fa-minus"></i>') +
        '<strong>' + Math.abs(pct).toFixed(2) + '%</strong>';
}


/* DASHBOARD DATE FORMAT LOCK — only display/input conversion */
function homeISOToDDMMYYYY(iso){
    const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return m ? `${m[3]}/${m[2]}/${m[1]}` : String(iso || "");
}

function homeDDMMYYYYToISO(value){
    const m = String(value || "").trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    if(!m) return "";

    const day = Number(m[1]);
    const month = Number(m[2]);
    const year = Number(m[3]);
    const d = new Date(year, month - 1, day);

    if(
        d.getFullYear() !== year ||
        d.getMonth() !== month - 1 ||
        d.getDate() !== day
    ){
        return "";
    }

    return `${year}-${String(month).padStart(2,"0")}-${String(day).padStart(2,"0")}`;
}

function homeSetDashboardDatePicker(iso){
    const picker = document.getElementById("homeSalesDatePicker");
    if(picker) picker.value = iso || "";
}

function homeGetDashboardSelectedISO(){
    const input = document.getElementById("homeSalesDate");
    if(!input) return homeSalesDate || homeYesterdayISO();

    const iso = homeDDMMYYYYToISO(input.value);
    return iso || homeSalesDate || homeYesterdayISO();
}

function homeOpenDashboardDatePicker(){
    const picker = document.getElementById("homeSalesDatePicker");
    if(!picker) return;

    homeSetDashboardDatePicker(homeGetDashboardSelectedISO());

    try{
        if(typeof picker.showPicker === "function"){
            picker.showPicker();
        }else{
            picker.click();
        }
    }catch(e){
        picker.click();
    }
}

function homeMoney(value){
    const n = Number(String(value ?? "").replace(/,/g,"")) || 0;

    return n.toLocaleString("en-MY",{
        minimumFractionDigits:2,
        maximumFractionDigits:2
    });
}

function homeNumber(value){
    const n = Number(String(value ?? "").replace(/,/g,"")) || 0;

    return n.toLocaleString("en-MY",{
        maximumFractionDigits:0
    });
}

function homePercent(value){
    const n = Number(value) || 0;
    return n.toFixed(2) + "%";
}

function homeDisplayDate(iso){
    if(!iso) return "—";

    const parts = String(iso).split("-");
    if(parts.length !== 3) return iso;

    const d = new Date(
        Number(parts[0]),
        Number(parts[1])-1,
        Number(parts[2])
    );

    return d.toLocaleDateString("en-GB",{
        day:"2-digit",
        month:"long",
        year:"numeric"
    });
}

function homeSetText(id,value){
    const el = document.getElementById(id);

    if(el && value !== undefined && value !== null){
        el.textContent = value;
    }
}

function homeSetLoading(show){
    /* Non-blocking: dims the figures and spins the refresh icon.
       (The full-screen overlay is reserved for database writes.) */
    const content = document.getElementById("homeSalesDashboard");
    const refresh = document.getElementById("homeRefreshSales");

    if(content){
        content.classList.toggle("is-loading", !!show);
        content.setAttribute("aria-busy", show ? "true" : "false");
    }

    if(refresh){
        refresh.classList.toggle("is-spinning", !!show);
        refresh.disabled = !!show;
    }
}

function homeEscape(value){
    return String(value ?? "").replace(/[&<>"']/g, c => ({
        "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#039;"
    }[c]));
}

function homeTitleCase(name){
    const value = String(name || "").trim();
    /* Names stored in CAPITALS read as shouting in a greeting. */
    if(value && value === value.toUpperCase()){
        return value.toLowerCase().replace(/(^|[\s'\-\/])([a-z])/g, (m,p,c)=>p+c.toUpperCase());
    }
    return value;
}

function homeUpdatePendingButton(count){
    const button = document.getElementById("homePendingButton");
    if(!button) return;
    button.disabled = !count;
    button.classList.toggle("has-pending", !!count);
}

/* Click on "PENDING": list the stores that have not submitted. */
async function homeShowPendingStores(){
    const list = Array.isArray(homePendingList) ? homePendingList : [];
    if(!list.length || typeof Swal === "undefined") return;

    const date = homeDisplayDate(homeSalesDate);
    const rows = list.map((store,i) => `
        <tr>
            <td class="pending-no">${i + 1}</td>
            <td><strong>${homeEscape(homeStoreKey(store.storeNo) || store.storeNo)}</strong></td>
            <td>${homeEscape(store.storeName || "-")}</td>
            <td>${homeEscape(store.personInCharge || "-")}</td>
        </tr>`).join("");

    const result = await Swal.fire({
        title: `${list.length} store${list.length === 1 ? "" : "s"} not submitted`,
        html: `
            <p class="pending-date">${homeEscape(date)}</p>
            <div class="pending-table-wrap">
                <table class="pending-table">
                    <thead><tr><th>#</th><th>Store No</th><th>Store Name</th><th>Person In Charge</th></tr></thead>
                    <tbody>${rows}</tbody>
                </table>
            </div>`,
        customClass: { popup: "pending-popup" },
        width: 640,
        showCancelButton: true,
        reverseButtons: true,
        confirmButtonText: '<i class="fa-solid fa-share-nodes"></i> Share list',
        cancelButtonText: "Close",
        confirmButtonColor: "#0B7A3B",
        cancelButtonColor: "#64748B"
    });

    if(!result.isConfirmed) return;

    const text = [
        `*Store Not Submitted — ${date}*`,
        "",
        ...list.map((store,i) => `${i + 1}. ${homeStoreKey(store.storeNo) || store.storeNo} - ${store.storeName || ""}`),
        "",
        `Total: ${list.length} store${list.length === 1 ? "" : "s"}`
    ].join("\n");

    try{
        if(navigator.share){
            await navigator.share({ text });
            return;
        }
        await navigator.clipboard.writeText(text);
        if(typeof showToast === "function") showToast("List copied. Paste it in WhatsApp or email.");
    }catch(err){
        if(err && err.name === "AbortError") return;
        if(typeof showError === "function") showError("Unable to share the list on this device.");
    }
}

document.addEventListener("click", event => {
    if(event.target.closest && event.target.closest("#homePendingButton")) homeShowPendingStores();
});

function homeSetGreeting(){
    const user = homeCurrentUser();

    const name = String(
        user.fullName ||
        user.name ||
        user.username ||
        "User"
    ).trim();

    const hour = new Date().getHours();

    const part =
        hour < 12
            ? "Good Morning"
            : hour < 18
                ? "Good Afternoon"
                : "Good Evening";

    const el = document.querySelector("[data-home-greeting]");

    if(el){
        el.textContent = part + ", " + (typeof shortPersonName === "function" ? shortPersonName(name) : homeTitleCase(name));
    }
}

function homeSetDashboardDate(date){
    const input = document.getElementById("homeSalesDate");
    const picker = document.getElementById("homeSalesDatePicker");

    if(input){
        input.value = homeISOToDDMMYYYY(date);
    }

    if(picker){
        picker.value = date || "";
    }
}

function homeResetDashboard(){
    homePendingList = [];
    homeUpdatePendingButton(0);
    const values = {
        homeTotalSales:"0.00",
        homeApsdSales:"0.00",
        homeTotalCustomer:"0",
        homeApsdCustomer:"0",

        homeWowApsdSales:"0.00",
        homeWowLastApsdSales:"0.00",
        homeWowApsdCustomer:"0",
        homeWowLastApsdCustomer:"0",

        homeWeeklyApsdSales:"0.00",
        homeWeeklyLastApsdSales:"0.00",
        homeWeeklyApsdCustomer:"0",
        homeWeeklyLastApsdCustomer:"0",

        homeSubmittedStores:"0",
        homeTotalStores:"0",
        homeSubmittedLabel:"0 SUBMITTED",
        homePendingStores:"0 PENDING",
        homeSubmissionPct:"0%",

        homeBudgetPct:"0.00%",
        homeApsdBudgetActual:"0.00",
        homeApsdBudgetTarget:"0.00",
        homeBudgetCaption:"0.00% of Budget Achieved",

        homeTotalRecord:"0",
        homeBusinessDate:"—",
        homeTotalStoresBottom:"0",
        homeApsdBudgetBottom:"0.00",
        homeMonthBudgetBottom:"0.00"
    };

    Object.keys(values).forEach(id=>{
        homeSetText(id,values[id]);
    });

    const donut = document.getElementById("homeSubmissionDonut");
    const budget = document.getElementById("homeBudgetBar");

    if(donut){
        donut.style.setProperty("--pct", "0deg");
    }

    if(budget){
        budget.style.width = "0%";
    }
}


function homeMtdDates(endISO){
    const parts = String(endISO || "").split("-").map(Number);
    if(parts.length !== 3 || parts.some(Number.isNaN)) return [];
    const end = new Date(parts[0], parts[1] - 1, parts[2]);
    const start = new Date(parts[0], parts[1] - 1, 1);
    const dates = [];
    for(let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)){
        dates.push([
            d.getFullYear(),
            String(d.getMonth()+1).padStart(2,"0"),
            String(d.getDate()).padStart(2,"0")
        ].join("-"));
    }
    return dates;
}

function homeParseDateISO(value){
    const text = String(value || "").trim();
    let m = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if(m){
        const y=Number(m[1]), mo=Number(m[2]), d=Number(m[3]);
        const dt=new Date(y,mo-1,d);
        return (dt.getFullYear()===y && dt.getMonth()===mo-1 && dt.getDate()===d)
            ? `${y}-${String(mo).padStart(2,"0")}-${String(d).padStart(2,"0")}` : "";
    }
    m = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if(m){
        const d=Number(m[1]), mo=Number(m[2]), y=Number(m[3]);
        const dt=new Date(y,mo-1,d);
        return (dt.getFullYear()===y && dt.getMonth()===mo-1 && dt.getDate()===d)
            ? `${y}-${String(mo).padStart(2,"0")}-${String(d).padStart(2,"0")}` : "";
    }
    return "";
}

function homeCalendarDaysInclusive(startISO,endISO){
    const a=String(startISO||"").split("-").map(Number);
    const b=String(endISO||"").split("-").map(Number);
    if(a.length!==3 || b.length!==3 || a.some(Number.isNaN) || b.some(Number.isNaN)) return 0;
    const start=new Date(a[0],a[1]-1,a[2]);
    const end=new Date(b[0],b[1]-1,b[2]);
    const diff=Math.round((end-start)/86400000)+1;
    return diff>0 ? diff : 0;
}

function homeStoreKey(value){
    const digits=String(value || "").replace(/\D/g,"");
    return digits ? digits.padStart(4,"0") : "";
}

/* MTD table state: sort column / direction and filters (v2.7). */
let homeMtdRecords = [];
let homeMtdSelectedDate = "";
let homeMtdSort = { key:"mtdSales", dir:"desc" };
let homeMtdFilter = { q:"", status:"all" };

function homeMtdValue(row, key){
    switch(key){
        case "storeNo": return homeStoreKey(row.storeNo) || String(row.storeNo || "");
        case "storeName": return String(row.storeName || "").toLowerCase();
        case "variancePct": return Number(row.apsdBudget) ? (Number(row.variance) || 0) / Number(row.apsdBudget) * 100 : -Infinity;
        case "status": return (Number(row.variance) || 0) < 0 ? 0 : 1;
        default: return Number(row[key]) || 0;
    }
}

function homeRenderMtdStorePerformance(records, selectedDate){
    homeMtdRecords = Array.isArray(records) ? records.slice() : [];
    homeMtdSelectedDate = selectedDate;
    homeDrawMtdTable();
}

function homeDrawMtdTable(){
    const section=document.getElementById("homeMtdStorePerformance");
    const body=document.getElementById("homeMtdStoreBody");
    const count=document.getElementById("homeMtdStoreCount");
    const period=document.getElementById("homeMtdStorePeriod");
    if(!section || !body) return;

    const all=homeMtdRecords;
    const selectedDate=homeMtdSelectedDate;

    if(period) period.textContent=`MTD THROUGH ${homeDisplayDate(selectedDate)}`;

    if(!all.length){
        section.style.display="none";
        body.innerHTML="";
        if(count) count.textContent="0 STORES";
        return;
    }

    section.style.display="block";

    /* Filter counts (search applies first, so the chips match what you see). */
    const q=homeMtdFilter.q.trim().toLowerCase();
    const searched=all.filter(row=>!q || [row.storeNo, homeStoreKey(row.storeNo), row.storeName].join(" ").toLowerCase().includes(q));
    const achieved=searched.filter(row=>(Number(row.variance)||0)>=0);
    const setCount=(id,n)=>{ const el=document.getElementById(id); if(el) el.textContent=n; };
    setCount("homeMtdCountAll",searched.length);
    setCount("homeMtdCountAchieved",achieved.length);
    setCount("homeMtdCountNot",searched.length-achieved.length);

    const rows=searched.filter(row=>{
        if(homeMtdFilter.status==="achieved") return (Number(row.variance)||0)>=0;
        if(homeMtdFilter.status==="not") return (Number(row.variance)||0)<0;
        return true;
    });

    const { key, dir } = homeMtdSort;
    const sign = dir==="asc" ? 1 : -1;
    rows.sort((a,b)=>{
        const va=homeMtdValue(a,key), vb=homeMtdValue(b,key);
        let diff = (typeof va==="string" || typeof vb==="string")
            ? String(va).localeCompare(String(vb),undefined,{numeric:true,sensitivity:"base"})
            : (va-vb);
        if(diff===0) diff=String(a.storeNo||"").localeCompare(String(b.storeNo||""),undefined,{numeric:true});
        return diff*sign;
    });

    document.querySelectorAll("#homeMtdStorePerformance th[data-sort]").forEach(th=>{
        const active=th.dataset.sort===key;
        th.setAttribute("aria-sort", active ? (dir==="asc" ? "ascending" : "descending") : "none");
        th.classList.toggle("is-sorted", active);
    });

    if(count){
        count.textContent = rows.length===all.length
            ? `${all.length} STORE${all.length===1?"":"S"}`
            : `${rows.length} OF ${all.length} STORES`;
    }

    /* Variance % = (APSD Sales − APSD Budget) ÷ APSD Budget × 100 */
    const renderVariancePct=(variance,budget)=>{
        const b=Number(budget)||0;
        if(!b) return `<td class="sa-mtd-number">—</td>`;
        const pct=(Number(variance)||0)/b*100;
        const pctClass=pct<0 ? "is-negative" : "is-positive";
        return `<td class="sa-mtd-number ${pctClass}">${pct>0?"+":""}${pct.toFixed(2)}%</td>`;
    };

    const apsdCustomerText=(value)=>Math.round(Number(value)||0).toLocaleString("en-US");

    const renderStatus=(variance)=>{
        const numeric=Number(variance);
        const status=Number.isFinite(numeric) ? (numeric<0 ? "Not Achieved" : "Achieved") : "";
        const statusClass=numeric<0 ? "is-not-achieved" : "is-achieved";
        if(!status) return "";
        return `<span class="sa-mtd-status ${statusClass}">${status}</span>`;
    };

    const renderVariance=(variance)=>{
        const numeric=Number(variance)||0;
        const varianceClass=numeric<0 ? "is-negative" : "is-positive";
        return `<td class="sa-mtd-number ${varianceClass}">${numeric>0?"+":""}${homeMoney(numeric)}</td>`;
    };

    if(!rows.length){
        body.innerHTML='<tr><td colspan="9" class="sa-mtd-empty">No stores match this filter.</td></tr>';
        return;
    }

    /* Total / Avg follow the stores shown. */
    const totalSales=rows.reduce((sum,row)=>sum+(Number(row.mtdSales)||0),0);
    const totalApsdCustomer=rows.reduce((sum,row)=>sum+(Number(row.apsdCustomer)||0),0);
    const totalApsdSales=rows.reduce((sum,row)=>sum+(Number(row.apsdSales)||0),0);
    const totalApsdBudget=rows.reduce((sum,row)=>sum+(Number(row.apsdBudget)||0),0);
    const totalVariance=totalApsdSales-totalApsdBudget;
    const storeCount=rows.length;
    const avgSales=storeCount ? totalSales/storeCount : 0;
    const avgApsdCustomer=storeCount ? totalApsdCustomer/storeCount : 0;
    const avgApsdSales=storeCount ? totalApsdSales/storeCount : 0;
    const avgApsdBudget=storeCount ? totalApsdBudget/storeCount : 0;
    const avgVariance=avgApsdSales-avgApsdBudget;

    const dataRows=rows.map(row=>{
        const variance=Number(row.variance);
        return `
            <tr>
                <td class="sa-mtd-unit">${homeEscape(row.storeNo)}</td>
                <td>${homeEscape(row.storeName)}</td>
                <td class="sa-mtd-number">${homeMoney(row.mtdSales)}</td>
                <td class="sa-mtd-number">${apsdCustomerText(row.apsdCustomer)}</td>
                <td class="sa-mtd-number">${homeMoney(row.apsdSales)}</td>
                <td class="sa-mtd-number">${homeMoney(row.apsdBudget)}</td>
                ${renderVariance(variance)}
                ${renderVariancePct(variance,row.apsdBudget)}
                <td>${renderStatus(variance)}</td>
            </tr>`;
    }).join("");

    const totalStatus=renderStatus(totalVariance);
    const avgStatus=renderStatus(avgVariance);

    body.innerHTML=dataRows + `
        <tr class="sa-mtd-summary sa-mtd-total-row">
            <td class="sa-mtd-unit">${storeCount} STORE${storeCount===1?"":"S"}</td>
            <td class="sa-mtd-summary-label">Total MTD</td>
            <td class="sa-mtd-number">${homeMoney(totalSales)}</td>
            <td class="sa-mtd-number">${apsdCustomerText(totalApsdCustomer)}</td>
            <td class="sa-mtd-number">${homeMoney(totalApsdSales)}</td>
            <td class="sa-mtd-number">${homeMoney(totalApsdBudget)}</td>
            ${renderVariance(totalVariance)}
            ${renderVariancePct(totalVariance,totalApsdBudget)}
            <td>${totalStatus}</td>
        </tr>
        <tr class="sa-mtd-summary sa-mtd-avg-row">
            <td></td>
            <td class="sa-mtd-summary-label">Avg</td>
            <td class="sa-mtd-number">${homeMoney(avgSales)}</td>
            <td class="sa-mtd-number">${apsdCustomerText(avgApsdCustomer)}</td>
            <td class="sa-mtd-number">${homeMoney(avgApsdSales)}</td>
            <td class="sa-mtd-number">${homeMoney(avgApsdBudget)}</td>
            ${renderVariance(avgVariance)}
            ${renderVariancePct(avgVariance,avgApsdBudget)}
            <td>${avgStatus}</td>
        </tr>`;
}

/*
 * Whole-month budget for all stores (same as Management "Total Budget"):
 * daily store budget × calendar days in the month, counted from the
 * Opening Date for a store that opens during the month.
 */
function homeMonthlyBudget(stores, dateISO){
    const m = String(dateISO || "").match(/^(\d{4})-(\d{2})/);
    if(!m || !Array.isArray(stores)) return 0;
    const y = Number(m[1]), mo = Number(m[2]);
    const days = new Date(Date.UTC(y, mo, 0)).getUTCDate();
    const first = `${m[1]}-${m[2]}-01`;
    const last = `${m[1]}-${m[2]}-${String(days).padStart(2, "0")}`;

    return stores.reduce((sum, store) => {
        const budget = Number(String(store?.budgetSales ?? "").replace(/,/g, "")) || 0;
        if(!budget) return sum;
        const opening = typeof storeOpeningISO === "function" ? storeOpeningISO(store) : "";
        if(opening && opening > last) return sum;
        const startDay = opening && opening > first ? Number(opening.slice(8, 10)) : 1;
        return sum + budget * (days - startDay + 1);
    }, 0);
}

async function homeLoadMtdStorePerformance(selectedDate, username, role){
    const section=document.getElementById("homeMtdStorePerformance");
    if(!selectedDate || !Array.isArray(homeSalesStores) || !homeSalesStores.length){
        if(section) section.style.display="none";
        if(typeof psaHide==="function") psaHide();
        return;
    }

    const dates=homeMtdDates(selectedDate);
    if(!dates.length) return;

    const responses=await Promise.all(
        dates.map(date=>callDailySalesAPI("getDailySalesList",{username,role,date}))
    );

    /* A newer date was selected while this was loading. */
    if(selectedDate !== homeSalesDate) return;

    const salesByStore=new Map();
    const customerByStore=new Map();
    responses.forEach(response=>{
        if(!response || !response.status || !Array.isArray(response.rows)) return;
        response.rows.forEach(row=>{
            const key=homeStoreKey(row.storeNo);
            if(!key) return;
            const sales=Number(String(row.totalMerchandiseSales ?? "").replace(/,/g,"")) || 0;
            const customer=Number(String(row.totalCustomer ?? "").replace(/,/g,"")) || 0;
            salesByStore.set(key,(salesByStore.get(key)||0)+sales);
            customerByStore.set(key,(customerByStore.get(key)||0)+customer);
        });
    });

    const monthStart=dates[0];
    /* Stores that open after the selected date are not listed. */
    const mtdStores=typeof storesOpenOn==="function" ? storesOpenOn(homeSalesStores,selectedDate) : homeSalesStores;
    const records=mtdStores.map(store=>{
        const key=homeStoreKey(store.storeNo);
        const mtdSales=salesByStore.get(key)||0;
        const customer=customerByStore.get(key)||0;
        const openingISO=typeof storeOpeningISO==="function" ? storeOpeningISO(store) : homeParseDateISO(store.openingDate);
        const activeStart=(openingISO && openingISO > monthStart) ? openingISO : monthStart;
        const activeDays=homeCalendarDaysInclusive(activeStart,selectedDate) || dates.length;
        const apsdSales=activeDays>0 ? mtdSales/activeDays : 0;
        const apsdCustomer=activeDays>0 ? customer/activeDays : 0;
        const apsdBudget=Number(String(store.budgetSales ?? "").replace(/,/g,"")) || 0;
        const variance=apsdSales-apsdBudget;
        return {storeNo:store.storeNo||"",storeName:store.storeName||"",mtdSales,customer,apsdCustomer,apsdSales,apsdBudget,variance,activeDays};
    });

    homeRenderMtdStorePerformance(records,selectedDate);

    /* Total Sales Status Information (PSA): same month data, by category (psa-report.js). */
    if(typeof psaSetData==="function") psaSetData(responses,dates,mtdStores,selectedDate);
}

async function loadHomeSalesDashboard(dateOverride=""){

    const authenticatedUser = homeCurrentUser();

    if(!authenticatedUser || !authenticatedUser.username){
        homeSetLoading(false);
        return false;
    }

    if(typeof callDailySalesAPI !== "function"){
        console.warn("Daily Sales API is not available.");
        homeSetLoading(false);
        return false;
    }

    const user = homeCurrentUser();

    const username = user.username || "";
    const role = user.role || "";

    homeSalesDate =
        dateOverride ||
        homeSalesDate ||
        homeYesterdayISO();

    homeSetDashboardDate(homeSalesDate);
    homeSetGreeting();
    homeSetLoading(true);

    const loadToken = ++homeLoadToken;

    try{

        const previousWeekDate = homePreviousWeekISO(homeSalesDate);

        const currentWeekDates = homeWeeklyDates(homeSalesDate);
        const lastWeekEndDate = previousWeekDate;
        const lastWeekDates = homeWeeklyDates(lastWeekEndDate);

        /*
         * SPEED (v2.3): the KPI cards only need the store list and the
         * selected date. Ask for those first (high priority) and show them
         * as soon as they arrive; week comparison and MTD follow.
         */
        const storePromise = callDailySalesAPI(
            "getDailySalesStores",
            { username, role },
            { priority: true }
        );

        const listPromise = callDailySalesAPI(
            "getDailySalesList",
            { username, role, date: homeSalesDate },
            { priority: true }
        );

        const previousListPromise = callDailySalesAPI(
            "getDailySalesList",
            { username, role, date: previousWeekDate }
        );

        const currentWeekPromise = Promise.all(currentWeekDates.map(date =>
            callDailySalesAPI("getDailySalesList", { username, role, date })
        ));

        const lastWeekPromise = Promise.all(lastWeekDates.map(date =>
            callDailySalesAPI("getDailySalesList", { username, role, date })
        ));

        const [storeResponse,listResponse] = await Promise.all([storePromise,listPromise]);

        if(loadToken !== homeLoadToken){
            return true;
        }

        if(!storeResponse || !storeResponse.status){
            throw new Error(
                storeResponse?.message ||
                "Unable to load store data."
            );
        }

        if(!listResponse || !listResponse.status){
            throw new Error(
                listResponse?.message ||
                "Unable to load Daily Sales."
            );
        }

        homeSalesStores =
            Array.isArray(storeResponse.stores)
                ? storeResponse.stores
                : [];

        const rows =
            Array.isArray(listResponse.rows)
                ? listResponse.rows
                : [];

        /* Only stores already open on the selected date (Opening Date rule). */
        const openStores =
            typeof storesOpenOn === "function"
                ? storesOpenOn(homeSalesStores, homeSalesDate)
                : homeSalesStores;

        const totalStores = openStores.length;

        const previousOpenStores =
            typeof storesOpenOn === "function"
                ? storesOpenOn(homeSalesStores, previousWeekDate)
                : homeSalesStores;

        /*
         * ADDITIVE WEEKLY APSD COMPARISON
         * --------------------------------
         * Current period = selected date and the 6 days before it.
         * Previous period = the 7 days immediately before that.
         * APSD uses ALL stores as the denominator, even when some
         * stores have not submitted on one or more days.
         * Existing Week-on-Week comparison below remains unchanged.
         */
        const render = (currentWeekResponses, lastWeekResponses, previousListResponse, partial) => {

            const weeklyApsd =
                homeWeeklyApsdFromResponses(
                    currentWeekResponses,
                    totalStores,
                    currentWeekDates,
                    homeSalesStores
                );

            const lastWeeklyApsd =
                homeWeeklyApsdFromResponses(
                    lastWeekResponses,
                    totalStores,
                    lastWeekDates,
                    homeSalesStores
                );

            /*
             * One submitted store = one unique Store No.
             */
            const submittedSet = new Set(
                rows
                    .map(r =>
                        String(r.storeNo || "")
                            .replace(/^#/,"")
                            .trim()
                    )
                    .filter(Boolean)
            );

            const submittedStores = submittedSet.size;

            /* Pending = stores open on the date with no Daily Sales record. */
            const submittedKeys = new Set(rows.map(r => homeStoreKey(String(r.storeNo || "").replace(/^#/,""))));
            homePendingList = openStores
                .filter(store => !submittedKeys.has(homeStoreKey(store.storeNo)))
                .sort((a,b) => String(homeStoreKey(a.storeNo)).localeCompare(String(homeStoreKey(b.storeNo)), undefined, { numeric:true }));

            const pendingStores = homePendingList.length;

            homeUpdatePendingButton(pendingStores);

            const totalRecord = rows.length;

            const merchandiseSales =
                rows.reduce(
                    (sum,r) =>
                        sum +
                        (
                            Number(
                                String(
                                    r.totalMerchandiseSales ?? ""
                                ).replace(/,/g,"")
                            ) || 0
                        ),
                    0
                );

            const totalCustomer =
                rows.reduce(
                    (sum,r) =>
                        sum +
                        (
                            Number(
                                String(
                                    r.totalCustomer ?? ""
                                ).replace(/,/g,"")
                            ) || 0
                        ),
                    0
                );

            /*
             * Week-on-week comparison uses the same selected date
             * against the date exactly 7 days earlier.
             * Existing KPI calculations remain unchanged.
             */
            const previousRows =
                previousListResponse?.status && Array.isArray(previousListResponse.rows)
                    ? previousListResponse.rows
                    : [];

            const previousMerchandiseSales =
                previousRows.reduce(
                    (sum,r) =>
                        sum +
                        (
                            Number(
                                String(
                                    r.totalMerchandiseSales ?? ""
                                ).replace(/,/g,"")
                            ) || 0
                        ),
                    0
                );

            const previousCustomer =
                previousRows.reduce(
                    (sum,r) =>
                        sum +
                        (
                            Number(
                                String(
                                    r.totalCustomer ?? ""
                                ).replace(/,/g,"")
                            ) || 0
                        ),
                    0
                );

            /* Stores open on that earlier date, not today's count. */
            const previousStores = previousOpenStores.length;

            const previousApsdSales =
                previousStores
                    ? previousMerchandiseSales / previousStores
                    : 0;

            const previousApsdCustomer =
                previousStores
                    ? previousCustomer / previousStores
                    : 0;

            /*
             * Budget comes from the Area/store list.
             * It is calculated for ALL stores, not only submitted stores.
             */
            const totalBudget =
                openStores.reduce(
                    (sum,s) =>
                        sum +
                        (
                            Number(
                                String(
                                    s.budgetSales ?? ""
                                ).replace(/,/g,"")
                            ) || 0
                        ),
                    0
                );

            const apsdSales =
                totalStores
                    ? merchandiseSales / totalStores
                    : 0;

            const apsdCustomer =
                totalStores
                    ? totalCustomer / totalStores
                    : 0;

            const apsdBudget =
                totalStores
                    ? totalBudget / totalStores
                    : 0;

            const budgetPerformance =
                apsdBudget > 0
                    ? (apsdSales / apsdBudget) * 100
                    : 0;

            const submissionPct =
                totalStores
                    ? (submittedStores / totalStores) * 100
                    : 0;

            /*
             * KPI CARDS
             */
            homeSetText(
                "homeTotalSales",
                homeMoney(merchandiseSales)
            );

            homeSetText(
                "homeApsdSales",
                homeMoney(apsdSales)
            );

            homeSetText(
                "homeTotalCustomer",
                homeNumber(totalCustomer)
            );

            homeSetText(
                "homeApsdCustomer",
                homeNumber(apsdCustomer)
            );

            if(!partial){

            /*
             * WEEK-ON-WEEK COMPARISON — visual/additive only.
             */
            homeSetText(
                "homeWowApsdSales",
                homeMoney(apsdSales)
            );

            homeSetText(
                "homeWowLastApsdSales",
                homeMoney(previousApsdSales)
            );

            homeSetText(
                "homeWowApsdCustomer",
                homeNumber(apsdCustomer)
            );

            homeSetText(
                "homeWowLastApsdCustomer",
                homeNumber(previousApsdCustomer)
            );

            homeSetWowChange(
                "homeWowSalesChange",
                apsdSales,
                previousApsdSales
            );

            homeSetWowChange(
                "homeWowCustomerChange",
                apsdCustomer,
                previousApsdCustomer
            );

            /*
             * ADDITIVE WEEKLY APSD COMPARISON
             * Do not replace/remove the existing Week-on-Week section.
             */
            homeSetText(
                "homeWeeklyApsdSales",
                homeMoney(weeklyApsd.sales)
            );

            homeSetText(
                "homeWeeklyLastApsdSales",
                homeMoney(lastWeeklyApsd.sales)
            );

            homeSetText(
                "homeWeeklyApsdCustomer",
                homeNumber(weeklyApsd.customer)
            );

            homeSetText(
                "homeWeeklyLastApsdCustomer",
                homeNumber(lastWeeklyApsd.customer)
            );

            homeSetWeeklyApsdChange(
                "homeWeeklyApsdSalesChange",
                weeklyApsd.sales,
                lastWeeklyApsd.sales
            );

            homeSetWeeklyApsdChange(
                "homeWeeklyApsdCustomerChange",
                weeklyApsd.customer,
                lastWeeklyApsd.customer
            );

            homeSetWeeklyApsdPeriod(
                "homeWeeklyApsdThisPeriod",
                currentWeekDates[0],
                currentWeekDates[6]
            );

            homeSetWeeklyApsdPeriod(
                "homeWeeklyApsdLastPeriod",
                lastWeekDates[0],
                lastWeekDates[6]
            );

            }

            homeSetText(
                "homeSalesLabel",
                homeDisplayDate(homeSalesDate)
            );

            /*
             * STORE SUBMISSION
             */
            homeSetText(
                "homeSubmittedStores",
                homeNumber(submittedStores)
            );

            homeSetText(
                "homeTotalStores",
                homeNumber(totalStores)
            );

            homeSetText(
                "homeSubmittedLabel",
                homeNumber(submittedStores) + " SUBMITTED"
            );

            homeSetText(
                "homePendingStores",
                homeNumber(pendingStores) + " PENDING"
            );

            homeSetText(
                "homeSubmissionPct",
                Math.round(submissionPct) + "%"
            );

            /*
             * APSD BUDGET PERFORMANCE
             *
             * IMPORTANT:
             * The HTML uses separate IDs for Merchandise Sales
             * and Budget. Do not write into a removed/old
             * "homeBudgetValues" element.
             */
            homeSetText(
                "homeBudgetPct",
                homePercent(budgetPerformance)
            );

            homeSetText(
                "homeApsdBudgetActual",
                homeMoney(apsdSales)
            );

            homeSetText(
                "homeApsdBudgetTarget",
                homeMoney(apsdBudget)
            );

            homeSetText(
                "homeBudgetCaption",
                homePercent(budgetPerformance) +
                " of Budget Achieved"
            );

            /*
             * DONUT
             */
            const degrees =
                Math.min(
                    Math.max(submissionPct,0),
                    100
                ) * 3.6;

            const donut =
                document.getElementById(
                    "homeSubmissionDonut"
                );

            if(donut){
                donut.style.setProperty("--pct", degrees + "deg");
            }

            /*
             * META STRIP (previously never populated — the inline script in
             * home.html that was meant to fill it never ran, because scripts
             * inserted with innerHTML are not executed).
             */
            homeSetText("homeBusinessDate", homeDisplayDate(homeSalesDate));
            homeSetText("homeTotalRecord", homeNumber(totalRecord));
            homeSetText("homeTotalStoresBottom", homeNumber(totalStores));
            homeSetText("homeApsdBudgetBottom", homeMoney(apsdBudget));
            homeSetText("homeMonthBudgetBottom", homeMoney(homeMonthlyBudget(openStores, homeSalesDate)));

            const updated = document.getElementById("homeUpdatedAt");
            if(updated){
                updated.hidden = false;
                homeSetText(
                    "homeUpdatedTime",
                    new Date().toLocaleTimeString("en-GB",{hour:"2-digit",minute:"2-digit"})
                );
            }

            /*
             * BUDGET BAR
             */
            const budgetBar =
                document.getElementById(
                    "homeBudgetBar"
                );

            if(budgetBar){
                budgetBar.style.width =
                    Math.min(
                        Math.max(
                            budgetPerformance,
                            0
                        ),
                        100
                    ) + "%";

                budgetBar.classList.toggle("is-achieved", budgetPerformance >= 100);
            }

        };

        /* First paint: KPI cards, submission and budget. */
        render([], [], null, true);

        /* MTD runs alongside the week comparison instead of after it. */
        const mtdPromise = homeLoadMtdStorePerformance(homeSalesDate, username, role);

        const [previousListResponse,currentWeekResponses,lastWeekResponses] =
            await Promise.all([previousListPromise,currentWeekPromise,lastWeekPromise]);

        if(loadToken !== homeLoadToken){
            return true;
        }

        render(currentWeekResponses, lastWeekResponses, previousListResponse, false);

        // ADDITIVE ONLY: MTD store performance list.
        await mtdPromise;

        return true;

    }catch(err){

        console.error(
            "Home Sales Dashboard:",
            err
        );

        if(typeof showError === "function"){
            showError(
                err?.message ||
                "Unable to load Sales Dashboard."
            );
        }

        return false;

    }finally{

        if(loadToken === homeLoadToken){
            homeSetLoading(false);
        }

    }
}

async function initHomeSalesDashboard(){

    /* Login flow already completed the first Home load. Avoid duplicate API calls. */
    if(window.__homeSalesPreloadedAfterLogin === true){
        return true;
    }

    /* DASHBOARD UI LOCK — native date picker remains enabled */
    const lockedDateInput =
        document.getElementById("homeSalesDate");

    if(lockedDateInput){
        lockedDateInput.disabled = false;
        lockedDateInput.readOnly = false;
    }


    /*
     * Never call Daily Sales API before authentication.
     */
    const user = homeCurrentUser();

    if(!user || !user.username){
        return;
    }

    if(homeSalesDashboardInitialized){

        const input =
            document.getElementById(
                "homeSalesDate"
            );

        return await loadHomeSalesDashboard(
            homeGetDashboardSelectedISO() ||
            homeSalesDate ||
            homeYesterdayISO()
        );
    }

    homeSalesDashboardInitialized = true;

    const input =
        document.getElementById(
            "homeSalesDate"
        );

    const refresh =
        document.getElementById(
            "homeRefreshSales"
        );

    if(input){

        homeSetDashboardDate(
            homeSalesDate ||
            homeYesterdayISO()
        );

        input.addEventListener(
            "input",
            ()=>{
                input.value =
                    String(input.value || "")
                        .replace(/[^0-9]/g,"")
                        .slice(0,8)
                        .replace(/(\d{2})(\d)/,"$1/$2")
                        .replace(/(\d{2})\/(\d{2})(\d)/,"$1/$2/$3");

                const iso =
                    homeDDMMYYYYToISO(input.value);

                if(iso){
                    homeSalesDate = iso;

                    loadHomeSalesDashboard(
                        iso
                    );
                }
            }
        );

        const picker =
            document.getElementById(
                "homeSalesDatePicker"
            );

        if(picker){

            picker.addEventListener(
                "change",
                ()=>{
                    const iso =
                        picker.value ||
                        homeYesterdayISO();

                    homeSalesDate = iso;

                    homeSetDashboardDate(
                        iso
                    );

                    loadHomeSalesDashboard(
                        iso
                    );
                }
            );

        }

        input.addEventListener(
            "click",
            homeOpenDashboardDatePicker
        );

    }

    if(refresh){

        refresh.addEventListener(
            "click",
            async ()=>{
                const selectedDate =
                    homeGetDashboardSelectedISO();

                homeSalesDate = selectedDate;

                /* Explicit refresh always fetches fresh data. */
                if(typeof dsClearApiCache === "function"){
                    dsClearApiCache();
                }

                await loadHomeSalesDashboard(selectedDate);
            }
        );

    }

    homeResetDashboard();
    homeSetGreeting();

    /*
     * The application components and API scripts are already loaded before
     * login can succeed, so await the first Home load directly. This keeps
     * the Login screen in its loading state until Home is actually ready.
     */
    const selectedDate = homeGetDashboardSelectedISO();

    homeSalesDate = selectedDate;

    return await loadHomeSalesDashboard(selectedDate);
}


/* MTD table: header click = sort, search box + status chips = filter. */
document.addEventListener("click", event => {
    const th = event.target.closest && event.target.closest("#homeMtdStorePerformance th[data-sort]");
    if(th){
        const key = th.dataset.sort;
        if(homeMtdSort.key === key){
            homeMtdSort.dir = homeMtdSort.dir === "asc" ? "desc" : "asc";
        }else{
            /* Text columns start A→Z, number columns start highest first. */
            homeMtdSort = { key, dir: (key === "storeNo" || key === "storeName") ? "asc" : "desc" };
        }
        homeDrawMtdTable();
        return;
    }

    const chip = event.target.closest && event.target.closest("#homeMtdStorePerformance [data-mtd-status]");
    if(chip){
        homeMtdFilter.status = chip.dataset.mtdStatus;
        chip.parentElement.querySelectorAll("[data-mtd-status]").forEach(b => {
            const on = b === chip;
            b.classList.toggle("is-active", on);
            b.setAttribute("aria-pressed", on ? "true" : "false");
        });
        homeDrawMtdTable();
    }
});

document.addEventListener("input", event => {
    if(event.target && event.target.id === "homeMtdSearch"){
        homeMtdFilter.q = event.target.value || "";
        homeDrawMtdTable();
    }
});
