"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type CameraStatus = "idle" | "connecting" | "ready" | "error";
type CameraDevice = Pick<MediaDeviceInfo, "deviceId" | "label">;

const CAMERA_STORAGE_KEY = "ppgt-natal-2026-camera-id";

export default function CameraSetup() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [devices, setDevices] = useState<CameraDevice[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [status, setStatus] = useState<CameraStatus>("idle");
  const [mirrorPreview, setMirrorPreview] = useState(true);
  const [errorMessage, setErrorMessage] = useState("");
  const [saved, setSaved] = useState(false);

  const refreshDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) {
      setErrorMessage("Browser ini tidak mendukung pemilihan kamera. Gunakan Chrome atau Edge terbaru.");
      return;
    }

    const cameras = (await navigator.mediaDevices.enumerateDevices())
      .filter((device) => device.kind === "videoinput")
      .map(({ deviceId, label }) => ({ deviceId, label }));
    setDevices(cameras);

    const storedId = window.localStorage.getItem(CAMERA_STORAGE_KEY);
    if (!selectedId && storedId && cameras.some((device) => device.deviceId === storedId)) {
      setSelectedId(storedId);
    } else if (!selectedId && cameras.length > 0) {
      setSelectedId(cameras[0].deviceId);
    }
  }, [selectedId]);

  const stopCurrentStream = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  const connectCamera = useCallback(async (deviceId?: string) => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setStatus("error");
      setErrorMessage("Akses kamera tidak tersedia. Buka aplikasi melalui HTTPS atau localhost.");
      return;
    }

    setStatus("connecting");
    setErrorMessage("");
    setSaved(false);
    stopCurrentStream();

    const device = deviceId ? { deviceId: { exact: deviceId } } : {};
    const videoConstraints: MediaTrackConstraints[] = [
      { ...device, width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } },
      { ...device, width: { ideal: 1280 }, height: { ideal: 720 } },
      device,
    ];

    let stream: MediaStream | undefined;
    let lastError: unknown;
    for (const video of videoConstraints) {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video, audio: false });
        break;
      } catch (error) {
        lastError = error;
      }
    }

    if (!stream) {
      setStatus("error");
      const name = lastError instanceof DOMException ? lastError.name : "";
      if (name === "NotAllowedError" || name === "PermissionDeniedError") {
        setErrorMessage("Izin kamera belum diberikan. Izinkan kamera melalui ikon gembok di address bar, lalu coba lagi.");
      } else if (name === "NotFoundError" || name === "OverconstrainedError") {
        setErrorMessage("Kamera tidak ditemukan. Periksa kabel atau pilih perangkat kamera lain.");
      } else if (name === "NotReadableError") {
        setErrorMessage("Kamera sedang digunakan aplikasi lain. Tutup Zoom, OBS, atau aplikasi kamera, lalu coba lagi.");
      } else {
        setErrorMessage("Kamera belum dapat dibuka. Periksa perangkat dan izin browser, lalu coba kembali.");
      }
      return;
    }

    streamRef.current = stream;
    const track = stream.getVideoTracks()[0];
    track.addEventListener("ended", () => {
      if (streamRef.current === stream) {
        setStatus("error");
        setErrorMessage("Koneksi kamera terputus. Sambungkan kembali perangkat untuk melanjutkan.");
      }
    });

    if (videoRef.current) {
      videoRef.current.srcObject = stream;
      try {
        await videoRef.current.play();
      } catch {
        setStatus("error");
        setErrorMessage("Preview kamera tidak dapat diputar. Coba muat ulang halaman setup.");
        return;
      }
    }

    const actualDeviceId = track.getSettings().deviceId;
    if (actualDeviceId) setSelectedId(actualDeviceId);
    setStatus("ready");
    await refreshDevices();
  }, [refreshDevices, stopCurrentStream]);

  useEffect(() => {
    void Promise.resolve().then(refreshDevices);
    const handleDeviceChange = () => void refreshDevices();
    navigator.mediaDevices?.addEventListener("devicechange", handleDeviceChange);

    return () => {
      navigator.mediaDevices?.removeEventListener("devicechange", handleDeviceChange);
      stopCurrentStream();
    };
  }, [refreshDevices, stopCurrentStream]);

  function saveCamera() {
    if (status !== "ready" || !selectedId) return;
    window.localStorage.setItem(CAMERA_STORAGE_KEY, selectedId);
    setSaved(true);
  }

  const selectedCamera = devices.find((device) => device.deviceId === selectedId);
  const statusText = status === "ready"
    ? "Kamera aktif"
    : status === "connecting"
      ? "Menghubungkan kamera"
      : status === "error"
        ? "Perlu pemeriksaan"
        : "Belum terhubung";

  return (
    <section className="camera-layout" aria-label="Pengaturan kamera">
      <div className="camera-controls">
        <p className="section-kicker">SUMBER GAMBAR</p>
        <div className="camera-state" role="status" aria-live="polite">
          <span className={`camera-state-dot${status === "ready" ? " is-ready" : ""}`} />
          <span>{statusText}</span>
        </div>

        <label className="field-label" htmlFor="camera-device">Pilih kamera</label>
        <select
          className="camera-select"
          id="camera-device"
          value={selectedId}
          onChange={(event) => {
            setSelectedId(event.target.value);
            setSaved(false);
            if (status === "ready") void connectCamera(event.target.value);
          }}
          disabled={status === "connecting"}
        >
          {devices.length === 0 && <option value="">Kamera belum terdeteksi</option>}
          {devices.map((device, index) => (
            <option key={device.deviceId} value={device.deviceId}>
              {device.label || `Kamera ${index + 1}`}
            </option>
          ))}
        </select>
        <p className="camera-help">
          DSLR dapat muncul sebagai USB Video atau capture card.
        </p>

        <div className="camera-actions">
          <button
            className="button-secondary"
            type="button"
            onClick={() => void connectCamera(selectedId || undefined)}
            disabled={status === "connecting"}
          >
            {status === "connecting" ? "Menghubungkan…" : status === "ready" ? "Sambungkan ulang" : "Hubungkan kamera"}
          </button>
          <button
            className="button-secondary"
            type="button"
            onClick={saveCamera}
            disabled={status !== "ready"}
          >
            {saved ? "Pilihan kamera tersimpan" : "Kunci pilihan kamera"}
          </button>
        </div>

        <label className="mirror-toggle">
          <input
            type="checkbox"
            checked={mirrorPreview}
            onChange={(event) => setMirrorPreview(event.target.checked)}
          />
          Cerminkan preview saja
        </label>

        {selectedCamera?.label && (
          <p className="camera-help">Perangkat terpilih: {selectedCamera.label}</p>
        )}
        {errorMessage && <p className="camera-error" role="alert">{errorMessage}</p>}
      </div>

      <div className="camera-preview-panel">
        <div className="preview-toolbar">
          <span>PREVIEW KAMERA</span>
          <span>{status === "ready" ? "LANGSUNG" : "MENUNGGU"}</span>
        </div>
        <div className="preview-screen">
          <video
            ref={videoRef}
            className={`camera-video${mirrorPreview ? " is-mirrored" : ""}`}
            autoPlay
            muted
            playsInline
            hidden={status !== "ready"}
            aria-label="Preview langsung kamera"
          />
          {status !== "ready" && (
            <div className="preview-empty">
              <span className="preview-lens" aria-hidden="true">◎</span>
              <strong>Ruang untuk momen Anda</strong>
              <p>Hubungkan kamera untuk melihat preview langsung di sini.</p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
