/*************************************************
 * STORE APPS
 * ds-scan.js (v3.7)
 *
 * Daily Sales › Add/Edit › "Scan PSA Report"
 * 1. Camera (or a photo) of the PSA Report.
 * 2. The photo is read on the device (Tesseract.js, loaded from the CDN
 *    the first time). Nothing is uploaded.
 * 3. Each category is found by its name on the left ("Services",
 *    "Food" … "Alcoholic", or its row number 1–8) and its amount is the
 *    last amount on that row (the Total column).
 * 4. Checks: on each row the POS columns must add up to the Total, and the
 *    categories together must equal "Total Gross Sales". "Fill the form"
 *    stays off until they match; any amount can be corrected first.
 * 5. Fill: the categories go into their fields (a category not on the
 *    report gets 0.00), Total Sales = sum of the categories and
 *    Total Merchandise Sales = Total Sales − Services.
 *
 * Auto totals also run when a category is typed by hand; Total Sales and
 * Total Merchandise Sales can still be typed over.
 *************************************************/

const DSS_TESSERACT = "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js";
const DSS_LANG_PATH = "https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng@1.0.0/4.0.0_best_int";

/* [key, label on report, form field, field label] in report order */
const DSS_CATS = [
    ["services",           "Services",            "dsServices",           "Services"],
    ["food",               "Food",                "dsFood",               "Food"],
    ["beverage",           "Beverage",            "dsBeverage",           "Beverage"],
    ["generalMerchandise", "General Merchandise", "dsGeneralMerchandise", "General Merchandise"],
    ["tobacco",            "Tobacco/Alcoholic",   "dsTobacco",            "Tobacco"],
    ["supply",             "Supply",              "dsSupply",             "Supply"],
    ["foodService",        "Food Service",        "dsFoodService",        "Food Service"],
    ["alcoholic",          "Alcoholic",           "dsAlcoholic",          "Alcoholic"]
];

let dssStream = null;
let dssWorker = null;
let dssResult = null;

function dssEl(id){ return document.getElementById(id); }

