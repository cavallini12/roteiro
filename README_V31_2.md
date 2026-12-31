# Voya v31.2.0 — Pacote Completo Consolidado (Blocos 1 + 2 + 3 + Correção Parques + Barra Enxuta do Roteiro)

## Correções críticas sobre v30/v31.0/v31.1
- **Parques 100% restaurados:** corrigido o import ausente de `walkMinutes` em `js/park-live.js` (que causava `ReferenceError` e fazia a aba cair no card legado de 2 botões) e restaurada a montagem original via `parkDraw283() -> mountParkLive(...)`.
- **Alerta de saída no parque:** corrigido `packet.anchorInfo?.min` (estava `.minutes`).
- **Altura nos POIs do mapa:** corrigido `heightCm` ausente nos objetos `merged` e `buildFallbackPois` de `js/park-map.js` — agora o filtro por altura e o selo `Mín. X cm` funcionam de verdade.

## Entregas consolidadas (construídas limpas sobre a v29.2.0)
1. **Roteiro enxuto (`index.html`, `app.js`, `styles/voya-v28.css`):**
   - Barra única abaixo de Reels/Em Alta: cidades pequenas (estilo legenda do calendário) com rolagem horizontal à esquerda + caixinha de vidro compacta com **somente os ícones** de Lista e Calendário à direita.
   - Removido o botão "Todas", os botões grandes de cidade e a legenda duplicada do calendário: todas começam coloridas; toque numa cidade para isolá-la (as desmarcadas ficam cinza) e toque novamente para voltar a todas.
2. **Bloco 1 — Aba Agora Copiloto + Concierge Contextual (`js/city-live.js`, `js/park-live.js`, `app.js`):**
   - `Agora · Cidade` com 1 decisão principal, 3 números grandes, seletor de transporte integrado (sem cartão duplicado), **Hora de sair** em degraus, alternância de opções (`Outra opção`) e *"Por que agora?"*.
   - `Agora · Parque` com alerta de saída e faixa **Perto de você agora** com recálculo GPS-style (`Ir nessa`).
   - 5 sugestões sombreadas do Concierge adaptadas ao contexto (`Agora · Cidade`, `Agora · Parque` ou `Roteiro`).
3. **Bloco 2 — Altura de Crianças + Mapa de Parques Real (`js/park-quiz.js`, `js/park-session.js`, `js/park-engine.js`, `js/park-live.js`, `js/park-map.js`):**
   - Pergunta de crianças pequenas + altura exata (cm) no questionário de todos os 7 parques (com reaproveitamento automático entre parques).
   - Filtro por altura no motor, em *Mudar planos*, no *Roteiro do parque* e no *Mapa de parques*.
   - Modo teste **"Partir de…"** (`⚑`) com lista de áreas do parque + opção de tocar em qualquer ponto do mapa.
   - **Caminho real pedestre no parque** via OSRM/OpenStreetMap (com cache e fallback inteligente pelo hub central quando offline).
4. **Bloco 3 — Google Maps Nativo para Cidades (`js/gmaps-view.js`, `app.js`):**
   - Traçado real de ruas, metrô e carro (`DirectionsService`) com seletor de modo e resumo de tempo, além de atalho direto **Ativar Google Maps** para o organizador quando a chave ainda não está salva.
