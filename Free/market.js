// ============================================================
// MARKET RESEARCH — enhanced with Events, Accuracy, and Reorder Queue
// ============================================================

let marketPredictions = [];
let lastResearchDate = null;
let isResearching = false;
let chatSession = null;
let upcomingEvents = [];
let reorderQueue = [];
let showAllPredictions = false;
let marketInitialized = false;          // <-- NEW: prevent duplicate init

// ─── Seasons in Bangladesh ──────────────────────────────────
const BANGLADESH_SEASONS = {
    'summer': { months: [3, 4, 5, 6], label: 'Summer (Grishma)', icon: '☀️', tip: 'Hot & humid — focus on cooling products, drinks, light fabrics.' },
    'monsoon': { months: [6, 7, 8, 9], label: 'Monsoon (Barsha)', icon: '🌧️', tip: 'Heavy rain — umbrellas, raincoats, waterproof footwear, indoor activities.' },
    'autumn': { months: [10, 11], label: 'Autumn (Sharat)', icon: '🍂', tip: 'Pleasant weather — festivals, outdoor events, fashion, travel.' },
    'winter': { months: [12, 1, 2], label: 'Winter (Sheet)', icon: '❄️', tip: 'Cool & dry — warm clothing, heaters, comfort food, blankets.' },
};

function getCurrentSeason() {
    const month = new Date().getMonth() + 1;
    for (const [key, season] of Object.entries(BANGLADESH_SEASONS)) {
        if (season.months.includes(month)) return key;
    }
    return 'monsoon';
}
function getSeasonLabel(key) { return BANGLADESH_SEASONS[key]?.label || key; }
function getSeasonIcon(key) { return BANGLADESH_SEASONS[key]?.icon || '🌍'; }
function getSeasonTip(key) { return BANGLADESH_SEASONS[key]?.tip || ''; }

// ─── Build store data summary for AI ──────────────────────
function buildStoreDataSummary() {
    const salesItems = state.sales.flatMap(s => (s.items || []));
    const productMap = {};
    salesItems.forEach(item => {
        if (!productMap[item.productId]) {
            const p = state.products.find(pr => pr.id === item.productId);
            productMap[item.productId] = {
                name: item.name || p?.name || 'Unknown',
                qty: 0,
                price: item.price || p?.price || 0,
                cost: item.cost || p?.cost || 0,
                category: p?.category || 'Uncategorized'
            };
        }
        productMap[item.productId].qty += item.qty;
    });
    const topProducts = Object.values(productMap)
        .sort((a, b) => b.qty - a.qty)
        .slice(0, 10);

    const threshold = state.settings.lowStockThreshold || 10;
    const lowStockItems = state.products
        .filter(p => p.stock <= (p.lowStockThreshold ?? threshold))
        .map(p => ({ name: p.name, stock: p.stock, category: p.category || 'Uncategorized' }));

    const totalSales = state.sales.length;
    const totalRevenue = state.sales.reduce((sum, s) => sum + (s.total || 0), 0);
    const totalStockValue = state.products.reduce((sum, p) => sum + (p.stock * (p.cost || 0)), 0);

    return {
        topProducts,
        lowStockItems,
        totalSales,
        totalRevenue,
        totalStockValue,
        productCount: state.products.length,
        season: getCurrentSeason(),
        seasonLabel: getSeasonLabel(getCurrentSeason()),
    };
}

// ─── Firebase AI model (no search) – used for analysis ──
async function getAIModel() {
    const { initializeApp } = await import('https://www.gstatic.com/firebasejs/12.16.0/firebase-app.js');
    const { getAI, getGenerativeModel } = await import('https://www.gstatic.com/firebasejs/12.16.0/firebase-ai.js');

    const firebaseConfig = {
        apiKey: "AIzaSyAHFhMKmvcwa5w_8zoqEP3acqER4U0JPi0",
        authDomain: "notes-d5824.firebaseapp.com",
        databaseURL: "https://notes-d5824-default-rtdb.asia-southeast1.firebasedatabase.app",
        projectId: "notes-d5824",
        storageBucket: "notes-d5824.firebasestorage.app",
        messagingSenderId: "781060169088",
        appId: "1:781060169088:web:aaed92481a5e9fd91bb565"
    };
    const app = initializeApp(firebaseConfig, 'aiApp');
    const ai = getAI(app);
    const model = getGenerativeModel(ai, {
        model: "gemini-3-flash-preview",   // <-- fallback to stable model
        systemInstruction: `You are an expert market research analyst for a retail store in Bangladesh.
        You have full access to the store's internal data (products, sales, stock, etc.) and also receive the latest raw market trends.
        Use all that information to answer questions, generate predictions, and provide actionable recommendations.
        Always be specific and data‑driven.`
    });
    return model;
}

