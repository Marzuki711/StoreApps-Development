/*
 * Store Apps
 * Daily Sales
 *
 * IMPORTANT:
 * Daily Sales uses DAILY_SALES_API_URL.
 * It does NOT use CONFIG.WEB_APP_URL.
 */

let dsStores = [];
let dsRows = [];
// ADDITIVE: dedicated master-store cache for Store Not Submitted.
let dsSubmissionMasterStores = [];
let dsEditId = "";
let dsSelectedDate = "";
let dsSaveInFlight = false;


/* ==========================================
   DAILY SALES API
========================================== */

/*
 * Performance + reliability layer (v2.0)
 * --------------------------------------
 * Home, Management and Daily Sales each request the Daily Sales list for
 * many dates (MTD + this week + last week). Before v2.0 a single login sent
 * ~70 parallel requests to Apps Script, many for the same date, which is
 * slow and can hit Apps Script's simultaneous-execution limit (timeouts).
 *
 *  - Read actions ("get…") are cached for DS_CACHE_TTL_MS and identical
 *    in-flight requests are shared.
 *  - At most DS_MAX_CONCURRENT requests run at the same time.
 *  - Any write action (e.g. saveDailySales) clears the cache.
 *
 * Duplicate protection (v2.2)
 * ---------------------------
 *  - Writes get a longer timeout. Apps Script often finishes the save
 *    AFTER a short client timeout, and the user then pressed Save again,
 *    creating the same record twice.
 *  - getDailySalesList responses are de-duplicated per Store No + Business
 *    Date (the last row wins), so existing duplicates in the sheet no
 *    longer double-count totals. The number hidden is returned as
 *    response.duplicateCount.
 */
const DS_CACHE_TTL_MS = 2 * 60 * 1000;
const DS_MAX_CONCURRENT = 8;

/*
 * Saved copy on this device (v2.3)
 * --------------------------------
 * Read results are also kept in localStorage per user. When the app opens
 * again (refresh, next login) the saved copy is shown at once and a fresh
 * copy is fetched in the background; if it differs, a
 * "storeapps:ds-updated" event lets the visible page re-render.
 * The saved copy is removed on logout and after any save.
 */
const DS_STORE_PREFIX = "storeAppsDsCache:";
const DS_STORE_MAX_ENTRIES = 90;
const DS_STORE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const dsRevalidated = new Set();
let dsUpdatedTimer = null;
const DS_TIMEOUT_MS = 25000;
const DS_WRITE_TIMEOUT_MS = 90000;

const dsApiCache = new Map();
let dsApiActive = 0;
const dsApiQueue = [];

function dsClearApiCache() {
    dsApiCache.clear();
    dsRevalidated.clear();
    dsStoreClearAll(true);
}

function dsStoreUser() {
    try {
        const u = JSON.parse(sessionStorage.getItem("currentUser") || "null");
        return u && u.username ? String(u.username).toLowerCase() : "";
    } catch (_) {
        return "";
    }
}

function dsStoreRead() {
    const user = dsStoreUser();
    if (!user) return null;
    try {
        return JSON.parse(localStorage.getItem(DS_STORE_PREFIX + user) || "{}");
    } catch (_) {
        return {};
    }
}

function dsStoreGet(key) {
    const all = dsStoreRead();
    const hit = all && all[key];
    if (!hit || Date.now() - hit.t > DS_STORE_MAX_AGE_MS) return null;
    return hit;
}

function dsStorePut(key, result) {
    const user = dsStoreUser();
    if (!user) return;
    try {
        const all = dsStoreRead() || {};
        all[key] = { t: Date.now(), r: result };
        const keys = Object.keys(all);
        if (keys.length > DS_STORE_MAX_ENTRIES) {
            keys.sort((a, b) => all[a].t - all[b].t)
                .slice(0, keys.length - DS_STORE_MAX_ENTRIES)
                .forEach(k => delete all[k]);
        }
        localStorage.setItem(DS_STORE_PREFIX + user, JSON.stringify(all));
    } catch (_) {
        /* Storage full or blocked: the app still works without it. */
    }
}

/* keepStores: after a save the store list is still valid. */
function dsStoreClearAll(keepStores) {
    try {
        Object.keys(localStorage)
            .filter(k => k.indexOf(DS_STORE_PREFIX) === 0)
            .forEach(k => {
                if (!keepStores) { localStorage.removeItem(k); return; }
                const all = JSON.parse(localStorage.getItem(k) || "{}");
                Object.keys(all).forEach(key => { if (key.indexOf("getDailySalesStores|") !== 0) delete all[key]; });
                localStorage.setItem(k, JSON.stringify(all));
            });
    } catch (_) { /* ignore */ }
}

function dsAnnounceUpdate() {
    clearTimeout(dsUpdatedTimer);
    dsUpdatedTimer = setTimeout(() => {
        window.dispatchEvent(new CustomEvent("storeapps:ds-updated"));
    }, 400);
}

