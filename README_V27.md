# Voya v27.0.0 — Agora no Parque (Decisão em 5 Segundos + Confiabilidade Total)

## Correções críticas (P0)
1. **Separação estrita de atividades (`js/park-engine.js` + `app.js`):** refeições, pausas e logística nunca mais são recomendadas como atrações; compromissos com horário da agenda funcionam como âncoras reais.
2. **Dados 100% honestos:** removeu-se o `24°C`, a lotação inventada, o `"poucos minutos"` e a saída exata sem base. Cada fila identifica sua fonte (**Ao vivo**, **Estimativa histórica** ou **Sem dados**).
3. **Sincronia única de dia/parque + Park Hopper:** `Agora`, `Roteiro` e `Mapa` compartilham o mesmo dia ativo, com suporte a 2 parques no mesmo dia e remoção definitiva do fallback de mapa do Islands of Adventure nos outros 5 parques.
4. **Máquina de estados linear na caminhada:** `Iniciar caminhada` → `Já cheguei` → `Entrar na fila` → `Concluir atração` (1 botão principal por etapa, sem reiniciar o trajeto ao confirmar chegada).
5. **Desfazer real (`prevPin`) + fim da ambiguidade do botão `Trocar`:** apenas **`Comparar plano B`** com restauração exata do destino anterior.

## Redesign de 5 segundos e P2
- **Hierarquia acima da dobra (390×844):** atração como título, métricas limpas, relógio do próximo compromisso com folga exata, **`Iniciar caminhada`**, **`Comparar plano B`** e explicação curta da **Clara** — sem FABs cobrindo botões e sem jargões técnicos (`RAG`, `Engine 3.0`, `Park Lab` movido para `⚙`).
- **Painel `Mudar planos`:** substitui a barra horizontal de pílulas por ações claras (chuva, cansaço, fome, atração fechada, infantil, Single Rider, encontrar grupo).
- **Adaptação ao momento da viagem:** questionário do organizador aparece apenas antes da visita (nunca bloqueia quem já está no parque) e tela de pós-fechamento prepara o dia seguinte.
