# Voya v31.5.0 + Worker v35.1.0 — Monitoramento de Voos Econômico Híbrido (Unslopped)

- **Worker `worker-v9.mjs` (`v35.1.0`):**
  - `POST /flight/status`: leitura pura do cache KV (0 unidades por consulta).
  - `POST /flight/watch`: ativa/pausa monitoramento (0 unidades se faltar > 48h).
  - `scheduled()` (Cron `*/15 * * * *`): verifica os 6 marcos fixos (`48h`, `24h`, `6h`, `3h`, `75m`, `após pouso` = máx. 12 unidades/trecho) e mantém o Trends rodando só a cada 12h.
- **PWA (`v31.5.0`) refinado pelo `voya-unslop`:**
  - Contraste WCAG AA >= 5.6:1 em todos os selos nos temas claro e escuro.
  - Alvos de toque >= 44px, zero cartões aninhados com bordas empilhadas, ícones 100% SVG e microcopy mínima.