function dsKeyDate(value) {
    const text = String(value || "").trim();
    const dmy = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}`;
    const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
    return iso ? `${iso[1]}-${iso[2]}-${iso[3]}` : text;
}

function dsStoreKey(value) {
    return String(value ?? "").trim().toUpperCase();
}

/* One record per Store No + Business Date; the last occurrence wins. */
function dsDedupeRows(rows) {
    const byKey = new Map();
    (rows || []).forEach(function (row) {
        const key = dsStoreKey(row && row.storeNo) + "|" + dsKeyDate(row && row.businessDate);
        byKey.delete(key);
        byKey.set(key, row);
    });
    return [...byKey.values()];
}

/* Fresh (uncached) lookup of the saved record for a store on a date. */
async function dsFindExisting(storeNo, businessDate) {
    const businessDateISO = dsKeyDate(businessDate);
    const user = dsGetCurrentUser() || {};
    const response = await callDailySalesAPI(
        "getDailySalesList",
        { username: user.username || "", role: user.role || "", date: businessDateISO },
        { fresh: true }
    );
    if (!response || !response.status || !Array.isArray(response.rows)) {
        return { ok: false, message: response && response.message };
    }
    const row = response.rows.find(function (item) {
        return dsStoreKey(item.storeNo) === dsStoreKey(storeNo) &&
            dsKeyDate(item.businessDate) === dsKeyDate(businessDateISO);
    });
    return { ok: true, row: row || null };
}

function dsRunLimited(task, priority) {
    return new Promise((resolve, reject) => {
        const run = () => {
            dsApiActive++;
            task().then(resolve, reject).finally(() => {
                dsApiActive--;
                const next = dsApiQueue.shift();
                if (next) next();
            });
        };
        if (dsApiActive < DS_MAX_CONCURRENT) {
            run();
        } else if (priority) {
            dsApiQueue.unshift(run);
        } else {
            dsApiQueue.push(run);
        }
    });
}

async function dsFetchDailySales(url, action, data, timeoutMs) {

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs || DS_TIMEOUT_MS);

    try {

        /*
         * Do NOT set Content-Type: application/json — that would trigger a
         * CORS preflight which Apps Script Web Apps do not answer. A plain
         * string body keeps this a "simple" request; Apps Script reads it
         * from e.postData.contents.
         */
        const response = await fetch(url, {
            method: "POST",
            body: JSON.stringify({ action: action, data: data }),
            redirect: "follow",
            signal: controller.signal
        });

        if (!response.ok) {
            throw new Error("Server error (HTTP " + response.status + ")");
        }

        const text = await response.text();

        let parsed;

        try {
            parsed = JSON.parse(text);
        } catch (_) {
            throw new Error("The Daily Sales server returned an unexpected response.");
        }

        if (action === "getDailySalesList" && parsed && Array.isArray(parsed.rows)) {
            const unique = dsDedupeRows(parsed.rows);
            parsed.duplicateCount = parsed.rows.length - unique.length;
            parsed.rows = unique;
        }

        return parsed;

    } catch (err) {

        if (err.name === "AbortError") {
            return { status: false, timeout: true, transport: true, message: "Daily Sales server timeout. Please try again." };
        }

        return {
            status: false,
            transport: true,
            message: err && err.message ? err.message : "Daily Sales API request failed."
        };

    } finally {
        clearTimeout(timeout);
    }
}

/*
 * Opening Date rule (v2.4): list rows dated before their store's Opening
 * Date are removed here, once, for every page (Home, Management, Daily
 * Sales). Uses the cached store list; if it cannot be loaded the rows are
 * returned unchanged.
 */
async function callDailySalesAPI(action, data = {}, options = {}) {

    const result = dsCallDailySalesRaw(action, data, options);

    if (action !== "getDailySalesList" || typeof storeFilterRowsByOpening !== "function") {
        return result;
    }

    const [list, stores] = await Promise.all([
        result,
        dsCallDailySalesRaw(
            "getDailySalesStores",
            { username: data.username || "", role: data.role || "" },
            { priority: !!options.priority }
        ).catch(() => null)
    ]);

    if (!list || !list.status || !Array.isArray(list.rows) || !stores || !stores.status || !Array.isArray(stores.stores)) {
        return list;
    }

    const rows = storeFilterRowsByOpening(list.rows, stores.stores);

    return rows.length === list.rows.length ? list : { ...list, rows: rows };
}

async function dsCallDailySalesRaw(action, data = {}, options = {}) {

    const url =
        typeof CONFIG !== "undefined" && CONFIG.DAILY_SALES_API_URL
            ? CONFIG.DAILY_SALES_API_URL
            : "";

    if (!url) {
        return { status: false, message: "Daily Sales API URL is not configured." };
    }

    if (!navigator.onLine) {
        return { status: false, message: "No internet connection. Please reconnect and try again." };
    }

    const isRead = /^get/i.test(String(action));

    if (!isRead) {
        dsClearApiCache();
        return dsRunLimited(() => dsFetchDailySales(url, action, data, DS_WRITE_TIMEOUT_MS));
    }

    const key = action + "|" + JSON.stringify(data);
    const cached = dsApiCache.get(key);

    if (!options.fresh && cached && (Date.now() - cached.time) < DS_CACHE_TTL_MS) {
        return cached.promise;
    }

    const fetchFresh = (priority, background) => {
        const promise = dsRunLimited(() => dsFetchDailySales(url, action, data), priority);
        if (!background) dsApiCache.set(key, { time: Date.now(), promise: promise });

        /* Never cache failures. */
        promise.then(result => {
            if (!result || !result.status) {
                if (dsApiCache.get(key)?.promise === promise) dsApiCache.delete(key);
                return;
            }
            if (background) dsApiCache.set(key, { time: Date.now(), promise: promise });
            const before = dsStoreGet(key);
            dsStorePut(key, result);
            if (before && JSON.stringify(before.r) !== JSON.stringify(result)) {
                dsAnnounceUpdate();
            }
        });

        return promise;
    };

    /* Saved copy on this device: show it now, refresh it in the background. */
    if (!options.fresh) {
        const saved = dsStoreGet(key);
        if (saved && saved.r && saved.r.status) {
            const quick = Promise.resolve(saved.r);
            dsApiCache.set(key, { time: Date.now(), promise: quick });
            if (!dsRevalidated.has(key)) {
                dsRevalidated.add(key);
                fetchFresh(false, true);
            }
            return quick;
        }
    }

    return fetchFresh(!!options.priority);
}


/* ==========================================
   LIST LOADING
========================================== */

function dsSetListLoading(show) {

    let overlay =
        document.getElementById(
            "dsListLoading"
        );

    if (!overlay) {

        overlay =
            document.createElement("div");

        overlay.id =
            "dsListLoading";

        overlay.innerHTML = `
            <div class="ds-list-loading-box">
                <i class="fa-solid fa-spinner fa-spin"></i>
                <span>Loading Daily Sales...</span>
            </div>
        `;

        overlay.style.position = "absolute";
        overlay.style.inset = "0";
        overlay.style.display = "none";
        overlay.style.alignItems = "center";
        overlay.style.justifyContent = "center";
        overlay.style.background = "rgba(15,23,42,.10)";
        overlay.style.backdropFilter = "blur(3px)";
        overlay.style.zIndex = "20";
        overlay.style.borderRadius = "18px";
        overlay.style.fontSize = "14px";
        overlay.style.minHeight = "220px";
        overlay.style.fontWeight = "700";
        overlay.style.color = "#334155";

        const box =
            overlay.querySelector(
                ".ds-list-loading-box"
            );

        box.style.display = "flex";
        box.style.alignItems = "center";
        box.style.gap = "10px";
        box.style.padding = "16px 20px";
        box.style.borderRadius = "14px";
        box.style.background = "#fff";
        box.style.boxShadow =
            "0 12px 30px rgba(15,23,42,.18)";
        box.style.border = "1px solid rgba(11,122,59,.12)";

        const spinner = overlay.querySelector("i");
        if(spinner){
            spinner.style.color = "#0B7A3B";
            spinner.style.fontSize = "18px";
        }

        const tableBody =
            document.getElementById(
                "dsTableBody"
            );

        const table =
            tableBody?.closest("table");

        const tableCard =
            table?.closest(".ds-card");

        if (tableCard) {
            const position =
                getComputedStyle(tableCard).position;

            if (position === "static") {
                tableCard.style.position =
                    "relative";
            }

            tableCard.appendChild(overlay);
        }
    }

    if (overlay) {
        overlay.style.display =
            show ? "flex" : "none";
    }
}


/* ==========================================
   CURRENT USER
========================================== */


function dsGetCurrentUser() {

    if (
        typeof getCurrentUser === "function"
    ) {
        return getCurrentUser();
    }

    if (
        typeof currentUser !== "undefined" &&
        currentUser
    ) {
        return currentUser;
    }

    try {
        return JSON.parse(
            sessionStorage.getItem(
                "currentUser"
            ) || "null"
        );
    } catch (e) {
        return null;
    }
}


/* ==========================================
   PERMISSION
========================================== */

function dsHasAccess() {

    return typeof requirePermission === "function"
        ? requirePermission("daily_sales")
        : true;
}


/* ==========================================
   OPEN DAILY SALES
========================================== */

async function openDailySales() {

    dsSetFormLabels();

    if (typeof showView === "function") {
        if (!showView("daily-sales")) {
            return;
        }
    } else if (!dsHasAccess()) {
        return;
    }

    await dsLoad();
}


/* ==========================================
   LOAD DAILY SALES
========================================== */

async function dsLoad(
    dateOverride = ""
) {

    const user =
        dsGetCurrentUser() || {};

    const username =
        user.username || "";

    dsSelectedDate =
        dateOverride ||
        dsSelectedDate ||
        dsYesterdayISO();

    const listData = {

        username:
            username,

        role:
            user.role || "",

        date:
            dsSelectedDate
    };

    dsSetListLoading(true);

    try {

        let storeResponse = {
            status: true,
            stores: dsStores
        };

        if (!dsStores.length) {

            storeResponse =
                await callDailySalesAPI(
                    "getDailySalesStores",
                    {
                        username:
                            username,

                        role:
                            user.role || ""
                    }
                );
        }

        const listResponse =
            await callDailySalesAPI(
                "getDailySalesList",
                listData
            );

        if (!storeResponse?.status) {

            dsShowError(
                storeResponse?.message ||
                "Unable to load Store data."
            );

            return;
        }

        if (!listResponse?.status) {

            dsShowError(
                listResponse?.message ||
                "Unable to load Daily Sales."
            );

            return;
        }

        dsStores =
            storeResponse.stores ||
            dsStores ||
            [];

        dsRows =
            listResponse.rows || [];

        dsEnsureDateFilter();

        dsPopulateStoreSelect();
        dsRenderTable();

        dsShowDuplicateNotice(listResponse.duplicateCount || 0);

        // ADDITIVE ONLY: refresh the full Area/master store list for the
        // Store Not Submitted section. This is kept separate from the
        // existing Daily Sales list/store logic so no existing function
        // behaviour is changed.
        try {
            const masterResponse =
                await callDailySalesAPI(
                    "getDailySalesStores",
                    {
                        username: username,
                        role: user.role || ""
                    }
                );

            if (masterResponse?.status) {
                dsSubmissionMasterStores =
                    Array.isArray(masterResponse.stores)
                        ? masterResponse.stores
                        : [];

                dsRenderNotSubmittedStores();
            }
        } catch (_) {
            // Existing Daily Sales loading must not be affected.
        }

    } finally {

        dsSetListLoading(false);
    }
}

/* Tell admins when the sheet holds duplicate rows that the list hides. */
function dsShowDuplicateNotice(count) {

    const table = document.getElementById("dsTableBody")?.closest("table");
    const host = table?.parentElement;

    if (!host) {
        return;
    }

    let notice = document.getElementById("dsDuplicateNotice");

    if (!count) {
        if (notice) notice.remove();
        return;
    }

    if (!notice) {
        notice = document.createElement("div");
        notice.id = "dsDuplicateNotice";
        notice.className = "ds-duplicate-notice";
        notice.setAttribute("role", "status");
        host.parentElement.insertBefore(notice, host);
    }

    notice.innerHTML =
        '<i class="fa-solid fa-triangle-exclamation"></i>' +
        `<span>${count} duplicate record${count === 1 ? "" : "s"} for this date ` +
        `${count === 1 ? "was" : "were"} found in the sheet. Only the latest record per store is shown and counted.</span>`;
}

/* ==========================================
   DATE FILTER
========================================== */

function dsTodayISO() {

    const now =
        new Date();

    const year =
        now.getFullYear();

    const month =
        String(
            now.getMonth() + 1
        ).padStart(2, "0");

    const day =
        String(
            now.getDate()
        ).padStart(2, "0");

    return (
        year +
        "-" +
        month +
        "-" +
        day
    );
}

function dsYesterdayISO() {

    const date =
        new Date();

    date.setDate(
        date.getDate() - 1
    );

    const year =
        date.getFullYear();

    const month =
        String(
            date.getMonth() + 1
        ).padStart(2, "0");

    const day =
        String(
            date.getDate()
        ).padStart(2, "0");

    return (
        year +
        "-" +
        month +
        "-" +
        day
    );
}

function dsFormatDisplayDate(iso) {

    const value = String(iso || "");
    const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);

    if (!match) {
        return value;
    }

    return `${match[3]}/${match[2]}/${match[1]}`;
}



function dsEnsureDateFilter() {

    const search =
        document.getElementById(
            "dsSearch"
        );

    if (!search) {
        return;
    }

    const toolbar =
        search.closest(
            ".ds-toolbar"
        );

    if (!toolbar) {
        return;
    }

    /*
     * Keep Business Date and Search on the same horizontal row.
     * The date label stays above the date controls, while the
     * search field is vertically aligned with the date input.
     */
    toolbar.style.display = "grid";
    toolbar.style.gridTemplateColumns =
        "360px minmax(320px, 1fr) auto";
    toolbar.style.columnGap = "24px";
    toolbar.style.alignItems = "end";

    /* Responsive UI only: keep date/search fully inside the card. */
    const dsApplyDateResponsiveLayout = function () {
        /* matchMedia follows the screen; innerWidth grows with anything too wide on a phone. */
        const mobile = window.matchMedia("(max-width: 700px)").matches;
        if (mobile) {
            toolbar.style.gridTemplateColumns = "minmax(0, 1fr)";
            toolbar.style.rowGap = "12px";
        } else {
            toolbar.style.gridTemplateColumns =
                "360px minmax(320px, 1fr) auto";
            toolbar.style.rowGap = "0";
        }
    };
    dsApplyDateResponsiveLayout();
    if (!toolbar.dataset.dsDateResponsiveBound) {
        window.addEventListener("resize", dsApplyDateResponsiveLayout);
        toolbar.dataset.dsDateResponsiveBound = "1";
    }

    let filter =
        document.getElementById(
            "dsDateFilterWrap"
        );

    if (!filter) {

        filter =
            document.createElement(
                "div"
            );

        filter.id =
            "dsDateFilterWrap";

        filter.style.display =
            "flex";

        filter.style.flexDirection =
            "column";

        filter.style.alignItems =
            "flex-start";

        filter.style.gap =
            "8px";

        filter.style.minWidth =
            "0";

        const label =
            document.createElement(
                "span"
            );

        label.textContent =
            "Business Date:";

        label.style.fontSize =
            "13px";

        label.style.fontWeight =
            "700";

        label.style.color =
            "#334155";

        const input =
            document.createElement(
                "input"
            );

        input.type =
            "text";

        input.id =
            "dsDateFilter";

        input.inputMode =
            "numeric";

        input.autocomplete =
            "off";

        input.readOnly =
            true;

        input.setAttribute(
            "aria-readonly",
            "true"
        );

        input.placeholder =
            "dd/mm/yyyy";

        input.maxLength =
            10;

        input.style.height =
            "44px";

        input.style.boxSizing =
            "border-box";

        input.style.border =
            "1px solid #CBD5E1";

        input.style.borderRadius =
            "10px";

        input.style.padding =
            "0 12px";

        input.style.background =
            "#fff";

        input.style.color =
            "#172033";

        input.style.fontSize =
            "14px";

        input.style.outline =
            "none";

        input.style.fontWeight =
            "500";

        input.style.cursor =
            "pointer";

        input.value =
            dsFormatDisplayDate(
                dsSelectedDate ||
                dsYesterdayISO()
            );

        input.addEventListener(
            "input",
            function () {

                const digits =
                    String(input.value || "")
                        .replace(/\D/g, "")
                        .slice(0, 8);

                if (digits.length > 4) {
                    input.value =
                        digits.slice(0, 2) + "/" +
                        digits.slice(2, 4) + "/" +
                        digits.slice(4);
                } else if (digits.length > 2) {
                    input.value =
                        digits.slice(0, 2) + "/" +
                        digits.slice(2);
                } else {
                    input.value = digits;
                }
            }
        );

        input.addEventListener(
            "change",
            async function () {

                const m =
                    String(input.value || "")
                        .match(/^(\d{2})\/(\d{2})\/(\d{4})$/);

                if (!m) {
                    input.value =
                        dsFormatDisplayDate(
                            dsSelectedDate ||
                            dsYesterdayISO()
                        );
                    return;
                }

                const iso = `${m[3]}-${m[2]}-${m[1]}`;
                const d = new Date(iso + "T00:00:00");

                if (
                    Number.isNaN(d.getTime()) ||
                    d.getFullYear() !== Number(m[3]) ||
                    d.getMonth() + 1 !== Number(m[2]) ||
                    d.getDate() !== Number(m[1])
                ) {
                    input.value =
                        dsFormatDisplayDate(
                            dsSelectedDate ||
                            dsYesterdayISO()
                        );
                    return;
                }

                dsSelectedDate = iso;
                await dsLoad(iso);
            }
        );

        const picker = document.createElement("input");
        picker.type = "date";
        picker.tabIndex = -1;
        picker.setAttribute("aria-hidden", "true");
        picker.style.position = "absolute";
        picker.style.opacity = "0";
        picker.style.pointerEvents = "none";
        picker.style.width = "1px";
        picker.style.height = "1px";

        picker.addEventListener(
            "change",
            async function () {
                if (!picker.value) return;
                dsSelectedDate = picker.value;
                input.value = dsFormatDisplayDate(picker.value);
                await dsLoad(picker.value);
            }
        );

        const calendarIcon =
            document.createElement("span");

        calendarIcon.className =
            "ds-date-filter-icon";

        calendarIcon.setAttribute(
            "aria-hidden",
            "true"
        );

        calendarIcon.innerHTML =
            '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
            '<rect x="3" y="4" width="18" height="17" rx="2"></rect>' +
            '<path d="M16 2v4M8 2v4M3 9h18"></path>' +
            '</svg>';

        input.addEventListener(
            "click",
            function () {
                picker.value =
                    dsSelectedDate ||
                    dsYesterdayISO();
                if (typeof picker.showPicker === "function") {
                    picker.showPicker();
                }
            }
        );

        const dateControls =
            document.createElement(
                "div"
            );

        dateControls.style.position =
            "relative";

        dateControls.style.width =
            "100%";

        dateControls.style.minWidth =
            "0";

        dateControls.style.boxSizing =
            "border-box";
        dateControls.style.height = "54px";
        dateControls.style.maxWidth = "360px";
        dateControls.style.overflow = "visible";

        calendarIcon.style.position = "absolute";
        calendarIcon.style.right = "14px";
        calendarIcon.style.top = "50%";
        calendarIcon.style.transform = "translateY(-50%)";
        calendarIcon.style.width = "22px";
        calendarIcon.style.height = "22px";
        calendarIcon.style.display = "flex";
        calendarIcon.style.alignItems = "center";
        calendarIcon.style.justifyContent = "center";
        calendarIcon.style.color = "#172033";
        calendarIcon.style.pointerEvents = "none";
        calendarIcon.style.zIndex = "2";

        /* Keep the native picker physically inside the date field.
           UI positioning only; picker behavior remains unchanged. */
        picker.style.position = "absolute";
        picker.style.right = "0";
        picker.style.top = "0";
        picker.style.width = "1px";
        picker.style.height = "1px";
        picker.style.opacity = "0";
        picker.style.pointerEvents = "none";
        picker.style.zIndex = "0";

        input.style.width =
            "100%";
        input.style.height = "54px";
        input.style.minWidth = "0";

        input.style.boxSizing = "border-box";
        input.style.padding = "0 46px 0 16px";
        input.style.borderRadius = "14px";
        input.style.border = "1px solid #CBD5E1";
        input.style.background = "#fff";

        dateControls.appendChild(
            input
        );

        dateControls.appendChild(
            picker
        );

        dateControls.appendChild(
            calendarIcon
        );

        filter.appendChild(
            label
        );

        filter.appendChild(
            dateControls
        );

        const searchWrap =
            search.closest(
                ".ds-search"
            );

        if (searchWrap) {

            toolbar.insertBefore(
                filter,
                searchWrap
            );

        } else {

            toolbar.insertBefore(
                filter,
                search
            );
        }
    }

    const searchWrap =
        search.closest(
            ".ds-search"
        );

    if (filter) {
        filter.style.gridColumn = "1";
        filter.style.gridRow = "1";
    }

    if (searchWrap) {
        searchWrap.style.gridColumn = "2";
        searchWrap.style.gridRow = "1";
        searchWrap.style.alignSelf = "end";
        searchWrap.style.width = "100%";
        searchWrap.style.boxSizing = "border-box";
    }

    const count =
        document.getElementById(
            "dsCount"
        );

    if (count) {
        count.style.gridColumn = "3";
        count.style.gridRow = "1";
        count.style.alignSelf = "center";
        count.style.whiteSpace = "nowrap";
    }

    const dsApplyDateElementResponsiveLayout = function () {
        /* matchMedia follows the screen; innerWidth grows with anything too wide on a phone. */
        const mobile = window.matchMedia("(max-width: 700px)").matches;
        if (mobile) {
            filter.style.gridColumn = "1";
            filter.style.gridRow = "1";
            filter.style.width = "100%";
            filter.style.maxWidth = "100%";
            const controls = document.getElementById("dsDateFilterWrap")?.querySelector("div");
            if (controls) {
                controls.style.maxWidth = "100%";
                controls.style.width = "100%";
            }
            if (searchWrap) {
                searchWrap.style.gridColumn = "1";
                searchWrap.style.gridRow = "2";
                searchWrap.style.width = "100%";
            }
            if (count) {
                count.style.gridColumn = "1";
                count.style.gridRow = "3";
                count.style.justifySelf = "end";
            }
        } else {
            filter.style.gridColumn = "1";
            filter.style.gridRow = "1";
            filter.style.width = "100%";
            filter.style.maxWidth = "360px";
            const controls = document.getElementById("dsDateFilterWrap")?.querySelector("div");
            if (controls) {
                controls.style.maxWidth = "360px";
                controls.style.width = "100%";
            }
            if (searchWrap) {
                searchWrap.style.gridColumn = "2";
                searchWrap.style.gridRow = "1";
            }
            if (count) {
                count.style.gridColumn = "3";
                count.style.gridRow = "1";
                count.style.justifySelf = "auto";
            }
        }
    };
    dsApplyDateElementResponsiveLayout();

    /* UI ONLY: Business Date height matches Search height. */
    const dsSyncBusinessDateHeight = function () {
        const dateBox = document.getElementById("dsDateFilter");
        const searchBox = document.getElementById("dsSearch");
        const dateControls = document.getElementById("dsDateFilterWrap")?.querySelector("div");

        if (!dateBox || !searchBox) return;

        const h = Math.round(searchBox.getBoundingClientRect().height);
        if (h > 0) {
            dateBox.style.setProperty("height", h + "px", "important");
            if (dateControls) {
                dateControls.style.setProperty("height", h + "px", "important");
            }
        }
    };

    dsSyncBusinessDateHeight();

    if (!toolbar.dataset.dsDateHeightMatchBound) {
        window.addEventListener("resize", dsSyncBusinessDateHeight);
        toolbar.dataset.dsDateHeightMatchBound = "1";
    }

    if (!toolbar.dataset.dsDateElementResponsiveBound) {
        window.addEventListener("resize", dsApplyDateElementResponsiveLayout);
        toolbar.dataset.dsDateElementResponsiveBound = "1";
    }

    const dateInput =
        document.getElementById(
            "dsDateFilter"
        );

    if (dateInput) {

        dateInput.value =
            dsFormatDisplayDate(
                dsSelectedDate ||
                dsYesterdayISO()
            );
    }
}


/* ==========================================
   STORE SELECT
========================================== */

function dsPopulateStoreSelect() {

    const select =
        document.getElementById(
            "dsStoreNo"
        );

    if (!select) {
        return;
    }

    const previous = select.value;

    /*
     * Opening Date rule: only stores already open on the form's Business
     * Date (or today, before a date is picked). When editing an existing
     * record the full list is kept so its store can always be shown.
     */
    const formDate =
        (typeof storeDateISO === "function" && storeDateISO(dsGet("dsBusinessDate"))) ||
        dsTodayISO();

    const available =
        typeof storesOpenOn === "function"
            ? dsStores.filter(function (store) {
                return !!dsEditId || storeIsOpenOn(store, formDate);
            })
            : dsStores;

    select.innerHTML =
        '<option value="">Select Store No</option>';

    [...available]
        .sort(
            function (a, b) {
                const aNo =
                        String(a.storeNo || "")
                            .replace(/\D/g, "");
                    const bNo =
                        String(b.storeNo || "")
                            .replace(/\D/g, "");

                    const aNum =
                        aNo ? Number(aNo) : Number.MAX_SAFE_INTEGER;
                    const bNum =
                        bNo ? Number(bNo) : Number.MAX_SAFE_INTEGER;

                    if (aNum !== bNum) {
                        return aNum - bNum;
                    }

                    return String(a.storeNo || "")
                        .localeCompare(
                            String(b.storeNo || ""),
                            undefined,
                            { sensitivity: "base" }
                        );
            }
        )
        .forEach(
        function (store) {

            const option =
                document.createElement(
                    "option"
                );

            option.value =
                store.storeNo;

            option.textContent =
                `${store.storeNo} - ${store.storeName}`;

            select.appendChild(option);
        }
    );

    if (previous && [...select.options].some(function (o) { return o.value === previous; })) {
        select.value = previous;
    }
}


/* ==========================================
   STORE CHANGED
========================================== */

function dsStoreChanged() {

    const storeNo =
        document.getElementById(
            "dsStoreNo"
        )?.value || "";

    const store =
        dsStores.find(
            function (item) {
                return String(
                    item.storeNo
                ) === String(storeNo);
            }
        );

    [
        "dsStoreName",
        "dsOperatingHour",
        "dsOpeningDate",
        "dsBudgetSales",
        "dsPersonInCharge"
    ].forEach(
        function (id) {
            dsSet(id, "");
        }
    );

    if (!store) {
        return;
    }

    dsSet(
        "dsStoreName",
        store.storeName
    );

    dsSet(
        "dsOperatingHour",
        store.operatingHour
    );

    dsSet(
        "dsOpeningDate",
        store.openingDate
    );

    dsSet(
        "dsBudgetSales",
        dsMoney(store.budgetSales)
    );

    dsSet(
        "dsPersonInCharge",
        store.personInCharge
    );

    dsCalculate();
}


/* ==========================================
   FIELD HELPERS
========================================== */

function dsSet(id, value) {

    const element =
        document.getElementById(id);

    if (element) {
        element.value =
            value ?? "";
    }
}


function dsGet(id) {

    return (
        document.getElementById(id)
            ?.value
            ?.trim() || ""
    );
}


/* ==========================================
   FORM LABEL
========================================== */

function dsSetFormLabels() {

    const fields =
        document.querySelectorAll(
            "#dailySalesFormWrapper label"
        );

    fields.forEach(
        function(label) {

            const text =
                String(
                    label.textContent || ""
                )
                    .trim()
                    .toLowerCase();

            if (
                text === "percentage" ||
                text === "percentage:"
            ) {
                label.textContent =
                    "Food Service %";
            }
        }
    );
}


/* ==========================================
   ADD FORM
========================================== */


function dsOpenAdd() {

    dsSetFormLabels();

    if (!dsHasAccess()) {
        return;
    }

    dsEditId = "";

    dsResetFields();

    dsPopulateStoreSelect();

    document.getElementById(
        "dsFormTitle"
    ).textContent =
        "Add Daily Sales";

    dsSet(
        "dsDailySalesNo",
        "Auto Generate"
    );

    dsSet(
        "dsTransactionSize",
        "0.00"
    );

    dsSet(
        "dsPercentage",
        "0.00%"
    );

    const saveButton =
        document.getElementById(
            "dsSaveButton"
        );

    if (saveButton) {
        saveButton.textContent = "Save";
    }

    dsToggleForm(true);
}


/* ==========================================
   EDIT FORM
========================================== */

function dsOpenEdit(id) {

    dsSetFormLabels();

    if (typeof dsScanReset === "function") dsScanReset();

    if (!dsHasAccess()) {
        return;
    }

    const row =
        dsRows.find(
            function (item) {
                return String(
                    item.dsId
                ) === String(id);
            }
        );

    if (!row) {

        dsShowError(
            "Daily Sales record not found."
        );

        return;
    }

    dsEditId =
        row.dsId;

    dsPopulateStoreSelect();

    document.getElementById(
        "dsFormTitle"
    ).textContent =
        "Edit Daily Sales";

    dsSet(
        "dsDailySalesNo",
        row.dailySalesNo
    );

    dsSet(
        "dsStoreNo",
        row.storeNo
    );

    dsStoreChanged();

    dsSet(
        "dsBusinessDate",
        dsToInputDate(
            row.businessDate
        )
    );

    dsSet(
        "dsTotalSales",
        row.totalSales
    );

    dsSet(
        "dsTotalMerchandiseSales",
        row.totalMerchandiseSales
    );

    dsSet(
        "dsServices",
        row.services
    );

    dsSet(
        "dsFood",
        row.food
    );

    dsSet(
        "dsBeverage",
        row.beverage
    );

    dsSet(
        "dsGeneralMerchandise",
        row.generalMerchandise
    );

    dsSet(
        "dsTobacco",
        row.tobacco
    );

    dsSet(
        "dsSupply",
        row.supply
    );

    dsSet(
        "dsFoodService",
        row.foodService
    );

    dsSet(
        "dsAlcoholic",
        row.alcoholic
    );

    dsSet(
        "dsTotalCustomer",
        row.totalCustomer
    );

    dsCalculate();

    const saveButton =
        document.getElementById(
            "dsSaveButton"
        );

    if (saveButton) {
        saveButton.textContent = "Save";
    }

    dsToggleForm(true);
}


/* ==========================================
   RESET FORM
========================================== */

function dsResetFields() {

    [
        "dsDailySalesNo",
        "dsStoreNo",
        "dsBusinessDate",
        "dsStoreName",
        "dsOperatingHour",
        "dsOpeningDate",
        "dsBudgetSales",
        "dsPersonInCharge",
        "dsTotalSales",
        "dsTotalMerchandiseSales",
        "dsServices",
        "dsFood",
        "dsBeverage",
        "dsGeneralMerchandise",
        "dsTobacco",
        "dsSupply",
        "dsFoodService",
        "dsAlcoholic",
        "dsTotalCustomer",
        "dsTransactionSize",
        "dsPercentage"
    ].forEach(
        function (id) {
            dsSet(id, "");
        }
    );

    dsSet(
        "dsDailySalesNo",
        "Auto Generate"
    );

    dsSet(
        "dsTransactionSize",
        "0.00"
    );

    dsSet(
        "dsPercentage",
        "0.00%"
    );

    if (typeof dsScanReset === "function") dsScanReset();
}


/* ==========================================
   CLOSE FORM
========================================== */

function dsCloseForm() {

    dsToggleForm(false);

    dsEditId = "";
}


function dsToggleForm(show) {

    const wrapper =
        document.getElementById(
            "dailySalesFormWrapper"
        );

    if (!wrapper) {
        return;
    }

    wrapper.style.display =
        show ? "block" : "none";

    if (show) {

        wrapper.scrollIntoView({
            behavior: "smooth",
            block: "start"
        });
    }
}



/* ==========================================
   FORM VALIDATION DIALOG
   UI ONLY — SAVE CORE UNCHANGED
========================================== */

function dsShowValidationFailed(fields) {

    if (!fields || !fields.length) {
        return;
    }

    const items = fields.map(function (field) {
        return `
            <div style="
                display:flex;
                align-items:center;
                gap:8px;
                margin:5px 0;
                padding:8px 10px;
                background:#fff4f4;
                border-left:3px solid #e85b76;
                border-radius:4px;
                color:#555;
                font-size:13px;
                text-align:left;
            ">
                <span style="
                    color:#e85b76;
                    font-weight:700;
                    font-size:16px;
                    line-height:1;
                ">✕</span>
                <span>${dsEsc(field)}</span>
            </div>
        `;
    }).join("");

    const html = `
        <div style="text-align:left;">
            <div style="
                font-size:13px;
                font-weight:600;
                color:#555;
                margin:0 0 14px 0;
            ">
                Please complete the following field(s):
            </div>
            ${items}
        </div>
    `;

    if (typeof Swal !== "undefined") {
        return Swal.fire({
            icon: "error",
            title: "Validation Failed",
            html: html,
            confirmButtonText: "OK",
            confirmButtonColor: "#dc3545",
            width: "390px",
            customClass: {
                popup: "ds-validation-popup"
            }
        });
    }

    alert(
        "Validation Failed\n\n" +
        "Please complete the following field(s):\n\n" +
        fields.map(function(field) {
            return "✕ " + field;
        }).join("\n")
    );
}


/* ==========================================
   SAVE DAILY SALES
========================================== */

async function dsSave() {

    if (!dsHasAccess()) {
        return;
    }

    const storeNo =
        dsGet("dsStoreNo");

    const businessDate =
        dsGet("dsBusinessDate");

    /*
     * Required fields validation.
     * Only empty fields are treated as incomplete.
     * Numeric value 0 remains valid.
     *
     * Auto-generated / calculated fields are intentionally
     * excluded because the existing system fills them.
     */
    const requiredFields = [
        {
            id: "dsStoreNo",
            label: "Store No"
        },
        {
            id: "dsBusinessDate",
            label: "Business Date"
        },
        {
            id: "dsTotalSales",
            label: "Total Sales"
        },
        {
            id: "dsTotalMerchandiseSales",
            label: "Total Merchandise Sales"
        },
        {
            id: "dsServices",
            label: "Services"
        },
        {
            id: "dsFood",
            label: "Food"
        },
        {
            id: "dsBeverage",
            label: "Beverage"
        },
        {
            id: "dsGeneralMerchandise",
            label: "General Merchandise"
        },
        {
            id: "dsTobacco",
            label: "Tobacco"
        },
        {
            id: "dsSupply",
            label: "Supply"
        },
        {
            id: "dsFoodService",
            label: "Food Service"
        },
        {
            id: "dsAlcoholic",
            label: "Alcoholic"
        },
        {
            id: "dsTotalCustomer",
            label: "Total Customer"
        }
    ];

    const incompleteFields =
        requiredFields
            .filter(function (field) {
                return !dsGet(field.id);
            })
            .map(function (field) {
                return field.label;
            });

    if (incompleteFields.length) {

        dsShowValidationFailed(
            incompleteFields
        );

        return;
    }

    /* Opening Date rule: no Daily Sales before the store opens. */
    const formStore = dsStores.find(function (store) {
        return String(store.storeNo) === String(storeNo);
    });

    if (formStore && typeof storeIsOpenOn === "function" && !storeIsOpenOn(formStore, businessDate)) {

        dsShowError(
            `Store ${formStore.storeNo} opens on ${dsFormatDisplayDate(storeOpeningISO(formStore))}. ` +
            "Daily Sales cannot be entered before the Opening Date."
        );

        return;
    }

    if (dsSaveInFlight) {
        return;
    }

    dsSaveInFlight = true;

    const user =
        dsGetCurrentUser() || {};

    const button =
        document.getElementById(
            "dsSaveButton"
        );

    const setButton = function (html) {
        if (button) {
            button.disabled = true;
            button.innerHTML = html;
        }
    };

    setButton('<i class="fa-solid fa-spinner fa-spin"></i> Checking...');

    try {

        /*
         * DUPLICATE GUARD
         * One Daily Sales record per Store No + Business Date. Always ask
         * the server (uncached) before saving: another user or device may
         * have submitted this store since the list was loaded.
         */
        const existing =
            await dsFindExisting(storeNo, businessDate);

        if (!existing.ok) {

            dsShowError(
                "Unable to check for an existing record. Please try again." +
                (existing.message ? " (" + existing.message + ")" : "")
            );

            return;
        }

        if (
            existing.row &&
            String(existing.row.dsId) !== String(dsEditId || "")
        ) {

            const proceed =
                await dsConfirmReplaceExisting(existing.row);

            if (!proceed) {
                return;
            }

            /* Update the existing record instead of adding a second one. */
            dsEditId = existing.row.dsId;
            dsSet("dsDailySalesNo", existing.row.dailySalesNo || "");
        }

        const data = {

            mode:
                dsEditId
                    ? "edit"
                    : "add",

            dsId:
                dsEditId,

            dailySalesNo:
                dsGet("dsDailySalesNo") ===
                "Auto Generate"
                    ? ""
                    : dsGet(
                        "dsDailySalesNo"
                    ),

            storeNo:
                storeNo,

            businessDate:
                businessDate,

            totalSales:
                dsNum("dsTotalSales"),

            totalMerchandiseSales:
                dsNum(
                    "dsTotalMerchandiseSales"
                ),

            services:
                dsNum("dsServices"),

            food:
                dsNum("dsFood"),

            beverage:
                dsNum("dsBeverage"),

            generalMerchandise:
                dsNum(
                    "dsGeneralMerchandise"
                ),

            tobacco:
                dsNum("dsTobacco"),

            supply:
                dsNum("dsSupply"),

            foodService:
                dsNum("dsFoodService"),

            alcoholic:
                dsNum("dsAlcoholic"),

            totalCustomer:
                dsNum("dsTotalCustomer")
        };

        setButton('<i class="fa-solid fa-spinner fa-spin"></i> Saving...');

        let response =
            await callDailySalesAPI(
                "saveDailySales",
                {
                    username:
                        user.username || "",

                    role:
                        user.role || "",

                    data:
                        data
                }
            );

        /*
         * A timeout does not mean the save failed: Apps Script may still
         * have written the row. Check before telling the user to retry.
         */
        if (!response?.status && response?.transport) {

            const verify =
                await dsFindExisting(storeNo, businessDate);

            const num = function (v) {
                return Math.round((Number(String(v ?? "").replace(/,/g, "")) || 0) * 100);
            };

            if (
                verify.ok &&
                verify.row &&
                num(verify.row.totalMerchandiseSales) === num(data.totalMerchandiseSales) &&
                num(verify.row.totalCustomer) === num(data.totalCustomer)
            ) {
                response = { status: true };
            }
        }

        if (!response?.status) {

            dsShowError(
                response?.message ||
                "Unable to save Daily Sales."
            );

            return;
        }

        // Capture the saved values before closing the form.
        const savedReport = dsBuildShareReport();

        await dsShowSaveSuccessDialog(savedReport);

        dsCloseForm();

        await dsLoad(
            dsSelectedDate
        );

    } catch (error) {

        console.error(error);

        dsShowError(
            "Unable to connect to the Daily Sales server."
        );

    } finally {

        dsSaveInFlight = false;

        if (button) {

            button.disabled = false;

            button.textContent = "Save";
        }
    }
}


async function dsConfirmReplaceExisting(row) {

    const message =
        `Store ${row.storeNo} - ${row.storeName || ""} already has Daily Sales for ${row.businessDate}` +
        ` (Merchandise Sales ${dsFormatAmount(String(row.totalMerchandiseSales ?? "").replace(/,/g, ""))}).`;

    if (typeof Swal === "undefined") {
        return window.confirm(message + "\n\nUpdate the existing record with these values?");
    }

    const result = await Swal.fire({
        icon: "warning",
        title: "Already submitted",
        html: dsEsc(message) + "<br><br>Update the existing record with the values you entered?",
        showCancelButton: true,
        reverseButtons: true,
        focusCancel: true,
        confirmButtonText: "Update existing",
        cancelButtonText: "Cancel",
        confirmButtonColor: "#0B7A3B",
        cancelButtonColor: "#64748B"
    });

    return !!result.isConfirmed;
}


/* ==========================================
   SAVE SUCCESS + SHARE REPORT
   LOCKED DAILY SALES CORE
========================================== */

function dsFormatAmount(value) {

    const n = Number(value);

    return Number.isFinite(n)
        ? n.toLocaleString("en-MY", {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2
        })
        : "0.00";
}

function dsBuildShareReport() {

    const storeNo = dsGet("dsStoreNo");
    const storeName = dsGet("dsStoreName");
    const operatingHour = dsGet("dsOperatingHour");
    const openingDate = dsGet("dsOpeningDate");
    const businessDate = dsGet("dsBusinessDate");
    const totalSales = dsNum("dsTotalSales");
    const budgetSales = dsNum("dsBudgetSales");
    const merchandise = dsNum("dsTotalMerchandiseSales");
    const services = dsNum("dsServices");
    const food = dsNum("dsFood");
    const beverage = dsNum("dsBeverage");
    const generalMerchandise = dsNum("dsGeneralMerchandise");
    const tobacco = dsNum("dsTobacco");
    const supply = dsNum("dsSupply");
    const foodService = dsNum("dsFoodService");
    const alcoholic = dsNum("dsAlcoholic");
    const customer = dsNum("dsTotalCustomer");
    const transactionSize = dsNum("dsTransactionSize");
    const percentage = dsNum("dsPercentage");

    const displayStore = storeNo
        ? `#${String(storeNo).replace(/^#/, "")} ${storeName}`.trim()
        : storeName;

    /*
     * SHARE REPORT TEMPLATE — LOCKED
     *
     * Only this report text format is changed.
     * Daily Sales calculation, save, API, validation,
     * search, reset and all other functions remain unchanged.
     *
     * Required format:
     * - blank line between the major sections
     * - NO blank line between "Breakdown by PSA :" and item 1
     * - PSA items numbered 1-8
     * - NO extra spaces after the item number
     * - real newline characters are used
     */

    return [
        `Store No : *${displayStore}*`,
        `Operating Hour : *${operatingHour}*`,
        `Reopening Date : *${openingDate}*`,
        "",
        `Business Date : *${businessDate}*`,
        `Total Sales : *RM${dsFormatAmount(totalSales)}*`,
        `Budget Sales : *RM${dsFormatAmount(budgetSales)}*`,
        `Total Merchandise Sales : *RM${dsFormatAmount(merchandise)}*`,
        "",
        "Breakdown by PSA :",
        `1. Services : ${dsFormatAmount(services)}`,
        `2. Food : ${dsFormatAmount(food)}`,
        `3. Beverages : ${dsFormatAmount(beverage)}`,
        `4. General Merchandise : ${dsFormatAmount(generalMerchandise)}`,
        `5. Tobacco/Alcoholic : ${dsFormatAmount(tobacco)}`,
        `6. Supply : ${dsFormatAmount(supply)}`,
        `7. Food Service : ${dsFormatAmount(foodService)} *(${percentage.toFixed(2)}%)*`,
        `8. Alcoholic : ${dsFormatAmount(alcoholic)}`,
        "",
        `Total Customer : ${customer.toLocaleString("en-MY")}`,
        `Transaction Size : ${transactionSize.toFixed(2)}`
    ].join("\n");
}

