import Link from "next/link";
import CameraSetup from "./camera-setup";

export default function SetupPage() {
  return (
    <main className="setup-shell">
      <header className="setup-topbar">
        <Link className="back-link" href="/">← Kembali</Link>
        <span className="setup-step">SETUP KAMERA</span>
      </header>
      <h1 className="setup-title">Kenali kamera Anda.</h1>
      <p className="setup-intro">
        Pilih kamera, cek preview, lalu kunci untuk acara.
      </p>
      <CameraSetup />
      <p className="setup-footnote">
        Foto mentah hanya tersimpan di memori selama sesi.
      </p>
    </main>
  );
}
