// ============================================================
// DASHBOARD
// ============================================================
function getDefaultRevenueRange() {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    const to = new Date(`${year}-${month}-${day}T23:59:59+06:00`);
    const from = new Date(to);
    from.setDate(from.getDate() - 30);
    const fromYear = from.getFullYear();
    const fromMonth = String(from.getMonth() + 1).padStart(2, '0');
    const fromDay = String(from.getDate()).padStart(2, '0');
    const fromStart = new Date(`${fromYear}-${fromMonth}-${fromDay}T00:00:00+06:00`);
    return { from: fromStart, to };
}

function resetFinancialDateRange() {
    const def = getDefaultRevenueRange();
    state.financialDateRange.from = def.from;
    state.financialDateRange.to = def.to;
    const fromStr = def.from.toISOString().split('T')[0];
    const toStr = def.to.toISOString().split('T')[0];
    document.getElementById("dashDateFrom").value = fromStr;
    document.getElementById("dashDateTo").value = toStr;
    document.getElementById("reportDateFrom").value = fromStr;
    document.getElementById("reportDateTo").value = toStr;
}

function calcPeriodInvestment(from, to) {
    if (!from || !to) { const def = getDefaultRevenueRange();
        from = def.from;
        to = def.to; }
    let total = 0;
    state.stockLogs.forEach(log => {
        if (log.type !== 'in') return;
        if (!log.timestamp || typeof log.timestamp.toDate !== 'function') return;
        const t = log.timestamp.toDate();
        if (t >= from && t <= to) total += (log.qty || 0) * (log.price || 0);
    });
    return total;
}

function renderDashboard() {
    try {
        const investment = calcPeriodInvestment(state.financialDateRange.from, state.financialDateRange.to);
        document.getElementById("kpiInvestment").textContent = fmtMoney(investment);
        const threshold = state.settings.lowStockThreshold || 10;
        const lowStock = state.products.filter(p => p.stock <= (p.lowStockThreshold ?? threshold));
        document.getElementById("kpiLowStock").textContent = lowStock.length;
        renderRevenueChart();
        renderGrossProfitChartCanvas();
        renderGrossProfitKpi();
        renderLowStock();
        renderStockMovementSummary();
    } catch (e) { console.warn("renderDashboard error:", e); }
}

