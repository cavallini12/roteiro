# Voya v31.3.0 — Refinamentos de UI (Topo Wordmark, Voos, Calendário 1:1, Concierge Mobile & Botões do Cartão do Dia)

- **Topo do app (`app.js`, `styles/voya-v28.css`):** wordmark `voya` centralizado na escrita oficial do logo; nome do roteiro discreto à esquerda na faixa inferior e contagem regressiva sem listar os nomes das cidades.
- **Voos na programação (`app.js`, `styles/voya-v28.css`):** visual diferenciado tipo cartão de embarque suave com ícone de avião e pílula `status ↗`, sem pino de mapa.
- **Calendário quadrado contínuo (`app.js`, `styles/voya-v28.css`):** grade única sem quebrar em dois blocos de mês, quadrados perfeitos (`aspect-ratio: 1/1`), nomes de cidades abreviados em 1 linha (`MIA`, `ORL`, `NY`...) e marcação discreta do próximo mês no dia 1 (`Fev`).
- **Concierge no celular (`app.js`, `styles/voya-v28.css`):** não dispara o teclado automaticamente ao abrir em telas touch (abre inteiro), campo ampliado para 3 linhas (`<textarea rows="3">`), 3 dicas breves e adaptação dinâmica ao `visualViewport`.
- **Cartão do Dia (`app.js`, `styles/voya-v28.css`):** `Editar` e `Anexo` somente ícone, arranjo em 2 linhas limpas em dias de parque (`Guia do parque` em cima; `Conferir o dia` + ícones embaixo) e selo `PRO` pequeno e colorido sobre a borda superior (unificado em Programação e Explorar).
