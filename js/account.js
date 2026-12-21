/* ==========================================
   js/account.js
   ACCOUNT MENU, LOGOUT, CHANGE-PASSWORD MODAL
   ========================================== */

/* ==========================================
   LOGOUT
   Reloading guarantees that no data from the previous user
   (dashboard figures, loaded forms, cached API responses)
   survives on a shared store device.
========================================== */

function logout(){

    closeAccountMenu();

    Swal.fire({
        title: "Sign out?",
        text: "You will need to sign in again to continue.",
        icon: "question",
        showCancelButton: true,
        confirmButtonText: "Logout",
        cancelButtonText: "Cancel",
        reverseButtons: true,
        confirmButtonColor: "#0B7A3B",
        cancelButtonColor: "#64748B"
    }).then((result)=>{

        if(!result.isConfirmed) return;

        try{
            sessionStorage.removeItem("currentUser");
            sessionStorage.removeItem("storeAppsView");
        }catch(e){}

        currentUser = null;

        if(typeof dsClearApiCache === "function") dsClearApiCache();
        if(typeof dsStoreClearAll === "function") dsStoreClearAll(false);

        window.location.reload();
    });

}

/* ==========================================
   CHANGE PASSWORD MODAL
========================================== */

function openChangePassword(){

    if(typeof hasPermission === "function" && !hasPermission("account")){
        showError("You do not have permission to access Account.");
        return;
    }

    closeAccountMenu();

    const modal = document.getElementById("changePasswordModal");
    modal.style.display = "flex";
    setTimeout(()=>document.getElementById("currentPassword")?.focus(), 50);
}

function closeChangePassword(){

    document.getElementById("changePasswordModal").style.display = "none";

    ["currentPassword","newPassword","confirmPassword"].forEach(id=>{
        const input = document.getElementById(id);
        if(input){
            input.value = "";
            input.type = "password";
        }
    });

    document.querySelectorAll("#changePasswordModal .password-toggle").forEach(icon=>{
        icon.classList.remove("fa-eye-slash");
        icon.classList.add("fa-eye");
    });

}

/* ==========================================
   PASSWORD TOGGLE (click + keyboard)
========================================== */

function initPasswordToggle(inputId, iconId){

    const input = document.getElementById(inputId);
    const icon = document.getElementById(iconId);

    if(!input || !icon) return;

    const toggle = function(){
        const show = input.type === "password";
        input.type = show ? "text" : "password";
        icon.classList.toggle("fa-eye", !show);
        icon.classList.toggle("fa-eye-slash", show);
        icon.setAttribute("aria-label", show ? "Hide password" : "Show password");
    };

    icon.onclick = toggle;
    icon.onkeydown = function(e){
        if(e.key === "Enter" || e.key === " "){
            e.preventDefault();
            toggle();
        }
    };

}

/* ==========================================
   ACCOUNT MENU
========================================== */

function toggleAccountMenu(e){

    e.stopPropagation();

    if(typeof hasPermission === "function" && !hasPermission("account")){
        showError("You do not have permission to access Account.");
        return;
    }

    const dropdown = document.getElementById("accountDropdown");
    const open = !dropdown.classList.contains("show");

    dropdown.classList.toggle("show", open);
    document.getElementById("btnAccount")?.setAttribute("aria-expanded", open ? "true" : "false");
}

function closeAccountMenu(){
    document.getElementById("accountDropdown")?.classList.remove("show");
    document.getElementById("btnAccount")?.setAttribute("aria-expanded","false");
}

document.addEventListener("click", function(event){
    if(!event.target.closest("#accountDropdown")) closeAccountMenu();
});

document.addEventListener("keydown", function(event){
    if(event.key !== "Escape") return;
    closeAccountMenu();
    const modal = document.getElementById("changePasswordModal");
    if(modal && modal.style.display === "flex") closeChangePassword();
});

/* ==========================================
   ACCOUNT PERMISSION
   The Account button is controlled by the "account" permission.
========================================== */

function initAccountPermission(){

    const accountButton = document.getElementById("btnAccount");
    if(!accountButton) return;

    accountButton.closest(".account-menu")?.setAttribute("data-permission","account");

    if(typeof applyPermissionAccess === "function"){
        applyPermissionAccess();
    }

}