// Revenue Chart (Chart.js)
function renderRevenueChart() {
    const canvas = document.getElementById("revenueChart");
    const emptyEl = document.getElementById("revenueChartEmpty");
    if (!canvas || typeof Chart === "undefined") return;
    try {
        let from = state.financialDateRange.from;
        let to = state.financialDateRange.to;
        if (!from || !to) { const def = getDefaultRevenueRange();
            from = def.from;
            to = def.to; }
        const salesInRange = state.sales.filter(s => {
            if (s.voided || s.refunded) return false;
            if (!s.timestamp || typeof s.timestamp.toDate !== 'function') return false;
            const t = s.timestamp.toDate();
            return t >= from && t <= to;
        });
        const dayTotals = {};
        let current = new Date(from);
        while (current <= to) {
            const key = current.toISOString().split('T')[0];
            dayTotals[key] = 0;
            current.setDate(current.getDate() + 1);
        }
        salesInRange.forEach(s => {
            const t = s.timestamp.toDate();
            const key = t.toISOString().split('T')[0];
            if (dayTotals[key] !== undefined) dayTotals[key] += (s.total || 0);
        });
        const labels = Object.keys(dayTotals).sort();
        const totals = labels.map(k => Number(dayTotals[k].toFixed(2)));
        const hasData = totals.some(v => v > 0);
        if (!hasData) {
            canvas.style.display = "none";
            if (emptyEl) emptyEl.style.display = "flex";
            if (state.revenueChart) { state.revenueChart.destroy();
                state.revenueChart = null; }
            return;
        }
        canvas.style.display = "block";
        if (emptyEl) emptyEl.style.display = "none";
        const formattedLabels = labels.map(d => {
            const date = new Date(d + 'T00:00:00');
            return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
        });
        if (state.revenueChart) {
            state.revenueChart.data.labels = formattedLabels;
            state.revenueChart.data.datasets[0].data = totals;
            state.revenueChart.update();
            return;
        }
        const ctx = canvas.getContext('2d');
        state.revenueChart = new Chart(ctx, {
            type: 'line',
            data: {
                labels: formattedLabels,
                datasets: [{
                    label: 'Revenue',
                    data: totals,
                    borderColor: '#1B6B5A',
                    backgroundColor: 'rgba(27, 107, 90, 0.1)',
                    fill: true,
                    tension: 0.3,
                    pointRadius: 2,
                    pointBackgroundColor: '#1B6B5A',
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { display: false }, tooltip: { callbacks: { label: ctx => fmtMoney(ctx.parsed.y) } } },
                scales: {
                    y: { beginAtZero: true, ticks: { callback: v => fmtMoney(v), maxTicksLimit: 6 } },
                    x: { ticks: { maxTicksLimit: 12, autoSkip: true } }
                }
            }
        });
    } catch (e) { console.warn("renderRevenueChart error:", e); }
}

// Gross Profit chart (custom canvas) — simplified version
function drawZLineChart(canvasId, data, lineColor, fillTop, fillBot) {
    var canvas = document.getElementById(canvasId);
    if (!canvas) return;
    var ctx = canvas.getContext('2d');
    if (!ctx) return;
    var dpr = window.devicePixelRatio || 1;
    var parent = canvas.parentElement;
    var w = parent.clientWidth || 400;
    var h = parent.clientHeight || 200;
    if (w < 100) w = 400;
    if (h < 50) h = 200;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);
    var hasData = data && data.length > 0 && data.some(function(v) { return v !== 0 && v !== null && v !== undefined; });
    if (!hasData) {
        delete canvas._chartData;
        ctx.fillStyle = 'rgba(255,255,255,0.15)';
        ctx.font = '13px Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('No data available', w / 2, h / 2);
        return;
    }
    var pad = { t: 24, r: 16, b: 16, l: 46 };
    var cw = w - pad.l - pad.r;
    var ch = h - pad.t - pad.b;
    var maxV = Math.max.apply(null, data);
    var minV = Math.min(0, Math.min.apply(null, data));
    var range = maxV - minV;
    if (range === 0) range = 1;
    var yMax = maxV + range * 0.15;
    var yMin = minV - range * 0.05;
    var pts = [];
    var n = data.length;
    for (var i = 0; i < n; i++) {
        var px = pad.l + (n > 1 ? (i / (n - 1)) * cw : cw / 2);
        var py = pad.t + ch - ((data[i] - yMin) / (yMax - yMin)) * ch;
        pts.push({ x: px, y: py, value: data[i] });
    }
    canvas._chartData = { points: pts, values: data, yMin: yMin, yMax: yMax, pad: pad, w: w, h: h, dpr: dpr };
    var numLabels = 5;
    var labelValues = [];
    for (var k = 0; k <= numLabels; k++) {
        var t = k / numLabels;
        var val = yMax - t * (yMax - yMin);
        labelValues.push(val);
    }
    var symbol = (state.settings && state.settings.currencySymbol) || "$";
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.font = '10px Inter, sans-serif';
    ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--ink-soft').trim() || '#5B6C67';
    for (var k2 = 0; k2 < labelValues.length; k2++) {
        var val2 = labelValues[k2];
        var yPos = pad.t + ch - ((val2 - yMin) / (yMax - yMin)) * ch;
        var label = symbol + val2.toFixed(0);
        ctx.fillText(label, pad.l - 8, yPos);
        ctx.beginPath();
        ctx.moveTo(pad.l, yPos);
        ctx.lineTo(w - pad.r, yPos);
        ctx.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--line').trim() || '#E5E1D5';
        ctx.lineWidth = 0.5;
        ctx.globalAlpha = 0.35;
        ctx.stroke();
        ctx.globalAlpha = 1;
    }
    function drawCurve() {
        if (pts.length === 0) return;
        ctx.moveTo(pts[0].x, pts[0].y);
        if (pts.length === 1) {
            ctx.lineTo(pts[0].x, pts[0].y);
            return;
        }
        if (pts.length === 2) {
            ctx.lineTo(pts[1].x, pts[1].y);
            return;
        }
        for (var i = 0; i < pts.length - 1; i++) {
            var p0 = pts[Math.max(0, i - 1)];
            var p1 = pts[i];
            var p2 = pts[i + 1];
            var p3 = pts[Math.min(pts.length - 1, i + 2)];
            var cp1x = p1.x + (p2.x - p0.x) / 6;
            var cp1y = p1.y + (p2.y - p0.y) / 6;
            var cp2x = p2.x - (p3.x - p1.x) / 6;
            var cp2y = p2.y - (p3.y - p1.y) / 6;
            ctx.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, p2.x, p2.y);
        }
    }
    ctx.beginPath();
    drawCurve();
    ctx.lineTo(pts[pts.length - 1].x, pad.t + ch);
    ctx.lineTo(pts[0].x, pad.t + ch);
    ctx.closePath();
    var grad = ctx.createLinearGradient(0, pad.t, 0, pad.t + ch);
    grad.addColorStop(0, fillTop);
    grad.addColorStop(1, fillBot);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.beginPath();
    drawCurve();
    ctx.strokeStyle = lineColor;
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();
    for (var i = 0; i < pts.length; i++) {
        ctx.beginPath();
        ctx.arc(pts[i].x, pts[i].y, 5, 0, Math.PI * 2);
        ctx.fillStyle = lineColor;
        ctx.fill();
        ctx.beginPath();
        ctx.arc(pts[i].x, pts[i].y, 3, 0, Math.PI * 2);
        ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--card').trim() || '#FFFFFF';
        ctx.fill();
    }
    if (!canvas._clickAttached) {
        canvas._clickAttached = true;
        canvas.removeEventListener('click', chartClickHandler);
        canvas.addEventListener('click', chartClickHandler);
    }
}

