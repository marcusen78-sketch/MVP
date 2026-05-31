import { useRef, useEffect, useCallback } from "react";
import { useWebcam } from "./hooks/useWebcam";
import { useHandTracker } from "./hooks/useHandTracker";
import { HandVisualizer3D } from "./components/HandVisualizer3D";
import type { HandVisualizerRef } from "./components/HandVisualizer3D";
import type { HandLandmarkerResult } from "@mediapipe/tasks-vision";

export default function App() {
  const visualizerRef = useRef<HandVisualizerRef | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const animationFrameRef = useRef<number | null>(null);

  // Performance monitoring variables
  const frameCountRef = useRef<number>(0);
  const lastFpsTimeRef = useRef<number>(performance.now());

  // Callback triggered when Web Worker completes hand coordinate inference
  const handleTrackingResults = useCallback((result: HandLandmarkerResult) => {
    // Directly update Three.js meshes using imperatively exposed ref to bypass React rendering cycles
    if (visualizerRef.current) {
      visualizerRef.current.updateHandData(result);
    }

    // Monitor FPS via lightweight console logging (non-intrusive, no React state change)
    frameCountRef.current += 1;
    const now = performance.now();
    const elapsed = now - lastFpsTimeRef.current;
    if (elapsed >= 3000) {
      const fps = Math.round((frameCountRef.current * 1000) / elapsed);
      console.log(`[Performance] 3D Hands Pipeline running at ${fps} FPS`);
      frameCountRef.current = 0;
      lastFpsTimeRef.current = now;
    }
  }, []);

  const { stream, isActive, startWebcam, stopWebcam } = useWebcam();
  const { isReady: isTrackerReady, processVideoFrame } = useHandTracker({
    onResults: handleTrackingResults
  });

  // Automatically start camera stream once the MediaPipe worker is initialized
  useEffect(() => {
    if (isTrackerReady && !isActive) {
      console.log("[App] Tracker listo. Iniciando cámara automáticamente...");
      startWebcam();
    }
    return () => {
      if (isActive) {
        stopWebcam();
      }
    };
  }, [isTrackerReady, isActive, startWebcam, stopWebcam]);

  // Connect webcam media stream to off-screen HTMLVideoElement
  useEffect(() => {
    if (videoRef.current) {
      if (stream) {
        videoRef.current.srcObject = stream;
        videoRef.current.play().catch(err => {
          console.error("[App] Fallo al reproducir stream de vídeo:", err);
        });
      } else {
        videoRef.current.srcObject = null;
      }
    }
  }, [stream]);

  // Frame processing loop using requestAnimationFrame
  useEffect(() => {
    let active = true;

    const runLoop = async () => {
      if (!active) return;

      if (videoRef.current && isActive && isTrackerReady) {
        await processVideoFrame(videoRef.current);
      }

      if (active) {
        animationFrameRef.current = requestAnimationFrame(runLoop);
      }
    };

    if (isActive && isTrackerReady) {
      animationFrameRef.current = requestAnimationFrame(runLoop);
    }

    return () => {
      active = false;
      if (animationFrameRef.current !== null) {
        cancelAnimationFrame(animationFrameRef.current);
        animationFrameRef.current = null;
      }
    };
  }, [isActive, isTrackerReady, processVideoFrame]);

  return (
    <div style={{ width: "100vw", height: "100vh", backgroundColor: "#ffffff", overflow: "hidden", position: "relative" }}>
      {/* Hidden video element used to capture frames and pipe them into MediaPipe */}
      <video
        ref={videoRef}
        style={{ display: "none" }}
        playsInline
        muted
      />

      {/* Fullscreen 3D hand visualizer */}
      <HandVisualizer3D ref={visualizerRef} />

      {/* Subtle indicator of worker readiness */}
      {!isTrackerReady && (
        <div style={{
          position: "absolute",
          top: "50%",
          left: "50%",
          transform: "translate(-50%, -50%)",
          color: "#64748b",
          fontFamily: "system-ui, sans-serif",
          fontSize: "14px",
          pointerEvents: "none",
          zIndex: 10
        }}>
          Inicializando MediaPipe Web Worker...
        </div>
      )}
    </div>
  );
}
