/*************************************************
 * STORE APPS
 * script-search.js — Employee search for Manual OT
 *
 * v2.0 fixes
 * - The search button was found through the global `event` object
 *   (non-standard, undefined in Firefox) and the button was put into
 *   loading state, immediately restored, then put into loading again.
 *   The button is now passed in explicitly.
 * - Double submits while a search is running are ignored.
 * - Missing result fields no longer write "undefined" into the form.
 *************************************************/

let employeeSearchInFlight = false;

async function searchEmployee(employeeId, button){

    const btn = button || null;
    const employeeType = document.getElementById("employeeType")?.value || "";

    if(employeeSearchInFlight) return;

    if(!employeeId){
        showError("Please enter Employee ID.");
        return;
    }

    if(!checkInternet()) return;

    employeeSearchInFlight = true;

    if(btn){
        btn.disabled = true;
        btn.classList.add("loading");
        btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i>';
    }

    let result;

    try{
        result = await callAPI("searchEmployee",{ employeeId });
    }catch(err){
        console.error(err);
        result = { status:false, message:"Unable to connect to server." };
    }finally{
        employeeSearchInFlight = false;
    }

    if(!result){
        restoreSearchButton(btn);
        showError("No response from server.");
        return;
    }

    if(!result.status){
        clearEmployeeInfo(employeeType);
        restoreSearchButton(btn);
        showError(result.message || "Employee not found.");
        return;
    }

    const v = key => (result[key] === undefined || result[key] === null) ? "" : String(result[key]);

    if(employeeType === "Full Timer"){

        setValue("ft_unit", v("unit"));
        setValue("ft_employeeName", v("employeeName"));
        setValue("ft_position", v("position"));
        setValue("ft_om", v("om"));
        setValue("ft_fm", v("fm"));
        calculateFullTimer();
        focusElement("ft_actualDate");

    }else if(employeeType === "Part Timer"){

        setValue("pt_unit", v("unit"));
        setValue("pt_employeeName", v("employeeName"));
        setValue("pt_om", v("om"));
        setValue("pt_fm", v("fm"));
        focusElement("pt_actualDate");

    }else if(employeeType === "Foreign Worker"){

        setValue("fw_unit", v("unit"));
        setValue("fw_employeeName", v("employeeName"));
        setValue("fw_position", v("position"));
        setValue("fw_om", v("om"));
        setValue("fw_fm", v("fm"));
        calculateForeignWorker();
        focusElement("fw_actualDate");

    }

    /* Clear any previous "missing field" highlight on filled fields. */
    document.querySelectorAll(".input-error").forEach(el=>{
        if((el.value || "").trim() !== "") el.classList.remove("input-error");
    });

    if(btn){
        btn.innerHTML = '<i class="fa-solid fa-check"></i>';
        btn.classList.remove("loading");
        btn.classList.add("is-success");
        setTimeout(()=>restoreSearchButton(btn), 900);
    }

    if(typeof showToast === "function"){
        showToast("Employee found: " + v("employeeName"), "success");
    }

}
