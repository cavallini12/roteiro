# Voya v28.1.0 — Blindagem de Sincronização (Fim do Sumiço de Viagens no Chrome Android)

## Correções da v28.1.0 (acumula tudo da v28.0.0 + v27.2.0 + worker-v5.mjs)
1. **Inicialização segura do Firestore no mobile:**
   - Ativado `experimentalAutoDetectLongPolling: true` (elimina travamentos silenciosos de WebChannel em 4G/5G).
   - Substituído `persistentMultipleTabManager()` por `persistentSingleTabManager({ forceOwnership: true })` com fallback automático para memória — elimina o bloqueio de IndexedDB no Chrome Android.
2. **Espelho local imune à rede (`localStorage`):**
   - Guarda um espelho leve da lista de viagens por conta (`voya-trips-mirror-v1-<uid>`) e da viagem/dias abertos (`voya-trip-mirror-<uid>-<tid>`). Mesmo se o navegador engasgar ou ficar sem sinal no parque, o roteiro abre instantaneamente e nunca some.
3. **Sem derrubar conexão ao alternar de app:**
   - Removido o reinício destrutivo no evento `visibilitychange` (que desligava os listeners após 60s fora da tela).
   - Aceita confirmação parcial (`members` ou `owner`) sem ocultar viagens se uma das duas consultas falhar.
4. **Autorecuperação no próprio celular (sem PC):**
   - Botão **`Destravar cache local do navegador`** em *Ajuda e administração* (e na barra de erro) limpa apenas o IndexedDB travado do Firestore e recarrega da nuvem sem apagar nenhuma viagem.
   - Diagnóstico claro em *Abrir viagem pelo ID* diferenciando ID inexistente, viagem na lixeira e conta sem permissão.
