// ============================================================
// MARKET RESEARCH — two‑step pipeline (raw fetch + Firebase AI)
// ============================================================

let marketPredictions = [];
let lastResearchDate = null;
let isResearching = false;
let chatSession = null;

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
        model: "gemini-3-flash-preview",   // analysis only – no search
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
    const model = 'gemini-2.5-flash';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
    const requestBody = {
        contents: [{ parts: [{ text: prompt }] }],
        tools: [{ googleSearch: {} }]
    };

    const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestBody)
    });

    const data = await response.json();
    if (!response.ok) {
        if (data.error?.message?.includes('no longer available') || data.error?.code === 404) {
            console.warn('gemini-2.5-flash not available, falling back to gemini-1.5-flash');
            const fallbackUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${apiKey}`;
            const fallbackResponse = await fetch(fallbackUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(requestBody)
            });
            const fallbackData = await fallbackResponse.json();
            if (!fallbackResponse.ok) throw new Error(fallbackData.error?.message || 'Fallback API error');
            const fallbackCandidate = fallbackData.candidates?.[0];
            if (!fallbackCandidate) throw new Error('No candidate returned from fallback');
            return {
                text: fallbackCandidate.content?.parts?.[0]?.text || 'No text returned.',
                grounding: fallbackCandidate.groundingMetadata || null
            };
        }
        throw new Error(data.error?.message || 'Gemini API error');
    }
    const candidate = data.candidates?.[0];
    if (!candidate) throw new Error('No candidate returned');
    const text = candidate.content?.parts?.[0]?.text || 'No text returned.';
    const grounding = candidate.groundingMetadata || null;
    return { text, grounding };
}

// ─── Fetch raw market data (web search) and store in Firestore ──
async function fetchAndStoreRawMarketData(apiKey, forceRefresh = false) {
    const today = new Date().toISOString().split('T')[0]; // YYYY-MM-DD

    // Check if we already have raw data for today
    if (!forceRefresh) {
        const existing = await db.collection('marketRawData')
            .where('date', '==', today)
            .limit(1)
            .get();
        if (!existing.empty) {
            const doc = existing.docs[0];
            return doc.data().rawText;
        }
    }

    const season = getCurrentSeason();
    const seasonLabel = getSeasonLabel(season);

    const prompt = `
You are a market intelligence agent. Today's date (Bangladesh): ${new Date().toLocaleDateString('en-US', { timeZone: 'Asia/Dhaka' })}.
Current season: ${seasonLabel} (${season}).

**Your task:**
Fetch the latest, real‑time market trends for Bangladesh. Include:
- What products are currently trending on social media (Facebook, TikTok) in Bangladesh.
- Upcoming festivals, holidays, or events in the next 30 days that influence consumer behaviour.
- Any local news or economic factors affecting retail.
- Any popular product categories that are gaining traction.

Provide only the raw, unfiltered information – a comprehensive list of trends, events, and insights.
Do NOT format as JSON; just give a clear, detailed text summary.
`;

    const result = await callGeminiWithGrounding(prompt, apiKey);
    const rawText = result.text;

    // Store in Firestore
    await db.collection('marketRawData').add({
        date: today,
        rawText: rawText,
        timestamp: firebase.firestore.FieldValue.serverTimestamp(),
    });

    // Cleanup old raw data (older than 7 days)
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - 7);
    const oldData = await db.collection('marketRawData')
        .where('timestamp', '<', cutoff)
        .get();
    const batch = db.batch();
    oldData.docs.forEach(doc => batch.delete(doc.ref));
    if (oldData.size > 0) await batch.commit();

    return rawText;
}

// ─── Run market research with the two‑step pipeline ──────
async function runMarketResearch(forceRefresh = false) {
    if (isResearching) return;
    isResearching = true;
    updateMarketStatus('🔍 Fetching latest market trends...', 'info');

    try {
        const apiKey = getGeminiApiKey();
        if (!apiKey) {
            throw new Error('Gemini API key missing. Please set it in System Settings.');
        }

        // ─── Step 1: Get raw market data (cached daily) ───
        let rawTrends;
        try {
            rawTrends = await fetchAndStoreRawMarketData(apiKey, forceRefresh);
        } catch (err) {
            console.warn('Raw data fetch failed:', err);
            // If we have old raw data, try to use it anyway
            const today = new Date().toISOString().split('T')[0];
            const existing = await db.collection('marketRawData')
                .where('date', '==', today)
                .limit(1)
                .get();
            if (!existing.empty) {
                rawTrends = existing.docs[0].data().rawText;
                updateMarketStatus('⚠️ Using cached raw data (fetch failed)', 'warning');
            } else {
                throw new Error('No raw data available and fetch failed: ' + err.message);
            }
        }

        // ─── Step 2: Use Firebase AI model to analyse raw data + internal data ───
        updateMarketStatus('🧠 Analysing trends with internal data...', 'info');

        const storeData = buildStoreDataSummary();
        const season = getCurrentSeason();
        const seasonLabel = getSeasonLabel(season);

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

**Latest Raw Market Trends (from web search):**
${rawTrends}

**Your Task:**
Based on the above raw trends AND your internal store data, generate:
1. A brief market insight summary (1-2 sentences) about the current retail landscape in Bangladesh.
2. A list of 3-5 top trending topics in Bangladesh right now.
3. 5-8 specific product recommendations for the store.
   Each recommendation must include:
   - name: specific product name
   - category: e.g., Fashion, Electronics, Food, Home, Health, Sports
   - reason: why this product is trending now
   - event: the event/trend driving demand
   - estimatedDemand: "High"/"Medium"/"Low"
   - suggestedMargin: number between 20-60 (profit margin %)
   - suggestedPrice: estimated retail price in USD

Return ONLY valid JSON in this exact structure:
{
  "insight": "Brief market insight summary...",
  "trendingTopics": ["Topic 1", "Topic 2", "Topic 3"],
  "season": "${season}",
  "predictions": [
    {
      "name": "Product Name",
      "category": "Category",
      "reason": "Why this trend is happening now",
      "event": "The event/trend driving demand",
      "estimatedDemand": "High/Medium/Low",
      "suggestedMargin": 45,
      "suggestedPrice": 25.99
    }
  ]
}
`;

        // Use the Firebase AI model (Gemini 3 Flash Preview)
        const model = await getAIModel();
        const result = await model.generateContent(analysisPrompt);
        const response = await result.response;
        let text = response.text();

        // Clean JSON
        text = text.replace(/```json/g, '').replace(/```/g, '').trim();
        const parsed = JSON.parse(text);

        // Save predictions to settings
        const settingsRef = db.collection('settings').doc('shop');
        const payload = {
            marketPredictions: parsed.predictions || [],
            marketPredictionsDate: firebase.firestore.FieldValue.serverTimestamp(),
            marketInsight: parsed.insight || 'Market analysis complete.',
            marketTrendingTopics: parsed.trendingTopics || [],
            marketSeason: parsed.season || season,
        };

        await settingsRef.set(payload, { merge: true });

        marketPredictions = payload.marketPredictions;
        lastResearchDate = new Date();
        window._lastMarketInsight = payload.marketInsight;
        renderMarketDashboard();
        updateMarketStatus(`✅ Research complete (${fmtDate(lastResearchDate)})`, 'success');
        showToast(`Market research updated — ${payload.marketPredictions.length} new predictions.`, 'success');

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
                    renderMarketDashboard();
                    updateMarketStatus(`📦 Using cached data (${fmtDate(lastResearchDate)})`, 'warning');
                }
            }
        } catch (_) { /* ignore */ }
    } finally {
        isResearching = false;
    }
}