function dssMoney(n){
    return (Number(n) || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function dssCents(n){ return Math.round((Number(n) || 0) * 100); }

/* ==========================================
   PARSING (pure: also used by the tests)
========================================== */

/* One amount token → number, or null. Every amount on the PSA Report
   has 2 decimals, so the digits alone give it, whatever the reader made of
   the separators ("2,233.40", "2233.40", "223340", "6.14296" → 2233.40 …). */
function dssAmount(token){
    const t = String(token || "")
        .replace(/[Oo]/g, "0")
        .replace(/[Il|]/g, "1")
        .replace(/S/g, "5")
        .replace(/\s/g, "");
    if(/[^\d.,-]/.test(t)) return null;
    const digits = t.replace(/\D/g, "");
    if(digits.length < 3) return null;
    const value = Number(digits) / 100;
    return t.startsWith("-") ? -value : value;
}

/* Amounts on one line, left to right. A decimal point read as a space
   ("564 44") is joined back. */
function dssAmounts(line){
    const isNum = t => /\d/.test(t) && /^[-\dOoIlS|,.]+$/.test(t);
    const tokens = String(line).split(/\s+/).filter(Boolean).filter(t => !/^\d{3,5}P[O0]S/i.test(t));
    const joined = [];
    tokens.forEach(t => {
        const prev = joined[joined.length - 1];
        if(/^\d{2}$/.test(t) && prev && isNum(prev) && !/[.,]\d{2}$/.test(prev) && prev.replace(/\D/g, "").length >= 1 && !/^[1-8]$/.test(prev)){
            joined[joined.length - 1] = prev + "." + t;
        }else{
            joined.push(t);
        }
    });
    return joined.filter(isNum).map(dssAmount).filter(v => v !== null);
}

/* Which category a line is, from its words (or its row number 1–8). */
function dssCategoryOf(line){
    const words = String(line).toLowerCase().replace(/[^a-z0-9/ ]/g, " ");
    const w = words.replace(/[^a-z]/g, "");
    const has = s => w.includes(s);

    if(has("totalgross") || has("grosssales") || (has("total") && has("gross"))) return "gross";
    if(has("tobacco") || has("tobaco") || has("tabacco")) return "tobacco";
    if(has("foodserv") || (has("food") && has("serv"))) return "foodService";
    if(has("service") || has("servlce") || has("serv1ce")) return "services";
    if(has("merchandise") || has("merchand") || (has("general") && has("merch"))) return "generalMerchandise";
    if(has("beverage") || has("bevera") || has("beverag")) return "beverage";
    if(has("supply") || has("suppl")) return "supply";
    if(has("alcoholic") || has("alcohol")) return "alcoholic";
    if(/\bfood\b/.test(words) || has("food")) return "food";

    /* No name read: fall back on the row number in front ("2 F00d"). */
    const n = words.trim().match(/^([1-8])\b/);
    if(n) return DSS_CATS[Number(n[1]) - 1][0];
    return "";
}

/* OCR text of a PSA Report → { values, gross, rows, date, store } */
function dssParse(text){
    const values = {};
    const rows = {};
    const alt = {};
    let gross = null, grossRowOk = false, grossAlt = null;
    let date = "", store = "";

    String(text || "").split(/\r?\n/).forEach(raw => {
        const line = raw.trim();
        if(!line) return;

        if(!date){
            const d = line.match(/(\d{1,2})\s*[\/.-]\s*(\d{1,2})\s*[\/.-]\s*(\d{4})/);
            if(d && /date/i.test(line)) date = `${d[3]}-${d[2].padStart(2, "0")}-${d[1].padStart(2, "0")}`;
        }
        if(!store){
            const s = line.match(/(\d{3,5})\s*P[O0]S\s*\d/i);
            if(s) store = s[1];
        }

        const cat = dssCategoryOf(line);
        if(!cat) return;
        const amounts = dssAmounts(line);
        if(!amounts.length) return;

        const total = amounts[amounts.length - 1];
        const parts = amounts.slice(0, -1);
        const rowOk = parts.length > 0 && dssCents(parts.reduce((t, n) => t + n, 0)) === dssCents(total);

        const partsSum = parts.length ? parts.reduce((t, n) => t + n, 0) : null;

        if(cat === "gross"){
            if(gross === null || (!grossRowOk && rowOk)){ gross = total; grossRowOk = rowOk; grossAlt = rowOk ? null : partsSum; }
            return;
        }
        /* A category read twice: keep the row whose POS columns add up. */
        if(values[cat] === undefined || (!rows[cat] && rowOk)){
            values[cat] = total;
            rows[cat] = rowOk;
            alt[cat] = rowOk ? null : partsSum;
        }
    });

    /* One misread Total: where its own POS columns give the one value that
       makes the categories equal Total Gross Sales, take that value
       (two separate readings agree). Only when exactly one such fix exists. */
    const sumOf = v => Object.values(v).reduce((t, n) => t + n, 0);
    let fixed = "";
    if(gross !== null && dssCents(sumOf(values)) !== dssCents(gross)){
        const fixes = [];
        if(grossAlt !== null && dssCents(sumOf(values)) === dssCents(grossAlt)) fixes.push(["gross", grossAlt]);
        Object.keys(alt).forEach(k => {
            if(alt[k] === null) return;
            const v = Object.assign({}, values, { [k]: alt[k] });
            if(dssCents(sumOf(v)) === dssCents(gross)) fixes.push([k, alt[k]]);
        });
        if(fixes.length === 1){
            const [k, v] = fixes[0];
            if(k === "gross") gross = v; else values[k] = v;
            fixed = k;
        }
    }

    return { values, gross, rows, date, store, fixed };
}

/* ==========================================
   AUTO TOTALS (scan and hand entry)
========================================== */

function dssNum(id){
    const v = parseFloat(String(dssEl(id)?.value ?? "").replace(/,/g, ""));
    return isFinite(v) ? v : 0;
}

function dssRecalc(from){
    const any = DSS_CATS.some(c => String(dssEl(c[2])?.value ?? "").trim() !== "");
    if(from === "category"){
        if(!any) return;
        const total = DSS_CATS.reduce((t, c) => t + dssNum(c[2]), 0);
        dssEl("dsTotalSales").value = total.toFixed(2);
    }
    if(from === "category" || from === "total"){
        if(String(dssEl("dsTotalSales")?.value ?? "").trim() === "") return;
        const merch = dssNum("dsTotalSales") - dssNum("dsServices");
        dssEl("dsTotalMerchandiseSales").value = merch.toFixed(2);
    }
    if(typeof calculateDailySales === "function") calculateDailySales();
}

function dssBindForm(){
    const total = dssEl("dsTotalSales");
    if(!total || total.dataset.dssBound) return;
    total.dataset.dssBound = "1";
    DSS_CATS.forEach(c => dssEl(c[2])?.addEventListener("input", () => { dssRecalc("category"); dssClearCount(); }));
    total.addEventListener("input", () => dssRecalc("total"));
}

function dssClearCount(){
    const el = dssEl("dsScanCount");
    if(el && !el.hidden && !el.dataset.keep) el.hidden = true;
}

/* ==========================================
   MODAL
========================================== */

function dssStep(name){
    ["dssCam", "dssBusy", "dssReview"].forEach(id => { dssEl(id).hidden = id !== name; });
}

function dssStopCamera(){
    if(dssStream){ dssStream.getTracks().forEach(t => t.stop()); dssStream = null; }
    const v = dssEl("dssVideo");
    if(v) v.srcObject = null;
}

async function dssStartCamera(){
    const msg = dssEl("dssCamMsg");
    const cap = dssEl("dssCapture");
    msg.hidden = true;
    cap.disabled = true;

    if(!navigator.mediaDevices?.getUserMedia){
        msg.textContent = "Camera is not available here. Use Upload photo, or take the photo with the camera app first.";
        msg.hidden = false;
        return;
    }
    try{
        dssStream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } },
            audio: false
        });
        const v = dssEl("dssVideo");
        v.srcObject = dssStream;
        await v.play().catch(() => {});
        cap.disabled = false;
    }catch(err){
        msg.textContent = err && err.name === "NotAllowedError"
            ? "Camera access was refused. Allow the camera for this site, or use Upload photo."
            : "The camera could not start. Use Upload photo.";
        msg.hidden = false;
    }
}