async function dsShareReport(report) {

    try {
        if (navigator.share) {
            await navigator.share({
                title: "Daily Sales Report",
                text: report
            });
            return;
        }
    } catch (error) {
        if (error && error.name === "AbortError") return;
        console.warn("Native share unavailable:", error);
    }

    const whatsappUrl =
        "https://wa.me/?text=" + encodeURIComponent(report);

    window.open(whatsappUrl, "_blank", "noopener,noreferrer");
}

async function dsShowSaveSuccessDialog(report) {

    if (typeof Swal !== "undefined") {

        const result = await Swal.fire({
            icon: "success",
            title: "Save Successfully",
            text: "Daily Sales has been saved successfully.",
            showCancelButton: true,
            confirmButtonText: "OK",
            cancelButtonText: "Share Report",
            reverseButtons: true,
            allowOutsideClick: false
        });

        if (result.dismiss === Swal.DismissReason.cancel) {
            await dsShareReport(report);
        }

        return;
    }

    const share = window.confirm(
        "Save Successfully\\n\\nPress OK to continue, or Cancel to Share Report."
    );

    if (!share) {
        await dsShareReport(report);
    }
}

/* ==========================================
   CALCULATIONS
========================================== */

function dsCalculate() {

    const totalMerchandiseSales =
        dsNum(
            "dsTotalMerchandiseSales"
        );

    const customers =
        dsNum(
            "dsTotalCustomer"
        );

    const foodService =
        dsNum(
            "dsFoodService"
        );

    /*
     * Transaction Size =
     * Total Merchandise Sales / Total Customer
     */
    const transactionSize =
        customers > 0
            ? totalMerchandiseSales /
              customers
            : 0;

    /*
     * Percentage =
     * Food Service / Total Merchandise Sales * 100
     */
    const percentage =
        totalMerchandiseSales > 0
            ? (
                foodService /
                totalMerchandiseSales
            ) * 100
            : 0;

    dsSet(
        "dsTransactionSize",
        transactionSize.toFixed(2)
    );

    dsSet(
        "dsPercentage",
        percentage.toFixed(2) + "%"
    );
}


