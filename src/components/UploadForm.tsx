import { useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { uploadGameFile, validateGameFile } from '../lib/gameUpload';

const SUBJECTS = ['Matematika', 'Bahasa Indonesia', 'IPA', 'IPS', 'Bahasa Inggris', 'Umum'];
const GRADES = ['SD', 'SMP', 'SMA', 'Semua'];
const LANGUAGES = ['Indonesia', 'English', 'Both'];

function slugify(title: string): string {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
  return base ? `${base}-${Math.random().toString(36).slice(2, 7)}` : `game-${Math.random().toString(36).slice(2, 7)}`;
}

export function UploadForm({ onUploaded }: { onUploaded: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [creator, setCreator] = useState('');
  const [description, setDescription] = useState('');
  const [subject, setSubject] = useState(SUBJECTS[0]);
  const [gradeLevel, setGradeLevel] = useState(GRADES[3]);
  const [language, setLanguage] = useState(LANGUAGES[0]);
  const [multiplayer, setMultiplayer] = useState(false);
  const [priceIdr, setPriceIdr] = useState('30000');
  const [thumbnailUrl, setThumbnailUrl] = useState('');
  const attempt = useRef<{ file: File; slug: string; uploaded: boolean } | null>(null);
  const submitting = useRef(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting.current) return;
    setError(null);
    setSuccess(null);

    if (!file) {
      setError('Pilih file game HTML (.html) terlebih dahulu.');
      return;
    }
    const fileError = validateGameFile(file);
    if (fileError) {
      setError(fileError);
      return;
    }
    if (!title.trim() || !creator.trim()) {
      setError('Judul game dan nama kreator wajib diisi.');
      return;
    }
    const price = Number(priceIdr);
    if (!Number.isInteger(price) || (price !== 0 && (price < 10000 || price > 100000000))) {
      setError('Isi 0 untuk game gratis, atau harga sebesar Rp10.000 sampai Rp100.000.000 per bulan.');
      return;
    }

    submitting.current = true;
    setBusy(true);
    try {
      const current = attempt.current?.file === file
        ? attempt.current
        : { file, slug: slugify(title.trim()), uploaded: false };
      attempt.current = current;
      const { slug } = current;
      const filePath = `${slug}.html`;

      if (!current.uploaded) {
        setProgress(0);
        await uploadGameFile(file, filePath, setProgress);
        current.uploaded = true;
      }
      setProgress(100);

      const { error: insertError } = await supabase.from('games').insert({
        slug,
        title: title.trim(),
        creator: creator.trim(),
        description: description.trim(),
        subject,
        grade_level: gradeLevel,
        language,
        price_usd: 0,
        price_idr: price,
        multiplayer,
        thumbnail_url: thumbnailUrl.trim() || null,
        file_path: filePath,
      });
      if (insertError) {
        const { data } = await supabase.from('games').select('slug').eq('slug', slug)
          .eq('file_path', filePath).maybeSingle();
        if (!data) throw new Error('File sudah terunggah, tetapi data game gagal disimpan. Coba unggah lagi untuk menyimpan data tanpa mengirim ulang file.');
      }
      attempt.current = null;

      setSuccess(`Game "${title.trim()}" berhasil diunggah dan langsung tayang di galeri.`);
      setFile(null);
      setTitle('');
      setCreator('');
      setDescription('');
      setThumbnailUrl('');
      setPriceIdr('30000');
      setMultiplayer(false);
      const input = document.getElementById('game-file') as HTMLInputElement | null;
      if (input) input.value = '';
      onUploaded();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Terjadi kesalahan saat mengunggah.');
    } finally {
      submitting.current = false;
      setProgress(null);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <div>
        <label htmlFor="game-file" className="mb-1.5 block text-sm font-medium text-slate-700">
          File game HTML5 (.html) <span className="text-red-500">*</span>
        </label>
        <label
          htmlFor="game-file"
          className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 px-6 py-8 text-center transition hover:border-emerald-400 hover:bg-emerald-50/50"
        >
          <Upload className="h-6 w-6 text-slate-400" />
          {file ? (
            <span className="text-sm font-medium text-slate-700">{file.name}</span>
          ) : (
            <span className="text-sm text-slate-500">
              Klik untuk memilih file, maksimal 1 GB
            </span>
          )}
          <input
            id="game-file"
            type="file"
            accept=".html,text/html"
            className="hidden"
            disabled={busy}
            onChange={(e) => {
              const selected = e.target.files?.[0] ?? null;
              const validation = selected && validateGameFile(selected);
              setError(validation);
              setSuccess(null);
              if (validation) e.target.value = '';
              setFile(validation ? null : selected);
            }}
          />
        </label>
        <p className="mt-2 text-xs text-slate-500">
          Satu file HTML yang memuat seluruh game (HTML, CSS, dan JavaScript bisa digabung dalam satu file).
        </p>
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <div>
          <label htmlFor="title" className="mb-1.5 block text-sm font-medium text-slate-700">
            Judul game <span className="text-red-500">*</span>
          </label>
          <input
            id="title"
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Contoh: Petualangan Angka"
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-200"
          />
        </div>
        <div>
          <label htmlFor="creator" className="mb-1.5 block text-sm font-medium text-slate-700">
            Nama kreator <span className="text-red-500">*</span>
          </label>
          <input
            id="creator"
            type="text"
            value={creator}
            onChange={(e) => setCreator(e.target.value)}
            placeholder="Nama Anda atau tim"
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-200"
          />
        </div>
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <div>
          <label htmlFor="subject" className="mb-1.5 block text-sm font-medium text-slate-700">
            Mata pelajaran
          </label>
          <select
            id="subject"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-200"
          >
            {SUBJECTS.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="grade" className="mb-1.5 block text-sm font-medium text-slate-700">
            Jenjang
          </label>
          <select
            id="grade"
            value={gradeLevel}
            onChange={(e) => setGradeLevel(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-200"
          >
            {GRADES.map((g) => (
              <option key={g}>{g}</option>
            ))}
          </select>
        </div>
      </div>

      <div>
        <label htmlFor="language" className="mb-1.5 block text-sm font-medium text-slate-700">
          Bahasa game
        </label>
        <select
          id="language"
          value={language}
          onChange={(e) => setLanguage(e.target.value)}
          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-200 sm:w-1/2"
        >
          {LANGUAGES.map((l) => (
            <option key={l}>{l}</option>
          ))}
        </select>
      </div>

      <div>
        <label htmlFor="price" className="mb-1.5 block text-sm font-medium text-slate-700">
          Harga langganan per bulan (IDR)
        </label>
        <div className="relative sm:w-1/2">
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-slate-500">Rp</span>
          <input
            id="price"
            required
            type="number"
            min="0"
            max="100000000"
            step="1"
            value={priceIdr}
            onChange={(e) => setPriceIdr(e.target.value)}
            placeholder="30000"
            className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-200"
          />
        </div>
        <p className="mt-2 text-xs text-slate-500">
          Harga langganan khusus untuk game ini (bukan paket gabungan). Pemain yang berlangganan bisa memainkan game ini tanpa batas. Isi 0 jika game ini sepenuhnya gratis.
        </p>
      </div>

      <div>
        <label htmlFor="description" className="mb-1.5 block text-sm font-medium text-slate-700">
          Deskripsi singkat
        </label>
        <textarea
          id="description"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          rows={3}
          placeholder="Ceritakan cara bermain dan tujuan edukasi dari game ini."
          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-200"
        />
      </div>

      <div>
        <label htmlFor="thumbnail" className="mb-1.5 block text-sm font-medium text-slate-700">
          URL gambar thumbnail (opsional)
        </label>
        <input
          id="thumbnail"
          type="url"
          value={thumbnailUrl}
          onChange={(e) => setThumbnailUrl(e.target.value)}
          placeholder="https://contoh.com/gambar.png"
          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-200"
        />
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}
      {success && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
          {success}
        </div>
      )}

      <label className="flex items-start gap-2 text-sm font-medium text-slate-700">
        <input type="checkbox" checked={multiplayer} onChange={(event) => setMultiplayer(event.target.checked)} className="mt-1" />
        Game ini mendukung mabar melalui integrasi NorthPineGame.
      </label>

      {busy && progress !== null && (
        <div className="space-y-2 text-sm text-slate-600" role="status">
          <p>{progress === 100 ? 'Menyelesaikan unggahan dan menyimpan game…' : `Mengunggah file ${progress}%`}</p>
          <progress aria-label="Progres unggah" value={progress} max={100} className="w-full accent-emerald-600" />
        </div>
      )}

      <button
        type="submit"
        disabled={busy}
        className="w-full rounded-lg bg-emerald-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
      >
        {busy ? 'Mengunggah…' : 'Unggah game'}
      </button>
    </form>
  );
}
