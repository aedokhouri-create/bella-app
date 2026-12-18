// Voz da Bella: fala com a voz natural do Google, se escolhida, ou com a do aparelho.
import { sintetizarVoz } from "./api.js";

export const CHAVE_VOZ_ESCOLHIDA = "bella_voz_escolhida";

// Alguns navegadores/vozes leem emoji em voz alta descrevendo a imagem
// ("carinha feliz com bochecha rosada") em vez de ignorar — tira antes de falar.
function removerEmojis(txt) {
  return String(txt || "")
    .replace(/\p{Extended_Pictographic}|\p{Emoji_Presentation}|️|‍/gu, "")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

// Único áudio de voz (Google) tocando por vez — módulo, não estado de
// componente, pra o botão de som no topo conseguir interromper de qualquer lugar.
let audioVozAtual = null;
let vez = 0; // cada fala nova invalida as anteriores
let avisar = () => {};
// A tela usa para dar vida à imagem dela enquanto fala.
export const aoMudarFala = (fn) => (avisar = fn);

export function pararFala() {
  vez++;
  avisar(false);
  window.speechSynthesis?.cancel();
  if (audioVozAtual) {
    audioVozAtual.pause();
    audioVozAtual = null;
  }
}

// Escolhe a melhor voz em português disponível no navegador (varia por
// aparelho/navegador — o iOS Safari costuma ter "Luciana" como a mais natural).
// Se o usuário já escolheu uma voz nas configurações, usa essa em vez de adivinhar.
export function escolherVoz() {
  const vozes = window.speechSynthesis?.getVoices() || [];
  if (!vozes.length) return null;
  const preferidaSalva = localStorage.getItem(CHAVE_VOZ_ESCOLHIDA);
  if (preferidaSalva) {
    const escolhida = vozes.find((v) => v.name === preferidaSalva);
    if (escolhida) return escolhida;
  }
  const brasileiras = vozes.filter((v) => v.lang?.toLowerCase().startsWith("pt-br"));
  const preferidas = ["luciana", "google português do brasil", "fernanda", "camila"];
  for (const nome of preferidas) {
    const achada = brasileiras.find((v) => v.name.toLowerCase().includes(nome));
    if (achada) return achada;
  }
  if (brasileiras.length) return brasileiras[0];
  return vozes.find((v) => v.lang?.toLowerCase().startsWith("pt")) || null;
}

// Fala o texto. aoTerminar só é chamado se ela chegou ao fim (não se foi interrompida).
export async function falar(texto, aoTerminar) {
  pararFala();
  const minha = vez;
  const limpo = removerEmojis(texto);
  const fim = () => {
    if (minha !== vez) return;
    avisar(false);
    aoTerminar?.();
  };
  const escolhida = localStorage.getItem(CHAVE_VOZ_ESCOLHIDA) || "";
  if (escolhida.startsWith("google:")) {
    try {
      const { audioBase64 } = await sintetizarVoz(limpo, escolhida.slice(7));
      if (minha !== vez) return;
      audioVozAtual = new Audio(`data:audio/mp3;base64,${audioBase64}`);
      audioVozAtual.onended = fim;
      audioVozAtual.onerror = fim;
      await audioVozAtual.play();
      if (minha === vez) avisar(true);
      return;
    } catch {
      if (minha !== vez) return; // senão, cai na voz do aparelho
    }
  }
  if (!("speechSynthesis" in window)) return fim();
  const u = new SpeechSynthesisUtterance(limpo);
  u.lang = "pt-BR";
  u.pitch = 1.05;
  const voz = escolherVoz();
  if (voz) u.voice = voz;
  u.onstart = () => minha === vez && avisar(true);
  u.onend = fim;
  u.onerror = fim;
  window.speechSynthesis.speak(u);
}
