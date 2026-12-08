'use client';

import React, { createContext, useContext, useEffect, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthSession, getStoredSession, saveSession } from '@/lib/api';

interface AuthContextValue {
  session: AuthSession | null;
  setSession: (next: AuthSession | null) => void;
  switchOrg: (orgId: string) => void;
  ready: boolean;
}

const AuthContext = createContext<AuthContextValue>({
  session: null,
  setSession: () => undefined,
  switchOrg: () => undefined,
  ready: false,
});

export function useAuth() {
  return useContext(AuthContext);
}

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { staleTime: 10_000, retry: 1 },
        },
      })
  );
  const [session, setSessionState] = useState<AuthSession | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setSessionState(getStoredSession());
    setReady(true);
  }, []);

  const setSession = (next: AuthSession | null) => {
    saveSession(next);
    setSessionState(next);
  };

  const switchOrg = (orgId: string) => {
    if (!session) return;
    const updated = { ...session, activeOrgId: orgId };
    saveSession(updated);
    setSessionState(updated);
    queryClient.invalidateQueries();
  };

  return (
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider value={{ session, setSession, switchOrg, ready }}>
        {children}
      </AuthContext.Provider>
    </QueryClientProvider>
  );
}
