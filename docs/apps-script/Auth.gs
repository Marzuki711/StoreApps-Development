/**
 * *************************************************
 * AUTHENTICATION
 * StoreApps V1
 * Auth
 *
 * DYNAMIC PERMISSION VERSION
 *
 * LOCKED FUNCTIONS:
 * - User authentication
 * - Account status validation
 * - Password validation
 * - Last login update
 * - Users cache
 *
 * Added:
 * - Dynamic Permissions from "Permissions" sheet
 * - Admin = full access
 * - User = access according to TRUE/FALSE
 * *************************************************
 */

/* ==========================================
   USERS CACHE
   ========================================== */

/*
 * Users sheet columns are found by HEADER NAME (row 1),
 * so columns can be moved or added (e.g. Contact Number)
 * without breaking login.
 *
 * getUsersCache() always returns each row in this order:
 *   [0] Employee ID   [1] Full Name   [2] Email
 *   [3] Username      [4] Password    [5] Role
 *   [6] Status        [7] Last Login  [8] Contact Number
 */

const USER_FIELDS_ = [
  ["employeeId",    "employee id"],
  ["fullName",      "full name"],
  ["email",         "email"],
  ["username",      "username"],
  ["password",      "password"],
  ["role",          "role"],
  ["status",        "status"],
  ["lastLogin",     "last login"],
  ["contactNumber", "contact number"]
];

function getUsersSheet_() {

  const sheet = SpreadsheetApp
    .openById(CONFIG.SPREADSHEET_ID)
    .getSheetByName("Users");

  if (!sheet) {
    throw new Error('Sheet "Users" not found.');
  }

  return sheet;

}

/* Column number (1-based) of each field, read from row 1. */
function getUsersColumns_(sheet) {

  sheet = sheet || getUsersSheet_();

  const lastCol = Math.max(sheet.getLastColumn(), 1);

  const headers = sheet
    .getRange(1, 1, 1, lastCol)
    .getDisplayValues()[0]
    .map(function(h) {
      return String(h || "").trim().toLowerCase();
    });

  const cols = {};

  USER_FIELDS_.forEach(function(f, i) {

    const found = headers.indexOf(f[1]);

    // Fallback to the original layout A-H if a header is missing
    cols[f[0]] = found >= 0 ? found + 1 : (i < 8 ? i + 1 : 0);

  });

  return cols;

}

function getUsersCache() {

  /*
   * Users are read directly from the Users sheet (no cache),
   * so username, password, role and status are always current.
   */

  const sheet = getUsersSheet_();

  const lastRow = sheet.getLastRow();

  if (lastRow < 2) {
    return [];
  }

  const cols = getUsersColumns_(sheet);

  const lastCol = sheet.getLastColumn();

  const values = sheet
    .getRange(2, 1, lastRow - 1, lastCol)
    .getDisplayValues();

  return values.map(function(row) {

    return USER_FIELDS_.map(function(f) {

      const c = cols[f[0]];

      return c ? (row[c - 1] || "") : "";

    });

  });

}

/* Write some fields of one user row, by header name. */
function writeUserFields_(sheet, cols, rowNumber, fields) {

  const lastCol = sheet.getLastColumn();

  const range = sheet.getRange(rowNumber, 1, 1, lastCol);

  const row = range.getValues()[0];

  Object.keys(fields).forEach(function(key) {

    if (cols[key]) {
      row[cols[key] - 1] = fields[key];
    }

  });

  // Keep the leading 0 of phone numbers
  if (cols.contactNumber) {
    sheet.getRange(rowNumber, cols.contactNumber).setNumberFormat("@");
  }

  range.setValues([row]);

}


/* ==========================================
   NORMALIZE PERMISSION NAME
   ========================================== */

function normalizePermissionName(name) {

  return String(name || "")
    .trim()
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");

}


/* ==========================================
   GET USER PERMISSIONS
   ========================================== */

