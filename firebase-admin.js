import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import { getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signInWithRedirect, signOut } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import { getFirestore, doc, getDoc, setDoc } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";
import { firebaseConfig, ownerEmail } from "./firebase-config.js";

const configured = firebaseConfig.apiKey !== "YOUR_API_KEY" &&
  firebaseConfig.projectId !== "YOUR_PROJECT_ID" &&
  firebaseConfig.authDomain !== "YOUR_PROJECT_ID.firebaseapp.com" &&
  firebaseConfig.appId !== "YOUR_APP_ID" && ownerEmail !== "YOUR_GOOGLE_EMAIL";
const announce = message => window.portfolioCMS?.notify(message);
let isOwner = false;
let pendingState = null;
let saving = false;

async function loadFallback() {
  try {
    const response = await fetch("./site-data.json", { cache: "no-cache" });
    if (response.ok) {
      const state = await response.json();
      if (state && typeof state === "object") window.portfolioCMS?.setState(state);
    }
  } catch (_) { /* Keep the built-in content when no fallback file exists. */ }
}

if (!configured) {
  await loadFallback();
  window.firebaseAdmin = {
    signIn: () => announce("أكمل إعداد Firebase وبيانات الموقع في firebase-config.js لتفعيل لوحة الإدارة.")
  };
} else {
  const app = initializeApp(firebaseConfig);
  const auth = getAuth(app);
  const db = getFirestore(app);
  const contentRef = doc(db, "site", "content");

  window.firebaseAdmin = {
    async signIn() {
      try { await signInWithPopup(auth, new GoogleAuthProvider()); }
      catch (error) {
        if (error.code === "auth/popup-blocked" || error.code === "auth/cancelled-popup-request") {
          try { await signInWithRedirect(auth, new GoogleAuthProvider()); return; } catch (_) {}
        }
        console.error("Google sign-in failed", error);
        announce("تعذر تسجيل الدخول. تأكد من تفعيل Google وإضافة نطاق الموقع ضمن النطاقات المسموحة.");
      }
    },
    async signOut() { await signOut(auth); }
  };

  onAuthStateChanged(auth, async user => {
    isOwner = Boolean(user && user.emailVerified && user.email?.toLowerCase() === ownerEmail.toLowerCase());
    if (user && !isOwner) {
      announce("هذا الحساب غير مسموح له بإدارة الموقع.");
      await signOut(auth);
      return;
    }
    if (isOwner) window.portfolioCMS?.authorize();
  });

  try {
    const snapshot = await getDoc(contentRef);
    if (snapshot.exists()) window.portfolioCMS?.setState(snapshot.data());
    else await loadFallback();
  } catch (error) {
    console.error("Firestore content load failed", error);
    await loadFallback();
  }

  window.addEventListener("portfolio:state-changed", event => {
    if (!isOwner) return;
    pendingState = event.detail;
    if (saving) return;
    saving = true;
    void (async () => {
      try {
        while (pendingState && isOwner) {
          const state = pendingState;
          pendingState = null;
          const bytes = new TextEncoder().encode(JSON.stringify(state)).length;
          if (bytes > 900_000) {
            announce("حجم البيانات كبير للحفظ. استخدم رابط صورة بدل رفع صورة كبيرة.");
            continue;
          }
          await setDoc(contentRef, state);
          announce("تم حفظ التعديلات على الموقع.");
        }
      } catch (error) {
        console.error("Firestore save failed", error);
        announce("لم يتم الحفظ. راجع قواعد Firestore واتصال الإنترنت.");
      } finally { saving = false; }
    })();
  });
}
