// ============================================================
// ALL GLOBAL RENDERING FUNCTIONS (called from listeners and views)
// ============================================================

// ----- PRODUCTS -----
function renderProducts() {
    try {
        const tbody = document.getElementById("productsTableBody");
        const search = (document.getElementById("productSearch")?.value || "").toLowerCase();
        const list = state.products.filter(p => !search || p.name.toLowerCase().includes(search) || (p.sku || "").toLowerCase().includes(search) || (p.category || "").toLowerCase().includes(search));
        const empty = document.getElementById("productsEmptyState");
        if (empty) empty.style.display = list.length ? "none" : "block";
        if (!tbody) return;
        tbody.innerHTML = list.map(p => {
            const st = stockStatus(p);
            const imgHtml = productImageHtml(p, 'product-thumb-sm');
            const supplierName = getSupplierName(p.supplierId);
            return `<tr>
                        <td>${imgHtml}</td>
                        <td class="fw-semibold text-truncate" style="max-width:120px;" title="${escapeHtml(p.name)}">${escapeHtml(p.name)}</td>
                        <td class="mono text-muted text-truncate" style="max-width:100px;" title="${escapeHtml(p.sku || "—")}">${escapeHtml(p.sku || "—")}</td>
                        <td class="text-truncate" style="max-width:110px;" title="${escapeHtml(p.category || "—")}">${escapeHtml(p.category || "—")}</td>
                        <td class="text-truncate" style="max-width:110px;" title="${escapeHtml(supplierName)}">${supplierName !== "—" ? `<span class="supplier-tag"><i class="bi bi-truck"></i> ${escapeHtml(supplierName)}</span>` : "—"}</td>
                        <td class="num mono">${fmtMoney(p.price)}</td>
                        <td class="num mono">${p.stock}</td>
                        <td><span class="stock-badge ${st.cls}">${st.label}</span></td>
                        <td class="manager-only text-end"><button class="btn btn-sm btn-outline-secondary edit-product-btn" data-id="${p.id}"><i class="bi bi-pencil"></i></button></td>
                      </tr>`;
        }).join("");
        applyRoleVisibility(state.currentUser?.role);
        tbody.querySelectorAll(".edit-product-btn").forEach(btn => {
            btn.addEventListener("click", () => openEditProduct(btn.dataset.id));
        });
    } catch (e) { console.warn("renderProducts error:", e); }
}

function populateCategoryList() {
    try {
        const cats = [...new Set(state.products.map(p => p.category).filter(Boolean))];
        const datalist = document.getElementById("categoryList");
        if (datalist) datalist.innerHTML = cats.map(c => `<option value="${escapeHtml(c)}">`).join("");
        const container = document.getElementById("categoryListContainer");
        if (container) {
            container.innerHTML = cats.map(c =>
                `<span class="category-tag">${escapeHtml(c)} <button class="btn btn-sm btn-link text-danger p-0 ms-1 del-cat-btn" data-cat="${escapeHtml(c)}"><i class="bi bi-x"></i></button></span>`
            ).join("");
            container.querySelectorAll(".del-cat-btn").forEach(btn => {
                btn.addEventListener("click", () => {
                    const cat = btn.dataset.cat;
                    openConfirm("Delete category?", `Remove "${cat}" from all products?`, async () => {
                        const batch = db.batch();
                        state.products.filter(p => p.category === cat).forEach(p => {
                            const ref = db.collection("products").doc(p.id);
                            batch.update(ref, { category: "" });
                        });
                        await batch.commit();
                        showToast(`Category "${cat}" removed from all products.`, "success");
                    });
                });
            });
        }
    } catch (e) { console.warn("populateCategoryList error:", e); }
}

function openEditProduct(id) {
    const p = state.products.find(x => x.id === id);
    if (!p) return;
    document.getElementById("productId").value = p.id;
    document.getElementById("productName").value = p.name;
    document.getElementById("productSku").value = p.sku || "";
    document.getElementById("productCategory").value = p.category || "";
    document.getElementById("productPrice").value = p.price;
    document.getElementById("productCost").value = p.cost || 0;
    document.getElementById("productThreshold").value = p.lowStockThreshold ?? "";
    document.getElementById("productSupplier").value = p.supplierId || "";
    document.getElementById("productExpiryDate").value = p.expiryDate || "";
    document.getElementById("productBatchNumber").value = p.batchNumber || "";
    if (p.imageUrl) {
        document.getElementById("productImageUrl").value = p.imageUrl;
        document.getElementById("productImagePreview").src = p.imageUrl;
        document.getElementById("productImagePreviewWrap").style.display = "inline-block";
    } else {
        document.getElementById("productImageUrl").value = "";
        document.getElementById("productImagePreviewWrap").style.display = "none";
    }
    document.getElementById("productModalTitle").textContent = "Edit product";
    document.getElementById("deleteProductBtn").style.display = hasRole("admin") ? "inline-block" : "none";
    document.getElementById("productFormError").style.display = "none";
    applyRoleVisibility(state.currentUser?.role);
    bootstrap.Modal.getOrCreateInstance(document.getElementById("productModal")).show();
}

// ----- STOCK LOGS -----
function populateStockLogProductSelect() {
    try {
        const sel = document.getElementById("stockLogProduct");
        if (!sel) return;
        const current = sel.value;
        sel.innerHTML = state.products.map(p =>
            `<option value="${p.id}">${escapeHtml(p.name)} (${p.stock} in stock)</option>`).join("");
        if (current) sel.value = current;
        updateStockLogNewStock();
    } catch (e) { console.warn("populateStockLogProductSelect error:", e); }
}

function populateSupplierSelects() {
    try {
        const selects = [
            document.getElementById("productSupplier"),
            document.getElementById("stockLogSupplier")
        ];
        selects.forEach(sel => {
            if (!sel) return;
            const current = sel.value;
            sel.innerHTML = `<option value="">— None —</option>` +
                state.suppliers.map(s =>
                    `<option value="${s.id}">${escapeHtml(s.name)}</option>`
                ).join("");
            if (current) sel.value = current;
        });
    } catch (e) { console.warn("populateSupplierSelects error:", e); }
}

function updateStockLogNewStock() {
    try {
        const productId = document.getElementById("stockLogProduct").value;
        const qty = parseInt(document.getElementById("stockLogQty").value) || 0;
        const type = document.getElementById("stockLogType").value;
        const preview = document.getElementById("stockLogNewStockPreview");
        const product = state.products.find(p => p.id === productId);
        if (!product) { if (preview) preview.value = "—"; return; }
        let newStock = product.stock;
        if (type === "in") newStock += qty;
        else newStock -= qty;
        if (preview) preview.value = newStock < 0 ? "⚠️ negative" : newStock;
        const label = document.getElementById("stockLogPriceLabel");
        if (label) {
            if (type === "in") label.textContent = "(cost price)";
            else if (type === "out") label.textContent = "(sell / cost price)";
            else label.textContent = "(cost price)";
        }
        recalcBulkUnitPrice();
        const supplierRow = document.getElementById("stockLogSupplierRow");
        if (supplierRow) supplierRow.style.display = type === "in" ? "block" : "none";
    } catch (e) { console.warn("updateStockLogNewStock error:", e); }
}

function recalcBulkUnitPrice() {
    const qty = parseInt(document.getElementById("stockLogQty").value) || 0;
    const bulkTotal = parseFloat(document.getElementById("stockLogBulkTotal").value) || 0;
    const displayEl = document.getElementById("calculatedUnitPrice");
    const hiddenEl = document.getElementById("stockLogBulkUnitPrice");
    const perUnitInput = document.getElementById("stockLogPrice");
    if (qty > 0 && bulkTotal > 0) {
        const unitPrice = bulkTotal / qty;
        displayEl.textContent = fmtMoney(unitPrice);
        hiddenEl.value = unitPrice.toFixed(4);
        perUnitInput.value = unitPrice.toFixed(2);
        document.getElementById("bulkPricingRow").classList.add("highlight");
    } else {
        if (qty > 0 && bulkTotal === 0) displayEl.textContent = "Enter total value";
        else if (qty === 0) displayEl.textContent = "—";
        else displayEl.textContent = "—";
        hiddenEl.value = "0";
        document.getElementById("bulkPricingRow").classList.remove("highlight");
    }
}

function togglePricingStrategy() {
    const isPerUnit = document.getElementById("strategyPerUnit").checked;
    document.getElementById("perUnitPriceRow").style.display = isPerUnit ? "flex" : "none";
    document.getElementById("bulkPricingRow").style.display = isPerUnit ? "none" : "block";
    document.getElementById("stockLogPrice").required = isPerUnit;
}

function populateStockLogForm() {
    document.getElementById("stockLogProduct")?.addEventListener("change", updateStockLogNewStock);
    document.getElementById("stockLogQty")?.addEventListener("input", updateStockLogNewStock);
    document.getElementById("stockLogType")?.addEventListener("change", updateStockLogNewStock);
    document.getElementById("strategyPerUnit")?.addEventListener("change", togglePricingStrategy);
    document.getElementById("strategyBulk")?.addEventListener("change", togglePricingStrategy);
    document.getElementById("stockLogBulkTotal")?.addEventListener("input", recalcBulkUnitPrice);
    document.getElementById("stockLogQty")?.addEventListener("input", recalcBulkUnitPrice);
    togglePricingStrategy();
}

function renderStockLogs() {
    try {
        const tbody = document.getElementById("stockLogsTableBody");
        if (!tbody) return;
        const empty = document.getElementById("stockLogsEmptyState");
        if (empty) empty.style.display = state.stockLogs.length ? "none" : "block";
        const typeBadge = { in: "stock-ok", out: "stock-low", damage: "stock-out", sale: "stock-low", refund: "stock-ok", void: "stock-ok" };
        tbody.innerHTML = state.stockLogs.map(l => {
            const supplierName = getSupplierName(l.supplierId);
            return `<tr>
                        <td class="text-muted small text-truncate" style="max-width:130px;" title="${fmtDate(l.timestamp)}">${fmtDate(l.timestamp)}</td>
                        <td class="text-truncate" style="max-width:120px;" title="${escapeHtml(l.productName)}">${escapeHtml(l.productName)}</td>
                        <td><span class="stock-badge ${typeBadge[l.type] || "stock-ok"}">${l.type}</span></td>
                        <td class="num mono">${l.type === "in" ? "+" : "-"}${l.qty}</td>
                        <td class="num mono">${l.price !== undefined && l.price !== null ? fmtMoney(l.price) : "—"}</td>
                        <td class="num mono">${l.newStock}</td>
                        <td class="text-truncate" style="max-width:100px;" title="${escapeHtml(supplierName)}">${supplierName !== "—" ? `<span class="supplier-tag"><i class="bi bi-truck"></i> ${escapeHtml(supplierName)}</span>` : "—"}</td>
                        <td class="small text-truncate" style="max-width:100px;" title="${escapeHtml(l.userName || "—")}">${escapeHtml(l.userName || "—")}</td>
                        <td class="small text-muted text-truncate" style="max-width:120px;" title="${escapeHtml(l.note || "—")}">${escapeHtml(l.note || "—")}</td>
                      </tr>`;
        }).join("");
    } catch (e) { console.warn("renderStockLogs error:", e); }
}

