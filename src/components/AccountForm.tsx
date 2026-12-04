import { useState, type FormEvent } from 'react';
import { supabase } from '../lib/supabase';

export function AccountForm() {
  const [register, setRegister] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const credentials = { email: String(form.get('email')).trim(), password: String(form.get('password')) };
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const result = register
        ? await supabase.auth.signUp(credentials)
        : await supabase.auth.signInWithPassword(credentials);
      if (result.error) throw result.error;
      if (register && !result.data.session) setMessage('Periksa email Anda untuk mengonfirmasi akun sebelum masuk.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Akun tidak dapat diproses.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-md rounded-3xl bg-white p-7 shadow-sm ring-1 ring-slate-200">
      <h1 className="text-2xl font-bold">{register ? 'Buat akun' : 'Masuk ke NorthPineGame'}</h1>
      <p className="mt-2 text-sm text-slate-600">Gunakan akun untuk mengunggah game, melihat pendapatan, atau bermain dengan langganan aktif.</p>
      <form onSubmit={submit} className="mt-6 space-y-4">
        <label className="block text-sm font-medium">
          Email
          <input name="email" type="email" required autoComplete="email" className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2" />
        </label>
        <label className="block text-sm font-medium">
          Kata sandi
          <input name="password" type="password" required minLength={6} autoComplete={register ? 'new-password' : 'current-password'} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2" />
        </label>
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        {message && <p role="status" className="text-sm text-emerald-700">{message}</p>}
        <button disabled={busy} className="w-full rounded-xl bg-emerald-700 px-4 py-2.5 font-semibold text-white disabled:opacity-60">
          {busy ? 'Memproses…' : register ? 'Daftar' : 'Masuk'}
        </button>
      </form>
      <button type="button" disabled={busy} onClick={() => { setRegister(!register); setError(''); setMessage(''); }} className="mt-4 text-sm font-semibold text-emerald-700">
        {register ? 'Sudah punya akun? Masuk' : 'Belum punya akun? Daftar'}
      </button>
    </div>
  );
}
