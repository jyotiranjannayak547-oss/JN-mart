let products = [];
const cart = new Map();
const productGrid = document.querySelector("#product-grid");
const searchInput = document.querySelector("#search");
const categoryNav = document.querySelector(".categories");
const cartCount = document.querySelector("#cart-count");
const cartItems = document.querySelector("#cart-items");
const cartEmpty = document.querySelector("#cart-empty");
const cartBottom = document.querySelector("#cart-bottom");
const overlay = document.querySelector("#overlay");
const productViewOverlay = document.querySelector("#product-view-overlay");
const productViewContent = document.querySelector("#product-view-content");
const toast = document.querySelector("#toast");
const checkoutForm = document.querySelector("#checkout-form");
const checkoutError = document.querySelector("#checkout-error");
const productSyncStatus = document.querySelector("#product-sync-status");
const MAX_ITEM_QUANTITY = 2;
let activeCategory = "All";
let toastTimer;
let productRefreshInProgress = false;
let productViewTrigger = null;
let activeProductViewId = null;

const formatPrice = (price) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(price);

function renderProducts() {
  const searchTerm = searchInput.value.trim().toLowerCase();
  const visibleProducts = products.filter((product) => {
    const matchesCategory =
      activeCategory === "All" || product.category === activeCategory;
    const matchesSearch =
      !searchTerm ||
      `${product.name} ${product.category}`.toLowerCase().includes(searchTerm);
    return matchesCategory && matchesSearch;
  });

  document.querySelector("#product-total").textContent =
    `${visibleProducts.length} ${visibleProducts.length === 1 ? "item" : "items"}`;
  document.querySelector("#empty-message").hidden = visibleProducts.length > 0;
  document.querySelector("#empty-message").textContent = products.length
    ? "No products found. Try another search."
    : "No products are available right now. Please try again later.";
  productGrid.innerHTML = visibleProducts
    .map(
      (product) => `
        <article class="product-card">
          <div class="product-picture">
            ${product.image ? `<img src="${escapeHtml(product.image)}" alt="${escapeHtml(product.name)}" loading="lazy" />` : ""}
            ${product.tag ? `<span class="product-tag">${escapeHtml(product.tag)}</span>` : ""}
            <button class="quick-view-button" type="button" data-view="${escapeHtml(product.id)}" aria-label="View ${escapeHtml(product.name)} details">
              Quick view
            </button>
            <button class="add-button" type="button" data-add="${escapeHtml(product.id)}">
              Add to cart · ${formatPrice(product.price)}
            </button>
          </div>
          <div class="product-info">
            <span class="product-category">${escapeHtml(product.category)}</span>
            <h3>${escapeHtml(product.name)}</h3>
            <span class="product-price">${formatPrice(product.price)}</span>
          </div>
        </article>`,
    )
    .join("");
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);
}

function getProductImages(product) {
  return product.images?.length
    ? product.images
    : product.image
      ? [product.image]
      : [];
}

function renderCategories() {
  const categories = [...new Set(products.map((product) => product.category))]
    .sort((left, right) => left.localeCompare(right));
  if (activeCategory !== "All" && !categories.includes(activeCategory)) {
    activeCategory = "All";
  }

  categoryNav.innerHTML = ["All", ...categories]
    .map(
      (category) => `
        <button class="category-button${category === activeCategory ? " active" : ""}"
          type="button" data-category="${escapeHtml(category)}"
          aria-pressed="${category === activeCategory}">
          ${category === "All" ? "All items" : escapeHtml(category)}
        </button>`
    )
    .join("");
}