// ─── Check and run daily research ──────────────────────────
async function checkAndRunDailyResearch(force = false) {
    if (isResearching) return;
    try {
        const settingsSnap = await db.collection('settings').doc('shop').get();
        if (settingsSnap.exists) {
            const data = settingsSnap.data();
            const today = new Date().toISOString().split('T')[0];
            const storedDate = data.marketPredictionsDate?.toDate?.() || new Date(0);
            const storedDateStr = storedDate.toISOString().split('T')[0];

            if (storedDateStr === today && !force) {
                marketPredictions = data.marketPredictions || [];
                lastResearchDate = storedDate;
                window._lastMarketInsight = data.marketInsight || '';
                renderMarketDashboard();
                updateMarketStatus(`✅ Research loaded (${fmtDate(lastResearchDate)})`, 'success');
                return;
            }
        }
        await runMarketResearch(force);
    } catch (err) {
        console.error('checkAndRunDailyResearch error:', err);
        updateMarketStatus('⚠️ Research failed: ' + err.message, 'danger');
    }
}

// ─── Chat function (unchanged – uses toggle) ────────────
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
        const context = `
**Current Store Data (Bangladesh, ${storeData.seasonLabel})**:
- Total products: ${storeData.productCount}
- Total sales: ${storeData.totalSales} | Revenue: $${storeData.totalRevenue.toFixed(2)}
- Total stock value: $${storeData.totalStockValue.toFixed(2)}
- Top selling items: ${storeData.topProducts.map(p => `${p.name} (${p.qty} sold)`).join(', ')}
- Low stock items: ${storeData.lowStockItems.length ? storeData.lowStockItems.map(p => `${p.name} (${p.stock} left)`).join(', ') : 'None'}

User question: ${userMessage}
`;

        if (useWebSearch) {
            // Use REST API with Google Search
            return await callGeminiWithGrounding(context, apiKey);
        } else {
            // Use Firebase AI model (no search)
            const model = await getAIModel();
            const result = await model.generateContent(context);
            const response = await result.response;
            const text = response.text();
            return { text, grounding: null };
        }
    } catch (err) {
        console.error('Chat error:', err);
        return { text: `Error: ${err.message}`, grounding: null };
    }
}

