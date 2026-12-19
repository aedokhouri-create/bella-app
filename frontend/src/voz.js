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

// Um único tocador para toda a vida do app. O iPhone só deixa tocar som depois de um
// toque na tela; liberado uma vez, este mesmo tocador continua valendo para as respostas
// que chegam minutos depois. Criar um novo a cada fala era o que a fazia cair na voz robótica.
const tocador = typeof Audio === "undefined" ? null : new Audio();
// 0,05 s de silêncio em WAV.
const SILENCIO = "data:audio/wav;base64,UklGRrQBAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YZABAACA" + "gICA".repeat(133);
let liberado = false;
let vez = 0; // cada fala nova invalida as anteriores
let avisar = () => {};
// A tela usa para dar vida à imagem dela enquanto fala.
export const aoMudarFala = (fn) => (avisar = fn);

// Chamar dentro de um toque na tela (enviar, mãos livres, ligar o som).
export function liberarSom() {
  if (liberado || !tocador) return;
  liberado = true;
  tocador.src = SILENCIO;
  tocador.play().catch(() => (liberado = false));
}

// Sem escolha dele, vale a voz natural padrão do servidor, nunca a do aparelho.
export const vozEscolhida = () => localStorage.getItem(CHAVE_VOZ_ESCOLHIDA) || "google:";

export function pararFala() {
  vez++;
  avisar(false);
  window.speechSynthesis?.cancel();
  video?.pause();
  if (tocador) {
    tocador.onended = tocador.onerror = null;
    tocador.pause();
  }
}

// Escolhe a melhor voz em português disponível no navegador (varia por
// aparelho/navegador — o iOS Safari costuma ter "Luciana" como a mais natural).
// Se o usuário já escolheu uma voz nas configurações, usa essa em vez de adivinhar.
function escolherVoz(preferidaSalva) {
  const vozes = window.speechSynthesis?.getVoices() || [];
  if (!vozes.length) return null;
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
export async function falar(texto, aoTerminar, escolhida = vozEscolhida()) {
  pararFala();
  const minha = vez;
  const limpo = removerEmojis(texto).replace(/[*#_`]+/g, "").replace(/\bDr\. ?/g, "Doutor ").replace(/\bDra\. ?/g, "Doutora ").replace(/\bKhouri\b/gi, "Curí"); // como se fala
  const fim = () => {
    if (minha !== vez) return;
    avisar(false);
    aoTerminar?.();
  };
  if (escolhida.startsWith("google:")) {
    try {
      const { audioBase64 } = await sintetizarVoz(limpo, escolhida.slice(7));
      if (minha !== vez) return;
      tocador.src = `data:audio/mp3;base64,${audioBase64}`;
      tocador.onended = tocador.onerror = fim;
      await tocador.play();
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
  const voz = escolherVoz(escolhida);
  if (voz) u.voice = voz;
  u.onstart = () => minha === vez && avisar(true);
  u.onend = fim;
  u.onerror = fim;
  window.speechSynthesis.speak(u);
}

// O vídeo dela que está na tela, tocado com som no cumprimento.
let video = null;
export function registrarVideo(v) {
  video = v;
  return () => {
    if (video === v) video = null;
    v.pause();
  };
}

// Tocar na foto dela: cumprimenta pelo nome (o iPhone só libera som dentro do toque).
export function cumprimentar() {
  liberarSom();
  pararFala();
  const minha = vez;
  const semVideo = () => minha === vez && falar("Oi, Aedo! Tudo certo por aí? Me conta, o que vamos resolver hoje?");
  if (!video) return semVideo();
  video.muted = false;
  video.currentTime = 0;
  video.onended = () => minha === vez && avisar(false);
  video.play().then(() => minha === vez && avisar(true)).catch(semVideo);
}