async function refreshProducts() {
  if (productRefreshInProgress) return;
  productRefreshInProgress = true;
  if (products.length === 0) {
    productSyncStatus.innerHTML =
      '<span class="jn-loader-mark" aria-hidden="true">jn</span><span>Loading your favourites...</span>';
    productSyncStatus.classList.add("is-loading");
    productSyncStatus.hidden = false;
    document.querySelector("#empty-message").hidden = true;
  }

  try {
    const response = await fetch("/api/products");
    const result = await response.json();
    if (!response.ok) {
      throw new Error(result.error || "The product list could not be loaded.");
    }
    if (
      !result ||
      !Array.isArray(result.products) ||
      result.products.some(
        (product) =>
          !product ||
          typeof product.id !== "string" ||
          typeof product.name !== "string" ||
          typeof product.category !== "string" ||
          typeof product.price !== "number" ||
          !Number.isFinite(product.price) ||
          typeof product.tag !== "string" ||
          typeof product.image !== "string" ||
          (typeof product.description !== "undefined" &&
            typeof product.description !== "string") ||
          (typeof product.images !== "undefined" &&
            (!Array.isArray(product.images) ||
              product.images.length > 3 ||
              product.images.some((image) => typeof image !== "string")))
      )
    ) {
      throw new Error("The product service returned an invalid product list.");
    }

    products = result.products;
    const availableIds = new Set(products.map((product) => product.id));
    for (const productId of cart.keys()) {
      if (!availableIds.has(productId)) cart.delete(productId);
    }
    productSyncStatus.hidden = true;
    productSyncStatus.classList.remove("is-loading");
    renderCategories();
    renderProducts();
    renderCart();
  } catch (error) {
    console.error("Could not refresh products from Google Sheets:", error);
    productSyncStatus.classList.remove("is-loading");
    productSyncStatus.textContent = products.length
      ? "Could not refresh products. Showing the last loaded list."
      : "Products could not be loaded. Please try again later.";
    productSyncStatus.hidden = false;
  } finally {
    productRefreshInProgress = false;
  }
}

function addToCart(productId) {
  const quantity = cart.get(productId) ?? 0;
  if (quantity >= MAX_ITEM_QUANTITY) {
    showToast(`Maximum ${MAX_ITEM_QUANTITY} per product`);
    return;
  }
  cart.set(productId, quantity + 1);
  renderCart();
  const product = products.find((item) => item.id === productId);
  showToast(`${product.name} added to your cart`);
}

function updateQuantity(productId, change) {
  const nextQuantity = Math.min(
    MAX_ITEM_QUANTITY,
    (cart.get(productId) ?? 0) + change,
  );
  if (nextQuantity <= 0) cart.delete(productId);
  else cart.set(productId, nextQuantity);
  renderCart();
}

function renderCart() {
  const quantity = [...cart.values()].reduce((sum, item) => sum + item, 0);
  const subtotal = products.reduce(
    (sum, product) => sum + product.price * (cart.get(product.id) ?? 0),
    0,
  );
  const hasItems = quantity > 0;

  cartCount.textContent = String(quantity);
  document.querySelector("#cart-title-count").textContent = `(${quantity})`;
  cartEmpty.hidden = hasItems;
  cartBottom.hidden = !hasItems;
  document.querySelector("#cart-subtotal").textContent = formatPrice(subtotal);

  cartItems.innerHTML = products
    .filter((product) => cart.has(product.id))
    .map(
      (product) => `
        <article class="cart-row">
          ${product.image ? `<img src="${escapeHtml(product.image)}" alt="" />` : ""}
          <div class="cart-row-info">
            <strong>${escapeHtml(product.name)}</strong>
            <span>${formatPrice(product.price)}</span>
            <div class="quantity-control" aria-label="Quantity">
              <button type="button" data-quantity="${escapeHtml(product.id)}" data-change="-1" aria-label="Remove one">−</button>
              <span>${cart.get(product.id)}</span>
              <button type="button" data-quantity="${escapeHtml(product.id)}" data-change="1" aria-label="Add one" ${cart.get(product.id) >= MAX_ITEM_QUANTITY ? "disabled" : ""}>+</button>
            </div>
          </div>
          <strong class="cart-row-total">${formatPrice(product.price * cart.get(product.id))}</strong>
        </article>`,
    )
    .join("");
}

function showToast(message, duration = 2000) {
  toast.textContent = message;
  toast.classList.add("show");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.classList.remove("show"), duration);
}

function openCart() {
  const signedInUser = firebaseAuth?.currentUser;
  const nameInput = checkoutForm.elements.namedItem("fullName");
  if (signedInUser?.displayName && nameInput && !nameInput.value) {
    nameInput.value = signedInUser.displayName;
  }
  overlay.hidden = false;
  document.querySelector("#close-cart").focus();
  document.body.style.overflow = "hidden";
}

