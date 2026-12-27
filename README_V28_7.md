# Voya v28.7.0 — Em Alta Multi-Cidade com Abas das Cidades da Viagem

## Novidades da v28.7.0 (acumula tudo da v28.6.0 e inclui worker-v6.mjs)
1. **Busca paralela de todas as cidades da viagem no Em Alta (`js/trends-feed.js`):**
   - Consulta `/trends?destination=<cidade>` em paralelo para todos os destinos da viagem (ex.: Miami, Orlando, Nova York), deduplica resultados e associa cada item à sua cidade real (evitando que o fallback `trends:all` apareça em cidades ainda sem feed).
2. **Abas das cidades da viagem dentro do Em Alta:**
   - Barra de seleção **`Todas | Miami | Orlando | Nova York`** (adaptada automaticamente às cidades da viagem aberta), com bolinha na cor pastel da cidade e contagem de destaques em cada aba.
   - Ao abrir o *Em Alta* a partir do Cartão do Dia (aba Explorar), já entra focado na cidade daquele dia (quando houver itens).
   - Botão **`↻`** no cabeçalho do Radar para atualizar imediatamente sem recarregar o app.
3. **Ícones vetoriais SVG unificados no Em Alta e no modal de Reels:**
   - Padronizados os ícones das abas `Minhas Dicas | Em Alta`, dos filtros (`Tudo`, `Reels`, `Novidades`, `Vídeos`, `Alertas`) e dos selos dos cartões.
