import { ChatThread, useProfile } from '@nri/mobile';

/** O10: the owner's conversation with their named manager and the office. */
export default function Chat() {
  const me = useProfile();
  return (
    <ChatThread
      ownerId={me.id}
      intro="Your manager replies between 9 AM and 9 PM India time. For an emergency at the home, they call the tenant and the vendor first and tell you here."
    />
  );
}
