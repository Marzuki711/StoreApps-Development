/*************************************************
 * Manual OT Claim System
 * Version : V3 (Store Apps API)
 *************************************************/

function doGet() {

  return ContentService
    .createTextOutput(JSON.stringify({ status: true, app: "Store Apps API" }))
    .setMimeType(ContentService.MimeType.JSON);

}

/* ==========================================
   GET SHEET
========================================== */

function getSheet(employeeType) {

  const ss = SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID);

  switch (employeeType) {

    case "Full Timer":
      return ss.getSheetByName(CONFIG.SHEETS.FULL_TIMER);

    case "Part Timer":
      return ss.getSheetByName(CONFIG.SHEETS.PART_TIMER);

    case "Foreign Worker":
      return ss.getSheetByName(CONFIG.SHEETS.FOREIGN_WORKER);

    default:
      throw new Error("Invalid Employee Type.");

  }

}

/* ==========================================
   SAVE DATA
========================================== */

function saveData(obj){

  try{

    const sheet=getSheet(obj.employeeType);

    const lastRow=sheet.getLastRow()+1;

    /* ==========================================
       FULL TIMER
    ========================================== */

    if(obj.employeeType=="Full Timer"){

      sheet.getRange(lastRow,1,1,19).setValues([[
        obj.om,
        obj.fm,
        obj.unit,
        obj.employeeId,
        obj.employeeName,
        obj.position,
        obj.actualDate,
        obj.firstIn,
        obj.lastOut,
        obj.workHours,
        obj.appHours,
        obj.approvedOT,
        obj.publicHoliday,
        obj.restDay,
        obj.nightShift,
        obj.reason,
        obj.reportNo,
        obj.reasonOT,
        obj.remark
      ]]);

      // Copy format daripada Row 2
      sheet.getRange(2,1,1,19).copyTo(
        sheet.getRange(lastRow,1,1,19),
        SpreadsheetApp.CopyPasteType.PASTE_FORMAT,
        false
      );

      // Alignment
      sheet.getRange(lastRow,1,1,19)
        .setVerticalAlignment("middle")
        .setHorizontalAlignment("center");

      // Left Align
      sheet.getRange(lastRow,5).setHorizontalAlignment("left");
      sheet.getRange(lastRow,16).setHorizontalAlignment("left");
      sheet.getRange(lastRow,18).setHorizontalAlignment("left");
      sheet.getRange(lastRow,19).setHorizontalAlignment("left");

      // Wrap & Height
      sheet.getRange(lastRow,1,1,19).setWrap(false);
      sheet.setRowHeights(lastRow,1,30);

    }

    /* ==========================================
       PART TIMER
    ========================================== */

    else if(obj.employeeType=="Part Timer"){

            sheet.getRange(lastRow,1,1,19).setValues([[
        obj.om,
        obj.fm,
        obj.unit,
        obj.employeeId,
        obj.employeeName,
        obj.actualDate,
        obj.firstIn,
        obj.lastOut,
        obj.workHours,
        obj.floorHours,
        obj.firstFour,
        obj.secondFour,
        obj.afterEight,
        obj.publicHoliday,
        obj.restDay,
        obj.reason,
        obj.reportNo,
        obj.reasonOT,
        obj.remark
      ]]);

      // Copy format daripada Row 2
      sheet.getRange(2,1,1,19).copyTo(
        sheet.getRange(lastRow,1,1,19),
        SpreadsheetApp.CopyPasteType.PASTE_FORMAT,
        false
      );

      // Alignment
      sheet.getRange(lastRow,1,1,19)
        .setVerticalAlignment("middle")
        .setHorizontalAlignment("center");

      // Left Align
      sheet.getRange(lastRow,5).setHorizontalAlignment("left");
      sheet.getRange(lastRow,16).setHorizontalAlignment("left");
      sheet.getRange(lastRow,18).setHorizontalAlignment("left");
      sheet.getRange(lastRow,19).setHorizontalAlignment("left");

      // Wrap & Height
      sheet.getRange(lastRow,1,1,19).setWrap(false);
      sheet.setRowHeight(lastRow,30);

    }

    /* ==========================================
       FOREIGN WORKER
    ========================================== */

    else{

            sheet.getRange(lastRow,1,1,19).setValues([[
        obj.om,
        obj.fm,
        obj.unit,
        obj.employeeId,
        obj.employeeName,
        obj.position,
        obj.actualDate,
        obj.firstIn,
        obj.lastOut,
        obj.workHours,
        obj.appHours,
        obj.approvedOT,
        obj.publicHoliday,
        obj.restDay,
        obj.replacementLeave,
        obj.reason,
        obj.reportNo,
        obj.reasonOT,
        obj.remark
      ]]);

      // Copy format daripada Row 2
      sheet.getRange(2,1,1,19).copyTo(
        sheet.getRange(lastRow,1,1,19),
        SpreadsheetApp.CopyPasteType.PASTE_FORMAT,
        false
      );

      // Alignment
      sheet.getRange(lastRow,1,1,19)
        .setVerticalAlignment("middle")
        .setHorizontalAlignment("center");

      // Left Align
      sheet.getRange(lastRow,5).setHorizontalAlignment("left");
      sheet.getRange(lastRow,16).setHorizontalAlignment("left");
      sheet.getRange(lastRow,18).setHorizontalAlignment("left");
      sheet.getRange(lastRow,19).setHorizontalAlignment("left");

      // Wrap & Height
      sheet.getRange(lastRow,1,1,19).setWrap(false);
      sheet.setRowHeight(lastRow,30);

    }

    SpreadsheetApp.flush();

    return {

      status:true,

      message:"Saved Successfully"

    };

  }

  catch(err){

    Logger.log(err);

    return{

      status:false,

      message:err.toString()

    };

  }

}

