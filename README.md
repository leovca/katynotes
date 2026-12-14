# KatyNotes

App de notas por voz (Expo / React Native). Você fala, o **Whisper roda no próprio celular** e transcreve,
e dois agentes de IA organizam a nota e sugerem em qual pasta guardar. O app sempre pede sua confirmação
antes de salvar.

## Como funciona

1. **Gravar** — o áudio é capturado em PCM 16 kHz mono, só na memória (`src/lib/recorder.ts`).
2. **Transcrever** — `whisper.rn` (whisper.cpp) transcreve offline, em português (`src/lib/whisper.ts`).
   O modelo (Base, Small ou Medium) é baixado uma vez em *Configurações*.
3. **Redator** (agente 1) — corrige a transcrição, tira vícios de fala, formata em Markdown e cria um título.
4. **Arquivista** (agente 2) — recebe a árvore de pastas com os títulos das notas existentes e sugere até
   3 destinos (pastas existentes ou uma pasta nova), com motivo e confiança (`src/lib/agents.ts`).
5. **Confirmar** — você edita o texto, escolhe uma sugestão, a pasta atual ou qualquer outra pasta
   (pode criar uma subpasta na hora) e salva.

Pastas podem ter subpastas sem limite. Tudo fica em SQLite no aparelho (`src/lib/db.ts`).

## Backup

Duas camadas, sem servidor:

1. **Exportar / Restaurar** (Configurações > Backup). Gera `katynotes-backup-AAAA-MM-DD-HHMM.zip` e abre o menu de
   compartilhar (Drive, e-mail, arquivos). O zip tem:
   - `backup.json`: cópia completa (pastas, notas, transcrições originais, datas). É o que o app restaura.
   - `markdown/`: cópia legível, uma pasta por pasta e um `.md` por nota (abre no Obsidian, VS Code...).

   Ao restaurar você escolhe **Mesclar** (mantém o que existe, reaproveita pastas com o mesmo caminho e só adiciona
   notas que faltam; pode rodar várias vezes sem duplicar) ou **Substituir tudo**. A restauração roda numa transação:
   se falhar, nada muda. Código: `src/lib/backup.ts`, `backup-db.ts`, `backup-service.ts`.
2. **Backup automático do Android** (Google). `plugins/withBackupRules.js` configura `allowBackup` e as regras de
   extração: só `SQLite/` (o banco) entra. Os modelos do Whisper (centenas de MB) e a chave da API (SecureStore)
   ficam de fora. Quando o app vai para segundo plano ele faz `PRAGMA wal_checkpoint(TRUNCATE)` para o arquivo
   copiado estar consistente. O Android restaura sozinho ao reinstalar o app ou trocar de celular.

## Agente: qualquer API compatível com OpenAI

Em *Configurações* informe **URL base**, **modelo** e **chave**. Há atalhos para:

| Provedor | URL base | Modelo exemplo |
| --- | --- | --- |
| Alibaba Qwen (internacional) | `https://dashscope-intl.aliyuncs.com/compatible-mode/v1` | `qwen-plus` |
| Alibaba Qwen (China) | `https://dashscope.aliyuncs.com/compatible-mode/v1` | `qwen-plus` |
| OpenAI | `https://api.openai.com/v1` | `gpt-4o-mini` |
| OpenRouter | `https://openrouter.ai/api/v1` | `qwen/qwen-2.5-72b-instruct` |
| Groq | `https://api.groq.com/openai/v1` | `llama-3.3-70b-versatile` |
| Ollama na rede local | `http://IP-DO-PC:11434/v1` | `qwen2.5:7b` |

O app chama `POST {URL base}/chat/completions` pedindo JSON (`response_format: json_object`) e repete
sem esse campo se o provedor não suportar. A chave fica no armazenamento seguro do aparelho
(`expo-secure-store`). Também é possível digitar uma nota em vez de falar.

## Rodar

O Whisper usa código nativo, então **não funciona no Expo Go**: é preciso um *development build*.

```bash
npm install
# Opção A — build na nuvem (não precisa de Android Studio):
npx eas-cli@latest build --profile development --platform android   # instale o APK gerado
npx expo start --dev-client
# Opção B — local, com Android Studio/SDK instalado:
npx expo run:android
```

Para um APK "normal" para usar no dia a dia: `npx eas-cli@latest build --profile preview --platform android`.

No iOS: `npx expo run:ios` (Mac com Xcode) ou `eas build --platform ios`.

## Scripts

```bash
npm run typecheck   # TypeScript
npm test            # árvore de pastas, agentes (API simulada), backup e restauração (SQLite real em memória)
```

## Estrutura

```
src/app/            telas (Expo Router)
  index.tsx           pastas e notas da raiz
  folder/[id].tsx     dentro de uma pasta
  record.tsx          gravar → transcrever → agentes → confirmar pasta
  note/[id].tsx       ver/editar/mover/apagar nota
  settings.tsx        API do agente e modelos do Whisper
src/components/     FolderScreen, FolderPicker, componentes de UI
src/lib/            db, whisper, recorder, agents, tree, settings
```