function chartClickHandler(e) {
    var canvas = e.currentTarget;
    var data = canvas._chartData;
    if (!data || !data.points || data.points.length === 0) return;
    var rect = canvas.getBoundingClientRect();
    var scaleX = canvas.width / (rect.width * (data.dpr || 1));
    var scaleY = canvas.height / (rect.height * (data.dpr || 1));
    var mx = (e.clientX - rect.left) * scaleX;
    var my = (e.clientY - rect.top) * scaleY;
    var minDist = Infinity;
    var nearestIdx = -1;
    data.points.forEach(function(p, idx) {
        var dx = p.x - mx;
        var dy = p.y - my;
        var dist = Math.sqrt(dx * dx + dy * dy);
        if (dist < minDist) {
            minDist = dist;
            nearestIdx = idx;
        }
    });
    if (nearestIdx === -1 || minDist > 30) {
        hideTooltip();
        return;
    }
    var point = data.points[nearestIdx];
    var value = point.value;
    var label = '';
    var labelsContainer = document.getElementById('gpDayLabels');
    if (labelsContainer) {
        var spans = labelsContainer.querySelectorAll('span');
        if (spans && spans[nearestIdx]) {
            label = spans[nearestIdx].textContent.trim();
        }
    }
    var symbol = (state.settings && state.settings.currencySymbol) || "$";
    var formatted = symbol + value.toFixed(2);
    var tooltip = document.getElementById('chartTooltip');
    if (!tooltip) return;
    var dateEl = tooltip.querySelector('.tt-date');
    var valEl = tooltip.querySelector('.tt-value');
    if (dateEl) dateEl.textContent = label || 'Day ' + (nearestIdx + 1);
    if (valEl) valEl.textContent = formatted;
    var tooltipW = tooltip.offsetWidth || 180;
    var tooltipH = tooltip.offsetHeight || 60;
    var left = e.clientX - tooltipW / 2;
    var top = e.clientY - tooltipH - 12;
    if (left < 10) left = 10;
    if (left + tooltipW > window.innerWidth - 10) left = window.innerWidth - tooltipW - 10;
    if (top < 10) top = 10;
    if (top + tooltipH > window.innerHeight - 10) top = window.innerHeight - tooltipH - 10;
    tooltip.style.left = left + 'px';
    tooltip.style.top = top + 'px';
    tooltip.classList.add('visible');
    if (canvas._tooltipTimer) clearTimeout(canvas._tooltipTimer);
    canvas._tooltipTimer = setTimeout(function() {
        hideTooltip();
    }, 4000);
}

