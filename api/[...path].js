import { initializeApp, cert, getApps } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { unwrapWebhook } from "@whop/sdk/helpers";

const PLAN_LIMITS = Object.freeze({
  free: { aiTokensPerDay: 2000, aiRequestsPerDay: 5 },
  starter: { aiTokensPerDay: 5000, aiRequestsPerDay: 20 },
  professional: { aiTokensPerDay: 10000, aiRequestsPerDay: 50 },
  business: { aiTokensPerDay: 20000, aiRequestsPerDay: 100 },
});

function adminServices() {
  if (!process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON is not configured");
  }
  if (!getApps().length) {
    const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
    initializeApp({ credential: cert(serviceAccount), projectId: serviceAccount.project_id || "notes-d5824" });
  }
  return { auth: getAuth(), db: getFirestore() };
}

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(body));
}

async function readRawBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  return Buffer.concat(chunks).toString("utf8");
}

async function requireUser(req) {
  const header = req.headers.authorization || "";
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    const error = new Error("A Firebase ID token is required.");
    error.status = 401;
    throw error;
  }
  const { auth, db } = adminServices();
  const decoded = await auth.verifyIdToken(match[1], true);
  const userRef = db.collection("users").doc(decoded.uid);
  const userSnap = await userRef.get();
  if (!userSnap.exists) {
    const error = new Error("User profile not found.");
    error.status = 403;
    throw error;
  }
  return { uid: decoded.uid, claims: decoded, profile: userSnap.data(), db };
}

function currentPlan(claims) {
  // Firebase custom claims can only be assigned by a trusted Admin SDK process.
  // Never trust a plan field supplied by the browser or an editable profile doc.
  if (claims.billing_status !== "active" || claims.billing_source !== "whop") return "free";
  const plan = String(claims.billing_plan || "free").toLowerCase();
  return Object.hasOwn(PLAN_LIMITS, plan) ? plan : "free";
}