// ----- SALES -----
function renderSales() {
    try {
        const tbody = document.getElementById("salesTableBody");
        if (!tbody) return;
        let list = state.sales;
        if (state.currentUser?.role === "staff") list = list.filter(s => s.cashierId === state.currentUser.uid);
        const empty = document.getElementById("salesEmptyState");
        if (empty) empty.style.display = list.length ? "none" : "block";
        tbody.innerHTML = list.map(s =>
            `<tr>
                        <td class="text-muted small text-truncate" style="max-width:130px;" title="${fmtDate(s.timestamp)}">${fmtDate(s.timestamp)}</td>
                        <td class="mono text-truncate" style="max-width:100px;" title="#${s.id.slice(0,6).toUpperCase()}">#${s.id.slice(0,6).toUpperCase()} ${s.voided ? '<span class="badge text-bg-secondary">Voided</span>' : ""} ${s.refunded ? '<span class="badge text-bg-secondary">Refunded</span>' : ""}</td>
                        <td class="small text-truncate" style="max-width:100px;" title="${escapeHtml(s.cashierName || "—")}">${escapeHtml(s.cashierName || "—")}</td>
                        <td class="num">${(s.items || []).reduce((n,i) => n + i.qty, 0)}</td>
                        <td class="num mono">${fmtMoney(s.discount)}</td>
                        <td class="num mono fw-semibold">${fmtMoney(s.total)}</td>
                        <td><span class="payment-badge">${escapeHtml(s.paymentMethod || "Cash")}</span></td>
                        <td class="admin-only text-end"><button class="btn btn-sm btn-outline-secondary view-sale-btn" data-id="${s.id}"><i class="bi bi-eye"></i></button></td>
                      </tr>`
        ).join("");
        applyRoleVisibility(state.currentUser?.role);
        tbody.querySelectorAll(".view-sale-btn").forEach(btn => {
            btn.addEventListener("click", () => openReceipt(btn.dataset.id));
        });
    } catch (e) { console.warn("renderSales error:", e); }
}

function openReceipt(saleId) {
    const s = state.sales.find(x => x.id === saleId);
    if (!s) return;
    const body = document.getElementById("receiptBody");
    if (!body) return;
    body.innerHTML = `
        <div class="text-center fw-bold mb-1">${escapeHtml(state.settings.shopName || 'My Shop')}</div>
        <div class="d-flex justify-content-between small text-muted mb-2">
            <span>Receipt #${s.id.slice(0,6).toUpperCase()}</span>
            <span>${fmtDate(s.timestamp)}</span>
        </div>
        <div class="small mb-1">Cashier: <strong>${escapeHtml(s.cashierName || "—")}</strong></div>
        ${s.customer ? `<div class="small mb-2">Customer: <strong>${escapeHtml(s.customer)}</strong></div>` : ""}
        <table class="table table-sm mb-2">
            <thead><tr><th>Item</th><th class="text-end">Qty</th><th class="text-end">Price</th><th class="text-end">Line total</th></tr></thead>
            <tbody>${(s.items || []).map(i => `<tr><td>${escapeHtml(i.name)}</td><td class="text-end">${i.qty}</td><td class="text-end mono">${fmtMoney(i.price)}</td><td class="text-end mono">${fmtMoney(i.price * i.qty)}</td></tr>`).join("")}</tbody>
        </table>
        <div class="d-flex justify-content-between small"><span>Subtotal</span><span class="mono">${fmtMoney(s.subtotal)}</span></div>
        <div class="d-flex justify-content-between small"><span>Discount</span><span class="mono">${fmtMoney(s.discount)}</span></div>
        <div class="d-flex justify-content-between fw-bold"><span>Total</span><span class="mono">${fmtMoney(s.total)}</span></div>
        <div class="d-flex justify-content-between small text-muted"><span>Tendered</span><span class="mono">${fmtMoney(s.amountTendered)}</span></div>
        <div class="d-flex justify-content-between small text-muted"><span>Change</span><span class="mono">${fmtMoney(s.change)}</span></div>
        <div class="d-flex justify-content-between small text-muted"><span>Payment</span><span class="payment-badge">${escapeHtml(s.paymentMethod || "Cash")}</span></div>
        ${hasRole("admin") ? `<div class="d-flex justify-content-between small text-muted mt-2 pt-2 border-top"><span>Profit</span><span class="mono">${fmtMoney(s.profit)}</span></div>` : ""}
        <div class="text-center small text-muted mt-3">Thank you for your purchase!</div>
    `;

    const printBtn = document.getElementById("printReceiptBtn");
    if (printBtn) printBtn.onclick = () => window.print();

    const voidBtn = document.getElementById("voidSaleBtn");
    const returnBtn = document.getElementById("returnSaleBtn");

    // ─── VOID LOGIC ──────────────────────────────────────────────
    if (voidBtn) {
        const isVoidable = !s.voided && hasRole("admin");
        voidBtn.style.display = isVoidable ? "inline-block" : "none";
        voidBtn.onclick = async () => {
            if (s.voided) {
                showToast("This sale is already voided.", "warning");
                return;
            }
            const confirmed = await new Promise((resolve) => {
                openConfirm(
                    "Void Sale?",
                    `Are you sure you want to void sale #${s.id.slice(0,6).toUpperCase()}? This will reverse stock and cannot be undone.`,
                    () => resolve(true)
                );
            });
            if (!confirmed) return;

            try {
                await db.runTransaction(async (transaction) => {
                    // ---- READ PHASE: gather all data first ----
                    const saleRef = db.collection("sales").doc(s.id);
                    const saleSnap = await transaction.get(saleRef);
                    if (!saleSnap.exists) throw new Error("Sale not found.");
                    const saleData = saleSnap.data();
                    if (saleData.voided) throw new Error("Sale already voided.");

                    // Read each product document
                    const productRefs = (s.items || []).map(item => db.collection("products").doc(item.productId));
                    const productSnaps = await Promise.all(productRefs.map(ref => transaction.get(ref)));

                    // Read customer if exists
                    let customerSnap = null;
                    if (s.customerId) {
                        const customerRef = db.collection("customers").doc(s.customerId);
                        customerSnap = await transaction.get(customerRef);
                    }

                    // ---- WRITE PHASE: now perform all updates ----
                    // 1. Update each product stock and create stock logs
                    const productUpdates = [];
                    (s.items || []).forEach((item, idx) => {
                        const productSnap = productSnaps[idx];
                        if (productSnap.exists) {
                            const currentStock = productSnap.data().stock || 0;
                            const newStock = currentStock + item.qty;
                            // Update product
                            transaction.update(productRefs[idx], { stock: newStock });
                            // Create stock log
                            const logRef = db.collection("stockLogs").doc();
                            transaction.set(logRef, {
                                productId: item.productId,
                                productName: item.name,
                                type: "void",
                                qty: item.qty,
                                price: item.cost || 0,
                                previousStock: currentStock,
                                newStock: newStock,
                                note: `Voided sale #${s.id.slice(0,6).toUpperCase()}`,
                                userId: state.currentUser.uid,
                                userName: state.currentUser.name,
                                timestamp: firebase.firestore.FieldValue.serverTimestamp(),
                            });
                        }
                    });

                    // 2. Adjust customer balance if applicable
                    if (s.customerId && customerSnap && customerSnap.exists) {
                        const currentBalance = customerSnap.data().currentBalance || 0;
                        const newBalance = currentBalance - s.total;
                        const customerRef = db.collection("customers").doc(s.customerId);
                        transaction.update(customerRef, { currentBalance: newBalance });
                        const transRef = db.collection("customerTransactions").doc();
                        transaction.set(transRef, {
                            customerId: s.customerId,
                            type: "void",
                            amount: -s.total,
                            balanceAfter: newBalance,
                            note: `Voided sale #${s.id.slice(0,6).toUpperCase()}`,
                            saleId: s.id,
                            timestamp: firebase.firestore.FieldValue.serverTimestamp(),
                            userId: state.currentUser.uid,
                            userName: state.currentUser.name,
                        });
                    }

                    // 3. Mark sale as voided
                    transaction.update(saleRef, {
                        voided: true,
                        voidedAt: firebase.firestore.FieldValue.serverTimestamp(),
                        voidedBy: state.currentUser.uid,
                        voidedByName: state.currentUser.name,
                    });
                });

                await logActivity("Voided sale", `#${s.id.slice(0,6).toUpperCase()}`);
                showToast(`Sale #${s.id.slice(0,6).toUpperCase()} voided successfully.`, "success");
                bootstrap.Modal.getInstance(document.getElementById("receiptModal")).hide();
            } catch (err) {
                showToast("Void failed: " + err.message, "error");
            }
        };
    }

    // ─── REFUND LOGIC ─────────────────────────────────────────────
    if (returnBtn) {
        const isRefundable = !s.voided && !s.refunded && (hasRole("admin") || hasRole("manager"));
        returnBtn.style.display = isRefundable ? "inline-block" : "none";
        returnBtn.onclick = async () => {
            if (s.voided) {
                showToast("This sale is voided and cannot be refunded.", "warning");
                return;
            }
            if (s.refunded) {
                showToast("This sale is already refunded.", "warning");
                return;
            }
            const confirmed = await new Promise((resolve) => {
                openConfirm(
                    "Refund Sale?",
                    `Refund sale #${s.id.slice(0,6).toUpperCase()}? This will reverse stock and customer balance.`,
                    () => resolve(true)
                );
            });
            if (!confirmed) return;

            try {
                await db.runTransaction(async (transaction) => {
                    // ---- READ PHASE ----
                    const saleRef = db.collection("sales").doc(s.id);
                    const saleSnap = await transaction.get(saleRef);
                    if (!saleSnap.exists) throw new Error("Sale not found.");
                    const saleData = saleSnap.data();
                    if (saleData.voided || saleData.refunded) throw new Error("Sale cannot be refunded.");

                    const productRefs = (s.items || []).map(item => db.collection("products").doc(item.productId));
                    const productSnaps = await Promise.all(productRefs.map(ref => transaction.get(ref)));

                    let customerSnap = null;
                    if (s.customerId) {
                        const customerRef = db.collection("customers").doc(s.customerId);
                        customerSnap = await transaction.get(customerRef);
                    }

                    // ---- WRITE PHASE ----
                    (s.items || []).forEach((item, idx) => {
                        const productSnap = productSnaps[idx];
                        if (productSnap.exists) {
                            const currentStock = productSnap.data().stock || 0;
                            const newStock = currentStock + item.qty;
                            transaction.update(productRefs[idx], { stock: newStock });
                            const logRef = db.collection("stockLogs").doc();
                            transaction.set(logRef, {
                                productId: item.productId,
                                productName: item.name,
                                type: "refund",
                                qty: item.qty,
                                price: item.cost || 0,
                                previousStock: currentStock,
                                newStock: newStock,
                                note: `Refunded sale #${s.id.slice(0,6).toUpperCase()}`,
                                userId: state.currentUser.uid,
                                userName: state.currentUser.name,
                                timestamp: firebase.firestore.FieldValue.serverTimestamp(),
                            });
                        }
                    });

                    if (s.customerId && customerSnap && customerSnap.exists) {
                        const currentBalance = customerSnap.data().currentBalance || 0;
                        const newBalance = currentBalance - s.total;
                        const customerRef = db.collection("customers").doc(s.customerId);
                        transaction.update(customerRef, { currentBalance: newBalance });
                        const transRef = db.collection("customerTransactions").doc();
                        transaction.set(transRef, {
                            customerId: s.customerId,
                            type: "refund",
                            amount: -s.total,
                            balanceAfter: newBalance,
                            note: `Refunded sale #${s.id.slice(0,6).toUpperCase()}`,
                            saleId: s.id,
                            timestamp: firebase.firestore.FieldValue.serverTimestamp(),
                            userId: state.currentUser.uid,
                            userName: state.currentUser.name,
                        });
                    }

                    transaction.update(saleRef, {
                        refunded: true,
                        refundedAt: firebase.firestore.FieldValue.serverTimestamp(),
                        refundedBy: state.currentUser.uid,
                        refundedByName: state.currentUser.name,
                    });
                });

                await logActivity("Refunded sale", `#${s.id.slice(0,6).toUpperCase()}`);
                showToast(`Sale #${s.id.slice(0,6).toUpperCase()} refunded successfully.`, "success");
                bootstrap.Modal.getInstance(document.getElementById("receiptModal")).hide();
            } catch (err) {
                showToast("Refund failed: " + err.message, "error");
            }
        };
    }

    applyRoleVisibility(state.currentUser?.role);
    bootstrap.Modal.getOrCreateInstance(document.getElementById("receiptModal")).show();
}// ----- REPORTS -----
function getReportPeriod() {
    let from = state.financialDateRange.from;
    let to = state.financialDateRange.to;
    if (!from || !to) { const def = getDefaultRevenueRange();
        from = def.from;
        to = def.to; }
    return { from, to };
}

