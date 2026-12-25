# Voya v27.1.0 — Mapa Premium de Guiamento nos Parques (ThemeParks.wiki + OpenFreeMap 3D)

## Novidades da v27.1.0
1. **Novo módulo `js/park-map.js` (100% gratuito, todos os parques do mundo):**
   - Substitui os desenhos estáticos e os pinos azuis genéricos por um **mapa vetorial interativo em tela cheia (MapLibre GL + OpenFreeMap 3D)** alimentado diretamente por `ThemeParks.wiki` (`/children` + `/live`).
   - **Tags reais com cores e tempos direto no pino:**
     - **🎢 Atrações:** pílula colorida por fila (`≤20m` verde, `21–45m` âmbar, `>45m` vermelho, `⚡` Lightning Lane, `★` sugestão da Clara com halo pulsante, `B` Plano B).
     - **🍽 Alimentação:** restaurantes oficiais do parque (com selo Mobile Order quando disponível).
     - **🎭 Shows:** pinos com próximo horário.
     - **👥 Grupo:** radar dos amigos ao vivo no mesmo mapa.
   - **Guiamento visual + ação direta:** linha traçada do seu GPS (ou área atual) até o destino, cartão inferior com distância, caminhada estimada, fila/status, botão **`→ Ir agora (guiar)`** e rota a pé no Google Maps.
   - **Controles completos:** busca instantânea, filtros por categoria, legenda rápida (`ⓘ`), alternância **3D/2D**, modo **Claro/Escuro**, centralizar destino (`🎯`) e GPS (`⌖`).
2. **Acesso também durante a caminhada:** adicionado botão **`🗺 Mapa`** direto na tela do **Modo Caminhada**.
3. **Renovação automática de token nos Reels:** `callWorker` renova o token do Firebase (`getIdToken(true)`) automaticamente em caso de resposta `401`.
