/*************************************************
 * STORE APPS
 * xlsx-export.js (v3.5)
 *
 * Small .xlsx writer (no library): one worksheet with a styled
 * header row, column widths, frozen panes and typed cells
 * (text, number, date, time). Used by Manual OT Claim › Export Excel.
 *
 * saXlsxBlob({
 *   sheetName: "Full Timer",
 *   cols: [{ min: 1, max: 2, width: 25.57, hidden: false }, ...],
 *   freeze: { col: 9, row: 1 },          // panes frozen left of col 10, above row 2
 *   headerHeight: 24, rowHeight: 16.5,
 *   header: ["OM", "FM", ...],
 *   styles: ["text", "text", "int", ...], // per column: text | left | int | num1 | date | time | general
 *   rows: [[value, ...], ...]              // dates "yyyy-mm-dd", times "HH:mm"
 * }) → Blob
 *************************************************/

const SA_XLSX_STYLE = { header: 1, text: 2, left: 3, date: 4, time: 5, num1: 6, int: 7, general: 2 };

function saXmlEsc(value){
    return String(value)
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
        .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function saColName(index){            /* 0 → A, 25 → Z, 26 → AA */
    let n = index + 1, name = "";
    while(n > 0){
        const m = (n - 1) % 26;
        name = String.fromCharCode(65 + m) + name;
        n = Math.floor((n - 1) / 26);
    }
    return name;
}

/* yyyy-mm-dd → Excel serial day number */
function saExcelDate(iso){
    const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if(!m) return null;
    return (Date.UTC(+m[1], +m[2] - 1, +m[3]) - Date.UTC(1899, 11, 30)) / 86400000;
}

/* HH:mm → fraction of a day */
function saExcelTime(text){
    const m = String(text || "").match(/^(\d{1,2}):(\d{2})/);
    if(!m) return null;
    return (+m[1] * 60 + +m[2]) / 1440;
}

function saNumber(value){
    if(typeof value === "number") return isFinite(value) ? value : null;
    const text = String(value ?? "").trim().replace(/,/g, "");
    return /^-?\d+(\.\d+)?$/.test(text) ? parseFloat(text) : null;
}

function saCellXml(ref, value, style){
    const s = SA_XLSX_STYLE[style] || SA_XLSX_STYLE.text;
    if(value === null || value === undefined || String(value).trim() === ""){
        return `<c r="${ref}" s="${s}"/>`;
    }
    let n = null;
    if(style === "date") n = saExcelDate(value);
    else if(style === "time") n = saExcelTime(value);
    else if(style === "int" || style === "num1" || style === "general") n = saNumber(value);
    if(n !== null) return `<c r="${ref}" s="${s}"><v>${n}</v></c>`;
    return `<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${saXmlEsc(value)}</t></is></c>`;
}

function saSheetXml(o){
    const cols = (o.cols || []).map(c =>
        `<col min="${c.min}" max="${c.max}" width="${c.width}" customWidth="1"${c.hidden ? ' hidden="1"' : ""}/>`).join("");

    let pane = "";
    if(o.freeze){
        const top = saColName(o.freeze.col) + (o.freeze.row + 1);
        pane = `<pane xSplit="${o.freeze.col}" ySplit="${o.freeze.row}" topLeftCell="${top}" activePane="bottomRight" state="frozen"/>`
             + `<selection pane="bottomRight" activeCell="${top}" sqref="${top}"/>`;
    }

    const lastCol = saColName(o.header.length - 1);
    const rowsXml = [];
    rowsXml.push(`<row r="1" ht="${o.headerHeight || 24}" customHeight="1">`
        + o.header.map((h, i) => saCellXml(saColName(i) + "1", h, "header")).join("") + "</row>");
    o.rows.forEach((row, r) => {
        const rn = r + 2;
        rowsXml.push(`<row r="${rn}" ht="${o.rowHeight || 15}" customHeight="1">`
            + o.header.map((_, i) => saCellXml(saColName(i) + rn, row[i], o.styles[i])).join("") + "</row>");
    });

    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
        + `<dimension ref="A1:${lastCol}${o.rows.length + 1}"/>`
        + `<sheetViews><sheetView showGridLines="0" tabSelected="1" workbookViewId="0">${pane}</sheetView></sheetViews>`
        + `<sheetFormatPr defaultRowHeight="${o.rowHeight || 15}" customHeight="1"/>`
        + (cols ? `<cols>${cols}</cols>` : "")
        + `<sheetData>${rowsXml.join("")}</sheetData>`
        + '<pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/>'
        + "</worksheet>";
}

const SA_XLSX_STYLES_XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
    + '<numFmts count="3"><numFmt numFmtId="164" formatCode="d\\-mmm"/><numFmt numFmtId="165" formatCode="h:mm"/><numFmt numFmtId="166" formatCode="0.0"/></numFmts>'
    + '<fonts count="2"><font><sz val="11"/><color theme="1"/><name val="Calibri"/><family val="2"/><scheme val="minor"/></font>'
    + '<font><b/><sz val="9"/><color theme="1"/><name val="Calibri"/><family val="2"/><scheme val="minor"/></font></fonts>'
    + '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>'
    + '<fill><patternFill patternType="solid"><fgColor rgb="FFFFFF00"/><bgColor indexed="64"/></patternFill></fill></fills>'
    + '<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border>'
    + '<border><left style="thin"><color indexed="64"/></left><right style="thin"><color indexed="64"/></right><top style="thin"><color indexed="64"/></top><bottom style="thin"><color indexed="64"/></bottom><diagonal/></border></borders>'
    + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
    + '<cellXfs count="8">'
    + '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
    + '<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>'
    + '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>'
    + '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>'
    + '<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>'
    + '<xf numFmtId="165" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>'
    + '<xf numFmtId="166" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>'
    + '<xf numFmtId="1" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>'
    + '</cellXfs>'
    + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'
    + '</styleSheet>';

/* ---------- zip (stored, no compression) ---------- */

let SA_CRC_TABLE = null;
function saCrc32(bytes){
    if(!SA_CRC_TABLE){
        SA_CRC_TABLE = new Uint32Array(256);
        for(let n = 0; n < 256; n++){
            let c = n;
            for(let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
            SA_CRC_TABLE[n] = c >>> 0;
        }
    }
    let crc = 0xFFFFFFFF;
    for(let i = 0; i < bytes.length; i++) crc = SA_CRC_TABLE[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
    return (crc ^ 0xFFFFFFFF) >>> 0;
}

function saZip(files){
    const enc = new TextEncoder();
    const parts = [], central = [];
    let offset = 0;
    const now = new Date();
    const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();

    files.forEach(f => {
        const name = enc.encode(f.name);
        const data = enc.encode(f.data);
        const crc = saCrc32(data);

        const local = new DataView(new ArrayBuffer(30));
        local.setUint32(0, 0x04034b50, true);
        local.setUint16(4, 20, true);
        local.setUint16(6, 0x0800, true);          /* UTF-8 names */
        local.setUint16(8, 0, true);               /* stored */
        local.setUint16(10, dosTime, true);
        local.setUint16(12, dosDate, true);
        local.setUint32(14, crc, true);
        local.setUint32(18, data.length, true);
        local.setUint32(22, data.length, true);
        local.setUint16(26, name.length, true);
        local.setUint16(28, 0, true);
        parts.push(new Uint8Array(local.buffer), name, data);

        const cd = new DataView(new ArrayBuffer(46));
        cd.setUint32(0, 0x02014b50, true);
        cd.setUint16(4, 20, true);
        cd.setUint16(6, 20, true);
        cd.setUint16(8, 0x0800, true);
        cd.setUint16(10, 0, true);
        cd.setUint16(12, dosTime, true);
        cd.setUint16(14, dosDate, true);
        cd.setUint32(16, crc, true);
        cd.setUint32(20, data.length, true);
        cd.setUint32(24, data.length, true);
        cd.setUint16(28, name.length, true);
        cd.setUint32(42, offset, true);
        central.push(new Uint8Array(cd.buffer), name);

        offset += 30 + name.length + data.length;
    });

    const cdSize = central.reduce((t, p) => t + p.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, files.length, true);
    end.setUint16(10, files.length, true);
    end.setUint32(12, cdSize, true);
    end.setUint32(16, offset, true);

    return new Blob([...parts, ...central, new Uint8Array(end.buffer)], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    });
}

function saXlsxBlob(o){
    const sheetName = saXmlEsc(String(o.sheetName || "Sheet1").slice(0, 31));
    return saZip([
        { name: "[Content_Types].xml", data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            + '<Default Extension="xml" ContentType="application/xml"/>'
            + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
            + '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
            + '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
            + '</Types>' },
        { name: "_rels/.rels", data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
            + '</Relationships>' },
        { name: "xl/workbook.xml", data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            + '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
            + `<sheets><sheet name="${sheetName}" sheetId="1" r:id="rId1"/></sheets></workbook>` },
        { name: "xl/_rels/workbook.xml.rels", data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
            + '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
            + '</Relationships>' },
        { name: "xl/styles.xml", data: SA_XLSX_STYLES_XML },
        { name: "xl/worksheets/sheet1.xml", data: saSheetXml(o) }
    ]);
}

function saDownloadBlob(blob, fileName){
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
}
