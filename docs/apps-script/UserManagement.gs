/* ==========================================================
 Store Apps - User Management Backend V1
 Sheet: Users
 Columns:
 A Employee ID
 B Full Name
 C Email
 D Username
 E Password
 F Role
 G Status
 H Last Login
 I Contact Number   (saved as text so the leading 0 stays)

 Sheet: Permissions
 A Username
 B onward = permission columns
 ========================================================== */

function isAdminUser_(username) {

  const users = getUsersCache();
  const target = String(username || "").trim().toLowerCase();

  for (let i = 0; i < users.length; i++) {

    if (
      String(users[i][3] || "")
        .trim()
        .toLowerCase() === target
    ) {

      return (
        String(users[i][5] || "")
          .trim()
          .toLowerCase() === "admin"
      );

    }

  }

  return false;

}


/* ==========================================
   GET USER MANAGEMENT DATA
========================================== */

function getUserManagementData(adminUsername) {

  if (!isAdminUser_(adminUsername)) {

    return {
      status: false,
      message: "Administrator access required."
    };

  }


  const ss =
    SpreadsheetApp.openById(
      CONFIG.SPREADSHEET_ID
    );

  const usersSheet =
    ss.getSheetByName("Users");

  const permissionSheet =
    ss.getSheetByName("Permissions");


  if (!usersSheet) {

    throw new Error(
      'Sheet "Users" not found.'
    );

  }

  if (!permissionSheet) {

    throw new Error(
      'Sheet "Permissions" not found.'
    );

  }


  const lastRow =
    usersSheet.getLastRow();


  const values =
    lastRow >= 2
      ? usersSheet
          .getRange(
            2,
            1,
            lastRow - 1,
            9
          )
          .getDisplayValues()
      : [];


  const pLastCol =
    permissionSheet.getLastColumn();

  const pLastRow =
    permissionSheet.getLastRow();


  const headers =
    pLastCol >= 2
      ? permissionSheet
          .getRange(
            1,
            1,
            1,
            pLastCol
          )
          .getDisplayValues()[0]
      : [];


  const pValues =
    (
      pLastRow >= 2 &&
      pLastCol >= 2
    )
      ? permissionSheet
          .getRange(
            2,
            1,
            pLastRow - 1,
            pLastCol
          )
          .getDisplayValues()
      : [];


  const permissionHeaders = [];


  for (
    let c = 1;
    c < headers.length;
    c++
  ) {

    const label =
      String(
        headers[c] || ""
      ).trim();


    if (!label) {
      continue;
    }


    permissionHeaders.push({

      label: label,

      key:
        normalizePermissionName(
          label
        )

    });

  }


  const users =
    values.map(function(row) {

      const username =
        String(
          row[3] || ""
        ).trim();


      const permissions = {};


      const pRow =
        pValues.find(function(r) {

          return (
            String(
              r[0] || ""
            )
            .trim()
            .toLowerCase() ===
            username.toLowerCase()
          );

        });


      permissionHeaders.forEach(
        function(h, index) {

          permissions[h.key] =
            String(
              (pRow || [])[index + 1] || ""
            )
            .trim()
            .toUpperCase() ===
            "TRUE";

        }
      );


      if (
        String(
          row[5] || ""
        )
        .trim()
        .toLowerCase() ===
        "admin"
      ) {

        permissionHeaders.forEach(
          function(h) {

            permissions[h.key] = true;

          }
        );

      }


      return {

        employeeId: row[0],

        fullName: row[1],

        email: row[2],

        username: username,

        role: row[5],

        status: row[6],

        lastLogin: row[7],

        contactNumber: row[8] || "",

        permissions: permissions

      };

    });


  return {

    status: true,

    users: users,

    permissionHeaders:
      permissionHeaders

  };

}


/* ==========================================
   SAVE USER
========================================== */