function filterSales(period) {
    return state.sales.filter(s => {
        if (s.voided || s.refunded) return false;
        if (!s.timestamp?.toDate) return false;
        const t = s.timestamp.toDate();
        return t >= period.from && t <= period.to;
    });
}

function renderReports() {
    try {
        const period = getReportPeriod();
        const sales = filterSales(period);
        const investment = calcPeriodInvestment(state.financialDateRange.from, state.financialDateRange.to);
        document.getElementById("repInvestment").textContent = fmtMoney(investment);
        const revenue = sales.reduce((s, sale) => s + (sale.total || 0), 0);
        document.getElementById("repRevenue").textContent = fmtMoney(revenue);
        document.getElementById("repRevenueDetailed").textContent = fmtMoney(revenue);
        document.getElementById("repCount").textContent = sales.length;
        let totalCogs = 0, totalLoss = 0;
        sales.forEach(s => {
            const cogs = (s.items || []).reduce((sum, item) => sum + (item.cost || 0) * (item.qty || 0), 0);
            totalCogs += cogs;
            const profit = (s.total || 0) - cogs;
            if (profit < 0) totalLoss += Math.abs(profit);
        });
        const damageLogs = state.stockLogs.filter(log => {
            if (log.type !== 'damage') return false;
            if (!log.timestamp || typeof log.timestamp.toDate !== 'function') return false;
            const t = log.timestamp.toDate();
            return t >= period.from && t <= period.to;
        });
        let damageValue = 0;
        damageLogs.forEach(log => { damageValue += (log.qty || 0) * (log.price || 0); });
        totalLoss += damageValue;
        const profit = revenue - totalCogs - damageValue;
        document.getElementById("repCogs").textContent = fmtMoney(totalCogs);
        document.getElementById("repCogsKpi").textContent = fmtMoney(totalCogs);
        document.getElementById("repProfit").textContent = fmtMoney(profit);
        document.getElementById("repProfitLoss").textContent = fmtMoney(profit);
        document.getElementById("repTotalLoss").textContent = fmtMoney(totalLoss);
        document.getElementById("repAvg").textContent = sales.length ? fmtMoney(revenue / sales.length) : fmtMoney(0);
        document.getElementById("repMargin").textContent = revenue > 0 ? ((profit / revenue) * 100).toFixed(1) + '%' : '0%';
        document.getElementById("repRoi").textContent = investment > 0 ? ((profit / investment) * 100).toFixed(1) + '%' : '0%';

        // Top Products
        const productMap = {};
        sales.forEach(s => (s.items || []).forEach(i => {
            if (!productMap[i.name]) productMap[i.name] = { units: 0, revenue: 0, cogs: 0, profit: 0 };
            productMap[i.name].units += i.qty;
            productMap[i.name].revenue += i.price * i.qty;
            productMap[i.name].cogs += (i.cost || 0) * i.qty;
        }));
        Object.keys(productMap).forEach(k => { productMap[k].profit = productMap[k].revenue - productMap[k].cogs; });
        const top = Object.entries(productMap).sort((a, b) => b[1].revenue - a[1].revenue).slice(0, 10);
        document.getElementById("topProductsEmpty").style.display = top.length ? "none" : "block";
        const topBody = document.getElementById("topProductsBody");
        if (topBody) {
            topBody.innerHTML = top.map(([name, d]) =>
                `<tr><td class="text-truncate" style="max-width:150px;" title="${escapeHtml(name)}">${escapeHtml(name)}</td><td class="num mono">${d.units}</td><td class="num mono">${fmtMoney(d.revenue)}</td><td class="num mono">${fmtMoney(d.cogs)}</td><td class="num mono">${fmtMoney(d.profit)}</td></tr>`
            ).join("");
        }

        // Category Sales
        const catMap = {};
        sales.forEach(sale => {
            (sale.items || []).forEach(item => {
                const prod = state.products.find(p => p.id === item.productId);
                const cat = prod?.category || 'Uncategorized';
                if (!catMap[cat]) catMap[cat] = { units: 0, revenue: 0, cogs: 0, profit: 0 };
                catMap[cat].units += item.qty;
                catMap[cat].revenue += item.price * item.qty;
                catMap[cat].cogs += (item.cost || 0) * item.qty;
            });
        });
        Object.keys(catMap).forEach(k => { catMap[k].profit = catMap[k].revenue - catMap[k].cogs; });
        const catTbody = document.getElementById("categorySalesBody");
        if (catTbody) {
            const sorted = Object.entries(catMap).sort((a, b) => b[1].revenue - a[1].revenue);
            catTbody.innerHTML = sorted.map(([cat, d]) =>
                `<tr><td class="text-truncate" style="max-width:120px;" title="${escapeHtml(cat)}">${escapeHtml(cat)}</td><td class="num mono">${d.units}</td><td class="num mono">${fmtMoney(d.revenue)}</td><td class="num mono">${fmtMoney(d.cogs)}</td><td class="num mono">${fmtMoney(d.profit)}</td></tr>`
            ).join('');
        }

        renderInvestmentBreakdown(investment);
    } catch (e) { console.warn("renderReports error:", e); }
}

function renderInvestmentBreakdown(periodInvestment) {
    const tbody = document.getElementById("investmentBreakdownBody");
    const empty = document.getElementById("investmentBreakdownEmpty");
    if (!tbody) return;
    let from = state.financialDateRange.from;
    let to = state.financialDateRange.to;
    if (!from || !to) { const def = getDefaultRevenueRange();
        from = def.from;
        to = def.to; }
    const periodPurchases = {};
    state.stockLogs.forEach(log => {
        if (log.type !== 'in') return;
        if (!log.timestamp || typeof log.timestamp.toDate !== 'function') return;
        const t = log.timestamp.toDate();
        if (t >= from && t <= to) {
            const cost = (log.qty || 0) * (log.price || 0);
            if (!periodPurchases[log.productId]) periodPurchases[log.productId] = { cost: 0, qty: 0 };
            periodPurchases[log.productId].cost += cost;
            periodPurchases[log.productId].qty += (log.qty || 0);
        }
    });
    const items = Object.entries(periodPurchases).map(([productId, data]) => {
        const product = state.products.find(p => p.id === productId);
        return { name: product ? product.name : 'Deleted product', stock: product ? product.stock : 0, cost: product ? product.cost : 0, inv: data.cost, qtyReceived: data.qty };
    }).filter(item => item.inv > 0).sort((a, b) => b.inv - a.inv).slice(0, 20);
    if (!items.length) { tbody.innerHTML = '';
        if (empty) empty.style.display = 'block'; return; }
    if (empty) empty.style.display = 'none';
    const totalInvestment = typeof periodInvestment === 'number' ? periodInvestment : 0;
    tbody.innerHTML = items.map(item => {
        const pct = totalInvestment > 0 ? (item.inv / totalInvestment * 100) : 0;
        return `<tr>
                    <td class="text-truncate" style="max-width:150px;" title="${escapeHtml(item.name)}">${escapeHtml(item.name)}</td>
                    <td class="num mono">${item.qtyReceived}</td>
                    <td class="num mono">${item.stock}</td>
                    <td class="num mono">${fmtMoney(item.cost)}</td>
                    <td class="num mono">${fmtMoney(item.inv)} <span class="text-muted small">(${pct.toFixed(1)}%)</span></td>
                  </tr>`;
    }).join('');
}

// ----- CUSTOMERS -----
function renderCustomers() {
    const tbody = document.getElementById("customersTableBody");
    const empty = document.getElementById("customersEmptyState");
    if (!tbody) return;
    const list = state.customers || [];
    if (empty) empty.style.display = list.length ? "none" : "block";
    tbody.innerHTML = list.map(c => {
        const balance = c.currentBalance || 0;
        let balanceClass = balance > 0 ? 'positive' : balance < 0 ? 'negative' : 'zero';
        return `<tr>
                    <td class="fw-semibold text-truncate" style="max-width:120px;" title="${escapeHtml(c.name)}">${escapeHtml(c.name)}</td>
                    <td class="text-truncate" style="max-width:120px;" title="${escapeHtml(c.phone)}">${escapeHtml(c.phone)}</td>
                    <td class="text-truncate" style="max-width:150px;" title="${escapeHtml(c.email || "")}">${escapeHtml(c.email || "—")}</td>
                    <td><span class="customer-balance ${balanceClass}">${fmtMoney(balance)}</span></td>
                    <td>${fmtMoney(c.creditLimit || 0)}</td>
                    <td class="text-end">
                        <button class="btn btn-sm btn-outline-secondary view-customer-btn" data-id="${c.id}" title="View transactions"><i class="bi bi-eye"></i></button>
                        <button class="btn btn-sm btn-outline-secondary edit-customer-btn" data-id="${c.id}" title="Edit"><i class="bi bi-pencil"></i></button>
                    </td>
                </tr>`;
    }).join("");
    tbody.querySelectorAll(".view-customer-btn").forEach(btn => btn.addEventListener("click", () => openCustomerDetail(btn.dataset.id)));
    tbody.querySelectorAll(".edit-customer-btn").forEach(btn => btn.addEventListener("click", () => openEditCustomer(btn.dataset.id)));
}

function populatePOSCustomerList() {
    const datalist = document.getElementById("posCustomerList");
    if (!datalist) return;
    datalist.innerHTML = state.customers.map(c => `<option value="${escapeHtml(c.name)} (${escapeHtml(c.phone)})" data-id="${c.id}"></option>`).join("");
}

function openEditCustomer(id) {
    const c = state.customers.find(x => x.id === id);
    if (!c) return;
    document.getElementById("customerId").value = c.id;
    document.getElementById("customerName").value = c.name;
    document.getElementById("customerPhone").value = c.phone;
    document.getElementById("customerEmail").value = c.email || "";
    document.getElementById("customerAddress").value = c.address || "";
    document.getElementById("customerCreditLimit").value = c.creditLimit || 0;
    document.getElementById("customerModalTitle").textContent = "Edit customer";
    document.getElementById("deleteCustomerBtn").style.display = "inline-block";
    document.getElementById("customerFormError").style.display = "none";
    bootstrap.Modal.getOrCreateInstance(document.getElementById("addCustomerModal")).show();
}

async function openCustomerDetail(customerId) {
    const customer = state.customers.find(c => c.id === customerId);
    if (!customer) return;
    document.getElementById("customerDetailTitle").textContent = customer.name;
    document.getElementById("customerDetailInfo").innerHTML = `
                <div class="row"><div class="col-md-6"><strong>Phone:</strong> ${escapeHtml(customer.phone)}</div>
                <div class="col-md-6"><strong>Email:</strong> ${escapeHtml(customer.email || "—")}</div>
                <div class="col-md-6"><strong>Address:</strong> ${escapeHtml(customer.address || "—")}</div>
                <div class="col-md-6"><strong>Credit Limit:</strong> ${fmtMoney(customer.creditLimit || 0)}</div>
                <div class="col-md-6"><strong>Current Balance:</strong> <span class="customer-balance ${(customer.currentBalance || 0) > 0 ? "positive" : (customer.currentBalance || 0) < 0 ? "negative" : "zero"}">${fmtMoney(customer.currentBalance || 0)}</span></div></div>`;
    const tbody = document.getElementById("customerTransactionsBody");
    const empty = document.getElementById("customerTransactionsEmpty");
    try {
        const snap = await db.collection("customerTransactions").where("customerId", "==", customerId).orderBy("timestamp", "desc").get();
        const transactions = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        if (transactions.length === 0) { tbody.innerHTML = "";
            empty.style.display = "block"; } else { empty.style.display = "none";
            tbody.innerHTML = transactions.map(t => `<tr><td class="small text-muted">${fmtDate(t.timestamp)}</td><td><span class="badge ${t.type === 'sale' ? 'bg-danger' : t.type === 'payment' ? 'bg-success' : 'bg-secondary'}">${t.type.charAt(0).toUpperCase() + t.type.slice(1)}</span></td><td class="mono ${t.amount > 0 ? 'text-danger' : 'text-success'}">${fmtMoney(t.amount)}</td><td class="mono">${fmtMoney(t.balanceAfter)}</td><td class="small text-muted" style="max-width:150px;" title="${escapeHtml(t.note || "")}">${escapeHtml(t.note || "")}</td></tr>`).join(""); }
        document.getElementById("payCreditBtn").dataset.customerId = customerId;
        document.getElementById("paymentCustomerId").value = customerId;
        new bootstrap.Modal(document.getElementById("customerDetailModal")).show();
    } catch (err) { showToast("Error loading transactions: " + err.message, "error"); }
}