function dsNum(id) {

    const number =
        Number(
            dsGet(id)
                .replace(/,/g, "")
                .replace(/[^\d.-]/g, "")
        );

    return Number.isFinite(number)
        ? number
        : 0;
}


function dsMoney(value) {

    const number =
        Number(
            String(value || "")
                .replace(/,/g, "")
                .replace(/[^\d.-]/g, "")
        );

    if (!Number.isFinite(number)) {
        return "";
    }

    return number.toLocaleString(
        "en-MY",
        {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2
        }
    );
}


/* ==========================================
   DATE
========================================== */

function dsToInputDate(value) {

    const match =
        String(value || "").match(
            /^(\d{2})\/(\d{2})\/(\d{4})$/
        );

    return match
        ? `${match[3]}-${match[2]}-${match[1]}`
        : String(value || "");
}


/* ==========================================
   TABLE
========================================== */

function dsEnsurePercentageHeader() {

    const body =
        document.getElementById(
            "dsTableBody"
        );

    if (!body) {
        return;
    }

    const table =
        body.closest(
            "table"
        );

    if (!table) {
        return;
    }

    const headerRow =
        table.querySelector(
            "thead tr"
        );

    if (!headerRow) {
        return;
    }

    const headers =
        Array.from(
            headerRow.querySelectorAll(
                "th"
            )
        );

    const exists =
        headers.some(
            function(th) {

                return String(
                    th.textContent || ""
                )
                    .trim()
                    .toLowerCase() ===
                    "percentage";
            }
        );

    if (exists) {
        return;
    }

    /*
     * Insert Percentage immediately before Action.
     */
    const actionHeader =
        headers.find(
            function(th) {

                return String(
                    th.textContent || ""
                )
                    .trim()
                    .toLowerCase() ===
                    "action";
            }
        );

    const th =
        document.createElement(
            "th"
        );

    th.textContent =
        "Percentage";

    if (actionHeader) {

        headerRow.insertBefore(
            th,
            actionHeader
        );

    } else {

        headerRow.appendChild(th);
    }
}


