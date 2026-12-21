/*************************************************
 * Store Apps
 * ui.js
 *
 * UI CORE
 * - SweetAlert
 * - Loading
 * - Internet status
 * - HTML component loader
 * - Form switching/reset/validation
 * - Employee info clearing
 * - Search button state
 *
 * This file does NOT load or depend on script.js.
 *************************************************/

/* ==========================================
   SWEET ALERT
========================================== */

const SWAL_BASE = {
    confirmButtonText: "OK",
    allowOutsideClick: false,
    customClass: { popup: "sa-swal" },
    didOpen: function(){
        const container = document.querySelector(".swal2-container");
        if(container) container.style.zIndex = "20000";
    }
};

function showSuccess(message){
    if(typeof Swal === "undefined"){ alert(message || "Saved successfully"); return; }
    Swal.fire({ ...SWAL_BASE, icon:"success", title:"Success", text: message || "Saved successfully", confirmButtonColor:"#16A34A" });
}

function showError(message){
    if(typeof Swal === "undefined"){ alert(message || "Something went wrong"); return; }
    Swal.fire({ ...SWAL_BASE, icon:"error", title:"Please check", text: message || "Something went wrong", confirmButtonColor:"#0B7A3B" });
}

function showWarning(message){
    if(typeof Swal === "undefined"){ alert(message || "Warning"); return; }
    Swal.fire({ ...SWAL_BASE, icon:"warning", title:"Warning", text: message || "", confirmButtonColor:"#D97706" });
}

/* Small non-blocking notification (bottom-right). */
function showToast(message, type){
    if(typeof Swal === "undefined") return;
    Swal.fire({
        toast: true,
        position: "bottom-end",
        icon: type || "success",
        title: message,
        showConfirmButton: false,
        timer: 2600,
        timerProgressBar: true,
        customClass: { popup: "sa-toast" }
    });
}

/* ==========================================
   LOADING
   UI ONLY — keeps the existing show/hide flow.
   The percentage is a visual connection indicator; it does not
   control, delay, or change any API/data operation.
========================================== */

let storeAppsLoadingTimer = null;
let storeAppsLoadingValue = 0;
let storeAppsLoadingRoot = null;
let storeAppsLoadingBodyOverflow = null;
let storeAppsLoadingHtmlOverflow = null;

function lockStoreAppsPageScroll(){
    const html = document.documentElement;
    const body = document.body;

    if(html){
        storeAppsLoadingHtmlOverflow = html.style.overflow;
        html.style.setProperty("overflow","hidden","important");
        html.style.setProperty("overflow-x","hidden","important");
        html.style.setProperty("overflow-y","hidden","important");
        html.classList.add("sa-loading-active");
    }

    if(body){
        storeAppsLoadingBodyOverflow = body.style.overflow;
        body.style.setProperty("overflow","hidden","important");
        body.style.setProperty("overflow-x","hidden","important");
        body.style.setProperty("overflow-y","hidden","important");
        body.classList.add("sa-loading-active");
    }
}

function unlockStoreAppsPageScroll(){
    const html = document.documentElement;
    const body = document.body;

    if(html){
        if(storeAppsLoadingHtmlOverflow){
            html.style.overflow = storeAppsLoadingHtmlOverflow;
        }else{
            html.style.removeProperty("overflow");
        }
        html.style.removeProperty("overflow-x");
        html.style.removeProperty("overflow-y");
        html.classList.remove("sa-loading-active");
    }

    if(body){
        if(storeAppsLoadingBodyOverflow){
            body.style.overflow = storeAppsLoadingBodyOverflow;
        }else{
            body.style.removeProperty("overflow");
        }
        body.style.removeProperty("overflow-x");
        body.style.removeProperty("overflow-y");
        body.classList.remove("sa-loading-active");
    }

    storeAppsLoadingHtmlOverflow = null;
    storeAppsLoadingBodyOverflow = null;
}

function startStoreAppsLoadingProgress(root){
    if(!root) return;

    const percent = root.querySelector(".sa-full-loading-percent");
    const ring = root.querySelector(".sa-full-loading-ring");
    if(!percent || !ring) return;

    if(storeAppsLoadingTimer){
        clearInterval(storeAppsLoadingTimer);
        storeAppsLoadingTimer = null;
    }

    storeAppsLoadingRoot = root;
    storeAppsLoadingValue = 0;
    percent.textContent = "0%";
    ring.style.setProperty("--loading-progress","0deg");
    lockStoreAppsPageScroll();

    /*
     * Visual progress only. It intentionally slows near 90% so the
     * indicator can remain on screen while the real connection runs.
     */
    storeAppsLoadingTimer = setInterval(function(){
        if(storeAppsLoadingValue >= 95) return;

        if(storeAppsLoadingValue < 40){
            storeAppsLoadingValue += 3;
        }else if(storeAppsLoadingValue < 75){
            storeAppsLoadingValue += 2;
        }else{
            storeAppsLoadingValue += 1;
        }

        if(storeAppsLoadingValue > 95){
            storeAppsLoadingValue = 95;
        }

        percent.textContent = storeAppsLoadingValue + "%";
        ring.style.setProperty(
            "--loading-progress",
            ((storeAppsLoadingValue / 100) * 360) + "deg"
        );
    },120);
}

