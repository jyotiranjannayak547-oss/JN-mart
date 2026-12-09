const { HttpError, sheetsRequest } = require("../lib/google-sheets");

function parseProducts(rows) {
  const products = [];
  const seenIds = new Set();

  for (const row of rows) {
    if (!Array.isArray(row) || row[0] === undefined || row[0] === "") continue;

    const [rawId, rawName, rawPrice, rawActive, rawCategory, rawTag, rawImage] = row;
    if (
      rawActive !== undefined &&
      String(rawActive).trim().toUpperCase() !== "TRUE"
    ) {
      continue;
    }

    const id = String(rawId).trim();
    const price = Number(rawPrice);
    if (
      !id ||
      id.length > 100 ||
      typeof rawName !== "string" ||
      !rawName.trim() ||
      rawName.trim().length > 200 ||
      rawPrice === "" ||
      rawPrice === null ||
      rawPrice === undefined ||
      !Number.isFinite(price) ||
      price < 0 ||
      !Number.isSafeInteger(Math.round(price * 100)) ||
      Math.abs(price * 100 - Math.round(price * 100)) > 0.00001 ||
      seenIds.has(id)
    ) {
      throw new HttpError(503, "The Google Sheets product list is invalid.");
    }

    const image = typeof rawImage === "string" ? rawImage.trim() : "";
    const category =
      typeof rawCategory === "string" && rawCategory.trim()
        ? rawCategory.trim()
        : "Other";
    const tag = typeof rawTag === "string" ? rawTag.trim() : "";
    const imageSegments = image.split("/");
    const isLocalImagePath =
      imageSegments[0] === "images" &&
      imageSegments.length > 1 &&
      imageSegments.every(
        (segment, index) =>
          index === 0
            ? segment === "images"
            : /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(segment)
      ) &&
      /\.(?:avif|gif|jpe?g|png|webp)$/i.test(image);
    if (
      category.length > 60 ||
      tag.length > 50 ||
      image.length > 2048 ||
      (image && !/^https:\/\//i.test(image) && !isLocalImagePath)
    ) {
      throw new HttpError(
        503,
        "Product display data is invalid; images must use HTTPS URLs or paths under images/."
      );
    }

    products.push({
      id,
      name: rawName.trim(),
      price,
      category,
      tag,
      image,
    });
    seenIds.add(id);
  }

  return products;
}

function sendError(response, status, message) {
  return response.status(status).json({ error: message });
}

module.exports = async function listProducts(request, response) {
  if (request.method !== "GET") {
    response.setHeader("Allow", "GET");
    return sendError(response, 405, "Method not allowed.");
  }

  try {
    const result = await sheetsRequest("'Products'!A2:G", {
      query: { valueRenderOption: "UNFORMATTED_VALUE" },
    });
    const rows = Array.isArray(result.values) ? result.values : [];
    response.setHeader(
      "Cache-Control",
      "public, max-age=15, s-maxage=30, stale-while-revalidate=30"
    );
    return response.status(200).json({ products: parseProducts(rows) });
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
    console.error("Product list could not be loaded.", logDetails);
    return sendError(
      response,
      500,
      "We couldn’t load products right now. Please try again later."
    );
  }
};
