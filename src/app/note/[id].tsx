import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text } from 'react-native';

import { FolderPicker } from '@/components/FolderPicker';
import { Button, Field } from '@/components/ui';
import * as db from '@/lib/db';
import { formatDate, useTheme } from '@/lib/theme';
import { folderPath, ROOT_LABEL, type Folder } from '@/lib/tree';

export default function NoteScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const noteId = Number(id);
  const sqlite = useSQLiteContext();
  const t = useTheme();
  const [note, setNote] = useState<db.Note | null>(null);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [showTranscript, setShowTranscript] = useState(false);

  const load = useCallback(async () => {
    const [n, f] = await Promise.all([db.getNote(sqlite, noteId), db.listFolders(sqlite)]);
    setFolders(f);
    setNote(n);
    if (n) {
      setTitle(n.title);
      setContent(n.content);
    }
  }, [sqlite, noteId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!note) return null;
  const dirty = title !== note.title || content !== note.content;
  const path = note.folder_id == null ? ROOT_LABEL : folderPath(folders, note.folder_id).split('/').join(' / ');

  const save = async () => {
    await db.updateNote(sqlite, noteId, title || 'Sem título', content);
    await load();
  };

  const remove = () =>
    Alert.alert('Apagar nota?', 'Essa ação não pode ser desfeita.', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Apagar',
        style: 'destructive',
        onPress: async () => {
          await db.deleteNote(sqlite, noteId);
          router.back();
        },
      },
    ]);

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Stack.Screen
        options={{
          title: '',
          headerRight: () => (
            <Pressable hitSlop={10} onPress={remove} accessibilityLabel="Apagar nota">
              <Text style={{ fontSize: 20 }}>🗑️</Text>
            </Pressable>
          ),
        }}
      />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 48 }} keyboardShouldPersistTaps="handled">
        <Pressable onPress={() => setPickerOpen(true)}>
          <Text style={{ color: t.accent, fontWeight: '600' }}>📁 {path} · Mover</Text>
        </Pressable>
        <Field value={title} onChangeText={setTitle} style={{ fontSize: 22, fontWeight: '700' }} />
        <Field value={content} onChangeText={setContent} multiline style={{ minHeight: 260, textAlignVertical: 'top', lineHeight: 22 }} />
        {dirty ? <Button title="Salvar alterações" onPress={() => void save()} /> : null}
        <Text style={{ color: t.muted, fontSize: 12 }}>
          Criada {formatDate(note.created_at)} · Editada {formatDate(note.updated_at)}
        </Text>
        {note.transcript ? (
          <>
            <Pressable onPress={() => setShowTranscript((v) => !v)}>
              <Text style={{ color: t.accent, fontWeight: '600' }}>
                {showTranscript ? '▾ Ocultar transcrição original' : '▸ Ver transcrição original'}
              </Text>
            </Pressable>
            {showTranscript ? <Text style={{ color: t.muted, fontStyle: 'italic' }}>{note.transcript}</Text> : null}
          </>
        ) : null}
      </ScrollView>
      <FolderPicker
        visible={pickerOpen}
        folders={folders}
        initial={note.folder_id}
        title="Mover para…"
        onCancel={() => setPickerOpen(false)}
        onPick={async ({ existingId, missing }) => {
          setPickerOpen(false);
          const target = await db.ensurePath(sqlite, existingId, missing);
          await db.moveNote(sqlite, noteId, target);
          await load();
        }}
      />
    </KeyboardAvoidingView>
  );
}
