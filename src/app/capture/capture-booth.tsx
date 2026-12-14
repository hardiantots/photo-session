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
const LOCAL_ARCHIVE_ENABLED =
  process.env.NODE_ENV !== "production" ||
  process.env.NEXT_PUBLIC_LOCAL_ARCHIVE_ENABLED === "true";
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

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function sleep(ms: number) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

async function composeCollage(photos: string[], includeArchive: boolean) {
  const [photoImages, frame] = await Promise.all([
    Promise.all(photos.map(openImage)),
    openImage("/frame-natal-2026.png"),
  ]);

  const canvas = document.createElement("canvas");
  canvas.width = 1620;
  canvas.height = 2880;

  const context = canvas.getContext("2d");
  if (!context) throw new Error("Kolase tidak dapat disiapkan di browser ini.");

  context.fillStyle = "#eee7db";
  context.fillRect(0, 0, canvas.width, canvas.height);
  photoImages.forEach((image, index) => drawPhoto(context, image, PHOTO_SLOTS[index]));
  context.drawImage(frame, 0, 0, canvas.width, canvas.height);

  const toBlob = (target: HTMLCanvasElement, quality: number) =>
    new Promise<Blob | null>((resolve) => target.toBlob(resolve, "image/jpeg", quality));

  let uploadBlob: Blob | null = null;
  for (const quality of [0.9, 0.82, 0.74, 0.66, 0.58, 0.5]) {
    const blob = await toBlob(canvas, quality);
    if (blob && blob.size <= MAX_UPLOAD_BYTES) {
      uploadBlob = blob;
      break;
    }
  }

  if (!uploadBlob) {
    // Fallback: downscale to 75% so the upload always fits the 1 MiB limit.
    const small = document.createElement("canvas");
    small.width = Math.round(canvas.width * 0.75);
    small.height = Math.round(canvas.height * 0.75);
    const smallContext = small.getContext("2d");
    if (smallContext) {
      smallContext.drawImage(canvas, 0, 0, small.width, small.height);
      for (const quality of [0.8, 0.7, 0.6, 0.5, 0.4]) {
        const blob = await toBlob(small, quality);
        if (blob && blob.size <= MAX_UPLOAD_BYTES) {
          uploadBlob = blob;
          break;
        }
      }
    }
  }

  const archiveBlob = includeArchive ? await toBlob(canvas, 0.94) : null;

  return { archiveBlob, uploadBlob };
}

