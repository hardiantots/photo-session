"use client";

import Image from "next/image";
import Link from "next/link";
import QRCode from "qrcode";
import { useEffect, useRef, useState } from "react";

type BoothStatus = "connecting" | "ready" | "error";
type BoothStage = "capture" | "review";
type UploadStatus = "idle" | "uploading" | "ready" | "error";
type ArchiveStatus = "idle" | "saving" | "error";

const CAMERA_STORAGE_KEY = "ppgt-natal-2026-camera-id";
const MIRROR_STORAGE_KEY = "ppgt-natal-2026-mirror-preview";
const MAX_UPLOAD_BYTES = 1_048_576;
const PHOTO_SLOTS = [
  { centerX: 720, centerY: 825, width: 1020, height: 645, rotation: -5.3 },
  { centerX: 915, centerY: 1440, width: 1035, height: 690, rotation: 4 },
  { centerX: 795, centerY: 2115, width: 1035, height: 690, rotation: -2 },
];

function openImage(source: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new window.Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Gambar tidak dapat dimuat."));
    image.src = source;
  });
}

function drawPhoto(
  context: CanvasRenderingContext2D,
  image: HTMLImageElement,
  slot: (typeof PHOTO_SLOTS)[number],
) {
  const scale = Math.max(slot.width / image.width, slot.height / image.height);
  const width = image.width * scale;
  const height = image.height * scale;

  context.save();
  context.translate(slot.centerX, slot.centerY);
  context.rotate((slot.rotation * Math.PI) / 180);
  context.drawImage(image, -width / 2, -height / 2, width, height);
  context.restore();
}

async function composeCollage(photos: string[]) {
  const canvas = document.createElement("canvas");
  canvas.width = 1620;
  canvas.height = 2880;

  const context = canvas.getContext("2d");
  if (!context) throw new Error("Kolase tidak dapat disiapkan di browser ini.");

  const [photoImages, frame] = await Promise.all([
    Promise.all(photos.map(openImage)),
    openImage("/frame-natal-2026.png"),
  ]);

  context.fillStyle = "#eee7db";
  context.fillRect(0, 0, canvas.width, canvas.height);
  photoImages.forEach((image, index) => drawPhoto(context, image, PHOTO_SLOTS[index]));
  context.drawImage(frame, 0, 0, canvas.width, canvas.height);

  let uploadBlob: Blob | null = null;
  for (const quality of [0.9, 0.82, 0.74, 0.66, 0.58, 0.5]) {
    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, "image/jpeg", quality);
    });
    if (blob && blob.size <= MAX_UPLOAD_BYTES) {
      uploadBlob = blob;
      break;
    }
  }

  const archiveBlob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, "image/jpeg", 0.94);
  });

  return { archiveBlob, uploadBlob };
}