function dsEnsureTableHeaders() {

    const body =
        document.getElementById(
            "dsTableBody"
        );

    if (!body) {
        return;
    }

    const table =
        body.closest(
            "table"
        );

    if (!table) {
        return;
    }

    const headerRow =
        table.querySelector(
            "thead tr"
        );

    if (!headerRow) {
        return;
    }

    const headers =
        Array.from(
            headerRow.querySelectorAll(
                "th"
            )
        );

    function headerText(th) {
        return String(
            th.textContent || ""
        )
            .trim()
            .toLowerCase();
    }

    let current =
        Array.from(
            headerRow.querySelectorAll("th")
        );

    const businessDateHeader =
        current.find(
            function(th) {
                return headerText(th) === "business date";
            }
        );

    /*
     * Add Month and Year immediately after
     * Business Date if the original HTML does
     * not already contain them.
     */
    if (
        businessDateHeader &&
        !current.some(
            function(th) {
                return headerText(th) === "month";
            }
        )
    ) {

        const th =
            document.createElement("th");

        th.textContent =
            "Month";

        businessDateHeader.after(th);
    }

    current =
        Array.from(
            headerRow.querySelectorAll("th")
        );

    const monthHeader =
        current.find(
            function(th) {
                return headerText(th) === "month";
            }
        );

    if (
        monthHeader &&
        !current.some(
            function(th) {
                return headerText(th) === "year";
            }
        )
    ) {

        const th =
            document.createElement("th");

        th.textContent =
            "Year";

        monthHeader.after(th);
    }

    /*
     * Percentage must be immediately before Action.
     */
    current =
        Array.from(
            headerRow.querySelectorAll("th")
        );

    if (
        !current.some(
            function(th) {
                return headerText(th) === "percentage";
            }
        )
    ) {

        const actionHeader =
            current.find(
                function(th) {
                    return headerText(th) === "action";
                }
            );

        const th =
            document.createElement("th");

        th.textContent =
            "Percentage";

        if (actionHeader) {
            headerRow.insertBefore(
                th,
                actionHeader
            );
        } else {
            headerRow.appendChild(th);
        }
    }

}


