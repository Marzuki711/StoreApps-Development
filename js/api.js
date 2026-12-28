/*************************************************
 * STORE APPS
 * api.js — Manual OT / Auth / User Management API
 *************************************************/

const API_TIMEOUT_MS = 20000;
/* Saves get longer: Apps Script often finishes after a short timeout, and a
   retry then created the same claim twice. */
const API_WRITE_TIMEOUT_MS = 90000;
const API_WRITE_ACTIONS = ["saveData", "saveUser", "saveEmployeeRecords"];

/*
 * Parse an Apps Script response. When the Web App is not deployed for
 * "Anyone" (or the deployment URL changed), Google returns an HTML page,
 * which used to surface as "Unexpected token '<'".
 */
async function parseApiResponse(response){
    const text = await response.text();
    try{
        return JSON.parse(text);
    }catch(err){
        throw new Error("The server returned an unexpected response. Please try again or contact the administrator.");
    }
}

async function callAPI(action, data = {}) {

    if(typeof CONFIG === "undefined" || !CONFIG.WEB_APP_URL){
        return { status:false, message:"API URL is not configured." };
    }

    if(!navigator.onLine){
        return { status:false, message:"No internet connection. Please reconnect and try again." };
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), API_WRITE_ACTIONS.includes(action) ? API_WRITE_TIMEOUT_MS : API_TIMEOUT_MS);

    try {

        const formData = new FormData();
        formData.append("payload", JSON.stringify({ action, data }));

        const response = await fetch(CONFIG.WEB_APP_URL, {
            method: "POST",
            body: formData,
            redirect: "follow",
            signal: controller.signal
        });

        if (!response.ok) {
            throw new Error("Server error (HTTP " + response.status + ")");
        }

        return await parseApiResponse(response);

    } catch (err) {

        if (err.name === "AbortError") {
            return { status:false, transport:true, timeout:true, message:"The server took too long to respond. Please try again." };
        }

        return { status:false, transport:true, message: err.message || "Unable to connect to server." };

    } finally {

        clearTimeout(timeout);

    }

}

/* ==========================================
   WARM-UP (v2.3)
   Google Apps Script starts slowly when it has been idle ("cold start").
   While the login screen is open, send each Web App a tiny request so it
   is already running when the user signs in. The response is ignored and
   no data is read or changed.
========================================== */

const WARM_UP_EVERY_MS = 4 * 60 * 1000;
const warmUpLast = {};

function warmUpServer(url, body){
    if(!url || !navigator.onLine) return;
    const now = Date.now();
    if(warmUpLast[url] && now - warmUpLast[url] < WARM_UP_EVERY_MS) return;
    warmUpLast[url] = now;
    try{
        fetch(url, { method:"POST", mode:"no-cors", body, keepalive:true }).catch(() => {});
    }catch(_){ /* ignore */ }
}

function warmUpServers(){
    if(typeof CONFIG === "undefined") return;
    const form = new FormData();
    form.append("payload", JSON.stringify({ action:"ping", data:{} }));
    warmUpServer(CONFIG.WEB_APP_URL, form);
    warmUpServer(CONFIG.DAILY_SALES_API_URL, JSON.stringify({ action:"ping", data:{} }));
}