export default function CaptureBooth() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const countdownTimerRef = useRef<number | null>(null);
  const photosRef = useRef<Array<string | null>>([null, null, null]);
  const currentShotRef = useRef(0);
  const qrRequestRef = useRef(0);
  const uploadRequestRef = useRef(0);
  const archiveRequestRef = useRef(0);
  const qrCloseButtonRef = useRef<HTMLButtonElement>(null);
  const photoPreviewCloseButtonRef = useRef<HTMLButtonElement>(null);
  const [status, setStatus] = useState<BoothStatus>("connecting");
  const [stage, setStage] = useState<BoothStage>("capture");
  const [errorMessage, setErrorMessage] = useState("");
  const [mirrorPreview] = useState(() => {
    if (typeof window === "undefined") return true;
    const storedMirror = window.localStorage.getItem(MIRROR_STORAGE_KEY);
    return storedMirror === null || storedMirror === "true";
  });
  const [photos, setPhotos] = useState<Array<string | null>>([null, null, null]);
  const [currentShot, setCurrentShot] = useState(0);
  const [isRetakingShot, setIsRetakingShot] = useState(false);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [isComposing, setIsComposing] = useState(false);
  const [hasPreparedCollage, setHasPreparedCollage] = useState(false);
  const [uploadBlob, setUploadBlob] = useState<Blob | null>(null);
  const [archiveStatus, setArchiveStatus] = useState<ArchiveStatus>("idle");
  const [archiveMessage, setArchiveMessage] = useState("");
  const [uploadStatus, setUploadStatus] = useState<UploadStatus>("idle");
  const [uploadMessage, setUploadMessage] = useState("");
  const [apiSharePath, setApiSharePath] = useState("");
  const [qrCodeDataUrl, setQrCodeDataUrl] = useState("");
  const [qrExpiresAt, setQrExpiresAt] = useState("");
  const [qrMessage, setQrMessage] = useState("");
  const [isGeneratingQr, setIsGeneratingQr] = useState(false);
  const [isQrModalOpen, setIsQrModalOpen] = useState(false);
  const [previewedPhoto, setPreviewedPhoto] = useState<{ photo: string; index: number } | null>(null);

  useEffect(() => {
    if (stage !== "capture") return;

    let cancelled = false;
    const videoElement = videoRef.current;

    async function connectCamera() {
      const deviceId = window.localStorage.getItem(CAMERA_STORAGE_KEY);
      if (!deviceId) {
        setStatus("error");
        setErrorMessage("Kamera belum dikunci. Kembali ke setup untuk memilih kamera.");
        return;
      }

      if (!navigator.mediaDevices?.getUserMedia) {
        setStatus("error");
        setErrorMessage("Akses kamera tidak tersedia. Buka aplikasi melalui HTTPS atau localhost.");
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            deviceId: { exact: deviceId },
            width: { ideal: 1920 },
            height: { ideal: 1080 },
          },
          audio: false,
        });

        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }

        streamRef.current = stream;
        if (!videoElement) throw new Error("Preview kamera tidak tersedia.");
        videoElement.srcObject = stream;
        await videoElement.play();

        stream.getVideoTracks()[0]?.addEventListener("ended", () => {
          if (!cancelled) {
            setStatus("error");
            setErrorMessage("Koneksi kamera terputus. Sambungkan kembali dari setup kamera.");
          }
        });

        if (!cancelled) setStatus("ready");
      } catch (error) {
        if (cancelled) return;
        setStatus("error");
        if (error instanceof DOMException && error.name === "NotAllowedError") {
          setErrorMessage("Izin kamera belum diberikan. Izinkan kamera di browser, lalu coba lagi.");
        } else {
          setErrorMessage("Kamera tidak dapat dibuka. Kembali ke setup dan periksa perangkatnya.");
        }
      }
    }

    void connectCamera();

    return () => {
      cancelled = true;
      if (countdownTimerRef.current !== null) window.clearTimeout(countdownTimerRef.current);
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      if (videoElement) videoElement.srcObject = null;
    };
  }, [stage]);

  useEffect(() => {
    if (isQrModalOpen) qrCloseButtonRef.current?.focus();
    else if (previewedPhoto) photoPreviewCloseButtonRef.current?.focus();
  }, [isQrModalOpen, previewedPhoto]);

  function capturePhoto() {
    const video = videoRef.current;
    if (!video || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
      setErrorMessage("Preview kamera belum siap. Tunggu sebentar lalu coba lagi.");
      return;
    }

    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext("2d");
    if (!context || canvas.width === 0 || canvas.height === 0) {
      setErrorMessage("Foto belum dapat diambil. Periksa koneksi kamera lalu coba lagi.");
      return;
    }

    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    const nextPhotos = [...photosRef.current];
    nextPhotos[currentShotRef.current] = canvas.toDataURL("image/jpeg", 0.92);
    photosRef.current = nextPhotos;
    setPhotos(nextPhotos);
    setPreviewedPhoto(null);
    setHasPreparedCollage(false);
    setUploadBlob(null);
    archiveRequestRef.current += 1;
    uploadRequestRef.current += 1;
    setArchiveStatus("idle");
    setArchiveMessage("");
    setUploadStatus("idle");
    setUploadMessage("");
    clearQr();
    setIsRetakingShot(false);

    const nextEmptyShot = nextPhotos.findIndex((photo) => photo === null);
    const nextShot = nextEmptyShot === -1 ? 0 : nextEmptyShot;
    currentShotRef.current = nextShot;
    setCurrentShot(nextShot);
    setErrorMessage("");
    setStage("capture");

    if (nextPhotos.every((photo) => photo !== null)) void prepareDownload();
  }

  function startCountdown() {
    if (status !== "ready" || countdown !== null) return;

    let remaining = 3;
    setCountdown(remaining);
    const tick = () => {
      remaining -= 1;
      if (remaining > 0) {
        setCountdown(remaining);
        countdownTimerRef.current = window.setTimeout(tick, 1000);
        return;
      }

      setCountdown(0);
      countdownTimerRef.current = window.setTimeout(() => {
        capturePhoto();
        setCountdown(null);
        countdownTimerRef.current = null;
      }, 350);
    };

    countdownTimerRef.current = window.setTimeout(tick, 1000);
  }

  function chooseShot(index: number) {
    const isExistingPhoto = photosRef.current[index] !== null;
    setPreviewedPhoto(null);
    currentShotRef.current = index;
    setCurrentShot(index);
    setIsRetakingShot(isExistingPhoto);
    setHasPreparedCollage(false);
    setUploadBlob(null);
    archiveRequestRef.current += 1;
    uploadRequestRef.current += 1;
    setArchiveStatus("idle");
    setArchiveMessage("");
    setUploadStatus("idle");
    setUploadMessage("");
    clearQr();
  }

  function closeQrModal() {
    if (countdownTimerRef.current !== null) {
      window.clearTimeout(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }

    photosRef.current = [null, null, null];
    currentShotRef.current = 0;
    archiveRequestRef.current += 1;
    uploadRequestRef.current += 1;
    setPhotos([null, null, null]);
    setCurrentShot(0);
    setIsRetakingShot(false);
    setCountdown(null);
    setHasPreparedCollage(false);
    setUploadBlob(null);
    setArchiveStatus("idle");
    setArchiveMessage("");
    setUploadStatus("idle");
    setUploadMessage("");
    setErrorMessage("");
    returnToCaptureStage();
    clearQr();
    setIsQrModalOpen(false);
    setPreviewedPhoto(null);
  }

  function returnToCaptureStage() {
    setStatus("connecting");
    setErrorMessage("");
    setStage("capture");
  }

  function clearQr() {
    qrRequestRef.current += 1;
    setApiSharePath("");
    setQrCodeDataUrl("");
    setQrExpiresAt("");
    setQrMessage("");
    setIsGeneratingQr(false);
  }

  async function generateQrCode(sharePath: string) {
    const requestId = qrRequestRef.current + 1;
    qrRequestRef.current = requestId;
    setIsGeneratingQr(true);
    setQrMessage("");

    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 10_000);
    try {
      const response = await fetch(sharePath, { signal: controller.signal });
      const result: unknown = await response.json();
      const url =
        typeof result === "object" &&
        result !== null &&
        "url" in result &&
        typeof result.url === "string"
          ? result.url
          : "";
      const expiresAt =
        typeof result === "object" &&
        result !== null &&
        "expiresAt" in result &&
        typeof result.expiresAt === "string"
          ? result.expiresAt
          : "";

      if (!response.ok || !url || !expiresAt) {
        throw new Error("Tautan foto tidak tersedia.");
      }

      const dataUrl = await QRCode.toDataURL(url, {
        width: 240,
        margin: 2,
        errorCorrectionLevel: "M",
        color: { dark: "#29231f", light: "#fffdf8" },
      });

      if (requestId !== qrRequestRef.current) return;
      setQrCodeDataUrl(dataUrl);
      setQrExpiresAt(expiresAt);
    } catch {
      if (requestId === qrRequestRef.current) {
        setQrMessage("Kode QR belum tersedia. Coba perbarui kode QR.");
      }
    } finally {
      window.clearTimeout(timeout);
      if (requestId === qrRequestRef.current) setIsGeneratingQr(false);
    }
  }

  async function saveArchive(blob: Blob) {
    const requestId = archiveRequestRef.current + 1;
    archiveRequestRef.current = requestId;
    setArchiveStatus("saving");
    setArchiveMessage("");

    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 10_000);
    try {
      const formData = new FormData();
      formData.append("image", blob, "photobooth-ppgt-natal-2026.jpg");
      const response = await fetch("/api/photos/archive", {
        method: "POST",
        body: formData,
        signal: controller.signal,
      });
      const result: unknown = await response.json();
      const fileName =
        typeof result === "object" &&
        result !== null &&
        "fileName" in result &&
        typeof result.fileName === "string"
          ? result.fileName
          : "";
      const errorMessage =
        typeof result === "object" &&
        result !== null &&
        "error" in result &&
        typeof result.error === "string"
          ? result.error
          : "Kolase tidak dapat disimpan ke archive_photo.";

      if (!response.ok || !fileName) throw new Error(errorMessage);
      if (requestId !== archiveRequestRef.current) return;

      setArchiveStatus("idle");
      setArchiveMessage("");
    } catch (error) {
      if (requestId === archiveRequestRef.current) {
        setArchiveStatus("error");
        setArchiveMessage(
          error instanceof Error
            ? `Penyimpanan lokal gagal: ${error.message}`
            : "Penyimpanan lokal gagal.",
        );
      }
    } finally {
      window.clearTimeout(timeout);
    }
  }

  function showQrModal() {
    setIsQrModalOpen(true);
    if (qrCodeDataUrl || isGeneratingQr || !apiSharePath) return;
    void generateQrCode(apiSharePath);
  }

  async function uploadCollage(blob: Blob) {
    const requestId = uploadRequestRef.current + 1;
    uploadRequestRef.current = requestId;
    setUploadStatus("uploading");
    setUploadMessage("");
    clearQr();

    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 10_000);
    try {
      const formData = new FormData();
      formData.append("image", blob, "photobooth-ppgt-natal-2026.jpg");
      const response = await fetch("/api/photos", {
        method: "POST",
        body: formData,
        signal: controller.signal,
      });
      const result: unknown = await response.json();
      const sharePath =
        typeof result === "object" &&
        result !== null &&
        "sharePath" in result &&
        typeof result.sharePath === "string"
          ? result.sharePath
          : "";

      if (!response.ok || !sharePath) {
        throw new Error("Kolase belum tersimpan di server.");
      }

      if (requestId !== uploadRequestRef.current) return;
      setApiSharePath(sharePath);
      setUploadStatus("ready");
      setUploadMessage("");
      void generateQrCode(sharePath);
    } catch {
      if (requestId === uploadRequestRef.current) {
        setUploadStatus("error");
        setUploadMessage("Foto belum tersimpan online. Coba lagi untuk menyiapkan QR.");
        setQrMessage("Kode QR belum tersedia karena penyimpanan online gagal.");
      }
    } finally {
      window.clearTimeout(timeout);
    }
  }

  async function prepareDownload() {
    const completedPhotos = photosRef.current.filter((photo): photo is string => photo !== null);
    if (completedPhotos.length !== PHOTO_SLOTS.length) return;

    setIsComposing(true);
    setErrorMessage("");
    try {
      const collage = await composeCollage(completedPhotos);
      setHasPreparedCollage(true);
      setUploadBlob(collage.uploadBlob);
      setArchiveStatus(collage.archiveBlob ? "saving" : "error");
      setArchiveMessage(
        collage.archiveBlob
          ? ""
          : "File arsip tidak dapat dibuat.",
      );
      setUploadStatus("idle");
      setUploadMessage("");
      clearQr();

      if (collage.archiveBlob) void saveArchive(collage.archiveBlob);

      if (collage.uploadBlob) {
        void uploadCollage(collage.uploadBlob);
      } else {
        setUploadStatus("error");
        setUploadMessage("Kolase terlalu besar untuk diunggah.");
        setQrMessage("Kode QR belum tersedia karena ukuran kolase melebihi batas upload.");
      }
      setStage("review");
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Kolase tidak dapat dibuat.");
    } finally {
      setIsComposing(false);
    }
  }

  const completedCount = photos.filter((photo) => photo !== null).length;
  const captureLabel = countdown !== null
    ? "Bersiap…"
    : isRetakingShot
      ? `Ambil ulang foto ${currentShot + 1}`
      : photos[currentShot]
        ? `Ulangi foto ${currentShot + 1}`
        : `Ambil foto ${currentShot + 1} dari 3`;

  return (
    <main className="capture-shell">
      <header className="capture-topbar">
        {stage === "capture" ? (
          <Link className="back-link" href="/setup">← Pengaturan kamera</Link>
        ) : (
          <button className="capture-review-back" type="button" onClick={returnToCaptureStage}>
            ← Kembali ke foto
          </button>
        )}
        <span className="setup-step">{stage === "capture" ? "PENGAMBILAN FOTO" : "PRATINJAU HASIL"}</span>
      </header>

      {stage === "capture" ? (
        <>
          <div className="capture-heading">
            <p className="section-kicker">SESI FOTO</p>
            <h1 className="setup-title">Ambil foto bersama.</h1>
          </div>

          <section className="capture-layout capture-layout-shooting" aria-label="Pengambilan foto">
            <div className="capture-workspace">
              <div className="capture-live-panel">
                <div className="capture-live-toolbar">
                  <span>KAMERA</span>
                  <span className={`capture-live-status${status === "ready" ? " is-ready" : ""}`}>
                    {status === "ready" ? "SIAP" : status === "connecting" ? "MENYIAPKAN" : "TIDAK AKTIF"}
                  </span>
                  <span className="capture-garland" aria-hidden="true">
                    <span />
                    <span />
                    <span />
                  </span>
                </div>
                <div className="capture-live-screen">
                  <video
                    ref={videoRef}
                    className={`capture-video${mirrorPreview ? " is-mirrored" : ""}`}
                    autoPlay
                    muted
                    playsInline
                    aria-label="Preview kamera untuk pengambilan foto"
                  />
                  {status !== "ready" && (
                    <div className="capture-video-message">
                      <span>{status === "connecting" ? "Menyiapkan kamera…" : "Periksa pengaturan kamera."}</span>
                    </div>
                  )}
                  {countdown !== null && (
                    <div className="capture-countdown" key={countdown} aria-live="assertive">
                      {countdown === 0 ? "Siap!" : countdown}
                    </div>
                  )}
                </div>
                <div className="capture-controls">
                  <span className="capture-progress">{completedCount} dari 3 foto</span>
                  {completedCount === PHOTO_SLOTS.length && !isRetakingShot ? (
                    hasPreparedCollage ? (
                      <button
                        className="button button-secondary capture-action"
                        type="button"
                        onClick={() => setStage("review")}
                      >
                        Kembali ke pratinjau
                      </button>
                    ) : (
                      <button
                        className="button button-primary capture-action"
                        type="button"
                        onClick={() => void prepareDownload()}
                        disabled={isComposing || status !== "ready"}
                      >
                        {isComposing ? "Menyiapkan pratinjau…" : "Coba susun foto lagi"}
                      </button>
                    )
                  ) : (
                    <button
                      className="button button-primary capture-action"
                      type="button"
                      onClick={startCountdown}
                      disabled={status !== "ready" || countdown !== null}
                    >
                      {captureLabel}
                    </button>
                  )}
                  {status === "error" && (
                    <Link className="capture-setup-link" href="/setup">Kembali ke setup</Link>
                  )}
                </div>
              </div>

              <div className="capture-shots" aria-label="Foto sesi">
                {photos.map((photo, index) => (
                  <div className={`capture-shot${index === currentShot ? " is-current" : ""}`} key={index}>
                    <button
                      className="capture-shot-preview"
                      type="button"
                      onClick={() => {
                        if (photo) setPreviewedPhoto({ photo, index });
                        else chooseShot(index);
                      }}
                      aria-label={photo ? `Lihat foto ${index + 1} ukuran besar` : `Pilih slot foto ${index + 1}`}
                      disabled={status !== "ready" || countdown !== null || isComposing || uploadStatus === "uploading" || archiveStatus === "saving"}
                    >
                      {photo ? (
                        <span className="capture-shot-image" style={{ backgroundImage: `url("${photo}")` }} />
                      ) : (
                        <span className="capture-shot-empty">{index + 1}</span>
                      )}
                    </button>
                    <span>FOTO {index + 1}</span>
                    {photo && (
                      <button
                        className="capture-retake"
                        type="button"
                        onClick={() => chooseShot(index)}
                        disabled={status !== "ready" || countdown !== null || isComposing || uploadStatus === "uploading" || archiveStatus === "saving"}
                      >
                        Ulangi
                      </button>
                    )}
                  </div>
                ))}
              </div>

              {errorMessage && <p className="camera-error" role="alert">{errorMessage}</p>}
            </div>
          </section>
        </>
      ) : (
        <section className="capture-review-layout" aria-labelledby="capture-review-title">
          <div className="capture-review-art">
            <div className="capture-review-frame">
              {photos.map((photo, index) => (
                <div
                  className={`capture-frame-slot capture-frame-slot-${index + 1}`}
                  key={index}
                  style={photo ? { backgroundImage: `url("${photo}")` } : undefined}
                />
              ))}
              <Image
                src="/frame-natal-2026.png"
                alt="Kolase foto dengan frame Natal PPGT"
                fill
                priority
                sizes="(max-width: 980px) 32vh, 38vh"
              />
            </div>
          </div>
          <div className="capture-review-panel">
            <p className="section-kicker">PRATINJAU HASIL</p>
            <h1 id="capture-review-title" className="setup-title">Momen Natal Anda.</h1>
            <p className="capture-review-note">
              Tiga foto sudah digabungkan dengan frame.
            </p>
            {archiveStatus === "error" && archiveMessage && (
              <p className="capture-archive-state is-error" role="alert">
                {archiveMessage}
              </p>
            )}
            {uploadMessage && (
              <p className={`capture-api-state is-${uploadStatus}`} role="status">
                {uploadMessage}
              </p>
            )}
            {uploadStatus === "uploading" && (
              <p className="capture-review-status" role="status">Menyiapkan kode QR…</p>
            )}
            {qrMessage && <p className="capture-qr-error" role="alert">{qrMessage}</p>}
            <div className="capture-review-actions">
              <button className="button button-primary capture-review-qr" type="button" onClick={showQrModal}>
                Unduh via QR Code
              </button>
              <button className="capture-review-edit" type="button" onClick={returnToCaptureStage}>
                Ubah foto
              </button>
            </div>
          </div>
        </section>
      )}
      {isQrModalOpen && (
        <div
          className="capture-modal-backdrop"
          onClick={(event) => {
            if (event.target === event.currentTarget) closeQrModal();
          }}
        >
          <section
            className="capture-qr-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="capture-qr-title"
            onKeyDown={(event) => {
              if (event.key === "Escape") closeQrModal();
            }}
          >
            <button
              ref={qrCloseButtonRef}
              className="capture-qr-close"
              type="button"
              aria-label="Tutup kode QR dan mulai sesi baru"
              onClick={closeQrModal}
            >
              ×
            </button>
            <p className="section-kicker">FOTO SIAP</p>
            <h2 id="capture-qr-title">Pindai untuk melihat foto.</h2>
            <p className="capture-qr-modal-note">
              Foto terbuka di browser. Tekan dan tahan gambar untuk menyimpannya ke ponsel.
            </p>
            {qrCodeDataUrl ? (
              <Image
                className="capture-qr-modal-image"
                src={qrCodeDataUrl}
                alt="Kode QR untuk mengunduh foto"
                width={240}
                height={240}
                unoptimized
              />
            ) : (
              <div className="capture-qr-placeholder" role="status">
                  {isGeneratingQr || uploadStatus === "uploading" ? "Menyiapkan kode QR…" : "Kode QR belum tersedia."}
              </div>
            )}
            {qrExpiresAt && (
              <p className="capture-qr-expiry">
                Berlaku hingga {new Date(qrExpiresAt).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })}.
              </p>
            )}
            {qrMessage && <p className="capture-qr-error" role="alert">{qrMessage}</p>}
            <div className="capture-qr-modal-actions">
              {uploadStatus === "error" && uploadBlob && (
                <button
                  className="capture-api-retry"
                  type="button"
                  onClick={() => void uploadCollage(uploadBlob)}
                >
                  Coba simpan online lagi
                </button>
              )}
              {apiSharePath && (
                <button
                  className="capture-api-retry"
                  type="button"
                  onClick={() => void generateQrCode(apiSharePath)}
                  disabled={isGeneratingQr}
                >
                  {isGeneratingQr ? "Memperbarui kode…" : "Perbarui kode QR"}
                </button>
              )}
              <button className="capture-qr-reset" type="button" onClick={closeQrModal}>
                Tutup & mulai foto baru
              </button>
            </div>
          </section>
        </div>
      )}
      {previewedPhoto && (
        <div
          className="capture-modal-backdrop"
          onClick={(event) => {
            if (event.target === event.currentTarget) setPreviewedPhoto(null);
          }}
        >
          <section
            className="capture-photo-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="capture-photo-title"
            onKeyDown={(event) => {
              if (event.key === "Escape") setPreviewedPhoto(null);
            }}
          >
            <button
              ref={photoPreviewCloseButtonRef}
              className="capture-qr-close"
              type="button"
              aria-label="Tutup pratinjau foto"
              onClick={() => setPreviewedPhoto(null)}
            >
              ×
            </button>
            <div className="capture-photo-modal-heading">
              <p className="section-kicker">FOTO {previewedPhoto.index + 1}</p>
              <h2 id="capture-photo-title">Pratinjau foto</h2>
            </div>
            <div className="capture-photo-preview-stage">
              <Image
                src={previewedPhoto.photo}
                alt={`Pratinjau foto ${previewedPhoto.index + 1}`}
                fill
                sizes="(max-width: 760px) 90vw, 84vw"
                unoptimized
              />
            </div>
            <div className="capture-photo-modal-actions">
              <button
                className="button button-primary"
                type="button"
                onClick={() => chooseShot(previewedPhoto.index)}
              >
                Ulangi foto ini
              </button>
              <button
                className="button-secondary"
                type="button"
                onClick={() => setPreviewedPhoto(null)}
              >
                Kembali
              </button>
            </div>
          </section>
        </div>
      )}
    </main>
  );
}
