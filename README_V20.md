# Voya v20.0.0 — Cartão de Transporte Sob Demanda + Aba Parques Condicional + Mini-FAB Mapa

## Novidades da v20.0.0
1. **Cartão de Transporte Público sob demanda no Cartão do Dia (`js/transit-card.js`):**
   - Aparece discretamente no Cartão do Dia em qualquer cidade do mundo, com **zero chamadas à API até você tocar em `Consultar`**.
   - Seletor rápido de modal (**`🚇 Transporte`**, **`🚶 A pé`**, **`🚗 Carro`**) e seletor de destino entre todas as paradas do dia.
   - Em dias de **HOJE**, usa automaticamente seu GPS atual e exibe a contagem regressiva da linha (**"passa em X min"**) + sentido + paradas; em dias futuros (**PRÉVIA**), calcula a partir da parada anterior da agenda.
   - Botão **`Maps ↗`** sempre visível e **100% gratuito**, abrindo a rota já montada direto no app do Google Maps.
2. **Nova Arquitetura de Navegação (Dock Limpa + Mini-FAB Mapa):**
   - **Aba `Parques` condicional (Premium):** só aparece na barra inferior quando houver pelo menos 1 parque cadastrado no roteiro (viagens urbanas como Paris/NY ficam com 3 abas limpas: `Roteiro · Docs · Contas`; viagens com parque exibem `Roteiro · Parques · Docs · Contas`).
   - **Mini-FAB de Mapa (`#mapFab`, 44×44px)** acima do Concierge (`#cgFab`), sempre ao alcance do polegar, alternando o Mapa Live / GPS + Radar **"👥 Só o grupo"** de qualquer tela e ocultando automaticamente no Modo No Parque.
3. **Cloudflare Worker v30 (`worker/worker-v3.mjs`) com `POST /transit`:**
   - Integra a **Google Routes API v2** estritamente no tier **Essentials (10.000 chamadas gratuitas/mês)** via `FieldMask` fechado.
   - Requer apenas adicionar o Secret `GOOGLE_ROUTES_API_KEY` na Cloudflare (enquanto não for configurado, o app degrada de forma limpa e mantém o botão gratuito do Google Maps).
4. **Tudo da v19.0.0 preservado:** Sessão colaborativa na nuvem (`parkSessions`) + trava de organizador, Decision Engine 3.0 com Lightning Lane, Live Walk, Modo Andar, Simulador `?sim=1`, Radar do Grupo, nova marca Voya e blindagem Firebase `13.31J`.

## Como publicar a v20.0.0
1. Copie o conteúdo de `voya-v20/` para a raiz do seu repositório GitHub Pages (incluindo as pastas `styles/`, `js/`, `data/`, `assets/` e o `icon-maskable-512.png`) e faça `git push`.
2. Para ativar o transporte público ao vivo dentro do cartão: publique `worker/worker-v3.mjs` no seu Cloudflare Worker e adicione a variável secreta `GOOGLE_ROUTES_API_KEY` em **Settings → Variables and Secrets**.
3. Acesse seu site e faça um recarregamento (`Ctrl+Shift+R`) para ativar o Service Worker `roteiro-v20.0.0`.
