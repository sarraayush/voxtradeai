'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import { IncomingCallModal } from '@/components/VoiceCall/IncomingCallModal';
import { useVoxTradeStore } from '@/lib/store';

export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            refetchOnWindowFocus: false,
          },
        },
      })
  );

  const tickMarket = useVoxTradeStore((s) => s.tickMarket);

  useEffect(() => {
    const id = setInterval(() => {
      tickMarket();
    }, 2500);
    return () => clearInterval(id);
  }, [tickMarket]);

  return (
    <QueryClientProvider client={queryClient}>
      {children}
      <IncomingCallModal />
    </QueryClientProvider>
  );
}
