import { useLocalSearchParams } from 'expo-router';
import { ChatThread } from '@nri/mobile';

/** O10, manager side: reply to one owner. */
export default function OwnerChat() {
  const { ownerId } = useLocalSearchParams<{ ownerId: string }>();
  return <ChatThread ownerId={ownerId} intro="Reply within 4 working hours. The owner may be asleep: keep it clear and complete." />;
}