function hideTooltip() {
    var tooltip = document.getElementById('chartTooltip');
    if (tooltip) tooltip.classList.remove('visible');
}

document.addEventListener('click', function(e) {
    var canvas = document.getElementById('grossProfitChartCanvas');
    if (canvas && !canvas.contains(e.target)) {
        hideTooltip();
        if (canvas._tooltipTimer) {
            clearTimeout(canvas._tooltipTimer);
            canvas._tooltipTimer = null;
        }
    }
});

function renderGrossProfitChartCanvas() {
    const canvas = document.getElementById("grossProfitChartCanvas");
    const emptyEl = document.getElementById("grossProfitChartEmpty");
    const totalEl = document.getElementById("gpChartTotal");
    if (!canvas) return;
    const dashboard = document.getElementById("view-dashboard");
    if (!dashboard || !dashboard.classList.contains("active")) return;
    try {
        const now = new Date();
        const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const from = new Date(today);
        from.setDate(from.getDate() - 6);
        const to = new Date(today);
        to.setHours(23, 59, 59, 999);
        const salesInRange = state.sales.filter(s => {
            if (s.voided || s.refunded) return false;
            if (!s.timestamp || typeof s.timestamp.toDate !== 'function') return false;
            const t = s.timestamp.toDate();
            return t >= from && t <= to;
        });
        const dayProfit = {};
        let current = new Date(from);
        while (current <= to) {
            const key = current.toISOString().split('T')[0];
            dayProfit[key] = 0;
            current.setDate(current.getDate() + 1);
        }
        let totalProfit = 0;
        salesInRange.forEach(s => {
            const t = s.timestamp.toDate();
            const key = t.toISOString().split('T')[0];
            if (dayProfit[key] !== undefined) {
                const revenue = s.total || 0;
                const cogs = (s.items || []).reduce((sum, item) => sum + (item.cost || 0) * (item.qty || 0), 0);
                const profit = revenue - cogs;
                dayProfit[key] += profit;
                totalProfit += profit;
            }
        });
        const labels = Object.keys(dayProfit).sort();
        const profits = labels.map(k => Number(dayProfit[k].toFixed(2)));
        const hasData = profits.some(v => v !== 0);
        if (totalEl) totalEl.textContent = fmtMoney(totalProfit);
        if (!hasData) {
            canvas.style.display = "none";
            if (emptyEl) emptyEl.style.display = "flex";
            delete canvas._chartData;
            return;
        }
        canvas.style.display = "block";
        if (emptyEl) emptyEl.style.display = "none";
        const dateLabels = labels.map(d => {
            const date = new Date(d + 'T00:00:00');
            return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
        });
        const labelContainer = document.getElementById("gpDayLabels");
        if (labelContainer) {
            labelContainer.innerHTML = dateLabels.map(name => '<span>' + name + '</span>').join('');
        }
        const lineColor = '#4ADE80';
        const fillTop = 'rgba(74,222,128,0.25)';
        const fillBot = 'rgba(74,222,128,0.0)';
        requestAnimationFrame(() => {
            drawZLineChart('grossProfitChartCanvas', profits, lineColor, fillTop, fillBot);
        });
    } catch (e) { console.warn("renderGrossProfitChartCanvas error:", e); }
}

