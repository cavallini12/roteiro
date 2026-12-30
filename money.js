/* =========================================================
   Cálculo das contas (independente da tela)
   Valores sempre em centavos (inteiros).
   ========================================================= */
/* Leitura estrita de moeda (aceita BR 1.234,56 e US 1,234.56;
   rejeita letras/negativos; sinaliza entradas ambíguas como 1,234 ou 1.234) */
export function parseMoneyStrict(v) {
  if (v == null) return { ok: true, cents: 0, empty: true };
  if (typeof v === "number") {
    if (!Number.isFinite(v)) return { ok: false, cents: 0, error: "invalid" };
    if (v < 0) return { ok: false, cents: 0, error: "negative" };
    return { ok: true, cents: Math.round(v * 100), empty: v === 0 };
  }
  const raw = String(v).trim();
  if (!raw) return { ok: true, cents: 0, empty: true };

  // Remove espaços e eventuais prefixos de moeda apenas se o usuário colou
  let s = raw.replace(/\s+/g, "");
  if (s.startsWith("-")) return { ok: false, cents: 0, error: "negative" };
  if (s.startsWith("+")) s = s.slice(1);
  if (!/^[0-9.,]+$/.test(s)) return { ok: false, cents: 0, error: "invalid" };

  const hasDot = s.includes(".");
  const hasComma = s.includes(",");

  // Caso 1: Só dígitos inteiros
  if (!hasDot && !hasComma) {
    const n = Number(s);
    if (!Number.isFinite(n) || n > 1e9) return { ok: false, cents: 0, error: "invalid" };
    return { ok: true, cents: Math.round(n * 100), empty: false };
  }

  // Caso 2: Ambos os separadores presentes -> último é decimal, anterior é milhar
  if (hasDot && hasComma) {
    const lastDot = s.lastIndexOf(".");
    const lastComma = s.lastIndexOf(",");
    const decSep = lastDot > lastComma ? "." : ",";
    const thouSep = decSep === "." ? "," : ".";
    const parts = s.split(decSep);
    if (parts.length !== 2) return { ok: false, cents: 0, error: "invalid" };
    const [intPart, decPart] = parts;
    if (!decPart || decPart.length > 2 || !/^\d+$/.test(decPart)) {
      return { ok: false, cents: 0, error: "invalid" };
    }
    const thouRe = thouSep === "." ? /^\d{1,3}(?:\.\d{3})+$/ : /^\d{1,3}(?:,\d{3})+$/;
    if (!thouRe.test(intPart)) return { ok: false, cents: 0, error: "invalid" };
    const clean = intPart.split(thouSep).join("") + "." + decPart;
    const n = Number(clean);
    if (!Number.isFinite(n) || n > 1e9) return { ok: false, cents: 0, error: "invalid" };
    return { ok: true, cents: Math.round(n * 100), empty: false };
  }

  // Caso 3: Apenas um tipo de separador (ponto OU vírgula)
  const sep = hasDot ? "." : ",";
  const segs = s.split(sep);

  // Vários separadores iguais -> precisa ser agrupamento válido de milhares (ex.: 1.234.567 ou 1,234,567)
  if (segs.length > 2) {
    const thouRe = sep === "." ? /^\d{1,3}(?:\.\d{3})+$/ : /^\d{1,3}(?:,\d{3})+$/;
    if (!thouRe.test(s)) return { ok: false, cents: 0, error: "invalid" };
    const n = Number(segs.join(""));
    if (!Number.isFinite(n) || n > 1e9) return { ok: false, cents: 0, error: "invalid" };
    return { ok: true, cents: Math.round(n * 100), empty: false };
  }

  // Exatamente 1 separador: segs = [intPart, fracPart]
  const [intPart, fracPart] = segs;
  if (!fracPart || !/^\d+$/.test(fracPart)) return { ok: false, cents: 0, error: "invalid" };
  if (intPart !== "" && !/^\d+$/.test(intPart)) return { ok: false, cents: 0, error: "invalid" };

  // 1 ou 2 dígitos após o separador -> decimal inequívoco (ex.: 12,50 / 12.50 / 12,5 / ,50)
  if (fracPart.length <= 2) {
    const clean = (intPart || "0") + "." + fracPart;
    const n = Number(clean);
    if (!Number.isFinite(n) || n > 1e9) return { ok: false, cents: 0, error: "invalid" };
    return { ok: true, cents: Math.round(n * 100), empty: false };
  }

  // Exatamente 3 dígitos após o separador (ex.: 1,234 ou 1.234) -> ambíguo entre milhar e decimal
  if (fracPart.length === 3 && intPart.length >= 1 && intPart.length <= 3 && Number(intPart) > 0) {
    const asThousands = Number(intPart + fracPart) * 100;
    const asDecimal = Math.round(Number(intPart + "." + fracPart) * 100);
    return { ok: false, cents: 0, error: "ambiguous", asThousands, asDecimal };
  }

  return { ok: false, cents: 0, error: "invalid" };
}