function stopStoreAppsLoadingProgress(root){
    if(storeAppsLoadingTimer){
        clearInterval(storeAppsLoadingTimer);
        storeAppsLoadingTimer = null;
    }

    const target = root || storeAppsLoadingRoot;

    if(target){
        const percent = target.querySelector(".sa-full-loading-percent");
        const ring = target.querySelector(".sa-full-loading-ring");

        /* Complete only when the real existing loading flow ends. */
        if(percent) percent.textContent = "100%";
        if(ring) ring.style.setProperty("--loading-progress","360deg");
    }

    storeAppsLoadingRoot = null;
    unlockStoreAppsPageScroll();
}

let storeAppsDatabaseLoadingDepth = 0;

function beginDatabaseLoading(){
    storeAppsDatabaseLoadingDepth++;
    if(storeAppsDatabaseLoadingDepth === 1){
        showLoading();
    }
}

function endDatabaseLoading(){
    storeAppsDatabaseLoadingDepth = Math.max(0, storeAppsDatabaseLoadingDepth - 1);
    if(storeAppsDatabaseLoadingDepth === 0){
        window.storeAppsForceHideLoading = true;
        hideLoading();
        window.storeAppsForceHideLoading = false;
    }
}

function showLoading(){

    /* Full-screen loading is reserved for database write/update flows. */
    if(storeAppsDatabaseLoadingDepth <= 0) return;

    const loading=document.getElementById("loading");

    if(loading){
        loading.style.display="flex";
        startStoreAppsLoadingProgress(loading);
    }

}

function hideLoading(){

    const loading=document.getElementById("loading");

    if(loading){
        stopStoreAppsLoadingProgress(loading);
        loading.style.display="none";
    }else{
        unlockStoreAppsPageScroll();
    }

}

/* ==========================================
   INTERNET CHECK
========================================== */

function checkInternet(){

    if(!navigator.onLine){

        if(typeof Swal !== "undefined"){

            Swal.fire({
                icon:"error",
                title:"No Internet Connection",
                text:"Please check your internet connection and try again.",
                confirmButtonColor:"#0B7A3B"
            });

        }else{

            alert("No Internet Connection");

        }

        return false;
    }

    return true;
}

/* ==========================================
   HTML COMPONENT LOADER
========================================== */

const componentCache = new Map();

async function loadComponent(file,target){

    try{

        let html=componentCache.get(file);

        if(!html){

            /* Versioned URL: the service worker serves it from the device
               cache, and a new release (new CONFIG.VERSION) fetches it again. */
            const version=typeof CONFIG!=="undefined" && CONFIG.VERSION ? CONFIG.VERSION : Date.now();
            const response=await fetch(file+"?v="+encodeURIComponent(version));

            if(!response.ok){
                throw new Error(file+" not found");
            }

            html=await response.text();

            componentCache.set(file,html);
        }

        const container=document.getElementById(target);

        if(container){
            container.innerHTML=html;
        }

    }catch(err){

        console.error("Component Error :",err);

    }

}

/* ==========================================
   SHOW / HIDE FORM
========================================== */

function showForm(type){

    const ft=document.getElementById("fullTimerForm");
    const pt=document.getElementById("partTimerForm");
    const fw=document.getElementById("foreignWorkerForm");

    if(ft) ft.style.display="none";
    if(pt) pt.style.display="none";
    if(fw) fw.style.display="none";

    switch(type){

        case "Full Timer":

            if(ft) ft.style.display="block";

            break;

        case "Part Timer":

            if(pt) pt.style.display="block";

            break;

        case "Foreign Worker":

            if(fw) fw.style.display="block";

            break;

    }

}

/* ==========================================
   SAFE DOM HELPERS
========================================== */

function setValue(id,value){

    const el=document.getElementById(id);

    if(el){
        el.value=value;
    }

}

function setSelectFirst(id){

    const el=document.getElementById(id);

    if(el){
        el.selectedIndex=0;
    }

}

function focusElement(id){

    const el=document.getElementById(id);

    if(el){
        el.focus();
    }

}

/* ==========================================
   CLEAR EMPLOYEE INFO
========================================== */

