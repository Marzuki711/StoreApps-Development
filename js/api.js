/*************************************************
 * STORE APPS
 * api.js — Manual OT / Auth / User Management API
 *************************************************/

const API_TIMEOUT_MS = 20000;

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
    const timeout = setTimeout(() => controller.abort(), API_TIMEOUT_MS);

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
            return { status:false, message:"The server took too long to respond. Please try again." };
        }

        return { status:false, message: err.message || "Unable to connect to server." };

    } finally {

        clearTimeout(timeout);

    }

}