function renderGrossProfitKpi() {
    const el = document.getElementById("kpiGrossProfit");
    const lossEl = document.getElementById("kpiTotalLoss");
    if (!el || !lossEl) return;
    try {
        let from = state.financialDateRange.from;
        let to = state.financialDateRange.to;
        if (!from || !to) { const def = getDefaultRevenueRange();
            from = def.from;
            to = def.to; }
        const salesInRange = state.sales.filter(s => {
            if (s.voided || s.refunded) return false;
            if (!s.timestamp || typeof s.timestamp.toDate !== 'function') return false;
            const t = s.timestamp.toDate();
            return t >= from && t <= to;
        });
        let totalRevenue = 0;
        let totalCogs = 0;
        let totalLoss = 0;
        salesInRange.forEach(s => {
            totalRevenue += (s.total || 0);
            const cogs = (s.items || []).reduce((sum, item) => sum + (item.cost || 0) * (item.qty || 0), 0);
            totalCogs += cogs;
            const profit = (s.total || 0) - cogs;
            if (profit < 0) totalLoss += Math.abs(profit);
        });
        const damageLogs = state.stockLogs.filter(log => {
            if (log.type !== 'damage') return false;
            if (!log.timestamp || typeof log.timestamp.toDate !== 'function') return false;
            const t = log.timestamp.toDate();
            return t >= from && t <= to;
        });
        let damageValue = 0;
        damageLogs.forEach(log => {
            damageValue += (log.qty || 0) * (log.price || 0);
        });
        totalLoss += damageValue;
        const profit = totalRevenue - totalCogs - damageValue;
        el.textContent = fmtMoney(profit);
        lossEl.textContent = fmtMoney(totalLoss);
    } catch (e) { console.warn("renderGrossProfitKpi error:", e); }
}

function renderLowStock() {
    try {
        const threshold = state.settings.lowStockThreshold || 10;
        const lowStock = state.products.filter(p => p.stock <= (p.lowStockThreshold ?? threshold));
        const bell = document.getElementById("lowStockBellCount");
        const bellList = document.getElementById("lowStockDropdownList");
        const dashList = document.getElementById("dashLowStockList");
        if (bell) {
            if (lowStock.length > 0) { bell.style.display = "flex";
                bell.textContent = lowStock.length; } else { bell.style.display = "none"; }
        }
        const rows = lowStock.map(p =>
            `<div class="low-stock-item"><span>${escapeHtml(p.name)}</span><span class="mono fw-semibold ${p.stock === 0 ? "text-danger" : "text-warning"}">${p.stock} left</span></div>`
        ).join("");
        if (bellList) bellList.innerHTML = lowStock.length ? rows :
            `<div class="p-3 text-muted small text-center">No low stock items.</div>`;
        if (dashList) dashList.innerHTML = lowStock.length ? rows :
            `<div class="empty-state py-4"><i class="bi bi-check2-circle"></i>All stock levels look healthy.</div>`;
    } catch (e) { console.warn("renderLowStock error:", e); }
}

function renderStockMovementSummary() {
    const container = document.getElementById("stockMovementSummary");
    if (!container) return;
    try {
        let from = state.financialDateRange.from;
        let to = state.financialDateRange.to;
        if (!from || !to) { const def = getDefaultRevenueRange();
            from = def.from;
            to = def.to; }
        const logs = state.stockLogs || [];
        const filtered = logs.filter(l => {
            if (!l.timestamp || typeof l.timestamp.toDate !== 'function') return false;
            const t = l.timestamp.toDate();
            return t >= from && t <= to;
        });
        if (filtered.length === 0) {
            container.innerHTML =
                `<div class="empty-state py-3"><i class="bi bi-arrow-left-right"></i> No stock movements in this period.</div>`;
            return;
        }
        const inTotal = filtered.filter(l => l.type === "in").reduce((s, l) => s + l.qty, 0);
        const outTotal = filtered.filter(l => l.type === "out" || l.type === "damage").reduce((s, l) => s + l.qty, 0);
        const saleTotal = filtered.filter(l => l.type === "sale").reduce((s, l) => s + l.qty, 0);
        container.innerHTML =
            `<div class="row text-center"><div class="col-4"><span class="text-muted small">Stock In</span><br /><strong class="text-success">+${inTotal}</strong></div><div class="col-4"><span class="text-muted small">Stock Out</span><br /><strong class="text-danger">-${outTotal}</strong></div><div class="col-4"><span class="text-muted small">Sold</span><br /><strong class="text-primary">${saleTotal}</strong></div></div>`;
    } catch (e) { console.warn("renderStockMovementSummary error:", e); }
}