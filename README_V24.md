# Voya v24.0.0 — Pacote Consolidado (v23 + v23.1 + v24)

## Tudo que está incluído nesta versão única
1. **Onboarding "Sua Experiência Voya" nos 7 parques de Orlando (v23 + v23.1):**
   - 5–6 cartões coloridos por parque com avanço automático e estratégia ligada à Clara e ao motor de filas.
   - Em grupo, apenas o organizador/comprador (`trip.owner`) responde e edita; os demais amigos acompanham em tempo real em modo leitura (`worker/firestore.rules`).
2. **Concierge mais limpo + `🔭 Raio-X do Dia` no Explorar (v24):**
   - Removida a aba redundante `Explorar` de dentro do Concierge (3 abas limpas: `Chat`, `Planejar`, `Histórico`).
   - Botão do Explorar no Cartão do Dia renomeado permanentemente para **`🔭 Raio-X do Dia`** (com botão discreto `↻ Atualizar` dentro do resultado gerado).
3. **Detecção automática de Reels do Instagram estilo Pix + Share Target (v24):**
   - `js/ig-clipboard.js`: ao copiar um link de Reel no Instagram e voltar ao Voya (com permissão concedida), o Concierge exibe popup flutuante para salvar em 1 toque.
   - `manifest.json`: suporte a **Compartilhar → Voya** direto do Instagram no Android PWA.
4. **Worker v31.0 (`worker/worker-v4.mjs`) separado do RAG:**
   - Cron automático de RSS + YouTube, `/trends/curate` e `/trends/reel-signal` alimentando exclusivamente a aba **Em Alta** (`TRENDS_KV`), sem incorporar nada ao RAG da Clara.