function closeCart() {
  overlay.hidden = true;
  document.body.style.overflow = "";
  document.querySelector("#open-cart").focus();
}

function openProductView(productId, trigger) {
  const product = products.find((item) => item.id === productId);
  if (!product) return;

  activeProductViewId = productId;
  productViewTrigger = trigger;
  const images = getProductImages(product);
  productViewContent.innerHTML = `
    <div class="product-view-gallery">
      <div class="product-view-image">
        ${images.length ? `<img class="product-view-main-image" src="${escapeHtml(images[0])}" alt="${escapeHtml(product.name)}" />` : ""}
        ${product.tag ? `<span class="product-tag">${escapeHtml(product.tag)}</span>` : ""}
      </div>
      ${images.length > 1 ? `
        <div class="product-view-thumbnails" role="group" aria-label="Product images">
          ${images.map((image, index) => `
            <button class="product-view-thumbnail${index === 0 ? " active" : ""}" type="button"
              data-view-image="${index}" aria-label="Show image ${index + 1}" aria-pressed="${index === 0}">
              <img src="${escapeHtml(image)}" alt="" />
            </button>`).join("")}
        </div>` : ""}
    </div>
    <div class="product-view-info">
      <p class="eyebrow">${escapeHtml(product.category)}</p>
      <h2 id="product-view-title">${escapeHtml(product.name)}</h2>
      <p class="product-view-price">${formatPrice(product.price)}</p>
      <p class="product-view-note">${escapeHtml(
        typeof product.description === "string" && product.description.trim()
          ? product.description
          : "A closer look at this everyday find.",
      )}</p>
      <button class="product-view-add" type="button" data-view-add="${escapeHtml(product.id)}">
        Add to cart · ${formatPrice(product.price)}
      </button>
    </div>`;
  productViewOverlay.hidden = false;
  document.body.style.overflow = "hidden";
  document.querySelector("#close-product-view").focus();
}

function closeProductView() {
  productViewOverlay.hidden = true;
  document.body.style.overflow = "";
  if (productViewTrigger?.isConnected) productViewTrigger.focus();
}

productGrid.addEventListener("click", (event) => {
  const viewButton = event.target.closest("[data-view]");
  if (viewButton) {
    openProductView(viewButton.dataset.view, viewButton);
    return;
  }
  const addButton = event.target.closest("[data-add]");
  if (addButton) addToCart(addButton.dataset.add);
});

productViewContent.addEventListener("click", (event) => {
  const imageButton = event.target.closest("[data-view-image]");
  if (imageButton) {
    const product = products.find((item) => item.id === activeProductViewId);
    const image = product && getProductImages(product)[Number(imageButton.dataset.viewImage)];
    if (!image) return;

    const mainImage = productViewContent.querySelector(".product-view-main-image");
    if (mainImage) {
      mainImage.src = image;
      mainImage.alt = product.name;
    }
    productViewContent.querySelectorAll("[data-view-image]").forEach((button) => {
      const isSelected = button === imageButton;
      button.classList.toggle("active", isSelected);
      button.setAttribute("aria-pressed", String(isSelected));
    });
    return;
  }

  const button = event.target.closest("[data-view-add]");
  if (!button) return;
  addToCart(button.dataset.viewAdd);
  closeProductView();
});

cartItems.addEventListener("click", (event) => {
  const button = event.target.closest("[data-quantity]");
  if (button) {
    updateQuantity(button.dataset.quantity, Number(button.dataset.change));
  }
});

categoryNav.addEventListener("click", (event) => {
  const button = event.target.closest("[data-category]");
  if (!button) return;
  activeCategory = button.dataset.category;
  renderCategories();
  renderProducts();
});

searchInput.addEventListener("input", renderProducts);
document.querySelector("#open-cart").addEventListener("click", openCart);
document.querySelector("#close-cart").addEventListener("click", closeCart);
document.querySelector("#close-cart-backdrop").addEventListener("click", closeCart);
document.querySelector("#close-product-view").addEventListener("click", closeProductView);
document.querySelector("#close-product-view-backdrop").addEventListener("click", closeProductView);
document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  if (!productViewOverlay.hidden) closeProductView();
  else if (!overlay.hidden) closeCart();
});

