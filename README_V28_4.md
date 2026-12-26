# Voya v28.4.0 — Chatbox Centralizado do Concierge + Gravação de Áudio Clean

## Novidades da v28.4.0 (acumula tudo da v28.3.0 + v28.2.0 + v28.1.0 + v28.0.0 + worker-v5.mjs)
1. **Chatbox discreto no meio da tela ao tocar no Concierge:**
   - Tocar no ícone do Concierge abre apenas uma caixa de diálogo centralizada e enxuta, sem exibir o histórico longo de conversas antigas.
   - As perguntas e respostas da conversa atual (incluindo cartões de confirmação de alteração no roteiro) aparecem ali dentro de forma compacta.
   - No topo do box ficam o botão **`☰ Menu`** (que abre o menu completo do Concierge com Histórico, Planejar e alertas) e o botão **`✕`** para fechar.
2. **Gravação de áudio limpa e envio direto:**
   - Botão de **microfone** direto na barra do chatbox.
   - Durante a gravação, aparece uma barra discreta com relógio e **apenas um ícone pequeno de Stop (`■`)** — sem texto de aviso de 60s embaixo.
   - Ao tocar em **Stop**, o áudio é transcrito e **enviado diretamente** ao Concierge sem etapa extra de confirmação.
   - O botão **`✕`** no topo do box cancela a gravação e fecha tudo.
3. **Sem gestos de arrastar no botão do Concierge:**
   - Removidos os gestos de arrastar para o centro/esquerda e para cima no `#cgFab` — agora funciona com um toque simples e direto.
