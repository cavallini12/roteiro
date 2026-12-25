/* =========================================================
   VOYA IG CLIPBOARD v24.0.0 — Detecção de Reels (estilo Pix)
   - Ao voltar para o Voya após copiar um link do Instagram,
     o Concierge exibe um popup flutuante para salvar em 1 toque
   - Também suporta Web Share Target no Android (Compartilhar → Voya)
   - Nunca repete o popup para links já salvos ou dispensados
   - Respeita privacidade de iOS/Safari (sem popups intrusivos de OS)
   ========================================================= */

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

const IG_ANY_RE = /https?:\/\/(?:www\.|m\.)?instagram\.com\/(?:(?:reel|reels|p|tv)\/[\w-]+|share\/(?:reel\/|p\/)?[\w-]+)/i;
const DISMISSED_KEY = "voya-v24-ig-dismissed";

function haptic(ms = 12) {
  try {
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) navigator.vibrate?.(ms);
  } catch {}
}

export function extractInstagramUrl(rawText) {
  const m = String(rawText || "").match(IG_ANY_RE);
  if (!m) return "";
  let url = m[0].replace(/^http:/i, "https://").replace(/\/\/m\.instagram\.com/i, "//www.instagram.com");
  if (/\/(reel|reels|p|tv)\//i.test(url)) {
    url = url.replace(/\/reels\//i, "/reel/").replace(/\/?$/, "/");
  }
  return url;
}

function getDismissedSet() {
  try {
    return new Set(JSON.parse(sessionStorage.getItem(DISMISSED_KEY) || "[]"));
  } catch {
    return new Set();
  }
}

function markDismissed(url) {
  if (!url) return;
  try {
    const set = getDismissedSet();
    set.add(url);
    sessionStorage.setItem(DISMISSED_KEY, JSON.stringify([...set].slice(-30)));
  } catch {}
}

export async function getClipboardPermState() {
  if (!navigator.clipboard?.readText) return "unsupported";
  try {
    const st = await navigator.permissions?.query?.({ name: "clipboard-read" });
    return st?.state || "unknown";
  } catch {
    return "unknown";
  }
}

export function initInstagramClipboardWatcher({
  isReady,
  isAlreadySaved,
  onQuickSave,
  onOpenInMural,
}) {
  let popupEl = null;
  let currentUrl = "";
  let lastCheckAt = 0;
  let pendingShareUrl = "";

  // Captura link vindo via Android PWA Share Target (?share_url=... ou ?text=...)
  try {
    const sp = new URLSearchParams(location.search);
    const shared = extractInstagramUrl(sp.get("share_url") || sp.get("url") || sp.get("text") || sp.get("title") || "");
    if (shared) {
      pendingShareUrl = shared;
      sp.delete("share_url");
      sp.delete("url");
      sp.delete("text");
      sp.delete("title");
      const cleanQs = sp.toString();
      history.replaceState({}, "", location.pathname + (cleanQs ? "?" + cleanQs : "") + location.hash);
    }
  } catch {}

  function closePopup(dismiss = false) {
    if (dismiss && currentUrl) markDismissed(currentUrl);
    if (popupEl) {
      popupEl.remove();
      popupEl = null;
    }
    currentUrl = "";
  }

  function shortLabel(url) {
    return url.replace(/^https?:\/\/(?:www\.)?instagram\.com/i, "instagram.com").slice(0, 44);
  }

  function showPopup(url, source = "clipboard") {
    if (!url || !isReady?.()) return;
    if (isAlreadySaved?.(url)) return;
    if (source === "clipboard" && getDismissedSet().has(url)) return;
    if (popupEl && currentUrl === url) return;

    closePopup(false);
    currentUrl = url;
    haptic(14);

    const card = document.createElement("aside");
    card.id = "v24IgPop";
    card.className = "v24-ig-pop";
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-live", "polite");
    card.innerHTML = `
      <div class="v24-ig-head">
        <span class="v24-ig-ico">▶</span>
        <div class="v24-ig-htx">
          <small>✦ Concierge · ${source === "share" ? "Compartilhado do Instagram" : "Link copiado"}</small>
          <b>Quer salvar este Reel na viagem?</b>
        </div>
        <button type="button" class="v24-ig-x" data-igx aria-label="Fechar">×</button>
      </div>
      <div class="v24-ig-url">${esc(shortLabel(url))}</div>
      <div class="v24-ig-acts">
        <button type="button" class="v24-ig-pri" data-igsave>🎬 Salvar dica agora</button>
        <button type="button" class="v24-ig-sec" data-igmural>Abrir Reels</button>
      </div>
    `;
    document.body.appendChild(card);
    popupEl = card;

    card.querySelector("[data-igx]").onclick = () => {
      haptic(8);
      closePopup(true);
    };

    card.querySelector("[data-igmural]").onclick = () => {
      haptic(10);
      const u = currentUrl;
      closePopup(true);
      onOpenInMural?.(u);
    };

    card.querySelector("[data-igsave]").onclick = async () => {
      const btn = card.querySelector("[data-igsave]");
      const u = currentUrl;
      if (!u || !btn) return;
      haptic(16);
      btn.disabled = true;
      btn.textContent = "Salvando…";
      const ok = await onQuickSave?.(u);
      if (ok) {
        markDismissed(u);
        closePopup(false);
      } else {
        btn.disabled = false;
        btn.textContent = "🎬 Salvar dica agora";
      }
    };
  }

  async function checkClipboard({ force = false, userGesture = false } = {}) {
    if (!isReady?.()) return false;

    if (pendingShareUrl) {
      const u = pendingShareUrl;
      pendingShareUrl = "";
      showPopup(u, "share");
      return true;
    }

    const now = Date.now();
    if (!force && now - lastCheckAt < 1800) return false;
    lastCheckAt = now;

    if (!navigator.clipboard?.readText || !window.isSecureContext) return false;

    // Só lê silenciosamente em background quando a permissão já foi concedida
    // (evita popups chatos de "Colar" do sistema no iOS Safari)
    const perm = await getClipboardPermState();
    if (!userGesture && perm !== "granted") return false;

    try {
      const txt = await navigator.clipboard.readText();
      const url = extractInstagramUrl(txt);
      if (url) {
        showPopup(url, "clipboard");
        return true;
      }
    } catch {}
    return false;
  }

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      setTimeout(() => checkClipboard(), 260);
    }
  });
  window.addEventListener("focus", () => {
    setTimeout(() => checkClipboard(), 260);
  });

  return {
    checkNow: opts => checkClipboard(opts),
    dismiss: () => closePopup(false),
    hasPendingShare: () => !!pendingShareUrl,
  };
}