/* ==========================================
   WEB API
========================================== */

function doPost(e){

  try{

    const payload = e.parameter.payload;

    if(!payload){

      return ContentService
      .createTextOutput(
        JSON.stringify({
          status:false,
          message:"Payload not found"
        })
      )
      .setMimeType(ContentService.MimeType.JSON);

    }

    const request = JSON.parse(payload);

    Logger.log("ACTION : " + request.action);

    Logger.log("DATA : " + JSON.stringify(request.data));

    switch(request.action){

      /* ==========================
         LOGIN
      ========================== */

      case "login": {

  const result = login(
    request.data.username,
    request.data.password
  );

  return ContentService
    .createTextOutput(JSON.stringify(result))
    .setMimeType(ContentService.MimeType.JSON);

  }

        case "updateLastLogin":

  updateLastLogin(
      request.data.username
  );

  return ContentService
      .createTextOutput(
          JSON.stringify({
              status:true
          })
      )
      .setMimeType(ContentService.MimeType.JSON);

        case "changePassword":

        return ContentService
        .createTextOutput(
            JSON.stringify(
                changePassword(request.data)
            )
        )
        .setMimeType(ContentService.MimeType.JSON);

      case "searchEmployee":

    return ContentService
    .createTextOutput(
      JSON.stringify(
        searchEmployee(request.data.employeeId)
      )
    )
    .setMimeType(ContentService.MimeType.JSON);

      case "saveData":

  return ContentService
    .createTextOutput(
      JSON.stringify(
        saveData(request.data)
      )
    )
    .setMimeType(ContentService.MimeType.JSON);


/* ==========================
   USER MANAGEMENT
========================== */

case "getUserManagementData":

  return ContentService
    .createTextOutput(
      JSON.stringify(
        getUserManagementData(
          request.data.username
        )
      )
    )
    .setMimeType(ContentService.MimeType.JSON);


case "saveUser":

  return ContentService
    .createTextOutput(
      JSON.stringify(
        saveUser(
          request.data.adminUsername,
          request.data.user
        )
      )
    )
    .setMimeType(ContentService.MimeType.JSON);

    case "getDailySalesStores":

  return ContentService
    .createTextOutput(
      JSON.stringify(
        getDailySalesStores(
          request.data.username,
          request.data.role
        )
      )
    )
    .setMimeType(
      ContentService.MimeType.JSON
    );


case "getDailySalesList":

  return ContentService
    .createTextOutput(
      JSON.stringify(
        getDailySalesList(
          request.data.username,
          request.data.role
        )
      )
    )
    .setMimeType(
      ContentService.MimeType.JSON
    );


case "saveDailySales":

  return ContentService
    .createTextOutput(
      JSON.stringify(
        saveDailySales(
          request.data.username,
          request.data.role,
          request.data.data
        )
      )
    )
    .setMimeType(
      ContentService.MimeType.JSON
    );


/* ==========================
   OT CLAIM LIST
========================== */

case "getOtClaims":

  return ContentService
    .createTextOutput(
      JSON.stringify(
        getOtClaims(request.data)
      )
    )
    .setMimeType(ContentService.MimeType.JSON);


/* ==========================
   EMPLOYEE RECORD (EmployeeRecord.gs)
========================== */

case "getEmployeeRecords":

  return ContentService
    .createTextOutput(JSON.stringify(getEmployeeRecords(request.data)))
    .setMimeType(ContentService.MimeType.JSON);

case "saveEmployeeRecords":

  return ContentService
    .createTextOutput(JSON.stringify(saveEmployeeRecords(request.data)))
    .setMimeType(ContentService.MimeType.JSON);

case "getHeadcount":

  return ContentService
    .createTextOutput(JSON.stringify(getHeadcount(request.data)))
    .setMimeType(ContentService.MimeType.JSON);


default:

  return ContentService
    .createTextOutput(
      JSON.stringify({
        status:false,
        message:"Invalid Action"
      })
    )
    .setMimeType(ContentService.MimeType.JSON);

      }

  }

  catch(err){

    return ContentService
      .createTextOutput(
        JSON.stringify({
          status:false,
          message:err.toString()
        })
      )
      .setMimeType(ContentService.MimeType.JSON);

  }

}

