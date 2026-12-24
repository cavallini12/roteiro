# Voya v21.0.0 — Aba Live Universal + Google Maps + Hub Explorar + Correções da v20

## O que foi corrigido e evoluído na v21.0.0
1. **Aba `Live` de volta na barra inferior (universal para qualquer cidade) + `Parques` condicional:**
   - Sem parques no roteiro: **4 abas exatas** (`Roteiro · Live · Docs · Contas`) — barra translúcida perfeitamente preenchida, sem espaço sobrando.
   - Com parques no roteiro: **5 abas exatas** (`Roteiro · Live · Parques · Docs · Contas`).
2. **Google Maps JavaScript API integrado em `viewMapa` (`js/gmaps-view.js`):**
   - Botão **`🔑 Ativar Google Maps`** direto no topo do mapa (1 instância persistente = economia de cota) ou chave compartilhada em `appConfig/ia.mapsApiKey`, mantendo MapLibre como fallback automático e suportando o Radar **`👥 Só o grupo`**.
3. **Cartão de Transporte Público (`js/transit-card.js`):**
   - Campo **Destino** 100% ajustado para mobile (sem estourar a largura da tela) e diagnóstico claro avisando se o `worker-v3.mjs` ou a chave `GOOGLE_ROUTES_API_KEY` ainda não está ativa na Cloudflare.
4. **Concierge limpo:** removido o ícone gigante do mordomo dentro da tela do Concierge e dos botões *Planejar com Concierge*.
5. **Aba `Explorar` reformulada como Hub do Concierge (`js/explore-hub.js`):**
   - Ações rápidas (Clara, Ideias IA, Dicas dos Reels, Mapa + Grupo), bloco explícito **`🎬 Dicas dos Reels por perto`** (Instagram) com botão direto para o mural/importação, oportunidades, ponto de encontro e lugares perto no Google Maps.
6. **Topo compacto:** removidos os 58px de espaço morto entre o nome do roteiro e o Cartão do Dia.
