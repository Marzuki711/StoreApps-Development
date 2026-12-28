/*************************************************
 * STORE APPS
 * script-init.js
 *
 * APPLICATION INITIALIZATION
 * - Loads HTML components
 * - Binds events once
 * - Restores the session for the current tab
 *
 * Navigation lives in router.js, UI helpers in ui.js,
 * search in script-search.js, calculations in calculator.js,
 * saving in save.js.
 *************************************************/

async function initializeApplication(){

    try{

        /* ==========================
           LOAD ALL COMPONENTS
        ========================== */

        await Promise.all([
            loadComponent("components/login.html","loginContainer"),
            loadComponent("components/home.html","homeContainer"),
            loadComponent("components/fulltimer.html","fullTimerContainer"),
            loadComponent("components/parttimer.html","partTimerContainer"),
            loadComponent("components/foreignworker.html","foreignWorkerContainer"),
            loadComponent("components/user-management.html","userManagementContainer"),
            loadComponent("components/daily-sales.html","dailySalesContainer"),
            loadComponent("components/management.html","managementContainer"),
            loadComponent("components/attendance.html","attendanceContainer"),
            loadComponent("components/employee-record.html","employeeRecordContainer"),
            loadComponent("components/headcount.html","headcountContainer")
        ]);

        if(typeof initRouter === "function") initRouter();
        if(typeof initUserManagementUI === "function") initUserManagementUI();
        if(typeof initAccountPermission === "function") initAccountPermission();

        initAllPasswordToggle();
        initConnectionStatus();

        /* ==========================
           LOGIN
        ========================== */

        const loginForm = document.getElementById("loginForm");

        if(loginForm){
            loginForm.addEventListener("submit", function(event){
                event.preventDefault();
                loginSystem();
            });
        }else{
            document.getElementById("btnLogin")?.addEventListener("click", loginSystem);
        }

        /* ==========================
           HEADER / ACCOUNT
        ========================== */

        document.getElementById("btnLogout")?.addEventListener("click", logout);
        document.getElementById("btnAccount")?.addEventListener("click", toggleAccountMenu);
        document.getElementById("btnChangePassword")?.addEventListener("click", openChangePassword);

        /* ==========================
           EMPLOYEE SEARCH
        ========================== */

        [
            ["btnSearchFT","ft_employeeId"],
            ["btnSearchPT","pt_employeeId"],
            ["btnSearchFW","fw_employeeId"]
        ].forEach(([buttonId,inputId])=>{

            const button = document.getElementById(buttonId);
            const input = document.getElementById(inputId);

            if(!button || !input) return;

            button.addEventListener("click", ()=>{
                /* Pad before searching so "123" and blur-formatting agree. */
                const digits = input.value.replace(/\D/g,"");
                if(digits) input.value = digits.padStart(8,"0");
                searchEmployee(input.value.trim(), button);
            });

            input.addEventListener("keydown", e=>{
                if(e.key === "Enter"){
                    e.preventDefault();
                    button.click();
                }
            });

        });

        /* ==========================
           NUMBER ONLY + ID FORMAT
        ========================== */

        ["ft","pt","fw"].forEach(prefix=>{
            numberOnly(document.getElementById(prefix + "_unit"), 4);
            numberOnly(document.getElementById(prefix + "_employeeId"), 8);
            formatEmployeeID(document.getElementById(prefix + "_employeeId"));
        });

        /* ==========================
           CALCULATIONS
        ========================== */

        const calcBindings = {
            calculateFullTimer: ["ft_position","ft_firstIn","ft_lastOut"],
            calculatePartTimer: ["pt_firstIn","pt_lastOut"],
            calculateForeignWorker: ["fw_firstIn","fw_lastOut"]
        };

        Object.keys(calcBindings).forEach(fnName=>{
            calcBindings[fnName].forEach(id=>{
                const el = document.getElementById(id);
                if(!el) return;
                el.addEventListener("change", window[fnName]);
                el.addEventListener("input", window[fnName]);
            });
        });

        /* Report number is only needed for a system/device malfunction. */
        ["ft","pt","fw"].forEach(prefix=>{
            const reason = document.getElementById(prefix + "_reason");
            if(reason){
                reason.addEventListener("change", ()=>updateReportNoState(prefix));
                updateReportNoState(prefix);
            }
        });

        /* ==========================
           RESET / SAVE
        ========================== */

        document.getElementById("btnResetFT")?.addEventListener("click",()=>confirmResetForm("fullTimerForm"));
        document.getElementById("btnResetPT")?.addEventListener("click",()=>confirmResetForm("partTimerForm"));
        document.getElementById("btnResetFW")?.addEventListener("click",()=>confirmResetForm("foreignWorkerForm"));

        document.getElementById("btnSaveFT")?.addEventListener("click",saveFullTimer);
        document.getElementById("btnSavePT")?.addEventListener("click",savePartTimer);
        document.getElementById("btnSaveFW")?.addEventListener("click",saveForeignWorker);

        /* ==========================
           STATIC TEXT
        ========================== */

        document.querySelectorAll("[data-year]").forEach(el=>{ el.textContent = new Date().getFullYear(); });
        document.querySelectorAll("[data-app-version]").forEach(el=>{
            el.textContent = (typeof CONFIG !== "undefined" && CONFIG.VERSION) || "2.0";
        });

        /* ==========================
           INITIAL SCREEN
           Restore the session of this browser tab, otherwise show login.
        ========================== */

        const restored = typeof restoreSession === "function" ? restoreSession() : false;

        if(restored){
            let lastView = "home";
            try{ lastView = sessionStorage.getItem("storeAppsView") || "home"; }catch(e){}

            const openers = {
                "home": showHome,
                "management": openManagement,
                "daily-sales": () => openDailySales(),
                "manual-ot": openManualOT,
                "attendance": () => openAttendance(),
                "employee-record": () => openEmployeeRecord(),
                "headcount": () => openHeadcount(),
                "user-management": openUserManagement
            };

            (openers[lastView] || showHome)();

            if(appCurrentView === "" ) showHome();
        }else{
            showLogin();
        }

    }catch(error){

        console.error("APP INIT ERROR:",error);
        showLogin();

    }finally{

        document.body.classList.remove("is-booting");

    }

}

