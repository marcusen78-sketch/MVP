import { useEffect, useRef, useState, useCallback } from "react";
import type { HandLandmarkerResult } from "@mediapipe/tasks-vision";
import MediaPipeWorker from "../workers/mediapipe.worker?worker";

export interface UseHandTrackerOptions {
  onResults?: (result: HandLandmarkerResult, timestamp: number) => void;
}

export function useHandTracker(options?: UseHandTrackerOptions) {
  const [isReady, setIsReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  
  const workerRef = useRef<Worker | null>(null);
  const onResultsRef = useRef(options?.onResults);
  const isProcessingRef = useRef(false);

  // Sync callback ref to avoid effect re-triggers
  useEffect(() => {
    onResultsRef.current = options?.onResults;
  }, [options?.onResults]);

  // Clean up and terminate worker
  const stopTracker = useCallback(() => {
    if (workerRef.current) {
      workerRef.current.terminate();
      workerRef.current = null;
    }
    setIsReady(false);
    isProcessingRef.current = false;
  }, []);

  const startTracker = useCallback(() => {
    stopTracker();
    setError(null);

    try {
      // Create Web Worker using Vite's ?worker import
      const worker = new MediaPipeWorker();

      worker.onmessage = (event: MessageEvent) => {
        const { type, result, timestamp, error: workerError } = event.data;

        if (type === "ready") {
          setIsReady(true);
        } else if (type === "result") {
          isProcessingRef.current = false;
          if (onResultsRef.current && result) {
            onResultsRef.current(result, timestamp);
          }
        } else if (type === "error") {
          setError(workerError || "Error desconocido en el Worker");
          isProcessingRef.current = false;
        }
      };

      worker.postMessage({ type: "init" });
      workerRef.current = worker;
    } catch (err: any) {
      setError("Error al inicializar el Web Worker: " + (err.message || err.toString()));
    }
  }, [stopTracker]);

  // Feed frame to worker
  const processVideoFrame = useCallback(async (videoElement: HTMLVideoElement) => {
    const worker = workerRef.current;
    if (!worker || !isReady || isProcessingRef.current) {
      return;
    }

    if (videoElement.readyState < 2) {
      // HAVE_CURRENT_DATA (2) or higher is needed
      return;
    }

    isProcessingRef.current = true;

    try {
      // Create ImageBitmap from video frame (fast, zero-copy, off-thread)
      const imageBitmap = await createImageBitmap(videoElement);
      const timestamp = performance.now();

      // Transfer ImageBitmap ownership to the worker (zero-copy)
      worker.postMessage(
        {
          type: "process-frame",
          imageBitmap,
          timestamp
        },
        [imageBitmap]
      );
    } catch (err) {
      isProcessingRef.current = false;
      // Fail silently for single-frame extraction errors during unmounting
    }
  }, [isReady]);

  // Strict Mode lifecycle cleanup
  useEffect(() => {
    startTracker();
    return () => {
      stopTracker();
    };
  }, [startTracker, stopTracker]);

  return {
    isReady,
    error,
    processVideoFrame,
    restartTracker: startTracker
  };
}
