# Voya v29.0.0 — Correções de Confiança (Fase 2) + Legibilidade & Acessibilidade AA

## Correções reais implementadas (Voya Fase 2 — P0 e P1)
1. **Contas (`money.js`, `app.js`):**
   - Leitor numérico estrito (`parseMoneyStrict`): aceita formato brasileiro (`1.234,56`) e americano (`1,234.56`), rejeita letras (`12abc`) e negativos (`-90,00`), pede escolha com 1 toque em entradas ambíguas (`1,234` / `1.234`) e exibe o **Total interpretado** ao vivo antes de salvar.
   - Botão `Registrar acerto` ocultado automaticamente quando tudo já está quitado (`Tudo quitado ✓`).
2. **Sincronia única de data (`app.js`):**
   - `goFocus` atualiza e sincroniza o dia ativo (`focusDay`, `Agora`, `Parques` e `Mapa`) imediatamente antes dos 240 ms da animação, eliminando o retorno ao dia anterior com animações normais.
3. **Docs offline por arquivo (`app.js`):**
   - Cada arquivo exibe selo individual (`Disponível offline` / `Pendente offline`) e o resumo `#docOffStatus` é recalculado no IndexedDB a cada troca de filtro (`Todos`, `Meus`, `Compartilhados`), eliminando avisos desatualizados de filtros anteriores.
4. **Caminhada no parque (`js/park-session.js`, `js/park-live.js`):**
   - Botão `‹ Agora` agora minimiza a caminhada/fila **somente neste aparelho** (`walkMinimized: true`) sem cancelar a etapa compartilhada do grupo, exibindo a barra **Retomar** no topo da visão geral.
   - Toast posicionado acima do botão principal no modo caminhada para nunca cobrir o CTA.
5. **Viabilidade e segurança no parque (`js/park-engine.js`, `js/park-rag.js`, `js/park-live.js`):**
   - Parada para comer nunca mais recomenda opção que atrasa uma reserva já marcada — protege a reserva e informa o atraso exato em minutos.
   - Substituído `"Sem folga"` por **`Atraso de X min`** quando a margem é negativa.
   - Proteção de altura (P12): atrações > 120 cm sem Rider Switch são excluídas quando há crianças < 1,20 m; atrações com Rider Switch exibem alerta visível de altura mínima antes da caminhada.
6. **Criação, ordenação de viagens, pós-viagem, Reels e rascunho (`app.js`, `js/city-live.js`, `index.html`):**
   - Lista de viagens ordenada por **Em andamento → Próximas → Concluídas**.
   - Nova viagem: resumo pré-criação com aviso de noites em aberto/sobreposições, suporte a ida e volta no mesmo dia, mesma lista completa de moedas de Ajustes, rótulos `<label>` acessíveis nas datas e reaproveitamento de ID em caso de falha parcial (evita duplicação).
   - Pós-viagem / dia concluído no `Agora`: exibe resumo do dia/viagem concluída em vez de promover voo já finalizado com botão `Rota ↗`.
   - Reels: bloqueio de duplicação silenciosa ao importar para o dia + salvamento imediato do link mesmo sem IA configurada.
   - Editor do dia: confirmação antes de descartar alterações não salvas.

## Polimento cirúrgico (voya-unslop + uidesignupgrade, sem alterar identidade visual)
- Contraste WCAG AA em `--muted` e `--faint` nos modos claro e escuro (`styles/tokens.css`).
- Escala sistêmica de tokens (`--t-*`, `--s-*`, `--r-*`) e piso legível (`>= 11.5px`) em rótulos críticos.
- Alvos de toque ampliados nos ícones de mapa e controles compactos + `:focus-visible` global + feedback `:active`.
