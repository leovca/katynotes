import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, Text, View } from 'react-native';

import { Button, Card, Field } from '@/components/ui';
import { pingLlm } from '@/lib/agents';
import { BackupError, type BackupData } from '@/lib/backup';
import { exportBackup, pickBackup, restoreFromBackup } from '@/lib/backup-service';
import { DEFAULT_SETTINGS, loadSettings, PROVIDER_PRESETS, saveSettings, type Settings } from '@/lib/settings';
import { useTheme } from '@/lib/theme';
import { deleteModel, downloadModel, isModelDownloaded, WHISPER_MODELS, type WhisperModelId } from '@/lib/whisper';

function formatWhen(iso: string): string {
  return new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export default function SettingsScreen() {
  const t = useTheme();
  const sqlite = useSQLiteContext();
  const [backupBusy, setBackupBusy] = useState<'export' | 'restore' | null>(null);
  const [s, setS] = useState<Settings>(DEFAULT_SETTINGS);
  const [loaded, setLoaded] = useState(false);
  const [testing, setTesting] = useState(false);
  const [downloading, setDownloading] = useState<{ id: WhisperModelId; pct: number } | null>(null);
  const [, refresh] = useState(0);

  useEffect(() => {
    void loadSettings().then((v) => {
      setS(v);
      setLoaded(true);
    });
  }, []);

  const update = (patch: Partial<Settings>) => {
    const next = { ...s, ...patch };
    setS(next);
    void saveSettings(next);
  };

  const test = async () => {
    setTesting(true);
    try {
      await pingLlm(s);
      Alert.alert('Tudo certo', `O modelo ${s.model} respondeu.`);
    } catch (e) {
      Alert.alert('Falhou', e instanceof Error ? e.message : String(e));
    } finally {
      setTesting(false);
    }
  };

  const download = async (id: WhisperModelId) => {
    setDownloading({ id, pct: 0 });
    try {
      await downloadModel(id, (f) => setDownloading({ id, pct: Math.round(f * 100) }));
      update({ whisperModel: id });
    } catch (e) {
      Alert.alert('Erro no download', String(e));
    } finally {
      setDownloading(null);
      refresh((n) => n + 1);
    }
  };

  const doExport = async () => {
    setBackupBusy('export');
    try {
      const { folders, notes } = await exportBackup(sqlite);
      update({ lastBackupAt: new Date().toISOString() });
      Alert.alert('Backup gerado', `${plural(notes, 'nota', 'notas')} e ${plural(folders, 'pasta', 'pastas')}. Escolha onde guardar no menu que abriu (Drive, e-mail, arquivos...).`);
    } catch (e) {
      Alert.alert('Não foi possível gerar o backup', e instanceof Error ? e.message : String(e));
    } finally {
      setBackupBusy(null);
    }
  };

  const runRestore = async (data: BackupData, mode: 'merge' | 'replace') => {
    setBackupBusy('restore');
    try {
      const r = await restoreFromBackup(sqlite, data, mode);
      const parts = [`${plural(r.notesCreated, 'nota restaurada', 'notas restauradas')}`, `${plural(r.foldersCreated, 'pasta criada', 'pastas criadas')}`];
      if (r.notesSkipped) parts.push(`${plural(r.notesSkipped, 'nota já existia', 'notas já existiam')}`);
      Alert.alert('Backup restaurado', parts.join(' · '));
    } catch (e) {
      Alert.alert('Falha ao restaurar', `Nada foi alterado. ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBackupBusy(null);
    }
  };

  const doRestore = async () => {
    setBackupBusy('restore');
    let data: BackupData | null;
    try {
      data = await pickBackup();
    } catch (e) {
      setBackupBusy(null);
      Alert.alert('Arquivo inválido', e instanceof BackupError ? e.message : `Não consegui ler o arquivo. ${String(e)}`);
      return;
    }
    setBackupBusy(null);
    if (!data) return;
    const when = data.exportedAt ? ` de ${formatWhen(data.exportedAt)}` : '';
    Alert.alert(
      `Backup${when}`,
      `Contém ${plural(data.notes.length, 'nota', 'notas')} e ${plural(data.folders.length, 'pasta', 'pastas')}.\n\nMesclar mantém o que você tem e só adiciona o que falta. Substituir apaga tudo que está no app agora.`,
      [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Mesclar', onPress: () => void runRestore(data, 'merge') },
        {
          text: 'Substituir tudo',
          style: 'destructive',
          onPress: () =>
            Alert.alert('Apagar tudo e restaurar?', 'Todas as notas e pastas atuais serão substituídas pelas do backup. Isso não pode ser desfeito.', [
              { text: 'Cancelar', style: 'cancel' },
              { text: 'Substituir', style: 'destructive', onPress: () => void runRestore(data, 'replace') },
            ]),
        },
      ],
    );
  };

  if (!loaded) return null;

  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 48 }} keyboardShouldPersistTaps="handled">
      <Text style={{ fontSize: 20, fontWeight: '700', color: t.text }}>Agente (API compatível com OpenAI)</Text>
      <Text style={{ color: t.muted }}>
        Qualquer provedor com o endpoint /chat/completions: Alibaba Qwen, OpenAI, OpenRouter, Groq, Ollama…
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {PROVIDER_PRESETS.map((p) => {
          const active = p.baseUrl === s.baseUrl;
          return (
            <Pressable
              key={p.label}
              onPress={() => update({ baseUrl: p.baseUrl, model: p.model })}
              style={{
                paddingHorizontal: 12,
                paddingVertical: 8,
                borderRadius: 20,
                borderWidth: 1,
                borderColor: active ? t.accent : t.border,
                backgroundColor: active ? t.accentSoft : t.card,
              }}
            >
              <Text style={{ color: t.text }}>{p.label}</Text>
            </Pressable>
          );
        })}
      </View>
      <Field label="URL base" value={s.baseUrl} onChangeText={(baseUrl) => update({ baseUrl })} autoCapitalize="none" autoCorrect={false} keyboardType="url" />
      <Field label="Modelo" value={s.model} onChangeText={(model) => update({ model })} autoCapitalize="none" autoCorrect={false} />
      <Field
        label="Chave da API"
        value={s.apiKey}
        onChangeText={(apiKey) => update({ apiKey })}
        autoCapitalize="none"
        autoCorrect={false}
        secureTextEntry
        placeholder="sk-… (vazio para Ollama local)"
      />
      <Text style={{ color: t.muted, fontSize: 12 }}>A chave fica guardada no armazenamento seguro do aparelho.</Text>
      <Button title="Testar conexão" variant="secondary" onPress={() => void test()} loading={testing} />

      <Text style={{ fontSize: 20, fontWeight: '700', color: t.text, marginTop: 16 }}>Transcrição (Whisper no aparelho)</Text>
      <Text style={{ color: t.muted }}>
        O áudio nunca sai do celular. Baixe um modelo uma vez (use Wi-Fi). Para português, o Small costuma ser o melhor equilíbrio.
      </Text>
      {(Object.keys(WHISPER_MODELS) as WhisperModelId[]).map((id) => {
        const ready = isModelDownloaded(id);
        const active = s.whisperModel === id;
        const isDownloading = downloading?.id === id;
        return (
          <Card key={id} selected={active && ready} onPress={ready ? () => update({ whisperModel: id }) : undefined} style={{ gap: 8 }}>
            <Text style={{ color: t.text, fontWeight: '600' }}>
              {active && ready ? '◉ ' : '○ '}
              {WHISPER_MODELS[id].label}
            </Text>
            {isDownloading ? (
              <Text style={{ color: t.muted }}>Baixando… {downloading.pct}%</Text>
            ) : ready ? (
              <Button
                title="Apagar do aparelho"
                variant="danger"
                onPress={() => {
                  deleteModel(id);
                  refresh((n) => n + 1);
                }}
              />
            ) : (
              <Button title="Baixar" variant="secondary" disabled={!!downloading} onPress={() => void download(id)} />
            )}
          </Card>
        );
      })}

      <Text style={{ fontSize: 20, fontWeight: '700', color: t.text, marginTop: 16 }}>Backup</Text>
      <Text style={{ color: t.muted }}>
        Gera um arquivo .zip com todas as pastas e notas (e uma cópia legível em Markdown). Guarde no Drive ou mande para você mesmo.
        {s.lastBackupAt ? `\nÚltimo backup gerado: ${formatWhen(s.lastBackupAt)}.` : '\nVocê ainda não gerou nenhum backup.'}
      </Text>
      <Button title="Exportar backup" onPress={() => void doExport()} loading={backupBusy === 'export'} disabled={backupBusy !== null} />
      <Button title="Restaurar backup" variant="secondary" onPress={() => void doRestore()} loading={backupBusy === 'restore'} disabled={backupBusy !== null} />
      <Text style={{ color: t.muted, fontSize: 12 }}>
        No Android, o banco de notas também é copiado automaticamente para o seu Backup do Google e volta ao reinstalar o app ou trocar de celular. A chave da API e os modelos do Whisper não entram: digite a chave e baixe o modelo de novo.
      </Text>
    </ScrollView>
  );
}
