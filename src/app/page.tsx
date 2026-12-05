import Image from "next/image";
import Link from "next/link";

export default function Home() {
  return (
    <main className="welcome-shell">
      <header className="masthead">
        <Link className="wordmark" href="/" aria-label="Photobooth Natal PPGT">
          <Image
            src="/logo-ppgt.webp"
            alt=""
            width={48}
            height={48}
            priority
          />
          <span>
            <strong>Christmas Celebration</strong>
            <small>PPGT Klasis Makassar Timur · 2026</small>
          </span>
        </Link>
        <div className="masthead-event">
          <span className="status-dot" />
          <span>MODE PERSIAPAN</span>
        </div>
      </header>

      <section className="welcome-grid" aria-labelledby="welcome-title">
        <div className="welcome-copy">
          <p className="eyebrow"><span className="eyebrow-line" />KENANGAN NATAL</p>
          <h1 id="welcome-title">
            Bawa pulang
            <br />
            <em>momen Natal.</em>
          </h1>
          <p className="welcome-description">
            Tiga jepretan, satu kolase untuk dibawa pulang.
          </p>

          <div className="welcome-actions">
            <Link className="button button-primary" href="/setup">
              <span>Atur kamera</span>
              <span className="button-arrow" aria-hidden="true">↗</span>
            </Link>
          </div>

          <p className="camera-note" role="status">
            <span className="status-dot" />
            Kamera belum disiapkan
          </p>
        </div>

        <div className="frame-stage">
          <div className="stage-heading">
            <span>FRAME NATAL</span>
            <span>2026</span>
          </div>
          <div className="frame-art">
            <Image
              src="/frame-natal-2026.png"
              alt="Frame kolase Natal PPGT dengan tiga slot foto"
              width={1620}
              height={2880}
              priority
              sizes="(max-width: 760px) 78vw, 32vw"
            />
          </div>
        </div>
      </section>
    </main>
  );
}
