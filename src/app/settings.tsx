import { useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, Text, View } from 'react-native';

import { Button, Card, Field } from '@/components/ui';
import { pingLlm } from '@/lib/agents';
import { DEFAULT_SETTINGS, loadSettings, PROVIDER_PRESETS, saveSettings, type Settings } from '@/lib/settings';
import { useTheme } from '@/lib/theme';
import { deleteModel, downloadModel, isModelDownloaded, WHISPER_MODELS, type WhisperModelId } from '@/lib/whisper';

export default function SettingsScreen() {
  const t = useTheme();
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
    </ScrollView>
  );
}
