# Voya v28.6.0 — Encaixe dos Botões do Explorar + "Surpreenda"

## Novidades da v28.6.0 (acumula tudo da v28.5.0 e anteriores)
1. **Encaixe perfeito dos 4 botões da aba Explorar em qualquer tela móvel (360px+):**
   - Corrigido o vazamento lateral da grade 2×2 (`.v21-hub` e `.v21-hub-acts` agora usam `minmax(0, 1fr)` e `min-width: 0`).
   - Ícones e espaçamento calibrados para não truncar os textos.
   - Selo **`PRO`** reposicionado como micro-pill elegante na borda superior direita do botão **`Conferir o dia`**, liberando largura interna para o texto caber inteiro.
2. **"Raio-X do Dia" → "Surpreenda":**
   - Botão e cabeçalho renomeados para **`Surpreenda`** com ícone vetorial de faíscas (`spark`).
   - Prompt ajustado para priorizar achados fora do óbvio, detalhes sazonais e o "pulo do gato" de horário/lotação perto do ponto do dia.
