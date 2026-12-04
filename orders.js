const postgres = require("postgres");
const { cert, getApps, initializeApp } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

let database;

function getDatabase() {
  if (!process.env.DATABASE_URL) {
    throw new HttpError(503, "Order storage is not configured.");
  }

  if (!database) {
    database = postgres(process.env.DATABASE_URL, {
      ssl: "require",
      max: 1,
      idle_timeout: 20,
      connect_timeout: 10,
      prepare: false,
    });
  }

  return database;
}

function getFirebaseAuth() {
  const serviceAccountJson = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!serviceAccountJson) {
    throw new HttpError(503, "Firebase server authentication is not configured.");
  }

  if (getApps().length === 0) {
    let serviceAccount;
    try {
      serviceAccount = JSON.parse(serviceAccountJson);
    } catch {
      throw new HttpError(503, "Firebase server credentials are invalid.");
    }

    if (
      typeof serviceAccount.project_id !== "string" ||
      typeof serviceAccount.client_email !== "string" ||
      typeof serviceAccount.private_key !== "string"
    ) {
      throw new HttpError(503, "Firebase server credentials are incomplete.");
    }

    initializeApp({
      credential: cert({
        ...serviceAccount,
        private_key: serviceAccount.private_key.replace(/\\n/g, "\n"),
      }),
    });
  }

  return getAuth();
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
    const sql = getDatabase();
    const productIds = items.map((item) => item.productId);

    const order = await sql.begin(async (transaction) => {
      const products = await transaction`
        SELECT id, name, price::text AS price
        FROM products
        WHERE id = ANY(${transaction.array(productIds, "text")})
          AND is_active = TRUE
      `;

      if (products.length !== items.length) {
        throw new HttpError(400, "One or more products are unavailable.");
      }

      const productsById = new Map(products.map((product) => [product.id, product]));
      const lines = items.map((item) => {
        const product = productsById.get(item.productId);
        const unitPrice = Number(product.price);
        const unitPriceCents = Math.round(unitPrice * 100);
        if (
          !Number.isFinite(unitPrice) ||
          unitPrice < 0 ||
          !Number.isSafeInteger(unitPriceCents) ||
          Math.abs(unitPrice * 100 - unitPriceCents) > 0.00001
        ) {
          throw new Error("A product has an invalid database price.");
        }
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
      const total = totalCents / 100;

      const [savedOrder] = await transaction`
        INSERT INTO orders (
          firebase_uid,
          customer_email,
          customer_name,
          phone,
          address_line,
          city,
          postal_code,
          total_amount,
          payment_method
        )
        VALUES (
          ${user.uid},
          ${user.email || null},
          ${shipping.fullName},
          ${shipping.phone},
          ${shipping.addressLine},
          ${shipping.city},
          ${shipping.postalCode},
          ${total},
          'cash_on_delivery'
        )
        RETURNING id::text AS id, total_amount::float8 AS total
      `;

      for (const line of lines) {
        await transaction`
          INSERT INTO order_items (
            order_id, product_id, product_name, unit_price, quantity, line_total
          )
          VALUES (
            ${savedOrder.id},
            ${line.productId},
            ${line.name},
            ${line.unitPrice},
            ${line.quantity},
            ${line.lineTotal}
          )
        `;
      }

      return savedOrder;
    });

    return response.status(201).json({
      orderId: order.id,
      total: order.total,
      status: "pending",
      paymentMethod: "cash_on_delivery",
    });
  } catch (error) {
    if (error instanceof HttpError) {
      return sendError(response, error.status, error.message);
    }

    console.error("Order creation failed.", {
      code: error && typeof error.code === "string" ? error.code : "unknown",
    });
    return sendError(response, 500, "We couldn’t save your order. Please try again.");
  }
};
