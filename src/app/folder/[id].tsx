import { useLocalSearchParams } from 'expo-router';

import { FolderScreen } from '@/components/FolderScreen';

export default function FolderRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <FolderScreen folderId={Number(id)} />;
}
