import { useEffect, useState } from "react";

declare global {
  interface Window {
    Telegram?: { WebApp?: { initData: string; ready(): void; expand(): void } };
  }
}

type FileItem = { id: string; title: string; mimeType: string; sizeBytes: string; createdAt: string };

const API = import.meta.env.VITE_API_URL ?? "http://localhost:3000";

export default function App() {
  const [files, setFiles] = useState<FileItem[]>([]);
  const [message, setMessage] = useState("Telegram orqali ochilmoqda...");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const webApp = window.Telegram?.WebApp;
    webApp?.ready();
    webApp?.expand();
    const initData = webApp?.initData ?? "";
    if (!initData) {
      setMessage("Mini App ichidan oching. Telegram autentifikatsiyasi topilmadi.");
      setLoading(false);
      return;
    }

    fetch(`${API}/api/files`, { headers: { Authorization: `tma ${initData}` } })
      .then(async response => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.message ?? "Kirish rad etildi.");
        return data as FileItem[];
      })
      .then(data => { setFiles(data); setMessage(data.length ? "" : "Sizga hozircha fayl biriktirilmagan."); })
      .catch(error => setMessage(error instanceof Error ? error.message : "Xatolik yuz berdi."))
      .finally(() => setLoading(false));
  }, []);

  return <main className="shell">
    <header><div className="brand-mark">SL</div><div><h1>Secure Library</h1><p>Shaxsiy hujjatlar kutubxonasi</p></div></header>
    <section className="panel">
      <div className="section-title"><div><span className="eyebrow">HIMOYALANGAN KUTUBXONA</span><h2>Mening fayllarim</h2></div><span className="lock">● Himoyalangan</span></div>
      {loading ? <p className="notice">Tekshirilmoqda...</p> : message ? <p className="notice">{message}</p> : <div className="file-list">{files.map(file => <article className="file" key={file.id}><div className="file-icon">▤</div><div className="file-info"><strong>{file.title}</strong><span>{file.mimeType} · {(Number(file.sizeBytes) / 1024 / 1024).toFixed(2)} MB</span></div><span className="view">Ko‘rish</span></article>)}</div>}
    </section>
    <footer>Faqat admin ruxsat bergan foydalanuvchilar uchun.</footer>
  </main>;
}
