import { Stack } from 'expo-router';
import { SQLiteProvider, useSQLiteContext } from 'expo-sqlite';
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { StatusBar } from 'expo-status-bar';

import { migrate } from '@/lib/db';
import { useTheme } from '@/lib/theme';

/** Ao ir para segundo plano, grava o log (WAL) no arquivo principal: o backup do Android copia um banco consistente. */
function CheckpointOnBackground() {
  const db = useSQLiteContext();
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background') void db.execAsync('PRAGMA wal_checkpoint(TRUNCATE);').catch(() => {});
    });
    return () => sub.remove();
  }, [db]);
  return null;
}

export default function RootLayout() {
  const t = useTheme();
  return (
    <SQLiteProvider databaseName="notas.db" onInit={migrate}>
      <CheckpointOnBackground />
      <StatusBar style="auto" />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: t.bg },
          headerTintColor: t.text,
          headerShadowVisible: false,
          contentStyle: { backgroundColor: t.bg },
        }}
      >
        <Stack.Screen name="record" options={{ title: 'Nova nota', presentation: 'modal' }} />
        <Stack.Screen name="settings" options={{ title: 'Configurações' }} />
        <Stack.Screen name="note/[id]" options={{ title: '' }} />
      </Stack>
    </SQLiteProvider>
  );
}