/* ==========================================
   TABLE
========================================== */

function dsRenderTable() {

    const body =
        document.getElementById(
            "dsTableBody"
        );

    const count =
        document.getElementById(
            "dsCount"
        );

    if (!body) {
        return;
    }

    const table =
        body.closest("table");

    const headerRow =
        table?.querySelector("thead tr");

    if (headerRow) {

        headerRow.innerHTML = `
            <th>Store No</th>
            <th>Store Name</th>
            <th>Business Date</th>
            <th class="ds-number">Merchandise Sales</th>
            <th class="ds-number">Customer</th>
            <th class="ds-number">Percentage</th>
            <th>Action</th>
        `;
    }

    const query =
        dsGet("dsSearch")
            .toLowerCase();

    const rows =
        dsRows
            .filter(
                function (row) {

                    return [
                        row.storeNo,
                        row.storeName
                    ]
                        .join(" ")
                        .toLowerCase()
                        .includes(query);
                }
            )
            .sort(
                function (a, b) {
                    const aNo =
                        String(a.storeNo || "")
                            .replace(/\D/g, "");
                    const bNo =
                        String(b.storeNo || "")
                            .replace(/\D/g, "");

                    const aNum =
                        aNo ? Number(aNo) : Number.MAX_SAFE_INTEGER;
                    const bNum =
                        bNo ? Number(bNo) : Number.MAX_SAFE_INTEGER;

                    if (aNum !== bNum) {
                        return aNum - bNum;
                    }

                    return String(a.storeNo || "")
                        .localeCompare(
                            String(b.storeNo || ""),
                            undefined,
                            { sensitivity: "base" }
                        );
                }
            );

    if (count) {

        count.textContent =
            `${rows.length} Record${
                rows.length === 1
                    ? ""
                    : "s"
            }`;
    }

    if (!rows.length) {

        body.innerHTML =
            '<tr><td colspan="7" class="ds-empty">No Daily Sales records found for the selected date.</td></tr>';

        const emptyFoot = table?.querySelector("tfoot#dsTableFoot");
        if (emptyFoot) emptyFoot.innerHTML = "";

        // ADDITIVE: still show stores that have not submitted when there are zero rows.
        dsRenderNotSubmittedStores();
        return;
    }

    body.innerHTML =
        rows.map(
            function (row) {

                const merchandiseSales =
                    Number(
                        String(
                            row.totalMerchandiseSales ??
                            ""
                        )
                            .replace(/,/g, "")
                    ) || 0;

                const budgetSales =
                    Number(
                        String(
                            row.budgetSales ??
                            ""
                        )
                            .replace(/,/g, "")
                    ) || 0;

                /*
                 * LIST Percentage =
                 * Merchandise Sales / Budget Sales * 100
                 */
                const percentage =
                    budgetSales > 0
                        ? (
                            merchandiseSales /
                            budgetSales
                        ) * 100
                        : 0;

                return `
                    <tr>
                        <td>
                            ${dsEsc(
                                row.storeNo
                            )}
                        </td>

                        <td>
                            ${dsEsc(
                                row.storeName
                            )}
                        </td>

                        <td>
                            ${dsEsc(
                                row.businessDate
                            )}
                        </td>

                        <td class="ds-number">
                            ${dsMoney(
                                merchandiseSales
                            )}
                        </td>

                        <td class="ds-number">
                            ${dsEsc(
                                row.totalCustomer
                            )}
                        </td>

                        <td class="ds-number">
                            ${percentage.toFixed(2)}%
                        </td>

                        <td>
                            <button
                                class="ds-edit-btn"
                                type="button"
                                onclick="dsOpenEdit('${dsAttr(row.dsId)}')"
                            >
                                <i class="fa-solid fa-pen"></i>
                                Edit
                            </button>
                        </td>
                    </tr>
                `;
            }
        ).join("");

    /*
     * TABLE SUMMARY — display only.
     * Existing row data/calculations remain unchanged.
     */
    let foot = table?.querySelector("tfoot#dsTableFoot");

    if (!foot && table) {
        foot = document.createElement("tfoot");
        foot.id = "dsTableFoot";
        table.appendChild(foot);
    }

    if (foot) {
        const totalMerchandiseSales = rows.reduce(
            (sum, row) => sum + (Number(String(row.totalMerchandiseSales ?? "").replace(/,/g, "")) || 0),
            0
        );

        const totalCustomer = rows.reduce(
            (sum, row) => sum + (Number(String(row.totalCustomer ?? "").replace(/,/g, "")) || 0),
            0
        );

        const totalBudget = rows.reduce(
            (sum, row) => sum + (Number(String(row.budgetSales ?? "").replace(/,/g, "")) || 0),
            0
        );

        const recordCount = rows.length;
        const avgSales = recordCount ? totalMerchandiseSales / recordCount : 0;
        const avgCustomer = recordCount ? totalCustomer / recordCount : 0;
        const totalPercentage = totalBudget > 0
            ? (totalMerchandiseSales / totalBudget) * 100
            : 0;

        const avgPercentage = recordCount
            ? rows.reduce((sum, row) => {
                const sales = Number(String(row.totalMerchandiseSales ?? "").replace(/,/g, "")) || 0;
                const budget = Number(String(row.budgetSales ?? "").replace(/,/g, "")) || 0;
                return sum + (budget > 0 ? (sales / budget) * 100 : 0);
            }, 0) / recordCount
            : 0;

        foot.innerHTML = `
            <tr class="ds-summary-row">
                <td colspan="3" class="ds-summary-label">
                    <span>TOTAL / AVERAGE</span>
                    <small>${recordCount.toLocaleString("en-MY")} stores submitted</small>
                </td>
                <td class="ds-number ds-summary-value">
                    <strong>${dsMoney(totalMerchandiseSales)}</strong>
                    <small>Avg ${dsMoney(avgSales)}</small>
                </td>
                <td class="ds-number ds-summary-value">
                    <strong>${totalCustomer.toLocaleString("en-MY")}</strong>
                    <small>Avg ${avgCustomer.toLocaleString("en-MY", { maximumFractionDigits: 2 })}</small>
                </td>
                <td class="ds-number ds-summary-value">
                    <strong>${totalPercentage.toFixed(2)}%</strong>
                    <small>Avg ${avgPercentage.toFixed(2)}%</small>
                </td>
                <td></td>
            </tr>
        `;
    }

    // ADDITIVE: render stores that have not submitted for the selected date.
    dsRenderNotSubmittedStores();
}

