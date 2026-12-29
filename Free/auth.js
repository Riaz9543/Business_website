// ============================================================
// AUTHENTICATION
// ============================================================
document.getElementById("loginForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = document.getElementById("loginEmail").value.trim();
    const password = document.getElementById("loginPassword").value;
    const errEl = document.getElementById("loginError");
    errEl.style.display = "none";
    const btn = document.getElementById("loginBtn");
    btn.disabled = true;
    btn.textContent = "Signing in…";
    try {
        await auth.signInWithEmailAndPassword(email, password);
    } catch (err) {
        errEl.textContent = friendlyAuthError(err);
        errEl.style.display = "block";
    } finally {
        btn.disabled = false;
        btn.textContent = "Sign in";
    }
});

document.getElementById("logoutBtn").addEventListener("click", async (e) => {
    e.preventDefault();
    await auth.signOut();
});

// Auth state listener
auth.onAuthStateChanged(async (user) => {
    cleanupListeners();
    if (!user) {
        state.currentUser = null;
        document.getElementById("authScreen").style.display = "flex";
        document.getElementById("appShell").style.display = "none";
        return;
    }
    toggleLoading(true, "Loading your profile…");
    try {
        const profileSnap = await db.collection("users").doc(user.uid).get();
        if (!profileSnap.exists) {
            await auth.signOut();
            showToast("Your account has no profile record. Contact an admin.", "error");
            toggleLoading(false);
            return;
        }
        const profile = profileSnap.data();
        state.currentUser = {
            uid: user.uid,
            name: profile.name || user.email,
            email: user.email,
            role: profile.role || "staff",
            plan: profile.plan || "free",
        };
        document.getElementById("authScreen").style.display = "none";
        document.getElementById("appShell").style.display = "block";
        applyRoleVisibility(state.currentUser.role);
        hydrateUserChrome();
        attachRealtimeListeners();
        switchView("dashboard");
    } catch (err) {
        console.error(err);
        showToast("Could not load your profile: " + err.message, "error");
    } finally { toggleLoading(false); }
});