function clearEmployeeInfo(employeeType){

    switch(employeeType){

        case "Full Timer":

            setValue("ft_unit","");
            setValue("ft_employeeName","");
            setSelectFirst("ft_position");
            setValue("ft_om","");
            setValue("ft_fm","");
            focusElement("ft_employeeId");

            break;

        case "Part Timer":

            setValue("pt_unit","");
            setValue("pt_employeeName","");
            setValue("pt_om","");
            setValue("pt_fm","");
            focusElement("pt_employeeId");

            break;

        case "Foreign Worker":

            setValue("fw_unit","");
            setValue("fw_employeeName","");
            setSelectFirst("fw_position");
            setValue("fw_om","");
            setValue("fw_fm","");
            focusElement("fw_employeeId");

            break;

    }

}

/* ==========================================
   RESTORE SEARCH BUTTON
========================================== */

function restoreSearchButton(btn){

    if(!btn) return;

    btn.disabled = false;
    btn.classList.remove("loading","is-success");
    btn.style.color = "";
    btn.innerHTML = '<i class="fa-solid fa-magnifying-glass"></i>';

}

/* ==========================================
   RESET FORM
========================================== */

function resetForm(formId){

    const form=document.getElementById(formId);

    if(!form) return;

    form.querySelectorAll("input").forEach(input=>{

        switch(input.type){

            case "text":
            case "date":
            case "time":
            case "number":
            case "email":

                input.value="";

                break;

            case "checkbox":
            case "radio":

                input.checked=false;

                break;

        }

        input.classList.remove("input-error");

    });

    form.querySelectorAll("select").forEach(select=>{

        select.selectedIndex=0;
        select.classList.remove("input-error");

    });

    form.querySelectorAll("textarea").forEach(textarea=>{

        textarea.value="";
        textarea.classList.remove("input-error");

    });

}

/* Ask before wiping a form that has data in it. */
function confirmResetForm(formId){

    const form = document.getElementById(formId);
    if(!form) return;

    const hasData = [...form.querySelectorAll("input, select, textarea")]
        .some(el => !el.readOnly && el.type !== "hidden" && String(el.value || "").trim() !== "");

    if(!hasData || typeof Swal === "undefined"){
        resetForm(formId);
        return;
    }

    Swal.fire({
        icon: "question",
        title: "Clear this form?",
        text: "All values you entered will be removed.",
        showCancelButton: true,
        reverseButtons: true,
        confirmButtonText: "Clear form",
        cancelButtonText: "Keep editing",
        confirmButtonColor: "#0B7A3B",
        cancelButtonColor: "#64748B"
    }).then(result => {
        if(result.isConfirmed){
            resetForm(formId);
            const prefix = formId === "fullTimerForm" ? "ft" : formId === "partTimerForm" ? "pt" : "fw";
            if(typeof updateReportNoState === "function") updateReportNoState(prefix);
            focusElement(prefix + "_employeeId");
        }
    });
}

/* ==========================================
   VALIDATE FORM
========================================== */

function validateForm(formId){

    const form=document.getElementById(formId);

    if(!form) return false;

    let valid=true;
    const missingFields=[];

    const requiredFields=
        form.querySelectorAll("[data-required='true']");

    requiredFields.forEach(field=>{

        field.classList.remove("input-error");

        /* Report Number is only required for a system/device malfunction. */
        const reportMatch = field.id.match(/^(ft|pt|fw)_reportNo$/);

        if(reportMatch){
            const reason = document.getElementById(reportMatch[1] + "_reason");
            if(!reason || !/malfunction/i.test(reason.value || "")){
                return;
            }
        }

        const value=(field.value || "").trim();

        if(value===""){

            valid=false;

            field.classList.add("input-error");

            missingFields.push(
                field.dataset.label ||
                field.getAttribute("name") ||
                "Required field"
            );

        }

    });

    if(!valid){

        const first = form.querySelector(".input-error");
        if(first){
            first.scrollIntoView({ behavior:"smooth", block:"center" });
            setTimeout(()=>first.focus({ preventScroll:true }), 300);
        }

        /* Remove the red outline as soon as the user fixes a field. */
        form.querySelectorAll(".input-error").forEach(el=>{
            el.addEventListener("input", ()=>el.classList.remove("input-error"), { once:true });
            el.addEventListener("change", ()=>el.classList.remove("input-error"), { once:true });
        });

        if(typeof Swal !== "undefined"){
            const esc = v => String(v).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#039;"}[c]));

            Swal.fire({
                icon: "warning",
                title: "Some fields are missing",
                html: '<div class="sa-missing-list">' +
                      missingFields.map(item => '<div><i class="fa-solid fa-circle-exclamation"></i>' + esc(item) + '</div>').join("") +
                      '</div>',
                confirmButtonText: "OK",
                confirmButtonColor: "#0B7A3B",
                customClass: { popup: "sa-swal" }
            });
        }

    }

    return valid;

}
