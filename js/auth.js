/*************************************************
 * STORE APPS
 * auth.js — login, session restore, change password
 *************************************************/

/* Logged-in user for this tab (was an undeclared implicit global). */
var currentUser = null;

/* Never keep a password (or anything that looks like one) in storage. */
function sanitizeUserForStorage(user){
    const copy = { ...(user || {}) };
    delete copy.password;
    delete copy.currentPassword;
    delete copy.newPassword;
    return copy;
}

/* Restore the session for this browser tab after a page refresh. */
function restoreSession(){
    try{
        const stored = sessionStorage.getItem("currentUser");
        if(!stored) return false;

        const user = JSON.parse(stored);
        if(!user || !user.username) return false;

        currentUser = user;
        applyRoleAccess();
        return true;
    }catch(err){
        console.warn("Session restore failed:", err);
        sessionStorage.removeItem("currentUser");
        return false;
    }
}

function setLoginButtonLoading(loading){
    const btn = document.getElementById("btnLogin");
    if(!btn) return;

    btn.disabled = loading;
    btn.innerHTML = loading
        ? '<i class="fa-solid fa-spinner fa-spin"></i><span>Signing in…</span>'
        : '<span>Sign in</span><i class="fa-solid fa-arrow-right"></i>';
}

function setLoginError(message){
    const box = document.getElementById("loginError");
    if(!box){
        if(message) showError(message);
        return;
    }
    box.textContent = message || "";
    box.hidden = !message;
}

async function loginSystem(){

    const username = document.getElementById("loginUsername").value.trim();
    const password = document.getElementById("loginPassword").value;

    setLoginError("");

    if(!username || !password){
        setLoginError("Please enter your username and password.");
        (username ? document.getElementById("loginPassword") : document.getElementById("loginUsername"))?.focus();
        return;
    }

    if(typeof checkInternet === "function" && !checkInternet()){
        return;
    }

    setLoginButtonLoading(true);

    /* Wake the Daily Sales server while the login is checked. */
    if(typeof warmUpServers === "function") warmUpServers();

    const result = await callAPI("login",{ username, password });

    if(!result || !result.status){
        setLoginButtonLoading(false);
        setLoginError(result?.message || "Login failed. Please check your username and password.");
        document.getElementById("loginPassword")?.select();
        return;
    }

    currentUser = sanitizeUserForStorage(result);
    if(!currentUser.username) currentUser.username = username;

    sessionStorage.setItem("currentUser", JSON.stringify(currentUser));
    sessionStorage.removeItem("storeAppsView");

    applyRoleAccess();

    /*
     * Keep the button in its loading state until the Home Dashboard
     * has finished its first load, so the login form never flashes.
     */
    try{

        showView("home");

        let homeReady = true;
        if(typeof initHomeSalesDashboard === "function"){
            homeReady = await initHomeSalesDashboard();
        }

        if(homeReady === false){
            console.warn("Home dashboard did not finish loading.");
        }

    }catch(err){
        console.error("Home Dashboard initialization:", err);
        showError(err?.message || "Unable to load Home Dashboard.");
    }finally{
        setLoginButtonLoading(false);
        document.getElementById("loginPassword").value = "";
    }

    setTimeout(() => {
        callAPI("updateLastLogin",{ username: currentUser.username }).catch(console.error);
    },300);
}

/* ==========================================
   INIT PASSWORD TOGGLES
========================================== */

function initAllPasswordToggle(){
    initPasswordToggle("loginPassword","toggleLoginPassword");
    initPasswordToggle("currentPassword","toggleCurrentPassword");
    initPasswordToggle("newPassword","toggleNewPassword");
    initPasswordToggle("confirmPassword","toggleConfirmPassword");
}

/* ==========================================
   CHANGE PASSWORD
========================================== */

async function changePassword(){

    const currentPassword = document.getElementById("currentPassword").value;
    const newPassword = document.getElementById("newPassword").value;
    const confirmPassword = document.getElementById("confirmPassword").value;

    if(currentPassword.trim() === ""){ showError("Please enter Current Password."); return; }
    if(newPassword.trim() === ""){ showError("Please enter New Password."); return; }
    if(confirmPassword.trim() === ""){ showError("Please confirm your New Password."); return; }
    if(newPassword !== confirmPassword){ showError("New Password and Confirm Password do not match."); return; }
    if(newPassword.length < 6){ showError("Password must be at least 6 characters."); return; }
    if(currentPassword === newPassword){ showError("New Password cannot be the same as Current Password."); return; }

    const user = getCurrentUser();
    if(!user){ showError("Your session has ended. Please sign in again."); return; }

    const btn = document.getElementById("btnSavePassword");
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Saving…';

    beginDatabaseLoading();

    let result;

    try{
        result = await callAPI("changePassword",{
            username: user.username,
            currentPassword,
            newPassword
        });
    }catch(err){
        console.error(err);
        result = { status:false, message:"Unable to connect to server." };
    }finally{
        endDatabaseLoading();
        btn.disabled = false;
        btn.innerHTML = "Save";
    }

    if(!result){ showError("No response from server."); return; }
    if(!result.status){ showError(result.message || "Unable to change password."); return; }

    closeChangePassword();
    showSuccess(result.message || "Password changed successfully.");
}
