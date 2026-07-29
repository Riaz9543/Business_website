// ============================================================
// REALTIME FIRESTORE LISTENERS
// ============================================================
function attachRealtimeListeners() {
    // Settings
    state.unsubscribers.push(
        db.collection("settings").doc("shop").onSnapshot(snap => {
            if (snap.exists) Object.assign(state.settings, snap.data());
            hydrateSettingsForm();
            renderProducts();
            renderPOSGrid();
            renderCart();
            renderSales();
            renderDashboard();
            renderCustomers();
            renderSuppliers();
            renderExpiryAlerts();
        }, err => showToast("Settings sync error: " + err.message, "error"))
    );

    // Products
    state.unsubscribers.push(
        db.collection("products").orderBy("name").onSnapshot(snap => {
            state.products = snap.docs.map(d => ({ id: d.id, ...d.data() }));
            renderProducts();
            renderPOSGrid();
            renderDashboard();
            renderLowStock();
            populateStockLogProductSelect();
            populateCategoryList();
            renderReports();
            renderSuppliers();
            renderExpiryAlerts();
        }, err => showToast("Products sync error: " + err.message, "error"))
    );

    // Sales
    if (hasRole("manager")) {
        state.unsubscribers.push(
            db.collection("sales").orderBy("timestamp", "desc").limit(500).onSnapshot(snap => {
                state.sales = snap.docs.map(d => ({ id: d.id, ...d.data() }));
                renderSales();
                renderDashboard();
                renderReports();
            }, err => showToast("Sales sync error: " + err.message, "error"))
        );
    }

    // Stock logs
    if (hasRole("manager")) {
        state.unsubscribers.push(
            db.collection("stockLogs").orderBy("timestamp", "desc").limit(500).onSnapshot(snap => {
                state.stockLogs = snap.docs.map(d => ({ id: d.id, ...d.data() }));
                renderStockLogs();
                renderStockMovementSummary();
                renderDashboard();
                renderReports();
                renderSuppliers();
                renderExpiryAlerts();
            }, err => showToast("Stock log sync error: " + err.message, "error"))
        );
    }

    // Users (admin only)
    if (hasRole("admin")) {
        state.unsubscribers.push(
            db.collection("users").orderBy("name").onSnapshot(snap => {
                state.users = snap.docs.map(d => ({ id: d.id, ...d.data() }));
                renderUsers();
            }, err => showToast("User sync error: " + err.message, "error"))
        );
        state.unsubscribers.push(
            db.collection("activityLog").orderBy("timestamp", "desc").limit(200).onSnapshot(snap => {
                renderActivity(snap.docs.map(d => ({ id: d.id, ...d.data() })));
            }, err => showToast("Activity sync error: " + err.message, "error"))
        );
    }

    // Notes
    state.unsubscribers.push(
        db.collection("notes").orderBy("timestamp", "desc").onSnapshot(snap => {
            state.notes = snap.docs.map(d => ({ id: d.id, ...d.data() }));
            renderNotes();
        }, err => showToast("Notes sync error: " + err.message, "error"))
    );

    // Customers
    state.unsubscribers.push(
        db.collection("customers").orderBy("name").onSnapshot(snap => {
            state.customers = snap.docs.map(d => ({ id: d.id, ...d.data() }));
            renderCustomers();
            populatePOSCustomerList();
        }, err => showToast("Customers sync error: " + err.message, "error"))
    );

    // Suppliers
    state.unsubscribers.push(
        db.collection("suppliers").orderBy("name").onSnapshot(snap => {
            state.suppliers = snap.docs.map(d => ({ id: d.id, ...d.data() }));
            renderSuppliers();
            populateSupplierSelects();
        }, err => showToast("Suppliers sync error: " + err.message, "error"))
    );
}