/*************************************************
 * STORE APPS
 * store-dates.js — store Opening Date rules (v2.4)
 *
 * A store only exists in the app from its Opening Date:
 *  - before that date it is not listed, not counted in store totals,
 *    budgets or APSD denominators, and any Daily Sales rows dated
 *    before it are ignored;
 *  - a store with no (or an unreadable) Opening Date is always shown.
 *************************************************/

const STORE_MONTHS = { jan:1, feb:2, mar:3, apr:4, may:5, jun:6, jul:7, aug:8, sep:9, oct:10, nov:11, dec:12 };

function storeIsoFromParts(y, m, d){
    y = Number(y); m = Number(m); d = Number(d);
    if(y < 100) y += 2000;
    const dt = new Date(y, m - 1, d);
    if(dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return "";
    return `${y}-${String(m).padStart(2,"0")}-${String(d).padStart(2,"0")}`;
}

/* Any date the sheet / API may send → "yyyy-mm-dd" (local date), or "". */
function storeDateISO(value){
    if(value === null || value === undefined || value === "") return "";
    if(value instanceof Date){
        return Number.isNaN(value.getTime()) ? "" : storeIsoFromParts(value.getFullYear(), value.getMonth() + 1, value.getDate());
    }

    const text = String(value).trim();
    let m;

    /* 2026-12-10 */
    if((m = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) return storeIsoFromParts(m[1], m[2], m[3]);

    /* 10/12/2026, 10-12-2026, 10.12.2026 (day first, Malaysian format) */
    if((m = text.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/))) return storeIsoFromParts(m[3], m[2], m[1]);

    /* 10 Dec 2026, 10-Dec-2026 */
    if((m = text.match(/^(\d{1,2})[\s\-]([A-Za-z]{3})[A-Za-z]*[\s\-,]+(\d{4})$/))){
        const mo = STORE_MONTHS[m[2].toLowerCase()];
        return mo ? storeIsoFromParts(m[3], mo, m[1]) : "";
    }

    /* Full timestamps, e.g. a Sheets date sent as JSON
       ("2026-12-09T16:00:00.000Z" is 10 Dec in Malaysia). */
    if(/\d{4}-\d{2}-\d{2}T/.test(text) || /[A-Za-z]{3} [A-Za-z]{3} \d{1,2} \d{4}/.test(text)){
        const dt = new Date(text);
        return Number.isNaN(dt.getTime()) ? "" : storeIsoFromParts(dt.getFullYear(), dt.getMonth() + 1, dt.getDate());
    }

    return "";
}

function storeOpeningISO(store){
    return storeDateISO(store && (store.openingDate ?? store.OpeningDate ?? store.opening_date));
}

/* true when the store is open on dateISO (or has no Opening Date). */
function storeIsOpenOn(store, dateISO){
    const opening = storeOpeningISO(store);
    const day = storeDateISO(dateISO);
    return !opening || !day || opening <= day;
}

function storesOpenOn(stores, dateISO){
    return (Array.isArray(stores) ? stores : []).filter(store => storeIsOpenOn(store, dateISO));
}

/* Number of open stores summed over several dates (store-days). */
function storeOpenDays(stores, dates){
    return (Array.isArray(dates) ? dates : []).reduce((sum, date) => sum + storesOpenOn(stores, date).length, 0);
}

function storeNoKey(value){
    const text = String(value ?? "").trim();
    const digits = text.replace(/\D/g, "");
    return digits ? digits.padStart(4, "0") : text.toUpperCase();
}

/*
 * Drop Daily Sales rows dated before their store's Opening Date.
 * Rows for stores missing from the store list are kept.
 */
function storeFilterRowsByOpening(rows, stores){
    const opening = new Map();
    (Array.isArray(stores) ? stores : []).forEach(store => {
        const iso = storeOpeningISO(store);
        if(iso) opening.set(storeNoKey(store.storeNo), iso);
    });
    if(!opening.size) return Array.isArray(rows) ? rows : [];

    return (Array.isArray(rows) ? rows : []).filter(row => {
        const open = opening.get(storeNoKey(row && row.storeNo));
        const day = storeDateISO(row && row.businessDate);
        return !open || !day || day >= open;
    });
}
