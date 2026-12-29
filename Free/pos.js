// ============================================================
// POS
// ============================================================
function renderPOSGrid() {
    try {
        const grid = document.getElementById("posProductGrid");
        const search = (document.getElementById("posSearch").value || "").toLowerCase();
        const list = state.products.filter(p => !search || p.name.toLowerCase().includes(search) || (p.sku || "")
            .toLowerCase().includes(search));
        if (!grid) return;
        grid.innerHTML = list.map(p => {
            const st = stockStatus(p);
            let imgHtml;
            if (p.imageUrl) {
                imgHtml =
                    `<img src="${p.imageUrl}" class="thumb" alt="${escapeHtml(p.name)}" onerror="this.style.display='none'; this.parentElement.innerHTML='<div class=\\'thumb-placeholder\\'><i class=\\'bi bi-box\\'></i></div>';" />`;
            } else {
                imgHtml = `<div class="thumb-placeholder"><i class="bi bi-box"></i></div>`;
            }
            return `<div class="col-6 col-lg-4"><div class="product-pick ${p.stock <= 0 ? "disabled" : ""}" data-id="${p.id}">${imgHtml}<div class="fw-semibold small text-truncate" title="${escapeHtml(p.name)}">${escapeHtml(p.name)}</div><div class="d-flex justify-content-between align-items-center mt-1"><span class="mono small text-muted">${fmtMoney(p.price)}</span><span class="stock-badge ${st.cls}">${p.stock}</span></div></div></div>`;
        }).join("") ||
            `<div class="empty-state py-4 w-100"><i class="bi bi-search"></i>No products found.</div>`;
        grid.querySelectorAll(".product-pick:not(.disabled)").forEach(el => {
            el.addEventListener("click", () => addToCart(el.dataset.id));
        });
    } catch (e) { console.warn("renderPOSGrid error:", e); }
}

function addToCart(productId) {
    try {
        const product = state.products.find(p => p.id === productId);
        if (!product || product.stock <= 0) return;
        const existing = state.cart.find(c => c.productId === productId);
        if (existing) {
            if (existing.qty + 1 > product.stock) {
                showToast(`Only ${product.stock} units of ${product.name} in stock.`, "warning");
                return;
            }
            existing.qty += 1;
        } else {
            state.cart.push({ productId, name: product.name, sku: product.sku, price: product.price,
                cost: product.cost || 0, qty: 1, stock: product.stock, imageUrl: product.imageUrl || null });
        }
        renderCart();
    } catch (e) { console.warn("addToCart error:", e); }
}

function renderCart() {
    try {
        const container = document.getElementById("cartLines");
        if (!container) return;
        if (!state.cart.length) {
            container.innerHTML =
                `<div class="empty-state py-4"><i class="bi bi-cart-x"></i>Cart is empty. Tap a product to add it.</div>`;
        } else {
            container.innerHTML = state.cart.map((line, i) => {
                const product = state.products.find(p => p.id === line.productId);
                const maxStock = product ? product.stock : line.stock;
                const overStock = line.qty > maxStock;
                return `<div class="cart-line">
                          <div class="flex-grow-1 min-width-0"><div class="small fw-semibold text-truncate" title="${escapeHtml(line.name)}">${escapeHtml(line.name)}</div><div class="text-muted" style="font-size:.75rem;">${fmtMoney(line.price)} each ${overStock ? `<span class="text-danger">— exceeds stock (${maxStock})</span>` : ""}</div></div>
                          <input type="number" min="1" class="form-control form-control-sm cart-qty-input" data-idx="${i}" value="${line.qty}">
                          <div class="mono cart-price">${fmtMoney(line.price * line.qty)}</div>
                          <button class="btn btn-sm btn-link text-danger cart-remove-btn" data-idx="${i}"><i class="bi bi-trash"></i></button>
                        </div>`;
            }).join("");
            container.querySelectorAll(".cart-qty-input").forEach(inp => {
                inp.addEventListener("change", () => {
                    const idx = parseInt(inp.dataset.idx, 10);
                    const val = Math.max(1, parseInt(inp.value, 10) || 1);
                    state.cart[idx].qty = val;
                    renderCart();
                });
            });
            container.querySelectorAll(".cart-remove-btn").forEach(btn => {
                btn.addEventListener("click", () => {
                    state.cart.splice(parseInt(btn.dataset.idx, 10), 1);
                    renderCart();
                });
            });
        }
        recalcTotals();
    } catch (e) { console.warn("renderCart error:", e); }
}

function recalcTotals() {
    try {
        const subtotal = state.cart.reduce((sum, l) => sum + l.price * l.qty, 0);
        const discountRaw = parseFloat(document.getElementById("posDiscount").value) || 0;
        const discountType = document.getElementById("posDiscountType").value;
        const discount = discountType === "percent" ? subtotal * (discountRaw / 100) : discountRaw;
        const cappedDiscount = Math.min(discount, subtotal);
        const total = Math.max(0, subtotal - cappedDiscount);
        const tendered = parseFloat(document.getElementById("posTendered").value) || 0;
        const change = tendered - total;
        document.getElementById("posSubtotal").textContent = fmtMoney(subtotal);
        document.getElementById("posDiscountOut").textContent = fmtMoney(cappedDiscount);
        document.getElementById("posTotal").textContent = fmtMoney(total);
        document.getElementById("posChange").textContent = fmtMoney(Math.max(0, change));
        const overStockLines = state.cart.filter(l => {
            const product = state.products.find(p => p.id === l.productId);
            return product && l.qty > product.stock;
        });
        const warnEl = document.getElementById("posWarning");
        if (warnEl) {
            if (overStockLines.length) {
                warnEl.style.display = "block";
                warnEl.textContent =
                    `Some items exceed available stock: ${overStockLines.map(l => l.name).join(", ")}.`;
            } else { warnEl.style.display = "none"; }
        }
    } catch (e) { console.warn("recalcTotals error:", e); }
}

