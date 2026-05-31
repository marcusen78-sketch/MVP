import { FilesetResolver, HandLandmarker } from "@mediapipe/tasks-vision";
import type { HandLandmarkerResult } from "@mediapipe/tasks-vision";

console.log("[Worker] Script cargado correctamente.");

let handLandmarker: HandLandmarker | null = null;

async function initLandmarker() {
  console.log("[Worker] Inicializando FilesetResolver...");
  try {
    // Parche de seguridad e inyección global para Web Workers en modo ES Module (Vite)
    if (!(self as any).ModuleFactory) {
      console.log("[Worker] Parcheando y cargando vision_wasm_internal.js de forma manual...");
      const jsUrl = self.location.origin + "/wasm/vision_wasm_internal.js";
      const response = await fetch(jsUrl);
      if (!response.ok) {
        throw new Error(`No se pudo descargar vision_wasm_internal.js: ${response.status} ${response.statusText}`);
      }
      let code = await response.text();
      // Reemplaza la declaración var por una propiedad explícita de self
      code = code.replace("var ModuleFactory =", "self.ModuleFactory =");
      // Ejecuta en el contexto global del Web Worker
      const runInGlobalScope = new Function(code);
      runInGlobalScope.call(self);
      console.log("[Worker] ModuleFactory inyectado globalmente:", !!(self as any).ModuleFactory);
    }

    const vision = await FilesetResolver.forVisionTasks(
      self.location.origin + "/wasm"
    );
    console.log("[Worker] FilesetResolver cargado. Cargando HandLandmarker...");
    
    handLandmarker = await HandLandmarker.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath: self.location.origin + "/models/hand_landmarker.task",
      },
      runningMode: "VIDEO",
      numHands: 2,
      minHandDetectionConfidence: 0.5,
      minHandPresenceConfidence: 0.5,
      minTrackingConfidence: 0.5
    });

    console.log("[Worker] HandLandmarker inicializado con éxito.");
    postMessage({ type: "ready" });
  } catch (error: any) {
    console.error("[Worker] Error en la inicialización:", error);
    postMessage({ 
      type: "error", 
      error: error.message || error.toString() 
    });
  }
}

self.onmessage = async (event: MessageEvent) => {
  const { type, imageBitmap, timestamp } = event.data;

  if (type === "init") {
    await initLandmarker();
  } else if (type === "process-frame") {
    if (!handLandmarker) {
      if (imageBitmap && typeof imageBitmap.close === "function") {
        imageBitmap.close();
      }
      postMessage({ type: "error", error: "Landmarker no inicializado" });
      return;
    }

    try {
      const result: HandLandmarkerResult = handLandmarker.detectForVideo(imageBitmap, timestamp);
      postMessage({
        type: "result",
        result,
        timestamp
      });
    } catch (error: any) {
      console.error("[Worker] Error al procesar frame:", error);
      postMessage({ 
        type: "error", 
        error: error.message || error.toString() 
      });
    } finally {
      if (imageBitmap && typeof imageBitmap.close === "function") {
        imageBitmap.close();
      }
    }
  }
};