// ----- SUPPLIERS -----
function renderSuppliers() {
    const tbody = document.getElementById("suppliersTableBody");
    const empty = document.getElementById("suppliersEmptyState");
    if (!tbody) return;
    const list = state.suppliers || [];
    if (empty) empty.style.display = list.length ? "none" : "block";
    const purchaseTotals = {};
    state.stockLogs.forEach(log => {
        if (log.type !== 'in') return;
        const supplierId = log.supplierId;
        if (!supplierId) return;
        if (!purchaseTotals[supplierId]) purchaseTotals[supplierId] = 0;
        purchaseTotals[supplierId] += (log.qty || 0) * (log.price || 0);
    });
    tbody.innerHTML = list.map(s => {
        const total = purchaseTotals[s.id] || 0;
        return `<tr>
                    <td class="fw-semibold text-truncate" style="max-width:120px;" title="${escapeHtml(s.name)}">${escapeHtml(s.name)}</td>
                    <td class="text-truncate" style="max-width:120px;" title="${escapeHtml(s.contactPerson || "")}">${escapeHtml(s.contactPerson || "—")}</td>
                    <td class="text-truncate" style="max-width:120px;" title="${escapeHtml(s.phone)}">${escapeHtml(s.phone)}</td>
                    <td class="text-truncate" style="max-width:150px;" title="${escapeHtml(s.email || "")}">${escapeHtml(s.email || "—")}</td>
                    <td class="mono">${fmtMoney(total)}</td>
                    <td class="text-end"><button class="btn btn-sm btn-outline-secondary view-supplier-btn" data-id="${s.id}" title="View details"><i class="bi bi-eye"></i></button><button class="btn btn-sm btn-outline-secondary edit-supplier-btn" data-id="${s.id}" title="Edit"><i class="bi bi-pencil"></i></button></td>
                </tr>`;
    }).join("");
    tbody.querySelectorAll(".view-supplier-btn").forEach(btn => btn.addEventListener("click", () => openSupplierDetail(btn.dataset.id)));
    tbody.querySelectorAll(".edit-supplier-btn").forEach(btn => btn.addEventListener("click", () => openEditSupplier(btn.dataset.id)));
}

function openEditSupplier(id) {
    const s = state.suppliers.find(x => x.id === id);
    if (!s) return;
    document.getElementById("supplierId").value = s.id;
    document.getElementById("supplierName").value = s.name;
    document.getElementById("supplierContact").value = s.contactPerson || "";
    document.getElementById("supplierPhone").value = s.phone;
    document.getElementById("supplierEmail").value = s.email || "";
    document.getElementById("supplierAddress").value = s.address || "";
    document.getElementById("supplierNotes").value = s.notes || "";
    document.getElementById("supplierModalTitle").textContent = "Edit supplier";
    document.getElementById("deleteSupplierBtn").style.display = "inline-block";
    document.getElementById("supplierFormError").style.display = "none";
    bootstrap.Modal.getOrCreateInstance(document.getElementById("addSupplierModal")).show();
}

async function openSupplierDetail(supplierId) {
    const supplier = state.suppliers.find(s => s.id === supplierId);
    if (!supplier) return;
    document.getElementById("supplierDetailTitle").textContent = supplier.name;
    document.getElementById("supplierDetailInfo").innerHTML = `
                <div class="row"><div class="col-md-4"><strong>Contact:</strong> ${escapeHtml(supplier.contactPerson || "—")}</div>
                <div class="col-md-4"><strong>Phone:</strong> ${escapeHtml(supplier.phone)}</div>
                <div class="col-md-4"><strong>Email:</strong> ${escapeHtml(supplier.email || "—")}</div>
                <div class="col-md-6"><strong>Address:</strong> ${escapeHtml(supplier.address || "—")}</div>
                <div class="col-md-6"><strong>Notes:</strong> ${escapeHtml(supplier.notes || "—")}</div></div>`;
    const allPurchases = state.stockLogs.filter(l => l.type === 'in' && l.supplierId === supplierId);
    const totalQty = allPurchases.reduce((s, l) => s + (l.qty || 0), 0);
    const totalValue = allPurchases.reduce((s, l) => s + (l.qty || 0) * (l.price || 0), 0);
    document.getElementById("supplierStats").innerHTML = `
                <div class="stat-item"><div class="stat-value">${allPurchases.length}</div><div class="stat-label">Purchases</div></div>
                <div class="stat-item"><div class="stat-value">${totalQty}</div><div class="stat-label">Total Units</div></div>
                <div class="stat-item"><div class="stat-value">${fmtMoney(totalValue)}</div><div class="stat-label">Total Value</div></div>`;
    const tbody = document.getElementById("supplierPurchasesBody");
    const empty = document.getElementById("supplierPurchasesEmpty");
    const sorted = allPurchases.sort((a, b) => {
        const ta = a.timestamp?.toDate ? a.timestamp.toDate() : new Date(0);
        const tb = b.timestamp?.toDate ? b.timestamp.toDate() : new Date(0);
        return tb - ta;
    });
    if (sorted.length === 0) { tbody.innerHTML = "";
        empty.style.display = "block"; } else { empty.style.display = "none";
        tbody.innerHTML = sorted.map(l => {
            const productName = state.products.find(p => p.id === l.productId)?.name || l.productName || "Unknown";
            return `<tr><td class="small text-muted">${fmtDate(l.timestamp)}</td><td class="text-truncate" style="max-width:150px;" title="${escapeHtml(productName)}">${escapeHtml(productName)}</td><td class="num mono">${l.qty}</td><td class="num mono">${fmtMoney(l.price)}</td><td class="num mono">${fmtMoney((l.qty || 0) * (l.price || 0))}</td><td class="small text-muted text-truncate" style="max-width:150px;" title="${escapeHtml(l.note || "")}">${escapeHtml(l.note || "")}</td></tr>`;
        }).join(""); }
    new bootstrap.Modal(document.getElementById("supplierDetailModal")).show();
}

// ----- NOTES -----
function renderNotes() {
    try {
        const container = document.getElementById("notesList");
        if (!container) return;
        if (!state.notes.length) { container.innerHTML =
                `<div class="col-12 empty-state"><i class="bi bi-sticky"></i>No notes yet. Add one to share with the team.</div>`; return; }
        container.innerHTML = state.notes.map(n =>
            `<div class="col-md-6 col-lg-4"><div class="note-card"><div class="d-flex justify-content-between align-items-start gap-2"><div class="note-title text-truncate" title="${escapeHtml(n.title)}">${escapeHtml(n.title)}</div><button class="btn btn-sm btn-outline-danger delete-note-btn flex-shrink-0" data-id="${n.id}" title="Delete note"><i class="bi bi-trash"></i></button></div><div class="note-meta">by ${escapeHtml(n.userName || "Unknown")} · ${fmtDateShort(n.timestamp)}</div><div class="note-content">${escapeHtml(n.content)}</div></div></div>`
        ).join("");
        container.querySelectorAll(".delete-note-btn").forEach(btn => {
            btn.addEventListener("click", () => {
                const noteId = btn.dataset.id;
                const note = state.notes.find(n => n.id === noteId);
                if (!note) return;
                openConfirm("Delete note?", `Delete "${note.title}"?`, async () => {
                    try { await db.collection("notes").doc(noteId).delete();
                        showToast("Note deleted.", "success"); } catch (err) { showToast("Could not delete note: " + err.message, "error"); }
                });
            });
        });
    } catch (e) { console.warn("renderNotes error:", e); }
}

// ----- USERS -----
function renderUsers() {
    try {
        const tbody = document.getElementById("usersTableBody");
        if (!tbody) return;
        tbody.innerHTML = state.users.map(u =>
            `<tr><td class="fw-semibold text-truncate" style="max-width:120px;" title="${escapeHtml(u.name || "—")}">${escapeHtml(u.name || "—")}</td><td class="small text-muted text-truncate" style="max-width:150px;" title="${escapeHtml(u.email || "—")}">${escapeHtml(u.email || "—")}</td><td><span class="role-pill role-${u.role}">${u.role}</span></td><td class="small text-muted text-truncate" style="max-width:100px;" title="${fmtDate(u.createdAt)}">${fmtDate(u.createdAt)}</td><td class="text-end"><button class="btn btn-sm btn-outline-secondary edit-user-btn" data-id="${u.id}"><i class="bi bi-pencil"></i></button></td></tr>`
        ).join("");
        tbody.querySelectorAll(".edit-user-btn").forEach(btn => btn.addEventListener("click", () => openEditUser(btn.dataset.id)));
    } catch (e) { console.warn("renderUsers error:", e); }
}

function openEditUser(uid) {
    const u = state.users.find(x => x.id === uid);
    if (!u) return;
    document.getElementById("editUserId").value = uid;
    document.getElementById("editUserLabel").textContent = `${u.name} · ${u.email}`;
    document.getElementById("editUserRole").value = u.role;
    document.getElementById("editUserError").style.display = "none";
    document.getElementById("removeUserBtn").style.display = uid === state.currentUser?.uid ? "none" : "inline-block";
    bootstrap.Modal.getOrCreateInstance(document.getElementById("editUserModal")).show();
}

// ----- ACTIVITY LOG -----
function renderActivity(list) {
    try {
        const tbody = document.getElementById("activityTableBody");
        if (!tbody) return;
        const empty = document.getElementById("activityEmptyState");
        if (empty) empty.style.display = list.length ? "none" : "block";
        tbody.innerHTML = list.map(a =>
            `<tr><td class="text-muted small text-truncate" style="max-width:130px;" title="${fmtDate(a.timestamp)}">${fmtDate(a.timestamp)}</td><td class="small text-truncate" style="max-width:100px;" title="${escapeHtml(a.userName || "—")}">${escapeHtml(a.userName || "—")}</td><td class="small fw-semibold text-truncate" style="max-width:120px;" title="${escapeHtml(a.action || "—")}">${escapeHtml(a.action || "—")}</td><td class="small text-muted text-truncate" style="max-width:200px;" title="${escapeHtml(a.detail || "—")}">${escapeHtml(a.detail || "—")}</td></tr>`
        ).join("");
    } catch (e) { console.warn("renderActivity error:", e); }
}

// ============================================================
// EXPIRY ALERTS — full implementation
// ============================================================

// ---- Helpers ----
function getExpiryData() {
    const productsWithExpiry = state.products.filter(p => p.expiryDate && p.expiryDate.trim() !== '');
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return productsWithExpiry.map(p => {
        const expiry = new Date(p.expiryDate + 'T00:00:00');
        const diffTime = expiry.getTime() - today.getTime();
        const daysLeft = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
        let status;
        if (daysLeft < 0) status = 'expired';
        else if (daysLeft <= 7) status = 'soon';
        else if (daysLeft <= 30) status = 'month';
        else status = 'safe';
        return { ...p, expiry, daysLeft, status };
    });
}

