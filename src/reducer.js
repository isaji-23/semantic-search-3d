/**
 * reducer.js — reducción de dimensionalidad: UMAP y PCA
 *
 * Dos algoritmos para proyectar embeddings de 384D a 3D:
 *
 * UMAP — preserva estructura topológica local. Bueno para ver clusters
 *   semánticos, pero las distancias 3D NO son proporcionales a similitud coseno.
 *
 * PCA — proyección lineal que maximiza la varianza preservada. Como los
 *   embeddings están L2-normalizados, distancia euclidiana ≈ disimilitud coseno,
 *   así que puntos cercanos en PCA son genuinamente más similares.
 */
import { UMAP } from 'umap-js';

const MIN_PHRASES = 4; // UMAP necesita al menos este número de puntos

/**
 * Reduce N vectores de alta dimensión a coordenadas 3D normalizadas.
 * @param {Float32Array[]} vectors — embeddings de las frases
 * @returns {{ coords: number[][]|null, valid: boolean, reason?: string }}
 */
export function reduceTo3D(vectors) {
  if (vectors.length < MIN_PHRASES) {
    return {
      coords: null,
      valid: false,
      reason: `Añade al menos ${MIN_PHRASES} frases para la visualización 3D`,
    };
  }

  // umap-js trabaja con arrays normales, no Float32Array
  const data = vectors.map(v => Array.from(v));

  // nNeighbors no puede ser >= número de muestras
  const nNeighbors = Math.min(5, vectors.length - 1);

  const umap = new UMAP({
    nComponents: 3,
    nNeighbors,
    minDist: 0.3,
  });

  const raw = umap.fit(data);
  const coords = normalizeCoords(raw);

  return { coords, valid: true };
}

// ─── PCA ────────────────────────────────────────────────────────────────────

/**
 * Extrae top-k vectores propios de una matriz simétrica n×n
 * mediante iteración de potencias con desinflado.
 */
function powerIteration(M, k, iters = 200) {
  const n = M.length;
  const A = M.map(r => [...r]);
  const result = [];

  for (let pc = 0; pc < k; pc++) {
    // Inicio determinista: vector canónico (o [1,1,...] si n=1)
    let v = new Array(n).fill(0);
    v[pc % n] = 1;

    for (let it = 0; it < iters; it++) {
      const Av = A.map((row, i) => row.reduce((s, x, j) => s + x * v[j], 0));
      const norm = Math.sqrt(Av.reduce((s, x) => s + x * x, 0));
      if (norm < 1e-12) break;
      v = Av.map(x => x / norm);
    }

    const lambda = v.reduce((s, vi, i) => s + vi * A[i].reduce((ss, x, j) => ss + x * v[j], 0), 0);
    result.push({ v, lambda });

    // Desinflado: A = A - λ·vvᵀ
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++)
        A[i][j] -= lambda * v[i] * v[j];
  }
  return result;
}

/**
 * PCA 3D mediante matriz de Gram (eficiente cuando n << 384).
 * Distancias en el espacio de salida ≈ disimilitud coseno.
 * @param {Float32Array[]} vectors
 * @returns {{ coords: number[][]|null, valid: boolean, reason?: string }}
 */
export function pcaTo3D(vectors) {
  if (vectors.length < 2) {
    return { coords: null, valid: false, reason: 'Añade al menos 2 frases para PCA' };
  }

  const n = vectors.length;
  const d = vectors[0].length;

  // Centrar embeddings
  const mean = new Array(d).fill(0);
  vectors.forEach(v => { for (let j = 0; j < d; j++) mean[j] += v[j] / n; });
  const X = vectors.map(v => Array.from(v).map((x, j) => x - mean[j]));

  // Matriz de Gram G = X·Xᵀ  (n×n)
  const G = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) =>
      X[i].reduce((s, x, k) => s + x * X[j][k], 0)
    )
  );

  // Top min(3, n-1) vectores propios
  const nComp = Math.min(3, n - 1);
  const eigens = powerIteration(G, nComp);

  // coords[i][k] = u_k[i] · √λ_k  (equivale a X·V_k para SVD X=UΣVᵀ)
  const raw = X.map((_, i) => {
    const c = eigens.map(({ v, lambda }) => v[i] * Math.sqrt(Math.max(lambda, 0)));
    while (c.length < 3) c.push(0);
    return c;
  });

  return { coords: normalizeCoords(raw), valid: true };
}

// ─── Normalización ───────────────────────────────────────────────────────────

/**
 * Normaliza las coordenadas al rango [-1, 1] en cada eje.
 * @param {number[][]} coords
 * @returns {number[][]}
 */
function normalizeCoords(coords) {
  if (!coords || coords.length === 0) return coords;

  const dims = 3;
  const mins = Array(dims).fill(Infinity);
  const maxs = Array(dims).fill(-Infinity);

  coords.forEach(c => {
    for (let d = 0; d < dims; d++) {
      if (c[d] < mins[d]) mins[d] = c[d];
      if (c[d] > maxs[d]) maxs[d] = c[d];
    }
  });

  return coords.map(c =>
    c.map((v, d) => {
      const range = maxs[d] - mins[d];
      if (range < 1e-8) return 0;
      return (v - mins[d]) / range * 2 - 1; // normalizado a [-1, 1]
    })
  );
}