// ─── Chat session (internal) ──
async function getChatSession() {
    if (chatSession) return chatSession;
    const model = await getAIModel();
    chatSession = model.startChat({ history: [] });
    return chatSession;
}

// ─── Gemini REST API with Google Search Grounding ────────
function getGeminiApiKey() {
    if (state.settings?.geminiApiKey) return state.settings.geminiApiKey;
    return localStorage.getItem('geminiApiKey') || '';
}

async function callGeminiWithGrounding(prompt, apiKey) {
    const model = 'gemini-2.5-flash'; // stable, supports grounding
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
    const requestBody = {
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { maxOutputTokens: 1024 },
        tools: [{ googleSearch: {} }]
    };

    const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestBody)
    });

    const data = await response.json();
    if (!response.ok) throw new Error(data.error?.message || 'Gemini API error');
    const candidate = data.candidates?.[0];
    if (!candidate) throw new Error('No candidate returned');
    const text = candidate.content?.parts?.[0]?.text || 'No text returned.';
    const grounding = candidate.groundingMetadata || null;
    return { text, grounding, usageMetadata: data.usageMetadata || null };
}

// ─── Dedicated Event Fetcher ─────────────────────────────
async function fetchStructuredEvents(apiKey) {
    const today = new Date().toLocaleDateString('en-US', { timeZone: 'Asia/Dhaka' });
    const prompt = `
You are a Bangladeshi event intelligence agent. Today is ${today}.
**CRITICAL TASK:** List ALL major upcoming festivals, national holidays, shopping seasons, and significant events in Bangladesh for the next 60 days.
For each event, provide:
- name (exact name)
- date (YYYY-MM-DD format)
- impact (High, Medium, or Low)
- description (brief retail impact, 1 sentence)

**RULES:**
1. Return ONLY a valid JSON array. No markdown, no extra text.
2. Do NOT wrap the JSON in code blocks.
3. If no events exist, return an empty array [].

Example format:
[
  {"name": "Eid al-Fitr", "date": "2026-04-10", "impact": "High", "description": "Major shopping festival for clothing, gifts, and food."},
  {"name": "Pohela Boishakh", "date": "2026-04-14", "impact": "Medium", "description": "Bangla New Year, traditional clothing and food sales spike."}
]
`;
    const result = await callGeminiWithGrounding(prompt, apiKey);
    let text = result.text;
    text = text.replace(/```json/g, '').replace(/```/g, '').trim();
    try {
        const events = JSON.parse(text);
        return Array.isArray(events) ? events : [];
    } catch (e) {
        console.warn('Failed to parse events JSON, attempting to extract array manually:', e);
        const match = text.match(/\[\s*\{.*\}\s*\]/s);
        if (match) {
            try { return JSON.parse(match[0]); } catch (_) { return []; }
        }
        return [];
    }
}

// ─── Dedicated General Trends Fetcher ────────────────────
async function fetchGeneralTrends(apiKey) {
    const season = getCurrentSeason();
    const seasonLabel = getSeasonLabel(season);
    const prompt = `
You are a market intelligence agent. Today's date (Bangladesh): ${new Date().toLocaleDateString('en-US', { timeZone: 'Asia/Dhaka' })}.
Current season: ${seasonLabel} (${season}).

**Your task:**
Fetch the latest, real‑time market trends for Bangladesh. Include:
- What products are currently trending on social media (Facebook, TikTok) in Bangladesh.
- Any local news or economic factors affecting retail.
- Any popular product categories that are gaining traction.

Provide only the raw, unfiltered information – a comprehensive list of trends, news, and insights.
Do NOT format as JSON; just give a clear, detailed text summary.
`;
    const result = await callGeminiWithGrounding(prompt, apiKey);
    return result.text;
}

// ─── fetchAndStoreRawMarketData ──────────────────────────
async function fetchAndStoreRawMarketData(apiKey, forceRefresh = false) {
    const today = new Date().toISOString().split('T')[0];

    if (!forceRefresh) {
        const existing = await db.collection('marketRawData')
            .where('date', '==', today)
            .limit(1)
            .get();
        if (!existing.empty) {
            const doc = existing.docs[0];
            const data = doc.data();
            upcomingEvents = data.events || [];
            return { rawTrends: data.rawTrends, events: data.events };
        }
    }

    const [events, rawTrends] = await Promise.all([
        fetchStructuredEvents(apiKey),
        fetchGeneralTrends(apiKey)
    ]);

    upcomingEvents = events;

    await db.collection('marketRawData').add({
        date: today,
        rawTrends: rawTrends,
        events: events,
        timestamp: firebase.firestore.FieldValue.serverTimestamp(),
    });

    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - 7);
    const oldData = await db.collection('marketRawData')
        .where('timestamp', '<', cutoff)
        .get();
    const batch = db.batch();
    oldData.docs.forEach(doc => batch.delete(doc.ref));
    if (oldData.size > 0) await batch.commit();

    return { rawTrends, events };
}