export const toCents = v => {
  const r = parseMoneyStrict(v);
  return r.ok ? r.cents : 0;
};
// divide "amount" entre ids (igual, ou proporcional a weights); sobra de centavos vai para os primeiros
function distribute(amount, ids, weights){
  const out = {}; ids.forEach(i => out[i] = 0);
  if(!ids.length || !amount) return out;
  if(weights){
    const W = weights.reduce((a,b)=>a+b,0);
    let used = 0;
    ids.forEach((id,k) => { out[id] = Math.floor(amount*weights[k]/W); used += out[id]; });
    let r = amount - used, k = 0;
    while(r-- > 0){ out[ids[k % ids.length]]++; k++; }
    return out;
  }
  const base = Math.floor(amount/ids.length); let r = amount - base*ids.length;
  ids.forEach(id => { out[id] = base + (r-- > 0 ? 1 : 0); });
  return out;
}
/* Parte de cada pessoa numa despesa.
   Retorna { shares:{pid:centavos}, rest } ou { err, sum } */
export function sharesOf(e){
  const T = e.total|0;
  if(e.mode==="acerto") return e.to ? { shares:{ [e.to]:T } } : { err:"to" };
  const among = (e.among||[]).filter(Boolean);
  if(!among.length) return { err:"among" };
  const parts = e.parts || {};
  if(e.mode==="exato"){
    const sh = {}; let s = 0;
    among.forEach(p => { sh[p] = toCents(parts[p]); s += sh[p]; });
    return s===T ? { shares:sh } : { err:"sum", sum:s };
  }
  if(e.mode==="consumo"){
    const own = {}; let s = 0;
    among.forEach(p => { own[p] = toCents(parts[p]); s += own[p]; });
    const rest = T - s;
    if(rest < 0) return { err:"over", sum:s };
    const extra = distribute(rest, among, e.rest==="prop" && s>0 ? among.map(p=>own[p]) : null);
    const sh = {}; among.forEach(p => sh[p] = own[p] + extra[p]);
    return { shares:sh, rest };
  }
  return { shares: distribute(T, among) };
}
/* Saldo de cada um: positivo = tem a receber; negativo = deve.
   Presentes (gift) ficam fora. */
export function balances(expenses, pids){
  const net = {}; pids.forEach(p => net[p] = 0);
  for(const e of expenses){
    if(e.gift) continue;
    const r = sharesOf(e); if(r.err) continue;
    net[e.payer] = (net[e.payer]||0) + e.total;
    for(const [p,c] of Object.entries(r.shares)) net[p] = (net[p]||0) - c;
  }
  return net;
}
export function paidUsed(expenses, pids){
  const paid = {}, used = {}; pids.forEach(p => { paid[p]=0; used[p]=0; });
  for(const e of expenses){
    if(e.gift || e.mode==="acerto") continue;
    const r = sharesOf(e); if(r.err) continue;
    paid[e.payer] = (paid[e.payer]||0) + e.total;
    for(const [p,c] of Object.entries(r.shares)) used[p] = (used[p]||0) + c;
  }
  return { paid, used };
}
/* Menor número de transferências para zerar todo mundo */
export function settle(net){
  const cred = Object.entries(net).filter(([,v])=>v>0).map(([p,v])=>({p,v})).sort((a,b)=>b.v-a.v);
  const debt = Object.entries(net).filter(([,v])=>v<0).map(([p,v])=>({p,v:-v})).sort((a,b)=>b.v-a.v);
  const out = []; let i = 0, j = 0;
  while(i < debt.length && j < cred.length){
    const x = Math.min(debt[i].v, cred[j].v);
    if(x > 0) out.push({ from:debt[i].p, to:cred[j].p, amount:x });
    debt[i].v -= x; cred[j].v -= x;
    if(!debt[i].v) i++;
    if(!cred[j].v) j++;
  }
  return out;
}
export function giftSummary(expenses){
  const by = {}; let total = 0;
  for(const e of expenses){ if(!e.gift) continue; by[e.payer] = (by[e.payer]||0) + e.total; total += e.total; }
  return { total, by };
}
