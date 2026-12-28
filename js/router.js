/*************************************************
 * STORE APPS
 * router.js
 *
 * Single source of truth for which screen is visible.
 * Previously every module (showHome, openManualOT, openManagement,
 * openDailySales, openUserManagement, close* …) hid/showed the other
 * containers by hand, and several of them forgot one (e.g. Daily Sales
 * never hid Management). All navigation now goes through showView().
 *************************************************/

const APP_VIEWS = {
    "home":            { container: "homeContainer",           title: "Dashboard" },
    "management":      { container: "managementContainer",     title: "Management",      permission: "management" },
    "daily-sales":     { container: "dailySalesContainer",     title: "Daily Sales",     permission: "daily_sales" },
    "manual-ot":       { container: "otModule",                title: "Manual OT Claim", permission: "manual_ot" },
    "attendance":      { container: "attendanceContainer",     title: "Attendance",      permission: "attendance" },
    "employee-record": { container: "employeeRecordContainer", title: "Employee Record", permission: "employee_database" },
    "headcount": { container: "headcountContainer", title: "Headcount", permission: "headcount|employee_database" },
    "user-management": { container: "userManagementContainer", title: "User Management", permission: "user_management" }
};

let appCurrentView = "";

function appIsAuthenticated(){
    return typeof getCurrentUser === "function" && !!getCurrentUser();
}

/* Show the full-screen login, hide the application shell. */
function showLogin(){
    const login = document.getElementById("loginContainer");
    const shell = document.getElementById("appShell");

    if(shell) shell.hidden = true;
    if(login) login.style.display = "block";
    if(typeof psaClose === "function") psaClose();
    if(typeof erClose === "function") erClose();

    appCurrentView = "";
    document.body.classList.remove("is-authenticated");
    document.title = "Sign in · Store Apps";

    setTimeout(() => document.getElementById("loginUsername")?.focus(), 50);

    if(typeof warmUpServers === "function") warmUpServers();
}

/*
 * Switch the visible module.
 * Returns false when the view is unknown or the user has no permission.
 */
function showView(name){

    const view = APP_VIEWS[name];
    if(!view) return false;

    /* Dashboard › PSA report overlay sits on <body>: close it when leaving. */
    if(typeof psaClose === "function") psaClose();
    if(typeof erClose === "function") erClose();

    if(!appIsAuthenticated()){
        showLogin();
        return false;
    }

    if(view.permission && typeof requirePermission === "function" && !requirePermission(view.permission)){
        return false;
    }

    const login = document.getElementById("loginContainer");
    const shell = document.getElementById("appShell");

    if(login) login.style.display = "none";
    if(shell) shell.hidden = false;
    document.body.classList.add("is-authenticated");

    Object.keys(APP_VIEWS).forEach(key => {
        const el = document.getElementById(APP_VIEWS[key].container);
        if(el) el.hidden = key !== name;
    });

    /* Sidebar active state */
    document.querySelectorAll(".app-sidebar [data-view]").forEach(btn => {
        const active = btn.getAttribute("data-view") === name;
        btn.classList.toggle("active", active);
        if(active){
            btn.setAttribute("aria-current", "page");
        }else{
            btn.removeAttribute("aria-current");
        }
    });

    const title = document.getElementById("appPageTitle");
    if(title) title.textContent = view.title;
    document.title = view.title + " · Store Apps";

    closeMobileMenu();

    if(appCurrentView !== name){
        window.scrollTo({ top: 0, behavior: "instant" in window ? "instant" : "auto" });
        document.getElementById("appContent")?.scrollTo?.(0, 0);
    }

    appCurrentView = name;

    try{ sessionStorage.setItem("storeAppsView", name); }catch(e){}

    return true;
}

function closeMobileMenu(){
    const toggle = document.getElementById("saMenuToggle");
    if(toggle) toggle.checked = false;
}

/* ==========================================
   PUBLIC NAVIGATION API
   (names kept so existing onclick handlers keep working)
========================================== */

function showHome(){
    if(!showView("home")) return;

    if(typeof initHomeSalesDashboard === "function"){
        initHomeSalesDashboard();
    }
}

