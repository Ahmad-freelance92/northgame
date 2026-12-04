import { Upload } from 'tus-js-client';
import { GAME_FILES_BUCKET, supabase, supabaseAnonKey, supabaseUrl } from './supabase';

export const MAX_GAME_FILE_BYTES = 1_000_000_000;
const CHUNK_BYTES = 6 * 1024 * 1024;

export function validateGameFile(file: File): string | null {
  if (!/\.html$/i.test(file.name)) return 'Pilih file dengan ekstensi .html.';
  if (!file.size) return 'File game kosong.';
  if (file.size > MAX_GAME_FILE_BYTES) return 'Ukuran file game melebihi batas 1 GB.';
  return null;
}

export async function uploadGameFile(file: File, path: string, onProgress: (percent: number) => void) {
  if (file.size <= CHUNK_BYTES) {
    const { error } = await supabase.storage.from(GAME_FILES_BUCKET).upload(path, file, {
      contentType: 'text/html',
      upsert: false,
    });
    if (error) throw error;
    onProgress(100);
    return;
  }

  const storage = new URL(supabaseUrl);
  if (/^[a-z0-9-]+\.supabase\.co$/.test(storage.hostname)) {
    storage.hostname = storage.hostname.replace('.supabase.co', '.storage.supabase.co');
  }
  const endpoint = new URL('/storage/v1/upload/resumable', storage).href;

  await new Promise<void>((resolve, reject) => {
    const upload = new Upload(file, {
      endpoint,
      chunkSize: CHUNK_BYTES,
      retryDelays: [0, 1000, 3000, 5000, 10000, 20000],
      uploadDataDuringCreation: true,
      removeFingerprintOnSuccess: true,
      metadata: { bucketName: GAME_FILES_BUCKET, objectName: path, contentType: 'text/html' },
      fingerprint: async () => JSON.stringify(['northpine-game', endpoint, path, file.name, file.size, file.lastModified]),
      onBeforeRequest: async (request) => {
        const { data, error } = await supabase.auth.getSession();
        if (error || !data.session) throw new Error('Sesi berakhir. Masuk kembali untuk melanjutkan unggahan.');
        request.setHeader('Authorization', `Bearer ${data.session.access_token}`);
        request.setHeader('apikey', supabaseAnonKey);
      },
      onProgress: (sent, total) => onProgress(Math.floor(100 * sent / total)),
      onError: (error) => {
        if ('originalResponse' in error && error.originalResponse?.getStatus() === 413) {
          reject(new Error('Penyimpanan menolak ukuran file ini. Periksa batas unggah Supabase.'));
        } else {
          reject(new Error('Unggahan terputus. Klik Unggah game lagi untuk melanjutkan file yang sama.'));
        }
      },
      onSuccess: () => resolve(),
    });

    upload.findPreviousUploads().then((previous) => {
      if (previous.length) upload.resumeFromPreviousUpload(previous[0]);
      upload.start();
    }).catch(reject);
  });
}
