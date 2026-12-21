/*************************************************
 * STORE APPS
 * save.js — Save Manual OT claims
 *
 * v2.0 fixes
 * - Double-tapping SAVE could submit the same claim twice; the button is
 *   now locked while a save is running.
 * - showError(result.message) crashed / showed "undefined" when the
 *   server returned no message.
 * - Offline saves are blocked with a clear message instead of a timeout.
 * The payload sent to the backend is unchanged.
 *
 * v2.2 duplicate protection
 * - Every claim sent from this device is remembered (employee type + ID +
 *   actual date) for OT_HISTORY_DAYS. Sending the same claim again asks
 *   for confirmation first.
 * - A timeout / lost connection no longer says "try again": the claim may
 *   already be saved, so the user is told to check first, and a retry is
 *   confirmed like any other repeat.
 *************************************************/

let otSaveInFlight = false;

const OT_HISTORY_KEY = "storeAppsOtSubmitted";
const OT_HISTORY_DAYS = 62;

function otClaimKey(data){
    return [data.employeeType, String(data.employeeId || "").toUpperCase(), data.actualDate].join("|");
}

function otReadHistory(){
    try{
        const raw = JSON.parse(localStorage.getItem(OT_HISTORY_KEY) || "{}");
        const cutoff = Date.now() - OT_HISTORY_DAYS * 86400000;
        Object.keys(raw).forEach(k => { if(!raw[k] || raw[k].at < cutoff) delete raw[k]; });
        return raw;
    }catch(_){
        return {};
    }
}

function otRemember(data, state){
    try{
        const history = otReadHistory();
        history[otClaimKey(data)] = { at: Date.now(), state, firstIn: data.firstIn, lastOut: data.lastOut };
        localStorage.setItem(OT_HISTORY_KEY, JSON.stringify(history));
    }catch(_){ /* storage full / private mode: guard is best-effort */ }
}

function otDisplayDate(iso){
    const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return m ? `${m[3]}/${m[2]}/${m[1]}` : String(iso || "");
}

async function otConfirmRepeat(data, previous){
    const who = `${data.employeeName || "This employee"} (${data.employeeId})`;
    const when = new Date(previous.at).toLocaleString("en-GB", { day:"2-digit", month:"2-digit", year:"numeric", hour:"2-digit", minute:"2-digit" });
    const what = previous.state === "uncertain"
        ? `A claim for ${who} on ${otDisplayDate(data.actualDate)} was sent at ${when}, but the server did not confirm it. It may already be saved.`
        : `A claim for ${who} on ${otDisplayDate(data.actualDate)} was already saved from this device at ${when}.`;

    if(typeof Swal === "undefined"){
        return window.confirm(what + "\n\nSubmit another claim anyway?");
    }

    const result = await Swal.fire({
        icon: "warning",
        title: "Possible duplicate claim",
        text: what + " Submit another claim anyway?",
        showCancelButton: true,
        reverseButtons: true,
        focusCancel: true,
        confirmButtonText: "Submit anyway",
        cancelButtonText: "Cancel",
        confirmButtonColor: "#0B7A3B",
        cancelButtonColor: "#64748B"
    });

    return !!result.isConfirmed;
}

function otVal(id){
    const el = document.getElementById(id);
    return el ? String(el.value || "").trim() : "";
}

async function submitOTClaim(formId, buttonId, data){

    if(otSaveInFlight) return;
    if(!validateForm(formId)) return;

    const today = new Date();
    const todayISO = [today.getFullYear(), String(today.getMonth()+1).padStart(2,"0"), String(today.getDate()).padStart(2,"0")].join("-");
    if(data.actualDate && data.actualDate > todayISO){
        showError("Actual Date cannot be in the future.");
        return;
    }

    if(!checkInternet()) return;

    otSaveInFlight = true;

    const previous = otReadHistory()[otClaimKey(data)];

    if(previous){
        const proceed = await otConfirmRepeat(data, previous);
        if(!proceed){
            otSaveInFlight = false;
            return;
        }
    }

    const btn = document.getElementById(buttonId);
    const label = btn ? btn.innerHTML : "";

    if(btn){
        btn.disabled = true;
        btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Saving…';
    }

    beginDatabaseLoading();

    let result;

    try{
        result = await callAPI("saveData", data);
    }catch(err){
        result = { status:false, message: err?.message || "Unable to connect to server." };
    }finally{
        endDatabaseLoading();
        otSaveInFlight = false;
        if(btn){
            btn.disabled = false;
            btn.innerHTML = label;
        }
    }

    if(result && result.status){
        otRemember(data, "saved");
        showSuccess(result.message || "Claim saved successfully.");
        resetForm(formId);
        if(typeof otListAfterSave === "function") otListAfterSave(data);
        const prefix = formId === "fullTimerForm" ? "ft" : formId === "partTimerForm" ? "pt" : "fw";
        if(typeof updateReportNoState === "function") updateReportNoState(prefix);
    }else if(result && result.transport){
        /* The request may have reached the server: never invite a blind retry. */
        otRemember(data, "uncertain");
        showWarning("The server did not confirm this claim in time. It may already be saved, so please check the claim records before submitting it again.");
    }else{
        showError(result?.message || "Save failed. Please try again.");
    }
}