function getUserPermissions(username, role) {

  username =
    String(username || "").trim();

  role =
    String(role || "")
      .trim()
      .toLowerCase();

  const ss =
    SpreadsheetApp.openById(
      CONFIG.SPREADSHEET_ID
    );

  const sheet =
    ss.getSheetByName("Permissions");

  if (!sheet) {

    throw new Error(
      'Sheet "Permissions" not found.'
    );

  }

  const lastRow =
    sheet.getLastRow();

  const lastColumn =
    sheet.getLastColumn();

  if (lastColumn < 2) {
    return {};
  }

  /* READ HEADER */

  const headers =
    sheet
      .getRange(
        1,
        1,
        1,
        lastColumn
      )
      .getDisplayValues()[0];

  /* ADMIN = FULL ACCESS */

  if (role === "admin") {

    const permissions = {};

    for (
      let col = 1;
      col < headers.length;
      col++
    ) {

      const header =
        String(
          headers[col] || ""
        ).trim();

      if (!header) {
        continue;
      }

      permissions[
        normalizePermissionName(header)
      ] = true;

    }

    return permissions;
  }

  /* USER */

  if (lastRow < 2) {
    return {};
  }

  const values =
    sheet
      .getRange(
        2,
        1,
        lastRow - 1,
        lastColumn
      )
      .getDisplayValues();

  for (
    let row = 0;
    row < values.length;
    row++
  ) {

    const dbUsername =
      String(
        values[row][0] || ""
      ).trim();

    if (
      dbUsername.toLowerCase() !==
      username.toLowerCase()
    ) {
      continue;
    }

    const permissions = {};

    /*
     ======================================
     READ ALL PERMISSION COLUMNS
     ======================================
    */

    for (
      let col = 1;
      col < headers.length;
      col++
    ) {

      const header =
        String(
          headers[col] || ""
        ).trim();

      if (!header) {
        continue;
      }

      const key =
        normalizePermissionName(
          header
        );

      const value =
        String(
          values[row][col] || ""
        )
        .trim()
        .toUpperCase();

      permissions[key] =
        value === "TRUE";

    }

    return permissions;
  }

  /* USER NOT FOUND IN PERMISSIONS */

  return {};

}


/* ==========================================
   LOGIN
   ========================================== */

function login(username, password) {

  username =
    String(username || "").trim();

  password =
    String(password || "").trim();

  const users =
    getUsersCache();

  for (
    let i = 0;
    i < users.length;
    i++
  ) {

    const row = users[i];

    const dbUsername =
      String(row[3] || "").trim();

    const dbPassword =
      String(row[4] || "").trim();

    const dbRole =
      String(row[5] || "").trim();

    const dbStatus =
      String(row[6] || "").trim();

    /* ========================================
       USERNAME
    ======================================== */

    if (
      dbUsername.toLowerCase() !==
      username.toLowerCase()
    ) {

      continue;

    }

    /* ========================================
       STATUS
    ======================================== */

    if (
      dbStatus.toLowerCase() !==
      "active"
    ) {

      return {

        status: false,

        message: "Account Disabled"

      };

    }

    /* ========================================
       PASSWORD
    ======================================== */

    if (dbPassword !== password) {

      return {

        status: false,

        message: "Incorrect Password"

      };

    }

    /* ========================================
       PERMISSIONS
    ======================================== */

    const permissions =
      getUserPermissions(
        dbUsername,
        dbRole
      );

    /* ========================================
       LOGIN SUCCESS
    ======================================== */

    return {

      status: true,

      employeeId: row[0],

      fullName: row[1],

      email: row[2],

      contactNumber: row[8],

      username: dbUsername,

      role: dbRole,

      permissions: permissions

    };

  }

  /* ========================================
     USER NOT FOUND
  ======================================== */

  return {

    status: false,

    message: "Account not registered!"

  };

}


/* ==========================================
   UPDATE LAST LOGIN
   ========================================== */

function updateLastLogin(username) {

  try {

    const sheet = getUsersSheet_();

    const cols = getUsersColumns_(sheet);

    const users = getUsersCache();

    const target = String(username || "").trim().toLowerCase();

    for (let i = 0; i < users.length; i++) {

      if (String(users[i][3]).trim().toLowerCase() === target) {

        if (cols.lastLogin) {
          sheet.getRange(i + 2, cols.lastLogin).setValue(new Date());
        }

        break;

      }

    }

  } catch (err) {

    Logger.log(err);

  }

}


/* ==========================================
   CLEAR USERS CACHE
   ========================================== */

function clearUsersCache() {

  /*
   * Kept for compatibility with existing
   * User Management / password code.
   *
   * getUsersCache() no longer uses USERS_CACHE.
   */

  CacheService
    .getScriptCache()
    .remove("USERS_CACHE");

}
