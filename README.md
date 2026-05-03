# Semantic Search 3D

Visualizador interactivo de búsqueda semántica en 3D que se ejecuta íntegramente en el navegador, sin backend. Desarrollado como demo para una charla sobre semantic search.

Introduce frases en español, observa cómo el modelo las representa como puntos en el espacio y busca por significado, no por palabras exactas.

## Instalación y arranque

```bash
npm install
npm run dev
```

Abre `http://localhost:5173` en el navegador. La primera carga descarga ~25 MB del modelo.

## Módulos

| Archivo | Responsabilidad |
|---|---|
| `src/embedder.js` | Singleton que carga el modelo ONNX y convierte texto → vector de 384 dimensiones |
| `src/reducer.js` | Reduce los vectores de 384D a 3D mediante UMAP para poder visualizarlos |
| `src/search.js` | Funciones puras: similitud coseno y ranking semántico por query |
| `src/scene.js` | Escena Three.js: esferas, líneas de similitud, controles de cámara, hover/clic |
| `src/ui.js` | Estado de la aplicación, eventos DOM y animaciones GSAP |
| `src/main.js` | Punto de entrada: orquesta la carga del modelo y la inicialización |

## Cómo funciona

### 1. Embeddings

Cada frase se convierte en un vector de 384 números usando el modelo **all-MiniLM-L6-v2** (Sentence Transformers). Este vector captura el *significado semántico* de la frase.

Frases sobre el mismo tema producen vectores parecidos (ángulo pequeño entre ellos). La similitud entre dos vectores se mide con **similitud coseno**:

```
similitud(a, b) = (a · b) / (|a| × |b|)   →   rango [-1, 1]
```

El modelo corre directamente en el navegador vía **Transformers.js** (ONNX Runtime + WebAssembly). Sin servidor, sin API.

### 2. UMAP: de 384D a 3D

384 dimensiones no se pueden visualizar. **UMAP** (Uniform Manifold Approximation and Projection) es un algoritmo de reducción de dimensionalidad que preserva la estructura local: frases semánticamente cercanas en 384D quedan cerca también en 3D.

Parámetros usados: `nComponents=3`, `nNeighbors=5`, `minDist=0.3`.

### 3. Visualización Three.js

- Cada frase = esfera coloreada posicionada en sus coordenadas UMAP
- Líneas entre esferas con similitud coseno > 0.7 (opacidad proporcional a la similitud)
- Esfera blanca pulsante = posición aproximada de la query de búsqueda
- Ejes X/Y/Z para referencia espacial
- OrbitControls: rotar con clic, zoom con rueda, pan con clic derecho