// ─── RENDER FUNCTIONS (unchanged) ────────────────────────
function renderMarketDashboard() {
    const predictions = marketPredictions || [];
    document.getElementById('kpiTrendingCount').textContent = predictions.length;
    document.getElementById('kpiSeasonalMatches').textContent = predictions.filter(p => {
        const season = getCurrentSeason();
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
        grid.innerHTML = predictions.map((p, idx) => {
            const demandClass = p.estimatedDemand === 'High' ? 'high' : p.estimatedDemand === 'Medium' ? 'medium' : 'steady';
            const marginColor = p.suggestedMargin >= 40 ? 'text-success' : p.suggestedMargin >= 25 ? 'text-warning' : 'text-danger';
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
                    </div>
                </div>
            `;
        }).join('');
    }

    document.getElementById('predictionCount').textContent = predictions.length;
    document.getElementById('currentSeason').textContent = getSeasonLabel(getCurrentSeason());
    const lastDate = lastResearchDate ? fmtDate(lastResearchDate) : '—';
    document.getElementById('lastResearchDate').textContent = lastDate;

    renderSeasonalTrends();
    renderReorderIntelligence();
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

// ─── Chat UI ─────────────────────────────────────────────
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

// ─── Module initialisation ──────────────────────────────
function initMarketModule() {
    initChatUI();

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
            await checkAndRunDailyResearch(true);
        });
    }

    let marketInitialized = false;
    const originalSwitchView = window.switchView;
    if (originalSwitchView) {
        window.switchView = function(view) {
            originalSwitchView(view);
            if (view === 'market' && !marketInitialized) {
                marketInitialized = true;
                setTimeout(async () => {
                    await checkAndRunDailyResearch(false);
                }, 500);
            }
        };
    }

    const marketView = document.getElementById('view-market');
    if (marketView && marketView.classList.contains('active')) {
        setTimeout(async () => {
            await checkAndRunDailyResearch(false);
        }, 800);
    }
}

// ─── Expose for debugging ────────────────────────────────
window.__market = {
    checkAndRunDailyResearch,
    runMarketResearch,
    renderMarketDashboard,
    sendChatMessage,
    marketPredictions: () => marketPredictions,
};

// ─── Auto‑init ────────────────────────────────────────────
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initMarketModule);
} else {
    initMarketModule();
}
        // This patch overrides switchView to include the "about" view
        document.addEventListener('DOMContentLoaded', function() {
            // If switchView is already defined, we override it.
            // If not, we define a fallback.
            if (typeof switchView === 'function') {
                const original = switchView;
                window.switchView = function(view) {
                    // Call the original logic
                    original(view);
                    // Ensure the title is set for "about"
                    if (view === 'about') {
                        document.getElementById('pageTitle').textContent = 'About / Contact';
                    }
                    // The original should have already toggled active classes,
                    // but if it didn't, we force it.
                    const target = document.getElementById('view-' + view);
                    if (target) {
                        // If the original didn't add active, we add it
                        if (!target.classList.contains('active')) {
                            document.querySelectorAll('.app-view').forEach(v => v.classList.remove('active'));
                            target.classList.add('active');
                        }
                    }
                };
            } else {
                // Fallback definition (should not happen, but just in case)
                window.switchView = function(view) {
                    document.querySelectorAll('.app-view').forEach(v => v.classList.remove('active'));
                    const target = document.getElementById('view-' + view);
                    if (target) target.classList.add('active');
                    const titles = {
                        dashboard: 'Dashboard',
                        pos: 'Checkout / POS',
                        products: 'Products',
                        stocklogs: 'Stock In / Out',
                        sales: 'Sales Ledger',
                        customers: 'Customers',
                        suppliers: 'Suppliers',
                        expiry: 'Expiry Alerts',
                        market: 'Market Research',
                        reports: 'Reports',
                        notes: 'Notes',
                        users: 'User Management',
                        settings: 'System Settings',
                        activity: 'Activity Log',
                        about: 'About / Contact'
                    };
                    document.getElementById('pageTitle').textContent = titles[view] || view;
                    if (typeof applyRoleVisibility === 'function') applyRoleVisibility(state?.currentUser?.role);
                };
            }
        });
    