function openManualOT(){
    if(!showView("manual-ot")) return;

    const employeeType = document.getElementById("employeeType");

    if(employeeType && !employeeType.value){
        setEmployeeType("Full Timer");
    }

    if(typeof otListOpen === "function") otListOpen();
}

function openManagement(){
    if(!showView("management")) return;

    if(typeof initManagementDashboard === "function"){
        initManagementDashboard();
    }
}

function openUserManagement(){
    if(!showView("user-management")) return;

    if(typeof umLoadUsers === "function"){
        umLoadUsers();
    }
}

/* openDailySales() lives in daily-sales.js and calls showView("daily-sales"). */

function closeUserManagement(){ showHome(); }
function closeDailySales(){ showHome(); }

/* ==========================================
   EMPLOYEE TYPE (segmented control → hidden select)
========================================== */

function setEmployeeType(type){
    const select = document.getElementById("employeeType");
    if(!select) return;

    select.value = type;

    document.querySelectorAll("[data-employee-type]").forEach(btn => {
        const active = btn.getAttribute("data-employee-type") === type;
        btn.classList.toggle("active", active);
        btn.setAttribute("aria-selected", active ? "true" : "false");
    });

    if(typeof showForm === "function"){
        showForm(type);
    }

    if(typeof otListTypeChanged === "function") otListTypeChanged();
}

/* ==========================================
   NAV BINDINGS
========================================== */

function initRouter(){

    if(document.body.dataset.routerBound === "1") return;
    document.body.dataset.routerBound = "1";

    document.addEventListener("click", function(event){

        const nav = event.target.closest("[data-view]");
        if(nav && !nav.disabled && nav.closest(".app-sidebar, [data-nav]")){
            event.preventDefault();
            const target = nav.getAttribute("data-view");
            ({
                "home": showHome,
                "management": openManagement,
                "daily-sales": () => typeof openDailySales === "function" && openDailySales(),
                "manual-ot": openManualOT,
                "attendance": () => typeof openAttendance === "function" && openAttendance(),
                "employee-record": () => typeof openEmployeeRecord === "function" && openEmployeeRecord(),
                "headcount": () => typeof openHeadcount === "function" && openHeadcount(),
                "user-management": openUserManagement
            })[target]?.();
            return;
        }

        const typeBtn = event.target.closest("[data-employee-type]");
        if(typeBtn){
            setEmployeeType(typeBtn.getAttribute("data-employee-type"));
            return;
        }

        if(event.target.closest("[data-action='logout']")){
            if(typeof logout === "function") logout();
        }
    });

    /* Esc closes the mobile drawer */
    document.addEventListener("keydown", function(event){
        if(event.key === "Escape") closeMobileMenu();
    });
}

/* ==========================================
   DESKTOP SIDEBAR HIDE / SHOW (v2.8)
   Default shown; the choice is remembered on this device.
========================================== */
function setSidebarCollapsed(collapsed){
    document.documentElement.classList.toggle("sidebar-collapsed", !!collapsed);
    try{ localStorage.setItem("storeAppsSidebar", collapsed ? "collapsed" : "open"); }catch(e){}

    const btn = document.getElementById("btnSidebarCollapse");
    if(btn){
        const label = collapsed ? "Show sidebar" : "Hide sidebar";
        btn.setAttribute("aria-expanded", collapsed ? "false" : "true");
        btn.setAttribute("aria-label", label);
        btn.title = label + " (Ctrl+B)";
    }

    /* Let tables/charts re-measure after the slide. */
    setTimeout(() => window.dispatchEvent(new Event("resize")), 260);
}

function toggleSidebar(){
    setSidebarCollapsed(!document.documentElement.classList.contains("sidebar-collapsed"));
}

document.addEventListener("click", event => {
    if(event.target.closest && event.target.closest("#btnSidebarCollapse")) toggleSidebar();
});

document.addEventListener("keydown", event => {
    if((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "b"){
        if(!document.body.classList.contains("is-authenticated")) return;
        if(!window.matchMedia("(min-width:1025px)").matches) return;
        event.preventDefault();
        toggleSidebar();
    }
});

/* Sync the button's label with the state restored in <head>. */
document.addEventListener("DOMContentLoaded", () => {
    setSidebarCollapsed(document.documentElement.classList.contains("sidebar-collapsed"));
}, { once:true });