// ---- Combined Notification Bell (replaces old renderLowStock) ----
function renderLowStock() {
    try {
        // Low stock
        const threshold = state.settings.lowStockThreshold || 10;
        const lowStockItems = state.products.filter(p => p.stock <= (p.lowStockThreshold ?? threshold));
        const lowStockCount = lowStockItems.length;

        // Expiry
        const expiryData = getExpiryData();
        const expiredItems = expiryData.filter(d => d.daysLeft < 0);
        const soonItems = expiryData.filter(d => d.daysLeft >= 0 && d.daysLeft <= 7);
        const expiringCount = expiredItems.length + soonItems.length;

        const totalAlerts = lowStockCount + expiringCount;

        // Update badge
        const bell = document.getElementById("lowStockBellCount");
        if (bell) {
            bell.style.display = totalAlerts > 0 ? "flex" : "none";
            bell.textContent = totalAlerts;
        }

        // Build dropdown
        const bellList = document.getElementById("lowStockDropdownList");
        if (!bellList) return;
        let html = '';

        if (lowStockItems.length) {
            html += `<div class="p-2 border-bottom fw-semibold small text-warning">⚠️ Low stock (${lowStockItems.length})</div>`;
            html += lowStockItems.map(p =>
                `<div class="low-stock-item"><span>${escapeHtml(p.name)}</span><span class="mono fw-semibold ${p.stock === 0 ? 'text-danger' : 'text-warning'}">${p.stock} left</span></div>`
            ).join('');
        }
        if (expiredItems.length) {
            html += `<div class="p-2 border-bottom fw-semibold small text-danger">🚫 Expired (${expiredItems.length})</div>`;
            html += expiredItems.map(p =>
                `<div class="low-stock-item"><span>${escapeHtml(p.name)}</span><span class="mono fw-semibold text-danger">Expired</span></div>`
            ).join('');
        }
        if (soonItems.length) {
            html += `<div class="p-2 border-bottom fw-semibold small text-warning">⏳ Expiring in ≤7 days (${soonItems.length})</div>`;
            html += soonItems.map(p =>
                `<div class="low-stock-item"><span>${escapeHtml(p.name)}</span><span class="mono fw-semibold text-warning">${p.daysLeft} days</span></div>`
            ).join('');
        }

        bellList.innerHTML = html || `<div class="p-3 text-muted small text-center">No alerts. All good!</div>`;

        // Dashboard low‑stock list (only low stock)
        const dashList = document.getElementById("dashLowStockList");
        if (dashList) {
            dashList.innerHTML = lowStockItems.length
                ? lowStockItems.map(p =>
                    `<div class="low-stock-item"><span>${escapeHtml(p.name)}</span><span class="mono fw-semibold ${p.stock === 0 ? 'text-danger' : 'text-warning'}">${p.stock} left</span></div>`
                  ).join('')
                : `<div class="empty-state py-4"><i class="bi bi-check2-circle"></i>All stock levels look healthy.</div>`;
        }
    } catch (e) { console.warn("renderLowStock error:", e); }
}

// ---- Expiry Alerts View ----
function renderExpiryAlerts() {
    try {
        const expiryData = getExpiryData();

        // 2. Update KPIs
        const expired = expiryData.filter(d => d.status === 'expired');
        const soon = expiryData.filter(d => d.status === 'soon');
        const month = expiryData.filter(d => d.status === 'month');
        document.getElementById('kpiExpiredCount').textContent = expired.length;
        document.getElementById('kpiExpiringSoonCount').textContent = soon.length;
        document.getElementById('kpiExpiring30Count').textContent = month.length;
        document.getElementById('kpiTrackedExpiryCount').textContent = expiryData.length;

        // 3. Apply filter
        const filter = document.getElementById('expiryFilter')?.value || 'all';
        let filtered = expiryData;
        if (filter === 'expired') filtered = expired;
        else if (filter === '7days') filtered = soon;
        else if (filter === '30days') filtered = month;
        else if (filter === 'safe') filtered = expiryData.filter(d => d.status === 'safe');

        // 4. Render table
        const tbody = document.getElementById('expiryTableBody');
        const empty = document.getElementById('expiryEmptyState');
        if (!tbody) return;

        if (filtered.length === 0) {
            tbody.innerHTML = '';
            if (empty) empty.style.display = 'block';
        } else {
            if (empty) empty.style.display = 'none';
            tbody.innerHTML = filtered.map(p => {
                const days = p.daysLeft;
                let statusLabel, statusClass;
                if (days < 0) { statusLabel = 'Expired'; statusClass = 'danger'; }
                else if (days <= 7) { statusLabel = `${days} days`; statusClass = 'warning'; }
                else if (days <= 30) { statusLabel = `${days} days`; statusClass = 'info'; }
                else { statusLabel = `${days} days`; statusClass = 'success'; }

                const progressWidth = days < 0 ? 100 : Math.min(100, (30 - days) / 30 * 100);
                const progressClass = days < 0 ? 'danger' : (days <= 7 ? 'warning' : 'safe');

                return `<tr>
                    <td class="fw-semibold text-truncate" style="max-width:150px;" title="${escapeHtml(p.name)}">${escapeHtml(p.name)}</td>
                    <td class="text-truncate" style="max-width:100px;" title="${escapeHtml(p.batchNumber || '—')}">${escapeHtml(p.batchNumber || '—')}</td>
                    <td class="num mono">${p.stock}</td>
                    <td>${fmtDate(p.expiryDate)}</td>
                    <td><span class="expiry-badge-inline ${progressClass}">${statusLabel}</span></td>
                    <td>
                        <div class="expiry-progress" style="width:80px;">
                            <div class="expiry-progress-bar ${progressClass}" style="width:${progressWidth}%;"></div>
                        </div>
                    </td>
                    <td>
                        <button class="btn btn-sm btn-outline-secondary view-product-btn" data-id="${p.id}"><i class="bi bi-eye"></i></button>
                        <button class="btn btn-sm btn-outline-secondary edit-product-btn" data-id="${p.id}"><i class="bi bi-pencil"></i></button>
                    </td>
                </tr>`;
            }).join('');

            // Attach event listeners for view/edit buttons
            tbody.querySelectorAll('.view-product-btn').forEach(btn => {
                btn.addEventListener('click', () => {
                    const id = btn.dataset.id;
                    const product = state.products.find(p => p.id === id);
                    if (product) {
                        openEditProduct(id);
                    }
                });
            });
            tbody.querySelectorAll('.edit-product-btn').forEach(btn => {
                btn.addEventListener('click', () => openEditProduct(btn.dataset.id));
            });
        }

        // 5. Render calendar
        renderExpiryCalendar(expiryData);

        // 6. Render rotation tips
        renderRotationTips(expiryData);

        // 7. Update notification bell
        renderLowStock();

    } catch (e) {
        console.warn('renderExpiryAlerts error:', e);
    }
}

// ---- Calendar ----
let expiryCalendarDate = new Date();

function renderExpiryCalendar(expiryData) {
    const grid = document.getElementById('expiryCalGrid');
    const monthLabel = document.getElementById('expiryCalMonth');
    if (!grid || !monthLabel) return;

    const year = expiryCalendarDate.getFullYear();
    const month = expiryCalendarDate.getMonth();
    monthLabel.textContent = new Date(year, month).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0);
    const daysInMonth = lastDay.getDate();
    const startOffset = firstDay.getDay();

    // Build header
    const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    let html = `<div class="expiry-calendar-header">${dayNames.map(d => `<span>${d}</span>`).join('')}</div>`;

    // Build day cells
    let cells = '';
    for (let i = 0; i < startOffset; i++) {
        cells += `<div class="expiry-calendar-day empty"></div>`;
    }
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    for (let day = 1; day <= daysInMonth; day++) {
        const dateObj = new Date(year, month, day);
        const dateStr = dateObj.toISOString().split('T')[0];
        const isToday = dateObj.getTime() === today.getTime();

        const hasExpiry = expiryData.some(p => p.expiryDate === dateStr);
        let statusClass = '';
        if (hasExpiry) {
            const daysLeft = expiryData.find(p => p.expiryDate === dateStr)?.daysLeft;
            if (daysLeft !== undefined) {
                if (daysLeft < 0) statusClass = 'expired';
                else if (daysLeft <= 7) statusClass = 'warning';
                else if (daysLeft <= 30) statusClass = 'safe';
            }
        }

        const dayClass = `expiry-calendar-day${isToday ? ' today' : ''}${hasExpiry ? ' has-expiry' : ''}${statusClass ? ' status-' + statusClass : ''}`;
        cells += `<div class="${dayClass}" title="${hasExpiry ? 'Expiry event' : ''}">${day}</div>`;
    }
    html += cells;
    grid.innerHTML = html;
}

// Calendar navigation
document.getElementById('expiryCalPrev')?.addEventListener('click', () => {
    expiryCalendarDate.setMonth(expiryCalendarDate.getMonth() - 1);
    renderExpiryAlerts();
});
document.getElementById('expiryCalNext')?.addEventListener('click', () => {
    expiryCalendarDate.setMonth(expiryCalendarDate.getMonth() + 1);
    renderExpiryAlerts();
});

// ---- Rotation Tips ----
function renderRotationTips(expiryData) {
    const panel = document.getElementById('rotationTipsPanel');
    if (!panel) return;

    const urgent = expiryData.filter(p => p.daysLeft <= 7 && p.daysLeft >= 0);
    const expired = expiryData.filter(p => p.daysLeft < 0);

    let tips = [];
    if (expired.length) {
        tips.push(`⚠️ ${expired.length} product(s) have expired. Remove them from sale and dispose immediately.`);
    }
    if (urgent.length) {
        tips.push(`📅 ${urgent.length} product(s) expire within 7 days. Prioritize selling or rotating these items.`);
    }
    if (urgent.length === 0 && expired.length === 0 && expiryData.length > 0) {
        tips.push('✅ No immediate expiry concerns. Continue regular rotation.');
    }
    if (expiryData.length === 0) {
        tips.push('ℹ️ No products with expiry dates tracked. Add expiry dates to products to receive rotation tips.');
    }

    panel.innerHTML = tips.map(t => `<div class="stock-rotation-alert"><div class="rotation-text">${t}</div></div>`).join('') ||
        `<div class="empty-state py-3"><i class="bi bi-lightbulb"></i> No rotation tips at this time.</div>`;
}

// ---- Filter change listener ----
document.getElementById('expiryFilter')?.addEventListener('change', renderExpiryAlerts);

// ============================================================
// SETTINGS FORM HYDRATE (UPDATED)
// ============================================================
function hydrateSettingsForm() {
    document.getElementById("settingShopName").value = state.settings.shopName || "";
    document.getElementById("settingCurrency").value = state.settings.currencySymbol || "$";
    document.getElementById("settingThreshold").value = state.settings.lowStockThreshold ?? 10;
    // Prefer localStorage if Firestore doesn't have the key, but also fallback to state.settings
    const savedKey = localStorage.getItem('geminiApiKey') || state.settings.geminiApiKey || "";
    document.getElementById("settingGeminiKey").value = savedKey;
}