export default function CaptureBooth() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const countdownTimerRef = useRef<number | null>(null);
  const photosRef = useRef<Array<string | null>>([null, null, null]);
  const currentShotRef = useRef(0);
  const qrRequestRef = useRef(0);
  const photoExpiresAtRef = useRef("");
  const uploadRequestRef = useRef(0);
  const archiveRequestRef = useRef(0);
  const qrCloseButtonRef = useRef<HTMLButtonElement>(null);
  const photoPreviewCloseButtonRef = useRef<HTMLButtonElement>(null);
  const [status, setStatus] = useState<BoothStatus>("connecting");
  const [stage, setStage] = useState<BoothStage>("capture");
  const [errorMessage, setErrorMessage] = useState("");
  const [mirrorPreview, setMirrorPreview] = useState(true);
  useEffect(() => {
    const storedMirror = window.localStorage.getItem(MIRROR_STORAGE_KEY);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (storedMirror === "false") setMirrorPreview(false);
  }, []);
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

    const slugMatch = /^\/api\/photos\/([0-9A-Za-z]{22})\/share$/.exec(sharePath);
    const isPublicHost = !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(window.location.hostname);
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 35_000);
    try {
      let url = "";
      let expiresAt = "";

      if (slugMatch && isPublicHost) {
        // Permanent public link; the server mints a fresh signed URL on each scan.
        url = `${window.location.origin}/p/${slugMatch[1]}`;
        expiresAt = photoExpiresAtRef.current;
      } else {
        const response = await fetch(sharePath, { signal: controller.signal });
        const result = await readJson(response);
        url =
          typeof result === "object" &&
          result !== null &&
          "url" in result &&
          typeof result.url === "string"
            ? result.url
            : "";
        expiresAt =
          typeof result === "object" &&
          result !== null &&
          "expiresAt" in result &&
          typeof result.expiresAt === "string"
            ? result.expiresAt
            : "";
        if (!response.ok) url = "";
      }

      if (!url) {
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
    const timeout = window.setTimeout(() => controller.abort(), 35_000);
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

    const maxAttempts = 3;
    let lastError = "Kolase belum tersimpan di server.";

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      if (requestId !== uploadRequestRef.current) return;

      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 35_000);
      let retryable = true;
      try {
        const formData = new FormData();
        formData.append("image", blob, "photobooth-ppgt-natal-2026.jpg");
        const response = await fetch("/api/photos", {
          method: "POST",
          body: formData,
          signal: controller.signal,
        });
        const result = await readJson(response);
        const field = (name: string) =>
          typeof result === "object" &&
          result !== null &&
          name in result &&
          typeof (result as Record<string, unknown>)[name] === "string"
            ? ((result as Record<string, unknown>)[name] as string)
            : "";
        const sharePath = field("sharePath");

        if (response.ok && sharePath) {
          if (requestId !== uploadRequestRef.current) return;
          photoExpiresAtRef.current = field("expiresAt");
          setApiSharePath(sharePath);
          setUploadStatus("ready");
          setUploadMessage("");
          void generateQrCode(sharePath);
          return;
        }

        lastError =
          field("error") ||
          (response.status >= 500
            ? "Server sedang sibuk."
            : "Kolase belum tersimpan di server.");
        // 4xx (auth, quota, validation) will not succeed on retry, except 429.
        retryable = response.status >= 500 || response.status === 429;
      } catch {
        lastError = "Koneksi internet bermasalah.";
      } finally {
        window.clearTimeout(timeout);
      }

      if (!retryable || attempt === maxAttempts) break;
      await sleep(attempt * 2000);
    }

    if (requestId === uploadRequestRef.current) {
      setUploadStatus("error");
      setUploadMessage(`Foto belum tersimpan online: ${lastError}`);
      setQrMessage("Kode QR belum tersedia karena penyimpanan online gagal.");
    }
  }

  async function prepareDownload() {
    const completedPhotos = photosRef.current.filter((photo): photo is string => photo !== null);
    if (completedPhotos.length !== PHOTO_SLOTS.length) return;

    setIsComposing(true);
    setErrorMessage("");
    try {
      const collage = await composeCollage(completedPhotos, LOCAL_ARCHIVE_ENABLED);
      setHasPreparedCollage(true);
      setUploadBlob(collage.uploadBlob);
      setArchiveStatus(
        LOCAL_ARCHIVE_ENABLED
          ? collage.archiveBlob
            ? "saving"
            : "error"
          : "idle",
      );
      setArchiveMessage(
        !LOCAL_ARCHIVE_ENABLED || collage.archiveBlob
          ? ""
          : "File arsip tidak dapat dibuat.",
      );
      setUploadStatus("idle");
      setUploadMessage("");
      clearQr();

      if (LOCAL_ARCHIVE_ENABLED && collage.archiveBlob) {
        void saveArchive(collage.archiveBlob);
      }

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
            <p className="section-kicker">STUDIO · SESI FOTO</p>
            <h1 className="setup-title">Masuk frame.</h1>
          </div>

          <section className="capture-layout capture-layout-shooting" aria-label="Pengambilan foto">
            <div className="capture-workspace">
              <div className="capture-live-panel">
                <div className="capture-live-toolbar">
                  <span>TAMPILAN KAMERA</span>
                  <span className={`capture-live-status${status === "ready" ? " is-ready" : ""}`}>
                    {status === "ready" ? "LIVE" : status === "connecting" ? "CONNECTING" : "OFFLINE"}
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
                  <div className="capture-shots" role="group" aria-label="Foto sesi">
                    {photos.map((photo, index) => (
                      <div className={`capture-shot${index === currentShot ? " is-current" : ""}`} key={index}>
                        <button
                          className="capture-shot-preview"
                          type="button"
                          onClick={() => {
                            if (photo) setPreviewedPhoto({ photo, index });
                            else chooseShot(index);
                          }}
                          aria-label={photo ? `Lihat foto ${index + 1} dan opsi ambil ulang` : `Pilih slot foto ${index + 1}`}
                          aria-pressed={currentShot === index}
                          disabled={status !== "ready" || countdown !== null || isComposing || uploadStatus === "uploading" || archiveStatus === "saving"}
                        >
                          {photo ? (
                            <span className="capture-shot-image" style={{ backgroundImage: `url("${photo}")` }} />
                          ) : (
                            <span className="capture-shot-empty">+</span>
                          )}
                          <span className="capture-shot-number">{String(index + 1).padStart(2, "0")}</span>
                        </button>
                      </div>
                    ))}
                  </div>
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
                alt="Kolase foto dengan frame acara"
                fill
                priority
                sizes="(max-width: 980px) 32vh, 38vh"
              />
            </div>
          </div>
          <div className="capture-review-panel">
            <p className="section-kicker">PRATINJAU HASIL</p>
            <h1 id="capture-review-title" className="setup-title">Sesi foto selesai.</h1>
            <p className="capture-review-note">
              Tiga jepretan siap dibagikan.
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
                Bagikan lewat QR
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
            <p className="section-kicker">SIAP DIBAGIKAN</p>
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
                Berlaku hingga {new Date(qrExpiresAt).toLocaleString("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}.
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
