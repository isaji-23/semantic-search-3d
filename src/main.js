/**
 * main.js — punto de entrada y orquestación
 *
 * Responsabilidad: inicializar todos los módulos en orden y
 * coordinar la carga del modelo con las actualizaciones de la UI.
 *
 * Orden de arranque:
 *   1. initScene()  — crea el renderer WebGL (no necesita el modelo)
 *   2. initUI()     — conecta los eventos DOM (no necesita el modelo)
 *   3. loadModel()  — descarga ~25MB, actualiza barra de progreso
 *   4. loadInitialPhrases() — genera embeddings para las 15 frases de ejemplo
 *   5. hideLoadingOverlay() — muestra la aplicación al usuario
 */
import { loadModel } from "./embedder.js";
import { initScene } from "./scene.js";
import {
  initUI,
  loadInitialPhrases,
  updateLoadingProgress,
  hideLoadingOverlay,
  setGlobalLoading,
  onSphereSelected,
} from "./ui.js";

async function main() {
  const canvas = document.getElementById("scene-canvas");

  // Inicializar escena 3D y eventos DOM (no requieren el modelo)
  console.log("Iniciando escena...");
  initScene(canvas, onSphereSelected);
  console.log("Inicializando UI...");
  initUI();

  try {
    console.log("Cargando el modelo de embeddings...");
    await loadModel((info) => {
      // Si recibimos un progreso numérico simple, lo usamos directamente
      if (info.status === "progress" && typeof info.progress === "number") {
        updateLoadingProgress(info.progress);
      }
      // Si el modelo ya terminó de cargar (status 'done' o 'ready')
      else if (info.status === "ready" || info.status === "done") {
        updateLoadingProgress(100);
      }
    });


    console.log("Modelo listo, empezando frases iniciales")
    // IMPORTANTE: Asegúrate de que esta función no esté bloqueada
    await loadInitialPhrases();

    hideLoadingOverlay();
    setGlobalLoading(false);
  } catch (err) {
    console.error("Error al inicializar la aplicación:", err);
    const label = document.getElementById("progress-label");
    if (label) {
      label.textContent = "⚠ Error al cargar el modelo. Revisa la consola.";
      label.style.color = "#FF6B6B";
    }
  }

  // try {
  //   // Cargar el modelo con seguimiento de progreso por archivo
  //   // El callback recibe múltiples eventos por los distintos archivos del modelo
  //   const fileProgress = {};

  //   await loadModel((info) => {
  //     if (info.status === 'progress' && typeof info.progress === 'number') {
  //       // Acumular progreso por archivo y calcular media
  //       fileProgress[info.file] = info.progress;
  //       const values = Object.values(fileProgress);
  //       const avg = values.reduce((a, b) => a + b, 0) / values.length;
  //       updateLoadingProgress(avg);
  //     }
  //   });

  //   // Modelo listo — generar embeddings para las frases de ejemplo
  //   await loadInitialPhrases();

  //   // Mostrar la aplicación
  //   hideLoadingOverlay();
  //   setGlobalLoading(false);

  // } catch (err) {
  //   console.error('Error al inicializar la aplicación:', err);
  //   const label = document.getElementById('progress-label');
  //   if (label) {
  //     label.textContent = '⚠ Error al cargar el modelo. Revisa la consola.';
  //     label.style.color = '#FF6B6B';
  //   }
  // }
}

main();