// ─── runMarketResearch ────────────────────────────────────
async function runMarketResearch(forceRefresh = false) {
    if (isResearching) return;
    isResearching = true;
    updateMarketStatus('🔍 Fetching latest market trends & events...', 'info');

    try {
        if (window.PlanLimits && !PlanLimits.canUseAI()) {
            const status = PlanLimits.aiStatus();
            return { text: "AI assistant limit reached. Used " + status.used + " of " + status.limit + " session tokens. Start a new session or upgrade your plan.", grounding: null };
        }
        const apiKey = getGeminiApiKey();
        if (!apiKey) {
            throw new Error('Gemini API key missing. Please set it in System Settings.');
        }

        let rawData;
        try {
            rawData = await fetchAndStoreRawMarketData(apiKey, forceRefresh);
        } catch (err) {
            console.warn('Raw data fetch failed:', err);
            const today = new Date().toISOString().split('T')[0];
            const existing = await db.collection('marketRawData')
                .where('date', '==', today)
                .limit(1)
                .get();
            if (!existing.empty) {
                const data = existing.docs[0].data();
                rawData = { rawTrends: data.rawTrends, events: data.events || [] };
                upcomingEvents = rawData.events;
                updateMarketStatus('⚠️ Using cached raw data (fetch failed)', 'warning');
            } else {
                throw new Error('No raw data available and fetch failed: ' + err.message);
            }
        }

        updateMarketStatus('🧠 Analysing trends with internal data...', 'info');

        const storeData = buildStoreDataSummary();
        const season = getCurrentSeason();
        const seasonLabel = getSeasonLabel(season);
        const eventsJson = JSON.stringify(rawData.events || []);

        const analysisPrompt = `
You are a Market Intelligence AI for a retail store in Bangladesh.
Today's Date: ${new Date().toLocaleDateString('en-US', { timeZone: 'Asia/Dhaka' })}.
Current Season: ${seasonLabel} (${season}).

**Store Internal Data:**
- Top Selling Items (last 30 days): ${JSON.stringify(storeData.topProducts)}
- Low Stock Items (need reorder): ${JSON.stringify(storeData.lowStockItems)}
- Total Stock Value: $${storeData.totalStockValue.toFixed(2)}
- Total Sales Count: ${storeData.totalSales}
- Total Revenue: $${storeData.totalRevenue.toFixed(2)}

**Structured Upcoming Events (extracted from web):**
${eventsJson}

**Latest Raw Market Trends (from web search):**
${rawData.rawTrends}

**Your Task:**
Based on the raw trends, the structured events list, and your internal store data, generate:
1. A brief market insight summary (1-2 sentences).
2. A list of 3-5 top trending topics in Bangladesh right now.
3. 6-12 specific product recommendations for the store. (No upper limit, but aim for quality over quantity).
   Each recommendation must include:
   - name: specific product name
   - category: e.g., Fashion, Electronics, Food, Home, Health, Sports
   - reason: why this product is trending now
   - event: The specific event from the list above that drives this demand (exact match to the event name).
   - estimatedDemand: "High"/"Medium"/"Low"
   - suggestedMargin: number between 20-60 (profit margin %)
   - suggestedPrice: estimated retail price in USD

**IMPORTANT:** Ensure the "event" field matches exactly one of the event names from the "Structured Upcoming Events" list above. If a product is not tied to an event, use "General".

Return ONLY valid JSON in this exact structure:
{
  "insight": "...",
  "trendingTopics": ["..."],
  "season": "${season}",
  "predictions": [
    {
      "name": "Product Name",
      "category": "Category",
      "reason": "...",
      "event": "Event Name from list",
      "estimatedDemand": "High/Medium/Low",
      "suggestedMargin": 45,
      "suggestedPrice": 25.99
    }
  ]
}
`;

        const model = await getAIModel();
        const result = await model.generateContent(analysisPrompt);
        const response = await result.response;
        let text = response.text();

        text = text.replace(/```json/g, '').replace(/```/g, '').trim();
        const parsed = JSON.parse(text);

        const predictionsWithIds = (parsed.predictions || []).map(p => ({
            ...p,
            predictionId: `${p.name.replace(/\s+/g, '_')}_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
            generatedAt: new Date().toISOString(),
        }));

        const settingsRef = db.collection('settings').doc('shop');
        const payload = {
            marketPredictions: predictionsWithIds,
            marketPredictionsDate: firebase.firestore.FieldValue.serverTimestamp(),
            marketInsight: parsed.insight || 'Market analysis complete.',
            marketTrendingTopics: parsed.trendingTopics || [],
            marketSeason: parsed.season || season,
            upcomingEvents: rawData.events || [],
        };

        await settingsRef.set(payload, { merge: true });

        marketPredictions = payload.marketPredictions;
        lastResearchDate = new Date();
        window._lastMarketInsight = payload.marketInsight;
        upcomingEvents = payload.upcomingEvents;
        state.upcomingEvents = upcomingEvents;

        // Save last research date to localStorage for daily auto-run
        localStorage.setItem('lastAutoResearchDate', lastResearchDate.toISOString());

        renderMarketDashboard();
        updateMarketStatus(`✅ Research complete (${fmtDate(lastResearchDate)})`, 'success');
        showToast(`Market research updated — ${payload.marketPredictions.length} new predictions.`, 'success');

        calculatePredictionAccuracy();

    } catch (err) {
        console.error('runMarketResearch error:', err);
        if (err.code === 'permission-denied' || err.message.includes('permission')) {
            updateMarketStatus('⚠️ Permission denied: You need admin/manager role to update settings.', 'danger');
            showToast('Permission denied. Only admins and managers can run research.', 'error');
        } else {
            updateMarketStatus('⚠️ ' + err.message, 'danger');
            showToast('Market research failed: ' + err.message, 'error');
        }
        // Load cached data
        try {
            const settingsSnap = await db.collection('settings').doc('shop').get();
            if (settingsSnap.exists) {
                const data = settingsSnap.data();
                if (data.marketPredictions && data.marketPredictions.length) {
                    marketPredictions = data.marketPredictions;
                    lastResearchDate = data.marketPredictionsDate?.toDate?.() || new Date();
                    window._lastMarketInsight = data.marketInsight || '';
                    upcomingEvents = data.upcomingEvents || [];
                    state.upcomingEvents = upcomingEvents;
                    renderMarketDashboard();
                    updateMarketStatus(`📦 Using cached data (${fmtDate(lastResearchDate)})`, 'warning');
                }
            }
        } catch (_) { /* ignore */ }
    } finally {
        isResearching = false;
    }
}

// ─── Prediction Accuracy Calculator ──────────────────────
async function calculatePredictionAccuracy() {
    try {
        const settingsSnap = await db.collection('settings').doc('shop').get();
        if (!settingsSnap.exists) return;
        const data = settingsSnap.data();
        const predictions = data.marketPredictions || [];
        if (predictions.length === 0) return;

        const thirtyDaysAgo = new Date();
        thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
        const salesSnap = await db.collection('sales')
            .where('timestamp', '>=', thirtyDaysAgo)
            .get();
        const sales = salesSnap.docs.map(d => d.data());
        const productSales = {};
        sales.forEach(s => {
            (s.items || []).forEach(item => {
                if (!productSales[item.name]) productSales[item.name] = 0;
                productSales[item.name] += item.qty;
            });
        });

        let totalAccuracy = 0;
        let count = 0;
        predictions.forEach(p => {
            const actualSold = productSales[p.name] || 0;
            const predictedDemand = p.estimatedDemand || 'Medium';
            let predictedScore = 0;
            if (predictedDemand === 'High') predictedScore = 3;
            else if (predictedDemand === 'Medium') predictedScore = 2;
            else predictedScore = 1;

            let actualScore = 0;
            if (actualSold > 20) actualScore = 3;
            else if (actualSold > 5) actualScore = 2;
            else if (actualSold > 0) actualScore = 1;
            else actualScore = 0;

            const diff = Math.abs(predictedScore - actualScore);
            const accuracy = Math.max(0, 1 - (diff / 3));
            totalAccuracy += accuracy;
            count++;
        });

        const overallAccuracy = count > 0 ? (totalAccuracy / count) * 100 : 0;
        const accuracyEl = document.getElementById('kpiAccuracyScore');
        if (accuracyEl) {
            accuracyEl.textContent = overallAccuracy.toFixed(0) + '%';
        }
        return overallAccuracy;
    } catch (err) {
        console.warn('Accuracy calculation failed:', err);
        return null;
    }
}

// ─── Reorder Queue Functions ─────────────────────────────
function loadReorderQueue() {
    try {
        const stored = localStorage.getItem('reorderQueue');
        reorderQueue = stored ? JSON.parse(stored) : [];
    } catch { reorderQueue = []; }
    updateReorderQueueBadge();
}

function saveReorderQueue() {
    localStorage.setItem('reorderQueue', JSON.stringify(reorderQueue));
    updateReorderQueueBadge();
}

function toggleReorderQueueItem(prediction) {
    const index = reorderQueue.findIndex(p => p.predictionId === prediction.predictionId);
    if (index > -1) {
        reorderQueue.splice(index, 1);
        showToast(`Removed "${prediction.name}" from reorder list.`, 'info');
    } else {
        reorderQueue.push(prediction);
        showToast(`Added "${prediction.name}" to reorder list.`, 'success');
    }
    saveReorderQueue();
    renderMarketDashboard();
}

function updateReorderQueueBadge() {
    const badge = document.getElementById('reorderQueueBadge');
    if (!badge) return;
    badge.style.display = reorderQueue.length > 0 ? 'flex' : 'none';
    badge.textContent = reorderQueue.length;
    renderReorderQueueDropdown();
}

function renderReorderQueueDropdown() {
    const list = document.getElementById('reorderQueueList');
    if (!list) return;
    if (!reorderQueue.length) {
        list.innerHTML = `<div class="p-3 text-muted small text-center">No items in reorder queue.</div>`;
        return;
    }
    list.innerHTML = reorderQueue.map(p => `
        <div class="reorder-queue-item" style="display:flex; justify-content:space-between; padding:0.4rem 0.6rem; border-bottom:1px solid var(--line-2); align-items:center;">
            <span style="font-size:0.85rem; font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:140px;">${escapeHtml(p.name)}</span>
            <div style="display:flex; gap:0.3rem; align-items:center;">
                <span class="badge bg-secondary" style="font-size:0.6rem;">${p.estimatedDemand}</span>
                <button class="btn btn-sm btn-outline-danger remove-reorder-item" data-id="${p.predictionId}" style="padding:0.1rem 0.3rem; font-size:0.7rem;"><i class="bi bi-x"></i></button>
            </div>
        </div>
    `).join('');

    list.querySelectorAll('.remove-reorder-item').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const id = btn.dataset.id;
            const item = reorderQueue.find(p => p.predictionId === id);
            if (item) {
                toggleReorderQueueItem(item);
                renderReorderQueueDropdown();
            }
        });
    });
}

// ─── RENDER FUNCTIONS ──────────────────────────────────────
function renderMarketDashboard() {
    const predictions = marketPredictions || [];
    const displayPredictions = showAllPredictions ? predictions : predictions.slice(0, 6);

    document.getElementById('kpiTrendingCount').textContent = predictions.length;
    document.getElementById('kpiSeasonalMatches').textContent = predictions.filter(p => {
        const seasonalCategories = ['Fashion', 'Food', 'Home', 'Sports'];
        return seasonalCategories.includes(p.category);
    }).length;
    const avgMargin = predictions.reduce((sum, p) => sum + (p.suggestedMargin || 0), 0) / (predictions.length || 1);
    document.getElementById('kpiAvgMargin').textContent = avgMargin ? avgMargin.toFixed(0) + '%' : '—';
    const demandScore = predictions.reduce((sum, p) => {
        if (p.estimatedDemand === 'High') return sum + 3;
        if (p.estimatedDemand === 'Medium') return sum + 2;
        return sum + 1;
    }, 0) / (predictions.length || 1);
    document.getElementById('kpiDemandScore').textContent = predictions.length ? demandScore.toFixed(1) + '/3' : '—';

    const toggleBtn = document.getElementById('toggleShowAllPredictions');
    if (toggleBtn) {
        toggleBtn.textContent = showAllPredictions ? 'Show less' : 'Show all';
        toggleBtn.style.display = predictions.length > 6 ? 'inline-flex' : 'none';
    }

    const insightEl = document.getElementById('marketAiInsight');
    if (insightEl) {
        insightEl.textContent = window._lastMarketInsight || 'No insights available. Run research to get started.';
    }

    const grid = document.getElementById('marketTrendsGrid');
    if (!grid) return;
    if (!predictions.length) {
        grid.innerHTML = `<div class="col-12 text-center py-4 text-muted">
            <i class="bi bi-robot fs-2 d-block mb-2"></i>
            No predictions yet. Click "Refresh" to run market research.
        </div>`;
    } else {
        grid.innerHTML = displayPredictions.map((p, idx) => {
            const demandClass = p.estimatedDemand === 'High' ? 'high' : p.estimatedDemand === 'Medium' ? 'medium' : 'steady';
            const marginColor = p.suggestedMargin >= 40 ? 'text-success' : p.suggestedMargin >= 25 ? 'text-warning' : 'text-danger';
            const inQueue = reorderQueue.some(q => q.predictionId === p.predictionId);
            return `
                <div class="col-md-6 col-lg-4">
                    <div class="trend-card">
                        <span class="trend-rank">${idx + 1}</span>
                        <div class="trend-category">${escapeHtml(p.category || 'General')}</div>
                        <div class="trend-name">${escapeHtml(p.name)}</div>
                        <div style="font-size:0.8rem; color:var(--ink-soft);">${escapeHtml(p.reason || '')}</div>
                        <div style="font-size:0.75rem; margin-top:4px;">
                            <span class="trend-demand ${demandClass}">${p.estimatedDemand || 'Medium'} demand</span>
                            <span class="trend-margin ${marginColor}">${p.suggestedMargin || 0}% margin</span>
                            <span class="text-muted">$${p.suggestedPrice?.toFixed(2) || '—'}</span>
                        </div>
                        <div style="font-size:0.7rem; color:var(--ink-soft); margin-top:4px;">
                            <i class="bi bi-calendar-event"></i> ${escapeHtml(p.event || 'Seasonal')}
                        </div>
                        <div style="margin-top:8px;">
                            <button class="btn btn-sm ${inQueue ? 'btn-success' : 'btn-outline-secondary'} add-reorder-btn" data-prediction='${JSON.stringify(p).replace(/'/g, "&#39;")}'>
                                <i class="bi ${inQueue ? 'bi-check' : 'bi-plus'}"></i> ${inQueue ? 'Added' : 'Add to Reorder'}
                            </button>
                        </div>
                    </div>
                </div>
            `;
        }).join('');
    }

    grid.querySelectorAll('.add-reorder-btn').forEach(btn => {
        btn.addEventListener('click', function(e) {
            e.stopPropagation();
            const predData = JSON.parse(this.dataset.prediction);
            toggleReorderQueueItem(predData);
            renderMarketDashboard();
        });
    });

    document.getElementById('predictionCount').textContent = predictions.length;
    document.getElementById('currentSeason').textContent = getSeasonLabel(getCurrentSeason());
    const lastDate = lastResearchDate ? fmtDate(lastResearchDate) : '—';
    document.getElementById('lastResearchDate').textContent = lastDate;

    renderSeasonalTrends();
    renderReorderIntelligence();
    updateReorderQueueBadge();

    if (predictions.length) calculatePredictionAccuracy();
}

function renderSeasonalTrends() {
    const panel = document.getElementById('seasonalTrendsPanel');
    if (!panel) return;
    const season = getCurrentSeason();
    const seasonData = BANGLADESH_SEASONS[season];
    if (!seasonData) {
        panel.innerHTML = `<div class="empty-state"><i class="bi bi-calendar-range"></i> Seasonal data not available.</div>`;
        return;
    }

    const highImpactEvents = (upcomingEvents || [])
        .filter(e => e.impact === 'High')
        .slice(0, 5);

    let eventsHtml = '';
    if (highImpactEvents.length) {
        eventsHtml = `<div style="margin-top:8px; border-top:1px solid var(--line); padding-top:8px;">
            <div style="font-size:0.8rem; font-weight:600; color:var(--ink-soft);">📅 Upcoming events:</div>
            <ul style="margin:4px 0 0; padding-left:1.2rem; font-size:0.8rem;">
                ${highImpactEvents.map(e => `<li><strong>${escapeHtml(e.name)}</strong> ${e.date ? '('.concat(escapeHtml(e.date), ')') : ''}</li>`).join('')}
            </ul>
        </div>`;
    }

    panel.innerHTML = `
        <div style="display:flex; align-items:center; gap:8px; margin-bottom:6px;">
            <span style="font-size:1.8rem;">${seasonData.icon}</span>
            <div>
                <div style="font-weight:700;">${seasonData.label}</div>
                <div style="font-size:0.8rem; color:var(--ink-soft);">${seasonData.tip}</div>
            </div>
        </div>
        <div style="font-size:0.85rem; color:var(--ink-soft); margin-top:4px;">
            ${marketPredictions.length ? `Based on AI analysis, ${marketPredictions.length} trending product ideas align with this season.` : 'Run research to get seasonal product suggestions.'}
        </div>
        ${eventsHtml}
    `;
}

function renderReorderIntelligence() {
    const panel = document.getElementById('reorderIntelligencePanel');
    if (!panel) return;
    const storeData = buildStoreDataSummary();
    const lowStock = storeData.lowStockItems;
    if (!lowStock.length) {
        panel.innerHTML = `<div class="empty-state"><i class="bi bi-box-seam"></i> No low-stock items. Your inventory looks healthy.</div>`;
        return;
    }
    const suggestions = lowStock.map(item => {
        const pred = marketPredictions.find(p => p.name.toLowerCase().includes(item.name.toLowerCase()));
        const suggestedQty = Math.max(item.stock * 2, 10);
        const reason = pred ? `Trending: ${pred.reason}` : 'Low stock, reorder soon.';
        return { ...item, suggestedQty, reason };
    });
    panel.innerHTML = suggestions.map(s => `
        <div class="reorder-suggestion-card">
            <div style="display:flex; justify-content:space-between; align-items:center;">
                <div><strong>${escapeHtml(s.name)}</strong> <span class="badge bg-danger" style="font-size:0.7rem;">${s.stock} left</span></div>
                <div class="suggested-qty">→ ${s.suggestedQty} units</div>
            </div>
            <div class="suggestion-reason">${escapeHtml(s.reason)}</div>
        </div>
    `).join('');
}

function updateMarketStatus(message, type = 'info') {
    const badge = document.getElementById('marketStatusBadge');
    if (!badge) return;
    badge.textContent = message;
    badge.className = `badge bg-${type === 'success' ? 'success' : type === 'warning' ? 'warning' : type === 'danger' ? 'danger' : 'secondary'}`;
    if (type === 'success') badge.innerHTML = `<i class="bi bi-check-circle me-1"></i> ${message}`;
    else if (type === 'danger') badge.innerHTML = `<i class="bi bi-exclamation-triangle me-1"></i> ${message}`;
    else if (type === 'warning') badge.innerHTML = `<i class="bi bi-clock-history me-1"></i> ${message}`;
    else badge.innerHTML = `<i class="bi bi-arrow-repeat me-1"></i> ${message}`;
}

// ─── Chat UI ──────────────────────────────────────────────
function initChatUI() {
    const input = document.getElementById('user-input');
    const sendBtn = document.getElementById('send-btn');
    const chatBox = document.getElementById('chat-box');

    if (!input || !sendBtn) return;

    const appendMessage = (role, text, grounding = null) => {
        const msgDiv = document.createElement('div');
        msgDiv.className = `message ${role}`;
        let contentHtml = `<strong>${role === 'user' ? 'Manager' : 'AI Analysis'}:</strong> <span class="content">${text}</span>`;

        if (role === 'ai' && grounding) {
            const chunks = grounding.groundingChunks || [];
            const webChunks = chunks.filter(c => c.web);
            if (webChunks.length) {
                contentHtml += `<div class="citations" style="margin-top:6px;font-size:0.75rem;color:var(--ink-soft);">
                    <strong>🔗 Sources:</strong> `;
                webChunks.forEach((chunk, idx) => {
                    const web = chunk.web;
                    const uri = web.uri || '#';
                    const title = web.title || `Source ${idx+1}`;
                    contentHtml += `<a href="${uri}" target="_blank" rel="noopener" style="margin-right:8px;">[${idx+1}] ${title}</a>`;
                });
                contentHtml += `</div>`;
            }
        }
        msgDiv.innerHTML = contentHtml;
        chatBox.appendChild(msgDiv);
        chatBox.scrollTop = chatBox.scrollHeight;
    };

    sendBtn.addEventListener('click', async () => {
        const text = input.value.trim();
        if (!text) return;
        appendMessage('user', text);
        input.value = '';
        sendBtn.disabled = true;

        const placeholder = document.createElement('div');
        placeholder.className = 'message ai';
        placeholder.innerHTML = `<strong>AI Analysis:</strong> <span class="content"><em>Thinking...</em></span>`;
        chatBox.appendChild(placeholder);
        const contentSpan = placeholder.querySelector('.content');

        try {
            const result = await sendChatMessage(text);
            contentSpan.innerHTML = result.text.replace(/\n/g, '<br/>');
            if (result.grounding) {
                const chunks = result.grounding.groundingChunks || [];
                const webChunks = chunks.filter(c => c.web);
                if (webChunks.length) {
                    let citHtml = `<div class="citations" style="margin-top:6px;font-size:0.75rem;color:var(--ink-soft);">
                        <strong>🔗 Sources:</strong> `;
                    webChunks.forEach((chunk, idx) => {
                        const web = chunk.web;
                        const uri = web.uri || '#';
                        const title = web.title || `Source ${idx+1}`;
                        citHtml += `<a href="${uri}" target="_blank" rel="noopener" style="margin-right:8px;">[${idx+1}] ${title}</a>`;
                    });
                    citHtml += `</div>`;
                    contentSpan.insertAdjacentHTML('afterend', citHtml);
                }
            }
        } catch (err) {
            contentSpan.innerHTML = `<span style="color:red;">Error: ${err.message}</span>`;
        } finally {
            sendBtn.disabled = false;
            chatBox.scrollTop = chatBox.scrollHeight;
        }
    });

    input.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') sendBtn.click();
    });
}

// ─── Chat function ────────────────────────────────────────
let useWebSearch = true;

async function sendChatMessage(userMessage) {
    try {
        const apiKey = getGeminiApiKey();
        if (!apiKey) {
            return { text: '⚠️ No Gemini API key found. Please set it in System Settings.', grounding: null };
        }

        const toggle = document.getElementById('webSearchToggle');
        if (toggle) useWebSearch = toggle.checked;

        const storeData = buildStoreDataSummary();
        const eventsSummary = upcomingEvents.map(e => `${e.name} (${e.date}) - ${e.impact} impact`).join('; ');
        const context = `
**Current Store Data (Bangladesh, ${storeData.seasonLabel})**:
- Total products: ${storeData.productCount}
- Total sales: ${storeData.totalSales} | Revenue: $${storeData.totalRevenue.toFixed(2)}
- Total stock value: $${storeData.totalStockValue.toFixed(2)}
- Top selling items: ${storeData.topProducts.map(p => `${p.name} (${p.qty} sold)`).join(', ')}
- Low stock items: ${storeData.lowStockItems.length ? storeData.lowStockItems.map(p => `${p.name} (${p.stock} left)`).join(', ') : 'None'}

**Upcoming Events (${eventsSummary || 'None'})**:

User question: ${userMessage}
`;

        let result;
        if (useWebSearch) {
            result = await callGeminiWithGrounding(context, apiKey);
        } else {
            const model = await getAIModel();
            const generated = await model.generateContent(context);
            const response = await generated.response;
            result = { text: response.text(), grounding: null, usageMetadata: response.usageMetadata || null };
        }
        const usage = window.PlanLimits ? PlanLimits.recordAIUsage(result.usageMetadata, Math.ceil((context.length + result.text.length) / 4)) : null;
        if (usage) result.text += "\n\n[Session usage: " + usage.used + "/" + usage.limit + " tokens]";
        return result;
    } catch (err) {
        console.error('Chat error:', err);
        return { text: `Error: ${err.message}`, grounding: null };
    }
}

// ─── Auto‑research (once per day) ──────────────────────────
function runAutoResearchIfNeeded() {
    const lastAuto = localStorage.getItem('lastAutoResearchDate');
    const today = new Date().toISOString().split('T')[0];

    if (lastAuto && lastAuto.startsWith(today)) {
        console.log('✅ Auto‑research already done today.');
        return;
    }

    console.log('🚀 Running daily auto‑research...');
    runMarketResearch(false); // non‑forced, uses cached raw data if available
}

// ─── Module initialisation ────────────────────────────────
function initMarketModule() {
    // Prevent duplicate initialisation
    if (marketInitialized) return;

    // Wait for products data to load from Firestore
    if (!state.products || state.products.length === 0) {
        console.log('⏳ Market module waiting for product data...');
        setTimeout(initMarketModule, 500);
        return;
    }

    // Now data is ready
    marketInitialized = true;
    console.log('✅ Market module initialised');

    // Load cached data from Firestore
    loadCachedData().then(() => {
        // Attach UI events
        initChatUI();
        loadReorderQueue();

      // ─── Show All toggle (direct listener) ──
const toggleBtn = document.getElementById('toggleShowAllPredictions');
if (toggleBtn) {
    toggleBtn.addEventListener('click', function() {
        showAllPredictions = !showAllPredictions;
        renderMarketDashboard();
    });
}

        // ─── Refresh button ──
        const refreshBtn = document.getElementById('refreshMarketBtn');
        if (refreshBtn) {
            refreshBtn.addEventListener('click', async () => {
                if (isResearching) {
                    showToast('Research already in progress...', 'warning');
                    return;
                }
                if (!hasRole('admin') && !hasRole('manager')) {
                    showToast('You need admin or manager permissions.', 'error');
                    return;
                }
                await runMarketResearch(true); // force refresh
            });
        }

        // ─── Reorder queue badge click ──
        const badge = document.getElementById('reorderQueueBadge');
        if (badge) {
            badge.addEventListener('click', () => {
                const dropdown = document.getElementById('reorderQueueDropdown');
                if (dropdown) {
                    const bsDropdown = bootstrap.Dropdown.getOrCreateInstance(dropdown);
                    bsDropdown.toggle();
                }
            });
        }

        // ─── Run auto‑research if not done today ──
        runAutoResearchIfNeeded();
    });
}

// ─── Load cached data from Firestore ──────────────────────
async function loadCachedData() {
    try {
        const settingsSnap = await db.collection('settings').doc('shop').get();
        if (settingsSnap.exists) {
            const data = settingsSnap.data();
            if (data.marketPredictions && data.marketPredictions.length) {
                marketPredictions = data.marketPredictions;
                lastResearchDate = data.marketPredictionsDate?.toDate?.() || new Date();
                window._lastMarketInsight = data.marketInsight || '';
                upcomingEvents = data.upcomingEvents || [];
                state.upcomingEvents = upcomingEvents;
                renderMarketDashboard();
                updateMarketStatus(`📦 Loaded cached data (${fmtDate(lastResearchDate)})`, 'info');
                return true;
            }
        }
        return false;
    } catch (err) {
        console.warn('Failed to load cached market data:', err);
        return false;
    }
}

// ─── Expose for debugging ────────────────────────────────
window.__market = {
    runMarketResearch,
    renderMarketDashboard,
    sendChatMessage,
    marketPredictions: () => marketPredictions,
    toggleReorderQueueItem,
    reorderQueue: () => reorderQueue,
    initMarketModule,
};

// ============================================================
// NO AUTO‑INIT HERE — will be called from app.js after data loads
// ============================================================