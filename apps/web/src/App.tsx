import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";

declare global {
  interface Window {
    Telegram?: { WebApp?: { initData: string; ready(): void; expand(): void; close(): void } };
  }
}

type FileItem = { id: string; title: string; originalName?: string; mimeType: string; sizeBytes: string; createdAt: string; isPublished?: boolean; _count?: { grants: number }; grants?: { user: { telegramId: string; username?: string | null; firstName?: string | null } }[] };
type UserItem = { id: string; telegramId: string; username?: string | null; firstName?: string | null; lastName?: string | null; role: string; status: string; createdAt: string };
type AuditItem = { id: string; action: string; targetType?: string | null; targetId?: string | null; createdAt: string; actor?: { telegramId: string; username?: string | null } | null };

const API = import.meta.env.VITE_API_URL ?? "";
const formatSize = (bytes: string) => {
  const value = Number(bytes);
  if (value < 1024) return value + " B";
  if (value < 1024 * 1024) return (value / 1024).toFixed(1) + " KB";
  return (value / 1024 / 1024).toFixed(2) + " MB";
};
const dateText = (value: string) => new Date(value).toLocaleString("uz-UZ");

export default function App() {
  const [initData, setInitData] = useState("");
  const [role, setRole] = useState("");
  const [files, setFiles] = useState<FileItem[]>([]);
  const [users, setUsers] = useState<UserItem[]>([]);
  const [audit, setAudit] = useState<AuditItem[]>([]);
  const [message, setMessage] = useState("Telegram orqali tekshirilmoqda...");
  const [loading, setLoading] = useState(true);
  const [telegramId, setTelegramId] = useState("");
  const [grantId, setGrantId] = useState<Record<string, string>>({});
  const [title, setTitle] = useState("");
  const [published, setPublished] = useState(true);
  const [upload, setUpload] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [viewer, setViewer] = useState<{ file: FileItem; url: string; kind: string } | null>(null);
  const [tab, setTab] = useState<"library" | "admin">("library");

  const headers = useMemo(() => ({ Authorization: `tma ${initData}` }), [initData]);
  const api = useCallback(async (path: string, options: RequestInit = {}) => {
    const response = await fetch(API + path, { ...options, headers: { ...headers, ...(options.headers ?? {}) } });
    const body = response.status === 204 ? null : await response.json().catch(() => null);
    if (!response.ok) throw new Error(body?.message ?? body?.error ?? "So‘rov bajarilmadi.");
    return body;
  }, [headers]);

  const loadCore = useCallback(async () => {
    const [me, ownFiles] = await Promise.all([api("/api/me"), api("/api/files")]);
    setRole(me.role);
    setFiles(ownFiles);
  }, [api]);

  const loadAdmin = useCallback(async () => {
    const [allFiles, allUsers, events] = await Promise.all([
      api("/api/admin/files"), api("/api/admin/users"), api("/api/admin/audit"),
    ]);
    setFiles(allFiles);
    setUsers(allUsers);
    setAudit(events);
  }, [api]);

  useEffect(() => {
    const webApp = window.Telegram?.WebApp;
    webApp?.ready();
    webApp?.expand();
    const data = webApp?.initData ?? "";
    setInitData(data);
    if (!data) {
      setMessage("Mini App ichidan Telegram orqali oching. Autentifikatsiya topilmadi.");
      setLoading(false);
      return;
    }
    const authHeaders = { Authorization: `tma ${data}` };
    Promise.all([
      fetch(API + "/api/me", { headers: authHeaders }).then(async r => {
        const body = await r.json();
        if (!r.ok) throw new Error(body.message ?? "Kirish rad etildi.");
        return body;
      }),
      fetch(API + "/api/files", { headers: authHeaders }).then(async r => {
        const body = await r.json();
        if (!r.ok) throw new Error(body.message ?? "Kirish rad etildi.");
        return body;
      }),
    ]).then(([me, ownFiles]) => {
      setRole(me.role);
      setFiles(ownFiles);
      setMessage("");
    }).catch(error => setMessage(error instanceof Error ? error.message : "Xatolik yuz berdi."))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (role !== "ADMIN" && role !== "SUPER_ADMIN") return;
    loadAdmin().catch(error => setMessage(error instanceof Error ? error.message : "Admin ma’lumotlari yuklanmadi."));
  }, [role, loadAdmin]);

  useEffect(() => () => { if (viewer?.url) URL.revokeObjectURL(viewer.url); }, [viewer]);

  async function openFile(file: FileItem) {
    setBusy(true);
    try {
      const response = await fetch(API + `/api/files/${file.id}/stream`, { headers });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw new Error(body?.message ?? body?.error ?? "Faylni ochib bo‘lmadi.");
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const mime = response.headers.get("Content-Type") ?? file.mimeType;
      const kind = mime.startsWith("image/") ? "image" : mime.startsWith("video/") ? "video" : mime.startsWith("audio/") ? "audio" : "pdf";
      setViewer({ file, url, kind });
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Faylni ochib bo‘lmadi.");
    } finally { setBusy(false); }
  }

  async function allowUser(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      await api("/api/admin/users/allow", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ telegramId }) });
      setTelegramId("");
      await loadAdmin();
      setMessage("Foydalanuvchiga kirish ruxsati berildi.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Xatolik."); }
    finally { setBusy(false); }
  }

  async function changeRole(id: string, role: "USER" | "ADMIN") {
    setBusy(true);
    try {
      await api(`/api/admin/users/${id}/role`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ role }) });
      await loadAdmin();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Rolni o‘zgartirib bo‘lmadi."); }
    finally { setBusy(false); }
  }

  async function revokeUser(id: string) {
    if (!window.confirm(id + " foydalanuvchisini bloklaysizmi?")) return;
    setBusy(true);
    try { await api(`/api/admin/users/${id}/revoke`, { method: "POST" }); await loadAdmin(); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Xatolik."); }
    finally { setBusy(false); }
  }

  async function uploadFile(event: FormEvent) {
    event.preventDefault();
    if (!upload) return;
    setBusy(true);
    const data = new FormData();
    data.append("file", upload);
    data.append("title", title);
    data.append("published", String(published));
    try {
      await api("/api/admin/files", { method: "POST", body: data });
      setUpload(null); setTitle("");
      const input = document.getElementById("upload-file") as HTMLInputElement | null;
      if (input) input.value = "";
      await loadAdmin();
      setMessage("Fayl maxfiy saqlash joyiga yuklandi.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Yuklashda xatolik."); }
    finally { setBusy(false); }
  }

  async function togglePublish(file: FileItem) {
    setBusy(true);
    try { await api(`/api/admin/files/${file.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ isPublished: !file.isPublished }) }); await loadAdmin(); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Xatolik."); }
    finally { setBusy(false); }
  }

  async function grant(file: FileItem) {
    const id = (grantId[file.id] ?? "").trim();
    if (!id) return;
    setBusy(true);
    try {
      await api(`/api/admin/files/${file.id}/grant/${encodeURIComponent(id)}`, { method: "POST" });
      setGrantId(old => ({ ...old, [file.id]: "" }));
      setMessage("Faylga kirish ruxsati berildi.");
      await loadAdmin();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Ruxsat berilmadi."); }
    finally { setBusy(false); }
  }

  async function removeGrant(file: FileItem, id: string) {
    setBusy(true);
    try { await api(`/api/admin/files/${file.id}/grant/${encodeURIComponent(id)}`, { method: "DELETE" }); await loadAdmin(); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Ruxsat bekor qilinmadi."); }
    finally { setBusy(false); }
  }

  async function deleteFile(file: FileItem) {
    if (!window.confirm(`“${file.title}” faylini butunlay o‘chirasizmi?`)) return;
    setBusy(true);
    try { await api(`/api/admin/files/${file.id}`, { method: "DELETE" }); await loadAdmin(); }
    catch (error) { setMessage(error instanceof Error ? error.message : "O‘chirishda xatolik."); }
    finally { setBusy(false); }
  }

  const isAdmin = role === "ADMIN" || role === "SUPER_ADMIN";

  return <main className="shell">
    <header><div className="brand-mark">SL</div><div className="brand-copy"><h1>Secure Library</h1><p>Maxfiy hujjatlar boshqaruvi</p></div><span className="secure-pill">● Himoyalangan</span></header>
    <nav className="tabs"><button className={tab === "library" ? "active" : ""} onClick={() => setTab("library")}>Kutubxona</button>{isAdmin && <button className={tab === "admin" ? "active" : ""} onClick={() => setTab("admin")}>Boshqaruv paneli</button>}</nav>
    {message && <div className="notice" role="status">{message}</div>}
    {loading ? <section className="panel"><p className="notice">Tekshirilmoqda...</p></section> : tab === "library" ? <section className="panel">
      <div className="section-title"><div><span className="eyebrow">SHAXSIY KUTUBXONA</span><h2>Menga ruxsat berilgan fayllar</h2></div><span className="count">{files.filter(f => f.isPublished !== false).length} ta fayl</span></div>
      {files.filter(f => f.isPublished !== false).length === 0 ? <p className="empty">Sizga hozircha fayl biriktirilmagan.</p> : <div className="file-list">{files.filter(f => f.isPublished !== false).map(file => <article className="file" key={file.id}><div className="file-icon">{file.mimeType.startsWith("image/") ? "▧" : file.mimeType.startsWith("video/") ? "▶" : file.mimeType.startsWith("audio/") ? "♫" : "▤"}</div><div className="file-info"><strong>{file.title}</strong><span>{file.mimeType} · {formatSize(file.sizeBytes)}</span></div><button className="view-button" disabled={busy} onClick={() => openFile(file)}>Ko‘rish</button></article>)}</div>}
    </section> : <div className="admin-grid">
      <section className="panel"><div className="section-title"><div><span className="eyebrow">YANGI HUJJAT</span><h2>Fayl yuklash</h2></div></div>
        <form className="stack-form" onSubmit={uploadFile}>
          <label>Fayl nomi<input value={title} onChange={e => setTitle(e.target.value)} placeholder="Masalan: Shartnoma 2026" maxLength={180}/></label>
          <label>Fayl tanlang<input id="upload-file" type="file" accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.png,.jpg,.jpeg,.webp,.gif,.mp3,.wav,.ogg,.m4a,.mp4,.webm,.mov" onChange={e => setUpload(e.target.files?.[0] ?? null)} required/></label>
          <label className="check-row"><input type="checkbox" checked={published} onChange={e => setPublished(e.target.checked)}/> Darhol kutubxonada ko‘rsatish</label>
          <button className="primary-button" disabled={busy || !upload}>{busy ? "Kutilmoqda..." : "Maxfiy yuklash"}</button>
          <small>Ruxsat etilgan: PDF, Word, Excel, PowerPoint, rasm, audio va video. Maksimal hajm server sozlamasiga bog‘liq.</small>
        </form>
      </section>
      {role === "SUPER_ADMIN" && <section className="panel"><div className="section-title"><div><span className="eyebrow">FOYDALANUVCHILAR</span><h2>Telegram ID orqali ruxsat</h2></div></div>
        <form className="inline-form" onSubmit={allowUser}><input value={telegramId} onChange={e => setTelegramId(e.target.value)} placeholder="Telegram ID" inputMode="numeric" pattern="[0-9]{5,20}" required/><button className="primary-button" disabled={busy}>Ruxsat berish</button></form>
        <div className="user-list">{users.map(user => <div className="user-row" key={user.id}><div><strong>{user.firstName || user.username || "Telegram foydalanuvchi"}</strong><span>{user.telegramId} · {user.role} · {user.status}</span></div><div className="user-controls">{user.role !== "SUPER_ADMIN" && user.status === "ACTIVE" && <><select aria-label="Foydalanuvchi roli" value={user.role} onChange={e => changeRole(user.telegramId, e.target.value as "USER" | "ADMIN")}><option value="USER">USER</option><option value="ADMIN">ADMIN</option></select><button className="danger-button" onClick={() => revokeUser(user.telegramId)} disabled={busy}>Bloklash</button></>}</div></div>)}</div>
      </section>}
      <section className="panel full"><div className="section-title"><div><span className="eyebrow">KONTENT NAZORATI</span><h2>Fayllar va ruxsatlar</h2></div></div>
        {files.length === 0 ? <p className="empty">Hozircha fayl yo‘q.</p> : <div className="admin-files">{files.map(file => <article className="admin-file" key={file.id}>
          <div className="admin-file-head"><div><strong>{file.title}</strong><span>{file.originalName} · {formatSize(file.sizeBytes)} · {file._count?.grants ?? 0} ta ruxsat</span></div><span className={file.isPublished ? "status-on" : "status-off"}>{file.isPublished ? "Faol" : "Yashirin"}</span></div>
          <div className="admin-actions"><input value={grantId[file.id] ?? ""} onChange={e => setGrantId(old => ({ ...old, [file.id]: e.target.value }))} placeholder="Ruxsat beriladigan Telegram ID" inputMode="numeric"/><button className="small-button" disabled={busy || !grantId[file.id]?.trim()} onClick={() => grant(file)}>Ruxsat berish</button><button className="small-button secondary" disabled={busy} onClick={() => togglePublish(file)}>{file.isPublished ? "Yashirish" : "E’lon qilish"}</button><button className="small-button danger" disabled={busy} onClick={() => deleteFile(file)}>O‘chirish</button></div>{!!file.grants?.length && <div className="grant-list"><span>Ruxsat berilganlar:</span>{file.grants.map(grantItem => <button key={grantItem.user.telegramId} title="Ruxsatni bekor qilish" onClick={() => removeGrant(file, grantItem.user.telegramId)} disabled={busy}>{grantItem.user.firstName || grantItem.user.telegramId} ×</button>)}</div>}
        </article>)}</div>}
      </section>
      <section className="panel full"><div className="section-title"><div><span className="eyebrow">XAVFSIZLIK JURNALI</span><h2>Oxirgi amallar</h2></div></div>
        <div className="audit-list">{audit.slice(0, 30).map(item => <div className="audit-row" key={item.id}><strong>{item.action}</strong><span>{item.actor?.telegramId ?? "Tizim"} · {item.targetType ?? ""} {item.targetId ?? ""}</span><time>{dateText(item.createdAt)}</time></div>)}</div>
      </section>
    </div>}
    <footer>Secure Library · Kirish faqat Telegram orqali tasdiqlangan hisoblar uchun.</footer>
    {viewer && <div className="viewer-backdrop" onClick={() => { URL.revokeObjectURL(viewer.url); setViewer(null); }}><section className="viewer" onClick={e => e.stopPropagation()}><div className="viewer-head"><strong>{viewer.file.title}</strong><button onClick={() => { URL.revokeObjectURL(viewer.url); setViewer(null); }}>Yopish ×</button></div><div className="viewer-body">{viewer.kind === "image" ? <img src={viewer.url} alt={viewer.file.title}/> : viewer.kind === "video" ? <video src={viewer.url} controls controlsList="nodownload" playsInline/> : viewer.kind === "audio" ? <audio src={viewer.url} controls controlsList="nodownload"/> : <iframe src={viewer.url + "#toolbar=0&navpanes=0"} title={viewer.file.title}/>}</div></section></div>}
  </main>;
}
