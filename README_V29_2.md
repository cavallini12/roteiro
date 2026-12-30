# Voya v29.2.0 + Worker v34.0.0 — Destinos Automáticos para o Muse (Em Alta Top 2)

## O que foi implementado
1. **Worker `worker-v7.mjs` (`v34.0.0`):**
   - **`GET /trends/destinations` (somente leitura para `MUSE_INGEST_TOKEN`, ou admin):** retorna exatamente o contrato esperado pelo Muse (`ok`, `version: "1"`, `destinations: [{ slug, name, active, language, themes }]`). Se o `MUSE_INGEST_TOKEN` tentar `POST` nessa rota, recebe `403 forbidden_read_only_token`.
   - **Cidades-base sempre garantidas:** `orlando` e `nova-york` ativas por padrão, com catálogo embutido de `themes` (5 a 8 temas em PT-BR) para ~30 destinos populares (incluindo `miami`, `paris`, `londres`, `lisboa`, `roma`, `toquio`, `buenos-aires`, `cancun`, `las-vegas`, `gramado`, etc.).
   - **`POST /trends/register-destinations` (usuários autenticados do Voya via Firebase ID Token):** registra automaticamente novas cidades de viagens ativas ou futuras de qualquer usuário, com filtro anti-ruído, expiração automática quando todas as viagens daquela cidade terminam e trava de custo (`MAX_TRENDS_DESTINATIONS`, padrão `12`).
   - **`POST /trends/destinations` (somente admin com `RAG_TEST_TOKEN`):** permite ativar, desativar (`active: false`), voltar ao automático (`active: null`) ou personalizar `themes` de qualquer cidade manualmente.
   - **Alinhamento de `slug` e `name`:** `normalizeDestination` unificado entre `GET /trends/destinations`, `GET /trends`, `GET/POST /trends/ingest-reels` e `POST /trends/reel-signal`.
2. **Frontend PWA (`v29.2.0`):**
   - `app.js`: sincroniza automaticamente as cidades ativas/futuras da viagem com `POST /trends/register-destinations` (deduplicado por sessão via `sessionStorage`), remove o vínculo quando a viagem vai para a lixeira e libera `reel-signal` para qualquer cidade (não mais restrito a 3 cidades).
   - `js/trends-feed.js`: aliases expandidos para ~30 destinos alinhados com o Worker `v34.0.0`.
