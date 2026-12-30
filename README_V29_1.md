# Voya v29.1.0 — Subgrupos na Agenda + Calendário no Roteiro + Concierge Ampliado + Conferir PRO Direto

## Novidades da v29.1.0 (acumula todas as correções da v29.0.0)
1. **Compromissos para partes diferentes do grupo (`index.html`, `app.js`, `js/city-live.js`):**
   - No editor do dia (tanto ao adicionar quanto ao editar inline), aparece a opção discreta **«Compromisso só para parte do grupo»** (somente em viagens com 2+ pessoas).
   - Por padrão continua limpo (para todos, sem poluir com nomes). Só quando marcada aparecem os chips de quem vai — e apenas esses compromissos ganham o selo discreto com bolinhas e nomes na Programação, Cartão do Dia, Lista e aba Agora.
   - O Concierge também recebe essa informação para não confundir compromissos simultâneos de subgrupos com conflito de horário.
2. **Visualização em Calendário no Roteiro (`index.html`, `app.js`, `styles/voya-v28.css`):**
   - Alternador **Lista | Calendário** logo abaixo dos filtros de cidade.
   - Grade mensal real com as mesmas cores pastel por cidade, legenda das cidades, destaque de hoje/dia selecionado e toque direto para abrir o dia no Cartão do Dia.
3. **Chatbox do Concierge ampliado + 5 melhores capacidades sombreadas (`app.js`, `styles/voya-v28.css`):**
   - Janela do Concierge maior e mais confortável para ler respostas e check-ups.
   - Antes da primeira mensagem, exibe de forma sombreada as **5 melhores capacidades do Concierge** com perguntas inteligentes adaptadas à cidade/parque da viagem — o usuário pode começar a digitar direto sem precisar apagar nada, ou tocar em uma ideia para preencher o campo.
4. **Conferir o dia PRO direto na aba Programação (`app.js`, `styles/voya-v28.css`):**
   - Botão agora exibe o selo **PRO** e, ao tocar, abre a aba Explorar e já dispara a conferência do dia automaticamente.