/* Run correctly whether script loads before OR after DOMContentLoaded */
if(document.readyState === "loading"){
    document.addEventListener("DOMContentLoaded",initializeApplication,{once:true});
}else{
    initializeApplication();
}

/* ==========================================
   NUMBER ONLY
========================================== */

function numberOnly(input, maxLength){

    if(!input) return;

    input.addEventListener("input", function(){
        this.value = this.value.replace(/\D/g,"").substring(0,maxLength);
    });

}

/* ==========================================
   EMPLOYEE ID FORMAT (pad to 8 digits)
========================================== */

function formatEmployeeID(input){

    if(!input) return;

    input.addEventListener("blur", function(){
        const value = this.value.replace(/\D/g,"");
        if(value !== ""){
            this.value = value.padStart(8,"0");
        }
    });

}

/* ==========================================
   REPORT NUMBER STATE
========================================== */

function isReportNoRequired(prefix){
    const reason = document.getElementById(prefix + "_reason");
    return !!reason && /malfunction/i.test(reason.value || "");
}

function updateReportNoState(prefix){
    const input = document.getElementById(prefix + "_reportNo");
    if(!input) return;

    const required = isReportNoRequired(prefix);
    const field = input.closest(".col-6, .col-4, .col-12, .field");

    input.placeholder = required ? "Required for device malfunction" : "Not required";
    field?.classList.toggle("is-optional", !required);

    if(!required){
        input.classList.remove("input-error");
    }
}

/* ==========================================
   CONNECTION STATUS
========================================== */

function initConnectionStatus(){

    const banner = document.getElementById("offlineBanner");
    const pill = document.getElementById("appConnection");

    const update = ()=>{
        const online = navigator.onLine;
        if(banner) banner.hidden = online;
        if(pill){
            pill.classList.toggle("is-offline", !online);
            const label = pill.querySelector("span");
            if(label) label.textContent = online ? "Online" : "Offline";
        }
    };

    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    update();
}

/* ==========================================
   REGISTER SERVICE WORKER
========================================== */

if("serviceWorker" in navigator && location.protocol !== "file:"){

    window.addEventListener("load", () => {
        navigator.serviceWorker
            .register("./sw.js")
            .catch(err => console.warn("Service worker:", err));
    });

}
