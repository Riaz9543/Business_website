// ============================================================
// 1. FIREBASE CONFIG
// ============================================================
const firebaseConfig = {
    apiKey: "AIzaSyAHFhMKmvcwa5w_8zoqEP3acqER4U0JPi0",
    authDomain: "notes-d5824.firebaseapp.com",
    databaseURL: "https://notes-d5824-default-rtdb.asia-southeast1.firebasedatabase.app",
    projectId: "notes-d5824",
    storageBucket: "notes-d5824.firebasestorage.app",
    messagingSenderId: "781060169088",
    appId: "1:781060169088:web:aaed92481a5e9fd91bb565"
};
firebase.initializeApp(firebaseConfig);
const auth = firebase.auth();
const db = firebase.firestore();
const storage = firebase.storage();

// Secondary app for user creation (isolated auth)
let secondaryApp = null;
function getSecondaryApp() {
    try { secondaryApp = firebase.app("SecondaryApp"); } catch (e) { secondaryApp = firebase.initializeApp(firebaseConfig, "SecondaryApp"); }
    return secondaryApp;
}

// ============================================================
// 2. GLOBAL STATE
// ============================================================
window.state = {
    currentUser: null,
    unsubscribers: [],
    products: [],
    sales: [],
    stockLogs: [],
    users: [],
    notes: [],
    customers: [],
    customerTransactions: [],
    suppliers: [],
    settings: { shopName: "", currencySymbol: "$", lowStockThreshold: 10, geminiApiKey: "" },
    cart: [],
    revenueChart: null,
    grossProfitChart: null,
    financialDateRange: { from: null, to: null },
    categories: [],
    selectedCustomerId: null,
};

// ============================================================
// 3. SHARED HELPERS
// ============================================================
function fmtDate(timestamp) {
    if (!timestamp) return "—";
    const d = timestamp.toDate ? timestamp.toDate() : new Date(timestamp);
    return d.toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" });
}

function fmtDateShort(timestamp) {
    if (!timestamp) return "—";
    const d = timestamp.toDate ? timestamp.toDate() : new Date(timestamp);
    return d.toLocaleDateString(undefined, { dateStyle: "medium" });
}

function fmtMoney(amount) {
    const symbol = state.settings?.currencySymbol || "$";
    return symbol + Number(amount || 0).toFixed(2);
}

function escapeHtml(str) {
    if (!str) return "";
    const div = document.createElement("div");
    div.textContent = str;
    return div.innerHTML;
}

function showToast(message, type = "info") {
    const stack = document.getElementById("toastStack");
    const toast = document.createElement("div");
    toast.className =
        `toast align-items-center text-white bg-${type === "error" ? "danger" : type === "success" ? "success" : "primary"} border-0`;
    toast.setAttribute("role", "alert");
    toast.innerHTML =
        `<div class="d-flex"><div class="toast-body">${escapeHtml(message)}</div><button type="button" class="btn-close btn-close-white me-2 m-auto" data-bs-dismiss="toast"></button></div>`;
    stack.appendChild(toast);
    const bsToast = new bootstrap.Toast(toast, { delay: 4000 });
    bsToast.show();
    toast.addEventListener("hidden.bs.toast", () => toast.remove());
}

function openConfirm(title, message, onConfirm) {
    document.getElementById("confirmModalTitle").textContent = title;
    document.getElementById("confirmModalBody").textContent = message;
    const modal = new bootstrap.Modal(document.getElementById("confirmModal"));
    const actionBtn = document.getElementById("confirmModalActionBtn");
    const handler = () => { actionBtn.removeEventListener("click", handler);
        modal.hide();
        onConfirm(); };
    actionBtn.addEventListener("click", handler);
    modal.show();
}

function hasRole(role) {
    return state.currentUser && (role === "admin" ? state.currentUser.role === "admin" :
        role === "manager" ? ["admin", "manager"].includes(state.currentUser.role) : false);
}

function toggleLoading(show, text = "Loading…") {
    const overlay = document.getElementById("loadingOverlay");
    const textEl = document.getElementById("loadingText");
    if (show) { overlay.style.display = "flex";
        textEl.textContent = text; } else { overlay.style.display = "none"; }
}

function initials(name) {
    if (!name) return "?";
    const parts = name.trim().split(/\s+/);
    if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
    return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
}

async function logActivity(action, detail) {
    if (!state.currentUser) return;
    try {
        await db.collection("activityLog").add({
            action,
            detail,
            userId: state.currentUser.uid,
            userName: state.currentUser.name,
            timestamp: firebase.firestore.FieldValue.serverTimestamp(),
        });
    } catch (err) { console.warn("Failed to log activity:", err); }
}

function friendlyAuthError(err) {
    const map = {
        "auth/invalid-email": "That email address looks invalid.",
        "auth/user-disabled": "This account has been disabled.",
        "auth/user-not-found": "No account found with that email.",
        "auth/wrong-password": "Incorrect password.",
        "auth/invalid-credential": "Incorrect email or password.",
        "auth/email-already-in-use": "That email is already registered.",
        "auth/weak-password": "Password should be at least 6 characters.",
        "auth/too-many-requests": "Too many attempts. Please wait and try again.",
    };
    return map[err.code] || err.message;
}

function stockStatus(p) {
    const threshold = p.lowStockThreshold ?? (state.settings.lowStockThreshold || 10);
    if (p.stock <= 0) return { label: "Out of stock", cls: "stock-out" };
    if (p.stock <= threshold) return { label: "Low stock", cls: "stock-low" };
    return { label: "In stock", cls: "stock-ok" };
}

function downloadCSV(filename, rows, headers) {
    let csv = headers.join(",") + "\n";
    rows.forEach(r => {
        csv += r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(",") + "\n";
    });
    const blob = new Blob([csv], { type: "text/csv" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = filename;
    link.click();
    URL.revokeObjectURL(link.href);
}

function getProductImageUrl(product) {
    if (product.imageUrl) return product.imageUrl;
    return null;
}

function productImageHtml(product, cls = "product-thumb-sm") {
    const url = getProductImageUrl(product);
    if (url) return `<img src="${url}" class="${cls}" alt="${escapeHtml(product.name)}" />`;
    return `<div class="${cls}-placeholder"><i class="bi bi-image"></i></div>`;
}

function getSupplierName(id) {
    if (!id) return "—";
    const s = state.suppliers.find(x => x.id === id);
    return s ? s.name : "—";
}