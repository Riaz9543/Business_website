// ============================================================
// UI HELPERS & VIEW MANAGEMENT
// ============================================================
const VIEW_TITLES = {
    dashboard: "Dashboard",
    pos: "Checkout / POS",
    products: "Products",
    stocklogs: "Stock In / Out",
    sales: "Sales Ledger",
    reports: "Reports",
    users: "User Management",
    settings: "System Settings",
    activity: "Activity Log",
    notes: "Team Notes",
    customers: "Customers",
    suppliers: "Suppliers",
    expiry: "Expiry Alerts",
    market: "Market Research",
    about: "About / Contact"
};

function switchView(view) {
    document.querySelectorAll(".app-view").forEach(v => v.classList.remove("active"));
    const target = document.getElementById("view-" + view);
    if (target) target.classList.add("active");
    document.querySelectorAll(".sidebar-nav .nav-link").forEach(l => l.classList.toggle("active", l.dataset.view === view));
    const pageTitleEl = document.getElementById("pageTitle");
    if (pageTitleEl) pageTitleEl.textContent = VIEW_TITLES[view] || view;
    const sidebarEl = document.getElementById("sidebar");
    if (window.innerWidth < 992 && sidebarEl) sidebarEl.classList.remove("open");
    // Trigger view-specific rendering
    if (view === "reports" && typeof renderReports === "function") renderReports();
    if (view === "notes" && typeof renderNotes === "function") renderNotes();
    if (view === "pos" && typeof renderPOSGrid === "function") renderPOSGrid();
    if (view === "customers" && typeof renderCustomers === "function") renderCustomers();
    if (view === "suppliers" && typeof renderSuppliers === "function") renderSuppliers();
    if (view === "expiry" && typeof renderExpiryAlerts === "function") renderExpiryAlerts();
    if (view === "market") {
        // Optionally auto‑generate insights? Let user click button.
    }
}

function applyRoleVisibility(role) {
    document.querySelectorAll(".admin-only").forEach(el => { el.style.display = role === "admin" ? "" : "none"; });
    document.querySelectorAll(".manager-only").forEach(el => { el.style.display = (role === "admin" || role === "manager") ? "" : "none"; });
}

function hydrateUserChrome() {
    const u = state.currentUser;
    document.getElementById("sidebarUserName").textContent = u.name;
    document.getElementById("topbarUserName").textContent = u.name;
    document.getElementById("userAvatar").textContent = initials(u.name);
    document.getElementById("dropdownEmail").textContent = u.email;
    const pill = document.getElementById("topbarRolePill");
    pill.textContent = u.role;
    pill.className = "role-pill role-" + u.role;
}

function cleanupListeners() {
    if (state.unsubscribers) { state.unsubscribers.forEach(unsub => unsub());
        state.unsubscribers = []; }
}

// Dark mode
function initDarkMode() {
    const btn = document.getElementById("darkToggleBtn");
    const html = document.documentElement;
    const saved = localStorage.getItem("stockledger-theme");
    if (saved === "dark") html.setAttribute("data-bs-theme", "dark");
    btn.addEventListener("click", () => {
        const current = html.getAttribute("data-bs-theme");
        const next = current === "dark" ? "light" : "dark";
        html.setAttribute("data-bs-theme", next);
        localStorage.setItem("stockledger-theme", next);
        btn.innerHTML = next === "dark" ? '<i class="bi bi-sun"></i>' : '<i class="bi bi-moon"></i>';
        if (document.getElementById("view-dashboard").classList.contains("active")) {
            setTimeout(renderGrossProfitChartCanvas, 100);
        }
    });
    btn.innerHTML = html.getAttribute("data-bs-theme") === "dark" ? '<i class="bi bi-sun"></i>' : '<i class="bi bi-moon"></i>';
}