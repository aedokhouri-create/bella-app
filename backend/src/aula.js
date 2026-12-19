// Aula em PowerPoint, no visual do Instituto Khouri.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import PptxGenJS from "pptxgenjs";
import PDFDocument from "pdfkit";

const ASSETS = path.join(path.dirname(fileURLToPath(import.meta.url)), "assets");
const png = (f) => `image/png;base64,${fs.readFileSync(path.join(ASSETS, f)).toString("base64")}`;
const LOGO = png("logo-cor.png");
const LOGO_BRANCA = png("logo-branca.png");
const AZUL = "0B55A5", ESCURO = "10233F", TEXTO = "27303D", CINZA = "6B7482", CLARO = "EAF1F9";
const L = 13.333, A = 7.5, M = 0.75; // polegadas, 16:9
const F = "Arial";

// Letra que cabe: diminui conforme a quantidade de texto, sem ficar ilegível no telão.
function letra(itens, larguraPol, alturaPol, max = 26, min = 14) {
  for (let t = max; t > min; t--) {
    const porLinha = (larguraPol * 72) / (t * 0.53);
    const linhas = itens.reduce((s, x) => s + Math.ceil((String(x).length + 3) / porLinha), 0);
    if ((linhas * t * 1.22 + itens.length * t * 0.5) / 72 <= alturaPol) return t;
  }
  return min;
}

function topicos(s, itens, x, y, w, h, max) {
  const lista = (itens || []).filter(Boolean);
  if (!lista.length) return;
  const t = letra(lista, w - 0.4, h, max);
  s.addText(
    lista.map((i) => ({ text: String(i), options: { bullet: { indent: t }, breakLine: true, paraSpaceAfter: t * 0.5 } })),
    { x, y, w, h, fontFace: F, fontSize: t, color: TEXTO, valign: "top", margin: 0 }
  );
}

function foto(s, f, x, y, w, h) {
  const { width, height } = new PDFDocument({ autoFirstPage: false }).openImage(Buffer.from(f.base64, "base64"));
  const k = Math.min(w / width, h / height);
  const [lw, lh] = [width * k, height * k];
  s.addImage({ data: `${f.mediaType};base64,${f.base64}`, x: x + (w - lw) / 2, y: y + (h - lh) / 2, w: lw, h: lh });
}