function dsScanOpen(){
    dssBindForm();
    const modal = dssEl("dsScanModal");
    if(!modal) return;
    /* Out of any transformed page container, so the overlay covers the screen. */
    document.querySelectorAll("body > #dsScanModal").forEach(m => { if(m !== modal) m.remove(); });
    document.body.appendChild(modal);
    modal.hidden = false;
    document.body.classList.add("dss-open");
    dssStep("dssCam");
    dssStartCamera();
    setTimeout(() => modal.querySelector(".dss-x")?.focus(), 30);
}

function dsScanClose(){
    dssStopCamera();
    const modal = dssEl("dsScanModal");
    if(modal) modal.hidden = true;
    document.body.classList.remove("dss-open");
    dssEl("dsScanBtn")?.focus();
}

function dsScanAgain(){
    dssStep("dssCam");
    dssStartCamera();
}

/* Photo → canvas, grey and large enough for small print. */
function dssPrepare(source, w, h){
    const scale = Math.min(3, Math.max(1, 2000 / Math.max(w, 1)));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const d = img.data;
    for(let i = 0; i < d.length; i += 4){
        const g = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        d[i] = d[i + 1] = d[i + 2] = g;
    }
    ctx.putImageData(img, 0, 0);
    return canvas;
}

function dssLoadScript(src){
    return new Promise((resolve, reject) => {
        if(window.Tesseract) return resolve();
        const s = document.createElement("script");
        s.src = src;
        s.onload = () => resolve();
        s.onerror = () => reject(new Error("load"));
        document.head.appendChild(s);
    });
}

