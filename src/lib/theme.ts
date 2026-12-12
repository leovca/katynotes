import { useColorScheme } from 'react-native';

const light = {
  bg: '#F6F5F2',
  card: '#FFFFFF',
  text: '#1C1B1A',
  muted: '#6E6A64',
  border: '#E4E1DB',
  accent: '#D9480F',
  accentText: '#FFFFFF',
  accentSoft: '#FDE8DE',
  danger: '#C92A2A',
  folder: '#E8A33D',
};

const dark: typeof light = {
  bg: '#141312',
  card: '#1F1E1C',
  text: '#F2F0EC',
  muted: '#A19C94',
  border: '#33312E',
  accent: '#FF6B2C',
  accentText: '#1C1B1A',
  accentSoft: '#3A2418',
  danger: '#FF6B6B',
  folder: '#F0B65A',
};

export type Theme = typeof light;

export function useTheme(): Theme {
  return useColorScheme() === 'dark' ? dark : light;
}

export function formatDate(sqlDate: string): string {
  const d = new Date(sqlDate.replace(' ', 'T') + 'Z');
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}