export async function montarAula({ titulo, subtitulo, slides }, fotos = []) {
  if (!slides?.length) throw new Error("a aula veio sem slides");
  const imagens = fotos.filter((f) => f.mediaType.startsWith("image/"));
  const p = new PptxGenJS();
  p.layout = "LAYOUT_WIDE";
  p.title = titulo;
  p.author = "Dr. Aedo Khouri";

  // O logo fica no modelo, uma vez só: repetido em cada slide, deixava o arquivo pesado.
  p.defineSlideMaster({
    title: "CONTEUDO",
    background: { color: "FFFFFF" },
    objects: [
      { rect: { x: 0, y: 0, w: L, h: 0.12, fill: { color: AZUL } } },
      { image: { data: LOGO, x: L - M - 0.89, y: A - 0.75, w: 0.89, h: 0.6 } },
    ],
  });

  const capa = p.addSlide();
  capa.background = { color: ESCURO };
  capa.addShape("rect", { x: 0, y: 0, w: 0.28, h: A, fill: { color: AZUL } });
  capa.addImage({ data: LOGO_BRANCA, x: M + 0.2, y: 0.6, w: 2.37, h: 1.6 });
  capa.addText(titulo, { x: M + 0.2, y: 2.6, w: L - 2.5, h: 2.1, fontFace: F, fontSize: titulo.length > 70 ? 36 : 46, bold: true, color: "FFFFFF", valign: "middle", margin: 0 });
  if (subtitulo) capa.addText(subtitulo, { x: M + 0.2, y: 4.8, w: L - 2.5, h: 0.7, fontFace: F, fontSize: 22, color: "B9CDE6", margin: 0 });
  capa.addText("Dr. Aedo Khouri | Cirurgia da Mão e Microcirurgia Reconstrutiva", { x: M + 0.2, y: 6.45, w: L - 2.5, h: 0.4, fontFace: F, fontSize: 16, color: "FFFFFF", margin: 0 });

  slides.forEach((d, i) => {
    const cheio = d.tipo === "secao" || d.tipo === "destaque";
    const s = p.addSlide(cheio ? undefined : { masterName: "CONTEUDO" });
    if (d.notas) s.addNotes(d.notas);
    if (cheio) {
      s.background = { color: d.tipo === "secao" ? AZUL : ESCURO };
      const grande = d.tipo === "secao" ? d.titulo : d.texto || d.titulo;
      s.addText(grande, { x: 1.2, y: 1.6, w: L - 2.4, h: 3.2, fontFace: F, fontSize: grande.length > 120 ? 30 : 40, bold: true, color: "FFFFFF", align: "center", valign: "middle", margin: 0 });
      const menor = d.tipo === "secao" ? d.texto : d.texto ? d.titulo : "";
      if (menor) s.addText(menor, { x: 1.2, y: 4.9, w: L - 2.4, h: 0.9, fontFace: F, fontSize: 20, color: "D5E3F3", align: "center", valign: "top", margin: 0 });
      return;
    }
    s.addText(d.titulo, { x: M, y: 0.4, w: L - 2 * M, h: 0.9, fontFace: F, fontSize: d.titulo.length > 55 ? 26 : 32, bold: true, color: ESCURO, valign: "middle", margin: 0 });
    s.addText(String(i + 2), { x: M, y: A - 0.6, w: 1, h: 0.35, fontFace: F, fontSize: 12, color: CINZA, margin: 0 });
    const y = 1.6, h = 4.95, w = L - 2 * M;

    if (d.tipo === "duas_colunas") {
      (d.colunas || []).slice(0, 2).forEach((c, k) => {
        const cw = (w - 0.5) / 2, x = M + k * (cw + 0.5);
        s.addShape("roundRect", { x, y, w: cw, h, rectRadius: 0.08, fill: { color: CLARO } });
        if (c.titulo) s.addText(c.titulo, { x: x + 0.3, y: y + 0.2, w: cw - 0.6, h: 0.55, fontFace: F, fontSize: 22, bold: true, color: AZUL, margin: 0 });
        topicos(s, c.topicos, x + 0.3, y + (c.titulo ? 0.9 : 0.3), cw - 0.6, h - (c.titulo ? 1.1 : 0.6), 22);
      });
    } else if (d.tipo === "tabela" && d.linhas?.length) {
      const cols = Math.max(...d.linhas.map((l) => l.length));
      const maior = Math.max(...d.linhas.flat().map((c) => String(c).length));
      const linhas = d.linhas.map((l, r) =>
        Array.from({ length: cols }, (_, c) => ({
          text: String(l[c] ?? ""),
          options: r === 0 ? { bold: true, color: "FFFFFF", fill: { color: AZUL } } : { color: TEXTO, fill: { color: r % 2 ? "FFFFFF" : CLARO } },
        }))
      );
      s.addTable(linhas, { x: M, y, w, colW: Array(cols).fill(w / cols), fontFace: F, fontSize: maior > 60 || d.linhas.length > 7 ? 14 : 18, border: { type: "solid", pt: 0.75, color: "C9D4E2" }, valign: "middle", margin: 0.08 });
    } else if (d.tipo === "foto") {
      const f = imagens[(d.foto || 1) - 1];
      if (!f) throw new Error(`não existe a foto ${d.foto || 1} nesta conversa`);
      const comTexto = d.topicos?.length;
      foto(s, f, comTexto ? M + w * 0.52 : M, y, comTexto ? w * 0.48 : w, h - 0.1);
      topicos(s, d.topicos, M, y, w * 0.48, h, 24);
    } else {
      topicos(s, d.topicos?.length ? d.topicos : [d.texto], M, y, w, h, d.tipo === "referencias" ? 18 : 28);
    }
  });
  return { conteudo: await p.write({ outputType: "nodebuffer" }), ext: "pptx" };
}