document.querySelector("#year").textContent = String(new Date().getFullYear());
renderCategories();
renderProducts();
renderCart();
refreshProducts();
window.setInterval(refreshProducts, 30_000);
window.addEventListener("focus", refreshProducts);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") refreshProducts();
});

const authPage = document.querySelector("#auth-page");
const storeApp = document.querySelector("#store-app");
const authForm = document.querySelector("#auth-form");
const authError = document.querySelector("#auth-error");
const authHelp = document.querySelector("#auth-help");
const authSubmit = document.querySelector("#auth-submit");
const authPassword = document.querySelector("#auth-password");
const nameField = document.querySelector("#name-field");
const confirmPasswordField = document.querySelector("#confirm-password-field");
const confirmPassword = document.querySelector("#auth-confirm-password");
let authMode = "signin";
let firebaseAuth = null;
let signingIn = false;

const firebaseConfig = window.JN_MART_FIREBASE_CONFIG;
const firebaseConfigReady =
  firebaseConfig &&
  ["apiKey", "authDomain", "projectId", "appId"].every(
    (key) =>
      typeof firebaseConfig[key] === "string" &&
      firebaseConfig[key].trim() &&
      !firebaseConfig[key].includes("YOUR_"),
  );

function setAuthError(message = "") {
  authError.textContent = message;
  authError.hidden = !message;
}

function getAuthErrorMessage(error) {
  const messages = {
    "auth/invalid-credential": "The email or password is incorrect.",
    "auth/invalid-email": "Enter a valid email address.",
    "auth/email-already-in-use": "An account with this email already exists.",
    "auth/weak-password": "Choose a password with at least 6 characters.",
    "auth/popup-closed-by-user": "The Google sign-in window was closed.",
    "auth/popup-blocked": "Allow pop-ups in your browser and try again.",
    "auth/unauthorized-domain":
      "This website address is not allowed in your Firebase settings.",
    "auth/too-many-requests": "Too many attempts. Please wait and try again.",
    "auth/network-request-failed": "Check your internet connection and try again.",
  };
  return messages[error.code] ?? "Sign-in failed. Please try again.";
}

function setAuthMode(mode) {
  authMode = mode;
  const isSignup = mode === "signup";
  document.querySelector("#auth-title").textContent = isSignup
    ? "Create your account"
    : "Sign in to your account";
  document.querySelector("#auth-description").textContent = isSignup
    ? "Create an account to find your new everyday favourites."
    : "Sign in to discover your new everyday favourites.";
  document.querySelector("#auth-submit").textContent = isSignup
    ? "Create account"
    : "Sign in";
  document.querySelector("#auth-switch-label").textContent = isSignup
    ? "Already have an account?"
    : "New to JN Mart?";
  document.querySelector("#auth-switch-button").textContent = isSignup
    ? "Sign in"
    : "Create an account";
  nameField.hidden = !isSignup;
  document.querySelector("#auth-name").required = isSignup;
  confirmPasswordField.hidden = !isSignup;
  confirmPassword.required = isSignup;
  authPassword.autocomplete = isSignup ? "new-password" : "current-password";
  confirmPassword.value = "";
  setAuthError();
}

function setSignedIn(user) {
  authPage.hidden = Boolean(user);
  storeApp.hidden = !user;
  if (user) {
    document.querySelector("#signed-in-name").textContent =
      user.displayName || user.email || "Signed in";
  } else {
    cart.clear();
    renderCart();
  }
}

if (!firebaseConfigReady || typeof firebase === "undefined") {
  authHelp.hidden = false;
  authHelp.textContent =
    "Add your Firebase web app settings in firebase-config.js. Then enable Email/Password and Google under Firebase Authentication.";
  authSubmit.disabled = true;
  document.querySelector("#google-sign-in").disabled = true;
} else {
  try {
    if (!firebase.apps.length) {
      firebase.initializeApp(firebaseConfig);
    }
    firebaseAuth = firebase.auth();
    firebaseAuth.onAuthStateChanged(
      (user) => setSignedIn(user),
      (error) => {
        setSignedIn(null);
        setAuthError(getAuthErrorMessage(error));
      },
    );
  } catch (error) {
    console.error("Firebase could not be initialized:", error);
    authHelp.hidden = false;
    authHelp.textContent =
      "Firebase could not be initialized. Check the settings in firebase-config.js.";
    authSubmit.disabled = true;
    document.querySelector("#google-sign-in").disabled = true;
  }
}

authForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!firebaseAuth || signingIn) return;

  setAuthError();
  if (
    authMode === "signup" &&
    authPassword.value !== confirmPassword.value
  ) {
    setAuthError("The passwords do not match.");
    return;
  }

  signingIn = true;
  authSubmit.disabled = true;
  authSubmit.textContent = "Please wait…";

  try {
    if (authMode === "signup") {
      const credential = await firebaseAuth.createUserWithEmailAndPassword(
        document.querySelector("#auth-email").value.trim(),
        authPassword.value,
      );
      const name = document.querySelector("#auth-name").value.trim();
      if (name) await credential.user.updateProfile({ displayName: name });
    } else {
      await firebaseAuth.signInWithEmailAndPassword(
        document.querySelector("#auth-email").value.trim(),
        authPassword.value,
      );
    }
  } catch (error) {
    setAuthError(getAuthErrorMessage(error));
  } finally {
    signingIn = false;
    authSubmit.disabled = !firebaseAuth;
    authSubmit.textContent =
      authMode === "signup" ? "Create account" : "Sign in";
  }
});

document.querySelector("#google-sign-in").addEventListener("click", async () => {
  if (!firebaseAuth || signingIn) return;
  setAuthError();
  signingIn = true;
  document.querySelector("#google-sign-in").disabled = true;
  try {
    await firebaseAuth.signInWithPopup(
      new firebase.auth.GoogleAuthProvider(),
    );
  } catch (error) {
    setAuthError(getAuthErrorMessage(error));
  } finally {
    signingIn = false;
    document.querySelector("#google-sign-in").disabled = !firebaseAuth;
  }
});

document.querySelector("#auth-switch-button").addEventListener("click", () => {
  setAuthMode(authMode === "signin" ? "signup" : "signin");
});

document.querySelector("#sign-out").addEventListener("click", async () => {
  if (!firebaseAuth) return;
  try {
    await firebaseAuth.signOut();
  } catch (error) {
    console.error("Could not sign out:", error);
    showToast("Could not sign out. Please try again.");
  }
});

checkoutForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!firebaseAuth?.currentUser || cart.size === 0) return;

  checkoutError.hidden = true;
  const submitButton = document.querySelector("#checkout-button");
  submitButton.disabled = true;
  submitButton.textContent = "Placing your order…";

  const formData = new FormData(checkoutForm);
  const shipping = {
    fullName: String(formData.get("fullName") ?? "").trim(),
    phone: String(formData.get("phone") ?? "").trim(),
    addressLine: String(formData.get("addressLine") ?? "").trim(),
    city: String(formData.get("city") ?? "").trim(),
    postalCode: String(formData.get("postalCode") ?? "").trim(),
  };

  try {
    const idToken = await firebaseAuth.currentUser.getIdToken();
    const response = await fetch("/api/orders", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${idToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        items: [...cart].map(([productId, quantity]) => ({ productId, quantity })),
        shipping,
      }),
    });
    const responseText = await response.text();
    let result;

    try {
      result = JSON.parse(responseText);
    } catch {
      if (!response.ok) {
        throw new Error(
          `The order service is unavailable (${response.status}). Please try again later.`
        );
      }
      throw new Error("The server returned an invalid response.");
    }

    if (!response.ok) {
      throw new Error(result.error ?? "We couldn’t place your order.");
    }

    cart.clear();
    renderCart();
    checkoutForm.reset();
    closeCart();
    showToast(`Order #${result.orderId} placed successfully!`, 6000);
  } catch (error) {
    checkoutError.textContent =
      error instanceof Error
        ? error.message
        : "We couldn’t place your order. Please try again.";
    checkoutError.hidden = false;
  } finally {
    submitButton.disabled = false;
    submitButton.textContent = "Place order · Cash on delivery";
  }
});
