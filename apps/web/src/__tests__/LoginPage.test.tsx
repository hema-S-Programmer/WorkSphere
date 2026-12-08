import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import LoginPage from '@/app/login/page';
import { Providers } from '@/components/Providers';

const pushMock = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock, replace: vi.fn() }),
}));

describe('LoginPage', () => {
  it('renders demo account selectors and handles failed login safely', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      text: async () => JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'Invalid email or password' } }),
    }) as unknown as typeof fetch;

    render(
      <Providers>
        <LoginPage />
      </Providers>
    );

    fireEvent.click(screen.getByText('Acme PM'));
    expect((screen.getByLabelText(/Work Email/i) as HTMLInputElement).value).toBe('pm@acme.demo');

    fireEvent.click(screen.getByRole('button', { name: /Sign In/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid email or password');
  });
});
