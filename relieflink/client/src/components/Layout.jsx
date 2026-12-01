import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

const navItems = [
  { label: 'Dashboard', to: '/dashboard' },
  { label: 'SOS', to: '/sos' },
  { label: 'Results', to: '/results' },
  { label: 'Emergencies', to: '/emergencies' },
];

export default function Layout({ children }) {
  const { user, logout } = useAuth();
  const [profileOpen, setProfileOpen] = useState(false);
  const profileRef = useRef(null);
  const profileButtonRef = useRef(null);
  const location = useLocation();

  useEffect(() => {
    setProfileOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!profileOpen) return undefined;

    const handlePointerDown = (event) => {
      if (!profileRef.current?.contains(event.target)) {
        setProfileOpen(false);
      }
    };
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setProfileOpen(false);
        profileButtonRef.current?.focus();
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [profileOpen]);

  const registrationDate = user?.createdAt
    ? new Date(user.createdAt).toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    })
    : null;

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900">
      <header className="bg-slate-900 text-white shadow-md">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-4">
          <Link to="/" className="text-xl font-bold tracking-wide">ReliefLink</Link>

          <nav className="hidden gap-6 md:flex">
            {navItems.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `font-medium transition ${isActive ? 'text-cyan-300' : 'text-slate-200 hover:text-white'}`
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>

          <div className="flex items-center gap-3">
            {user ? (
              <>
                <div ref={profileRef} className="relative">
                  <button
                    ref={profileButtonRef}
                    type="button"
                    aria-label="Open account profile"
                    aria-expanded={profileOpen}
                    aria-controls="account-profile-menu"
                    onClick={() => setProfileOpen((open) => !open)}
                    className="flex h-10 w-10 items-center justify-center rounded-full border border-slate-600 bg-slate-800 text-cyan-300 transition hover:border-cyan-400 hover:bg-slate-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-400"
                  >
                    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
                      <circle cx="12" cy="8" r="3.5" />
                      <path d="M5 20c.7-3.5 3.1-5.5 7-5.5s6.3 2 7 5.5" />
                    </svg>
                  </button>
                  {profileOpen && (
                    <section
                      id="account-profile-menu"
                      aria-label="Account profile"
                      className="absolute right-0 z-50 mt-3 w-[min(20rem,calc(100vw-2rem))] overflow-hidden rounded-xl border border-slate-200 bg-white text-slate-800 shadow-xl"
                    >
                      <div className="border-b border-slate-100 bg-slate-50 px-4 py-4">
                        <p className="truncate font-semibold text-slate-900">{user.name || 'Account'}</p>
                        <p className="mt-1 break-all text-sm text-slate-600">{user.email}</p>
                      </div>
                      <dl className="space-y-3 px-4 py-4 text-sm">
                        <div className="flex items-start justify-between gap-4">
                          <dt className="text-slate-500">Role</dt>
                          <dd className="text-right font-medium capitalize text-slate-800">{user.role || 'Not available'}</dd>
                        </div>
                        {user.phone && (
                          <div className="flex items-start justify-between gap-4">
                            <dt className="text-slate-500">Phone</dt>
                            <dd className="text-right font-medium text-slate-800">{user.phone}</dd>
                          </div>
                        )}
                        {registrationDate && (
                          <div className="flex items-start justify-between gap-4">
                            <dt className="text-slate-500">Registered</dt>
                            <dd className="text-right font-medium text-slate-800">{registrationDate}</dd>
                          </div>
                        )}
                        {user.approvalStatus && user.approvalStatus !== 'not_required' && (
                          <div className="flex items-start justify-between gap-4">
                            <dt className="text-slate-500">Account status</dt>
                            <dd className="text-right font-medium capitalize text-slate-800">{user.approvalStatus}</dd>
                          </div>
                        )}
                      </dl>
                    </section>
                  )}
                </div>
                <button
                  onClick={logout}
                  className="rounded-md bg-cyan-500 px-3 py-2 text-sm font-medium text-white hover:bg-cyan-400"
                >
                  Logout
                </button>
              </>
            ) : (
              <Link
                to="/login"
                className="rounded-md bg-cyan-500 px-3 py-2 text-sm font-medium text-white hover:bg-cyan-400"
              >
                Login
              </Link>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6">{children}</main>
    </div>
  );
}
