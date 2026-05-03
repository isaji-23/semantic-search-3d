/**
 * embedder.js — singleton para gestión del modelo de embeddings
 *
 * ¿Qué es un embedding?
 * Una representación numérica de texto: una frase se convierte en
 * un vector de 384 números que captura su significado semántico.
 * Frases similares producen vectores similares (cercanos en el espacio).
 *
 * Modelo: Xenova/all-MiniLM-L6-v2
 *   - Dimensión de salida: 384
 *   - Tamaño: ~25MB (versión cuantizada ONNX)
 *   - Se descarga una sola vez y queda cacheado en IndexedDB del navegador
 *   - Optimizado para similitud semántica de frases
 *
 * Transformers.js permite ejecutar modelos de HuggingFace directamente
 * en el navegador usando ONNX Runtime + WebAssembly. Sin backend.
 */
import { pipeline, env } from "@xenova/transformers";

env.allowLocalModels = true;   // usa /public/models/ si existe (dev local)
env.allowRemoteModels = true;  // descarga de HuggingFace CDN si no hay modelo local (Vercel)
env.localModelPath = "/models/";

/** @type {import('@xenova/transformers').FeatureExtractionPipeline|null} */
let extractor = null;

export async function loadModel(onProgress) {
  // El nombre aquí debe coincidir con el nombre de la carpeta en /public/models/
  extractor = await pipeline("feature-extraction", "Xenova/all-MiniLM-L6-v2", {
    progress_callback: onProgress,
    // Forzamos a que busque la versión cuantizada para que pese menos
    quantized: true,
  });
}

export async function embed(text) {
  if (!extractor) {
    throw new Error("Modelo no cargado.");
  }
  const output = await extractor(text, { pooling: "mean", normalize: true });
  return output.data;
}

export function isModelReady() {
  return extractor !== null;
}