async function handleAi(req, res) {
  if (req.method !== "POST") return send(res, 405, { error: "Method not allowed." });
  if (!process.env.GEMINI_API_KEY) return send(res, 503, { error: "Server AI is not configured yet." });

  const { uid, claims, db } = await requireUser(req);
  const body = req.body && typeof req.body === "object" ? req.body : JSON.parse(await readRawBody(req));
  const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
  const useWebSearch = body.useWebSearch === true;
  if (!prompt || prompt.length > 30000) return send(res, 400, { error: "Prompt is required and must be 30,000 characters or fewer." });

  const plan = currentPlan(claims);
  const limits = PLAN_LIMITS[plan];
  const dateKey = new Date().toISOString().slice(0, 10);
  const usageRef = db.collection("aiUsage").doc(uid + "_" + dateKey);
  const reservedTokens = Math.ceil(prompt.length / 4) + 1024;

  await db.runTransaction(async tx => {
    const snap = await tx.get(usageRef);
    const usage = snap.exists ? snap.data() : { tokens: 0, requests: 0, reservedTokens: 0 };
    const totalTokens = Number(usage.tokens || 0) + Number(usage.reservedTokens || 0);
    if (Number(usage.requests || 0) >= limits.aiRequestsPerDay || totalTokens + reservedTokens > limits.aiTokensPerDay) {
      const error = new Error("Daily AI usage limit reached for the " + plan + " plan.");
      error.status = 429;
      throw error;
    }
    tx.set(usageRef, {
      date: dateKey,
      uid,
      plan,
      requests: FieldValue.increment(1),
      reservedTokens: FieldValue.increment(reservedTokens),
      updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
  });

  try {
    const requestBody = {
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { maxOutputTokens: 1024 },
      ...(useWebSearch ? { tools: [{ googleSearch: {} }] } : {}),
    };
    const response = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=" + encodeURIComponent(process.env.GEMINI_API_KEY), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(requestBody),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error?.message || "AI provider request failed.");
    const candidate = data.candidates?.[0];
    if (!candidate) throw new Error("AI provider returned no response.");
    const usage = data.usageMetadata || {};
    const actualTokens = Number(usage.totalTokenCount || (Number(usage.promptTokenCount || 0) + Number(usage.candidatesTokenCount || 0)) || reservedTokens);

    await db.runTransaction(async tx => {
      const snap = await tx.get(usageRef);
      const previous = snap.exists ? snap.data() : {};
      tx.set(usageRef, {
        tokens: Math.max(0, Number(previous.tokens || 0) + actualTokens),
        reservedTokens: Math.max(0, Number(previous.reservedTokens || 0) - reservedTokens),
        updatedAt: FieldValue.serverTimestamp(),
      }, { merge: true });
    });

    return send(res, 200, {
      text: candidate.content?.parts?.map(part => part.text || "").join("\n") || "No text returned.",
      grounding: candidate.groundingMetadata || null,
      usageMetadata: usage,
      plan,
    });
  } catch (error) {
    await db.runTransaction(async tx => {
      const snap = await tx.get(usageRef);
      if (!snap.exists) return;
      tx.set(usageRef, {
        requests: Math.max(0, Number(snap.data().requests || 1) - 1),
        reservedTokens: Math.max(0, Number(snap.data().reservedTokens || 0) - reservedTokens),
        updatedAt: FieldValue.serverTimestamp(),
      }, { merge: true });
    }).catch(() => {});
    throw error;
  }
}

async function handleWhopWebhook(req, res) {
  if (req.method !== "POST") return send(res, 405, { error: "Method not allowed." });
  if (!process.env.WHOP_WEBHOOK_SECRET) return send(res, 503, { error: "Whop webhook is not configured." });

  const rawBody = await readRawBody(req);
  let event;
  try {
    event = unwrapWebhook(rawBody, {
      headers: Object.fromEntries(Object.entries(req.headers).map(([key, value]) => [key, Array.isArray(value) ? value.join(",") : String(value || "")])),
      key: process.env.WHOP_WEBHOOK_SECRET,
    });
  } catch {
    return send(res, 401, { error: "Invalid Whop webhook signature." });
  }

  if (!event || typeof event.id !== "string" || typeof event.type !== "string") {
    return send(res, 400, { error: "Webhook event is missing its id or type." });
  }

  const { db } = adminServices();
  const eventRef = db.collection("whopWebhookInbox").doc(event.id);
  try {
    await eventRef.create({
      eventId: event.id,
      eventType: event.type,
      entityId: typeof event.data?.id === "string" ? event.data.id : null,
      status: "received",
      receivedAt: FieldValue.serverTimestamp(),
    });
  } catch (error) {
    if (error.code === 6 || error.code === "already-exists") return send(res, 200, { received: true, duplicate: true });
    throw error;
  }

  // Deliberately do not grant paid access from an unverified or unmapped event.
  // Plan activation requires a configured Whop product/variant-to-plan mapping
  // and a server-side membership lookup before writing users/{uid}.billing.
  return send(res, 202, { received: true, processed: false, reason: "subscription_mapping_required" });
}

export default async function handler(req, res) {
  try {
    const path = new URL(req.url, "https://internal.invalid").pathname.replace(/\/+$/, "");
    if (req.method === "GET" && path === "/api/health") {
      return send(res, 200, {
        ok: true,
        firebaseConfigured: Boolean(process.env.FIREBASE_SERVICE_ACCOUNT_JSON),
        aiConfigured: Boolean(process.env.GEMINI_API_KEY),
        whopWebhookConfigured: Boolean(process.env.WHOP_WEBHOOK_SECRET),
      });
    }
    if (path === "/api/ai/generate") return await handleAi(req, res);
    if (path === "/api/webhooks/whop") return await handleWhopWebhook(req, res);
    return send(res, 404, { error: "Route not found." });
  } catch (error) {
    const status = Number(error.status) || 500;
    if (status >= 500) console.error("[api]", error.message);
    return send(res, status, { error: status >= 500 ? "Server request failed." : error.message });
  }
}

export const config = { api: { bodyParser: false } };
