import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import Layout from '../src/components/Layout';

const { mockUseAuth } = vi.hoisted(() => ({ mockUseAuth: vi.fn() }));

vi.mock('../src/context/AuthContext', () => ({
  useAuth: mockUseAuth,
}));

const account = {
  id: 'user-1',
  name: 'Jordan Relief',
  email: 'jordan@example.com',
  role: 'victim',
  phone: '+1 555 0100',
  approvalStatus: 'not_required',
  createdAt: '2025-03-15T12:00:00.000Z',
  password: 'must-not-be-shown',
  resetOtpHash: 'must-not-be-shown',
};

const renderLayout = (initialPath = '/dashboard') => render(
  <MemoryRouter initialEntries={[initialPath]}>
    <Layout><h1>Page content</h1></Layout>
  </MemoryRouter>,
);

describe('account profile dropdown', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('shows the authenticated profile details and closes on outside click', () => {
    mockUseAuth.mockReturnValue({ user: account, logout: vi.fn() });
    renderLayout();

    fireEvent.click(screen.getByRole('button', { name: 'Open account profile' }));

    const profile = screen.getByRole('region', { name: 'Account profile' });
    expect(profile.textContent).toContain('Jordan Relief');
    expect(profile.textContent).toContain('jordan@example.com');
    expect(profile.textContent).toContain('victim');
    expect(profile.textContent).toContain('+1 555 0100');
    expect(profile.textContent).toContain(new Date(account.createdAt).toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    }));
    expect(profile.textContent).not.toContain('must-not-be-shown');

    fireEvent.pointerDown(screen.getByRole('heading', { name: 'Page content' }));
    expect(screen.queryByRole('region', { name: 'Account profile' })).toBeNull();
  });

  it('closes on a second icon click and on navigation, without breaking logout', () => {
    const logout = vi.fn();
    mockUseAuth.mockReturnValue({ user: account, logout });
    renderLayout();

    const profileButton = screen.getByRole('button', { name: 'Open account profile' });
    fireEvent.click(profileButton);
    expect(screen.getByRole('region', { name: 'Account profile' })).toBeTruthy();
    fireEvent.click(profileButton);
    expect(screen.queryByRole('region', { name: 'Account profile' })).toBeNull();

    fireEvent.click(profileButton);
    fireEvent.click(screen.getByRole('link', { name: 'Results' }));
    expect(screen.queryByRole('region', { name: 'Account profile' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Logout' }));
    expect(logout).toHaveBeenCalledOnce();
  });
});
