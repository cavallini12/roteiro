# Voya v28.8.0 — Ícone Vetorial de Anoitecer (Lua) + Tour Guiado Spotlight

## Novidades da v28.8.0 (acumula tudo da v28.7.0 e inclui worker-v6.mjs)
1. **Símbolo do pôr do sol / anoitecer renovado (`app.js`, `styles/voya-v28.css`):**
   - Substituído o emoji `🌇` por um **ícone vetorial fino de lua crescente (SVG)** acompanhado do horário em que escurece (tooltip *"Anoitece (pôr do sol) às HH:MM"*).
2. **Tour interativo de primeiro uso com Spotlight (`js/onboarding-tour.js`):**
   - Desfoca e escurece a tela deixando nítido e iluminado apenas o ponto explicado, com 5 passos rápidos:
     1. **Cartão do Dia**
     2. **Aba Explorar** (`Surpreenda`, `Reels` e `Conferir o dia`)
     3. **Barra `Reels | Em Alta`** (separado por cidade)
     4. **Concierge** (chatbox por texto/voz e `Menu`)
     5. **Barra inferior** (`Agora`, `Roteiro`, `Docs`, `Contas`)
   - Aparece automaticamente **apenas 1 vez** no primeiro acesso à viagem (após o usuário escolher seu nome, se for convidado) e nunca mais interrompe.
   - Disponível a qualquer momento para rever em **O que este app faz → Tour guiado rápido**.
