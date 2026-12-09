/* =========================================================
   Cálculo das contas (independente da tela)
   Valores sempre em centavos (inteiros).
   ========================================================= */
export const toCents = v => {
  if(v==null || v==="") return 0;
  const n = parseFloat(String(v).replace(/\s/g,"").replace(/\.(?=\d{3}(\D|$))/g,"").replace(",", "."));
  return isFinite(n) ? Math.round(n*100) : 0;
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