/* ==========================================
   SAVE FULL TIMER
========================================== */

function saveFullTimer(){

    return submitOTClaim("fullTimerForm", "btnSaveFT", {
        employeeType: "Full Timer",
        om: otVal("ft_om"),
        fm: otVal("ft_fm"),
        unit: otVal("ft_unit"),
        employeeId: otVal("ft_employeeId"),
        employeeName: otVal("ft_employeeName"),
        position: otVal("ft_position"),
        actualDate: otVal("ft_actualDate"),
        firstIn: otVal("ft_firstIn"),
        lastOut: otVal("ft_lastOut"),
        workHours: otVal("ft_workHours"),
        appHours: otVal("ft_appHours"),
        approvedOT: otVal("ft_approvedOT"),
        publicHoliday: otVal("ft_publicHoliday"),
        restDay: otVal("ft_restDay"),
        nightShift: otVal("ft_nightShift"),
        reason: otVal("ft_reason"),
        reportNo: otVal("ft_reportNo"),
        reasonOT: otVal("ft_reasonOT"),
        remark: otVal("ft_remark")
    });

}

/* ==========================================
   SAVE PART TIMER
========================================== */

function savePartTimer(){

    return submitOTClaim("partTimerForm", "btnSavePT", {
        employeeType: "Part Timer",
        om: otVal("pt_om"),
        fm: otVal("pt_fm"),
        unit: otVal("pt_unit"),
        employeeId: otVal("pt_employeeId"),
        employeeName: otVal("pt_employeeName"),
        actualDate: otVal("pt_actualDate"),
        firstIn: otVal("pt_firstIn"),
        lastOut: otVal("pt_lastOut"),
        workHours: otVal("pt_workHours"),
        floorHours: otVal("pt_floorHours"),
        firstFour: otVal("pt_firstFour"),
        secondFour: otVal("pt_secondFour"),
        afterEight: otVal("pt_afterEight"),
        publicHoliday: otVal("pt_publicHoliday"),
        restDay: otVal("pt_restDay"),
        reason: otVal("pt_reason"),
        reportNo: otVal("pt_reportNo"),
        reasonOT: otVal("pt_reasonOT"),
        remark: otVal("pt_remark")
    });

}

/* ==========================================
   SAVE FOREIGN WORKER
========================================== */

function saveForeignWorker(){

    return submitOTClaim("foreignWorkerForm", "btnSaveFW", {
        employeeType: "Foreign Worker",
        om: otVal("fw_om"),
        fm: otVal("fw_fm"),
        unit: otVal("fw_unit"),
        employeeId: otVal("fw_employeeId"),
        employeeName: otVal("fw_employeeName"),
        position: otVal("fw_position"),
        actualDate: otVal("fw_actualDate"),
        firstIn: otVal("fw_firstIn"),
        lastOut: otVal("fw_lastOut"),
        workHours: otVal("fw_workHours"),
        appHours: otVal("fw_appHours"),
        approvedOT: otVal("fw_approvedOT"),
        publicHoliday: otVal("fw_publicHoliday"),
        restDay: otVal("fw_restDay"),
        replacementLeave: otVal("fw_replacementLeave"),
        reason: otVal("fw_reason"),
        reportNo: otVal("fw_reportNo"),
        reasonOT: otVal("fw_reasonOT"),
        remark: otVal("fw_remark")
    });

}
