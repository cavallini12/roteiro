/* =========================================================
   VOYA ONBOARDING TOUR v28.8.0 — Spotlight / Coach Marks Nativo
   - Desfoca e escurece o fundo mantendo apenas o elemento da vez nítido
   - 5 passos rápidos (~20 s), responsivo no celular (360px+) e desktop
   - Roda automaticamente 1x no primeiro acesso + replay em "O que este app faz"
   ========================================================= */

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

function isElementUsable(el) {
  if (!el || !el.isConnected) return false;
  const st = getComputedStyle(el);
  if (st.display === "none" || st.visibility === "hidden" || parseFloat(st.opacity) === 0) return false;
  const r = el.getBoundingClientRect();
  return r.width > 8 && r.height > 8;
}

function isFixedElement(el) {
  let cur = el;
  while (cur && cur !== document.body && cur !== document.documentElement) {
    if (getComputedStyle(cur).position === "fixed") return true;
    cur = cur.parentElement;
  }
  return false;
}

export function createOnboardingTour() {
  let active = false;
  let steps = [];
  let idx = 0;
  let onFinishCb = null;
  let root = null;
  let rafId = 0;
  let scrollTimer = 0;
  let currentEl = null;

  function ensureDom() {
    if (root && root.isConnected) return root;
    root = document.createElement("div");
    root.id = "v288Tour";
    root.className = "v288-tour";
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-modal", "true");
    root.setAttribute("aria-label", "Guia rápido do Voya");
    root.innerHTML = `
      <div class="v288-veil v288-t" aria-hidden="true"></div>
      <div class="v288-veil v288-b" aria-hidden="true"></div>
      <div class="v288-veil v288-l" aria-hidden="true"></div>
      <div class="v288-veil v288-r" aria-hidden="true"></div>
      <div class="v288-shield" aria-hidden="true"></div>
      <div class="v288-ring" aria-hidden="true"></div>
      <section class="v288-card" id="v288Card">
        <div class="v288-top">
          <span class="v288-kicker" id="v288StepLbl"></span>
          <button type="button" class="v288-skip" id="v288Skip">Pular</button>
        </div>
        <h3 id="v288Title"></h3>
        <p id="v288Body"></p>
        <div class="v288-foot">
          <div class="v288-dots" id="v288Dots" aria-hidden="true"></div>
          <div class="v288-acts">
            <button type="button" class="v288-btn ghost" id="v288Prev">Voltar</button>
            <button type="button" class="v288-btn pri" id="v288Next">Próximo</button>
          </div>
        </div>
      </section>
    `;
    document.body.appendChild(root);

    root.querySelector("#v288Skip").onclick = () => stop(true);
    root.querySelector("#v288Prev").onclick = () => go(idx - 1);
    root.querySelector("#v288Next").onclick = () => {
      if (idx >= steps.length - 1) stop(true);
      else go(idx + 1);
    };
    return root;
  }

  function layoutSpotlight() {
    if (!active || !root) return;
    const step = steps[idx];
    if (!step) return;
    const el = currentEl && isElementUsable(currentEl) ? currentEl : step.getTarget?.();
    currentEl = el || null;

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const veilT = root.querySelector(".v288-t");
    const veilB = root.querySelector(".v288-b");
    const veilL = root.querySelector(".v288-l");
    const veilR = root.querySelector(".v288-r");
    const shield = root.querySelector(".v288-shield");
    const ring = root.querySelector(".v288-ring");
    const card = root.querySelector("#v288Card");

    if (!el || !isElementUsable(el)) {
      // Fallback centralizado se o alvo sumir
      veilT.style.cssText = "top:0;left:0;right:0;bottom:0;width:100vw;height:100vh;";
      veilB.style.cssText = "display:none;";
      veilL.style.cssText = "display:none;";
      veilR.style.cssText = "display:none;";
      shield.style.cssText = "display:none;";
      ring.style.cssText = "display:none;";
      card.style.left = "50%";
      card.style.top = "50%";
      card.style.transform = "translate(-50%, -50%)";
      return;
    }

    const pad = step.pad ?? 8;
    const rect = el.getBoundingClientRect();
    const top = Math.max(4, Math.floor(rect.top - pad));
    const left = Math.max(4, Math.floor(rect.left - pad));
    const right = Math.min(vw - 4, Math.ceil(rect.right + pad));
    const bottom = Math.min(vh - 4, Math.ceil(rect.bottom + pad));
    const width = Math.max(16, right - left);
    const height = Math.max(16, bottom - top);

    const br = step.radius ?? Math.min(28, (parseFloat(getComputedStyle(el).borderRadius) || 16) + 4);

    veilT.style.cssText = `top:0;left:0;width:100vw;height:${top}px;`;
    veilB.style.cssText = `top:${bottom}px;left:0;width:100vw;height:${Math.max(0, vh - bottom)}px;`;
    veilL.style.cssText = `top:${top}px;left:0;width:${left}px;height:${height}px;`;
    veilR.style.cssText = `top:${top}px;left:${right}px;width:${Math.max(0, vw - right)}px;height:${height}px;`;

    shield.style.cssText = `top:${top}px;left:${left}px;width:${width}px;height:${height}px;border-radius:${br}px;`;
    ring.style.cssText = `top:${top}px;left:${left}px;width:${width}px;height:${height}px;border-radius:${br}px;`;

    // Posiciona o cartão explicativo acima ou abaixo do recorte sem sair da tela
    card.style.transform = "none";
    const cardW = Math.min(348, vw - 24);
    card.style.width = `${cardW}px`;
    const cardH = card.offsetHeight || 175;
    const gap = 14;
    const spaceBelow = vh - bottom - gap;
    const spaceAbove = top - gap;

    let cardTop;
    if (spaceBelow >= cardH + 10 || (spaceBelow >= spaceAbove && spaceBelow >= 130)) {
      cardTop = Math.min(vh - cardH - 12, bottom + gap);
    } else {
      cardTop = Math.max(12, top - cardH - gap);
    }

    const centerX = left + width / 2;
    const cardLeft = Math.max(12, Math.min(vw - cardW - 12, Math.round(centerX - cardW / 2)));

    card.style.left = `${cardLeft}px`;
    card.style.top = `${Math.round(cardTop)}px`;
  }

  function scheduleLayout() {
    cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(layoutSpotlight);
  }

  function onKey(e) {
    if (!active) return;
    if (e.key === "Escape") {
      e.preventDefault();
      stop(true);
    } else if (e.key === "ArrowRight" || e.key === "Enter") {
      if (idx >= steps.length - 1) stop(true);
      else go(idx + 1);
    } else if (e.key === "ArrowLeft" && idx > 0) {
      go(idx - 1);
    }
  }

  function go(nextIndex) {
    if (!active) return;
    if (nextIndex < 0 || nextIndex >= steps.length) {
      stop(true);
      return;
    }
    idx = nextIndex;
    const step = steps[idx];
    try { step.prepare?.(); } catch {}

    const el = step.getTarget?.();
    if (!isElementUsable(el)) {
      // Pula silenciosamente se algum elemento não existir nesta viagem
      if (idx < steps.length - 1) {
        go(idx + 1);
      } else {
        stop(true);
      }
      return;
    }

    currentEl = el;
    const total = steps.length;
    root.querySelector("#v288StepLbl").textContent = `PASSO ${idx + 1} DE ${total}`;
    root.querySelector("#v288Title").textContent = step.title || "";
    root.querySelector("#v288Body").innerHTML = step.html || esc(step.text || "");
    root.querySelector("#v288Dots").innerHTML = steps
      .map((_, i) => `<i class="${i === idx ? "on" : (i < idx ? "done" : "")}"></i>`)
      .join("");
    const prevBtn = root.querySelector("#v288Prev");
    const nextBtn = root.querySelector("#v288Next");
    prevBtn.hidden = idx === 0;
    nextBtn.textContent = idx === total - 1 ? "Começar" : "Próximo";

    const fixed = isFixedElement(el);
    if (!fixed) {
      const r = el.getBoundingClientRect();
      const inComfortZone = r.top >= 72 && r.bottom <= window.innerHeight - 170;
      if (!inComfortZone) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }

    layoutSpotlight();
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => {
      if (active) layoutSpotlight();
    }, 320);
  }

  function start(stepList, { onFinish } = {}) {
    if (active) stop(false);
    const usable = (stepList || []).filter(s => s && typeof s.getTarget === "function");
    if (!usable.length) return false;
    steps = usable;
    onFinishCb = typeof onFinish === "function" ? onFinish : null;
    active = true;

    ensureDom();
    document.body.classList.add("v288-tour-on");
    root.classList.add("open");
    window.addEventListener("resize", scheduleLayout, { passive: true });
    window.addEventListener("scroll", scheduleLayout, { passive: true, capture: true });
    document.addEventListener("keydown", onKey, true);

    go(0);
    return true;
  }

  function stop(completed = false) {
    if (!active) return;
    active = false;
    currentEl = null;
    clearTimeout(scrollTimer);
    cancelAnimationFrame(rafId);
    window.removeEventListener("resize", scheduleLayout);
    window.removeEventListener("scroll", scheduleLayout, true);
    document.removeEventListener("keydown", onKey, true);
    document.body.classList.remove("v288-tour-on");
    if (root) {
      root.classList.remove("open");
    }
    if (completed && onFinishCb) {
      const cb = onFinishCb;
      onFinishCb = null;
      try { cb(); } catch {}
    }
  }

  return {
    start,
    stop,
    isActive: () => active,
  };
}
