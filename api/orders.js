const { randomUUID } = require("node:crypto");
const { JWT } = require("google-auth-library");
const { cert, getApps, initializeApp } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");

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

function getFirebaseAuth() {
  if (getApps().length === 0) {
    initializeApp({
      credential: cert(getServiceAccount()),
    });
  }

  return getAuth();
}

function getSheetsAuth() {
  if (!getSpreadsheetId()) {
    throw new HttpError(503, "Google Sheets order storage is not configured.");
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

function getSpreadsheetId() {
  const configured =
    process.env.GOOGLE_SHEETS_SPREADSHEET_ID ||
    process.env.GOOGLE_SPREADSHEET_ID;
  if (!configured) return "";

  const value = configured.trim();
  const urlMatch = value.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  return urlMatch ? urlMatch[1] : value;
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

async function getProducts(productIds) {
  const result = await sheetsRequest("'Products'!A2:D", {
    query: { valueRenderOption: "UNFORMATTED_VALUE" },
  });
  const rows = Array.isArray(result.values) ? result.values : [];
  const products = new Map();

  for (const row of rows) {
    if (!Array.isArray(row) || !row[0]) continue;
    const [id, name, rawPrice, rawActive] = row;
    if (
      rawActive !== undefined &&
      String(rawActive).trim().toUpperCase() !== "TRUE"
    ) {
      continue;
    }

    const price = Number(rawPrice);
    if (
      typeof name !== "string" ||
      !name.trim() ||
      rawPrice === "" ||
      rawPrice === null ||
      rawPrice === undefined ||
      !Number.isFinite(price) ||
      price < 0 ||
      !Number.isSafeInteger(Math.round(price * 100)) ||
      Math.abs(price * 100 - Math.round(price * 100)) > 0.00001 ||
      products.has(String(id))
    ) {
      throw new HttpError(503, "The Google Sheets product list is invalid.");
    }

    products.set(String(id), { id: String(id), name: name.trim(), price });
  }

  const selectedProducts = productIds.map((id) => products.get(id));
  if (selectedProducts.some((product) => !product)) {
    throw new HttpError(400, "One or more products are unavailable.");
  }
  return selectedProducts;
}

function validateOrder(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new HttpError(400, "Invalid order details.");
  }

  const { items, shipping } = body;
  if (!Array.isArray(items) || items.length === 0 || items.length > 50) {
    throw new HttpError(400, "Your cart is empty or contains too many items.");
  }

  const seenProductIds = new Set();
  for (const item of items) {
    if (
      !item ||
      typeof item.productId !== "string" ||
      item.productId.length > 100 ||
      !Number.isInteger(item.quantity) ||
      item.quantity < 1 ||
      item.quantity > 99
    ) {
      throw new HttpError(400, "Your cart contains an invalid item.");
    }
    if (seenProductIds.has(item.productId)) {
      throw new HttpError(400, "Your cart contains a duplicate item.");
    }
    seenProductIds.add(item.productId);
  }

  const fields = ["fullName", "phone", "addressLine", "city", "postalCode"];
  if (!shipping || typeof shipping !== "object" || Array.isArray(shipping)) {
    throw new HttpError(400, "Enter your delivery details.");
  }

  const details = {};
  for (const field of fields) {
    if (typeof shipping[field] !== "string") {
      throw new HttpError(400, "Enter all required delivery details.");
    }
    details[field] = shipping[field].trim();
  }

  if (details.fullName.length < 2 || details.fullName.length > 100) {
    throw new HttpError(400, "Enter a valid full name.");
  }
  if (!/^[+0-9()\-\s]{7,20}$/.test(details.phone)) {
    throw new HttpError(400, "Enter a valid phone number.");
  }
  if (details.addressLine.length < 5 || details.addressLine.length > 300) {
    throw new HttpError(400, "Enter a valid delivery address.");
  }
  if (details.city.length < 2 || details.city.length > 100) {
    throw new HttpError(400, "Enter a valid city.");
  }
  if (!/^[A-Za-z0-9 -]{3,12}$/.test(details.postalCode)) {
    throw new HttpError(400, "Enter a valid postal code.");
  }

  return { items, shipping: details };
}

function sendError(response, status, message) {
  return response.status(status).json({ error: message });
}

module.exports = async function createOrder(request, response) {
  if (request.method !== "POST") {
    response.setHeader("Allow", "POST");
    return sendError(response, 405, "Method not allowed.");
  }

  try {
    const authorization = request.headers.authorization || "";
    const match = authorization.match(/^Bearer\s+(.+)$/i);
    if (!match) {
      throw new HttpError(401, "Please sign in before placing an order.");
    }

    let user;
    try {
      user = await getFirebaseAuth().verifyIdToken(match[1]);
    } catch (error) {
      if (error instanceof HttpError) throw error;
      throw new HttpError(401, "Your sign-in has expired. Please sign in again.");
    }

    const { items, shipping } = validateOrder(request.body);
    const productIds = items.map((item) => item.productId);
    const products = await getProducts(productIds);
    const productsById = new Map(products.map((product) => [product.id, product]));
    const lines = items.map((item) => {
      const product = productsById.get(item.productId);
      const unitPriceCents = Math.round(product.price * 100);
      return {
        ...item,
        name: product.name,
        unitPrice: unitPriceCents / 100,
        lineTotal: (unitPriceCents * item.quantity) / 100,
        lineTotalCents: unitPriceCents * item.quantity,
      };
    });

    const totalCents = lines.reduce((sum, line) => sum + line.lineTotalCents, 0);
    if (!Number.isSafeInteger(totalCents) || totalCents > 1000000000) {
      throw new HttpError(400, "The order total is invalid.");
    }

    const orderId = randomUUID();
    const total = totalCents / 100;
    await sheetsRequest("'Orders'!A:M", {
      method: "POST",
      append: true,
      query: {
        valueInputOption: "RAW",
        insertDataOption: "INSERT_ROWS",
      },
      body: {
        majorDimension: "ROWS",
        values: [[
          orderId,
          new Date().toISOString(),
          user.uid,
          user.email || "",
          shipping.fullName,
          shipping.phone,
          shipping.addressLine,
          shipping.city,
          shipping.postalCode,
          total,
          "pending",
          "cash_on_delivery",
          JSON.stringify(lines.map(({ lineTotalCents, ...line }) => line)),
        ]],
      },
    });

    return response.status(201).json({
      orderId,
      total,
      status: "pending",
      paymentMethod: "cash_on_delivery",
    });
  } catch (error) {
    if (error instanceof HttpError) {
      return sendError(response, error.status, error.message);
    }

    const logDetails = {
      code: error && typeof error.code === "string" ? error.code : "unknown",
    };
    if (error && typeof error.googleMessage === "string") {
      logDetails.googleMessage = error.googleMessage;
    }
    console.error("Order creation failed.", logDetails);
    return sendError(response, 500, "We couldn’t save your order. Please try again.");
  }
};