// ============================================================
// DELETE ALL DATA (global functions)
// ============================================================
function initDeleteAllData() {
    const btn = document.getElementById("deleteAllDataBtn");
    if (!btn) return;
    btn.addEventListener("click", () => {
        const modalEl = document.getElementById("deleteConfirmModal");
        new bootstrap.Modal(modalEl).show();
        document.getElementById("deleteConfirmError").style.display = "none";
        document.getElementById("deleteConfirmPassword").value = "";
    });
    document.getElementById("deleteConfirmActionBtn").addEventListener("click", async () => {
        const password = document.getElementById("deleteConfirmPassword").value;
        const errEl = document.getElementById("deleteConfirmError");
        errEl.style.display = "none";
        if (!password) { errEl.textContent = "Please enter your password.";
            errEl.style.display = "block"; return; }
        try {
            const user = auth.currentUser;
            if (!user) { showToast("You must be signed in.", "error"); return; }
            const credential = firebase.auth.EmailAuthProvider.credential(user.email, password);
            await user.reauthenticateWithCredential(credential);
            await deleteAllData();
            bootstrap.Modal.getInstance(document.getElementById("deleteConfirmModal")).hide();
            showToast("All data has been permanently deleted.", "success");
            await auth.signOut();
            location.reload();
        } catch (err) {
            console.error(err);
            if (err.code === "auth/wrong-password") errEl.textContent = "Incorrect password. Please try again.";
            else errEl.textContent = "Authentication failed: " + (err.message || "Unknown error");
            errEl.style.display = "block";
        }
    });
}

async function deleteAllData() {
    toggleLoading(true, "Deleting all data…");
    try {
        const productsSnap = await db.collection("products").get();
        const batch = db.batch();
        productsSnap.docs.forEach(doc => batch.delete(doc.ref));
        await batch.commit();
        await deleteCollection(db, "sales", 500);
        await deleteCollection(db, "stockLogs", 500);
        await deleteCollection(db, "notes", 500);
        await deleteCollection(db, "activityLog", 500);
        await deleteCollection(db, "customers", 500);
        await deleteCollection(db, "customerTransactions", 500);
        await deleteCollection(db, "suppliers", 500);
        const usersSnap = await db.collection("users").get();
        const batch2 = db.batch();
        usersSnap.docs.forEach(doc => { if (doc.id !== state.currentUser.uid) batch2.delete(doc.ref); });
        await batch2.commit();
        await db.collection("settings").doc("shop").set({ shopName: "", currencySymbol: "$", lowStockThreshold: 10, geminiApiKey: "", updatedAt: firebase.firestore.FieldValue.serverTimestamp(), updatedBy: state.currentUser.uid }, { merge: true });
        try { await logActivity("Deleted all data", "All data wiped by admin"); } catch (_) {}
        state.products = [];
        state.sales = [];
        state.stockLogs = [];
        state.users = [];
        state.notes = [];
        state.customers = [];
        state.customerTransactions = [];
        state.suppliers = [];
        state.cart = [];
        showToast("All data deleted successfully.", "success");
    } catch (err) {
        console.error(err);
        showToast("Failed to delete all data: " + err.message, "error");
        throw err;
    } finally { toggleLoading(false); }
}

async function deleteCollection(db, collectionPath, batchSize = 500) {
    try {
        const collectionRef = db.collection(collectionPath);
        const query = collectionRef.orderBy("__name__").limit(batchSize);
        return new Promise((resolve, reject) => {
            deleteQueryBatch(db, query, batchSize, resolve, reject);
        });
    } catch (e) { console.warn(`Failed to delete collection ${collectionPath}:`, e); }
}

async function deleteQueryBatch(db, query, batchSize, resolve, reject) {
    try {
        const snapshot = await query.get();
        if (snapshot.size === 0) { resolve(); return; }
        const batch = db.batch();
        snapshot.docs.forEach(doc => batch.delete(doc.ref));
        await batch.commit();
        setTimeout(() => { deleteQueryBatch(db, query, batchSize, resolve, reject); }, 0);
    } catch (err) { reject(err); }
}

// ============================================================
// IMAGE UPLOAD (global)
// ============================================================
function initImageUpload() {
    const fileInput = document.getElementById("productImageFile");
    const previewWrap = document.getElementById("productImagePreviewWrap");
    const previewImg = document.getElementById("productImagePreview");
    const removeBtn = document.getElementById("removeProductImageBtn");
    const hiddenUrl = document.getElementById("productImageUrl");
    if (!fileInput) return;
    fileInput.addEventListener("change", async () => {
        const file = fileInput.files[0];
        if (!file) return;
        if (!file.type.startsWith("image/")) { showToast("Please select an image file.", "error");
            fileInput.value = ""; return; }
        if (file.size > 2 * 1024 * 1024) { showToast("Image must be under 2MB.", "error");
            fileInput.value = ""; return; }
        showToast("Loading image…", "info");
        const useBase64 = () => new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = (e) => resolve(e.target.result);
            reader.onerror = reject;
            reader.readAsDataURL(file);
        });
        try {
            const storageRef = storage.ref();
            const path = `products/${Date.now()}_${file.name}`;
            const uploadTask = storageRef.child(path).put(file);
            const timeoutPromise = new Promise((_, reject) => setTimeout(() => reject(new Error("Upload timeout")), 8000));
            const snapshot = await Promise.race([uploadTask, timeoutPromise]);
            const url = await snapshot.ref.getDownloadURL();
            hiddenUrl.value = url;
            previewImg.src = url;
            previewWrap.style.display = "inline-block";
            showToast("Image uploaded successfully.", "success");
        } catch (err) {
            console.warn("Storage upload failed, using base64 fallback:", err);
            try {
                const base64 = await useBase64();
                hiddenUrl.value = base64;
                previewImg.src = base64;
                previewWrap.style.display = "inline-block";
                showToast("Image loaded (base64).", "success");
            } catch (e2) { showToast("Could not load image: " + e2.message, "error"); }
        }
    });
    if (removeBtn) removeBtn.addEventListener("click", () => {
        hiddenUrl.value = "";
        previewImg.src = "";
        previewWrap.style.display = "none";
        fileInput.value = "";
    });
    const existingUrl = hiddenUrl.value;
    if (existingUrl) { previewImg.src = existingUrl;
        previewWrap.style.display = "inline-block"; }
}

// ============================================================
// IMPORT CSV (global)
// ============================================================
function initImport() {
    const dropZone = document.getElementById("csvDropZone");
    const fileInput = document.getElementById("csvFileInput");
    if (!dropZone || !fileInput) return;
    dropZone.addEventListener("click", () => fileInput.click());
    dropZone.addEventListener("dragover", (e) => { e.preventDefault();
        dropZone.style.borderColor = "var(--brand)"; });
    dropZone.addEventListener("dragleave", () => { dropZone.style.borderColor = "var(--line)"; });
    dropZone.addEventListener("drop", (e) => { e.preventDefault();
        dropZone.style.borderColor = "var(--line)";
        if (e.dataTransfer.files.length) handleCSVFile(e.dataTransfer.files[0]); });
    fileInput.addEventListener("change", () => { if (fileInput.files.length) handleCSVFile(fileInput.files[0]); });
}

async function handleCSVFile(file) {
    if (!file.name.endsWith(".csv")) { showToast("Please upload a CSV file.", "error"); return; }
    const progress = document.getElementById("importProgress");
    const bar = document.getElementById("importProgressBar");
    const result = document.getElementById("importResult");
    progress.style.display = "block";
    bar.style.width = "10%";
    bar.textContent = "10%";
    try {
        const text = await file.text();
        const lines = text.split("\n").filter(l => l.trim());
        if (lines.length < 2) { showToast("CSV must have a header row and at least one product.", "error"); return; }
        const headers = lines[0].split(",").map(h => h.trim().toLowerCase());
        const nameIdx = headers.indexOf("name");
        const skuIdx = headers.indexOf("sku");
        const catIdx = headers.indexOf("category");
        const priceIdx = headers.indexOf("price");
        const costIdx = headers.indexOf("cost");
        const thresholdIdx = headers.indexOf("lowstockthreshold");
        if (nameIdx === -1 || skuIdx === -1 || priceIdx === -1) { showToast("CSV must have 'name', 'sku', and 'price' columns.", "error"); return; }
        let imported = 0, skipped = 0;
        for (let i = 1; i < lines.length; i++) {
            const cols = lines[i].split(",").map(c => c.trim());
            const name = cols[nameIdx] || "";
            const sku = cols[skuIdx] || "";
            if (!name || !sku) { skipped++; continue; }
            const price = parseFloat(cols[priceIdx]) || 0;
            const cost = parseFloat(cols[costIdx]) || 0;
            const category = cols[catIdx] || "";
            const threshold = parseInt(cols[thresholdIdx], 10) || null;
            const existing = state.products.find(p => p.sku === sku);
            const payload = { name, sku, category, price, cost, lowStockThreshold: threshold, updatedAt: firebase.firestore.FieldValue.serverTimestamp(), updatedBy: state.currentUser.uid };
            if (existing) await db.collection("products").doc(existing.id).update(payload);
            else { payload.createdAt = firebase.firestore.FieldValue.serverTimestamp();
                payload.createdBy = state.currentUser.uid;
                payload.stock = 0;
                await db.collection("products").add(payload); }
            imported++;
            const pct = Math.min(100, Math.round((i / lines.length) * 100));
            bar.style.width = pct + "%";
            bar.textContent = pct + "%";
        }
        bar.style.width = "100%";
        bar.textContent = "100%";
        result.innerHTML = `<span class="text-success">✅ Imported ${imported} products${skipped ? `, ${skipped} skipped` : ""}.</span>`;
        showToast(`Imported ${imported} products.`, "success");
        await logActivity("Imported products", `${imported} products from CSV`);
    } catch (err) { result.innerHTML = `<span class="text-danger">❌ Error: ${err.message}</span>`;
        showToast("Import failed: " + err.message, "error"); } finally {
        setTimeout(() => { progress.style.display = "none"; }, 3000);
        document.getElementById("csvFileInput").value = "";
    }
}

// ============================================================
// ADD CATEGORY (global listener)
// ============================================================
document.getElementById("addCategoryBtn")?.addEventListener("click", async () => {
    const input = document.getElementById("newCategoryName");
    const name = input.value.trim();
    if (!name) { showToast("Enter a category name.", "warning"); return; }
    const exists = state.products.some(p => p.category === name);
    if (exists) { showToast(`Category "${name}" already exists.`, "warning"); return; }
    const cats = [...new Set(state.products.map(p => p.category).filter(Boolean)), name];
    document.getElementById("categoryList").innerHTML = cats.map(c => `<option value="${escapeHtml(c)}">`).join("");
    populateCategoryList();
    input.value = "";
    showToast(`Category "${name}" added.`, "success");
});

// ============================================================
// RESIZE OBSERVER FOR CHARTS (global)
// ============================================================
window.addEventListener("resize", function() {
    if (document.getElementById("view-dashboard")?.classList.contains("active")) renderGrossProfitChartCanvas();
});
const themeObserver = new MutationObserver(function() {
    if (document.getElementById("view-dashboard")?.classList.contains("active")) setTimeout(renderGrossProfitChartCanvas, 100);
});
themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["data-bs-theme"] });

// ============================================================
// EXPORT HELPERS (added)
// ============================================================
function exportSalesCSV() {
    const sales = state.sales || [];
    if (!sales.length) {
        showToast("No sales to export.", "warning");
        return;
    }
    const rows = sales.map(s => [
        s.id,
        fmtDate(s.timestamp),
        s.cashierName || "",
        s.items?.reduce((n, i) => n + i.qty, 0) || 0,
        s.subtotal || 0,
        s.discount || 0,
        s.total || 0,
        s.paymentMethod || "Cash",
        s.customer || ""
    ]);
    const headers = ["Receipt ID", "Date", "Cashier", "Items", "Subtotal", "Discount", "Total", "Payment", "Customer"];
    downloadCSV("sales_export.csv", rows, headers);
}