async function dssRead(canvas){
    dssStep("dssBusy");
    dssEl("dssBusyMsg").textContent = "Reading the report…";
    try{
        if(!dssWorker){
            dssEl("dssBusyMsg").textContent = "Preparing the reader (first time only)…";
            await dssLoadScript(DSS_TESSERACT);
            dssWorker = await Tesseract.createWorker("eng", 1, { langPath: DSS_LANG_PATH });
            await dssWorker.setParameters({ tessedit_pageseg_mode: "6", preserve_interword_spaces: "1" });
            dssEl("dssBusyMsg").textContent = "Reading the report…";
        }
        const { data } = await dssWorker.recognize(canvas);
        dssResult = dssParse(data.text);
        dssRenderReview();
    }catch(err){
        console.error("Scan PSA Report:", err);
        dssStep("dssCam");
        const msg = dssEl("dssCamMsg");
        msg.textContent = "The report could not be read. Check the internet connection and try again.";
        msg.hidden = false;
    }
}

function dssCapture(){
    const v = dssEl("dssVideo");
    if(!v || !v.videoWidth) return;
    const canvas = dssPrepare(v, v.videoWidth, v.videoHeight);
    dssStopCamera();
    dssRead(canvas);
}

function dssFromFile(file){
    if(!file) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
        const canvas = dssPrepare(img, img.naturalWidth, img.naturalHeight);
        URL.revokeObjectURL(url);
        dssStopCamera();
        dssRead(canvas);
    };
    img.onerror = () => {
        URL.revokeObjectURL(url);
        const msg = dssEl("dssCamMsg");
        msg.textContent = "That file is not a picture the browser can open.";
        msg.hidden = false;
    };
    img.src = url;
}

/* ==========================================
   CHECK AMOUNTS
========================================== */

function dssEsc(v){
    return String(v ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));
}

function dssRenderReview(){
    const r = dssResult;
    dssStep("dssReview");

    dssEl("dssRows").innerHTML = DSS_CATS.map(([key, label, , field], i) => {
        const v = r.values[key];
        const miss = v === undefined;
        return `<tr class="${miss ? "is-missing" : ""}">
            <td>${i + 1}&nbsp; ${dssEsc(label)}</td>
            <td class="num"><input type="text" inputmode="decimal" data-dss-key="${key}" aria-label="${dssEsc(label)} amount"
                value="${miss ? "" : dssMoney(v).replace(/,/g, "")}" placeholder="${miss ? "Not on report" : ""}"></td>
            <td class="dss-field">${dssEsc(field)}${miss ? " (0.00)" : ""}</td>
        </tr>`;
    }).join("");

    /* Store and business date on the report against the form. */
    const chips = [];
    if(r.date){
        const form = dssEl("dsBusinessDate")?.value || "";
        const shown = r.date.split("-").reverse().join("/");
        chips.push(!form || form === r.date
            ? `<span class="dss-chip is-ok">✓ Business Date ${shown}${form ? " matches" : ""}</span>`
            : `<span class="dss-chip is-warn">! Report date ${shown} is not the Business Date</span>`);
    }
    if(r.store){
        const form = String(dssEl("dsStoreNo")?.value || "").replace(/\D/g, "");
        const same = form && form.padStart(4, "0") === r.store.padStart(4, "0");
        chips.push(!form || same
            ? `<span class="dss-chip is-ok">✓ Store ${dssEsc(r.store)}${form ? " matches" : ""}</span>`
            : `<span class="dss-chip is-warn">! Report is for store ${dssEsc(r.store)}, not ${dssEsc(form)}</span>`);
    }
    dssEl("dssChips").innerHTML = chips.join("");
    dssEl("dssChips").hidden = !chips.length;

    dssEl("dssRows").querySelectorAll("input").forEach(inp => inp.addEventListener("input", dssCheck));
    dssCheck();
}

