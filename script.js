const products = [
  {
    id: "mug-set",
    name: "Sunday ceramic mug set",
    category: "Home",
    price: 899,
    tag: "BESTSELLER",
    image: "https://images.unsplash.com/photo-1514228742587-6b1558fcca3d?auto=format&fit=crop&w=700&q=80",
  },
  {
    id: "desk-lamp",
    name: "Little desk lamp",
    category: "Home",
    price: 1799,
    tag: "JUST IN",
    image: "https://images.unsplash.com/photo-1507473885765-e6ed057f782c?auto=format&fit=crop&w=700&q=80",
  },
  {
    id: "bottle",
    name: "Everyday water bottle",
    category: "Lifestyle",
    price: 749,
    tag: "",
    image: "https://images.unsplash.com/photo-1602143407151-7111542de6e8?auto=format&fit=crop&w=700&q=80",
  },
  {
    id: "headphones",
    name: "Studio wireless headphones",
    category: "Tech",
    price: 2499,
    tag: "POPULAR",
    image: "https://images.unsplash.com/photo-1505740420928-5e560c06d30e?auto=format&fit=crop&w=700&q=80",
  },
  {
    id: "tote",
    name: "Market day tote bag",
    category: "Lifestyle",
    price: 599,
    tag: "",
    image: "https://images.unsplash.com/photo-1590874103328-eac38a683ce7?auto=format&fit=crop&w=700&q=80",
  },
  {
    id: "coffee-set",
    name: "Slow morning coffee set",
    category: "Home",
    price: 1299,
    tag: "STAFF FAVE",
    image: "https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?auto=format&fit=crop&w=700&q=80",
  },
  {
    id: "speaker",
    name: "Pocket Bluetooth speaker",
    category: "Tech",
    price: 1599,
    tag: "",
    image: "https://images.unsplash.com/photo-1608043152269-423dbba4e7e1?auto=format&fit=crop&w=700&q=80",
  },
  {
    id: "throw",
    name: "Soft-knit throw blanket",
    category: "Home",
    price: 1899,
    tag: "",
    image: "https://images.unsplash.com/photo-1600210492486-724fe5c67fb0?auto=format&fit=crop&w=700&q=80",
  },
];

const cart = new Map();
const productGrid = document.querySelector("#product-grid");
const searchInput = document.querySelector("#search");
const categoryButtons = document.querySelectorAll(".category-button");
const cartCount = document.querySelector("#cart-count");
const cartItems = document.querySelector("#cart-items");
const cartEmpty = document.querySelector("#cart-empty");
const cartBottom = document.querySelector("#cart-bottom");
const overlay = document.querySelector("#overlay");
const toast = document.querySelector("#toast");
const checkoutForm = document.querySelector("#checkout-form");
const checkoutError = document.querySelector("#checkout-error");
let activeCategory = "All";
let toastTimer;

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
  productGrid.innerHTML = visibleProducts
    .map(
      (product) => `
        <article class="product-card">
          <div class="product-picture">
            <img src="${product.image}" alt="${product.name}" loading="lazy" />
            ${product.tag ? `<span class="product-tag">${product.tag}</span>` : ""}
            <button class="add-button" type="button" data-add="${product.id}">
              Add to cart · ${formatPrice(product.price)}
            </button>
          </div>
          <div class="product-info">
            <span class="product-category">${product.category}</span>
            <h3>${product.name}</h3>
            <span class="product-price">${formatPrice(product.price)}</span>
          </div>
        </article>`,
    )
    .join("");
}

function addToCart(productId) {
  cart.set(productId, (cart.get(productId) ?? 0) + 1);
  renderCart();
  const product = products.find((item) => item.id === productId);
  showToast(`${product.name} added to your cart`);
}

function updateQuantity(productId, change) {
  const nextQuantity = (cart.get(productId) ?? 0) + change;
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
          <img src="${product.image}" alt="" />
          <div class="cart-row-info">
            <strong>${product.name}</strong>
            <span>${formatPrice(product.price)}</span>
            <div class="quantity-control" aria-label="Quantity">
              <button type="button" data-quantity="${product.id}" data-change="-1" aria-label="Remove one">−</button>
              <span>${cart.get(product.id)}</span>
              <button type="button" data-quantity="${product.id}" data-change="1" aria-label="Add one">+</button>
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

productGrid.addEventListener("click", (event) => {
  const button = event.target.closest("[data-add]");
  if (button) addToCart(button.dataset.add);
});

cartItems.addEventListener("click", (event) => {
  const button = event.target.closest("[data-quantity]");
  if (button) {
    updateQuantity(button.dataset.quantity, Number(button.dataset.change));
  }
});

categoryButtons.forEach((button) => {
  button.addEventListener("click", () => {
    activeCategory = button.dataset.category;
    categoryButtons.forEach((item) => item.classList.toggle("active", item === button));
    renderProducts();
  });
});

searchInput.addEventListener("input", renderProducts);
document.querySelector("#open-cart").addEventListener("click", openCart);
document.querySelector("#close-cart").addEventListener("click", closeCart);
document.querySelector("#close-cart-backdrop").addEventListener("click", closeCart);
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !overlay.hidden) closeCart();
});

document.querySelector("#year").textContent = String(new Date().getFullYear());
renderProducts();
renderCart();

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
