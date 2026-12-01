import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';

const API = `${import.meta.env.VITE_API_URL || '/api'}/auth`;

export default function ForgotPasswordPage() {
  const navigate = useNavigate();
  const [step, setStep] = useState(1);
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (!cooldown) return undefined;
    const timer = window.setInterval(() => setCooldown((value) => Math.max(0, value - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  const requestOtp = async (event) => {
    event?.preventDefault();
    setLoading(true);
    setError('');
    setMessage('');
    try {
      const response = await fetch(`${API}/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Unable to send OTP');
      setMessage(data.message);
      setStep(2);
      setCooldown(60);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const verifyOtp = async (event) => {
    event.preventDefault();
    setLoading(true);
    setError('');
    try {
      const response = await fetch(`${API}/verify-reset-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, otp }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'OTP verification failed');
      setResetToken(data.resetToken);
      setStep(3);
      setMessage('Identity verified. Enter a new password.');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const resetPassword = async (event) => {
    event.preventDefault();
    setError('');
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setLoading(true);
    try {
      const response = await fetch(`${API}/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, resetToken, password, confirmPassword }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Password reset failed');
      setMessage('Password reset successful. Redirecting to login...');
      window.setTimeout(() => navigate('/login', { replace: true }), 1200);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-[80vh] items-center justify-center px-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <h1 className="mb-2 text-2xl font-bold text-slate-900">Reset your password</h1>
        <p className="mb-6 text-sm text-slate-500">Step {step} of 3</p>
        {error && <div className="mb-4 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</div>}
        {message && <div className="mb-4 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">{message}</div>}

        {step === 1 && (
          <form onSubmit={requestOtp} className="space-y-4">
            <div>
              <label htmlFor="reset-email" className="mb-1 block text-sm font-medium text-slate-700">Registered email</label>
              <input id="reset-email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} required className="w-full rounded-lg border border-slate-300 px-3 py-2 outline-none focus:border-cyan-500" />
            </div>
            <button type="submit" disabled={loading} className="w-full rounded-lg bg-cyan-600 px-4 py-2.5 font-medium text-white disabled:cursor-not-allowed disabled:opacity-70">{loading ? 'Sending...' : 'Send OTP'}</button>
          </form>
        )}

        {step === 2 && (
          <form onSubmit={verifyOtp} className="space-y-4">
            <div>
              <label htmlFor="reset-otp" className="mb-1 block text-sm font-medium text-slate-700">6-digit OTP</label>
              <input id="reset-otp" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} value={otp} onChange={(event) => setOtp(event.target.value.replace(/\D/g, '').slice(0, 6))} required className="w-full rounded-lg border border-slate-300 px-3 py-2 text-center text-xl tracking-[0.5em] outline-none focus:border-cyan-500" />
            </div>
            <button type="submit" disabled={loading || otp.length !== 6} className="w-full rounded-lg bg-cyan-600 px-4 py-2.5 font-medium text-white disabled:cursor-not-allowed disabled:opacity-70">{loading ? 'Verifying...' : 'Verify OTP'}</button>
            <button type="button" disabled={cooldown > 0 || loading} onClick={requestOtp} className="w-full text-sm font-medium text-cyan-700 disabled:text-slate-400">{cooldown > 0 ? `Resend OTP in ${cooldown}s` : 'Resend OTP'}</button>
          </form>
        )}

        {step === 3 && (
          <form onSubmit={resetPassword} className="space-y-4">
            <div>
              <label htmlFor="new-password" className="mb-1 block text-sm font-medium text-slate-700">New password</label>
              <input id="new-password" type="password" minLength={8} value={password} onChange={(event) => setPassword(event.target.value)} required className="w-full rounded-lg border border-slate-300 px-3 py-2 outline-none focus:border-cyan-500" />
              <p className="mt-1 text-xs text-slate-500">Use 8+ characters with uppercase, lowercase, and a number.</p>
            </div>
            <div>
              <label htmlFor="confirm-password" className="mb-1 block text-sm font-medium text-slate-700">Confirm password</label>
              <input id="confirm-password" type="password" minLength={8} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} required className="w-full rounded-lg border border-slate-300 px-3 py-2 outline-none focus:border-cyan-500" />
            </div>
            <button type="submit" disabled={loading} className="w-full rounded-lg bg-cyan-600 px-4 py-2.5 font-medium text-white disabled:cursor-not-allowed disabled:opacity-70">{loading ? 'Resetting...' : 'Reset password'}</button>
          </form>
        )}
        <p className="mt-5 text-center text-sm"><Link to="/login" className="font-semibold text-cyan-700 hover:text-cyan-600">Back to login</Link></p>
      </div>
    </div>
  );
}