function saveUser(
  adminUsername,
  user
) {

  if (
    !isAdminUser_(adminUsername)
  ) {

    return {

      status: false,

      message:
        "Administrator access required."

    };

  }


  user = user || {};


  const mode =
    String(
      user.mode || "add"
    ).toLowerCase();


  const employeeId =
    String(
      user.employeeId || ""
    ).trim();


  const fullName =
    String(
      user.fullName || ""
    ).trim();


  const email =
    String(
      user.email || ""
    ).trim();


  const username =
    String(
      user.username || ""
    ).trim();


  const password =
    String(
      user.password || ""
    );


  const contactNumber =
    String(
      user.contactNumber || ""
    ).trim();


  const role =
    String(
      user.role || "User"
    ).trim();


  const status =
    String(
      user.status || "Active"
    ).trim();


  if (
    !employeeId ||
    !fullName ||
    !username
  ) {

    return {

      status: false,

      message:
        "Employee ID, Full Name and Username are required."

    };

  }


  if (
    mode === "add" &&
    password.length < 6
  ) {

    return {

      status: false,

      message:
        "Password must be at least 6 characters."

    };

  }


  const ss =
    SpreadsheetApp.openById(
      CONFIG.SPREADSHEET_ID
    );


  const sheet =
    ss.getSheetByName("Users");

  const permissionSheet =
    ss.getSheetByName("Permissions");


  if (!sheet) {

    throw new Error(
      'Sheet "Users" not found.'
    );

  }


  if (!permissionSheet) {

    throw new Error(
      'Sheet "Permissions" not found.'
    );

  }


  const lastRow =
    sheet.getLastRow();


  const values =
    lastRow >= 2
      ? sheet
          .getRange(
            2,
            1,
            lastRow - 1,
            9
          )
          .getDisplayValues()
      : [];


  let targetRow = -1;

  let usernameExists = false;

  let employeeExists = false;


  values.forEach(
    function(row, i) {

      const rowUsername =
        String(
          row[3] || ""
        )
        .trim()
        .toLowerCase();


      const rowEmployee =
        String(
          row[0] || ""
        )
        .trim()
        .toLowerCase();


      if (
        rowUsername ===
        username.toLowerCase()
      ) {

        usernameExists = true;

        targetRow =
          i + 2;

      }


      if (
        rowEmployee ===
        employeeId.toLowerCase()
      ) {

        employeeExists = true;

      }

    }
  );


  /* ========================================
     ADD
  ======================================== */

  if (mode === "add") {

    if (usernameExists) {

      return {

        status: false,

        message:
          "Username already exists."

      };

    }


    if (employeeExists) {

      return {

        status: false,

        message:
          "Employee ID already exists."

      };

    }


    targetRow =
      sheet.getLastRow() + 1;


    sheet
      .getRange(targetRow, 9)
      .setNumberFormat("@");


    sheet
      .getRange(
        targetRow,
        1,
        1,
        9
      )
      .setValues([[
        employeeId,
        fullName,
        email,
        username,
        password,
        role,
        status,
        "",
        contactNumber
      ]]);

  }


  /* ========================================
     EDIT
  ======================================== */

  else {

    if (targetRow < 2) {

      return {

        status: false,

        message:
          "User not found."

      };

    }


    if (password) {

      sheet
        .getRange(
          targetRow,
          1,
          1,
          8
        )
        .setValues([[
          employeeId,
          fullName,
          email,
          username,
          password,
          role,
          status,
          values[targetRow - 2][7]
        ]]);

    }

    else {

      sheet
        .getRange(
          targetRow,
          1,
          1,
          4
        )
        .setValues([[
          employeeId,
          fullName,
          email,
          username
        ]]);


      sheet
        .getRange(
          targetRow,
          6,
          1,
          2
        )
        .setValues([[
          role,
          status
        ]]);

    }


    // Contact Number (column I), kept as text
    sheet
      .getRange(targetRow, 9)
      .setNumberFormat("@")
      .setValue(contactNumber);

  }


  upsertUserPermissions_(
    permissionSheet,
    username,
    role,
    user.permissions || {}
  );


  clearUsersCache();


  SpreadsheetApp.flush();


  return {

    status: true,

    message:
      mode === "add"
        ? "User added successfully."
        : "User updated successfully."

  };

}


/* ==========================================
   UPDATE USER PERMISSIONS
========================================== */

function upsertUserPermissions_(
  sheet,
  username,
  role,
  permissions
) {

  const lastCol =
    sheet.getLastColumn();


  if (lastCol < 1) {
    return;
  }


  const headers =
    sheet
      .getRange(
        1,
        1,
        1,
        lastCol
      )
      .getDisplayValues()[0];


  const lastRow =
    sheet.getLastRow();


  const values =
    lastRow >= 2
      ? sheet
          .getRange(
            2,
            1,
            lastRow - 1,
            lastCol
          )
          .getDisplayValues()
      : [];


  let rowNumber = -1;


  for (
    let i = 0;
    i < values.length;
    i++
  ) {

    if (
      String(
        values[i][0] || ""
      )
      .trim()
      .toLowerCase() ===
      username.toLowerCase()
    ) {

      rowNumber =
        i + 2;

      break;

    }

  }


  if (rowNumber === -1) {

    rowNumber =
      Math.max(
        2,
        sheet.getLastRow() + 1
      );

    sheet
      .getRange(
        rowNumber,
        1
      )
      .setValue(username);

  }

  else {

    sheet
      .getRange(
        rowNumber,
        1
      )
      .setValue(username);

  }


  const isAdmin =
    String(role)
      .toLowerCase() ===
    "admin";


  const output = [];


  for (
    let c = 1;
    c < headers.length;
    c++
  ) {

    const key =
      normalizePermissionName(
        headers[c]
      );


    output.push(
      isAdmin
        ? true
        : permissions[key] === true
    );

  }


  if (output.length) {

    sheet
      .getRange(
        rowNumber,
        2,
        1,
        output.length
      )
      .setValues([
        output
      ]);

  }

}
