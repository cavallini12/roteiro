# Voya v31.7.0 + Worker v35.2.0 — Mapa do Dia com Photon + Rota Real (OSRM)

- **Worker `worker-v10.mjs` (`v35.2.0`):** novo endpoint `POST /geo/resolve` usando Photon (OpenStreetMap, 100% gratuito), com viés geográfico da cidade, trava de raio de 65 km e cache compartilhado de 30 dias no KV.
- **PWA (`v31.7.0` + `js/day-route.js`):**
  - Localiza automaticamente os pontos da programação (limpa verbos em PT-BR e expande abreviações como AMNH, 9/11, Edge, Sawgrass, Ponte do Brooklyn etc.), salvando no Firestore do grupo (com fallback direto ao Photon caso o Worker ainda não tenha sido atualizado).
  - Desenha a **rota completa do dia seguindo as ruas reais** via OSRM em 1 requisição multi-ponto (`A pé | Carro`), exibindo distância e tempo total no topo e de cada trecho entre as paradas.
  - Lista abaixo do mapa enxuta: removidos os botões `Coordenadas`, `Como chegar` e `Ajustar` de todas as linhas — tocar numa parada dá zoom e revela `Abrir no Maps ↗` / `Corrigir pino`; apenas itens não encontrados mostram `Marcar`.
