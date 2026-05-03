/**
 * search.js — funciones de similitud semántica
 *
 * Implementa la similitud coseno para comparar embeddings.
 * Son funciones puras: sin estado, sin efectos secundarios.
 *
 * ¿Por qué similitud coseno?
 * Mide el ángulo entre dos vectores, no su distancia euclidiana.
 * Dos frases con el mismo significado tendrán vectores apuntando
 * en la misma dirección, aunque tengan distinta longitud.
 * Resultado: -1 (opuestos) a 1 (idénticos).
 */

/**
 * Calcula la similitud coseno entre dos vectores.
 * @param {Float32Array} a
 * @param {Float32Array} b
 * @returns {number} valor entre -1 y 1
 */
export function cosineSimilarity(a, b) {
  let dot = 0;
  let normA = 0;
  let normB = 0;

  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }

  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

/**
 * Ordena el corpus por similitud semántica respecto a un vector query.
 * @param {Float32Array} queryVec — embedding de la frase buscada
 * @param {Array<{text: string, embedding: Float32Array}>} corpus — todas las frases
 * @returns {Array<{text: string, score: number, index: number}>} ordenado de mayor a menor similitud
 */
export function rankByQuery(queryVec, corpus) {
  return corpus
    .map((item, index) => ({
      text: item.text,
      score: cosineSimilarity(queryVec, item.embedding),
      index,
    }))
    .sort((a, b) => b.score - a.score);
}
