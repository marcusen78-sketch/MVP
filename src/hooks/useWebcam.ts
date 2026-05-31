import { useState, useEffect, useRef, useCallback } from "react";

export function useWebcam() {
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const activeStreamRef = useRef<MediaStream | null>(null);

  const stopWebcam = useCallback(() => {
    if (activeStreamRef.current) {
      activeStreamRef.current.getTracks().forEach((track) => {
        track.stop();
      });
      activeStreamRef.current = null;
      setStream(null);
    }
  }, []);

  const startWebcam = useCallback(async () => {
    // Clean up any existing stream before starting a new one
    stopWebcam();
    setIsLoading(true);
    setError(null);

    try {
      const mediaStream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 640 },
          height: { ideal: 480 },
          frameRate: { ideal: 30 }
        },
        audio: false
      });

      activeStreamRef.current = mediaStream;
      setStream(mediaStream);
    } catch (err: any) {
      setError(err.name === "NotAllowedError" 
        ? "Acceso a la cámara denegado. Por favor, concede los permisos." 
        : "Error al acceder a la cámara: " + (err.message || err.toString())
      );
    } finally {
      setIsLoading(false);
    }
  }, [stopWebcam]);

  // Handle Strict Mode double-mount and component unmount
  useEffect(() => {
    return () => {
      stopWebcam();
    };
  }, [stopWebcam]);

  return {
    stream,
    error,
    isLoading,
    startWebcam,
    stopWebcam,
    isActive: !!stream
  };
}
