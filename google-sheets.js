const { JWT } = require("google-auth-library");

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const SHEETS_SCOPE = "https://www.googleapis.com/auth/spreadsheets";
let serviceAccount;
let sheetsAuth;

function getServiceAccount() {
  if (serviceAccount) return serviceAccount;

  const serviceAccountJson = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!serviceAccountJson) {
    throw new HttpError(503, "Firebase server authentication is not configured.");
  }

  let credentials;
  try {
    credentials = JSON.parse(serviceAccountJson);
  } catch {
    throw new HttpError(503, "Firebase server credentials are invalid.");
  }

  if (
    !credentials ||
    typeof credentials !== "object" ||
    Array.isArray(credentials) ||
    typeof credentials.project_id !== "string" ||
    typeof credentials.client_email !== "string" ||
    typeof credentials.private_key !== "string"
  ) {
    throw new HttpError(503, "Firebase server credentials are incomplete.");
  }

  serviceAccount = credentials;
  serviceAccount.private_key = serviceAccount.private_key.replace(/\\n/g, "\n");
  return serviceAccount;
}

function getSpreadsheetId() {
  const configured =
    process.env.GOOGLE_SHEETS_SPREADSHEET_ID ||
    process.env.GOOGLE_SPREADSHEET_ID;
  if (!configured) return "";

  const value = configured.trim();
  const urlMatch = value.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  return urlMatch ? urlMatch[1] : value;
}

function getSheetsAuth() {
  if (!getSpreadsheetId()) {
    throw new HttpError(503, "Google Sheets storage is not configured.");
  }

  if (!sheetsAuth) {
    const account = getServiceAccount();
    sheetsAuth = new JWT({
      email: account.client_email,
      key: account.private_key,
      scopes: [SHEETS_SCOPE],
    });
  }

  return sheetsAuth;
}

async function sheetsRequest(range, options = {}) {
  const spreadsheetId = getSpreadsheetId();
  const { token } = await getSheetsAuth().getAccessToken();
  if (!token) {
    throw new HttpError(503, "Google Sheets authentication is unavailable.");
  }

  const query = new URLSearchParams(options.query);
  const rangePath =
    options.append
      ? `${encodeURIComponent(range)}:append`
      : encodeURIComponent(range);
  const url =
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}` +
    `/values/${rangePath}${query.size ? `?${query}` : ""}`;
  const response = await fetch(url, {
    method: options.method || "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      ...(options.body ? { "Content-Type": "application/json" } : {}),
    },
    ...(options.body ? { body: JSON.stringify(options.body) } : {}),
  });

  if (!response.ok) {
    let googleMessage;
    try {
      const body = await response.json();
      if (body && body.error && typeof body.error.message === "string") {
        googleMessage = body.error.message;
      }
    } catch {
      // Some error responses may not include a JSON body; the HTTP status is still useful.
    }

    if (response.status === 403) {
      throw new HttpError(
        503,
        "Google Sheets denied access. Enable the Google Sheets API and share the spreadsheet with your service account email as an Editor."
      );
    }

    const error = new Error(`Google Sheets request failed (${response.status}).`);
    error.code = `GOOGLE_SHEETS_HTTP_${response.status}`;
    if (googleMessage) error.googleMessage = googleMessage;
    throw error;
  }

  return response.json();
}

module.exports = { HttpError, getServiceAccount, sheetsRequest };