function exportReportCSV() {
    const period = getReportPeriod();
    const sales = filterSales(period);
    if (!sales.length) {
        showToast("No sales in this period to export.", "warning");
        return;
    }
    const productMap = {};
    sales.forEach(s => (s.items || []).forEach(i => {
        if (!productMap[i.name]) productMap[i.name] = { units: 0, revenue: 0, cogs: 0 };
        productMap[i.name].units += i.qty;
        productMap[i.name].revenue += i.price * i.qty;
        productMap[i.name].cogs += (i.cost || 0) * i.qty;
    }));
    const rows = Object.entries(productMap).map(([name, data]) => [
        name,
        data.units,
        data.revenue.toFixed(2),
        data.cogs.toFixed(2),
        (data.revenue - data.cogs).toFixed(2)
    ]);
    const headers = ["Product", "Units Sold", "Revenue", "COGS", "Profit"];
    downloadCSV("report_export.csv", rows, headers);
}

// ============================================================
// STOCK LOG FORM – full listener (moved inside DOMContentLoaded but kept here for completeness)
// ============================================================
// The listener will be attached inside DOMContentLoaded.
// We keep the function definition here, but attach in the init block.

// ============================================================
// FIREBASE READY CHECK & MAIN INIT
// ============================================================
function waitForFirebase(timeout = 8000) {
    return new Promise((resolve, reject) => {
        const start = Date.now();
        const check = () => {
            if (typeof firebase !== 'undefined' && firebase.apps && firebase.apps.length) {
                resolve();
            } else if (Date.now() - start > timeout) {
                reject(new Error('Firebase load timeout'));
            } else {
                setTimeout(check, 200);
            }
        };
        check();
    });
}

