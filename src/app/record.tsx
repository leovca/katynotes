import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
} from 'react-native';

import { FolderPicker, type PickedFolder } from '@/components/FolderPicker';
import { Button, Card, Field } from '@/components/ui';
import { organizeNote, suggestFolders, type FolderSuggestion } from '@/lib/agents';
import * as db from '@/lib/db';
import { ensureMicPermission, PcmRecorder } from '@/lib/recorder';
import { loadSettings, type Settings } from '@/lib/settings';
import { useTheme } from '@/lib/theme';
import { folderPath, ROOT_LABEL, type Folder } from '@/lib/tree';
import { isModelDownloaded, transcribePcm } from '@/lib/whisper';

type Phase = 'idle' | 'recording' | 'transcribing' | 'organizing' | 'classifying' | 'review' | 'typing';

type Option = PickedFolder & { key: string; reason?: string; confidence?: number; tag?: string };

function optionLabel(folders: Folder[], o: PickedFolder): string {
  const base = o.existingId == null ? '' : folderPath(folders, o.existingId);
  const full = [base, ...o.missing].filter(Boolean).join(' / ');
  return full ? full.split('/').join(' / ') : ROOT_LABEL;
}

const sameTarget = (a: PickedFolder, b: PickedFolder) =>
  a.existingId === b.existingId && a.missing.join('/').toLowerCase() === b.missing.join('/').toLowerCase();

