import { router, Stack, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { Alert, FlatList, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import * as db from '@/lib/db';
import { folderPath, ROOT_LABEL, type Folder } from '@/lib/tree';
import { formatDate, useTheme } from '@/lib/theme';
import { Card, PromptModal } from './ui';

type Row = { kind: 'folder'; folder: Folder; count: number } | { kind: 'note'; note: db.Note };

export function FolderScreen({ folderId }: { folderId: number | null }) {
  const sqlite = useSQLiteContext();
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [folders, setFolders] = useState<Folder[]>([]);
  const [rows, setRows] = useState<Row[]>([]);
  const [prompt, setPrompt] = useState<'new' | 'rename' | null>(null);

  const load = useCallback(async () => {
    const [all, notes, summaries] = await Promise.all([
      db.listFolders(sqlite),
      db.listNotesIn(sqlite, folderId),
      db.listNoteSummaries(sqlite),
    ]);
    setFolders(all);
    const children = all
      .filter((f) => f.parent_id === folderId)
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    const countIn = (id: number) =>
      all.filter((f) => f.parent_id === id).length + summaries.filter((n) => n.folder_id === id).length;
    setRows([
      ...children.map((folder) => ({ kind: 'folder' as const, folder, count: countIn(folder.id) })),
      ...notes.map((note) => ({ kind: 'note' as const, note })),
    ]);
  }, [sqlite, folderId]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const current = folders.find((f) => f.id === folderId);
  const title = folderId == null ? 'Notas' : current?.name ?? '';
  const path = folderId == null ? '' : folderPath(folders, folderId);

  const folderMenu = () =>
    Alert.alert(current?.name ?? 'Pasta', undefined, [
      { text: 'Renomear', onPress: () => setPrompt('rename') },
      {
        text: 'Apagar pasta',
        style: 'destructive',
        onPress: () =>
          Alert.alert('Apagar pasta?', 'A pasta, as subpastas e todas as notas dentro dela serão apagadas.', [
            { text: 'Cancelar', style: 'cancel' },
            {
              text: 'Apagar',
              style: 'destructive',
              onPress: async () => {
                await db.deleteFolder(sqlite, folderId!);
                router.back();
              },
            },
          ]),
      },
      { text: 'Cancelar', style: 'cancel' },
    ]);

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <Stack.Screen
        options={{
          title,
          headerRight: () => (
            <View style={{ flexDirection: 'row', gap: 18 }}>
              <Pressable hitSlop={10} onPress={() => setPrompt('new')} accessibilityLabel="Nova pasta">
                <Text style={{ fontSize: 22, color: t.accent }}>＋📁</Text>
              </Pressable>
              {folderId == null ? (
                <Pressable hitSlop={10} onPress={() => router.push('/settings')} accessibilityLabel="Configurações">
                  <Text style={{ fontSize: 22 }}>⚙️</Text>
                </Pressable>
              ) : (
                <Pressable hitSlop={10} onPress={folderMenu} accessibilityLabel="Opções da pasta">
                  <Text style={{ fontSize: 22, color: t.text }}>⋯</Text>
                </Pressable>
              )}
            </View>
          ),
        }}
      />
      <FlatList
        data={rows}
        keyExtractor={(r) => (r.kind === 'folder' ? `f${r.folder.id}` : `n${r.note.id}`)}
        contentContainerStyle={{ padding: 16, gap: 10, paddingBottom: 140 }}
        ListHeaderComponent={
          path ? <Text style={{ color: t.muted, marginBottom: 4 }}>{`${ROOT_LABEL} / ${path.split('/').join(' / ')}`}</Text> : undefined
        }
        ListEmptyComponent={
          <View style={{ alignItems: 'center', marginTop: 80, gap: 8, paddingHorizontal: 24 }}>
            <Text style={{ fontSize: 48 }}>🎙️</Text>
            <Text style={{ color: t.text, fontSize: 18, fontWeight: '600' }}>Nada aqui ainda</Text>
            <Text style={{ color: t.muted, textAlign: 'center' }}>
              Toque no botão abaixo e fale sua nota. O app transcreve, organiza e pergunta onde guardar.
            </Text>
          </View>
        }
        renderItem={({ item }) =>
          item.kind === 'folder' ? (
            <Card onPress={() => router.push(`/folder/${item.folder.id}`)} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <Text style={{ fontSize: 26 }}>📁</Text>
              <Text style={{ flex: 1, fontSize: 17, fontWeight: '600', color: t.text }}>{item.folder.name}</Text>
              <Text style={{ color: t.muted }}>{item.count}</Text>
              <Text style={{ color: t.muted, fontSize: 18 }}>›</Text>
            </Card>
          ) : (
            <Card onPress={() => router.push(`/note/${item.note.id}`)} style={{ gap: 4 }}>
              <Text style={{ fontSize: 17, fontWeight: '600', color: t.text }} numberOfLines={1}>
                {item.note.title}
              </Text>
              <Text style={{ color: t.muted }} numberOfLines={2}>
                {item.note.content}
              </Text>
              <Text style={{ color: t.muted, fontSize: 12, marginTop: 2 }}>{formatDate(item.note.updated_at)}</Text>
            </Card>
          )
        }
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Gravar nota"
        onPress={() => router.push(folderId == null ? '/record' : `/record?folder=${folderId}`)}
        style={({ pressed }) => ({
          position: 'absolute',
          alignSelf: 'center',
          bottom: insets.bottom + 24,
          height: 76,
          paddingHorizontal: 28,
          borderRadius: 38,
          backgroundColor: t.accent,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 10,
          opacity: pressed ? 0.85 : 1,
          shadowColor: '#000',
          shadowOpacity: 0.2,
          shadowRadius: 12,
          shadowOffset: { width: 0, height: 4 },
          elevation: 6,
        })}
      >
        <Text style={{ fontSize: 28 }}>🎙️</Text>
        <Text style={{ color: t.accentText, fontSize: 18, fontWeight: '700' }}>Gravar nota</Text>
      </Pressable>
      <PromptModal
        visible={prompt !== null}
        title={prompt === 'rename' ? 'Renomear pasta' : 'Nova pasta'}
        initial={prompt === 'rename' ? current?.name : ''}
        confirmLabel={prompt === 'rename' ? 'Salvar' : 'Criar'}
        onCancel={() => setPrompt(null)}
        onConfirm={async (name) => {
          if (prompt === 'rename' && folderId != null) await db.renameFolder(sqlite, folderId, name);
          else await db.createFolder(sqlite, name, folderId);
          setPrompt(null);
          void load();
        }}
      />
    </View>
  );
}