/* ==========================================
   STORE NOT SUBMITTED — ADDITIVE ONLY
========================================== */

/* ==========================================
   STORE NOT SUBMITTED — SHARE (ADDITIVE ONLY)
========================================== */

function dsGetNotSubmittedStores_() {

    const submitted = new Set(
        (dsRows || []).map(function (row) {
            return String(row.storeNo || "")
                .replace(/\D/g, "")
                .padStart(4, "0")
                .slice(-4);
        }).filter(Boolean)
    );

    let masterStores =
        (Array.isArray(dsSubmissionMasterStores) && dsSubmissionMasterStores.length)
            ? dsSubmissionMasterStores
            : (dsStores || []);

    /* Opening Date rule: a store is not "missing" before it opens. */
    if (typeof storesOpenOn === "function") {
        masterStores = storesOpenOn(masterStores, dsSelectedDate);
    }

    return masterStores
        .filter(function (store) {
            const normalized = String(store.storeNo || "")
                .replace(/\D/g, "")
                .padStart(4, "0")
                .slice(-4);
            return normalized && !submitted.has(normalized);
        })
        .sort(function (a, b) {
            const aNo = String(a.storeNo || "").replace(/\D/g, "");
            const bNo = String(b.storeNo || "").replace(/\D/g, "");
            return (Number(aNo || 999999) - Number(bNo || 999999));
        });
}