async function completeSale() {
    if (!state.cart.length) { showToast("Cart is empty.", "warning"); return; }
    if (window.PlanLimits && !PlanLimits.canCompleteSale(state.sales)) {
        const cap = PlanLimits.limits().salesPerMonth;
        showToast("Monthly sales limit reached (" + cap + "). Upgrade your plan to continue. Existing sales remain available.", "warning");
        return;
    }
    const subtotal = state.cart.reduce((sum, l) => sum + l.price * l.qty, 0);
    const discountRaw = parseFloat(document.getElementById("posDiscount").value) || 0;
    const discountType = document.getElementById("posDiscountType").value;
    const discount = Math.min(discountType === "percent" ? subtotal * (discountRaw / 100) : discountRaw, subtotal);
    const total = Math.max(0, subtotal - discount);
    const tendered = parseFloat(document.getElementById("posTendered").value) || 0;
    const paymentMethod = document.getElementById("posPaymentMethod").value || "Cash";
    const customerId = document.getElementById("posCustomerId").value || null;
    const customerName = customerId ? (state.customers.find(c => c.id === customerId)?.name || "") :
        document.getElementById("posCustomerSearch").value.trim();

    for (const line of state.cart) {
        const product = state.products.find(p => p.id === line.productId);
        if (!product || line.qty > product.stock) {
            showToast(`"${line.name}" exceeds available stock. Adjust the cart.`, "error");
            return;
        }
    }
    if (tendered < total) {
        showToast("Amount tendered is less than the total due.", "error");
        return;
    }

    const btn = document.getElementById("completeSaleBtn");
    if (btn) { btn.disabled = true;
        btn.innerHTML = `<span class="spinner-border spinner-border-sm me-1"></span> Processing…`; }
    try {
        const totalCost = state.cart.reduce((sum, l) => sum + (l.cost || 0) * l.qty, 0);
        const netRevenue = subtotal - discount;
        const profit = netRevenue - totalCost;
        const saleRef = db.collection("sales").doc();
        const batch = db.batch();

        batch.set(saleRef, {
            items: state.cart.map(l => ({ productId: l.productId, name: l.name, sku: l.sku || "",
                qty: l.qty,
                price: l.price, cost: l.cost || 0 })),
            subtotal,
            discount,
            discountType,
            total,
            amountTendered: tendered,
            change: tendered - total,
            profit,
            cashierId: state.currentUser.uid,
            cashierName: state.currentUser.name,
            timestamp: firebase.firestore.FieldValue.serverTimestamp(),
            voided: false,
            paymentMethod,
            customer: customerName,
            customerId: customerId,
        });

        state.cart.forEach(line => {
            const product = state.products.find(p => p.id === line.productId);
            const productRef = db.collection("products").doc(line.productId);
            batch.update(productRef, { stock: product.stock - line.qty });
            const logRef = db.collection("stockLogs").doc();
            batch.set(logRef, {
                productId: line.productId,
                productName: line.name,
                type: "sale",
                qty: line.qty,
                price: line.cost || 0,
                previousStock: product.stock,
                newStock: product.stock - line.qty,
                note: `Sold via checkout (receipt ${saleRef.id.slice(0,6).toUpperCase()})`,
                userId: state.currentUser.uid,
                userName: state.currentUser.name,
                timestamp: firebase.firestore.FieldValue.serverTimestamp(),
            });
        });

        if (customerId) {
            const customerRef = db.collection("customers").doc(customerId);
            const customer = state.customers.find(c => c.id === customerId);
            if (customer) {
                const newBalance = (customer.currentBalance || 0) + total;
                batch.update(customerRef, { currentBalance: newBalance });
                const transRef = db.collection("customerTransactions").doc();
                batch.set(transRef, {
                    customerId: customerId,
                    type: 'sale',
                    amount: total,
                    balanceAfter: newBalance,
                    note: `Sale #${saleRef.id.slice(0,6).toUpperCase()}`,
                    saleId: saleRef.id,
                    timestamp: firebase.firestore.FieldValue.serverTimestamp(),
                    userId: state.currentUser.uid,
                    userName: state.currentUser.name,
                });
            }
        }

        await batch.commit();
        await logActivity("Completed sale", `#${saleRef.id.slice(0,6).toUpperCase()} · ${fmtMoney(total)}`);
        showToast(`Sale completed — receipt #${saleRef.id.slice(0,6).toUpperCase()}`, "success");
        state.cart = [];
        document.getElementById("posDiscount").value = 0;
        document.getElementById("posTendered").value = "";
        document.getElementById("posCustomerSearch").value = "";
        document.getElementById("posCustomerId").value = "";
        document.getElementById("posCustomerInfo").style.display = "none";
        renderCart();
    } catch (err) {
        showToast("Sale failed: " + err.message, "error");
    } finally {
        if (btn) { btn.disabled = false;
            btn.innerHTML = `<i class="bi bi-check2-circle me-1"></i> Complete sale`; }
    }
}

// Barcode scanner placeholder
function initBarcodeScanner() {
    document.getElementById("barcodeScanBtn").addEventListener("click", () => {
        showToast("Barcode scanning is not implemented in this demo.", "info");
    });
}