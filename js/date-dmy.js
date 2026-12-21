/* =====================================================
   DATE INPUTS SHOWN AS dd/mm/yyyy
   The browser shows <input type="date"> in the computer's
   locale (often mm/dd/yyyy). This keeps the native picker and
   the yyyy-mm-dd value, and only paints dd/mm/yyyy on top.
   Hidden helper pickers (aria-hidden / tabindex -1) are skipped.
===================================================== */

(function () {
    const valueProp = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");

    function toDmy(v) {
        const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v || "");
        return m ? `${m[3]}/${m[2]}/${m[1]}` : "";
    }

    function paint(input) {
        const label = input._dmyLabel;
        if (!label) return;
        const text = toDmy(valueProp.get.call(input));
        label.textContent = text || "dd/mm/yyyy";
        label.classList.toggle("is-empty", !text);
    }

    function enhance(input) {
        if (input._dmyLabel || input.type !== "date") return;
        if (input.getAttribute("aria-hidden") === "true" || input.getAttribute("tabindex") === "-1") return;

        const wrap = document.createElement("span");
        wrap.className = "dmy-wrap";
        input.parentNode.insertBefore(wrap, input);
        wrap.appendChild(input);

        const label = document.createElement("span");
        label.className = "dmy-text";
        label.setAttribute("aria-hidden", "true");
        wrap.appendChild(label);

        const cs = getComputedStyle(input);
        label.style.left = (parseFloat(cs.paddingLeft) + parseFloat(cs.borderLeftWidth) || 12) + "px";

        input._dmyLabel = label;
        input.classList.add("dmy-input");

        // Code that sets .value directly fires no event: repaint after it.
        Object.defineProperty(input, "value", {
            configurable: true,
            get() { return valueProp.get.call(this); },
            set(v) { valueProp.set.call(this, v); paint(this); }
        });

        input.addEventListener("input", () => paint(input));
        input.addEventListener("change", () => paint(input));
        // Typing into hidden mm/dd parts is confusing: open the calendar instead.
        input.addEventListener("click", () => {
            if (typeof input.showPicker === "function") {
                try { input.showPicker(); } catch (_) { /* not allowed here */ }
            }
        });
        paint(input);
    }

    function scan(root) {
        if (!root.querySelectorAll) return;
        if (root.matches && root.matches('input[type="date"]')) enhance(root);
        root.querySelectorAll('input[type="date"]').forEach(enhance);
    }

    function start() {
        scan(document);
        new MutationObserver(list => {
            list.forEach(m => m.addedNodes.forEach(n => n.nodeType === 1 && scan(n)));
        }).observe(document.body, { childList: true, subtree: true });
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", start);
    } else {
        start();
    }
})();