async function dsShareNotSubmittedStores() {

    const missing = dsGetNotSubmittedStores_();

    if (!missing.length) {
        return;
    }

    const businessDate =
        dsFormatDisplayDate(dsSelectedDate);

    const lines = [
        "STORE NOT SUBMITTED",
        "Business Date : " + businessDate,
        "Total : " + missing.length + " STORE" + (missing.length === 1 ? "" : "S"),
        "",
        "Store Details :"
    ];

    missing.forEach(function (store, index) {
        lines.push(
            (index + 1) + ". " +
            String(store.storeNo || "").trim() + " - " +
            String(store.storeName || "").trim()
        );
    });

    const text = lines.join("\n");

    try {
        if (navigator.share) {
            await navigator.share({
                title: "Store Not Submitted - " + businessDate,
                text: text
            });
            return;
        }
    } catch (error) {
        if (error && error.name === "AbortError") {
            return;
        }
    }

    try {
        await navigator.clipboard.writeText(text);

        if (typeof Swal !== "undefined") {
            await Swal.fire({
                icon: "success",
                title: "Details Copied",
                text: "Store Not Submitted details have been copied. You can paste them into WhatsApp, Email, Teams or any platform.",
                confirmButtonText: "OK"
            });
        } else {
            alert("Store Not Submitted details copied to clipboard.");
        }
    } catch (error) {
        const fallback = window.prompt(
            "Copy the Store Not Submitted details below:",
            text
        );
        void fallback;
    }
}

function dsRenderNotSubmittedStores() {

    const section = document.getElementById("dsNotSubmittedSection");
    const body = document.getElementById("dsNotSubmittedBody");
    const count = document.getElementById("dsNotSubmittedCount");
    const subtitle = document.getElementById("dsNotSubmittedSubtitle");

    if (!section || !body) {
        return;
    }

    const submitted = new Set(
        (dsRows || []).map(function (row) {
            return String(row.storeNo || "")
                .replace(/\D/g, "")
                .padStart(4, "0")
                .slice(-4);
        }).filter(Boolean)
    );

    // Prefer the dedicated full master-store list. Fall back to the
    // existing store cache only if the additive request has not returned.
    let masterStores =
        (Array.isArray(dsSubmissionMasterStores) && dsSubmissionMasterStores.length)
            ? dsSubmissionMasterStores
            : (dsStores || []);

    /* Opening Date rule: a store is not "missing" before it opens. */
    if (typeof storesOpenOn === "function") {
        masterStores = storesOpenOn(masterStores, dsSelectedDate);
    }

    const missing = masterStores
        .filter(function (store) {
            const normalized = String(store.storeNo || "")
                .replace(/\D/g, "")
                .padStart(4, "0")
                .slice(-4);
            return normalized && !submitted.has(normalized);
        })
        .sort(function (a, b) {
            const aNo = String(a.storeNo || "").replace(/\D/g, "");
            const bNo = String(b.storeNo || "").replace(/\D/g, "");
            return (Number(aNo || 999999) - Number(bNo || 999999));
        });

    if (!missing.length) {
        section.hidden = true;
        body.innerHTML = "";
        if (count) count.textContent = "";
        if (subtitle) subtitle.textContent = "";
        return;
    }

    section.hidden = false;

    if (count) {
        count.textContent = `${missing.length} STORE${missing.length === 1 ? "" : "S"}`;
    }

    if (subtitle) {
        subtitle.textContent = `Stores without Daily Sales submission for ${dsFormatDisplayDate(dsSelectedDate)}`;
    }

    body.innerHTML = missing.map(function (store) {
        return `
            <tr>
                <td>${dsEsc(store.storeNo)}</td>
                <td>${dsEsc(store.storeName)}</td>
            </tr>
        `;
    }).join("");
}

/* ==========================================
   ESCAPE HTML
========================================== */

function dsEsc(value) {

    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}


function dsAttr(value) {

    return String(value ?? "")
        .replace(/'/g, "\\'");
}


/* ==========================================
   ALERT
========================================== */

function dsShowSuccess(message) {

    if (
        typeof showSuccess === "function"
    ) {
        return showSuccess(message);
    }

    if (
        typeof Swal !== "undefined"
    ) {

        return Swal.fire({

            icon: "success",

            title: "SUCCESS",

            text: message,

            confirmButtonColor:
                "#198754"
        });
    }

    alert(message);
}


function dsShowError(message) {

    if (
        typeof showError === "function"
    ) {
        return showError(message);
    }

    if (
        typeof Swal !== "undefined"
    ) {

        return Swal.fire({

            icon: "error",

            title: "VALIDATION",

            text: message,

            confirmButtonColor:
                "#dc3545"
        });
    }

    alert(message);
}


/* ==========================================
   EVENTS
========================================== */

document.addEventListener(
    "input",
    function (event) {

        if (
            event.target?.id ===
            "dsSearch"
        ) {
            dsRenderTable();
        }

        if (
            [
                "dsTotalSales",
                "dsTotalMerchandiseSales",
                "dsFoodService",
                "dsTotalCustomer"
            ].includes(
                event.target?.id
            )
        ) {
            dsCalculate();
        }
    }
);


document.addEventListener(
    "change",
    function (event) {

        if (
            event.target?.id ===
            "dsStoreNo"
        ) {
            dsStoreChanged();
        }
    }
);


/* ==========================================
   UI COMPATIBILITY ALIASES
========================================== */

function onDailySalesStoreChange() {

    if (
        typeof dsStoreChanged ===
        "function"
    ) {
        dsStoreChanged();
    }
}


function openDailySalesForm() {

    if (
        typeof dsOpenAdd ===
        "function"
    ) {
        dsOpenAdd();

    } else if (
        typeof dsToggleForm ===
        "function"
    ) {
        dsToggleForm(true);
    }
}


function closeDailySalesForm() {

    if (
        typeof dsCloseForm ===
        "function"
    ) {
        dsCloseForm();
    }
}


function saveDailySales() {

    if (
        typeof dsSave ===
        "function"
    ) {
        return dsSave();
    }
}


function filterDailySalesTable() {

    if (
        typeof dsRenderTable ===
        "function"
    ) {
        dsRenderTable();
    }
}


function editDailySales(id) {

    if (
        typeof dsOpenEdit ===
        "function"
    ) {
        dsOpenEdit(id);
    }
}


function calculateDailySales() {

    if (
        typeof dsCalculate ===
        "function"
    ) {
        dsCalculate();
    }
}


/* ==========================================
   INITIAL FORM LABEL COMPATIBILITY
========================================== */

document.addEventListener(
    "DOMContentLoaded",
    function () {
        dsSetFormLabels();
    }
);


/* ==========================================
   REFRESH THE VISIBLE PAGE WHEN NEWER DATA ARRIVES (v2.3)
   The first paint may come from the copy saved on this device; when the
   background refresh brings different figures, redraw what is on screen.
========================================== */
window.addEventListener("storeapps:ds-updated", function () {

    const view = typeof appCurrentView !== "undefined" ? appCurrentView : "";

    if (view === "home" && typeof loadHomeSalesDashboard === "function") {
        loadHomeSalesDashboard(typeof homeSalesDate !== "undefined" ? homeSalesDate : "");
        return;
    }

    if (view === "management" && typeof loadManagementSalesDashboard === "function") {
        loadManagementSalesDashboard(typeof mgmtSalesDate !== "undefined" ? mgmtSalesDate : "");
        return;
    }

    if (view === "daily-sales") {
        /* Never redraw under an open form: it would reset the store list. */
        const form = document.getElementById("dailySalesFormWrapper");
        const formOpen = form && form.style.display !== "none";
        if (!formOpen) dsLoad(dsSelectedDate);
    }
});


/* Business Date changed in the form: refresh the store list for that date. */
document.addEventListener("change", function (event) {

    if (!event.target || event.target.id !== "dsBusinessDate") {
        return;
    }

    const select = document.getElementById("dsStoreNo");
    const before = select ? select.value : "";

    dsPopulateStoreSelect();

    if (before && select && select.value !== before) {
        dsStoreChanged();
        dsShowError(
            `Store ${before} is not open yet on ${dsGet("dsBusinessDate")}. Please choose another store or date.`
        );
    }
});