/* ==========================================
   SEARCH EMPLOYEE (CACHE)
========================================== */

function searchEmployee(employeeId){

  const data = getEmployeeDatabase();

  const searchId = String(employeeId).trim();

  for(let i=0;i<data.length;i++){

    const dbId = String(data[i][1]).trim();

    if(dbId === searchId){

      return{

        status:true,

        unit:String(data[i][0])
            .replace(".0","")
            .padStart(4,"0"),

        employeeId:String(data[i][1])
            .replace(".0","")
            .padStart(8,"0"),

        employeeName:data[i][2],

        position:data[i][3],

        om:data[i][4],

        fm:data[i][5]

      };

    }

  }

  return{

    status:false,

    message:"Employee ID not found."

  };

}
/* ==========================================
   LOAD EMPLOYEE DATABASE (CACHE)
========================================== */

function getEmployeeDatabase(){

  /*
   * Returns each employee as [unit, employeeId, name, position, om, fm]
   * (what searchEmployee() reads). Columns are found by their header in row 1
   * (Section Code, Employee No, Employee Name, Position Code, OM, FM), so the
   * sheet can be in any order; with no such headers, A–F are used.
   */

  const cache = CacheService.getScriptCache();

  const cacheData = cache.get("EMPLOYEE_DATABASE_V2");

  if(cacheData){

    return JSON.parse(cacheData);

  }

  const ss = SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID);

  const sheet = ss.getSheetByName("Employee Database");

  const lastRow = sheet.getLastRow();

  if(lastRow < 2){

    return [];

  }

  const lastCol = Math.max(sheet.getLastColumn(), 6);

  const headers = sheet.getRange(1, 1, 1, lastCol).getDisplayValues()[0]
    .map(function(h){ return String(h || "").trim().toLowerCase().replace(/\s+/g, " "); });

  function col(names, fallback){
    for(let n = 0; n < names.length; n++){
      const i = headers.indexOf(names[n]);
      if(i >= 0) return i;
    }
    return fallback;
  }

  const idx = [
    col(["section code", "unit"], 0),
    col(["employee no", "employee id"], 1),
    col(["employee name", "name"], 2),
    col(["position code", "position"], 3),
    col(["om"], 4),
    col(["fm"], 5)
  ];

  const data = sheet
    .getRange(2, 1, lastRow - 1, lastCol)
    .getDisplayValues()
    .map(function(row){ return idx.map(function(i){ return row[i]; }); });

  try{
    cache.put("EMPLOYEE_DATABASE_V2", JSON.stringify(data), 21600);
  }catch(e){ /* too big for the cache: read the sheet each time */ }

  return data;

}

/* ===================================================
   CHANGE PASSWORD
=================================================== */

function changePassword(data){

    const sheet = getUsersSheet_();

    const cols = getUsersColumns_(sheet);

    const users = getUsersCache();

    for(let i=0;i<users.length;i++){

        const username = String(users[i][3]).trim();

        const password = String(users[i][4]).trim();

        if(username===data.username){

            if(password!==data.currentPassword){

                return{
                    status:false,
                    message:"Current Password is incorrect."
                };

            }

            sheet.getRange(i+2, cols.password)
                 .setValue(data.newPassword);

            SpreadsheetApp.flush();

            clearUsersCache();

            return{
                status:true,
                message:"Password changed successfully."
            };

        }

    }

    return{
        status:false,
        message:"User not found."
    };

}
