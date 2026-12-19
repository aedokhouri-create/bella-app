// A Bella muda de visual a cada dia. Para acrescentar um, ponha a capa, o rosto
// e o vídeo dela dizendo "Oi, Aedo!", que também serve, sem som, para as respostas;
// a capa é o último quadro do vídeo, para a troca não dar salto.
import capaBlazer from "./assets/bella/capa-blazer.jpg";
import capaOculos from "./assets/bella/capa-oculos.jpg";
import capaSolto from "./assets/bella/capa-solto.jpg";
import falandoBlazer from "./assets/bella/falando-blazer.mp4";
import falandoOculos from "./assets/bella/falando-oculos.mp4";
import falandoSolto from "./assets/bella/falando-solto.mp4";
import rostoBlazer from "./assets/bella/rosto-blazer.jpg";
import rostoOculos from "./assets/bella/rosto-oculos.jpg";
import rostoSolto from "./assets/bella/rosto-solto.jpg";

const VISUAIS = [
  { capa: capaBlazer, rosto: rostoBlazer, posicao: "50% 9%", video: falandoBlazer },
  { capa: capaOculos, rosto: rostoOculos, posicao: "50% 7%", video: falandoOculos },
  { capa: capaSolto, rosto: rostoSolto, posicao: "50% 7%", video: falandoSolto },
];

export function visualDoDia(dia = new Date()) {
  const n = Math.round(Date.UTC(dia.getFullYear(), dia.getMonth(), dia.getDate()) / 86400000);
  return VISUAIS[n % VISUAIS.length];
}
