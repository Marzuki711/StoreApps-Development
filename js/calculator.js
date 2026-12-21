/*************************************************
 * STORE APPS
 * calculator.js — Manual OT calculations
 *
 * v2.0 fixes
 * - Times were parsed with new Date("2000-01-01 08:00"). Safari / iOS
 *   (and the installed iPhone PWA) returns "Invalid Date" for that
 *   format, so Work Hours showed "NaN". Times are now parsed as minutes.
 * - Full Timer: when no Position was selected the App Work Hours were 0
 *   and every worked hour became Approved OT. OT now waits for a Position.
 * - Rounding is done on whole minutes to avoid floating-point drift
 *   (e.g. 8h29m59s style artefacts).
 *
 * Business rules are unchanged:
 * - Full Timer: SM/ASM/SC = 8h, SV1/SV2/ASV/CM/FC = 8.5h
 * - Foreign Worker: 12h
 * - Approved OT is rounded DOWN to the nearest 0.5h
 * - Part Timer: floor to 0.5h, split into 1st 4h / 2nd 4h / after 8h
 * - Last Out earlier than First In = shift crosses midnight
 *************************************************/

const FULL_TIMER_APP_HOURS = {
    Sm: 8, Asm: 8, Sc: 8,
    Sv1: 8.5, Sv2: 8.5, Asv: 8.5, Cm: 8.5, Fc: 8.5
};

const FOREIGN_WORKER_APP_HOURS = 12;

/* "HH:MM" or "HH:MM:SS" → minutes after midnight, or null. */
function otParseTime(value){
    const m = String(value || "").match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
    if(!m) return null;

    const h = Number(m[1]);
    const min = Number(m[2]);

    if(h > 23 || min > 59) return null;

    return h * 60 + min;
}

/* Minutes worked between two "HH:MM" values (handles overnight shifts). */
function otWorkedMinutes(firstIn, lastOut){
    const start = otParseTime(firstIn);
    const end = otParseTime(lastOut);

    if(start === null || end === null) return null;

    let diff = end - start;
    if(diff < 0) diff += 24 * 60;

    return diff;
}

/* Round minutes DOWN to the nearest half hour, returned in hours. */
function otFloorHalfHour(minutes){
    return Math.floor(Math.max(0, minutes) / 30) / 2;
}

function otSet(id, value){
    const el = document.getElementById(id);
    if(el) el.value = value;
}

function otGet(id){
    const el = document.getElementById(id);
    return el ? el.value : "";
}

/* ==========================================
   FULL TIMER
========================================== */

function calculateFullTimer(){

    const minutes = otWorkedMinutes(otGet("ft_firstIn"), otGet("ft_lastOut"));

    if(minutes === null){
        otSet("ft_workHours","");
        otSet("ft_appHours","");
        otSet("ft_approvedOT","");
        return;
    }

    otSet("ft_workHours", (minutes / 60).toFixed(2));

    const appHours = FULL_TIMER_APP_HOURS[otGet("ft_position")];

    if(appHours === undefined){
        /* Position unknown → cannot decide approved OT yet. */
        otSet("ft_appHours","");
        otSet("ft_approvedOT","");
        return;
    }

    otSet("ft_appHours", appHours);
    otSet("ft_approvedOT", otFloorHalfHour(minutes - appHours * 60).toFixed(1));
}

/* ==========================================
   PART TIMER
========================================== */

function calculatePartTimer(){

    const minutes = otWorkedMinutes(otGet("pt_firstIn"), otGet("pt_lastOut"));

    if(minutes === null){
        ["pt_workHours","pt_floorHours","pt_firstFour","pt_secondFour","pt_afterEight"]
            .forEach(id => otSet(id,""));
        return;
    }

    otSet("pt_workHours", (minutes / 60).toFixed(2));

    /* Floor to 0.5 hour (same as the Excel sheet) */
    const floorHours = otFloorHalfHour(minutes);
    otSet("pt_floorHours", floorHours.toFixed(1));

    const firstFour = Math.min(floorHours, 4);
    const secondFour = floorHours > 4 ? Math.min(floorHours - 4, 4) : 0;
    const afterEight = floorHours > 8 ? floorHours - 8 : 0;

    otSet("pt_firstFour", firstFour.toFixed(1));
    otSet("pt_secondFour", secondFour.toFixed(1));
    otSet("pt_afterEight", afterEight.toFixed(1));
}

/* ==========================================
   FOREIGN WORKER
========================================== */

function calculateForeignWorker(){

    const minutes = otWorkedMinutes(otGet("fw_firstIn"), otGet("fw_lastOut"));

    if(minutes === null){
        otSet("fw_workHours","");
        otSet("fw_appHours","");
        otSet("fw_approvedOT","");
        return;
    }

    otSet("fw_workHours", (minutes / 60).toFixed(2));
    otSet("fw_appHours", FOREIGN_WORKER_APP_HOURS);
    otSet("fw_approvedOT", otFloorHalfHour(minutes - FOREIGN_WORKER_APP_HOURS * 60).toFixed(1));
}

/* Node / test support */
if(typeof module !== "undefined"){
    module.exports = { otParseTime, otWorkedMinutes, otFloorHalfHour, FULL_TIMER_APP_HOURS };
}