export default function RecordScreen() {
  const sqlite = useSQLiteContext();
  const t = useTheme();
  const params = useLocalSearchParams<{ folder?: string }>();
  const hintFolder = params.folder ? Number(params.folder) : null;

  const [settings, setSettings] = useState<Settings | null>(null);
  const [phase, setPhase] = useState<Phase>('idle');
  const [seconds, setSeconds] = useState(0);
  const [progress, setProgress] = useState(0);
  const [transcript, setTranscript] = useState('');
  const [typed, setTyped] = useState('');
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [showTranscript, setShowTranscript] = useState(false);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [options, setOptions] = useState<Option[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const recorder = useRef(new PcmRecorder());
  const level = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    void loadSettings().then(setSettings);
    void db.listFolders(sqlite).then(setFolders);
  }, [sqlite]);

  // Cronômetro da gravação.
  useEffect(() => {
    if (phase !== 'recording') return;
    const start = Date.now();
    const id = setInterval(() => setSeconds(Math.floor((Date.now() - start) / 1000)), 250);
    return () => clearInterval(id);
  }, [phase]);

  // Se a tela fechar no meio da gravação, para o microfone.
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  useEffect(
    () => () => {
      if (phaseRef.current === 'recording') void recorder.current.stop().catch(() => {});
    },
    [],
  );

  const modelReady = settings ? isModelDownloaded(settings.whisperModel) : false;
  const llmReady = !!settings?.baseUrl && !!settings?.model;

  async function startRecording() {
    if (!settings) return;
    if (!modelReady) {
      Alert.alert('Modelo do Whisper', 'Baixe um modelo de transcrição nas Configurações primeiro.', [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Abrir Configurações', onPress: () => router.push('/settings') },
      ]);
      return;
    }
    if (!(await ensureMicPermission())) {
      Alert.alert('Sem acesso ao microfone', 'Permita o uso do microfone nas configurações do sistema.');
      return;
    }
    setError(null);
    setSeconds(0);
    try {
      await recorder.current.start((v) =>
        Animated.timing(level, { toValue: v, duration: 120, useNativeDriver: true }).start(),
      );
      setPhase('recording');
    } catch (e) {
      setError(`Não foi possível gravar: ${String(e)}`);
    }
  }

  async function stopRecording() {
    if (!settings) return;
    const { pcm, seconds: duration } = await recorder.current.stop();
    level.setValue(0);
    if (duration < 0.5) {
      setPhase('idle');
      setError('Gravação muito curta.');
      return;
    }
    setPhase('transcribing');
    setProgress(0);
    try {
      const text = await transcribePcm(settings.whisperModel, pcm, setProgress);
      if (!text) {
        setPhase('idle');
        setError('Não entendi nada na gravação. Tente falar mais perto do microfone.');
        return;
      }
      await runAgents(text);
    } catch (e) {
      setPhase('idle');
      setError(`Erro na transcrição: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  async function runAgents(text: string) {
    if (!settings) return;
    setTranscript(text);
    setError(null);
    const allFolders = await db.listFolders(sqlite);
    setFolders(allFolders);
    const hintOption: Option[] =
      hintFolder != null ? [{ key: 'hint', existingId: hintFolder, missing: [], tag: 'Pasta atual' }] : [];

    if (!llmReady) {
      setTitle(text.slice(0, 60));
      setContent(text);
      setOptions(hintOption);
      setSelected(hintOption[0]?.key ?? null);
      setError('Configure a API do agente nas Configurações para organizar e sugerir pastas automaticamente.');
      setPhase('review');
      return;
    }

    let note = { title: text.slice(0, 60), content: text };
    try {
      setPhase('organizing');
      note = await organizeNote(settings, text);
    } catch (e) {
      setError(`Redator: ${e instanceof Error ? e.message : String(e)}`);
    }
    setTitle(note.title);
    setContent(note.content);

    let suggestions: FolderSuggestion[] = [];
    try {
      setPhase('classifying');
      const summaries = await db.listNoteSummaries(sqlite);
      suggestions = await suggestFolders(settings, note, allFolders, summaries);
    } catch (e) {
      setError((prev) => prev ?? `Arquivista: ${e instanceof Error ? e.message : String(e)}`);
    }
    const opts: Option[] = suggestions.map((s, i) => ({
      key: `s${i}`,
      existingId: s.existingId,
      missing: s.missing,
      reason: s.reason,
      confidence: s.confidence,
      tag: s.missing.length ? 'Pasta nova' : undefined,
    }));
    for (const h of hintOption) if (!opts.some((o) => sameTarget(o, h))) opts.push(h);
    setOptions(opts);
    setSelected(opts[0]?.key ?? null);
    setPhase('review');
  }

  async function save() {
    const option = options.find((o) => o.key === selected);
    if (!option) {
      Alert.alert('Escolha uma pasta', 'Confirme onde a nota deve ser guardada.');
      return;
    }
    setSaving(true);
    try {
      const folderId = await db.ensurePath(sqlite, option.existingId, option.missing);
      const id = await db.createNote(sqlite, {
        folderId,
        title: title.trim() || 'Sem título',
        content,
        transcript,
      });
      router.replace(`/note/${id}`);
    } catch (e) {
      setSaving(false);
      Alert.alert('Erro ao salvar', String(e));
    }
  }

  function addCustom(picked: PickedFolder) {
    setPickerOpen(false);
    const existing = options.find((o) => sameTarget(o, picked));
    if (existing) {
      setSelected(existing.key);
      return;
    }
    const custom: Option = { ...picked, key: `c${Date.now()}`, tag: picked.missing.length ? 'Pasta nova' : 'Sua escolha' };
    setOptions((prev) => [...prev, custom]);
    setSelected(custom.key);
  }

  if (!settings) {
    return <ActivityIndicator style={{ flex: 1 }} color={t.accent} />;
  }

  // ---------- Revisão: editar e confirmar a pasta ----------
  if (phase === 'review') {
    const chosen = options.find((o) => o.key === selected);
    return (
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 48 }} keyboardShouldPersistTaps="handled">
          {error ? (
            <Card style={{ borderColor: t.danger }}>
              <Text style={{ color: t.danger }}>{error}</Text>
              {llmReady ? <Button title="Tentar de novo" variant="ghost" onPress={() => void runAgents(transcript)} /> : null}
            </Card>
          ) : null}
          <Field label="Título" value={title} onChangeText={setTitle} />
          <Field
            label="Nota"
            value={content}
            onChangeText={setContent}
            multiline
            style={{ minHeight: 160, textAlignVertical: 'top' }}
          />
          <Pressable onPress={() => setShowTranscript((v) => !v)}>
            <Text style={{ color: t.accent, fontWeight: '600' }}>
              {showTranscript ? '▾ Ocultar transcrição original' : '▸ Ver transcrição original'}
            </Text>
          </Pressable>
          {showTranscript ? <Text style={{ color: t.muted, fontStyle: 'italic' }}>{transcript}</Text> : null}

          <Text style={{ fontSize: 20, fontWeight: '700', color: t.text, marginTop: 8 }}>Onde guardar?</Text>
          {options.length === 0 ? (
            <Text style={{ color: t.muted }}>Nenhuma sugestão. Escolha uma pasta abaixo.</Text>
          ) : null}
          {options.map((o) => (
            <Card key={o.key} selected={o.key === selected} onPress={() => setSelected(o.key)} style={{ gap: 4 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <Text style={{ fontSize: 18 }}>{o.key === selected ? '◉' : '○'}</Text>
                <Text style={{ flex: 1, fontSize: 16, fontWeight: '600', color: t.text }}>{optionLabel(folders, o)}</Text>
                {o.confidence != null ? (
                  <Text style={{ color: t.muted, fontSize: 13 }}>{Math.round(o.confidence * 100)}%</Text>
                ) : null}
              </View>
              {o.tag ? <Text style={{ color: t.accent, fontSize: 12, fontWeight: '700', marginLeft: 28 }}>{o.tag.toUpperCase()}</Text> : null}
              {o.reason ? <Text style={{ color: t.muted, marginLeft: 28 }}>{o.reason}</Text> : null}
            </Card>
          ))}
          <Button title="Escolher outra pasta…" variant="secondary" onPress={() => setPickerOpen(true)} />
          <Button
            title={chosen ? `Salvar em ${optionLabel(folders, chosen)}` : 'Salvar'}
            onPress={() => void save()}
            loading={saving}
            disabled={!chosen}
          />
        </ScrollView>
        <FolderPicker
          visible={pickerOpen}
          folders={folders}
          initial={chosen?.existingId ?? hintFolder}
          title="Guardar em…"
          onCancel={() => setPickerOpen(false)}
          onPick={addCustom}
        />
      </KeyboardAvoidingView>
    );
  }

  // ---------- Digitar em vez de falar ----------
  if (phase === 'typing') {
    return (
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={{ padding: 16, gap: 16 }} keyboardShouldPersistTaps="handled">
          <Field
            label="Sua nota"
            placeholder="Escreva do jeito que vier; o agente organiza."
            value={typed}
            onChangeText={setTyped}
            multiline
            autoFocus
            style={{ minHeight: 200, textAlignVertical: 'top' }}
          />
          <Button title="Organizar" disabled={!typed.trim()} onPress={() => void runAgents(typed.trim())} />
          <Button title="Voltar para o microfone" variant="ghost" onPress={() => setPhase('idle')} />
        </ScrollView>
      </KeyboardAvoidingView>
    );
  }

  // ---------- Gravação e processamento ----------
  const busy = phase === 'transcribing' || phase === 'organizing' || phase === 'classifying';
  const status =
    phase === 'recording'
      ? `Gravando… ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
      : phase === 'transcribing'
        ? `Transcrevendo no aparelho… ${progress}%`
        : phase === 'organizing'
          ? 'Redator organizando o texto…'
          : phase === 'classifying'
            ? 'Arquivista procurando a melhor pasta…'
            : 'Toque para falar';
  const scale = level.interpolate({ inputRange: [0, 1], outputRange: [1, 1.35] });

  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 28 }}>
      {!modelReady ? (
        <Card style={{ alignSelf: 'stretch', gap: 8 }}>
          <Text style={{ color: t.text, fontWeight: '600' }}>Falta baixar o modelo do Whisper</Text>
          <Text style={{ color: t.muted }}>A transcrição roda no aparelho. Baixe o modelo uma vez nas Configurações.</Text>
          <Button title="Abrir Configurações" variant="ghost" onPress={() => router.push('/settings')} />
        </Card>
      ) : null}
      <View style={{ width: 200, height: 200, alignItems: 'center', justifyContent: 'center' }}>
        {phase === 'recording' ? (
          <Animated.View
            style={{
              position: 'absolute',
              width: 180,
              height: 180,
              borderRadius: 90,
              backgroundColor: t.accentSoft,
              transform: [{ scale }],
            }}
          />
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={phase === 'recording' ? 'Parar gravação' : 'Começar gravação'}
          disabled={busy}
          onPress={() => void (phase === 'recording' ? stopRecording() : startRecording())}
          style={({ pressed }) => ({
            width: 150,
            height: 150,
            borderRadius: 75,
            backgroundColor: busy ? t.border : t.accent,
            alignItems: 'center',
            justifyContent: 'center',
            opacity: pressed ? 0.85 : 1,
          })}
        >
          {busy ? (
            <ActivityIndicator size="large" color={t.accent} />
          ) : (
            <Text style={{ fontSize: phase === 'recording' ? 44 : 60, color: t.accentText }}>
              {phase === 'recording' ? '■' : '🎙️'}
            </Text>
          )}
        </Pressable>
      </View>
      <Text style={{ fontSize: 18, color: t.text, fontWeight: '600', textAlign: 'center' }}>{status}</Text>
      {phase === 'recording' ? <Text style={{ color: t.muted }}>Toque de novo para terminar</Text> : null}
      {error ? <Text style={{ color: t.danger, textAlign: 'center' }}>{error}</Text> : null}
      {phase === 'idle' ? (
        <Button title="Prefiro digitar" variant="ghost" onPress={() => setPhase('typing')} />
      ) : null}
    </View>
  );
}
