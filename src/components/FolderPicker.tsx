import { useState } from 'react';
import { FlatList, Modal, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { allFolderPaths, folderPath, ROOT_LABEL, type Folder } from '@/lib/tree';
import { useTheme } from '@/lib/theme';
import { Button, Field } from './ui';

export type PickedFolder = { existingId: number | null; missing: string[] };

/** Lista todas as pastas (com subpastas recuadas) e permite criar uma subpasta nova. */
export function FolderPicker({
  visible,
  folders,
  initial,
  title = 'Escolher pasta',
  onCancel,
  onPick,
}: {
  visible: boolean;
  folders: Folder[];
  initial?: number | null;
  title?: string;
  onCancel: () => void;
  onPick: (picked: PickedFolder) => void;
}) {
  const t = useTheme();
  const [selected, setSelected] = useState<number | null>(initial ?? null);
  const [newName, setNewName] = useState('');
  const rows = [{ id: null as number | null, path: ROOT_LABEL, depth: -1 }, ...allFolderPaths(folders)];
  const selectedLabel = selected == null ? ROOT_LABEL : folderPath(folders, selected);

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onCancel} onShow={() => { setSelected(initial ?? null); setNewName(''); }}>
      <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }}>
        <View style={{ padding: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text style={{ fontSize: 20, fontWeight: '700', color: t.text }}>{title}</Text>
          <Button title="Fechar" variant="ghost" onPress={onCancel} />
        </View>
        <FlatList
          data={rows}
          keyExtractor={(r) => String(r.id)}
          renderItem={({ item }) => {
            const active = item.id === selected;
            const name = item.id == null ? ROOT_LABEL : item.path.split('/').pop();
            return (
              <Pressable
                onPress={() => setSelected(item.id)}
                style={{
                  paddingVertical: 12,
                  paddingRight: 16,
                  paddingLeft: 16 + (item.depth + 1) * 20,
                  backgroundColor: active ? t.accentSoft : 'transparent',
                  flexDirection: 'row',
                  gap: 10,
                  alignItems: 'center',
                }}
              >
                <Text style={{ fontSize: 18 }}>{item.id == null ? '🏠' : '📁'}</Text>
                <Text style={{ fontSize: 16, color: t.text, fontWeight: active ? '700' : '400', flex: 1 }}>{name}</Text>
                {active ? <Text style={{ color: t.accent, fontWeight: '700' }}>✓</Text> : null}
              </Pressable>
            );
          }}
        />
        <View style={{ padding: 16, gap: 12, borderTopWidth: 1, borderColor: t.border }}>
          <Field
            label={`Nova subpasta em "${selectedLabel}" (opcional)`}
            placeholder="Nome da nova pasta"
            value={newName}
            onChangeText={setNewName}
          />
          <Button
            title={newName.trim() ? `Criar "${newName.trim()}" e usar` : `Usar "${selectedLabel}"`}
            onPress={() => onPick({ existingId: selected, missing: newName.trim() ? [newName.trim()] : [] })}
          />
        </View>
      </SafeAreaView>
    </Modal>
  );
}
