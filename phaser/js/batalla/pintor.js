// Obrero pintor: pinta franjas del suelo y los brillos del agua fuera del hilo de la página, para
// que varios a la vez dejen el terreno listo en una fracción del tiempo. Lo manda terreno.js.
import { pintarBrillo, pintarSuelo, prepararMapa } from "./suelo.js";

let M = null, D = null;
const devolver = (n, px) => self.postMessage({ n, px }, [px.buffer]);
const hacer = {
  mapa: (m) => { D = m.D; M = prepararMapa(D, m.celdas, m.alturas); },
  suelo: ({ n, K, de, a }) => {
    const px = new Uint8ClampedArray((a - de) * M.nx * K * 4);
    pintarSuelo(px, M, D, K, de, a);
    devolver(n, px);
  },
  brillo: ({ n, K, fase }) => {
    const px = new Uint8ClampedArray(M.nx * K * M.ny * K * 4);
    pintarBrillo(px, M, D, K, fase);
    devolver(n, px);
  },
};
self.onmessage = (e) => hacer[e.data.tipo](e.data);