document.addEventListener("DOMContentLoaded", async () => {
    try {
        await waitForFirebase(10000);
        // Proceed with init
        initDarkMode();
        initBarcodeScanner();
        initImport();
        initImageUpload();
        initDeleteAllData();
        populateStockLogForm();

        // Dashboard date filters
        const dashApply = document.getElementById("dashApplyBtn");
        const dashReset = document.getElementById("dashResetBtn");
        if (dashApply) {
            dashApply.addEventListener("click", () => {
                const fromVal = document.getElementById("dashDateFrom").value;
                const toVal = document.getElementById("dashDateTo").value;
                if (!fromVal || !toVal) { showToast('Please select both dates.', 'warning'); return; }
                state.financialDateRange.from = new Date(fromVal + 'T00:00:00+06:00');
                state.financialDateRange.to = new Date(toVal + 'T23:59:59+06:00');
                document.getElementById("reportDateFrom").value = fromVal;
                document.getElementById("reportDateTo").value = toVal;
                renderDashboard();
                renderReports();
            });
        }
        if (dashReset) {
            dashReset.addEventListener("click", () => {
                resetFinancialDateRange();
                renderDashboard();
                renderReports();
            });
        }

        // Sidebar navigation
        document.getElementById("sidebarNav")?.addEventListener("click", (e) => {
            const link = e.target.closest(".nav-link");
            if (!link) return;
            switchView(link.dataset.view);
        });
        document.getElementById("sidebarToggleBtn")?.addEventListener("click", () => {
            document.getElementById("sidebar")?.classList.toggle("open");
        });

        // Product form
        document.getElementById("productForm")?.addEventListener("submit", async (e) => {
            e.preventDefault();
            if (!hasRole("manager")) { showToast("You don't have permission to manage products.", "error"); return; }
            const errEl = document.getElementById("productFormError");
            errEl.style.display = "none";
            const id = document.getElementById("productId").value;
            if (!id && window.PlanLimits && !PlanLimits.canAddProduct(state.products)) {
                const cap = PlanLimits.limits().products;
                errEl.textContent = "Your " + PlanLimits.currentPlan() + " plan allows up to " + cap + " products. Upgrade to add more. Existing products will not be deleted.";
                errEl.style.display = "block";
                return;
            }
            const payload = {
                name: document.getElementById("productName").value.trim(),
                sku: document.getElementById("productSku").value.trim(),
                category: document.getElementById("productCategory").value.trim(),
                price: parseFloat(document.getElementById("productPrice").value) || 0,
                cost: parseFloat(document.getElementById("productCost").value) || 0,
                imageUrl: document.getElementById("productImageUrl").value || "",
                supplierId: document.getElementById("productSupplier").value || null,
                updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
                updatedBy: state.currentUser.uid,
                lowStockThreshold: document.getElementById("productThreshold").value === "" ? null : parseInt(document.getElementById("productThreshold").value, 10),
                expiryDate: document.getElementById("productExpiryDate").value || null,
                batchNumber: document.getElementById("productBatchNumber").value.trim() || null,
            };
            const btn = document.getElementById("saveProductBtn");
            btn.disabled = true;
            try {
                if (id) {
                    await db.collection("products").doc(id).update(payload);
                    await logActivity("Updated product", payload.name);
                    showToast("Product updated.", "success");
                } else {
                    payload.createdAt = firebase.firestore.FieldValue.serverTimestamp();
                    payload.createdBy = state.currentUser.uid;
                    payload.stock = 0;
                    await db.collection("products").add(payload);
                    await logActivity("Added product", payload.name);
                    showToast("Product added. Now log stock in to add quantity.", "success");
                }
                bootstrap.Modal.getInstance(document.getElementById("productModal")).hide();
            } catch (err) {
                errEl.textContent = err.message;
                errEl.style.display = "block";
            } finally { btn.disabled = false; }
        });

        document.getElementById("deleteProductBtn")?.addEventListener("click", () => {
            const id = document.getElementById("productId").value;
            const p = state.products.find(x => x.id === id);
            if (!p) return;
            openConfirm("Delete product?", `Delete "${p.name}" permanently?`, async () => {
                try { await db.collection("products").doc(id).delete();
                    await logActivity("Deleted product", p.name);
                    showToast("Product deleted.", "success");
                    bootstrap.Modal.getInstance(document.getElementById("productModal")).hide(); } catch (err) { showToast("Could not delete: " + err.message, "error"); }
            });
        });

        document.getElementById("openAddProductBtn")?.addEventListener("click", () => {
            document.getElementById("productForm").reset();
            document.getElementById("productId").value = "";
            document.getElementById("productModalTitle").textContent = "Add product";
            document.getElementById("deleteProductBtn").style.display = "none";
            document.getElementById("productFormError").style.display = "none";
            document.getElementById("productImageUrl").value = "";
            document.getElementById("productImagePreviewWrap").style.display = "none";
            document.getElementById("productImageFile").value = "";
            document.getElementById("productSupplier").value = "";
            applyRoleVisibility(state.currentUser?.role);
        });

        // POS
        document.getElementById("posSearch")?.addEventListener("input", renderPOSGrid);
        document.getElementById("clearCartBtn")?.addEventListener("click", () => {
            state.cart = [];
            document.getElementById("posDiscount").value = 0;
            document.getElementById("posTendered").value = "";
            document.getElementById("posCustomerSearch").value = "";
            document.getElementById("posCustomerId").value = "";
            document.getElementById("posCustomerInfo").style.display = "none";
            renderCart();
        });
        document.getElementById("completeSaleBtn")?.addEventListener("click", completeSale);
        ["posDiscount", "posDiscountType", "posTendered"].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.addEventListener("input", recalcTotals);
        });

        // Stock log form – FULL listener (was previously missing)
        document.getElementById("stockLogForm")?.addEventListener("submit", async (e) => {
            e.preventDefault();

            if (!hasRole("manager") && !hasRole("admin")) {
                showToast("You don't have permission to log stock movements.", "error");
                return;
            }

            const errEl = document.getElementById("stockLogError");
            errEl.style.display = "none";

            const productId = document.getElementById("stockLogProduct").value;
            const type = document.getElementById("stockLogType").value;
            const qty = parseInt(document.getElementById("stockLogQty").value) || 0;
            const note = document.getElementById("stockLogNote").value.trim();
            const supplierId = document.getElementById("stockLogSupplier").value || null;
            const expiryDate = document.getElementById("stockLogExpiryDate").value || null;
            const batchNumber = document.getElementById("stockLogBatchNumber").value.trim() || null;

            const isPerUnit = document.getElementById("strategyPerUnit").checked;
            let unitPrice = 0;
            if (isPerUnit) {
                unitPrice = parseFloat(document.getElementById("stockLogPrice").value) || 0;
            } else {
                unitPrice = parseFloat(document.getElementById("stockLogBulkUnitPrice").value) || 0;
                if (unitPrice === 0) {
                    unitPrice = parseFloat(document.getElementById("stockLogPrice").value) || 0;
                }
            }

            if (qty <= 0) {
                errEl.textContent = "Quantity must be greater than 0.";
                errEl.style.display = "block";
                return;
            }

            if (type === "in" && unitPrice <= 0) {
                errEl.textContent = "Please enter a valid unit price (cost) for stock-in.";
                errEl.style.display = "block";
                return;
            }

            const product = state.products.find(p => p.id === productId);
            if (!product) {
                errEl.textContent = "Selected product not found.";
                errEl.style.display = "block";
                return;
            }

            let newStock = product.stock;
            if (type === "in") {
                newStock += qty;
            } else if (type === "out" || type === "damage") {
                if (qty > product.stock) {
                    errEl.textContent = `Not enough stock (${product.stock} available).`;
                    errEl.style.display = "block";
                    return;
                }
                newStock -= qty;
            } else {
                errEl.textContent = "Invalid movement type.";
                errEl.style.display = "block";
                return;
            }

            const btn = document.getElementById("stockLogSubmitBtn");
            btn.disabled = true;
            btn.innerHTML = `<span class="spinner-border spinner-border-sm me-1"></span> Saving…`;

            try {
                const batch = db.batch();
                const productRef = db.collection("products").doc(productId);
                const updateData = {
                    stock: newStock,
                    updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
                    updatedBy: state.currentUser.uid,
                };
                if (type === "in") {
                    updateData.cost = unitPrice;
                    if (expiryDate) updateData.expiryDate = expiryDate;
                    if (batchNumber) updateData.batchNumber = batchNumber;
                    if (supplierId) updateData.supplierId = supplierId;
                }
                batch.update(productRef, updateData);

                const logRef = db.collection("stockLogs").doc();
                batch.set(logRef, {
                    productId,
                    productName: product.name,
                    type,
                    qty,
                    price: unitPrice,
                    previousStock: product.stock,
                    newStock,
                    note: note || "",
                    supplierId,
                    userId: state.currentUser.uid,
                    userName: state.currentUser.name,
                    timestamp: firebase.firestore.FieldValue.serverTimestamp(),
                });

                await batch.commit();

                await logActivity("Stock movement", `${type} ${qty} × ${product.name} (new stock: ${newStock})`);
                showToast(`Stock ${type} recorded for ${product.name}.`, "success");

                const modal = bootstrap.Modal.getInstance(document.getElementById("stockLogModal"));
                if (modal) modal.hide();
                document.getElementById("stockLogForm").reset();
                document.getElementById("stockLogNewStockPreview").value = "";
                document.getElementById("calculatedUnitPrice").textContent = "—";
                document.getElementById("stockLogBulkUnitPrice").value = "0";
                document.getElementById("bulkPricingRow").classList.remove("highlight");
            } catch (err) {
                errEl.textContent = err.message || "Unknown error.";
                errEl.style.display = "block";
                console.error("Stock log error:", err);
            } finally {
                btn.disabled = false;
                btn.innerHTML = "Save movement";
            }
        });

        // ============================================================
        // SETTINGS FORM – UPDATED to store Gemini key in localStorage
        // ============================================================
        document.getElementById("settingsForm")?.addEventListener("submit", async (e) => {
            e.preventDefault();
            const payload = {
                shopName: document.getElementById("settingShopName").value.trim(),
                currencySymbol: document.getElementById("settingCurrency").value.trim() || "$",
                lowStockThreshold: parseInt(document.getElementById("settingThreshold").value, 10) || 0,
                geminiApiKey: document.getElementById("settingGeminiKey").value.trim(),
                updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
                updatedBy: state.currentUser.uid,
            };
            try {
                await db.collection("settings").doc("shop").set(payload, { merge: true });
                // Save to localStorage so market chat can use it even without Firestore
                localStorage.setItem('geminiApiKey', payload.geminiApiKey);
                // Also update state.settings for immediate use
                state.settings.geminiApiKey = payload.geminiApiKey;
                await logActivity("Updated system settings", JSON.stringify({ ...payload, geminiApiKey: payload.geminiApiKey ? "[REDACTED]" : "" }));
                showToast("Settings saved.", "success");
            } catch (err) { showToast("Could not save settings: " + err.message, "error"); }
        });

        // Market Research – button
        document.getElementById("generateInsightsBtn")?.addEventListener("click", fetchMarketInsights);

        // Expiry alerts – initial render
        renderExpiryAlerts();

        // Report buttons
        document.getElementById("reportApplyBtn")?.addEventListener("click", () => {
            const fromVal = document.getElementById("reportDateFrom").value;
            const toVal = document.getElementById("reportDateTo").value;
            if (!fromVal || !toVal) { showToast('Please select both dates.', 'warning'); return; }
            state.financialDateRange.from = new Date(fromVal + 'T00:00:00+06:00');
            state.financialDateRange.to = new Date(toVal + 'T23:59:59+06:00');
            document.getElementById("dashDateFrom").value = fromVal;
            document.getElementById("dashDateTo").value = toVal;
            renderDashboard();
            renderReports();
        });
        document.getElementById("reportResetBtn")?.addEventListener("click", () => {
            resetFinancialDateRange();
            renderDashboard();
            renderReports();
        });
        document.getElementById("exportSalesBtn")?.addEventListener("click", exportSalesCSV);
        document.getElementById("exportReportBtn")?.addEventListener("click", exportReportCSV);

        // ---- Customer form ----
        document.getElementById("customerForm")?.addEventListener("submit", async (e) => {
            e.preventDefault();
            const id = document.getElementById("customerId").value;
            const payload = {
                name: document.getElementById("customerName").value.trim(),
                phone: document.getElementById("customerPhone").value.trim(),
                email: document.getElementById("customerEmail").value.trim() || "",
                address: document.getElementById("customerAddress").value.trim() || "",
                creditLimit: parseFloat(document.getElementById("customerCreditLimit").value) || 0,
                updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
                updatedBy: state.currentUser.uid,
            };
            try {
                if (id) {
                    await db.collection("customers").doc(id).update(payload);
                    showToast("Customer updated.", "success");
                } else {
                    payload.createdAt = firebase.firestore.FieldValue.serverTimestamp();
                    payload.createdBy = state.currentUser.uid;
                    payload.currentBalance = 0;
                    await db.collection("customers").add(payload);
                    showToast("Customer added.", "success");
                }
                bootstrap.Modal.getInstance(document.getElementById("addCustomerModal")).hide();
            } catch (err) { showToast("Error: " + err.message, "error"); }
        });

        document.getElementById("deleteCustomerBtn")?.addEventListener("click", () => {
            const id = document.getElementById("customerId").value;
            const c = state.customers.find(x => x.id === id);
            if (!c) return;
            openConfirm("Delete customer?", `Delete "${c.name}" and all transactions?`, async () => {
                try {
                    await db.collection("customers").doc(id).delete();
                    const snap = await db.collection("customerTransactions").where("customerId", "==", id).get();
                    const batch = db.batch();
                    snap.docs.forEach(doc => batch.delete(doc.ref));
                    await batch.commit();
                    showToast("Customer deleted.", "success");
                    bootstrap.Modal.getInstance(document.getElementById("addCustomerModal")).hide();
                } catch (err) { showToast("Could not delete: " + err.message, "error"); }
            });
        });

        // ---- Supplier form ----
        document.getElementById("supplierForm")?.addEventListener("submit", async (e) => {
            e.preventDefault();
            const id = document.getElementById("supplierId").value;
            const payload = {
                name: document.getElementById("supplierName").value.trim(),
                contactPerson: document.getElementById("supplierContact").value.trim() || "",
                phone: document.getElementById("supplierPhone").value.trim(),
                email: document.getElementById("supplierEmail").value.trim() || "",
                address: document.getElementById("supplierAddress").value.trim() || "",
                notes: document.getElementById("supplierNotes").value.trim() || "",
                updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
                updatedBy: state.currentUser.uid,
            };
            try {
                if (id) {
                    await db.collection("suppliers").doc(id).update(payload);
                    showToast("Supplier updated.", "success");
                } else {
                    payload.createdAt = firebase.firestore.FieldValue.serverTimestamp();
                    await db.collection("suppliers").add(payload);
                    showToast("Supplier added.", "success");
                }
                bootstrap.Modal.getInstance(document.getElementById("addSupplierModal")).hide();
            } catch (err) { showToast("Error: " + err.message, "error"); }
        });

        document.getElementById("deleteSupplierBtn")?.addEventListener("click", () => {
            const id = document.getElementById("supplierId").value;
            const s = state.suppliers.find(x => x.id === id);
            if (!s) return;
            openConfirm("Delete supplier?", `Delete "${s.name}"? This does not delete purchase history.`, async () => {
                try {
                    await db.collection("suppliers").doc(id).delete();
                    showToast("Supplier deleted.", "success");
                    bootstrap.Modal.getInstance(document.getElementById("addSupplierModal")).hide();
                } catch (err) { showToast("Could not delete: " + err.message, "error"); }
            });
        });

        // ---- Payment form ----
        document.getElementById("paymentForm")?.addEventListener("submit", async (e) => {
            e.preventDefault();
            const customerId = document.getElementById("paymentCustomerId").value;
            const amount = parseFloat(document.getElementById("paymentAmount").value);
            const note = document.getElementById("paymentNote").value.trim() || "";
            if (!customerId || !amount || amount <= 0) { showToast("Invalid payment amount.", "error"); return; }
            try {
                const customerRef = db.collection("customers").doc(customerId);
                const customer = state.customers.find(c => c.id === customerId);
                if (!customer) { showToast("Customer not found.", "error"); return; }
                const newBalance = (customer.currentBalance || 0) - amount;
                const batch = db.batch();
                batch.update(customerRef, { currentBalance: newBalance });
                const transRef = db.collection("customerTransactions").doc();
                batch.set(transRef, {
                    customerId,
                    type: 'payment',
                    amount: -amount,
                    balanceAfter: newBalance,
                    note: note || "Payment received",
                    timestamp: firebase.firestore.FieldValue.serverTimestamp(),
                    userId: state.currentUser.uid,
                    userName: state.currentUser.name,
                });
                await batch.commit();
                showToast(`Payment of ${fmtMoney(amount)} recorded.`, "success");
                bootstrap.Modal.getInstance(document.getElementById("paymentModal")).hide();
                document.getElementById("paymentForm").reset();
            } catch (err) { showToast("Error: " + err.message, "error"); }
        });

        // ---- User Management ----
        document.getElementById("addUserForm")?.addEventListener("submit", async (e) => {
            e.preventDefault();
            const name = document.getElementById("newUserName").value.trim();
            const email = document.getElementById("newUserEmail").value.trim();
            const password = document.getElementById("newUserPassword").value;
            const role = document.getElementById("newUserRole").value;
            const errEl = document.getElementById("addUserError");
            errEl.style.display = "none";
            if (!name || !email || !password) { errEl.textContent = "All fields are required.";
                errEl.style.display = "block"; return; }
            try {
                if (window.PlanLimits) {
                    const maxAccounts = 1 + PlanLimits.limits().staff;
                    if ((state.users || []).length >= maxAccounts) {
                        throw new Error("Your " + PlanLimits.currentPlan() + " plan allows " + PlanLimits.limits().staff + " staff account(s), plus the owner. Upgrade to add another staff member.");
                    }
                }
                const secondaryAuth = getSecondaryApp().auth();
                const cred = await secondaryAuth.createUserWithEmailAndPassword(email, password);
                await db.collection("users").doc(cred.user.uid).set({
                    name,
                    email,
                    role,
                    createdAt: firebase.firestore.FieldValue.serverTimestamp(),
                    createdBy: state.currentUser.uid,
                });
                await logActivity("Created user", `${name} (${role})`);
                showToast(`User ${name} created.`, "success");
                bootstrap.Modal.getInstance(document.getElementById("addUserModal")).hide();
                document.getElementById("addUserForm").reset();
            } catch (err) {
                errEl.textContent = friendlyAuthError(err);
                errEl.style.display = "block";
            }
        });

        document.getElementById("editUserForm")?.addEventListener("submit", async (e) => {
            e.preventDefault();
            const uid = document.getElementById("editUserId").value;
            const role = document.getElementById("editUserRole").value;
            const errEl = document.getElementById("editUserError");
            errEl.style.display = "none";
            try {
                await db.collection("users").doc(uid).update({ role });
                await logActivity("Updated user role", `${uid} → ${role}`);
                showToast("User role updated.", "success");
                bootstrap.Modal.getInstance(document.getElementById("editUserModal")).hide();
            } catch (err) {
                errEl.textContent = err.message;
                errEl.style.display = "block";
            }
        });

        document.getElementById("removeUserBtn")?.addEventListener("click", () => {
            const uid = document.getElementById("editUserId").value;
            const user = state.users.find(u => u.id === uid);
            if (!user) return;
            openConfirm("Remove user access?", `Remove ${user.name}? Their account will be disabled.`, async () => {
                try {
                    await db.collection("users").doc(uid).delete();
                    await logActivity("Removed user", user.name);
                    showToast("User removed.", "success");
                    bootstrap.Modal.getInstance(document.getElementById("editUserModal")).hide();
                } catch (err) { showToast("Error: " + err.message, "error"); }
            });
        });

        // ---- Notes ----
        document.getElementById("addNoteForm")?.addEventListener("submit", async (e) => {
            e.preventDefault();
            const title = document.getElementById("noteTitle").value.trim();
            const content = document.getElementById("noteContent").value.trim();
            const errEl = document.getElementById("addNoteError");
            errEl.style.display = "none";
            if (!title || !content) { errEl.textContent = "Both title and content are required.";
                errEl.style.display = "block"; return; }
            try {
                await db.collection("notes").add({
                    title,
                    content,
                    userId: state.currentUser.uid,
                    userName: state.currentUser.name,
                    timestamp: firebase.firestore.FieldValue.serverTimestamp(),
                });
                await logActivity("Added note", title);
                showToast("Note added.", "success");
                bootstrap.Modal.getInstance(document.getElementById("addNoteModal")).hide();
                document.getElementById("addNoteForm").reset();
            } catch (err) {
                errEl.textContent = err.message;
                errEl.style.display = "block";
            }
        });

        // ---- Initial render of dashboard and reports ----
        resetFinancialDateRange();
        renderDashboard();
        renderReports();
        renderExpiryAlerts();
        renderLowStock(); // initial bell

        // ---- Market module init is in market.js but we can call it here ----
        if (typeof initMarketModule === 'function') initMarketModule();

        console.log('✅ StockLedger initialised successfully');
    } catch (err) {
        console.error('❌ App initialisation failed:', err);
        showToast('Failed to load the app. Please refresh the page.', 'error');
    }
});

// ============================================================
// FALLBACK: If DOMContentLoaded already fired, run immediately
// ============================================================
if (document.readyState === 'complete' || document.readyState === 'interactive') {
    // Some browsers may have already fired, so we trigger again safely.
    // But we only trigger if the app hasn't been initialised yet.
    if (typeof window._appInitialised === 'undefined') {
        window._appInitialised = true;
        // Re-run the init logic (but we must ensure it's not duplicated)
        // The DOMContentLoaded listener will run anyway; this is just a safety net.
        // We'll use a flag to prevent double init.
        if (!document.querySelector('#appShell').dataset.init) {
            document.querySelector('#appShell').dataset.init = '1';
            // Re-dispatch the event if needed – but we trust the listener.
        }
    }
}