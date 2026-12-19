// Voz natural da Bella via Google Cloud Text-to-Speech (bem melhor que a voz
// robótica do navegador). Cota gratuita: 1 milhão de caracteres/mês para as vozes
// Chirp 3 HD (as mais humanas), o que cobre o uso pessoal dele.
const GOOGLE_TTS_URL = "https://texttospeech.googleapis.com/v1/text:synthesize";

// A primeira é a padrão, e também a usada se o app pedir uma que não existe.
export const VOZES_GOOGLE = [
  { id: "pt-BR-Chirp3-HD-Aoede", nome: "Bella (Voz 2)" }, // escolhida por ele
  { id: "pt-BR-Chirp3-HD-Sulafat", nome: "Voz 1" },
  { id: "pt-BR-Chirp3-HD-Kore", nome: "Voz 3" },
  { id: "pt-BR-Chirp3-HD-Leda", nome: "Voz 4" },
  { id: "pt-BR-Chirp3-HD-Zephyr", nome: "Voz 5" },
  { id: "pt-BR-Neural2-A", nome: "Voz antiga, feminina" },
  { id: "pt-BR-Neural2-C", nome: "Voz antiga, feminina 2" },
  { id: "pt-BR-Neural2-B", nome: "Voz antiga, masculina" },
  { id: "pt-BR-Wavenet-A", nome: "Voz antiga, clássica" },
];

// Texto longo vai em partes, cortadas em frases e geradas ao mesmo tempo: uma parte
// grande demora mais de um minuto (e o Google recusa acima de 5.000 bytes).
export function partes(texto, limite = 900) {
  const lista = [];
  let atual = "";
  for (let frase of texto.match(/[^.!?\n]+[.!?\n]*|[.!?\n]+/g) || []) {
    while (Buffer.byteLength(frase) > limite) {
      lista.push(atual, frase.slice(0, 400));
      atual = "";
      frase = frase.slice(400);
    }
    if (Buffer.byteLength(atual + frase) > limite) {
      lista.push(atual);
      atual = "";
    }
    atual += frase;
  }
  if (atual) lista.push(atual);
  return lista.filter((p) => p.trim());
}

// Nas vozes Chirp, marca as pausas da pontuação: sem isso ela emenda uma frase na outra
// ("Que bom te ver. O que…" soava como uma palavra só).
export function comPausas(texto) {
  return texto
    .replace(/[[\]]/g, " ")
    .replace(/([^\s.!?:;,])[ \t]*\n+/g, "$1.\n") // item de lista sem ponto final
    .replace(/\s*\n\s*\n\s*/g, " [pause] ")
    .replace(/\s*\n\s*/g, " [pause short] ")
    .replace(/(?<!\b(?:Sr|Sra|Dr|Dra|Prof|Av|etc|nº|n))([.!?…;:])[ \t]+(?!\[pause)(?=\S)/giu, "$1 [pause short] ")
    .replace(/^(?:\s*\[pause(?: short)?\])+|(?:\[pause(?: short)?\]\s*)+$/g, "")
    .trim();
}

function limpar(valor) {
  return valor?.replace(/[^\x21-\x7E]/g, "").trim();
}

export async function sintetizarVoz(texto, vozId) {
  const chave = limpar(process.env.GOOGLE_TTS_API_KEY);
  if (!chave) throw new Error("GOOGLE_TTS_API_KEY não configurada.");
  const voz = VOZES_GOOGLE.find((v) => v.id === vozId) ? vozId : VOZES_GOOGLE[0].id;
  const audios = await Promise.all(partes(texto).map((p) => sintetizarParte(p, voz, chave)));
  return Buffer.concat(audios).toString("base64"); // MP3 aceita ser emendado
}

async function sintetizarParte(texto, voz, chave) {
  const chirp = voz.includes("Chirp3");
  const resp = await fetch(GOOGLE_TTS_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": chave },
    body: JSON.stringify({
      input: chirp ? { markup: comPausas(texto) } : { text: texto },
      voice: { languageCode: "pt-BR", name: voz },
      audioConfig: { audioEncoding: "MP3", ...(chirp && { speakingRate: 0.95 }) },
    }),
  });
  if (!resp.ok) {
    const corpo = await resp.json().catch(() => ({}));
    throw new Error(corpo.error?.message || `Erro na síntese de voz (${resp.status}).`);
  }
  const dados = await resp.json();
  return Buffer.from(dados.audioContent, "base64");
}