function dssReviewValues(){
    const out = {};
    dssEl("dssRows").querySelectorAll("input[data-dss-key]").forEach(inp => {
        const t = inp.value.trim();
        if(t === "") return;
        const v = parseFloat(t.replace(/,/g, ""));
        out[inp.dataset.dssKey] = isFinite(v) ? v : NaN;
    });
    return out;
}

function dssCheck(){
    const vals = dssReviewValues();
    const gross = dssResult?.gross;
    const bad = Object.values(vals).some(v => isNaN(v) || v < 0);
    const count = Object.keys(vals).length;
    const sum = Object.values(vals).reduce((t, v) => t + (isNaN(v) ? 0 : v), 0);
    const box = dssEl("dssCheck");
    const apply = dssEl("dssApply");

    let ok = false;
    if(!count){
        box.className = "dss-check is-bad";
        box.innerHTML = "<strong>No category was read.</strong> Scan again with the table inside the frame, flat and in good light.";
    }else if(bad){
        box.className = "dss-check is-bad";
        box.innerHTML = "<strong>Check the amounts.</strong> One of them is not a number.";
    }else if(gross === null || gross === undefined){
        box.className = "dss-check is-bad";
        box.innerHTML = `<strong>Total Gross Sales was not read.</strong> Sum of categories ${dssMoney(sum)}. Scan again so the Total Gross Sales line is in the photo.`;
    }else if(dssCents(sum) === dssCents(gross)){
        ok = true;
        box.className = "dss-check is-ok";
        box.innerHTML = `<span><strong>Totals match</strong> · Sum of categories ${dssMoney(sum)} = Total Gross Sales ${dssMoney(gross)}</span><span aria-hidden="true">✓</span>`;
    }else{
        box.className = "dss-check is-bad";
        box.innerHTML = `<span><strong>Totals do not match</strong> · Sum of categories ${dssMoney(sum)} vs Total Gross Sales ${dssMoney(gross)} (difference ${dssMoney(sum - gross)}). Correct the amount that differs from the report, or scan again.</span>`;
    }
    apply.disabled = !ok;
    return ok;
}

function dsScanApply(){
    if(!dssCheck()) return;
    const vals = dssReviewValues();

    DSS_CATS.forEach(([key, , id]) => {
        const el = dssEl(id);
        if(!el) return;
        /* Not on the report: 0.00 */
        el.value = vals[key] === undefined ? "0.00" : vals[key].toFixed(2);
        el.classList.toggle("ds-scanned", vals[key] !== undefined);
    });
    dssRecalc("category");

    const count = dssEl("dsScanCount");
    const n = Object.keys(vals).length;
    count.textContent = `✓ ${n}/${DSS_CATS.length} scanned`;
    count.hidden = false;

    dsScanClose();
}

/* Opening the form again (add or edit) clears the last scan's marks. */
function dsScanReset(){
    const count = dssEl("dsScanCount");
    if(count) count.hidden = true;
    DSS_CATS.forEach(c => dssEl(c[2])?.classList.remove("ds-scanned"));
}

if(typeof document !== "undefined"){
document.addEventListener("click", e => {
    if(e.target.closest && e.target.closest("#dssCapture")) dssCapture();
    const modal = dssEl("dsScanModal");
    if(modal && e.target === modal) dsScanClose();
});

document.addEventListener("change", e => {
    if(e.target && e.target.id === "dssFile"){
        dssFromFile(e.target.files && e.target.files[0]);
        e.target.value = "";
    }
});

document.addEventListener("keydown", e => {
    const modal = dssEl("dsScanModal");
    if(e.key === "Escape" && modal && !modal.hidden) dsScanClose();
});

}

if(typeof module !== "undefined") module.exports = { dssParse, dssAmount, dssCategoryOf };
